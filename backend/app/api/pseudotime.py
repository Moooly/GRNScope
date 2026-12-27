from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from ..config import PROJECTS_ROOT
from .client_identity import get_or_create_client_id, require_project_owner, require_project_reader
from ..services.demo_service import is_demo_project
from ..services.group_comparison_service import dataset_folder
from ..services.pseudotime_service import (
    PseudotimeEstimationError,
    get_pseudotime_estimation_state,
    start_pseudotime_estimation,
    stop_pseudotime_estimation,
)

router = APIRouter()
# Which dataset to use, in a project that has two.
DatasetGroup = Literal["a", "b"] | None


class EstimatePseudotimeRequest(BaseModel):
    start_cluster: str | None = None


@router.get("/api/projects/{project_id}/pseudotime/status")
def pseudotime_status(
    project_id: str, request: Request, response: Response, group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)

    return {
        "ok": True,
        "project_id": project_id,
        "estimation": get_pseudotime_estimation_state(dataset_folder(project_dir, group)),
    }


@router.post("/api/projects/{project_id}/pseudotime/estimate")
def estimate_pseudotime(
    project_id: str,
    payload: EstimatePseudotimeRequest,
    request: Request,
    response: Response,
    group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        raise HTTPException(status_code=403, detail="Demo project is read-only.")
    project_dir = PROJECTS_ROOT / project_id
    require_project_owner(project_dir, owner_id)

    try:
        target_id = str(dataset_folder(project_dir, group).relative_to(PROJECTS_ROOT))
        estimation = start_pseudotime_estimation(target_id, payload.start_cluster)
        return {"ok": True, "project_id": project_id, "estimation": estimation}
    except PseudotimeEstimationError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/api/projects/{project_id}/pseudotime/stop")
def stop_pseudotime(
    project_id: str, request: Request, response: Response, group: DatasetGroup = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        raise HTTPException(status_code=403, detail="Demo project is read-only.")
    project_dir = PROJECTS_ROOT / project_id
    require_project_owner(project_dir, owner_id)

    try:
        target_id = str(dataset_folder(project_dir, group).relative_to(PROJECTS_ROOT))
        estimation = stop_pseudotime_estimation(target_id)
        return {"ok": True, "project_id": project_id, "estimation": estimation}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
