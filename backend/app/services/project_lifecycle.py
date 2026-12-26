"""Scheduled maintenance for the local and queued execution modes."""
import asyncio
from contextlib import asynccontextmanager
import json
import logging
import re
import shutil
import time
from pathlib import Path

from ..atomic_io import atomic_write_json, exclusive_file_lock
from ..config import PROJECTS_ROOT
from ..repositories.job_repository import read_jobs_manifest
from ..repositories.project_repository import read_project_manifest
from .beeline_service import remove_project_runtime_mirror
from .email_service import send_completion_email
from .interferon_demo_service import install_interferon_demo_safely
from .interrupted_work_service import close_work_from_dead_server
from .worker_queue import queue_enabled

RETENTION_SECONDS = 30 * 86400
NOTICE = ".completion.json"
OUTCOMES = {
    "Completed": "has finished",
    "PartiallyCompleted": "finished with partial results",
    "Stopped": "was stopped",
    "Failed": "finished with errors",
    "SetupFailed": "could not start",
}
logger = logging.getLogger(__name__)


def notification_state(directory: Path) -> str:
    try:
        return json.loads((directory / NOTICE).read_text())["state"]
    except FileNotFoundError:
        return "off"


def set_notification(directory: Path, address: str) -> str:
    with exclusive_file_lock(directory / ".notice.lock"):
        state = notification_state(directory)
        if state in ("sent", "failed"):
            return state
        if not address:
            (directory / NOTICE).unlink(missing_ok=True)
            return "off"
        atomic_write_json(directory / NOTICE, {"address": address, "state": "pending"})
        return "pending"


def _notify(directory: Path) -> None:
    with exclusive_file_lock(directory / ".notice.lock"):
        path = directory / NOTICE
        notice = json.loads(path.read_text())
        if notice["state"] != "pending":
            return
        jobs = read_jobs_manifest(directory)
        outcome = OUTCOMES.get(jobs[-1]["overall_status"]) if jobs else None
        if not outcome:
            return
        try:
            send_completion_email(notice["address"], directory.name, outcome)
        except Exception:
            # Never include SMTP exception text (potentially an address) in logs.
            logger.warning("Completion email delivery failed for %s", directory.name)
            notice["attempts"] = notice.get("attempts", 0) + 1
            result = notice if notice["attempts"] < 3 else {"state": "failed"}
        else:
            result = {"state": "sent"}
        if path.exists():
            atomic_write_json(path, result)


def _idle(directory: Path, *, waiting_for_upload: bool) -> bool:
    jobs = read_jobs_manifest(directory)
    if not jobs:
        return False
    finished_jobs = set(OUTCOMES)
    finished_tasks = {"Completed", "Failed", "Stopped", "NotStarted"}
    # An abandoned submission has queued placeholders but no worker.
    if waiting_for_upload:
        finished_jobs.add("Queued")
        finished_tasks.add("Queued")
    for job in jobs:
        if job.get("overall_status") not in finished_jobs:
            return False
        if any(task.get("status") not in finished_tasks for task in job.get("tasks", [])):
            return False

    auxiliary = [directory / "pseudotime_estimation.json"]
    auxiliary.extend(directory.glob("perturbations/runs/*/status.json"))
    for path in auxiliary:
        if path.exists() and json.loads(path.read_text()).get("status") not in {
            "Completed", "Failed", "Stopped", "NotStarted"
        }:
            return False
    return True


def _expire(directory: Path, now: float) -> None:
    manifest = read_project_manifest(directory)
    # Earlier projects never opted into expiration. Never infer a deadline.
    deadline = manifest.get("expires_at")
    if (
        not deadline
        or not manifest.get("owner_id")
        or manifest.get("is_demo")
        or manifest.get("project_id") != directory.name
        or not manifest["created_at"] + RETENTION_SECONDS <= deadline <= now
    ):
        return
    with (
        exclusive_file_lock(directory / ".dataset-upload.lock"),
        exclusive_file_lock(directory / ".jobs.json.lock"),
    ):
        manifest = read_project_manifest(directory)
        if manifest.get("expires_at") != deadline:
            return
        waiting = manifest.get("upload_status") == "waiting_for_upload"
        if _idle(directory, waiting_for_upload=waiting):
            remove_project_runtime_mirror(directory.name)
            shutil.rmtree(directory)


def maintain_projects(root: Path, *, cleanup: bool, now: float) -> None:
    if not root.is_dir():
        return
    for directory in root.iterdir():
        if (
            not re.fullmatch("[a-f0-9]{12}", directory.name)
            or directory.is_symlink()
            or not directory.is_dir()
        ):
            continue
        try:
            if (directory / NOTICE).is_file():
                _notify(directory)
            if cleanup:
                _expire(directory, now)
        except FileNotFoundError:
            continue  # Owner or another worker removed it.
        except Exception:
            logger.warning("Skipped maintenance for project %s", directory.name)


async def _maintenance_loop():
    next_cleanup = 0.0
    while True:
        cleanup = time.monotonic() >= next_cleanup
        try:
            await asyncio.to_thread(maintain_projects, PROJECTS_ROOT, cleanup=cleanup, now=time.time())
            if cleanup:
                next_cleanup = time.monotonic() + 3600
        except OSError:
            logger.warning("Project storage unavailable during maintenance")
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(_app):
    await asyncio.to_thread(install_interferon_demo_safely)
    presence = None
    if not queue_enabled():
        presence = await asyncio.to_thread(close_work_from_dead_server, PROJECTS_ROOT)
    task = asyncio.create_task(_maintenance_loop())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        if presence:
            presence.close()
