"""Close work that a restart cut off.

Without Redis, analyses run inside the API process and end with it. Their saved
status would otherwise say "Running" forever: pages keep polling, stopping never
finishes, and a new simulation is refused because one seems to be active.
"""
from __future__ import annotations

import fcntl
import json
import logging
from pathlib import Path
import time

from ..atomic_io import atomic_write_json
from ..repositories.job_repository import read_jobs_manifest
from ..repositories.project_repository import read_project_manifest
from .job_service import (
    format_runtime_timestamp,
    recompute_overall_status,
    restore_preserved_result_after_attempt,
    update_job_state,
)

ACTIVE = {"Queued", "Preparing", "Running", "Stopping"}
MESSAGE = "The server restarted before this finished. Run it again."
logger = logging.getLogger(__name__)


def _close_tasks(project_dir: Path, now: float) -> None:
    jobs = read_jobs_manifest(project_dir)
    active = [
        (job["job_id"], task) for job in jobs for task in job.get("tasks", [])
        if task.get("status") in ACTIVE
    ]
    # A browser may still be sending the files of a new project.
    if not active or read_project_manifest(project_dir).get("upload_status") == "waiting_for_upload":
        return
    for job_id, task in active:
        algorithm_id = task["algorithm_id"]
        status = "Stopped" if task["status"] == "Stopping" else "Failed"
        message = MESSAGE if status == "Failed" else None
        if restore_preserved_result_after_attempt(
            project_dir, job_id, algorithm_id, attempt_status=status, error_message=message,
            elapsed_seconds=0, completed_at_timestamp=now,
        ):
            continue
        update_job_state(
            project_dir, job_id, algorithm_id=algorithm_id, task_status=status,
            error_message=message, error_type="interrupted" if message else None,
            progress_label=status, estimated_remaining_seconds=0, process_pid=0,
            completed_at=format_runtime_timestamp(now), completed_at_timestamp=now,
        )
    for job_id in {job_id for job_id, _ in active}:
        recompute_overall_status(project_dir, job_id)


def _close_status_file(path: Path) -> None:
    status = json.loads(path.read_text(encoding="utf-8"))
    if status.get("status") in ACTIVE:
        atomic_write_json(path, {
            **status, "status": "Failed", "progress_label": "Failed", "error_message": MESSAGE,
        })


def close_work_from_dead_server(root: Path):
    """Close interrupted work, unless another live server shares these projects.

    Keep the returned file open while this server runs: its lock is how other
    servers know that active work may be ours.
    """
    root.mkdir(parents=True, exist_ok=True)
    presence = (root / ".server.lock").open("a")
    try:
        fcntl.flock(presence, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        logger.info("Another server is running; leaving active work alone")
    else:
        close_interrupted_work(root)
    fcntl.flock(presence, fcntl.LOCK_SH)
    return presence


def close_interrupted_work(root: Path) -> None:
    now = time.time()
    for project_dir in root.iterdir():
        if not (project_dir / "project.json").is_file():
            continue
        try:
            _close_tasks(project_dir, now)
            for pattern in (
                "pseudotime_estimation.json",
                "perturbations/runs/*/status.json", "scopes/*/perturbations/runs/*/status.json",
            ):
                for path in project_dir.glob(pattern):
                    _close_status_file(path)
        except Exception:
            logger.warning("Could not close interrupted work in %s", project_dir.name)
