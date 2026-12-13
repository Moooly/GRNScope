import csv
import json
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest
from fastapi import HTTPException, Request, Response

from app.api.results import ExpressionReportRequest, get_expression_report
from app.services.demo_service import get_demo_project_root
from app.services.regulatory_activity import expression_report, target_percentiles


def test_rank_activity_uses_column_midrank_including_zero_ties():
    values = np.array([[1, 0, 0], [0, 0, 0], [3, 2, 0]], dtype=float)
    scores = target_percentiles(values, [0, 1])
    np.testing.assert_allclose(scores, [[.5, .25, .5], [0, .25, .5]])


def test_demo_sampling_lineages_and_missing_targets():
    root = get_demo_project_root()
    report = expression_report(root, "global", "FOXL2", ["AMH", "FOXL2", "SRY", "AMH", "absent"])
    assert report["targets"] == ["AMH", "SRY"]
    assert report["cells"] == 2000 and report["genes"] == 19
    assert len(report["ids"]) == len(report["activity"]) == len(report["embedding"]["x"]) == 1200
    assert 0 <= min(report["activity"]) <= max(report["activity"]) <= 1
    assert len(report["lineages"]) == 2
    assert all(len(t["bins"]) == 24 for t in report["lineages"])
    assert all(len(b["mean"]) == 4 for t in report["lineages"] for b in t["bins"])
    original = expression_report(root, "global", "FOXL2", [])
    assert original["ids"] == report["ids"]
    assert "activity" not in original
    exported = "".join(expression_report(root, "global", "FOXL2", ["AMH", "SRY"], export=True))
    records = list(csv.DictReader(exported.splitlines()))
    assert len(records) == 2000
    scores = {r["cell_id"]: float(r["target_rank_score"]) for r in records}
    np.testing.assert_allclose([scores[cell] for cell in report["ids"]], report["activity"], atol=1e-7)
    with pytest.raises(ValueError):
        expression_report(root, "global", "FOXL2", ["FOXL2", "AMH"])


def test_private_report_and_scope_isolation(tmp_path):
    owner = "test-report-owner-private"
    root = tmp_path / "example"
    root.mkdir()
    (root / "project.json").write_text(json.dumps({"owner_id": owner}))
    matrix = pd.DataFrame([[1, 0, 3], [2, 1, 0], [1, 2, 1]], index=list("ABC"))
    matrix.to_csv(root / "ExpressionData.csv")
    def request(headers):
        return Request({"type": "http", "method": "POST", "path": "/", "headers": headers})
    payload = ExpressionReportRequest(gene="A", targets=["B", "C"])
    with patch("app.api.results.PROJECTS_ROOT", tmp_path):
        with pytest.raises(HTTPException) as error:
            get_expression_report("example", payload, request([]), Response())
        assert error.value.status_code == 404
        response = Response()
        result = get_expression_report("example", payload, request([(b"x-grnscope-client-id", owner.encode())]), response)
        assert result["lineages"] == [] and result["cells"] == 3
        assert "no-store" in response.headers["Cache-Control"]
    with pytest.raises(FileNotFoundError):
        expression_report(root, "subset", "A", [])
    with pytest.raises(ValueError):
        expression_report(root, "../", "A", [])
    folder = root / "scopes" / "subset" / "preprocessed"
    folder.mkdir(parents=True)
    matrix.iloc[:, :2].to_csv(folder / "ExpressionData.csv")
    report = expression_report(root, "subset", "A", ["B", "C"])
    assert report["expression"] == [1, 0] and report["embedding"] is None



def test_cluster_pseudotime_aligns_with_cell_ids(tmp_path):
    (tmp_path / "project.json").write_text("{}")
    matrix = pd.DataFrame([[2, 3, 1, 4], [0, 0, 0, 1]], index=["A", "B"], columns=list("abcd"))
    matrix.to_csv(tmp_path / "ExpressionData.csv")
    (tmp_path / "PseudoTime.csv").write_text("cell,time\na,0\nb,1\nc,2\nd,3\n")
    folder = tmp_path / "scopes" / "subgroup" / "preprocessed"
    folder.mkdir(parents=True)
    matrix[["d", "c", "a"]].to_csv(folder / "ExpressionData.csv")
    report = expression_report(tmp_path, "subgroup", "A", [])
    assert report["lineages"][0]["time"] == [3, 2, 0]
    assert sum(b["n"] for b in report["lineages"][0]["bins"]) == 3
