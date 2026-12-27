"""Compare two groups of cells: preparation, fair cell sets and results.

Two different questions are answered with two different kinds of evidence:

* Regulators: each regulator's targets come from the networks inside each
  group. A network of both groups together would link every gene that differs
  between them, and so give most regulators the same targets. Target
  expression is averaged per donor; donors, not cells, are the samples.
* Edges: one network per group, from equal cell numbers and identical genes.
  This is exploratory, so it carries no p-value. It carries the share of
  changes that also appears between two halves of the same group. Halves that
  mix both groups would look too alike: the difference between the groups
  itself gives them the same strong edges.
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import threading
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

from ..atomic_io import atomic_write_json, exclusive_file_lock
from .matrix_transformation_service import detect_delimiter, read_expression_frame

ENGINE_VERSION = 4
SUPPORTED_ALGORITHMS = ("PEARSON", "PPCOR", "PIDC", "GENIE3", "GRNBOOST2")
UNDIRECTED_ALGORITHMS = {"PEARSON", "PPCOR", "PIDC"}
GROUP_SCOPES = ("group_a", "group_b")
HALF_SCOPES = ("half_a1", "half_a2", "half_b1", "half_b2")
MIN_GROUP_CELLS = 50
MIN_DONORS = 3
MIN_DONOR_CELLS = 10
MIN_TARGETS = 5
# An edge changes when its regulator is one of a gene's strongest in one group
# and far down the list in the other. The wide gap matters: with a single
# cutoff, two random halves of the same cells already disagree on many edges.
STRONG_RANK = 5
WEAK_RANK = 20
SPARE_RANKS = 5
REGULATORS_PER_GENE = 3
MIN_EFFECT = 0.2
SEED = 20261225
MAX_LABEL_LEVELS = 200
# Two matrices with fewer shared genes than this share of the smaller one most
# likely name their genes differently.
MIN_SHARED_GENES = 0.2
FILE_GROUP_COLUMN = "__file__"
MAX_LABEL_COLUMNS = 12
MAX_LABEL_ROWS = 20_000
CELL_ID_HEADERS = {
    "", "cell", "cells", "cell_id", "cellid", "cell id", "barcode", "barcodes",
    "cell_barcode", "index",
}
MISSING_LABELS = {"", "na", "n/a", "nan", "none", "null", "<na>"}
_result_lock = threading.Lock()


class GroupComparisonError(ValueError):
    """A problem with the labels that the user can fix."""


def clean_label(value) -> str:
    """One spelling per label, whether it came from a CSV or from AnnData."""
    if isinstance(value, (float, np.floating)):
        if not np.isfinite(value):
            return ""
        if float(value).is_integer():
            value = int(value)
    text = str(value).strip()
    return "" if text.lower() in MISSING_LABELS else text


def parse_comparison_config(raw: str) -> dict | None:
    if not str(raw or "").strip():
        return None
    try:
        payload = json.loads(raw)
    except ValueError as exc:
        raise GroupComparisonError("Differential network analysis settings could not be read.") from exc
    if not payload:
        return None
    if not isinstance(payload, dict):
        raise GroupComparisonError("Differential network analysis settings could not be read.")

    def text(key: str) -> str:
        value = payload.get(key)
        return str(value).strip() if value is not None else ""

    config = {
        "source": text("source") or "csv",
        "group_column": text("group_column"),
        "group_a": text("group_a"),
        "group_b": text("group_b"),
        "donor_column": text("donor_column") or None,
        "cell_type_column": text("cell_type_column") or None,
        "cell_type": text("cell_type") or None,
    }
    if config["source"] == "files":
        # The group is the file a cell came from. Labels are optional.
        labels, first = text("labels") or None, text("first_file") or "a"
        if labels not in {None, "csv", "h5ad"} or first not in {"a", "b"}:
            raise GroupComparisonError("Differential network analysis settings could not be read.")
        config.update(group_column=FILE_GROUP_COLUMN, labels=labels, first_file=first)
        if not labels:
            config.update(donor_column=None, cell_type_column=None, cell_type=None)
    elif config["source"] not in {"csv", "h5ad"}:
        raise GroupComparisonError("Cell labels must come from a CSV or an AnnData file.")
    if not (config["group_column"] and config["group_a"] and config["group_b"]):
        raise GroupComparisonError("Choose the two groups to compare.")
    if config["group_a"] == config["group_b"]:
        raise GroupComparisonError("Choose two different groups to compare.")
    if bool(config["cell_type_column"]) != bool(config["cell_type"]):
        raise GroupComparisonError("Choose which cell type to compare, or compare all cells.")
    if config["group_column"] in {config["donor_column"], config["cell_type_column"]}:
        raise GroupComparisonError("Groups, donors and cell types need different columns.")
    return config


def summarize_label_columns(frame: pd.DataFrame) -> dict | None:
    """Label columns and the cell count of each combination, for the form."""
    columns: dict[str, pd.Series] = {}
    for name in frame.columns:
        series = frame[name]
        if isinstance(series, pd.DataFrame):
            continue
        # Measurements such as total counts are not labels.
        if pd.api.types.is_float_dtype(series) and series.nunique(dropna=True) > 20:
            continue
        if series.nunique(dropna=True) > MAX_LABEL_LEVELS:
            continue
        labels = series.astype(object).map(clean_label)
        if len(set(labels) - {""}) >= 1:
            columns[str(name)] = labels
    if not columns:
        return None
    names = sorted(columns, key=lambda n: columns[n].nunique())[:MAX_LABEL_COLUMNS]
    names = [name for name in columns if name in names]
    while names:
        table = pd.DataFrame({name: columns[name] for name in names})
        counts = table.groupby(names, sort=False, dropna=False).size()
        if len(counts) <= MAX_LABEL_ROWS or len(names) == 1:
            break
        names.remove(max(names, key=lambda n: columns[n].nunique()))
    levels = {name: sorted(set(columns[name]) - {""}) for name in names}
    codes = {name: {level: i for i, level in enumerate(levels[name])} for name in names}
    rows = []
    for key, count in counts.items():
        key = key if isinstance(key, tuple) else (key,)
        rows.append([*(codes[n].get(v, -1) for n, v in zip(names, key)), int(count)])
    return {"columns": [{"name": n, "levels": levels[n]} for n in names], "rows": rows}


def read_csv_labels(path: Path) -> pd.DataFrame:
    try:
        frame = pd.read_csv(
            path, sep=detect_delimiter(path), dtype=str, keep_default_na=False,
            encoding="utf-8-sig",
        )
    except Exception as exc:
        raise GroupComparisonError(f"The cell labels CSV could not be read: {exc}") from exc
    if frame.shape[1] < 2 or frame.empty:
        raise GroupComparisonError(
            "The cell labels CSV needs a cell ID column and at least one label column."
        )
    frame.columns = [str(name).strip() for name in frame.columns]
    id_column = next(
        (i for i, name in enumerate(frame.columns)
         if name.lower() in CELL_ID_HEADERS or name.lower().startswith("unnamed:")),
        0,
    )
    ids = frame.iloc[:, id_column].str.strip()
    frame = frame.drop(columns=frame.columns[id_column])
    frame.index = pd.Index(ids)
    return frame


def read_h5ad_labels(path: Path) -> pd.DataFrame:
    from .anndata_service import _close_h5ad, _load_h5ad

    adata = _load_h5ad(path)
    try:
        frame = adata.obs.copy()
        frame.index = pd.Index([str(name).strip() for name in adata.obs_names])
        frame.columns = [str(name) for name in frame.columns]
        return frame
    finally:
        _close_h5ad(adata)


def _header_cells(path: Path) -> list[str]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        header = next(csv.reader(source, delimiter=detect_delimiter(path)), [])
    return [str(cell).strip() for cell in header[1:]]


def select_cells(labels: pd.DataFrame, cells: list[str], config: dict) -> pd.DataFrame:
    """Rows for every compared cell, in matrix order: cell, column, group, donor."""
    if labels.index.has_duplicates:
        example = labels.index[labels.index.duplicated()][0]
        raise GroupComparisonError(
            f"The cell labels list {example} more than once. Use one row per cell."
        )
    for key, what in (("group_column", "group"), ("donor_column", "donor"),
                      ("cell_type_column", "cell type")):
        name = config.get(key)
        if name and name not in labels.columns:
            raise GroupComparisonError(f"The {what} column “{name}” is not in the cell labels.")
    known = labels.index.isin(cells)
    if not known.any():
        raise GroupComparisonError(
            "None of the cell IDs in the labels match the expression matrix. "
            f"The matrix has IDs like {cells[0]}; the labels have IDs like {labels.index[0]}."
        )
    table = labels.reindex(cells)
    frame = pd.DataFrame({"cell": cells, "column": range(1, len(cells) + 1)})
    group = table[config["group_column"]].map(clean_label).to_numpy()
    frame["group"] = np.where(
        group == config["group_a"], "a", np.where(group == config["group_b"], "b", "")
    )
    keep = frame["group"] != ""
    if config.get("cell_type_column"):
        kinds = table[config["cell_type_column"]].map(clean_label).to_numpy()
        keep &= kinds == config["cell_type"]
    frame["donor"] = ""
    if config.get("donor_column"):
        frame["donor"] = table[config["donor_column"]].map(clean_label).to_numpy()
        keep &= frame["donor"] != ""
    frame = frame[keep].reset_index(drop=True)
    for side in ("a", "b"):
        count = int((frame["group"] == side).sum())
        if count < MIN_GROUP_CELLS:
            where = f" among {config['cell_type']} cells" if config.get("cell_type") else ""
            raise GroupComparisonError(
                f"“{config['group_' + side]}” has {count} usable cells{where}. "
                f"Each group needs at least {MIN_GROUP_CELLS}."
            )
    return frame


def donor_design(cells: pd.DataFrame) -> dict:
    """How donors can be compared: paired, unpaired, or not at all."""
    if not (cells["donor"] != "").any():
        return {"kind": "none", "testable": False, "donors_a": [], "donors_b": []}
    counts = cells.groupby(["group", "donor"]).size()
    have = {
        side: {d for (g, d), n in counts.items() if g == side and n >= MIN_DONOR_CELLS}
        for side in ("a", "b")
    }
    shared = have["a"] & have["b"]
    if len(shared) >= MIN_DONORS:
        donors = sorted(shared)
        return {"kind": "paired", "testable": True, "donors_a": donors, "donors_b": donors}
    # A donor in both groups would make the two groups dependent.
    only_a, only_b = sorted(have["a"] - shared), sorted(have["b"] - shared)
    if min(len(only_a), len(only_b)) >= MIN_DONORS:
        return {"kind": "unpaired", "testable": True, "donors_a": only_a, "donors_b": only_b}
    return {
        "kind": "few", "testable": False,
        "donors_a": sorted(have["a"]), "donors_b": sorted(have["b"]),
    }


def balanced_scopes(cells: pd.DataFrame, design: dict) -> dict[str, list[int]]:
    """Equal cell numbers per group, plus two random halves of each group.

    Positions refer to rows of ``cells``. With paired donors, every donor gives
    both groups the same number of cells, so donors cannot explain a change.
    """
    rng = np.random.default_rng(SEED)
    side = {
        g: cells.index[cells["group"] == g].to_numpy() for g in ("a", "b")
    }
    blocks: list[tuple[np.ndarray, np.ndarray]] = []
    if design["kind"] == "paired":
        for donor in design["donors_a"]:
            pair = [
                rng.permutation(cells.index[(cells["group"] == g) & (cells["donor"] == donor)])
                for g in ("a", "b")
            ]
            n = min(map(len, pair))
            blocks.append((pair[0][:n], pair[1][:n]))
        if sum(len(a) for a, _ in blocks) < MIN_GROUP_CELLS:
            blocks = []
    if not blocks:
        n = min(map(len, side.values()))
        blocks = [(rng.permutation(side["a"])[:n], rng.permutation(side["b"])[:n])]
    chosen: dict[str, list[int]] = {key: [] for key in (*GROUP_SCOPES, *HALF_SCOPES)}
    for index, (a, b) in enumerate(blocks):
        chosen["group_a"].extend(a)
        chosen["group_b"].extend(b)
        # Every donor gives both halves the same number of cells, so what
        # differs between the halves of one group is chance.
        half = len(a) // 2
        for name, block in (("a", a), ("b", b)):
            chosen[f"half_{name}1"].extend(block[:half])
            chosen[f"half_{name}2"].extend(block[half : 2 * half])
    return {key: sorted(int(i) for i in value) for key, value in chosen.items()}


def _write_columns(source: Path, destination: Path, columns: list[int]) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    delimiter = detect_delimiter(source)
    keep = [0, *columns]
    partial = destination.with_name(f".{destination.name}.part")
    with source.open("r", encoding="utf-8-sig", newline="") as reader_file, partial.open(
        "w", encoding="utf-8", newline=""
    ) as writer_file:
        writer = csv.writer(writer_file, lineterminator="\n")
        for row in csv.reader(reader_file, delimiter=delimiter):
            if row:
                writer.writerow([row[i] if i < len(row) else "" for i in keep])
    partial.replace(destination)


def _write_matching_rows(source: Path, destination: Path, cells: set[str]) -> None:
    with source.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = [row for row in csv.reader(handle, delimiter=detect_delimiter(source)) if row]
    kept = [
        row for index, row in enumerate(rows)
        if index == 0 and row[0].strip() not in cells or row[0].strip() in cells
    ]
    with destination.open("w", encoding="utf-8", newline="") as handle:
        csv.writer(handle, lineterminator="\n").writerows(kept)


def _gene_offsets(path: Path, delimiter: str) -> dict[str, int]:
    """Where each gene's row starts, so rows can be read without the whole file."""
    offsets: dict[str, int] = {}
    with path.open("rb") as handle:
        handle.readline()
        while True:
            start = handle.tell()
            line = handle.readline()
            if not line:
                return offsets
            row = next(csv.reader([line[:4096].decode("utf-8", "ignore")], delimiter=delimiter), [])
            gene = row[0].strip() if row else ""
            if not gene:
                continue
            if gene in offsets:
                raise GroupComparisonError(
                    f"{gene} is listed more than once in one of the files. Keep one row per gene."
                )
            offsets[gene] = start


