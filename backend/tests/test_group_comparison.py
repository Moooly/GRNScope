import json
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from app.services import group_comparison_service as service
from app.services.group_comparison_service import (
    GroupComparisonError, balanced_scopes, changed_pairs, clean_label, compare_edges,
    compare_regulators, dataset_folder, dataset_id, donor_design, parse_comparison_config, prepare_comparison_scopes,
    prepare_group_comparison, rank_cutoffs, read_csv_labels, regulator_targets, select_cells,
    summarize_label_columns,
)
from app.services.job_service import build_algorithm_scopes, prepare_scope_manifest
from app.services.perturbation_service import _celloracle_result

CONFIG = {
    "source": "csv", "group_column": "condition", "group_a": "healthy", "group_b": "disease",
    "donor_column": "donor", "cell_type_column": None, "cell_type": None,
}


def make_cells(counts: dict[tuple[str, str], int]) -> pd.DataFrame:
    rows = [(f"c{i}", g, d) for i, (g, d) in enumerate(k for k, n in counts.items() for _ in range(n))]
    return pd.DataFrame(rows, columns=["cell", "group", "donor"])


def test_labels_read_the_same_from_text_and_numbers() -> None:
    assert [clean_label(v) for v in (107, 107.0, np.float64(107), " 107 ", "NA", None, float("nan"))] == [
        "107", "107", "107", "107", "", "", ""]


@pytest.mark.parametrize("change, message", [
    ({"group_b": ""}, "two groups"), ({"group_b": "healthy"}, "different groups"),
    ({"donor_column": "condition"}, "different columns"), ({"cell_type_column": "type"}, "cell type"),
    ({"source": "other"}, "CSV"),
])
def test_settings_are_checked(change, message) -> None:
    with pytest.raises(GroupComparisonError, match=message):
        parse_comparison_config(json.dumps({**CONFIG, **change}))
    assert parse_comparison_config("") is None
    assert parse_comparison_config(json.dumps(CONFIG)) == CONFIG


def test_label_summary_skips_measurements_and_ids() -> None:
    frame = pd.DataFrame({
        "stim": ["a", "b"] * 150, "donor": [1, 2, 3] * 100,
        "score": np.linspace(0, 1, 300), "barcode": [f"x{i}" for i in range(300)],
    })
    summary = summarize_label_columns(frame)
    assert [c["name"] for c in summary["columns"]] == ["stim", "donor"]
    assert summary["columns"][1]["levels"] == ["1", "2", "3"]
    assert sum(row[-1] for row in summary["rows"]) == 300 and len(summary["rows"]) == 6


def test_cells_are_matched_by_id_and_filtered(tmp_path: Path) -> None:
    cells = [f"c{i}" for i in range(130)]
    lines = [f"{c},{'healthy' if i < 60 else 'disease' if i < 120 else 'other'},d{i % 4}"
             for i, c in enumerate(cells)]
    path = tmp_path / "labels.csv"
    path.write_text("donor_note,condition,donor\n".replace("donor_note", "cell_id") + "\n".join(reversed(lines)))
    chosen = select_cells(read_csv_labels(path), cells, CONFIG)
    assert chosen["cell"].tolist() == cells[:120]
    assert chosen["column"].tolist() == list(range(1, 121))
    with pytest.raises(GroupComparisonError, match="None of the cell IDs"):
        select_cells(read_csv_labels(path), ["x1", "x2"], CONFIG)
    with pytest.raises(GroupComparisonError, match="10 usable cells"):
        select_cells(read_csv_labels(path), cells, {**CONFIG, "group_b": "other"})
    path.write_text(path.read_text() + "\n" + lines[0])
    with pytest.raises(GroupComparisonError, match="more than once"):
        select_cells(read_csv_labels(path), cells, CONFIG)


