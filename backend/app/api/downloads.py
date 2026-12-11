
from __future__ import annotations
from datetime import datetime, timezone

import asyncio
import json
import csv
import os
from pathlib import Path
from io import StringIO
import tempfile

from fastapi import APIRouter, HTTPException, Query, Request, Response as FastAPIResponse
from fastapi.responses import FileResponse, Response
from starlette.background import BackgroundTask

from ..algorithm_registry import get_algorithm_by_id, resolve_algorithm_parameters
from ..config import PROJECTS_ROOT
from .client_identity import get_or_create_client_id, require_project_reader
from ..services.demo_service import (
    get_demo_algorithm_ids,
    get_demo_input_file_path,
    get_demo_ranked_edges_path,
    is_demo_project,
    load_demo_manifest,
)
from ..services.run_manifest_service import (
    backfill_terminal_run_manifests,
    latest_run_manifest_path,
    list_run_manifest_paths,
    project_run_manifest_archive_name,
    write_run_manifest_zip,
)

from ..services.project_data_service import (
    ProjectDataNotReady,
    load_project_data,
    project_data_inventory,
    project_data_name,
    write_project_data_zip,
)
from ..services.project_output_service import perturbation_download_inventory

router = APIRouter()


@router.get("/api/projects/{project_id}/output-files")
async def get_project_output_files(project_id: str, request: Request, response: FastAPIResponse):
    owner_id = get_or_create_client_id(request, response)
    project_dir = PROJECTS_ROOT / project_id
    demo = is_demo_project(project_id)
    if not demo:
        require_project_reader(project_dir, owner_id, request)
    files = await asyncio.to_thread(perturbation_download_inventory, project_dir, demo=demo)
    return {"perturbations": files}


def _latest_manifest_job_id(project_dir: Path, requested_job_id: str | None) -> str | None:
    if requested_job_id:
        return requested_job_id
    project_manifest_path = project_dir / "project.json"
    if project_manifest_path.is_file():
        try:
            project_manifest = json.loads(
                project_manifest_path.read_text(encoding="utf-8")
            )
            latest_job_id = project_manifest.get("latest_job_id")
            if latest_job_id:
                return str(latest_job_id)
        except (OSError, json.JSONDecodeError):
            pass
    return None


async def _run_manifest_zip_response(
    manifest_paths: list[Path],
    project_dir: Path,
    filename: str,
    timezone_name: str | None = None,
) -> FileResponse:
    file_descriptor, temporary_name = tempfile.mkstemp(
        prefix="grnscope-run-manifests-",
        suffix=".zip",
    )
    os.close(file_descriptor)
    temporary_path = Path(temporary_name)
    try:
        await asyncio.to_thread(
            write_run_manifest_zip,
            manifest_paths,
            temporary_path,
            project_dir=project_dir,
            timezone_name=timezone_name,
        )
    except Exception:
        temporary_path.unlink(missing_ok=True)
        raise
    return FileResponse(
        path=temporary_path,
        filename=filename,
        media_type="application/zip",
        background=BackgroundTask(temporary_path.unlink, missing_ok=True),
    )


def _project_data_snapshot(project_id: str, request: Request, response: FastAPIResponse) -> dict:
    owner_id = get_or_create_client_id(request, response)
    demo = is_demo_project(project_id)
    project_dir = PROJECTS_ROOT / project_id
    if not demo:
        require_project_reader(project_dir, owner_id, request)
    return load_project_data(project_dir, demo=demo)


@router.get("/api/projects/{project_id}/project-data")
async def get_project_data_inventory(project_id: str, request: Request, response: FastAPIResponse):
    snapshot = await asyncio.to_thread(_project_data_snapshot, project_id, request, response)
    return project_data_inventory(snapshot)


@router.get("/api/projects/{project_id}/download/project-data")
async def download_project_data(
    project_id: str,
    request: Request,
    response: FastAPIResponse,
    original: bool = True,
    prepared: bool = True,
    manifest: bool = True,
):
    snapshot = await asyncio.to_thread(_project_data_snapshot, project_id, request, response)
    descriptor, name = tempfile.mkstemp(prefix="grnscope-project-data-", suffix=".zip")
    os.close(descriptor)
    path = Path(name)
    try:
        await asyncio.to_thread(write_project_data_zip, snapshot, path, original=original, prepared=prepared, manifest=manifest)
    except ProjectDataNotReady as exc:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return FileResponse(path=path, filename=project_data_name(snapshot) + ".zip", media_type="application/zip", background=BackgroundTask(path.unlink, missing_ok=True))