def _check_same_scale(first: Path, second: Path, names: tuple[str, str]) -> None:
    from ..matrix_state_detection import detect_matrix_state

    found = [detect_matrix_state(path) for path in (first, second)]
    states = [d.get("detected_state") if d.get("confidence") != "low" else None for d in found]
    if all(states) and states[0] != states[1]:
        words = {"raw": "raw counts", "normalized": "normalized", "log_normalized": "log-normalized"}
        raise GroupComparisonError(
            f"The two files use different scales: “{names[0]}” looks {words[states[0]]} and "
            f"“{names[1]}” looks {words[states[1]]}. Prepare both files the same way."
        )


def combine_group_files(project_dir: Path, manifest: dict) -> tuple[Path, pd.DataFrame]:
    """Join one matrix per group into one, and label each cell with its group."""
    config = manifest["group_comparison"]
    folder = project_dir / "comparison"
    folder.mkdir(exist_ok=True)
    first = Path(manifest["expression_path"])
    second_source = Path(str(manifest["second_expression_path"]))
    second = second_source
    if second_source.suffix.lower() == ".h5ad":
        from .anndata_service import convert_h5ad_to_csv

        second = folder / "SecondExpression.csv"
        try:
            convert_h5ad_to_csv(
                source_path=second_source, destination_path=second,
                matrix_key=manifest.get("expression_matrix_layer") or "X",
            )
        except (KeyError, ValueError) as exc:
            raise GroupComparisonError(f"The second group's file could not be used: {exc}") from exc
    sides = ("a", "b") if config["first_file"] == "a" else ("b", "a")
    names = tuple(config[f"group_{side}"] for side in sides)
    _check_same_scale(first, second, names)

    ids = [_header_cells(first), _header_cells(second)]
    for name, cells in zip(names, ids):
        if len(set(cells)) != len(cells):
            raise GroupComparisonError(f"“{name}” has two cells with the same ID. Use unique cell IDs.")
    # Barcodes repeat between runs. Name the group then, so cells stay distinct.
    overlap = not set(ids[0]).isdisjoint(ids[1])
    merged = [[f"{name}:{cell}" if overlap else cell for cell in cells] for name, cells in zip(names, ids)]

    delimiters = [detect_delimiter(path) for path in (first, second)]
    offsets = _gene_offsets(second, delimiters[1])
    first_genes = _gene_offsets(first, delimiters[0])
    shared = [gene for gene in first_genes if gene in offsets]
    if len(shared) < max(2, MIN_SHARED_GENES * min(len(first_genes), len(offsets))):
        raise GroupComparisonError(
            f"The two files share only {len(shared):,} genes. Use the same kind of gene names in both, "
            f"for example not {next(iter(first_genes), '')} in one and {next(iter(offsets), '')} in the other."
        )
    combined = folder / "Combined.csv"
    with first.open("rb") as left, second.open("rb") as right, combined.open(
        "w", encoding="utf-8", newline=""
    ) as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(["", *merged[0], *merged[1]])
        for gene in shared:
            row = [gene]
            for handle, start, delimiter, cells in (
                (left, first_genes[gene], delimiters[0], ids[0]),
                (right, offsets[gene], delimiters[1], ids[1]),
            ):
                handle.seek(start)
                values = next(csv.reader([handle.readline().decode("utf-8")], delimiter=delimiter))[1:]
                if len(values) != len(cells):
                    raise GroupComparisonError(
                        f"The row for {gene} has {len(values):,} values for {len(cells):,} cells."
                    )
                row.extend(values)
            writer.writerow(row)
    if second != second_source:
        second.unlink(missing_ok=True)

    cells = merged[0] + merged[1]
    labels = pd.DataFrame(
        {FILE_GROUP_COLUMN: [names[0]] * len(ids[0]) + [names[1]] * len(ids[1])}, index=cells,
    )
    wanted = [config[key] for key in ("donor_column", "cell_type_column") if config.get(key)]
    if wanted:
        if config["labels"] == "csv":
            known = read_csv_labels(Path(str(manifest["cell_labels_path"])))
        else:
            known = pd.concat([
                read_h5ad_labels(Path(str(path))).reindex(own).set_axis(new)
                for path, own, new in (
                    (manifest["expression_source_path"], ids[0], merged[0]),
                    (second_source, ids[1], merged[1]),
                )
            ])
        if known.index.has_duplicates:
            raise GroupComparisonError("The cell labels list a cell more than once. Use one row per cell.")
        if known.index.isin(cells).sum() == 0:
            raise GroupComparisonError(
                "None of the cell IDs in the labels match your files. "
                f"The files have IDs like {cells[0]}; the labels have IDs like {known.index[0]}."
            )
        for name in wanted:
            if name not in known.columns:
                raise GroupComparisonError(f"The column “{name}” is not in the cell labels of both files.")
            labels[name] = known[name].astype(object).reindex(cells)
    return combined, labels