def test_design_uses_donors_and_never_mixes_dependent_ones() -> None:
    both = {(g, d): 20 for g in "ab" for d in "123"}
    assert donor_design(make_cells(both))["kind"] == "paired"
    apart = {**{("a", d): 20 for d in "123"}, **{("b", d): 20 for d in "456"}}
    assert donor_design(make_cells(apart))["kind"] == "unpaired"
    # One shared donor is left out rather than counted as two people.
    one = donor_design(make_cells({**apart, ("b", "1"): 20, ("a", "7"): 20}))
    assert one["kind"] == "unpaired" and "1" not in one["donors_a"] + one["donors_b"]
    small = donor_design(make_cells({**both, ("b", "3"): 4}))
    assert not small["testable"] and small["kind"] == "few"
    assert donor_design(make_cells({("a", ""): 60, ("b", ""): 60}))["kind"] == "none"


def test_scopes_have_equal_cells_per_donor_and_halves_inside_each_group() -> None:
    cells = make_cells({("a", "1"): 90, ("b", "1"): 31, ("a", "2"): 25, ("b", "2"): 60,
                        ("a", "3"): 40, ("b", "3"): 41})
    scopes = balanced_scopes(cells, donor_design(cells))
    assert {len(scopes[s]) for s in ("group_a", "group_b")} == {31 + 25 + 40}
    for donor, count in (("1", 31), ("2", 25), ("3", 40)):
        for scope in ("group_a", "group_b"):
            assert (cells.loc[scopes[scope], "donor"] == donor).sum() == count
    for side in "ab":
        one, two = scopes[f"half_{side}1"], scopes[f"half_{side}2"]
        assert len(one) == len(two) == 15 + 12 + 20 and not set(one) & set(two)
        assert set(one + two) <= set(scopes[f"group_{side}"])
        assert (cells.loc[one, "donor"].value_counts() == cells.loc[two, "donor"].value_counts()).all()
    assert scopes == balanced_scopes(cells, donor_design(cells))


def write_project(tmp_path: Path) -> dict:
    rng = np.random.default_rng(1)
    cells = [f"c{i}" for i in range(200)]
    frame = pd.DataFrame(rng.poisson(3, (6, 200)), index=[f"G{i}" for i in range(6)], columns=cells)
    frame.loc["G5", cells[:80]] = 0  # Silent in the first group.
    frame.to_csv(tmp_path / "expression.csv")
    pd.DataFrame({
        "cell_id": cells, "condition": ["healthy"] * 80 + ["disease"] * 90 + ["other"] * 30,
        "donor": [f"d{i % 4}" for i in range(200)],
    }).to_csv(tmp_path / "labels.csv", index=False)
    (tmp_path / "time.csv").write_text("PseudoTime\n" + "\n".join(str(i / 200) for i in range(200)))
    return {
        "expression_path": str(tmp_path / "expression.csv"),
        "cell_labels_path": str(tmp_path / "labels.csv"),
        "pseudotime_path": str(tmp_path / "time.csv"), "group_comparison": dict(CONFIG),
    }


def test_preparation_keeps_compared_cells_and_their_pseudotime(tmp_path: Path) -> None:
    manifest = write_project(tmp_path)
    changes = prepare_group_comparison(tmp_path, manifest)
    matrix = pd.read_csv(changes["expression_path"], index_col=0)
    original = pd.read_csv(tmp_path / "expression.csv", index_col=0)
    pd.testing.assert_frame_equal(matrix, original.iloc[:, :170])
    assert changes["expression_full_path"] == manifest["expression_path"]
    # Positional pseudotime must follow its own cell after cells are dropped.
    time = pd.read_csv(changes["pseudotime_path"], index_col=0)
    assert time.index.tolist() == original.columns[:170].tolist()
    assert time.iloc[169, 0] == pytest.approx(169 / 200)
    prepared = changes["group_comparison"]
    assert (prepared["cells_a"], prepared["cells_b"], prepared["total_cells"]) == (80, 90, 200)

    summary = prepare_comparison_scopes(
        tmp_path, {**manifest, **changes}, Path(changes["expression_path"]))
    assert summary["genes_left_out"] == ["G5"] and summary["gene_count"] == 5
    shapes = {pd.read_csv(tmp_path / "scopes" / s / "ExpressionData.raw.csv", index_col=0).shape
              for s in ("group_a", "group_b")}
    assert shapes == {(5, summary["cells_per_group"])}