@router.get("/api/projects/{project_id}/download/expression")
def download_expression_file(
    project_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
):
    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        try:
            manifest = load_demo_manifest()
            dataset = manifest.get("dataset", {})
            expression_filename = dataset.get("expression_file", "ExpressionData.csv")
            file_path = get_demo_input_file_path(expression_filename)
            return FileResponse(
                path=file_path,
                filename=expression_filename,
                media_type="text/csv",
            )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    metadata_path = project_dir / "metadata.json"
    project_manifest_path = project_dir / "project.json"

    if not metadata_path.exists() or not project_manifest_path.exists():
        raise HTTPException(status_code=404, detail="Project metadata not found.")

    try:
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        project_manifest = json.loads(project_manifest_path.read_text(encoding="utf-8"))

        expression_path = project_manifest.get("expression_path")
        expression_source_path = project_manifest.get("expression_source_path")
        expression_filename = metadata.get("expression_filename") or "dataset.csv"

        if not expression_path:
            raise HTTPException(status_code=404, detail="Expression file path not found.")

        file_path = Path(str(expression_source_path or expression_path))
        if not file_path.exists():
            raise HTTPException(status_code=404, detail="Expression file not found.")

        media_type = (
            "application/x-h5ad"
            if file_path.suffix.lower() == ".h5ad"
            else "text/csv"
        )

        return FileResponse(
            path=file_path,
            filename=expression_filename,
            media_type=media_type,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/download/run-manifest/{algorithm_id}")
async def download_run_manifest(
    project_id: str,
    algorithm_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
    manifest_format: str = Query("zip", alias="format", pattern="^(json|zip)$"),
    job_id: str | None = Query(default=None),
    timezone_name: str | None = Query(default=None, alias="timezone", max_length=128),
):
    """Download the current provenance record for one algorithm result."""

    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        raise HTTPException(
            status_code=404,
            detail="Run manifests are available for analyses run in your own projects.",
        )
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)

    resolved_job_id = _latest_manifest_job_id(project_dir, job_id)
    try:
        backfill_terminal_run_manifests(
            project_dir,
            job_id=resolved_job_id,
            algorithm_id=algorithm_id,
        )
        manifest_path = latest_run_manifest_path(
            project_dir,
            algorithm_id,
            job_id=resolved_job_id,
        )
        normalized_algorithm_id = algorithm_id.upper()
        filename_root = f"{normalized_algorithm_id}-run-manifest"
        if manifest_format == "json":
            return FileResponse(
                path=manifest_path,
                filename=f"{filename_root}.json",
                media_type="application/json",
            )

        return await _run_manifest_zip_response(
            [manifest_path],
            project_dir,
            f"{filename_root}.zip",
            timezone_name,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/download/run-manifests")
async def download_all_run_manifests(
    project_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
    job_id: str | None = Query(default=None),
    timezone_name: str | None = Query(default=None, alias="timezone", max_length=128),
):
    """Download the project summary and every current algorithm result."""

    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        raise HTTPException(
            status_code=404,
            detail="Run manifests are available for analyses run in your own projects.",
        )
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)

    resolved_job_id = _latest_manifest_job_id(project_dir, job_id)
    try:
        backfill_terminal_run_manifests(
            project_dir,
            job_id=resolved_job_id,
        )
        paths = list_run_manifest_paths(project_dir, job_id=resolved_job_id)
        archive_name = project_run_manifest_archive_name(project_dir)
        return await _run_manifest_zip_response(
            paths,
            project_dir,
            f"{archive_name}.zip",
            timezone_name,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/download/pseudotime")
def download_pseudotime_file(
    project_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
):
    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        try:
            manifest = load_demo_manifest()
            dataset = manifest.get("dataset", {})
            pseudotime_filename = dataset.get("pseudotime_file", "PseudoTime.csv")
            file_path = get_demo_input_file_path(pseudotime_filename)
            return FileResponse(
                path=file_path,
                filename=pseudotime_filename,
                media_type="text/csv",
            )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    metadata_path = project_dir / "metadata.json"
    project_manifest_path = project_dir / "project.json"

    if not metadata_path.exists() or not project_manifest_path.exists():
        raise HTTPException(status_code=404, detail="Project metadata not found.")

    try:
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        project_manifest = json.loads(project_manifest_path.read_text(encoding="utf-8"))

        pseudotime_path = (
            project_manifest.get("pseudotime_source_path")
            or project_manifest.get("pseudotime_path")
        )
        pseudotime_filename = metadata.get("pseudotime_filename") or "pseudotime.csv"

        if not pseudotime_path:
            raise HTTPException(status_code=404, detail="Pseudotime file path not found.")

        file_path = Path(pseudotime_path)
        if not file_path.exists():
            raise HTTPException(status_code=404, detail="Pseudotime file not found.")

        return FileResponse(
            path=file_path,
            filename=pseudotime_filename,
            media_type="text/csv",
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/download/result/{algorithm_id}")
def download_algorithm_result_file(
    project_id: str,
    algorithm_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
):
    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        try:
            file_path = get_demo_ranked_edges_path(algorithm_id)
            download_filename = f"{algorithm_id}-ranked-edge-evidence.csv"

            csv_text = file_path.read_text(encoding="utf-8")
            input_buffer = StringIO(csv_text)

            sample = csv_text[:4096]
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=",\t;")
            except csv.Error:
                if "\t" in sample and sample.count("\t") >= sample.count(","):
                    dialect = csv.excel_tab
                else:
                    dialect = csv.excel

            reader = csv.reader(input_buffer, dialect=dialect)
            rows = list(reader)

            if not rows:
                raise HTTPException(status_code=404, detail="Ranked edges CSV is empty.")

            original_header = rows[0]
            normalized_header = list(original_header)
            if len(normalized_header) >= 1:
                normalized_header[0] = "Source Gene"
            if len(normalized_header) >= 2:
                normalized_header[1] = "Target Gene"
            data_rows = rows[1:]

            output_buffer = StringIO()
            writer = csv.writer(
                output_buffer,
                delimiter=",",
                quotechar='"',
                lineterminator="\n",
            )
            writer.writerow(["Rank", *normalized_header])

            for rank, row in enumerate(data_rows, start=1):
                writer.writerow([rank, *row])

            return Response(
                content=output_buffer.getvalue(),
                media_type="text/csv",
                headers={
                    "Content-Disposition": f'attachment; filename="{download_filename}"'
                },
            )
        except HTTPException:
            raise
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    jobs_path = project_dir / "jobs.json"

    if not jobs_path.exists():
        raise HTTPException(status_code=404, detail="Jobs manifest not found.")

    try:
        jobs = json.loads(jobs_path.read_text(encoding="utf-8"))

        if not isinstance(jobs, list) or not jobs:
            raise HTTPException(status_code=404, detail="No jobs found for project.")

        latest_job = jobs[-1]
        tasks = latest_job.get("tasks", []) if isinstance(latest_job, dict) else []

        task = next(
            (
                item
                for item in tasks
                if isinstance(item, dict) and item.get("algorithm_id") == algorithm_id
            ),
            None,
        )

        if not task:
            raise HTTPException(status_code=404, detail="Algorithm result not found.")

        if task.get("status") != "Completed":
            raise HTTPException(
                status_code=400,
                detail="Algorithm result is not ready for download.",
            )

        result_manifest_path_value = task.get("result_path")
        if not result_manifest_path_value:
            raise HTTPException(status_code=404, detail="Result manifest path not found.")

        result_manifest_path = Path(result_manifest_path_value)
        if not result_manifest_path.is_absolute():
            result_manifest_path = project_dir / result_manifest_path

        result_manifest_path = result_manifest_path.resolve()
        project_root = project_dir.resolve()

        try:
            result_manifest_path.relative_to(project_root)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid result manifest path.") from exc

        if not result_manifest_path.exists() or not result_manifest_path.is_file():
            raise HTTPException(status_code=404, detail="Result manifest not found.")

        result_payload = json.loads(result_manifest_path.read_text(encoding="utf-8"))
        ranked_edges_path_value = result_payload.get("ranked_edges_path")

        if not ranked_edges_path_value:
            raise HTTPException(status_code=404, detail="Ranked edges file path not found.")

        file_path = Path(ranked_edges_path_value)
        if not file_path.is_absolute():
            file_path = project_dir / file_path

        file_path = file_path.resolve()

        try:
            file_path.relative_to(project_root)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid ranked edges file path.") from exc

        if not file_path.exists() or not file_path.is_file():
            raise HTTPException(status_code=404, detail="Ranked edges file not found.")

        download_filename = f"{algorithm_id}-ranked-edge-evidence.csv"

        csv_text = file_path.read_text(encoding="utf-8")
        input_buffer = StringIO(csv_text)

        sample = csv_text[:4096]
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",\t;")
        except csv.Error:
            if "\t" in sample and sample.count("\t") >= sample.count(","):
                dialect = csv.excel_tab
            else:
                dialect = csv.excel

        reader = csv.reader(input_buffer, dialect=dialect)
        rows = list(reader)

        if not rows:
            raise HTTPException(status_code=404, detail="Ranked edges CSV is empty.")

        original_header = rows[0]
        normalized_header = list(original_header)
        if len(normalized_header) >= 1:
            normalized_header[0] = "Source Gene"
        if len(normalized_header) >= 2:
            normalized_header[1] = "Target Gene"
        data_rows = rows[1:]

        output_buffer = StringIO()
        writer = csv.writer(
            output_buffer,
            delimiter=",",
            quotechar='"',
            lineterminator="\n",
        )
        writer.writerow(["Rank", *normalized_header])

        for rank, row in enumerate(data_rows, start=1):
            writer.writerow([rank, *row])

        return Response(
            content=output_buffer.getvalue(),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="{download_filename}"'
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/download/metadata")
def download_analysis_metadata_file(
    project_id: str,
    request: Request,
    cookie_response: FastAPIResponse,
    selected_view: str = Query("consensus"),
    selected_result_scope: str = Query("global"),
    top_n: int = Query(0),
    edge_display_limit: int = Query(0),
    evidence_threshold: float = Query(0.0),
    confidence_threshold: float = Query(0.0),
    direction_confidence_threshold: float = Query(0.0),
    sign_confidence_threshold: float = Query(0.0),
    consensus_threshold: int = Query(0),
    selected_algorithms: str = Query(""),
):
    owner_id = get_or_create_client_id(request, cookie_response)
    if is_demo_project(project_id):
        try:
            manifest = load_demo_manifest()
            dataset = manifest.get("dataset", {})
            selected_algorithm_ids = [
                item.strip() for item in selected_algorithms.split(",") if item.strip()
            ]
            algorithm_ids = selected_algorithm_ids or get_demo_algorithm_ids()

            algorithms_summary = []
            for algorithm_id in algorithm_ids:
                try:
                    algorithm_info = get_algorithm_by_id(str(algorithm_id))
                    docker_image = algorithm_info.get("docker_image")
                    resolved_parameters = resolve_algorithm_parameters(
                        str(algorithm_id)
                    )
                except KeyError:
                    docker_image = None
                    resolved_parameters = {}

                docker_version = None
                if isinstance(docker_image, str) and docker_image:
                    docker_version = docker_image.rsplit(":", 1)[1] if ":" in docker_image else docker_image

                algorithms_summary.append(
                    {
                        "algorithm_name": algorithm_id,
                        "docker_version": docker_version,
                        "parameters": manifest.get("algorithm_parameters", {}).get(algorithm_id, resolved_parameters),
                        "customized_parameters": [],
                    }
                )

            payload = {
                "project_id": "demo",
                "job_identifier": manifest.get("name", "Demo Project"),
                "exported_at": datetime.now(timezone.utc).isoformat(),
                "job": {
                    "job_id": "demo",
                    "status": "Completed",
                    "created_at": "demo",
                    "completed_at": "demo",
                },
                "dataset": {
                    "expression_filename": dataset.get("expression_file", "ExpressionData.csv"),
                    "pseudotime_filename": dataset.get("pseudotime_file", "PseudoTime.csv"),
                    "dimensions": dataset.get("dimensions"),
                },
                "preprocessing": manifest.get("preprocessing", {}),
                "provenance": manifest.get("provenance", {}),
                "algorithms": algorithms_summary,
                "current_export_settings": {
                    "selected_view": selected_view,
                    "selected_result_scope": selected_result_scope,
                    "selected_algorithms": algorithm_ids,
                    "evidence_threshold": evidence_threshold,
                    "bootstrap_confidence_threshold": confidence_threshold,
                    "direction_confidence_threshold": direction_confidence_threshold,
                    "sign_stability_threshold": sign_confidence_threshold,
                    "minimum_supporting_methods": consensus_threshold,
                    "edge_display_limit": edge_display_limit or top_n,
                },
                "is_demo": True,
                "read_only": True,
            }

            download_filename = "demo-analysis-metadata.json"

            return Response(
                content=json.dumps(payload, indent=2),
                media_type="application/json",
                headers={
                    "Content-Disposition": f'attachment; filename="{download_filename}"'
                },
            )
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    metadata_path = project_dir / "metadata.json"
    project_manifest_path = project_dir / "project.json"
    jobs_path = project_dir / "jobs.json"

    if not metadata_path.exists() or not project_manifest_path.exists() or not jobs_path.exists():
        raise HTTPException(status_code=404, detail="Project metadata not found.")

    try:
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        project_manifest = json.loads(project_manifest_path.read_text(encoding="utf-8"))
        jobs = json.loads(jobs_path.read_text(encoding="utf-8"))

        if not isinstance(jobs, list) or not jobs:
            raise HTTPException(status_code=404, detail="No jobs found for project.")

        latest_job = jobs[-1] if isinstance(jobs[-1], dict) else {}
        tasks = latest_job.get("tasks", []) if isinstance(latest_job, dict) else []
        resolved_parameters_by_algorithm = latest_job.get(
            "resolved_algorithm_parameters"
        )
        if not isinstance(resolved_parameters_by_algorithm, dict):
            resolved_parameters_by_algorithm = {}

        overrides_by_algorithm = latest_job.get("algorithm_parameter_overrides")
        if not isinstance(overrides_by_algorithm, dict):
            overrides_by_algorithm = latest_job.get("algorithm_parameters")
        if not isinstance(overrides_by_algorithm, dict):
            overrides_by_algorithm = project_manifest.get("algorithm_parameters")
        if not isinstance(overrides_by_algorithm, dict):
            overrides_by_algorithm = {}

        selected_algorithm_ids = [
            item.strip() for item in selected_algorithms.split(",") if item.strip()
        ]

        expression_path_value = project_manifest.get("expression_path")
        expression_path = Path(expression_path_value) if expression_path_value else None
        if expression_path and not expression_path.is_absolute():
            expression_path = project_dir / expression_path
        if expression_path:
            expression_path = expression_path.resolve()

        dataset_dimensions = metadata.get("dimensions") or project_manifest.get("dimensions")
        if not dataset_dimensions and expression_path and expression_path.exists() and expression_path.is_file():
            with expression_path.open("r", encoding="utf-8", newline="") as csv_file:
                reader = csv.reader(csv_file)
                rows = list(reader)

            if rows:
                column_count = len(rows[0])
                row_count = max(len(rows) - 1, 0)
                dataset_dimensions = {
                    "rows": row_count,
                    "columns": column_count,
                }

        preprocessing_config = (
            metadata.get("preprocessing")
            or project_manifest.get("preprocessing")
            or {}
        )
        if not isinstance(preprocessing_config, dict):
            preprocessing_config = {}

        completed_at_values = [
            task.get("completed_at")
            for task in tasks
            if isinstance(task, dict) and task.get("completed_at")
        ]
        latest_completed_at = completed_at_values[-1] if completed_at_values else None

        if isinstance(tasks, list) and tasks:
            task_statuses = [
                str(task.get("status") or "Unknown")
                for task in tasks
                if isinstance(task, dict)
            ]
            if task_statuses and all(status == "Completed" for status in task_statuses):
                computed_job_status = "Completed"
            elif any(status == "Failed" for status in task_statuses):
                computed_job_status = "Failed"
            elif any(status in {"Running", "Queued"} for status in task_statuses):
                computed_job_status = "Running"
            elif (
                task_statuses
                and all(
                    status in {"Completed", "Stopped"}
                    for status in task_statuses
                )
                and any(status == "Completed" for status in task_statuses)
            ):
                computed_job_status = "PartiallyCompleted"
            else:
                computed_job_status = latest_job.get("status") or "Unknown"
        else:
            computed_job_status = latest_job.get("status") or "Unknown"

        algorithms_summary = []
        for task in tasks:
            if not isinstance(task, dict):
                continue

            result_manifest = {}
            result_manifest_path_value = task.get("result_path")
            if result_manifest_path_value:
                result_manifest_path = Path(result_manifest_path_value)
                if not result_manifest_path.is_absolute():
                    result_manifest_path = project_dir / result_manifest_path
                result_manifest_path = result_manifest_path.resolve()
                if result_manifest_path.exists() and result_manifest_path.is_file():
                    try:
                        result_manifest = json.loads(
                            result_manifest_path.read_text(encoding="utf-8")
                        )
                    except Exception:
                        result_manifest = {}

            algorithm_name = task.get("algorithm_id")
            docker_image = (
                result_manifest.get("docker_image")
                or result_manifest.get("docker_image_version")
                or result_manifest.get("image")
                or result_manifest.get("container_image")
                or task.get("docker_image")
                or task.get("docker_image_version")
            )

            if not docker_image and algorithm_name:
                try:
                    docker_image = get_algorithm_by_id(str(algorithm_name))["docker_image"]
                except KeyError:
                    docker_image = None

            docker_version = None
            if isinstance(docker_image, str) and docker_image:
                docker_version = docker_image.rsplit(":", 1)[1] if ":" in docker_image else docker_image

            algorithm_parameters = resolved_parameters_by_algorithm.get(
                str(algorithm_name)
            )
            algorithm_overrides = overrides_by_algorithm.get(str(algorithm_name))
            if not isinstance(algorithm_overrides, dict):
                algorithm_overrides = {}
            if not isinstance(algorithm_parameters, dict):
                try:
                    algorithm_parameters = resolve_algorithm_parameters(
                        str(algorithm_name), algorithm_overrides
                    )
                except (KeyError, ValueError):
                    algorithm_parameters = dict(algorithm_overrides)

            algorithms_summary.append(
                {
                    "algorithm_name": algorithm_name,
                    "docker_version": docker_version,
                    "parameters": algorithm_parameters,
                    "customized_parameters": sorted(algorithm_overrides),
                    "status": task.get("status"),
                    "started_at": task.get("started_at"),
                    "completed_at": task.get("completed_at"),
                    "elapsed_seconds": task.get("elapsed_seconds"),
                }
            )

        payload = {
            "project_id": project_id,
            "job_identifier": metadata.get("project_name") or project_manifest.get("project_name") or project_id,
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "job": {
                "job_id": latest_job.get("job_id"),
                "status": computed_job_status,
                "created_at": latest_job.get("created_at"),
                "completed_at": latest_job.get("completed_at") or latest_completed_at,
            },
            "dataset": {
                "expression_filename": metadata.get("expression_filename")
                or project_manifest.get("expression_filename"),
                "pseudotime_filename": metadata.get("pseudotime_filename")
                or project_manifest.get("pseudotime_filename"),
                "dimensions": dataset_dimensions,
            },
            "preprocessing": preprocessing_config,
            "algorithms": algorithms_summary,
            "current_export_settings": {
                "selected_view": selected_view,
                "selected_result_scope": selected_result_scope,
                "selected_algorithms": selected_algorithm_ids,
                "evidence_threshold": evidence_threshold,
                "bootstrap_confidence_threshold": confidence_threshold,
                "direction_confidence_threshold": direction_confidence_threshold,
                "sign_stability_threshold": sign_confidence_threshold,
                "minimum_supporting_methods": consensus_threshold,
                "edge_display_limit": edge_display_limit or top_n,
            },
        }

        download_filename = f"{project_id}-analysis-metadata.json"

        return Response(
            content=json.dumps(payload, indent=2),
            media_type="application/json",
            headers={
                "Content-Disposition": f'attachment; filename="{download_filename}"'
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