def prepare_group_comparison(project_dir: Path, manifest: dict) -> dict:
    """Keep only the compared cells. Returns the manifest fields to change."""
    config = manifest["group_comparison"]
    uploaded = source = Path(manifest["expression_path"])
    if config["source"] == "files":
        source, labels = combine_group_files(project_dir, manifest)
    elif config["source"] == "h5ad":
        labels = read_h5ad_labels(Path(str(manifest["expression_source_path"])))
    else:
        labels = read_csv_labels(Path(str(manifest["cell_labels_path"])))
    header = _header_cells(source)
    cells = select_cells(labels, header, config)
    folder = project_dir / "comparison"
    folder.mkdir(exist_ok=True)
    changes: dict = {"expression_full_path": str(uploaded)}
    expression = folder / "ExpressionData.csv"
    _write_columns(source, expression, cells["column"].tolist())
    changes["expression_path"] = str(expression)
    chosen = set(cells["cell"])

    if manifest.get("pseudotime_path"):
        from .pseudotime_format_service import ensure_canonical_project_pseudotime

        # Single-column pseudotime is matched by position, so name its cells
        # against the full matrix before dropping any.
        original = Path(str(manifest.get("pseudotime_source_path") or manifest["pseudotime_path"]))
        canonical, _ = ensure_canonical_project_pseudotime(
            project_dir=project_dir, expression_path=source, source_pseudotime=original,
        )
        destination = folder / "PseudoTime.csv"
        _write_matching_rows(canonical, destination, chosen)
        changes["pseudotime_full_path"] = str(original)
        changes["pseudotime_path"] = str(destination)
        changes["pseudotime_source_path"] = str(destination)
    if manifest.get("cluster_labels_path"):
        original = Path(str(manifest["cluster_labels_path"]))
        destination = folder / "ClusterLabels.csv"
        _write_matching_rows(original, destination, chosen)
        changes["cluster_labels_full_path"] = str(original)
        changes["cluster_labels_path"] = str(destination)

    if source != uploaded:
        source.unlink(missing_ok=True)

    design = donor_design(cells)
    cells[["cell", "group", "donor"]].to_csv(folder / "cells.csv", index=False)
    changes["group_comparison"] = {
        **config,
        "status": "prepared",
        "total_cells": len(header),
        "cells_a": int((cells["group"] == "a").sum()),
        "cells_b": int((cells["group"] == "b").sum()),
        "design": design,
    }
    return changes


