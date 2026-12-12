import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.main import app

OWNER = "owner-owner-owner-owner"
VISITOR = "visitor-visitor-visitor"
PROJECT = "sharedproject"


class Reply:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self.text = body.decode()

    def json(self):
        return json.loads(self.text)


def ask(method, path, headers, body=None):
    """Send one request through the real app, without extra test packages."""
    sent = []
    content = b"" if body is None else json.dumps(body).encode()
    raw_headers = [(b"content-type", b"application/json")] + [
        (name.encode(), value if isinstance(value, bytes) else value.encode())
        for name, value in headers.items()
    ]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": raw_headers,
        "server": ("testserver", 80),
        "client": ("test", 1),
    }

    async def receive():
        return {"type": "http.request", "body": content, "more_body": False}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
    return Reply(status, b"".join(m.get("body", b"") for m in sent))


class ShareLinkTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.project = root / PROJECT
        self.project.mkdir()
        owned = {"project_id": PROJECT, "owner_id": OWNER, "project_name": "Mine", "project_description": ""}
        for name, value in (
            ("project.json", owned),
            ("metadata.json", owned),
            ("jobs.json", []),
        ):
            (self.project / name).write_text(json.dumps(value))
        for module in (
            "downloads",
            "jobs",
            "perturbations",
            "project_reads",
            "projects",
            "pseudotime",
            "results",
        ):
            patcher = patch(f"app.api.{module}.PROJECTS_ROOT", root)
            patcher.start()
            self.addCleanup(patcher.stop)

    def call(self, method, path="", client=OWNER, token=None, **kwargs):
        headers = {"x-grnscope-client-id": client}
        if token is not None:
            headers["x-grnscope-share-token"] = token
        return ask(method, f"/api/projects/{PROJECT}{path}", headers, **kwargs)

    def share(self):
        return self.call("POST", "/share-link").json()["token"]

    def test_link_gives_read_only_access_without_the_owner_secret(self):
        token = self.share()
        self.assertGreaterEqual(len(token), 32)
        for path in ("", "/metadata", "/status", "/jobs", "/results"):
            response = self.call("GET", path, VISITOR, token)
            self.assertEqual(response.status_code, 200, path)
            self.assertNotIn(OWNER, response.text, path)
        detail = self.call("GET", "", VISITOR, token).json()
        self.assertTrue(detail["project"]["read_only"])
        self.assertNotIn("read_only", self.call("GET").json()["project"])

    def test_strangers_and_wrong_tokens_are_refused(self):
        self.assertEqual(self.call("GET", "", VISITOR).status_code, 404)
        self.assertEqual(self.call("GET", "", VISITOR, "").status_code, 404)
        self.share()
        for token in (None, "", "wrong", "é".encode()):
            for path in ("", "/status", "/download/project-data"):
                self.assertEqual(
                    self.call("GET", path, VISITOR, token).status_code, 404
                )

    def test_link_cannot_change_anything(self):
        token = self.share()
        for method, path, body in (
            ("DELETE", "", None),
            ("POST", "/stop", None),
            ("PATCH", "/name", {"project_name": "Taken"}),
            ("POST", "/perturbations", {"gene": "A"}),
            ("POST", "/pseudotime/estimate", {}),
            ("POST", "/jobs/j/tasks/a/stop", None),
            ("POST", "/jobs/j/tasks/a/rerun", None),
            ("GET", "/share-link", None),
            ("POST", "/share-link", None),
            ("DELETE", "/share-link", None),
            ("PUT", "/completion-email", None),
        ):
            kwargs = {} if body is None else {"body": body}
            response = self.call(method, path, VISITOR, token, **kwargs)
            self.assertEqual(response.status_code, 404, f"{method} {path}")
        self.assertTrue(self.project.exists())
        self.assertIn("Mine", (self.project / "project.json").read_text())

    def test_link_is_stable_until_turned_off(self):
        token = self.share()
        self.assertEqual(self.share(), token)
        self.assertEqual(self.call("GET", "/share-link").json()["token"], token)
        self.call("DELETE", "/share-link")
        self.assertEqual(self.call("GET", "", VISITOR, token).status_code, 404)
        self.assertNotEqual(self.share(), token)


if __name__ == "__main__":
    unittest.main()
