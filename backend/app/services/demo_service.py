

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from ..config import (
    DEMO_PROJECT_INPUTS_ROOT,
    DEMO_PROJECT_MANIFEST,
    DEMO_PROJECT_RESULTS_ROOT,
    DEMO_PROJECT_ROOT,
)

DEMO_PROJECT_ID = "demo"


def is_demo_project(project_id: str) -> bool:
    return project_id == DEMO_PROJECT_ID


def load_demo_manifest() -> dict[str, Any]:
    if not DEMO_PROJECT_MANIFEST.exists():
        raise FileNotFoundError(f"Demo manifest not found: {DEMO_PROJECT_MANIFEST}")

    with DEMO_PROJECT_MANIFEST.open("r", encoding="utf-8") as manifest_file:
        return json.load(manifest_file)


def get_demo_project() -> dict[str, Any]:
    manifest = load_demo_manifest()
    dataset = manifest.get("dataset", {})
    algorithms = manifest.get("algorithms", [])

    return {
        "id": DEMO_PROJECT_ID,
        "name": manifest.get("name", "Demo Project"),
        "description": manifest.get("description", ""),
        "created_at": "demo",
        "updated_at": "demo",
        "dataset_count": 1,
        "job_count": 1,
        "is_demo": True,
        "read_only": True,
        "dataset": dataset,
        "algorithms": algorithms,
        "input_files": manifest.get("inputs", []),
    }


def get_demo_algorithm_ids() -> list[str]:
    manifest = load_demo_manifest()
    return [str(algorithm_id) for algorithm_id in manifest.get("algorithms", [])]


def get_demo_algorithm_result_path(algorithm_id: str) -> Path:
    normalized_algorithm_id = Path(algorithm_id).name.upper()
    result_path = DEMO_PROJECT_RESULTS_ROOT / f"{normalized_algorithm_id}.json"

    if not result_path.exists():
        raise FileNotFoundError(
            f"Demo result manifest not found for {normalized_algorithm_id}: {result_path}"
        )

    return result_path


def get_demo_ranked_edges_path(algorithm_id: str) -> Path:
    normalized_algorithm_id = Path(algorithm_id).name.upper()
    manifest = load_demo_manifest()
    ranked_edges_filename = manifest.get("result_layout", {}).get(
        "ranked_edges_filename",
        "rankedEdges.csv",
    )
    result_path = DEMO_PROJECT_RESULTS_ROOT / normalized_algorithm_id / ranked_edges_filename
    if result_path.is_file():
        return result_path

    raise FileNotFoundError(
        f"Demo ranked edges file not found for {normalized_algorithm_id}."
    )


def get_demo_input_file_path(filename: str) -> Path:
    safe_filename = Path(filename).name
    input_path = DEMO_PROJECT_INPUTS_ROOT / safe_filename

    if not input_path.exists():
        raise FileNotFoundError(f"Demo input file not found: {input_path}")

    return input_path


def get_demo_project_root() -> Path:
    return DEMO_PROJECT_ROOT


def get_demo_tasks() -> list[dict[str, Any]]:
    """Expose archived timings without reading every full network payload."""
    manifest = load_demo_manifest()
    tasks = []
    for algorithm_id in manifest.get("algorithms", []):
        runtime = manifest.get("algorithm_runs", {}).get(algorithm_id, {})
        task = {
            "algorithm_id": algorithm_id,
            "status": "Completed",
            "elapsed_seconds": runtime.get("elapsed_seconds", 0),
            "error_message": None,
            "error_type": None,
            "result_path": None,
            "progress_percent": 100,
            "progress_label": "Completed",
        }
        for event in ("started_at", "completed_at"):
            value = runtime.get(event)
            task[event] = value
            task[f"{event}_timestamp"] = datetime.fromisoformat(value).timestamp() if value else None
        tasks.append(task)
    return tasks
