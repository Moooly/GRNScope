"""Two groups that arrive as two expression files."""

import json
from pathlib import Path

import anndata as ad
import numpy as np
import pandas as pd
import pytest

from app.services.group_comparison_service import (
    GroupComparisonError, parse_comparison_config, prepare_group_comparison,
)


def matrix(cells, genes, seed, log=True):
    counts = np.random.default_rng(seed).poisson(4, (len(genes), len(cells))).astype(float)
    values = np.log1p(counts / counts.sum(0) * 1e4).round(4) if log else counts
    return pd.DataFrame(values, index=genes, columns=cells)


GENES = [f"G{i}" for i in range(30)]


def project(folder: Path, first, second, *, labels=None, swap=False, **config) -> dict:
    first.to_csv(folder / "one.csv")
    # Another delimiter and gene order must not matter.
    second.iloc[::-1].to_csv(folder / "two.csv", sep="\t")
    manifest = {
        "expression_path": str(folder / "one.csv"), "second_expression_path": str(folder / "two.csv"),
        "group_comparison": parse_comparison_config(json.dumps({
            "source": "files", "group_a": "healthy", "group_b": "disease",
            "first_file": "b" if swap else "a", "labels": "csv" if labels is not None else None, **config,
        })),
    }
    if labels is not None:
        labels.to_csv(folder / "labels.csv", index_label="cell_id")
        manifest["cell_labels_path"] = str(folder / "labels.csv")
    return manifest


def run(folder, manifest):
    changes = prepare_group_comparison(folder, manifest)
    return (pd.read_csv(changes["expression_path"], index_col=0),
            pd.read_csv(folder / "comparison/cells.csv", dtype=str, keep_default_na=False), changes)


@pytest.mark.parametrize("swap", [False, True])
def test_files_become_one_matrix_of_shared_genes(tmp_path: Path, swap) -> None:
    one = matrix([f"x{i}" for i in range(60)], GENES, 1)
    two = matrix([f"y{i}" for i in range(70)], [*GENES[3:], "ONLY2"], 2)
    joined, cells, changes = run(tmp_path, project(tmp_path, one, two, swap=swap))
    pd.testing.assert_frame_equal(joined, pd.concat([one.loc[GENES[3:]], two.loc[GENES[3:]]], axis=1))
    # The first file is the reference only when the user says so.
    assert cells["group"].tolist() == (["b"] * 60 + ["a"] * 70 if swap else ["a"] * 60 + ["b"] * 70)
    assert changes["group_comparison"]["design"]["kind"] == "none"
    assert changes["expression_full_path"] == str(tmp_path / "one.csv")
    assert not (tmp_path / "comparison/Combined.csv").exists()


def test_repeated_barcodes_stay_separate_cells(tmp_path: Path) -> None:
    ids = [f"AAAC{i}-1" for i in range(80)]
    labels = pd.DataFrame(
        {"donor": [f"d{i % 4}" for i in range(80)] * 2},
        index=[f"{g}:{c}" for g in ("healthy", "disease") for c in ids],
    )
    joined, cells, changes = run(tmp_path, project(
        tmp_path, matrix(ids, GENES, 1), matrix(ids, GENES, 2), labels=labels, donor_column="donor"))
    assert joined.shape == (30, 160) and cells["cell"].is_unique
    assert joined.columns[0] == "healthy:AAAC0-1" and joined.columns[-1] == "disease:AAAC79-1"
    assert changes["group_comparison"]["design"]["kind"] == "paired"


def test_problems_are_explained(tmp_path: Path) -> None:
    one = matrix([f"x{i}" for i in range(60)], GENES, 1)
    ids = [f"y{i}" for i in range(60)]
    for second, message in (
        (matrix(ids, GENES, 2, log=False), "different scales"),
        (matrix(ids, [f"ENSG{i}" for i in range(30)], 2), "share only 0 genes"),
        (matrix(ids[:20], GENES, 2), "at least 50"),
        (matrix(ids, [*GENES[:29], "G3"], 2), "more than once"),
    ):
        with pytest.raises(GroupComparisonError, match=message):
            run(tmp_path, project(tmp_path, one, second))
    wrong = pd.DataFrame({"donor": ["d1"]}, index=["nobody"])
    with pytest.raises(GroupComparisonError, match="IDs like x0"):
        run(tmp_path, project(tmp_path, one, matrix(ids, GENES, 2), labels=wrong, donor_column="donor"))


def test_anndata_files_bring_their_own_donors(tmp_path: Path) -> None:
    frames = [matrix([f"c{i}" for i in range(60)], GENES, seed) for seed in (1, 2)]
    for name, frame, prefix in zip(("one", "two"), frames, "pq"):
        ad.AnnData(
            frame.T, obs=pd.DataFrame({"patient": [f"{prefix}{i % 3}" for i in range(60)]}, index=frame.columns),
        ).write_h5ad(tmp_path / f"{name}.h5ad")
    frames[0].to_csv(tmp_path / "one.csv")
    manifest = {
        "expression_path": str(tmp_path / "one.csv"), "expression_source_path": str(tmp_path / "one.h5ad"),
        "second_expression_path": str(tmp_path / "two.h5ad"), "expression_matrix_layer": "X",
        "group_comparison": parse_comparison_config(json.dumps({
            "source": "files", "group_a": "healthy", "group_b": "disease", "labels": "h5ad",
            "donor_column": "patient"})),
    }
    joined, _, changes = run(tmp_path, manifest)
    design = changes["group_comparison"]["design"]
    assert design["kind"] == "unpaired" and design["donors_b"] == ["q0", "q1", "q2"]
    assert joined.shape == (30, 120)
