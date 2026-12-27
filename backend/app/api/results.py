from __future__ import annotations

from collections import OrderedDict
import csv
import gzip
import hashlib
import json
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from starlette.responses import StreamingResponse

from ..api_contracts import AlgorithmResultResponse, ProjectResultsResponse
from ..config import PROJECTS_ROOT
from .client_identity import cache_publicly, get_or_create_client_id, require_project_reader
from ..repositories.job_repository import read_jobs_manifest
from ..services.group_comparison_service import dataset_folder
from ..services.result_service import read_algorithm_result
from ..services.bootstrap_benchmark_service import saved_bootstrap_benchmark
from ..services.beeline_service import (
    FULL_DATA_RUN_ID,
    BOOTSTRAP_NETWORK_ESTIMATOR,
    compute_repeat_run_spearman_from_paths,
)
from ..services.ranked_edges import compute_beeline_path_stats
from ..services.gene_coordinate_service import (get_gene_coordinate, get_coordinate_reference, project_coordinate_species)
from ..repositories.project_repository import read_project_manifest
from ..services.demo_service import (
    get_demo_algorithm_ids,
    get_demo_tasks,
    get_demo_algorithm_result_path,
    get_demo_project_root,
    get_demo_ranked_edges_path,
    is_demo_project,
)
from ..services.literature_link_service import build_literature_links
from ..services.visualization_context_service import (
    build_ground_truth_context,
    build_visualization_context,
    read_manifest_for_visualization,
)



router = APIRouter()


class ElasticNetPair(BaseModel):
    source: str = Field(min_length=1, max_length=512)
    target: str = Field(min_length=1, max_length=512)


class ElasticNetRequest(BaseModel):
    scope_id: str = Field(default="global", min_length=1, max_length=256)
    pairs: list[ElasticNetPair] = Field(max_length=100000)


@router.post("/api/projects/{project_id}/elastic-net")
def get_elastic_net(project_id: str, payload: ElasticNetRequest, request: Request, response: Response):
    from ..services.elastic_net_service import project_elastic_net

    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        project_dir = get_demo_project_root()
    else:
        project_dir = PROJECTS_ROOT / project_id
        require_project_reader(project_dir, owner_id, request)
    try:
        return {"ok": True, **project_elastic_net(
            project_dir, [(pair.source, pair.target) for pair in payload.pairs], payload.scope_id,
        )}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

CLIENT_RESULT_EDGE_FIELDS = {
    "rank",
    "source",
    "target",
    "score",
    "confidence",
    "stability",
    "mean_percentile",
    "meanPercentile",
    "bootstrap_mean_evidence",
    "bootstrap_mean_raw_score",
    "network_estimator",
    "evidence_ci_lower",
    "evidence_ci_upper",
    "full_data_evidence",
    "full_data_raw_score",
    "full_data_rank",
    "full_data_present",
    "mean_raw_score",
    "selected_runs",
    "positive_selected_runs",
    "negative_selected_runs",
    "signed_selected_runs",
    "sign_agreeing_runs",
    "bootstrap_sign_confidence",
    "bootstrap_sign_coverage",
    "bootstrap_positive_probability",
    "bootstrap_negative_probability",
    "bootstrap_sign_reference",
    "observed_runs",
    "run_count",
    "normalized_score",
    "weight",
    "edge_weight",
    "algorithm_id",
}


@lru_cache(maxsize=128)
def cached_repeat_run_stability(
    ranked_edge_files: tuple[tuple[str, str, int, int], ...],
) -> dict:
    return compute_repeat_run_spearman_from_paths({run: path for run, path, _, _ in ranked_edge_files})


_RESULT_PAYLOAD_CACHE_LIMIT = 96
_result_payload_cache: OrderedDict[tuple, dict] = OrderedDict()
# Compressed bodies: a full batch can be 20 MB of JSON but is 1 MB gzipped.
_batch_cache: OrderedDict[tuple, tuple[bytes, str]] = OrderedDict()
_path_stats_cache: OrderedDict[tuple, dict] = OrderedDict()
_result_cache_lock = Lock()


def _stat_signature(path: Path | None) -> tuple[str, int, int] | None:
    if path is None:
        return None
    try:
        st = path.stat()
    except OSError:
        return None
    return (str(path), st.st_mtime_ns, st.st_size)


def _cache_get(cache: OrderedDict, key: tuple):
    with _result_cache_lock:
        value = cache.get(key)
        if value is not None:
            cache.move_to_end(key)
        return value


def _cache_put(cache: OrderedDict, key: tuple, value, limit: int) -> None:
    with _result_cache_lock:
        cache[key] = value
        cache.move_to_end(key)
        while len(cache) > limit:
            cache.popitem(last=False)


def _accepts_gzip(header: str) -> bool:
    for item in header.lower().split(","):
        name, _, params = item.partition(";")
        if name.strip() != "gzip":
            continue
        if not params:
            return True
        try:
            return float(params.partition("=")[2]) > 0
        except ValueError:
            return False
    return False


