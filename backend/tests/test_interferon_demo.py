"""The bundled two-group demo is a normal, public and read-only project."""

import json
import zipfile
from pathlib import Path

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.api.client_identity import require_project_owner, require_project_reader
from app.config import INTERFERON_DEMO_ARCHIVE, INTERFERON_DEMO_ID
from app.services.group_comparison_service import SUPPORTED_ALGORITHMS, group_comparison_report
from app.services.regulatory_activity import expression_report
from app.services.interferon_demo_service import PROJECT_DIR_TOKEN, install_interferon_demo


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    return install_interferon_demo(projects_root=tmp_path_factory.mktemp("projects"))


def test_bundle_has_no_private_details() -> None:
    with zipfile.ZipFile(INTERFERON_DEMO_ARCHIVE) as bundle:
        names = bundle.namelist()
        assert "share.json" not in names
        assert not any(name.startswith(("/", "..")) or "/../" in name for name in names)
        for name in ("project.json", "metadata.json", "jobs.json"):
            text = bundle.read(name).decode()
            assert "owner_id" not in text and "/Users/" not in text and "/private/" not in text
            assert "expires_at" not in text


def test_installs_once_per_version_and_resolves_its_paths(demo) -> None:
    assert demo.name == INTERFERON_DEMO_ID
    project = json.loads((demo / "project.json").read_text())
    assert project["project_id"] == INTERFERON_DEMO_ID and project["is_demo"]
    assert project["preprocessed_expression_path"].startswith(str(demo))
    assert not any(PROJECT_DIR_TOKEN in p.read_text() for p in demo.rglob("*.json"))
    (demo / "kept").touch()
    install_interferon_demo(projects_root=demo.parent)
    assert (demo / "kept").exists()
    (demo / ".demo-version").write_text("older")
    install_interferon_demo(projects_root=demo.parent)
    assert not (demo / "kept").exists()


def test_everyone_can_read_it_and_nobody_can_change_it(demo) -> None:
    visitor = Request({"type": "http", "headers": []})
    require_project_reader(demo, "any-visitor-at-all", visitor)
    with pytest.raises(HTTPException):
        require_project_owner(demo, "any-visitor-at-all")
    private = demo.parent / "0123456789ab"
    private.mkdir()
    (private / "project.json").write_text('{"owner_id": "someone-else-entirely"}')
    with pytest.raises(HTTPException):
        require_project_reader(private, "any-visitor-at-all", visitor)


def test_shows_the_known_interferon_response(demo) -> None:
    report = group_comparison_report(demo)
    assert set(report["completed_methods"]) == set(SUPPORTED_ALGORITHMS)
    assert report["comparison"]["design"]["kind"] == "paired"
    assert len(report["comparison"]["design"]["donors_a"]) == 8
    changed = {row["regulator"]: row for row in report["regulators"]["rows"] if row["changed"]}
    # The factors that carry the interferon signal must come out on that side.
    for regulator in ("STAT1", "IRF7"):
        assert changed[regulator]["difference"] > 0
    # The help page quotes these numbers.
    assert (len(changed), len(report["regulators"]["rows"])) == (18, 28)
    edges = report["edges"]
    found = [e for e in edges["changed"] if e["regulator"] and len(e["methods"]) >= 2]
    share = edges["noise"]["within"]["regulator"][1] / edges["noise"]["between"]["regulator"][1]
    assert (len(found), round(len(found) * share)) == (30, 17)
    assert edges["similarity"]["within"] > edges["similarity"]["between"]
    genes = {row["gene"]: row for row in report["genes"]["rows"]}
    assert genes["ISG15"]["changed"] and genes["ISG15"]["difference"] > 3


def test_each_group_shows_its_own_cells(demo) -> None:
    levels = {}
    for scope, prefix in (("group_a", "ctrl"), ("group_b", "stim")):
        report = expression_report(demo, scope, "IRF7", [])
        assert report["cells"] == 800 and report["label"] == "Log-normalized expression"
        assert all(cell.startswith(prefix) for cell in report["ids"])
        levels[scope] = report["nonzero"]
    assert levels["group_b"] > levels["group_a"]
    for method in SUPPORTED_ALGORITHMS:
        result = json.loads((demo / "results" / method / "result.json").read_text())
        assert "global" not in result["scopes"]
        for scope in ("group_a", "group_b"):
            assert Path(result["scopes"][scope]["ranked_edges_path"]).is_file()