def edge(source, target, rank, seen=5):
    return {"source": source, "target": target, "mean_rank": rank, "observed_runs": seen, "run_count": 5}


def result(a, b, *halves):
    names = ("group_a", "group_b", *service.HALF_SCOPES)
    scopes = zip(names, (a, b, *(halves or [()] * 4)))
    return {"status": "Completed", "scopes": {
        name: {"status": "Completed", "top_edges": list(edges),
               "confidence_summary": {"max_regulators_per_target": 25}} for name, edges in scopes}}


def test_edges_change_only_across_a_wide_rank_gap() -> None:
    assert rank_cutoffs(100) == (5, 20) and rank_cutoffs(19) == (4, 12)
    strong, weak = 5, 20
    first = {("A", "B"): {"rank": 2}, ("A", "C"): {"rank": 4}, ("A", "D"): {"rank": 6}}
    second = {("A", "B"): {"rank": 21}, ("A", "C"): {"rank": 15}, ("A", "E"): {"rank": 1}}
    assert changed_pairs((first, 26), (second, 26), strong, weak) == {("A", "B"): "a", ("A", "E"): "b"}


def test_edge_report_counts_agreement_and_noise() -> None:
    link, other = [edge("G", "TF", 1)], [edge("P", "Q", 1)]
    results = {
        "PEARSON": result([*link, edge("X", "Y", 1)], [edge("P", "Q", 2)], link, link, other, []),
        "GENIE3": result([edge("TF", "G", 2)], [edge("X", "Y", 1), *other], link, link, other, []),
    }
    report = compare_edges(results, 100, {"TF"})
    rows = {(r["source"], r["target"]): r for r in report["changed"]}
    # The methods disagree about which group has X–Y, so it is not reported.
    assert set(rows) == {("TF", "G"), ("P", "Q")}
    assert rows["TF", "G"]["directed"] and rows["TF", "G"]["side"] == "a" and rows["TF", "G"]["regulator"]
    assert not rows["P", "Q"]["regulator"] and not rows["P", "Q"]["directed"]
    assert rows["TF", "G"]["ranks"] == {"PEARSON": [1.0, None], "GENIE3": [2.0, None]}
    # The halves of A agree. Those of B differ in P–Q, which has no regulator.
    assert report["noise"]["within"] == {"regulator": [0, 0], "all": [0.5, 0.5]}
    assert report["noise"]["between"] == {"regulator": [1, 1], "all": [1.5, 1.5]}
    assert report["similarity"] == {"strongest": 100, "within": 0.5, "between": 0}
    # Without the halves the changes are still shown, only without this check.
    del results["GENIE3"]["scopes"]["half_b2"]
    partial = compare_edges(results, 100, {"TF"})
    assert partial["changed"] == report["changed"] and partial["noise"] is None


def test_a_regulator_is_written_first_but_gets_no_arrow_it_did_not_earn() -> None:
    results = {"GENIE3": result([edge("G", "TF", 1), edge("TF", "H", 1)], [])}
    rows = compare_edges(results, 100, {"TF"})["changed"]
    assert [(r["source"], r["target"], r["directed"]) for r in rows] == [
        ("TF", "G", False), ("TF", "H", True)]


def test_unlisted_runs_count_as_the_lowest_rank() -> None:
    assert service.average_rank(edge("A", "B", 1.0, seen=1), 26) == pytest.approx(21)


