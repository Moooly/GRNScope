import asyncio
import json
from unittest.mock import patch
from urllib.parse import urlencode

import pytest

from app.main import app
from app.api import projects
from app.api.client_identity import read_share_token
from app.services import project_lifecycle as lifecycle
from app.atomic_io import atomic_write_json


def request_form(path, method, fields, owner=None):
    messages = []
    form = urlencode(fields).encode()
    headers = [(b"content-type", b"application/x-www-form-urlencoded")]
    if owner:
        headers.append((b"x-grnscope-client-id", owner.encode()))

    async def receive():
        return {"type": "http.request", "body": form, "more_body": False}

    async def send(message):
        messages.append(message)

    asyncio.run(app({
        "type": "http", "method": method, "path": path,
        "scheme": "http", "query_string": b"", "headers": headers,
    }, receive, send))
    return messages[0]["status"], json.loads(b"".join(message.get("body", b"") for message in messages))


def submit():
    status, result = request_form("/api/projects/create-pending", "POST", {
        "project_name": "Example",
        "matrix_state": "log_normalized",
        "dataset_species": "human",
        "enabled_gene_selection_stages": '["detection"]',
        "selected_algorithms": '["PEARSON"]',
        "include_known_tfs": "true",
        "ensemble_enabled": "false",
        "expression_filename": "example.csv",
    })
    assert status == 200
    return result


@pytest.fixture
def project(tmp_path, monkeypatch):
    monkeypatch.setattr(projects, "PROJECTS_ROOT", tmp_path)
    monkeypatch.setattr(projects, "load_species_tf_reference", lambda *a, **kw: ([], {}))
    monkeypatch.setattr(lifecycle, "remove_project_runtime_mirror", lambda project_id: None)
    result = submit()
    assert result["ok"], result
    return tmp_path / result["project_id"]


def tick(directory, offset=0):
    manifest = lifecycle.read_project_manifest(directory)
    lifecycle.maintain_projects(
        directory.parent, cleanup=True,
        now=manifest["created_at"] + lifecycle.RETENTION_SECONDS + offset,
    )


def finish(directory):
    atomic_write_json(directory / "jobs.json", [{"overall_status": "Completed", "tasks": [{"status": "Completed"}]}])
    manifest = lifecycle.read_project_manifest(directory)
    atomic_write_json(directory / "project.json", {**manifest, "upload_status": "uploaded"})


def test_new_project_has_private_bookmark_and_expires(project):
    token = read_share_token(project)
    assert token and len(token) >= 32
    data = lifecycle.read_project_manifest(project)
    assert token not in json.dumps(data)
    assert data["expires_at"] - data["created_at"] == pytest.approx(30 * 86400)
    finish(project)
    tick(project, -1)
    assert read_share_token(project) == token
    tick(project)
    assert not project.exists()


def test_abandoned_upload_expires(project):
    tick(project)
    assert not project.exists()


def test_cleanup_skips_old_and_active_projects(project):
    data = lifecycle.read_project_manifest(project)
    atomic_write_json(project / "project.json", {**data, "upload_status": "uploaded"})
    tick(project)
    assert project.exists()  # queued for a worker
    finish(project)
    for name in ("pseudotime_estimation.json", "perturbations/runs/first/status.json"):
        atomic_write_json(project / name, {"status": "Running"})
        tick(project)
        assert project.exists()
        (project / name).unlink()
    del data["expires_at"]
    atomic_write_json(project / "project.json", data)
    tick(project)
    assert project.exists()


def test_completion_email_private_cancellable_and_once_only(project):
    address = "test@example.invalid"
    assert lifecycle.set_notification(project, address) == "pending"
    for name in ("project.json", "jobs.json", "metadata.json", "share.json"):
        assert address not in (project / name).read_text()
    with patch("app.services.email_service._send_smtp_message") as smtp:
        tick(project, -1)
        assert not smtp.called
        assert lifecycle.set_notification(project, "") == "off"
        finish(project)
        tick(project, -1)
        assert not smtp.called
        lifecycle.set_notification(project, address)
        tick(project, -1)
        tick(project, -1)
        smtp.assert_called_once()
        message = smtp.call_args.args[0]
        assert message["To"] == address
        assert read_share_token(project) not in message.get_content()
        assert lifecycle.notification_state(project) == "sent"
        assert address not in (project / lifecycle.NOTICE).read_text()


def test_failed_delivery_is_bounded(project):
    finish(project)
    address = "test@example.invalid"
    lifecycle.set_notification(project, address)
    with patch.object(lifecycle, "send_completion_email", side_effect=OSError()) as send:
        for _ in range(4):
            tick(project, -1)
    assert send.call_count == 3
    assert lifecycle.notification_state(project) == "failed"
    assert address not in (project / lifecycle.NOTICE).read_text()


def test_only_owner_can_request_one_address_when_configured(project, monkeypatch):
    path = f"/api/projects/{project.name}/completion-email"
    owner = lifecycle.read_project_manifest(project)["owner_id"]
    fields = {"email": "reader@example.invalid"}
    monkeypatch.setattr(projects, "notifications_enabled", lambda: False)
    assert request_form(path, "PUT", fields, owner)[0] == 503
    monkeypatch.setattr(projects, "notifications_enabled", lambda: True)
    assert request_form(path, "PUT", fields)[0] == 404
    bad = {"email": "reader@example.invalid, second@example.invalid"}
    assert request_form(path, "PUT", bad, owner)[0] == 400
    assert request_form(path, "PUT", fields, owner) == (200, {"notification_state": "pending"})
    assert request_form(path, "PUT", {}, owner) == (200, {"notification_state": "off"})
