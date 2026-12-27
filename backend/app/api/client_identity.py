from __future__ import annotations

import json
import re
import secrets
import uuid
from pathlib import Path

from fastapi import HTTPException, Request, Response

from ..atomic_io import atomic_write_json
from ..config import INTERFERON_DEMO_ID

CLIENT_COOKIE_NAME = "grnscope_client_id"
CLIENT_HEADER_NAME = "x-grnscope-client-id"
SHARE_HEADER_NAME = "x-grnscope-share-token"
SHARE_FILENAME = "share.json"
CLIENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{16,128}$")


def normalize_client_id(value: str | None) -> str | None:
    if not value:
        return None

    candidate = value.strip()
    if CLIENT_ID_PATTERN.fullmatch(candidate):
        return candidate

    return None


def get_or_create_client_id(request: Request, response: Response) -> str:
    client_id = normalize_client_id(request.headers.get(CLIENT_HEADER_NAME))
    if client_id is None:
        client_id = normalize_client_id(request.cookies.get(CLIENT_COOKIE_NAME))
    if client_id is None:
        client_id = uuid.uuid4().hex

    if request.cookies.get(CLIENT_COOKIE_NAME) == client_id:
        return client_id

    response.set_cookie(
        key=CLIENT_COOKIE_NAME,
        value=client_id,
        path="/",
        httponly=False,
        samesite="lax",
        secure=request.url.scheme == "https",
    )

    return client_id


def read_project_owner_id(project_dir: Path) -> str | None:
    project_path = project_dir / "project.json"
    if not project_path.exists():
        return None

    try:
        manifest = json.loads(project_path.read_text(encoding="utf-8"))
    except Exception:
        return None

    return manifest_owner_id(manifest)


def manifest_owner_id(manifest: dict) -> str | None:
    return normalize_client_id(
        manifest.get("owner_id") or manifest.get("client_id")
    )


def cache_publicly(response: Response) -> None:
    """Let shared caches keep a demo response, which must not carry a visitor's id."""
    response.headers["Cache-Control"] = "public, max-age=3600, stale-while-revalidate=86400"
    del response.headers["set-cookie"]


def project_belongs_to_client(project_dir: Path, client_id: str) -> bool:
    return read_project_owner_id(project_dir) == client_id


def require_project_owner(project_dir: Path, client_id: str) -> None:
    if not project_dir.exists():
        raise HTTPException(status_code=404, detail="Project not found.")

    if not project_belongs_to_client(project_dir, client_id):
        raise HTTPException(status_code=404, detail="Project not found.")


def read_share_token(project_dir: Path) -> str | None:
    try:
        token = json.loads(
            (project_dir / SHARE_FILENAME).read_text(encoding="utf-8")
        ).get("token")
    except (OSError, ValueError, AttributeError):
        return None
    return token if isinstance(token, str) and token else None


def create_share_token(project_dir: Path) -> str:
    token = read_share_token(project_dir)
    if token is None:
        token = secrets.token_urlsafe(24)
        atomic_write_json(project_dir / SHARE_FILENAME, {"token": token})
    return token


def revoke_share_token(project_dir: Path) -> None:
    (project_dir / SHARE_FILENAME).unlink(missing_ok=True)


def require_project_reader(
    project_dir: Path, client_id: str, request: Request
) -> None:
    """Allow the owner, holders of the private read-only link, and everyone for the demo."""
    if project_dir.exists() and (
        project_dir.name == INTERFERON_DEMO_ID
        or project_belongs_to_client(project_dir, client_id)
    ):
        return
    supplied = request.headers.get(SHARE_HEADER_NAME) or ""
    token = read_share_token(project_dir)
    if token and secrets.compare_digest(supplied.encode(), token.encode()):
        return
    raise HTTPException(status_code=404, detail="Project not found.")


def public_manifest(manifest: dict) -> dict:
    """Owner ids are access secrets, so they never leave the server."""
    return {
        key: value
        for key, value in manifest.items()
        if key not in {"owner_id", "client_id", "notification_email"}
    }
