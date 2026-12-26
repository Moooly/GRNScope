from fastapi import APIRouter, HTTPException, Response

from app.algorithm_registry import get_algorithm_by_id, get_algorithms, get_recommended_algorithms
from app.api_contracts import AlgorithmResponse

router = APIRouter(prefix="/algorithms", tags=["algorithms"])
_CATALOG_CACHE_HEADER = "public, max-age=3600, stale-while-revalidate=86400"


@router.get(
    "", response_model=list[AlgorithmResponse], response_model_exclude_unset=True
)
def list_algorithms(
    response: Response,
    include_inactive: bool = False,
    requires_pseudotime: bool | None = None,
):
    response.headers["Cache-Control"] = _CATALOG_CACHE_HEADER
    return get_algorithms(
        include_inactive=include_inactive,
        requires_pseudotime=requires_pseudotime,
    )


@router.get(
    "/recommended",
    response_model=list[AlgorithmResponse],
    response_model_exclude_unset=True,
)
def list_recommended_algorithms(response: Response):
    response.headers["Cache-Control"] = _CATALOG_CACHE_HEADER
    return get_recommended_algorithms()


@router.get(
    "/{algorithm_id}",
    response_model=AlgorithmResponse,
    response_model_exclude_unset=True,
)
def read_algorithm(algorithm_id: str, response: Response):
    response.headers["Cache-Control"] = _CATALOG_CACHE_HEADER
    try:
        return get_algorithm_by_id(algorithm_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Algorithm not found.") from exc