def _batch_response(request: Request, response: Response, key: tuple, build) -> Response:
    """Send a batch that is serialized and compressed once, then reused.

    ``response`` already holds the cookie and cache headers.
    """
    entry = _cache_get(_batch_cache, key)
    if entry is None:
        body = json.dumps(build(), separators=(",", ":")).encode("utf-8")
        entry = (gzip.compress(body, 5, mtime=0), f'W/"{hashlib.sha256(body).hexdigest()[:32]}"')
        _cache_put(_batch_cache, key, entry, 24)
    packed, etag = entry
    response.headers["ETag"] = etag
    response.headers["Vary"] = "Accept-Encoding"
    validators = {tag.strip() for tag in request.headers.get("if-none-match", "").split(",")}
    if etag in validators or etag[2:] in validators or "*" in validators:
        reply = Response(status_code=304)
    elif _accepts_gzip(request.headers.get("accept-encoding", "")):
        response.headers["Content-Encoding"] = "gzip"
        reply = Response(content=packed, media_type="application/json")
    else:
        reply = Response(content=gzip.decompress(packed), media_type="application/json")
        # Keep the outer gzip middleware from compressing a gzip;q=0 response.
        if "gzip" in request.headers.get("accept-encoding", ""):
            reply.headers["Content-Encoding"] = "identity"
    reply.raw_headers.extend(response.raw_headers)
    return reply


def _pack_edges(payload: dict) -> dict:
    """Share field names only for uniform rows. Never change cached objects."""
    rows = payload.get("top_edges")
    if not rows or len(rows) < 2:
        return payload
    fields = tuple(rows[0])
    if any(tuple(row) != fields for row in rows):
        return payload
    return {**payload, "edge_fields": fields, "top_edges": [list(row.values()) for row in rows]}


def _pack_result(result: dict) -> dict:
    packed = _pack_edges(result)
    if result.get("scopes"):
        packed = {**packed, "scopes": {
            key: _pack_edges(scope) for key, scope in result["scopes"].items()
        }}
    return packed


def _load_batch(algorithm_ids: list[str], load, compact: bool = False) -> dict[str, dict]:
    batch = {}
    for algorithm_id in algorithm_ids:
        try:
            result = load(algorithm_id)
            batch[algorithm_id] = _pack_result(result) if compact else result
        except FileNotFoundError:
            continue
    return batch


def _cached_beeline_path_stats(
    ranked_edges_path: Path,
    reference_edges: list[dict],
    gt_signature: tuple,
) -> dict:
    stat_sig = _stat_signature(ranked_edges_path)
    if stat_sig is None:
        return compute_beeline_path_stats(ranked_edges_path, reference_edges)
    cache_key = (stat_sig, gt_signature)
    cached = _cache_get(_path_stats_cache, cache_key)
    if cached is not None:
        return cached
    stats = compute_beeline_path_stats(ranked_edges_path, reference_edges)
    _cache_put(_path_stats_cache, cache_key, stats, 256)
    return stats


def _stored_result_stat(project_dir: Path, algorithm_id: str) -> tuple[str, int, int] | None:
    primary = project_dir / "results" / algorithm_id.upper() / "result.json"
    sig = _stat_signature(primary)
    if sig is not None:
        return sig
    return _stat_signature(project_dir / "results" / f"{algorithm_id}.json")


def attach_beeline_path_stats(result: dict, project_dir: Path) -> dict:
    """Attach native BEELINE PathStats without making result loading fragile."""
    try:
        manifest = read_manifest_for_visualization(project_dir)
        ground_truth = build_ground_truth_context(
            project_dir=project_dir,
            manifest=manifest,
        )
        reference_edges = ground_truth.get("edges") or []
    except (OSError, UnicodeError, ValueError):
        return result
    if not reference_edges:
        return result

    gt_signature = (
        str(project_dir),
        ground_truth.get("filename"),
        ground_truth.get("eligible_edge_count"),
        ground_truth.get("analysis_gene_count"),
    )

    def stats_for_payload(payload: dict) -> dict | None:
        run_paths = payload.get("run_ranked_edges_paths")
        path_value = None
        if (
            payload.get("network_summary", {}).get("network_estimator") != BOOTSTRAP_NETWORK_ESTIMATOR
            and isinstance(run_paths, dict)
        ):
            path_value = run_paths.get(FULL_DATA_RUN_ID)
        path_value = path_value or payload.get("ranked_edges_path")
        if not path_value:
            return None
        try:
            return _cached_beeline_path_stats(
                Path(str(path_value)),
                reference_edges,
                gt_signature,
            )
        except (OSError, UnicodeError, ValueError):
            return None

    enriched = dict(result)
    enriched["bootstrap_benchmark"] = saved_bootstrap_benchmark(project_dir, result, reference_edges)
    global_stats = stats_for_payload(result)
    if global_stats is not None:
        enriched["beeline_path_stats"] = global_stats

    scopes = result.get("scopes")
    if isinstance(scopes, dict):
        enriched_scopes = {}
        for scope_id, scope_payload in scopes.items():
            if not isinstance(scope_payload, dict):
                enriched_scopes[scope_id] = scope_payload
                continue
            enriched_scope = dict(scope_payload)
            enriched_scope["bootstrap_benchmark"] = saved_bootstrap_benchmark(project_dir, scope_payload, reference_edges)
            scope_stats = stats_for_payload(scope_payload)
            if scope_stats is not None:
                enriched_scope["beeline_path_stats"] = scope_stats
            enriched_scopes[scope_id] = enriched_scope
        enriched["scopes"] = enriched_scopes

    return enriched