def simulate(effect: float, seed: int, donors: int = 5):
    rng = np.random.default_rng(seed)
    cells = make_cells({(g, d): 40 for g in "ab" for d in [str(i) for i in range(donors)]})
    level = {d: rng.normal(0, 0.6) for d in cells["donor"].unique()}
    drive = rng.normal(size=len(cells)) + cells["donor"].map(level).to_numpy()
    drive = drive + effect * (cells["group"] == "b").to_numpy()
    rows = {"TF": drive + rng.normal(0, 0.5, len(cells))}
    rows |= {f"up{i}": drive + rng.normal(0, 0.5, len(cells)) for i in range(4)}
    rows |= {f"down{i}": -drive + rng.normal(0, 0.5, len(cells)) for i in range(3)}
    frame = pd.DataFrame(rows).T
    frame.columns = cells["cell"]
    targets = {"TF": {g: {"a"} for g in rows if g != "TF"}}
    return compare_regulators(frame, cells, donor_design(cells), targets)


def test_regulator_test_uses_donors_and_target_direction() -> None:
    row = simulate(1.5, 3)["rows"][0]
    assert row["changed"] and row["difference"] > 0.8 and row["low"] < row["difference"] < row["high"]
    assert {t["gene"][:2]: t["effect"] for t in row["targets"]} == {"up": "up", "do": "down"}
    assert len(row["donors_a"]) == 5
    calls = [simulate(0, seed)["rows"][0]["p_value"] < 0.05 for seed in range(100)]
    assert sum(calls) <= 11


def test_genes_and_correlations_use_donors() -> None:
    rng = np.random.default_rng(4)
    cells = make_cells({(g, d): 40 for g in "ab" for d in "12345"})
    is_b = (cells["group"] == "b").to_numpy()
    base, own = rng.normal(size=len(cells)), rng.normal(size=len(cells))
    # Every donor has its own level of both genes. That must not look like a link.
    level = cells["donor"].astype(float).to_numpy() * 5
    frame = pd.DataFrame({
        "TF": base + level, "G": np.where(is_b, base, own) + level, "UP": own + 3 * is_b,
    }).T
    frame.columns = cells["cell"]
    design = donor_design(cells)
    edges = {"changed": [{"source": "TF", "target": "G"}]}
    service.add_correlations(edges, frame, cells, design)
    low, high = edges["changed"][0]["correlation"]
    assert abs(low) < 0.2 and high > 0.99
    genes = service.compare_genes(frame, cells, design, {"TF"})["rows"]
    assert genes[0]["gene"] == "UP" and genes[0]["changed"] and genes[0]["difference"] > 2.5
    assert not any(row["changed"] for row in genes[1:]) and len(genes[0]["donors_a"]) == 5


def test_without_enough_donors_there_is_no_p_value() -> None:
    report = simulate(1.5, 3, donors=2)
    assert not report["tested"]
    assert "p_value" not in report["rows"][0] and "changed" not in report["rows"][0]


def test_targets_belong_to_the_three_best_average_regulators() -> None:
    names = {"T1", "T2", "T3", "T4"}
    first = [edge("X", "G", 1), edge("T1", "G", 2), edge("T2", "G", 3), edge("T3", "G", 9), edge("T4", "G", 8)]
    second = [edge("T3", "G", 1), edge("T1", "G", 2), edge("T2", "G", 3)]
    one = regulator_targets({"PEARSON": result(first, [])}, names)
    assert one == {"T1": {"G": {"a"}}, "T2": {"G": {"a"}}, "T4": {"G": {"a"}}}
    # T4 is unlisted by the second method, so it falls behind T3. X is no TF.
    both = regulator_targets({"PEARSON": result(first, []), "GENIE3": result(second, first)}, names)
    assert {t for t, genes in both.items() if "a" in genes["G"]} == {"T1", "T2", "T3"}
    assert "X" in regulator_targets({"PEARSON": result(first, [])}, set())