def prepare_comparison_scopes(project_dir: Path, manifest: dict, preprocessed: Path) -> dict:
    """Write the matched matrices once, before any method starts."""
    folder = project_dir / "comparison"
    cells = pd.read_csv(folder / "cells.csv", dtype=str, keep_default_na=False)
    frame = read_expression_frame(preprocessed)
    if list(frame.columns) != cells["cell"].tolist():
        raise GroupComparisonError("The prepared matrix no longer matches the compared cells.")
    scopes = balanced_scopes(cells, manifest["group_comparison"]["design"])
    values = frame.to_numpy(dtype=float)
    size = len(scopes["group_a"])
    needed = max(MIN_DONOR_CELLS, math.ceil(size * 0.02))
    usable = np.ones(len(frame), dtype=bool)
    for scope_id, positions in scopes.items():
        block = values[:, positions]
        enough = needed if scope_id in GROUP_SCOPES else math.ceil(needed / 2)
        usable &= (block != block.min(axis=1, keepdims=True)).sum(axis=1) >= enough
    genes = frame.index[usable]
    summary = {
        "cells_per_group": size,
        "gene_count": int(usable.sum()),
        "genes_left_out": frame.index[~usable].tolist(),
        "available": bool(usable.sum() >= 3),
        "minimum_expressing_cells": needed,
    }
    if summary["available"]:
        for scope_id, positions in scopes.items():
            target = project_dir / "scopes" / scope_id / "ExpressionData.raw.csv"
            target.parent.mkdir(parents=True, exist_ok=True)
            frame.loc[genes].iloc[:, positions].to_csv(target, index_label="", lineterminator="\n")
        for scope_id in GROUP_SCOPES:
            _write_dataset_manifest(project_dir, manifest, scope_id)
    return summary


def _write_dataset_manifest(project_dir: Path, manifest: dict, scope_id: str) -> None:
    """Describe one dataset as a project of its own inside ``scopes/<scope>``.

    Everything that works on a project folder, such as pseudotime estimation,
    trajectories and perturbations, can then work on one dataset unchanged.
    """
    folder = project_dir / "scopes" / scope_id
    expression = folder / "ExpressionData.raw.csv"
    chosen = {cell.strip() for cell in _header_cells(expression)}
    left_out = ("group_comparison", "celloracle_result", "preprocessing_result")
    dataset = {
        key: value for key, value in manifest.items()
        if key not in left_out and not key.startswith(("pseudotime_", "cluster_labels_"))
    }
    dataset.update(
        expression_path=str(expression),
        preprocessed_expression_path=str(folder / "preprocessed" / "ExpressionData.csv"),
        preprocessing=dataset_preprocessing(manifest),
        cell_count=len(chosen),
        pseudotime_path=None,
        cluster_labels_path=None,
        pseudotime_start_cluster=manifest.get("pseudotime_start_cluster"),
    )
    # A pseudotime estimated on both datasets only helped to choose genes.
    if manifest.get("pseudotime_path") and not manifest.get("pseudotime_estimated"):
        time = pd.read_csv(manifest["pseudotime_path"], index_col=0, sep=None, engine="python")
        time.index = time.index.astype(str).str.strip()
        time = time[time.index.isin(chosen)].dropna(axis=1, how="all")
        if not time.empty:
            time.to_csv(folder / "PseudoTime.csv", na_rep="NA", lineterminator="\n")
            dataset["pseudotime_path"] = str(folder / "PseudoTime.csv")
    if manifest.get("cluster_labels_path"):
        _write_matching_rows(
            Path(str(manifest["cluster_labels_path"])), folder / "ClusterLabels.csv", chosen,
        )
        dataset["cluster_labels_path"] = str(folder / "ClusterLabels.csv")
    atomic_write_json(folder / "project.json", dataset)


