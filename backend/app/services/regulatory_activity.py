"""Descriptive, within-cell target ranks using only the current project's matrix."""
import csv
from io import StringIO
from pathlib import Path
from threading import Lock

import numpy as np
from scipy.stats import rankdata
from sklearn.decomposition import PCA

from .gene_ordering_service import _read_pseudotime_frame, GeneOrderingGenerationError
from .group_comparison_service import GROUP_SCOPES, dataset_folder
from .matrix_transformation_service import detect_delimiter, read_expression_frame
from .visualization_context_service import (
    _analysis_expression_path, _expression_label, _pseudotime_path, read_manifest_for_visualization,
)

# Bound simultaneous dense matrix reads within each API process.
_matrix_lock = Lock()


def target_percentiles(values: np.ndarray, targets: list[int]) -> np.ndarray:
    """0 = lowest, 1 = highest. Average ties including zeros. Chunk temporary ranks."""
    genes, cells = values.shape
    if genes < 2 or not targets:
        raise ValueError("Rank scoring needs targets and at least two genes.")
    result = np.empty((len(targets), cells))
    step = max(1, 500_000 // genes)
    for start in range(0, cells, step):
        block = slice(start, start + step)
        ranks = rankdata(values[:, block], axis=0, method="average")
        result[:, block] = (ranks[targets] - 1) / (genes - 1)
    return result


def _numbers(array):
    return [round(float(v), 7) if np.isfinite(v) else None for v in array]


def _embedding(matrix, indices):
    # Project the same displayed cells regardless of the selected regulator.
    data = matrix[:, indices]
    if min(data.shape) < 3:
        return None
    variance = np.var(data, axis=1)
    selected = np.argsort(-variance, kind="stable")[:200]
    selected = selected[variance[selected] > 0]
    if len(selected) < 2:
        return None
    x = data[selected].T
    x = (x - x.mean(axis=0)) / x.std(axis=0)
    model = PCA(n_components=2, svd_solver="randomized", random_state=42)
    coords = model.fit_transform(x)
    return {"x": _numbers(coords[:, 0]), "y": _numbers(coords[:, 1]),
            "variance": _numbers(model.explained_variance_ratio_), "genes": len(selected)}


def _trends(time, arrays):
    valid = np.isfinite(time)
    if valid.sum() < 3:
        return []
    lo, hi = time[valid].min(), time[valid].max()
    if hi <= lo:
        return []
    bins = np.minimum(23, np.floor(24 * (time[valid] - lo) / (hi - lo))).astype(int)
    rows = []
    for index in np.unique(bins):
        subset = np.flatnonzero(valid)[bins == index]
        rows.append({"bin": int(index), "time": float(time[subset].mean()), "n": len(subset),
                     "mean": _numbers(arrays[:, subset].mean(axis=1)),
                     "quartiles": _numbers(np.quantile(arrays[0, subset], [.25, .75]))})
    return rows


def _cell_csv(ids, gene, expression, targets, scores):
    """Stream the full result without holding a second copy of the CSV in RAM."""
    buffer = StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["cell_id", "gene", "expression", *(["target_rank_score", "targets"] if targets else [])])
    target_list = ";".join(targets)
    for i, cell in enumerate(ids):
        row = [cell, gene, expression[i]]
        if targets:
            row.extend([scores[i], target_list])
        writer.writerow(row)
        if buffer.tell() >= 65536:
            yield buffer.getvalue()
            buffer.seek(0)
            buffer.truncate()
    if buffer.tell():
        yield buffer.getvalue()


def expression_report(project_dir: Path, scope: str, gene: str, requested: list[str], *, export=False):
    if scope in GROUP_SCOPES:
        # One dataset of two is read like a project of its own.
        folder = dataset_folder(project_dir, scope[-1])
        if folder == project_dir:
            raise FileNotFoundError("Expression data is unavailable for this scope.")
        project_dir, scope = folder, "global"
    manifest = read_manifest_for_visualization(project_dir)
    matrix_path, prepared = _analysis_expression_path(project_dir, manifest)
    path = matrix_path
    if scope != "global":
        if Path(scope).name != scope or scope in {".", ".."} or not scope:
            raise ValueError("Invalid network scope.")
        folder = project_dir / "scopes" / scope
        path = folder / "preprocessed" / "ExpressionData.csv"
        prepared = path.is_file()
        if not prepared:
            path = folder / "ExpressionData.raw.csv"
    if not path or not path.is_file():
        raise FileNotFoundError("Expression data is unavailable for this scope.")

    with _matrix_lock:
        frame = read_expression_frame(path)
        if gene not in frame.index:
            raise ValueError("This gene is absent from the analysis matrix.")
        targets = [t for t in dict.fromkeys(requested) if t != gene and t in frame.index]
        if requested and len(targets) < 2:
            raise ValueError("At least two distinct targets must match the analysis matrix.")
        matrix = frame.to_numpy(dtype=float)
        if not np.isfinite(matrix).all():
            raise ValueError("The matrix contains non-finite expression values.")
        genes, cells = matrix.shape
        indices = np.arange(cells)
        if cells > 1200:
            indices = np.sort(np.random.default_rng(42).choice(cells, 1200, replace=False))
        expression = frame.loc[gene].to_numpy(dtype=float)
        if targets:
            ranks = target_percentiles(matrix, [frame.index.get_loc(t) for t in targets])
            activity = ranks.mean(axis=0)
        if export:
            return _cell_csv(frame.columns, gene, expression.copy(), targets, activity if targets else None)
        rows = expression[None, :]
        report = {
            "gene": gene, "targets": targets, "genes": genes, "cells": cells,
            "label": _expression_label(manifest, preprocessed=prepared),
            "ids": frame.columns[indices].tolist(), "expression": _numbers(expression[indices]),
            "quantiles": _numbers(np.quantile(expression, [0, .25, .5, .75, 1])),
            "nonzero": int(np.count_nonzero(expression)), "lineages": [],
        }
        if targets:
            rows = np.vstack((activity, expression, ranks))
            report.update(activity=_numbers(activity[indices]), embedding=_embedding(matrix, indices),
                          target_means=_numbers(ranks.mean(axis=1)),
                          activity_quantiles=_numbers(np.quantile(activity, [0, .25, .5, .75, 1])))
        time_path = _pseudotime_path(project_dir, manifest)
        if time_path:
            try:
                # Pseudotime belongs to the full project. Resolve even unnamed,
                # position-based trajectories in the original column order first.
                cell_ids = frame.columns
                if scope != "global" and matrix_path:
                    with matrix_path.open(encoding="utf-8-sig", newline="") as stream:
                        header = next(csv.reader(stream, delimiter=detect_delimiter(matrix_path)), [])
                    cell_ids = [cell.strip() for cell in header[1:]]
                time = _read_pseudotime_frame(time_path, cell_ids)
                for name in time:
                    values = time[name].reindex(frame.columns).to_numpy(dtype=float)
                    bins = _trends(values, rows)
                    if bins:
                        report["lineages"].append({"name": str(name), "bins": bins,
                                                    "time": _numbers(values[indices])})
            except (OSError, csv.Error, GeneOrderingGenerationError):
                report["time_unavailable"] = True
        return report