def _two_dataset_project(root: Path) -> dict:
    """120 cells: 60 per group, with pseudotime and clusters for all of them."""
    names = [f"{g}{i}" for g in "ab" for i in range(60)]
    rng = np.random.default_rng(1)
    frame = pd.DataFrame(rng.random((6, 120)), index=[f"G{i}" for i in range(6)], columns=names)
    (root / "comparison").mkdir(parents=True)
    pd.DataFrame({"cell": names, "group": [n[0] for n in names], "donor": ""}).to_csv(
        root / "comparison" / "cells.csv", index=False)
    preprocessed = root / "preprocessed" / "ExpressionData.csv"
    preprocessed.parent.mkdir()
    frame.to_csv(preprocessed)
    # The second lineage exists in group a only.
    pd.DataFrame(
        {"L1": range(120), "L2": [i if i < 60 else None for i in range(120)]}, index=names,
    ).to_csv(root / "time.csv", na_rep="NA")
    pd.DataFrame({"cluster": ["x", "y"] * 60}, index=names).to_csv(root / "clusters.csv", index_label="cell_id")
    manifest = {
        "project_id": root.name, "preprocessing": {"matrix_state": "raw"},
        "pseudotime_path": str(root / "time.csv"), "cluster_labels_path": str(root / "clusters.csv"),
        "group_comparison": {
            "group_a": "Healthy", "group_b": "Disease", "design": {"kind": "none"},
        },
    }
    manifest["group_comparison"]["edges"] = prepare_comparison_scopes(root, manifest, preprocessed)
    (root / "project.json").write_text(json.dumps(manifest))
    return manifest


def test_each_dataset_is_a_project_of_its_own(tmp_path: Path) -> None:
    root = tmp_path / "abc"
    _two_dataset_project(root)
    for group, lineages in (("a", ["L1", "L2"]), ("b", ["L1"])):
        folder = dataset_folder(root, group)
        assert str(folder.relative_to(tmp_path)) == dataset_id("abc", group)
        own = json.loads((folder / "project.json").read_text())
        assert "group_comparison" not in own and own["preprocessing"]["matrix_state"] == "log_normalized"
        time = pd.read_csv(own["pseudotime_path"], index_col=0)
        clusters = pd.read_csv(own["cluster_labels_path"], index_col=0)
        assert list(time.columns) == lineages
        for table in (time, clusters):
            assert len(table) == 60 and {str(cell)[0] for cell in table.index} == {group}
    # Repacked projects leave these folders out. They return on demand.
    shutil.rmtree(root / "scopes")
    assert (dataset_folder(root, "b") / "project.json").is_file()
    ordinary = tmp_path / "ordinary"
    ordinary.mkdir()
    (ordinary / "project.json").write_text("{}")
    assert dataset_folder(ordinary, "a") == ordinary


def test_every_method_runs_on_each_dataset_and_never_on_both(tmp_path: Path) -> None:
    manifest = _two_dataset_project(tmp_path / "abc")
    for method, halves in (("GENIE3", 4), ("SCODE", 0), ("CELLORACLE", 0)):
        scopes = build_algorithm_scopes(manifest, method)
        assert [s.label for s in scopes[:2]] == ["Healthy", "Disease"]
        assert [s.scope_type for s in scopes] == ["group", "group"] + ["half"] * halves
    scope = build_algorithm_scopes(manifest, "SCODE")[1]
    prepared = prepare_scope_manifest(
        tmp_path / "abc", manifest, scope, has_cluster_scopes=True, algorithm_id="SCODE")
    assert "group_b" in prepared["pseudotime_path"] and "group_b" in prepared["expression_path"]


def test_perturbation_reads_the_network_of_its_dataset(tmp_path: Path) -> None:
    root = tmp_path / "abc"
    _two_dataset_project(root)
    result = root / "results" / "CELLORACLE" / "result.json"
    result.parent.mkdir(parents=True)
    result.write_text(json.dumps({"status": "Completed", "ranked_edges_path": "a.csv", "scopes": {
        "group_a": {"status": "Completed", "ranked_edges_path": "a.csv"},
        "group_b": {"status": "Skipped"},
    }}))
    assert _celloracle_result(dataset_folder(root, "a"))["ranked_edges_path"] == "a.csv"
    with pytest.raises(FileNotFoundError):
        _celloracle_result(dataset_folder(root, "b"))
