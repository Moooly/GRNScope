from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..config import PROJECTS_ROOT
from .client_identity import get_or_create_client_id, require_project_owner, require_project_reader
from ..services.demo_service import is_demo_project
from ..services.demo_perturbation_service import (
    get_demo_perturbation_state, get_demo_perturbation_result,
    demo_perturbation_download_path,
)
from ..services.group_comparison_service import dataset_folder
from ..services.perturbation_service import (
    create_perturbation_run,
    get_gene_expression_profile,
    get_perturbation_result,
    get_perturbation_state,
    launch_perturbation_thread,
    perturbation_download_path,
)
from ..services.worker_queue import enqueue_perturbation_run, queue_enabled


router = APIRouter()
# Which dataset to use, in a project that has two.
DatasetGroup = Literal["a", "b"] | None


class PerturbationRunRequest(BaseModel):
    gene: str = Field(min_length=1, max_length=128)
    perturbation_value: float = Field(default=0.0, ge=0)
    n_propagation: int = Field(default=3, ge=1, le=5)
    clip_delta_x: bool = False


@router.get("/api/projects/{project_id}/perturbations")
def get_project_perturbations(
    project_id: str,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
    genes_only: bool = False,
):
    """Pages that only list the genes skip the latest result, which is large."""
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        return {
            "ok": True, "project_id": project_id,
            "perturbations": get_demo_perturbation_state(include_result=not genes_only),
        }

    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)
    try:
        return {
            "ok": True,
            "project_id": project_id,
            "perturbations": get_perturbation_state(
                dataset_folder(project_dir, group), include_result=not genes_only,
            ),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/perturbations/expression-profile/{gene}")
def get_project_perturbation_expression_profile(
    project_id: str,
    gene: str,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)
    try:
        return {
            "ok": True,
            "project_id": project_id,
            "profile": get_gene_expression_profile(dataset_folder(project_dir, group), gene),
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/perturbations/{run_id}")
def get_project_perturbation_result(
    project_id: str,
    run_id: str,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        try:
            return {"ok": True, "project_id": project_id, "result": get_demo_perturbation_result(run_id)}
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)
    try:
        return {
            "ok": True,
            "project_id": project_id,
            "result": get_perturbation_result(dataset_folder(project_dir, group), run_id),
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/api/projects/{project_id}/perturbations", status_code=202)
def start_project_perturbation(
    project_id: str,
    payload: PerturbationRunRequest,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        raise HTTPException(status_code=403, detail="The demo project is read-only.")

    project_dir = PROJECTS_ROOT / project_id
    require_project_owner(project_dir, owner_id)
    try:
        folder = dataset_folder(project_dir, group)
        target_id = str(folder.relative_to(PROJECTS_ROOT))
        status = create_perturbation_run(
            folder,
            gene=payload.gene,
            perturbation_value=payload.perturbation_value,
            n_propagation=payload.n_propagation,
            clip_delta_x=payload.clip_delta_x,
        )
        if queue_enabled():
            enqueue_perturbation_run(target_id, str(status["run_id"]))
        else:
            launch_perturbation_thread(target_id, str(status["run_id"]))
        return {
            "ok": True,
            "project_id": project_id,
            "run": status,
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get(
    "/api/projects/{project_id}/perturbations/{run_id}/downloads/{filename}"
)
def download_perturbation_result(
    project_id: str,
    run_id: str,
    filename: str,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        try:
            path = demo_perturbation_download_path(run_id, filename)
            return FileResponse(path, filename=filename, media_type="text/csv")
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)
    try:
        path = perturbation_download_path(dataset_folder(project_dir, group), run_id, filename)
        return FileResponse(path, filename=filename, media_type="text/csv")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
