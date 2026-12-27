from __future__ import annotations

from contextlib import contextmanager
import json
from pathlib import Path

from ..atomic_io import atomic_write_json, exclusive_file_lock


@contextmanager
def jobs_manifest_lock(project_dir: Path):
    project_dir.mkdir(parents=True, exist_ok=True)
    with exclusive_file_lock(project_dir / ".jobs.json.lock"):
        yield


def read_jobs_manifest(project_dir: Path) -> list[dict]:
    jobs_path = project_dir / "jobs.json"
    if not jobs_path.exists():
        return []
    return json.loads(jobs_path.read_text(encoding="utf-8"))


def latest_job_for_client(jobs_manifest: list[dict]) -> dict | None:
    """The latest job without per-run debug metadata.

    ``run_metadata`` is about 98% of a finished job and no page shows it. The
    ``/jobs`` endpoint and the run manifests still carry it in full.
    """
    if not jobs_manifest:
        return None
    job = jobs_manifest[-1]
    if not isinstance(job, dict) or not isinstance(job.get("tasks"), list):
        return job
    return {**job, "tasks": [
        {key: value for key, value in task.items() if key != "run_metadata"}
        if isinstance(task, dict) else task
        for task in job["tasks"]
    ]}


def write_jobs_manifest(project_dir: Path, jobs_manifest: list[dict]) -> None:
    atomic_write_json(project_dir / "jobs.json", jobs_manifest)
