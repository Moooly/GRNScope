"""Responses stay small, private and inside their own project."""
import gzip
import json
from pathlib import Path

import pytest
from fastapi import Response
from starlette.requests import Request

from app.api import perturbations, project_reads, projects, results
from app.services import visualization_context_service as context

OWNER = "owner-0123456789abcdef"


def request(*headers):
    return Request({"type": "http", "method": "GET", "scheme": "http", "path": "/", "query_string": b"",
                    "headers": [(b"x-grnscope-client-id", OWNER.encode()), *headers]})


def write(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))


@pytest.fixture
def root(tmp_path, monkeypatch):
    for module in (project_reads, projects, results):
        monkeypatch.setattr(module, "PROJECTS_ROOT", tmp_path)
    monkeypatch.setattr(project_reads, "list_project_directories", lambda: sorted(tmp_path.iterdir()))
    for name, owner in (("mine", OWNER), ("theirs", "someone-else-0123456789")):
        write(tmp_path / name / "project.json", {
            "project_id": name, "project_name": name, "owner_id": owner, "notification_email": "a@b.c",
        })
        write(tmp_path / name / "jobs.json", [{"job_id": "j", "overall_status": "Completed", "tasks": [
            {"algorithm_id": "PIDC", "status": "Completed", "run_metadata": {"run-1": {"seed": 1}}},
        ]}])
        write(tmp_path / name / "results" / "PIDC" / "result.json", {"algorithm_id": "PIDC", "top_edges": [
            {"source": "A", "target": "B", "score": 1, "rank": 1},
        ]})
    # Matches the uppercased form of the path on a case-sensitive disk.
    write(tmp_path / "THEIRS" / "RESULTS" / "PIDC" / "result.json", {"algorithm_id": "PIDC", "top_edges": []})
    return tmp_path


def batch(algorithms, *headers):
    return results.get_algorithm_results_batch("mine", request(*headers), Response(), algorithms=algorithms)


@pytest.mark.parametrize("algorithm", ["../../theirs/results/PIDC", "..", "a\\b"])
def test_a_batch_cannot_read_another_project(root, algorithm):
    assert json.loads(batch(algorithm).body)["results"] == {}


def test_batches_are_compressed_once_and_revalidated(root):
    plain = batch("PIDC")
    packed = batch("PIDC", (b"accept-encoding", b"gzip"))
    assert json.loads(plain.body)["results"]["PIDC"]["edge_count"] == 1
    assert packed.headers["content-encoding"] == "gzip"
    assert gzip.decompress(packed.body) == plain.body
    unchanged = batch("PIDC", (b"if-none-match", packed.headers["etag"].encode()))
    assert unchanged.status_code == 304 and not unchanged.body
    # A rerun must never be answered from the cache.
    write(root / "mine/results/PIDC/result.json", {"algorithm_id": "PIDC", "top_edges": []})
    assert batch("PIDC").headers["etag"] != packed.headers["etag"]


def test_public_demo_responses_never_carry_a_visitor_id():
    reply = results.get_algorithm_results_batch("demo", request(), Response(), algorithms="PIDC", limit=1)
    assert reply.headers["cache-control"].startswith("public") and "set-cookie" not in reply.headers


def test_debug_metadata_stays_out_of_polled_responses(root):
    listed = project_reads.list_projects(request(), Response())["projects"]
    assert [item["id"] for item in listed if not item.get("isDemo")] == ["mine"]
    replies = [
        listed, project_reads.get_project("mine", request(), Response()),
        project_reads.get_project_status("mine", request(), Response()),
        results.get_project_results("mine", request(), Response()),
    ]
    assert "run_metadata" not in json.dumps(replies)


def test_rename_does_not_return_private_fields(root):
    reply = projects.update_project_name(
        "mine", projects.UpdateProjectNameRequest(project_name="New"), request(), Response())
    assert reply["project"]["project_name"] == "New"
    assert not {"owner_id", "notification_email"} & set(reply["project"])


def test_gene_list_requests_skip_the_simulation_result():
    full, short = (
        perturbations.get_project_perturbations("demo", request(), Response(), genes_only=flag)["perturbations"]
        for flag in (False, True)
    )
    assert full["latest_result"] and short == {**full, "latest_result": None}


def test_trajectory_layout_survives_a_restart(tmp_path, monkeypatch):
    for name in ("e.csv", "p.csv"):
        (tmp_path / name).write_text("x")
    calls = []
    monkeypatch.setattr(context, "_build_trajectory_embedding", lambda *_: calls.append(1) or {"points": [0.1]})

    def load():
        context._trajectory_embedding_cache.clear()
        return context._cached_trajectory_embedding(
            expression_path=tmp_path / "e.csv", pseudotime_path=tmp_path / "p.csv",
            expression=None, pseudotime=None, cache_dir=tmp_path / "derived")

    assert load() == load() == {"points": [0.1]}
    assert len(calls) == 1


def test_compact_batch_matches_regular_response_and_keeps_caches_separate(root):
    write(root / "mine/results/PIDC/result.json", {
        "algorithm_id": "PIDC", "top_edges": [
            {"source": "A", "target": "B", "score": 0.9, "rank": 1, "evidence_ci_lower": None},
            {"source": "C", "target": "B", "score": 0.6, "rank": 2, "evidence_ci_lower": 0.3},
        ],
    })
    regular = batch("PIDC")
    compact = results.get_algorithm_results_batch("mine", request(), Response(), algorithms="PIDC", compact=True)
    assert compact.headers["etag"] != regular.headers["etag"]
    assert compact.headers["cache-control"] == "private, no-cache"
    item = json.loads(compact.body)["results"]["PIDC"]
    fields = item.pop("edge_fields")
    item["top_edges"] = [dict(zip(fields, row, strict=True)) for row in item["top_edges"]]
    assert item == json.loads(regular.body)["results"]["PIDC"]
    assert batch("PIDC").body == regular.body
    assert batch("PIDC", (b"accept-encoding", b"gzip;q=0")).body == regular.body


def test_compact_scopes_retain_optional_fields_and_row_order():
    rows = [{"source": "A", "target": "B"}, {"source": "C", "target": "B"}]
    mixed = [rows[0], {**rows[1], "confidence": None}]
    original = {"top_edges": [], "scopes": {
        "group_a": {"top_edges": rows}, "group_b": {"top_edges": mixed},
    }}
    packed = results._pack_result(original)["scopes"]
    assert packed["group_a"]["top_edges"] == [["A", "B"], ["C", "B"]]
    assert packed["group_b"]["top_edges"] == mixed
    assert original["scopes"]["group_a"]["top_edges"] == rows


def test_result_revision_changes_when_file_is_replaced_in_same_job(root):
    def revision():
        return results.get_project_results("mine", request(), Response())["results"][0]["result_revision"]

    first = revision()
    assert first and first == revision()
    write(root / "mine/results/PIDC/result.json", {"algorithm_id": "PIDC", "top_edges": []})
    assert revision() != first


def test_project_list_can_use_manifest_dimensions_without_metadata(root):
    write(root / "mine/project.json", {"owner_id": OWNER, "gene_count": 150, "cell_count": 210})
    items = project_reads.list_projects(request(), Response())["projects"]
    item = next(row for row in items if row["id"] == "mine")
    assert (item["geneCount"], item["cellCount"]) == (150, 210)