def dataset_preprocessing(manifest: dict) -> dict:
    """Both datasets were already transformed and filtered together."""
    return {
        **(manifest.get("preprocessing") or {}),
        "matrix_state": "log_normalized",
        "enabled_stages": [],
        "detection": {"enabled": False},
        "trajectory": {"enabled": False},
        "variance": {"enabled": False},
    }


def dataset_id(project_id: str, group: str) -> str:
    """One dataset's folder, written the way services name a project."""
    return f"{project_id}/scopes/group_{group}"


def dataset_folder(project_dir: Path, group: str | None = None) -> Path:
    """The folder to read: one dataset of two, or an ordinary project itself."""
    try:
        manifest = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return project_dir
    if not manifest.get("group_comparison"):
        return project_dir
    scope_id = f"group_{group or 'a'}"
    if group_expression_path(project_dir, manifest, scope_id) is None:
        raise FileNotFoundError("This dataset is still being prepared.")
    folder = project_dir / "scopes" / scope_id
    with exclusive_file_lock(project_dir / ".group-comparison.lock"):
        if not (folder / "project.json").is_file():
            _write_dataset_manifest(project_dir, manifest, scope_id)
    return folder


def group_expression_path(project_dir: Path, manifest: dict, scope_id: str) -> Path | None:
    """One group's cells, rebuilt when a project was packed without its scopes."""
    if scope_id not in GROUP_SCOPES or not (manifest.get("group_comparison") or {}).get("edges"):
        return None
    path = project_dir / "scopes" / scope_id / "ExpressionData.raw.csv"
    # The lock also keeps a second reader away from a half-written matrix.
    with exclusive_file_lock(project_dir / ".group-comparison.lock"):
        if not path.is_file():
            source = project_dir / "preprocessed" / "ExpressionData.csv"
            if not source.is_file():
                return None
            prepare_comparison_scopes(project_dir, manifest, source)
    return path if path.is_file() else None


def shared_method_genes(paths: list[Path], limit: int) -> list[str]:
    """The same most variable genes for every group, judged on both groups."""
    frame = pd.concat([read_expression_frame(path) for path in paths], axis=1)
    variance = frame.var(axis=1).to_numpy()
    top = np.argsort(-variance, kind="stable")[:limit]
    return frame.index[np.sort(top)].tolist()


# ---------------------------------------------------------------- results


