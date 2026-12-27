"""Inventory of completed, downloadable perturbation files (no model loading)."""

from pathlib import Path
from urllib.parse import quote
import json

from .demo_perturbation_service import load_examples
from .demo_service import get_demo_project_root
from .perturbation_service import DOWNLOAD_FILENAMES
from .run_manifest_service import _project_file


def perturbation_download_inventory(project_dir: Path, *, demo: bool = False) -> list[dict]:
    if demo:
        package = load_examples()
        return _run_files(get_demo_project_root(), package.get("runs", []), package.get("files", {}))
    files = _run_files(project_dir, _saved_runs(project_dir))
    # A project with two datasets keeps the runs of each one apart.
    names = _dataset_names(project_dir)
    for group, name in names.items():
        folder = project_dir / "scopes" / f"group_{group}"
        for file in _run_files(folder, _saved_runs(folder)):
            files.append({
                **file,
                "id": f"group_{group}/{file['id']}",
                "label": f"{name} · {file['label']}",
                "path": file["path"].replace("/perturbations/", f"/perturbations/group_{group}/", 1),
                "url": f"{file['url']}?group={group}",
            })
    return files


def _dataset_names(project_dir: Path) -> dict[str, str]:
    try:
        manifest = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
        comparison = manifest.get("group_comparison") or {}
    except (OSError, ValueError, AttributeError):
        return {}
    return {side: str(comparison[f"group_{side}"]) for side in ("a", "b") if comparison.get(f"group_{side}")}


def _saved_runs(folder: Path) -> list[dict]:
    runs = []
    for status_path in sorted((folder / "perturbations" / "runs").glob("*/status.json")):
        safe_path = _project_file(folder, status_path)
        if safe_path is None:
            continue
        try:
            runs.append(json.loads(safe_path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            continue
    return runs


def _run_files(folder: Path, runs: list, known: dict | None = None) -> list[dict]:
    files = []
    for run in runs:
        if not isinstance(run, dict):
            continue
        run_id = str(run.get("run_id", ""))
        if run.get("status") != "Completed" or not run_id or Path(run_id).name != run_id or run_id in {".", ".."}:
            continue
        for filename in sorted(DOWNLOAD_FILENAMES):
            if known is not None and f"runs/{run_id}/{filename}" not in known:
                continue
            path = _project_file(folder, folder / "perturbations" / "runs" / run_id / filename)
            if path is None:
                continue
            files.append({
                "id": f"perturbation/{run_id}/{filename}",
                "label": f"{run.get('gene', 'Simulation')} ({run.get('perturbation_value', 0)}) · {filename.removesuffix('.csv').replace('_', ' ')} · {run_id}",
                "path": f"analysis_outputs/perturbations/{run_id}/{filename}",
                "url": f"perturbations/{quote(run_id, safe='')}/downloads/{filename}",
                "size_bytes": path.stat().st_size,
            })
    return files