@router.get("/api/projects/{project_id}/visualization-context")
def get_visualization_context(
    project_id: str,
    request: Request,
    response: Response,
    genes: str | None = None,
    group: Literal["a", "b"] | None = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        project_dir = get_demo_project_root()
    else:
        project_dir = PROJECTS_ROOT / project_id
        require_project_reader(project_dir, owner_id, request)

    requested_genes = [
        value.strip()
        for value in str(genes or "").split(",")
        if value.strip()
    ]
    try:
        context = build_visualization_context(
            project_dir=project_dir if is_demo_project(project_id)
            else dataset_folder(project_dir, group),
            requested_genes=requested_genes,
        )
        if is_demo_project(project_id):
            cache_publicly(response)
        return {
            "ok": True,
            "project_id": project_id,
            **context,
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/literature-links")
def get_literature_links(project_id: str, request: Request, response: Response):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        project_dir = get_demo_project_root()
        cache_publicly(response)
    else:
        project_dir = PROJECTS_ROOT / project_id
        require_project_reader(project_dir, owner_id, request)
    try:
        context = build_literature_links(project_dir=project_dir)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "project_id": project_id, **context}


class PathwayRequest(BaseModel):
    genes: list[str] = Field(max_length=20_000)
    regulator: str | None = Field(default=None, max_length=200)


@router.post("/api/projects/{project_id}/pathways")
def get_pathways(project_id: str, payload: PathwayRequest, request: Request, response: Response):
    from ..services.pathway_service import project_pathways

    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        project_dir = get_demo_project_root()
    else:
        project_dir = PROJECTS_ROOT / project_id
        require_project_reader(project_dir, owner_id, request)
    try:
        return {"ok": True, **project_pathways(project_dir=project_dir, genes=payload.genes, without=payload.regulator)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def compact_result_for_client(result: dict) -> dict:
    """Return only fields needed by the project-detail UI.

    Older saved result manifests may keep detailed per-run debugging fields
    such as run_ranks and file paths. Those are useful on disk, but expensive
    to send to the browser and are not used by the visualization/table views.
    """
    edges = (
        result.get("top_edges")
        or result.get("edges")
        or result.get("ranked_edges")
        or []
    )

    def compact_edges_for_client(edges: list) -> list[dict]:
        compact_edges: list[dict] = []
        for edge in edges:
            if not isinstance(edge, dict):
                continue
            source = str(edge.get("source", "")).strip()
            target = str(edge.get("target", "")).strip()
            if source and target and source == target:
                continue

            normalized_edge = dict(edge)
            has_bootstrap_sign_counts = (
                "positive_selected_runs" in edge
                or "negative_selected_runs" in edge
            )
            if has_bootstrap_sign_counts:
                positive_runs = int(edge.get("positive_selected_runs", 0) or 0)
                negative_runs = int(edge.get("negative_selected_runs", 0) or 0)
                signed_runs = positive_runs + negative_runs
                selected_runs = int(edge.get("selected_runs", 0) or 0)
                normalized_edge["signed_selected_runs"] = signed_runs
                normalized_edge["bootstrap_positive_probability"] = (
                    positive_runs / signed_runs if signed_runs else None
                )
                normalized_edge["bootstrap_negative_probability"] = (
                    negative_runs / signed_runs if signed_runs else None
                )
                normalized_edge["bootstrap_sign_coverage"] = (
                    signed_runs / selected_runs if selected_runs else None
                )

                full_data_score = edge.get("full_data_raw_score")
                full_data_present = bool(edge.get("full_data_present"))
                if (
                    edge.get("network_estimator") != BOOTSTRAP_NETWORK_ESTIMATOR
                    and full_data_present and full_data_score is not None
                ):
                    reference_score = float(full_data_score)
                    reference = "full_data"
                else:
                    reference_score = float(
                        edge.get(
                            "bootstrap_mean_raw_score",
                            edge.get("mean_raw_score", 0.0),
                        )
                        or 0.0
                    )
                    reference = "bootstrap_mean"

                reference_sign = (
                    1 if reference_score > 0 else -1 if reference_score < 0 else 0
                )
                if reference_sign and signed_runs:
                    agreeing_runs = (
                        positive_runs if reference_sign > 0 else negative_runs
                    )
                    normalized_edge["sign_agreeing_runs"] = agreeing_runs
                    normalized_edge["bootstrap_sign_confidence"] = (
                        agreeing_runs / signed_runs
                    )
                    normalized_edge["bootstrap_sign_reference"] = reference
                else:
                    normalized_edge["sign_agreeing_runs"] = None
                    normalized_edge["bootstrap_sign_confidence"] = None
                    normalized_edge["bootstrap_sign_reference"] = None

            compact_edges.append(
                {
                    key: value
                    for key, value in normalized_edge.items()
                    if key in CLIENT_RESULT_EDGE_FIELDS
                }
            )
        return compact_edges

    compact_edges = compact_edges_for_client(edges)

    def compact_confidence_summary(
        summary: object,
        run_paths: object = None,
    ) -> dict | None:
        if not isinstance(summary, dict):
            return None

        repeat_run_stability = summary.get("repeat_run_stability")
        if not isinstance(repeat_run_stability, dict) and isinstance(run_paths, dict):
            files = []
            for run_id, path in run_paths.items():
                if not path:
                    continue
                try:
                    stat = Path(path).stat()
                except OSError:
                    continue
                files.append((str(run_id), str(path), stat.st_mtime_ns, stat.st_size))
            if run_paths:
                repeat_run_stability = cached_repeat_run_stability(tuple(sorted(files)))

        early_stopping = summary.get("early_stopping")
        compact_early_stopping = None
        if isinstance(early_stopping, dict):
            compact_checks = []
            for check in early_stopping.get("checks", []):
                if not isinstance(check, dict):
                    continue
                compact_checks.append(
                    {
                        key: check.get(key)
                        for key in (
                            "method",
                            "run_count",
                            "stop_rho",
                            "stop_comparison",
                            "compared_edges",
                            "rho",
                            "stop_early",
                            "status",
                            "message",
                        )
                        if check.get(key) is not None
                    }
                )
            compact_early_stopping = {
                key: early_stopping.get(key)
                for key in (
                    "enabled",
                    "method",
                    "stop_rho",
                    "stop_comparison",
                    "stop_streak",
                    "min_runs",
                    "stopped_early",
                    "stopped_after_runs",
                    "streak",
                )
                if early_stopping.get(key) is not None
            }
            compact_early_stopping["checks"] = compact_checks

        compact_repeat_run_stability = None
        if isinstance(repeat_run_stability, dict):
            compact_repeat_run_stability = {
                key: repeat_run_stability.get(key)
                for key in (
                    "method",
                    "edge_universe",
                    "run_count",
                    "usable_run_count",
                    "pair_count",
                    "median_rho",
                    "mad_rho",
                    "minimum_rho",
                    "maximum_rho",
                    "status",
                )
                if repeat_run_stability.get(key) is not None
            }
            compact_pairs = []
            for pair in repeat_run_stability.get("pairs", []):
                if not isinstance(pair, dict):
                    continue
                compact_pairs.append(
                    {
                        key: pair.get(key)
                        for key in ("first_run", "second_run", "rho")
                        if pair.get(key) is not None
                    }
                )
            compact_repeat_run_stability["pairs"] = compact_pairs

        compact_summary = {
            key: summary.get(key)
            for key in (
                "bootstrap_runs",
                "planned_bootstrap_runs",
                "min_runs",
                "stop_rho",
                "stop_comparison",
                "stop_streak",
                "early_stopping_enabled",
                "subsample_fraction",
                "sample_size_fraction",
                "sampling_unit",
                "sampling_with_replacement",
                "resampling_scheme",
                "confidence_definition",
                "evidence_definition",
                "network_estimator",
                "interval_definition",
                "sign_confidence_definition",
                "sign_coverage_definition",
                "full_data_run_id",
                "total_algorithm_runs",
                "confidence_evidence_threshold",
            )
            if summary.get(key) is not None
        }
        if compact_early_stopping is not None:
            compact_summary["early_stopping"] = compact_early_stopping
        if compact_repeat_run_stability is not None:
            compact_summary["repeat_run_stability"] = compact_repeat_run_stability
        return compact_summary

    compact_scopes = {}
    edges_per_target = int(
        (result.get("confidence_summary") or {}).get("max_regulators_per_target") or 20
    )
    scopes = result.get("scopes")
    if isinstance(scopes, dict):
        for scope_id, scope_payload in scopes.items():
            if not isinstance(scope_payload, dict):
                continue
            if scope_payload.get("scope_type") == "half":
                continue  # Only a chance baseline; never a network to browse.
            scope_edges = scope_payload.get("top_edges") or []
            if scope_payload.get("scope_type") == "group":
                scope_edges = strongest_per_target(scope_edges, edges_per_target)
            compact_scopes[str(scope_id)] = {
                "scope_id": scope_payload.get("scope_id") or scope_id,
                "scope_label": scope_payload.get("scope_label") or scope_id,
                "scope_type": scope_payload.get("scope_type"),
                "cell_count": scope_payload.get("cell_count"),
                "status": scope_payload.get("status"),
                "skip_reason": scope_payload.get("skip_reason"),
                "algorithm_preprocessing": scope_payload.get(
                    "algorithm_preprocessing"
                ),
                "network_summary": scope_payload.get("network_summary"),
                "confidence_summary": compact_confidence_summary(
                    scope_payload.get("confidence_summary"),
                    scope_payload.get("run_ranked_edges_paths"),
                ),
                "beeline_path_stats": scope_payload.get("beeline_path_stats"),
                "bootstrap_benchmark": scope_payload.get("bootstrap_benchmark"),
                "top_edges": compact_edges_for_client(scope_edges),
            }

    compact = {
        "algorithm_id": result.get("algorithm_id"),
        "started_at": result.get("started_at"),
        "started_at_timestamp": result.get("started_at_timestamp"),
        "generated_at": result.get("generated_at"),
        "completed_at": result.get("completed_at"),
        "completed_at_timestamp": result.get("completed_at_timestamp"),
        "elapsed_seconds": result.get("elapsed_seconds"),
        "algorithm_preprocessing": result.get("algorithm_preprocessing"),
        "network_summary": result.get("network_summary"),
        # Saved manifests from older releases may still contain self-edges.
        # Report the count of edges we actually return so the summary and
        # table cannot disagree after compatibility filtering.
        "edge_count": len(compact_edges),
        "confidence_summary": compact_confidence_summary(
            result.get("confidence_summary"),
            result.get("run_ranked_edges_paths"),
        ),
        "beeline_path_stats": result.get("beeline_path_stats"),
        "bootstrap_benchmark": result.get("bootstrap_benchmark"),
        "top_edges": compact_edges,
        "scope_order": [
            scope_id for scope_id in result.get("scope_order") or []
            if scope_id in compact_scopes
        ] or None,
        "scopes": compact_scopes or None,
    }

    return {key: value for key, value in compact.items() if value is not None}


def strongest_per_target(edges: list, limit: int) -> list:
    """The usual edge list of a group network, which is stored longer."""
    seen: dict = {}
    kept = []
    for edge in sorted(edges, key=lambda e: -(e.get("score") or 0)):
        seen[edge.get("target")] = seen.get(edge.get("target"), 0) + 1
        if seen[edge.get("target")] <= limit:
            kept.append(edge)
    return kept


def limit_result_edges(result: dict, limit: int) -> dict:
    """Trim ``top_edges`` (and each scope's ``top_edges``) to the strongest
    ``limit`` edges by rank, leaving ``edge_count`` as the true total so the
    client still knows the full network is larger. Used for the fast first-paint
    load; the client fetches the untrimmed payload in the background afterwards.
    """
    if limit <= 0:
        return result

    def strongest(edges: list) -> list:
        def rank_key(edge: dict):
            rank = edge.get("rank")
            return rank if isinstance(rank, (int, float)) else float("inf")

        return sorted(
            [edge for edge in edges if isinstance(edge, dict)],
            key=rank_key,
        )[:limit]

    trimmed = dict(result)
    if isinstance(result.get("top_edges"), list):
        trimmed["top_edges"] = strongest(result["top_edges"])

    scopes = result.get("scopes")
    if isinstance(scopes, dict):
        trimmed_scopes = {}
        for scope_id, scope_payload in scopes.items():
            if isinstance(scope_payload, dict) and isinstance(
                scope_payload.get("top_edges"), list
            ):
                trimmed_scopes[scope_id] = {
                    **scope_payload,
                    "top_edges": strongest(scope_payload["top_edges"]),
                }
            else:
                trimmed_scopes[scope_id] = scope_payload
        trimmed["scopes"] = trimmed_scopes

    return trimmed


def share_global_scope_edges(result: dict) -> dict:
    """Send the global scope's edges once.

    The global scope repeats ``top_edges`` verbatim, which doubles a payload
    that can reach 10 MB. The client restores the missing list on arrival.
    """
    scopes = result.get("scopes") or {}
    if "group_a" in scopes:
        # Two datasets: the client reads each one from its own scope.
        return {**result, "top_edges": []}
    scope = scopes.get("global")
    if not scope or not result.get("top_edges") or scope.get("top_edges") != result["top_edges"]:
        return result
    shared = {key: value for key, value in scope.items() if key != "top_edges"}
    return {**result, "scopes": {**scopes, "global": shared}}


def iter_result_edges(result: dict):
    edges = (
        result.get("edges")
        or result.get("top_edges")
        or result.get("ranked_edges")
        or []
    )

    for edge in edges:
        if isinstance(edge, dict):
            yield edge

    scopes = result.get("scopes")
    if not isinstance(scopes, dict):
        return
    for scope_payload in scopes.values():
        if not isinstance(scope_payload, dict):
            continue
        for edge in scope_payload.get("top_edges") or []:
            if isinstance(edge, dict):
                yield edge


def attach_gene_coordinates_to_result(result: dict, species: str | None) -> dict:
    """Attach chromosome coordinate metadata for genes in a result payload.

    The frontend can use `gene_coordinates` to place genes by chromosome/start
    position in the Circos view. This keeps the edge payload unchanged while
    adding a lookup table keyed by gene name.
    """
    gene_names: set[str] = set()
    for edge in iter_result_edges(result):
        source = str(edge.get("source", "")).strip()
        target = str(edge.get("target", "")).strip()

        if source:
            gene_names.add(source)
        if target:
            gene_names.add(target)

    gene_coordinates = {}
    for gene_name in sorted(gene_names):
        coordinate = get_gene_coordinate(gene_name, species)
        if coordinate:
            gene_coordinates[gene_name] = coordinate

    return {
        **result,
        "gene_coordinates": gene_coordinates,
        "gene_coordinate_count": len(gene_coordinates),
        "genome_reference": get_coordinate_reference(species),
    }


def read_demo_algorithm_result_from_json(algorithm_id: str) -> dict:
    result_path = get_demo_algorithm_result_path(algorithm_id)
    result = json.loads(result_path.read_text(encoding="utf-8"))
    result["project_id"] = "demo"
    result["job_id"] = "demo"
    result["algorithm_id"] = algorithm_id.upper()
    result["source_file"] = str(result_path)

    try:
        result["ranked_edges_path"] = str(get_demo_ranked_edges_path(algorithm_id))
    except FileNotFoundError:
        result.pop("ranked_edges_path", None)

    return attach_gene_coordinates_to_result(compact_result_for_client(result), "human")


def read_demo_algorithm_result_from_csv(algorithm_id: str) -> dict:
    ranked_edges_path = get_demo_ranked_edges_path(algorithm_id)

    with ranked_edges_path.open("r", encoding="utf-8", newline="") as csv_file:
        sample = csv_file.read(4096)
        csv_file.seek(0)

        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",\t;")
        except csv.Error:
            dialect = csv.excel_tab if "\t" in sample and sample.count("\t") >= sample.count(",") else csv.excel

        reader = csv.DictReader(csv_file, dialect=dialect)
        fieldnames = reader.fieldnames or []

        source_field = next(
            (
                field
                for field in fieldnames
                if field.lower().strip() in {"gene1", "source", "source gene", "source_gene"}
            ),
            fieldnames[0] if len(fieldnames) >= 1 else None,
        )
        target_field = next(
            (
                field
                for field in fieldnames
                if field.lower().strip() in {"gene2", "target", "target gene", "target_gene"}
            ),
            fieldnames[1] if len(fieldnames) >= 2 else None,
        )
        weight_field = next(
            (
                field
                for field in fieldnames
                if field.lower().strip() in {"edgeweight", "edge weight", "weight", "score", "confidence"}
            ),
            fieldnames[2] if len(fieldnames) >= 3 else None,
        )

        if not source_field or not target_field:
            raise ValueError(f"Demo ranked edges CSV has invalid columns: {fieldnames}")

        edges = []
        for rank, row in enumerate(reader, start=1):
            source = str(row.get(source_field, "")).strip()
            target = str(row.get(target_field, "")).strip()

            if not source or not target:
                continue

            raw_weight = row.get(weight_field, "") if weight_field else ""
            try:
                weight = float(raw_weight)
            except (TypeError, ValueError):
                weight = 0.0

            edges.append(
                {
                    "rank": rank,
                    "source": source,
                    "target": target,
                    "weight": weight,
                    "score": weight,
                    "edge_weight": weight,
                    "algorithm_id": algorithm_id.upper(),
                }
            )

    return attach_gene_coordinates_to_result(
        compact_result_for_client(
            {
                "algorithm_id": algorithm_id.upper(),
                "edge_count": len(edges),
                "edges": edges,
                "top_edges": edges,
                "ranked_edges": edges,
                "source_file": str(ranked_edges_path),
            }
        ),
        "human",
    )


@router.get(
    "/api/projects/{project_id}/results",
    response_model=ProjectResultsResponse,
    response_model_exclude_unset=True,
)
def get_project_results(project_id: str, request: Request, response: Response):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        results = []
        for task in get_demo_tasks():
            algorithm_id = task["algorithm_id"]
            try:
                result_path = get_demo_algorithm_result_path(algorithm_id)
                status = "Completed"
            except FileNotFoundError:
                try:
                    result_path = get_demo_ranked_edges_path(algorithm_id)
                    status = "Completed"
                except FileNotFoundError:
                    status = "Failed"
                    result_path = None

            results.append(
                {
                    "algorithm_id": algorithm_id,
                    "status": status,
                    "result_path": str(result_path) if result_path else None,
                    **{key: task[key] for key in (
                        "started_at", "started_at_timestamp", "completed_at",
                        "completed_at_timestamp", "elapsed_seconds",
                    )},
                    "progress_percent": 100 if status == "Completed" else 0,
                    "progress_label": status,
                }
            )

        return {
            "ok": True,
            "project_id": project_id,
            "job_id": "demo",
            "results": results,
            "is_demo": True,
            "read_only": True,
        }

    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    try:
        jobs_manifest = read_jobs_manifest(project_dir)
        latest_job = jobs_manifest[-1] if jobs_manifest else None

        if not latest_job:
            return {
                "ok": True,
                "project_id": project_id,
                "results": [],
            }

        results = []
        for task in latest_job.get("tasks", []):
            # Settings may rewrite an existing result without changing the job
            # ID or the task completion time. Invalidate the tab's cached rows.
            revision = None
            if task.get("status") == "Completed" and task.get("algorithm_id"):
                sig = _stored_result_stat(project_dir, task["algorithm_id"])
                if sig:
                    revision = f"{sig[1]}-{sig[2]}"
            results.append(
                {
                    "algorithm_id": task.get("algorithm_id"),
                    "status": task.get("status"),
                    "result_path": task.get("result_path"),
                    "result_revision": revision,
                    "error_message": task.get("error_message"),
                    "error_type": task.get("error_type"),
                    "started_at": task.get("started_at"),
                    "started_at_timestamp": task.get("started_at_timestamp"),
                    "completed_at": task.get("completed_at"),
                    "completed_at_timestamp": task.get("completed_at_timestamp"),
                    "elapsed_seconds": task.get("elapsed_seconds"),
                    "progress_percent": task.get("progress_percent"),
                    "progress_label": task.get("progress_label"),
                    "estimated_remaining_seconds": task.get("estimated_remaining_seconds"),
                    "estimated_remaining_min_seconds": task.get(
                        "estimated_remaining_min_seconds"
                    ),
                    "estimated_remaining_max_seconds": task.get(
                        "estimated_remaining_max_seconds"
                    ),
                    "latest_attempt_status": task.get("latest_attempt_status"),
                    "latest_attempt_error_message": task.get(
                        "latest_attempt_error_message"
                    ),
                    "latest_attempt_elapsed_seconds": task.get(
                        "latest_attempt_elapsed_seconds"
                    ),
                    "latest_attempt_completed_at": task.get(
                        "latest_attempt_completed_at"
                    ),
                }
            )

        return {
            "ok": True,
            "project_id": project_id,
            "job_id": latest_job.get("job_id"),
            "results": results,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/api/projects/{project_id}/gene-selection-audit")
def get_gene_selection_audit(
    project_id: str,
    request: Request,
    response: Response,
    stage: str | None = None,
    algorithm_id: str | None = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        raise HTTPException(
            status_code=404,
            detail="Gene-selection details are unavailable for the demo project.",
        )

    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)

    normalized_algorithm_id = str(algorithm_id or "").strip().upper()
    normalized_stage = str(stage or "").strip().lower()
    if bool(normalized_algorithm_id) == bool(normalized_stage):
        raise HTTPException(
            status_code=400,
            detail="Choose either a preprocessing stage or an algorithm.",
        )

    if normalized_algorithm_id:
        audit_path = (
            project_dir
            / "results"
            / normalized_algorithm_id
            / "gene_selection_audit.json"
        )
    else:
        if normalized_stage not in {"detection", "trajectory", "variance"}:
            raise HTTPException(
                status_code=400,
                detail="Unknown preprocessing stage.",
            )
        audit_path = (
            project_dir
            / "preprocessed"
            / "gene_selection_audits"
            / f"{normalized_stage}.json"
        )

    try:
        audit = json.loads(audit_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=404,
            detail="Gene-selection details are not available for this result.",
        ) from exc

    if not isinstance(audit, dict):
        raise HTTPException(
            status_code=404,
            detail="Gene-selection details are not available for this result.",
        )
    if normalized_stage:
        try:
            preprocessing_manifest = json.loads(
                (
                    project_dir / "preprocessed" / "manifest.json"
                ).read_text(encoding="utf-8")
            )
        except (OSError, json.JSONDecodeError) as exc:
            raise HTTPException(
                status_code=404,
                detail="Gene-selection details are not available for this result.",
            ) from exc
        if (
            audit.get("preprocessing_signature")
            != preprocessing_manifest.get("signature")
        ):
            raise HTTPException(
                status_code=404,
                detail="Gene-selection details are out of date for this result.",
            )

    return {
        "ok": True,
        "project_id": project_id,
        "stage": audit.get("stage"),
        "algorithm_id": audit.get("algorithm_id"),
        "input_gene_count": audit.get("input_gene_count"),
        "retained_gene_count": audit.get("retained_gene_count"),
        "removed_gene_count": audit.get("removed_gene_count"),
        "retained_gene_names": audit.get("retained_gene_names") or [],
        "removed_gene_names": audit.get("removed_gene_names") or [],
    }


def _load_demo_algorithm_result(algorithm_id: str, limit: int | None = None) -> dict:
    demo_path: Path | None = None
    demo_kind = "json"
    try:
        demo_path = get_demo_algorithm_result_path(algorithm_id)
    except FileNotFoundError:
        demo_kind = "csv"
        demo_path = get_demo_ranked_edges_path(algorithm_id)
    cache_key = ("demo", algorithm_id.upper(), demo_kind, _stat_signature(demo_path), limit)
    result = _cache_get(_result_payload_cache, cache_key)
    if result is None:
        result = (
            read_demo_algorithm_result_from_json(algorithm_id)
            if demo_kind == "json"
            else read_demo_algorithm_result_from_csv(algorithm_id)
        )
        if limit and limit > 0:
            result = limit_result_edges(result, limit)
        result = share_global_scope_edges(result)
        _cache_put(_result_payload_cache, cache_key, result, _RESULT_PAYLOAD_CACHE_LIMIT)
    return result


def _load_project_algorithm_result(
    project_dir: Path, algorithm_id: str, limit: int | None = None
) -> dict:
    result_sig = _stored_result_stat(project_dir, algorithm_id)
    manifest_sig = _stat_signature(project_dir / "project.json")
    metadata_sig = _stat_signature(project_dir / "metadata.json")
    cache_key = ("project", str(project_dir), algorithm_id.upper(), result_sig, manifest_sig, metadata_sig, limit)
    result = _cache_get(_result_payload_cache, cache_key) if result_sig is not None else None
    if result is None:
        stored_result = read_algorithm_result(project_dir, algorithm_id)
        compact = compact_result_for_client(
            attach_beeline_path_stats(stored_result, project_dir)
        )
        if limit and limit > 0:
            compact = limit_result_edges(compact, limit)
        compact = share_global_scope_edges(compact)
        result = attach_gene_coordinates_to_result(
            compact, project_coordinate_species(read_project_manifest(project_dir))
        )
        if result_sig is not None:
            _cache_put(_result_payload_cache, cache_key, result, _RESULT_PAYLOAD_CACHE_LIMIT)
    return result


@router.get("/api/projects/{project_id}/results/batch")
def get_algorithm_results_batch(
    project_id: str,
    request: Request,
    response: Response,
    algorithms: str | None = None,
    limit: int | None = None,
    compact: bool = False,
):
    """Return multiple completed algorithm payloads in one cached JSON response."""
    owner_id = get_or_create_client_id(request, response)
    requested_ids = [
        item.strip().upper()
        for item in str(algorithms or "").split(",")
        if item.strip()
    ]

    if is_demo_project(project_id):
        target_ids = requested_ids or get_demo_algorithm_ids()
        cache_publicly(response)
        return _batch_response(
            request, response, ("demo-batch", tuple(target_ids), limit, compact),
            lambda: {
                "ok": True,
                "project_id": project_id,
                "results": _load_batch(target_ids, lambda item: _load_demo_algorithm_result(item, limit), compact),
                "is_demo": True,
                "read_only": True,
            },
        )

    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)

    if not requested_ids:
        jobs_manifest = read_jobs_manifest(project_dir)
        latest_job = jobs_manifest[-1] if jobs_manifest else None
        requested_ids = [
            str(task.get("algorithm_id")).strip().upper()
            for task in (latest_job.get("tasks", []) if latest_job else [])
            if task.get("status") == "Completed" and task.get("algorithm_id")
        ]

    stat_sigs = tuple(_stored_result_stat(project_dir, alg_id) for alg_id in requested_ids)
    manifest_sig = _stat_signature(project_dir / "project.json")
    metadata_sig = _stat_signature(project_dir / "metadata.json")
    batch_key = ("project-batch", str(project_dir), tuple(requested_ids), stat_sigs, manifest_sig, metadata_sig, limit, compact)
    response.headers["Cache-Control"] = "private, no-cache"
    return _batch_response(
        request, response, batch_key,
        lambda: {
            "ok": True,
            "project_id": project_id,
            "results": _load_batch(
                requested_ids, lambda item: _load_project_algorithm_result(project_dir, item, limit), compact
            ),
        },
    )


@router.get(
    "/api/projects/{project_id}/results/{algorithm_id}",
    response_model=AlgorithmResultResponse,
    response_model_exclude_unset=True,
)
def get_algorithm_result(
    project_id: str,
    algorithm_id: str,
    request: Request,
    response: Response,
    limit: int | None = None,
):
    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        try:
            result = _load_demo_algorithm_result(algorithm_id, limit)
            cache_publicly(response)
            return {
                "ok": True,
                "project_id": project_id,
                "algorithm_id": algorithm_id,
                "result": result,
                "is_demo": True,
                "read_only": True,
            }
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    project_dir = PROJECTS_ROOT / project_id

    require_project_reader(project_dir, owner_id, request)

    try:
        result = _load_project_algorithm_result(project_dir, algorithm_id, limit)
        response.headers["Cache-Control"] = "private, no-cache"
        return {
            "ok": True,
            "project_id": project_id,
            "algorithm_id": algorithm_id,
            "result": result,
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


class ExpressionReportRequest(BaseModel):
    scope_id: str = Field(default="global", min_length=1, max_length=256)
    gene: str = Field(min_length=1, max_length=512)
    targets: list[str] = Field(default_factory=list, max_length=50)
    export: bool = False


@router.get("/api/projects/{project_id}/group-comparison")
def get_group_comparison(project_id: str, request: Request, response: Response):
    from ..services.group_comparison_service import group_comparison_report

    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        raise HTTPException(status_code=404, detail="This demo dataset has no differential network analysis.")
    project_dir = PROJECTS_ROOT / project_id
    require_project_reader(project_dir, owner_id, request)
    try:
        return {"ok": True, **group_comparison_report(project_dir)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/api/projects/{project_id}/expression-report")
def get_expression_report(project_id: str, payload: ExpressionReportRequest, request: Request, response: Response):
    from ..services.regulatory_activity import expression_report

    owner_id = get_or_create_client_id(request, response)
    if is_demo_project(project_id):
        project_dir = get_demo_project_root()
    else:
        project_dir = PROJECTS_ROOT / project_id
        require_project_reader(project_dir, owner_id, request)
    response.headers["Cache-Control"] = "private, no-store"
    try:
        result = expression_report(project_dir, payload.scope_id, payload.gene, payload.targets, export=payload.export)
        if payload.export:
            return StreamingResponse(result, media_type="text/csv", headers={
                "Cache-Control": "private, no-store",
                "Content-Disposition": 'attachment; filename="cell-scores.csv"',
            })
        return result
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Expression data unavailable for this scope.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