def rank_cutoffs(gene_count: int) -> tuple[int, int]:
    """Strong and weak ranks, scaled down for panels with few genes."""
    others = max(1, gene_count - 1)
    strong = min(STRONG_RANK, max(1, others // 4))
    return strong, max(strong + 1, min(WEAK_RANK, math.floor(others * 0.7)))


def group_edge_limit(gene_count: int, project_limit: int) -> int:
    """Regulators to keep per gene, so that a low rank is seen as a rank."""
    return max(project_limit, rank_cutoffs(gene_count)[1] + SPARE_RANKS)


def average_rank(edge: dict, missing: int) -> float:
    """Mean rank over all resampled runs. Unlisted runs count as last."""
    runs = int(edge.get("run_count") or 0)
    seen = min(int(edge.get("observed_runs") or 0), runs)
    if not runs or not seen:
        return float(missing)
    return (float(edge["mean_rank"]) * seen + missing * (runs - seen)) / runs


def pair_ranks(scope: dict) -> tuple[dict[tuple[str, str], dict], int]:
    """Best average rank per gene pair, and the rank given to unlisted pairs.

    A method that reports no direction lists a pair twice, so pairs are the
    only unit that is comparable between methods.
    """
    edges = scope.get("top_edges") or []
    summary = scope.get("confidence_summary") or {}
    listed = int(summary.get("max_regulators_per_target") or WEAK_RANK + SPARE_RANKS)
    pairs: dict[tuple[str, str], dict] = {}
    for edge in edges:
        source, target = str(edge["source"]), str(edge["target"])
        if source == target:
            continue
        key = (source, target) if source < target else (target, source)
        rank = average_rank(edge, listed + 1)
        if key not in pairs or rank < pairs[key]["rank"]:
            pairs[key] = {"rank": rank, "source": source, "target": target}
    return pairs, listed + 1


def changed_pairs(
    first: tuple[dict, int], second: tuple[dict, int], strong: int, weak: int,
) -> dict[tuple[str, str], str]:
    """Pairs that are strong on one side and weak on the other."""
    changed = {}
    for label, (own, _), (other, missing) in (("a", first, second), ("b", second, first)):
        for key, row in own.items():
            if row["rank"] <= strong and other.get(key, {"rank": missing})["rank"] > weak:
                changed[key] = label
    return changed


def _agreement(changes: dict[str, dict]) -> dict[tuple[str, str], dict[str, list[str]]]:
    merged: dict[tuple[str, str], dict[str, list[str]]] = {}
    for method, pairs in changes.items():
        for key, side in pairs.items():
            merged.setdefault(key, {"a": [], "b": []})[side].append(method)
    return merged


def _agreed_side(votes: dict[str, list[str]], support: int) -> str | None:
    for side, other in (("a", "b"), ("b", "a")):
        if len(votes[side]) >= support and not votes[other]:
            return side
    return None


def _finished(result: dict, scopes: tuple[str, ...]) -> bool:
    found = result.get("scopes") or {}
    return all((found.get(scope) or {}).get("status") == "Completed" for scope in scopes)


def usable_results(results: dict[str, dict]) -> dict[str, dict]:
    """Methods that finished the network of both groups."""
    return {m: result for m, result in results.items() if _finished(result, GROUP_SCOPES)}


def _strongest_pairs(networks: list[tuple[dict, int]], count: int, tf_names: set[str]) -> set:
    """The best pairs of one network, by average rank over the methods."""
    total: dict[tuple[str, str], float] = {}
    for key in set().union(*(pairs for pairs, _ in networks)):
        if _has_regulator(key, tf_names):
            total[key] = sum(
                pairs[key]["rank"] if key in pairs else missing for pairs, missing in networks
            )
    return set(sorted(total, key=lambda key: (total[key], key))[:count])


def _has_regulator(pair: tuple[str, str], tf_names: set[str]) -> bool:
    return not tf_names or any(gene.upper() in tf_names for gene in pair)


def compare_edges(results: dict[str, dict], gene_count: int, tf_names: set[str]) -> dict | None:
    if not results:
        return None
    strong, weak = rank_cutoffs(gene_count)
    halves = all(_finished(result, HALF_SCOPES) for result in results.values())
    ranks = {
        method: {
            scope: pair_ranks(result["scopes"][scope])
            for scope in (*GROUP_SCOPES, *(HALF_SCOPES if halves else ()))
        }
        for method, result in results.items()
    }
    levels = range(1, len(ranks) + 1)

    def changes(first: str, second: str) -> dict:
        return _agreement({
            m: changed_pairs(s[first], s[second], strong, weak) for m, s in ranks.items()
        })

    def counts(comparisons: tuple[tuple[str, str], ...]) -> dict[str, list[float]]:
        """Changed pairs per level of agreement, averaged over comparisons."""
        found = [changes(*pair) for pair in comparisons]
        return {
            kind: [
                sum(
                    _agreed_side(votes, k) is not None and (kind == "all" or _has_regulator(key, tf_names))
                    for change in found for key, votes in change.items()
                ) / len(found)
                for k in levels
            ]
            for kind in ("regulator", "all")
        }

    def alike(first: str, second: str) -> float:
        one, two = (
            _strongest_pairs([s[scope] for s in ranks.values()], gene_count, tf_names)
            for scope in (first, second)
        )
        return len(one & two) / max(1, min(len(one), len(two)))

    noise = similarity = None
    if halves:
        # Both comparisons use half of the cells, so they differ in one thing:
        # whether the two networks come from the same group.
        within = (("half_a1", "half_a2"), ("half_b1", "half_b2"))
        between = tuple((a, b) for a in ("half_a1", "half_a2") for b in ("half_b1", "half_b2"))
        noise = {"within": counts(within), "between": counts(between)}
        similarity = {
            "strongest": gene_count,
            "within": float(np.mean([alike(*pair) for pair in within])),
            "between": float(np.mean([alike(*pair) for pair in between])),
        }
    real = changes(*GROUP_SCOPES)
    shared: dict[tuple[str, str], int] = {}
    for sides in ranks.values():
        other = sides["group_b"][0]
        for key, row in sides["group_a"][0].items():
            if row["rank"] <= strong and key in other and other[key]["rank"] <= strong:
                shared[key] = shared.get(key, 0) + 1
    rows = []
    for key, votes in real.items():
        side = _agreed_side(votes, 1)
        if side is None:
            continue
        # An arrow needs a method that reports direction, and a source that is
        # a known regulator. Otherwise the regulator is only written first.
        directed = [m for m in votes[side] if m not in UNDIRECTED_ALGORITHMS]
        best = min(
            (ranks[m][f"group_{side}"][0][key] for m in directed), key=lambda r: r["rank"],
            default=None,
        )
        source, target = (best["source"], best["target"]) if best else key
        if source.upper() not in tf_names and target.upper() in tf_names:
            source, target, best = target, source, None
        by_method = {}
        for method, sides in ranks.items():
            pair = []
            for scope in GROUP_SCOPES:
                found, missing = sides[scope]
                rank = found[key]["rank"] if key in found else missing
                # Beyond the weak cutoff the exact position carries no meaning.
                pair.append(round(rank, 1) if rank <= weak else None)
            by_method[method] = pair
        rows.append({
            "source": source, "target": target,
            "directed": best is not None and (not tf_names or source.upper() in tf_names),
            "regulator": _has_regulator(key, tf_names), "side": side,
            "methods": sorted(votes[side]), "ranks": by_method,
        })

    def best_rank(row: dict) -> float:
        index = 0 if row["side"] == "a" else 1
        return sum(row["ranks"][m][index] for m in row["methods"]) / len(row["methods"])

    rows.sort(key=lambda r: (-len(r["methods"]), best_rank(r), r["source"], r["target"]))
    return {
        "methods": sorted(ranks),
        "strong_rank": strong,
        "weak_rank": weak,
        "changed": rows,
        "noise": noise,
        "similarity": similarity,
        "shared": {
            kind: [
                sum(n >= k and (kind == "all" or _has_regulator(key, tf_names)) for key, n in shared.items())
                for k in levels
            ]
            for kind in ("regulator", "all")
        },
    }


def add_correlations(
    edges: dict, frame: pd.DataFrame, cells: pd.DataFrame, design: dict,
) -> None:
    """Spearman correlation of each changed pair in each group.

    It is taken inside each donor and then averaged, so differences between
    people cannot pass for a link between genes.
    """
    values = frame.to_numpy(dtype=float)
    position = {gene: i for i, gene in enumerate(frame.index)}
    group, donor = cells["group"].to_numpy(), cells["donor"].to_numpy()
    blocks: dict[str, list[np.ndarray]] = {}
    for side in ("a", "b"):
        masks = [(group == side) & (donor == d) for d in design[f"donors_{side}"]] or [group == side]
        blocks[side] = []
        for mask in masks:
            ranked = stats.rankdata(values[:, mask], axis=1)
            ranked -= ranked.mean(axis=1, keepdims=True)
            length = np.sqrt((ranked**2).sum(axis=1, keepdims=True))
            blocks[side].append(np.divide(ranked, length, out=np.zeros_like(ranked), where=length > 1e-9))
    for edge in edges["changed"]:
        one, two = position[edge["source"]], position[edge["target"]]
        edge["correlation"] = [
            round(float(np.mean([block[one] @ block[two] for block in blocks[side]])), 3)
            for side in ("a", "b")
        ]


def regulator_targets(results: dict[str, dict], tf_names: set[str]) -> dict:
    """Targets of each regulator, from the networks inside each group.

    A gene is a target of its three best-ranked regulators, by average rank
    over the methods. A vote between methods would instead leave regulators
    with fewer and fewer targets as more methods finish.
    """
    targets: dict[str, dict[str, set[str]]] = {}
    for scope in GROUP_SCOPES:
        ranks: list[tuple[dict[str, dict[str, float]], float]] = []
        for result in results.values():
            summary = result["scopes"][scope].get("confidence_summary") or {}
            missing = int(
                summary.get("max_regulators_per_target") or WEAK_RANK + SPARE_RANKS
            ) + 1
            by_gene: dict[str, dict[str, float]] = {}
            for edge in result["scopes"][scope].get("top_edges") or []:
                source, target = str(edge["source"]), str(edge["target"])
                if source != target and (not tf_names or source.upper() in tf_names):
                    by_gene.setdefault(target, {})[source] = average_rank(edge, missing)
            ranks.append((by_gene, missing))
        for gene in set().union(*(by_gene for by_gene, _ in ranks)):
            totals = {
                regulator: sum(
                    by_gene.get(gene, {}).get(regulator, missing) for by_gene, missing in ranks
                )
                for regulator in set().union(*(by_gene.get(gene, {}) for by_gene, _ in ranks))
            }
            best = sorted(totals, key=lambda name: (totals[name], name))[:REGULATORS_PER_GENE]
            for regulator in best:
                targets.setdefault(regulator, {}).setdefault(gene, set()).add(scope[-1])
    return targets


def adjust_p_values(values: np.ndarray) -> np.ndarray:
    """Benjamini–Hochberg."""
    order = np.argsort(values)
    scaled = values[order] * len(values) / np.arange(1, len(values) + 1)
    adjusted = np.empty(len(values))
    adjusted[order] = np.minimum(np.minimum.accumulate(scaled[::-1])[::-1], 1)
    return adjusted


def _donor_test(a: np.ndarray, b: np.ndarray, paired: bool) -> tuple[float, float, float]:
    """p-value and 95% interval of mean(b) - mean(a), one value per donor."""
    if paired:
        change = b - a
        spread = change.std(ddof=1) / math.sqrt(len(change))
        freedom = len(change) - 1
        difference = change.mean()
    else:
        va, vb = a.var(ddof=1) / len(a), b.var(ddof=1) / len(b)
        spread = math.sqrt(va + vb)
        freedom = (
            (va + vb) ** 2 / (va**2 / (len(a) - 1) + vb**2 / (len(b) - 1)) if spread > 0 else 1
        )
        difference = b.mean() - a.mean()
    if spread <= 1e-12:
        return 1.0, float(difference), float(difference)
    p = 2 * stats.t.sf(abs(difference) / spread, freedom)
    margin = stats.t.ppf(0.975, freedom) * spread
    return float(p), float(difference - margin), float(difference + margin)


def compare_regulators(
    frame: pd.DataFrame, cells: pd.DataFrame, design: dict, targets: dict[str, dict[str, set]],
) -> dict:
    values = frame.to_numpy(dtype=float)
    spread = values.std(axis=1)
    varying = {gene for gene, s in zip(frame.index, spread) if s > 1e-12}
    scaled = pd.DataFrame(
        (values - values.mean(axis=1, keepdims=True)) / np.where(spread > 1e-12, spread, 1)[:, None],
        index=frame.index,
    )
    group = cells["group"].to_numpy()
    donor = cells["donor"].to_numpy()
    # Whether a target rises or falls with its regulator is judged inside the
    # groups, so the difference being tested cannot decide it.
    within = values.copy()
    for side in ("a", "b"):
        members = group == side
        within[:, members] -= within[:, members].mean(axis=1, keepdims=True)
    within = pd.DataFrame(within, index=frame.index)
    masks = {
        side: [(group == side) & (donor == d) for d in design[f"donors_{side}"]]
        for side in ("a", "b")
    }

    def donor_means(row: np.ndarray, side: str) -> np.ndarray:
        # Without donors there is a single value: the mean of all its cells.
        return np.array([row[m].mean() for m in masks[side]] or [row[group == side].mean()])

    rows, too_few = [], 0
    for regulator, found in sorted(targets.items()):
        genes = sorted(g for g in found if g in varying)
        if regulator not in varying or len(genes) < MIN_TARGETS:
            too_few += 1
            continue
        own = scaled.loc[regulator].to_numpy()
        block = scaled.loc[genes].to_numpy()
        # Targets that fall when the regulator rises count in reverse.
        together = within.loc[genes].to_numpy() @ within.loc[regulator].to_numpy()
        signs = np.where(together >= 0, 1.0, -1.0)
        activity = (block * signs[:, None]).mean(axis=0)
        a, b = donor_means(activity, "a"), donor_means(activity, "b")
        row = {
            "regulator": regulator,
            "difference": float(b.mean() - a.mean()),
            "expression_difference": float(
                donor_means(own, "b").mean() - donor_means(own, "a").mean()
            ),
            "donors_a": [round(float(v), 4) for v in a] if masks["a"] else [],
            "donors_b": [round(float(v), 4) for v in b] if masks["b"] else [],
            "targets": sorted(
                (
                    {
                        "gene": gene, "effect": "up" if sign > 0 else "down",
                        "groups": "".join(sorted(found[gene])),
                        "difference": round(float(
                            donor_means(line, "b").mean() - donor_means(line, "a").mean()
                        ), 4),
                    }
                    for gene, sign, line in zip(genes, signs, block)
                ),
                key=lambda t: (-abs(t["difference"]), t["gene"]),
            ),
        }
        if design["testable"]:
            row["p_value"], row["low"], row["high"] = _donor_test(a, b, design["kind"] == "paired")
        rows.append(row)
    if design["testable"] and rows:
        for row, q in zip(rows, adjust_p_values(np.array([r["p_value"] for r in rows]))):
            row["q_value"] = float(q)
            row["changed"] = bool(q < 0.05 and abs(row["difference"]) >= MIN_EFFECT)
    rows.sort(key=lambda r: (not r.get("changed", False), -abs(r["difference"]), r["regulator"]))
    return {"tested": design["testable"], "rows": rows, "too_few_targets": too_few,
            "minimum_effect": MIN_EFFECT, "minimum_targets": MIN_TARGETS}


def compare_genes(
    frame: pd.DataFrame, cells: pd.DataFrame, design: dict, tf_names: set[str],
) -> dict:
    """Expression of every analyzed gene in each group, one value per donor."""
    group, donor = cells["group"].to_numpy(), cells["donor"].to_numpy()
    values = frame.to_numpy(dtype=float)
    spread = values.std(axis=1)
    means = {}
    for side in ("a", "b"):
        masks = [(group == side) & (donor == d) for d in design[f"donors_{side}"]] or [group == side]
        means[side] = np.column_stack([values[:, mask].mean(axis=1) for mask in masks])
    rows = []
    for index, gene in enumerate(frame.index):
        a, b = means["a"][index], means["b"][index]
        difference = float(b.mean() - a.mean())
        row = {
            "gene": gene, "regulator": gene.upper() in tf_names,
            "mean_a": round(float(a.mean()), 4), "mean_b": round(float(b.mean()), 4),
            "difference": round(difference, 4),
            "donors_a": [round(float(v), 4) for v in a] if design["donors_a"] else [],
            "donors_b": [round(float(v), 4) for v in b] if design["donors_b"] else [],
        }
        if design["testable"]:
            row["p_value"], _, _ = _donor_test(a, b, design["kind"] == "paired")
        rows.append(row)
    if design["testable"] and rows:
        for row, q, sd in zip(rows, adjust_p_values(np.array([r["p_value"] for r in rows])), spread):
            row["q_value"] = float(q)
            row["changed"] = bool(q < 0.05 and abs(row["difference"]) >= MIN_EFFECT * sd)
    rows.sort(key=lambda r: (-abs(r["difference"]), r["gene"]))
    return {"tested": design["testable"], "rows": rows}


def compare_pathways(genes: dict, spread: dict[str, float], species: str | None) -> dict:
    """Pathways among the genes that are higher in each group."""
    from .pathway_service import find_pathways, pathway_sources, prepare_background

    background = prepare_background([row["gene"] for row in genes["rows"]], species)
    if not background["available"]:
        return background
    # Without donors nothing is tested, so the size of the difference decides.
    changed = [
        row for row in genes["rows"]
        if (row["changed"] if genes["tested"] else abs(row["difference"]) >= MIN_EFFECT * spread[row["gene"]])
        and row["difference"]
    ]
    return {
        "available": True, "sources": pathway_sources(),
        "a": find_pathways(background, [row["gene"] for row in changed if row["difference"] < 0]),
        "b": find_pathways(background, [row["gene"] for row in changed if row["difference"] > 0]),
    }


def group_comparison_report(project_dir: Path) -> dict:
    manifest = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
    config = manifest.get("group_comparison")
    if not config:
        raise FileNotFoundError("This project has no differential network analysis.")
    public = {
        key: config.get(key)
        for key in (
            "group_column", "group_a", "group_b", "donor_column", "cell_type_column",
            "cell_type", "status", "total_cells", "cells_a", "cells_b", "design", "edges",
        )
    }
    selected = [
        m for m in SUPPORTED_ALGORITHMS if m in (manifest.get("selected_algorithms") or [])
    ]
    base = {"comparison": public, "methods": selected, "completed_methods": []}
    if config.get("status") != "prepared":
        return base
    paths = {m: project_dir / "results" / m / "result.json" for m in selected}
    paths = {m: p for m, p in paths.items() if p.is_file()}
    if not paths:
        return base
    from .pathway_service import manifest_species

    expression = Path(str(manifest["preprocessed_expression_path"]))
    marks = [ENGINE_VERSION, public, sorted(manifest.get("known_tf_gene_names") or []), manifest_species(manifest)]
    marks += [[str(p), p.stat().st_mtime_ns, p.stat().st_size] for p in [expression, *paths.values()]]
    key = hashlib.sha256(json.dumps(marks, sort_keys=True).encode()).hexdigest()[:32]
    cache = project_dir / "derived" / "group_comparison" / f"{key}.json"
    with _result_lock:
        try:
            return json.loads(cache.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
        results = {m: json.loads(p.read_text(encoding="utf-8")) for m, p in paths.items()}
        results = {m: r for m, r in results.items() if r.get("status") == "Completed"}
        if not results:
            return base
        frame = read_expression_frame(expression)
        cells = pd.read_csv(
            project_dir / "comparison" / "cells.csv", dtype=str, keep_default_na=False,
        )
        listed = {str(name).upper() for name in manifest.get("known_tf_gene_names") or []}
        gene_count = int((config.get("edges") or {}).get("gene_count") or 0)
        usable = usable_results(results)
        tf_names = {g.upper() for g in frame.index} & listed
        edges = compare_edges(usable, gene_count, tf_names)
        if edges:
            add_correlations(edges, frame, cells, config["design"])
        genes = compare_genes(frame, cells, config["design"], tf_names)
        report = {
            **base,
            "completed_methods": sorted(results),
            "tf_list_used": bool(tf_names),
            "known_regulators": sorted(g for g in frame.index if g.upper() in tf_names),
            "sat_out": sorted(set(results) - set(usable)),
            "regulators": compare_regulators(
                frame, cells, config["design"], regulator_targets(usable, tf_names),
            ) if usable else None,
            "edges": edges,
            "genes": genes,
            "pathways": compare_pathways(
                genes, dict(zip(frame.index, frame.to_numpy(dtype=float).std(axis=1))),
                manifest_species(manifest),
            ),
        }
        cache.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_json(cache, report)
        return report
