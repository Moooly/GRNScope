from __future__ import annotations

from collections import OrderedDict
import csv
import hashlib
import json
from pathlib import Path
from threading import Lock

import numpy as np
import pandas as pd
from scipy.interpolate import make_lsq_spline, make_smoothing_spline
from sklearn import __version__ as sklearn_version
from sklearn.manifold import TSNE

from ..atomic_io import atomic_write_json
from .gene_ordering_service import (
    GeneOrderingGenerationError,
    _read_pseudotime_frame,
)
from .matrix_transformation_service import (
    MatrixTransformationError,
    read_expression_frame,
)


MAX_TRAJECTORY_GENES = 8
# Genes drawn in the expression-cascade heatmap (requested genes first, then
# the most variable ones), each sampled at a coarser grid to keep it small.
MAX_CASCADE_GENES = 40
CASCADE_POINT_COUNT = 40
TRAJECTORY_SPLINE_POINT_COUNT = 100
TRAJECTORY_SPLINE_INTERNAL_KNOTS = 2
MAX_TRAJECTORY_EMBEDDING_CELLS = 700
MAX_TRAJECTORY_EMBEDDING_GENES = 500
TRAJECTORY_PATH_BIN_COUNT = 24
MAX_SLINGSHOT_CURVE_POINTS = 300
TRAJECTORY_EMBEDDING_CACHE_LIMIT = 8
# Raise when the layout calculation changes, to drop saved layouts.
EMBEDDING_VERSION = 1
GROUND_TRUTH_CACHE_LIMIT = 64
VISUALIZATION_CONTEXT_CACHE_LIMIT = 32

_trajectory_embedding_cache: dict[tuple, dict | None] = {}
_ground_truth_cache: OrderedDict[tuple, dict] = OrderedDict()
_visualization_context_cache: OrderedDict[tuple, dict] = OrderedDict()
_cache_lock = Lock()


def _file_stat_key(path: Path | None) -> tuple[str, int, int] | None:
    if path is None:
        return None
    try:
        st = path.stat()
    except OSError:
        return None
    return (str(path.resolve()), st.st_mtime_ns, st.st_size)


def _lru_get(cache: OrderedDict, key: tuple):
    with _cache_lock:
        value = cache.get(key)
        if value is not None:
            cache.move_to_end(key)
        return value


def _lru_put(cache: OrderedDict, key: tuple, value: dict, limit: int) -> None:
    with _cache_lock:
        cache[key] = value
        cache.move_to_end(key)
        while len(cache) > limit:
            cache.popitem(last=False)


def _existing_path(
    project_dir: Path,
    manifest: dict,
    *,
    path_keys: tuple[str, ...],
    filename_keys: tuple[str, ...],
    fallback_patterns: tuple[str, ...],
) -> Path | None:
    for key in path_keys:
        raw_path = manifest.get(key)
        if raw_path:
            candidate = Path(str(raw_path))
            if not candidate.is_absolute():
                candidate = project_dir / candidate
            if candidate.exists():
                return candidate
            local_candidate = project_dir / candidate.name
            if local_candidate.exists():
                return local_candidate

    for key in filename_keys:
        filename = manifest.get(key)
        if not filename:
            continue
        for parent in (project_dir, project_dir / "inputs"):
            candidate = parent / str(filename)
            if candidate.exists():
                return candidate

    for pattern in fallback_patterns:
        matches = sorted(project_dir.glob(pattern))
        if matches:
            return matches[0]
        input_matches = sorted((project_dir / "inputs").glob(pattern))
        if input_matches:
            return input_matches[0]
    return None


def _expression_path(project_dir: Path, manifest: dict) -> Path | None:
    return _existing_path(
        project_dir,
        manifest,
        path_keys=("expression_path",),
        filename_keys=("expression_filename",),
        fallback_patterns=("expression__*.csv", "*Expression*.csv"),
    )


def _analysis_expression_path(
    project_dir: Path,
    manifest: dict,
) -> tuple[Path | None, bool]:
    preprocessed_path = _existing_path(
        project_dir,
        manifest,
        path_keys=("preprocessed_expression_path",),
        filename_keys=(),
        fallback_patterns=(),
    )
    if preprocessed_path:
        return preprocessed_path, True
    return _expression_path(project_dir, manifest), False


def _pseudotime_path(project_dir: Path, manifest: dict) -> Path | None:
    return _existing_path(
        project_dir,
        manifest,
        path_keys=("pseudotime_path",),
        filename_keys=("pseudotime_filename",),
        fallback_patterns=("pseudotime__*.csv", "*PseudoTime*.csv", "*pseudotime*.csv"),
    )


def _ground_truth_path(project_dir: Path, manifest: dict) -> Path | None:
    explicit = _existing_path(
        project_dir,
        manifest,
        path_keys=("ground_truth_path", "gold_standard_path", "reference_network_path"),
        filename_keys=(
            "ground_truth_filename",
            "gold_standard_filename",
            "reference_network_filename",
        ),
        fallback_patterns=(),
    )
    if explicit:
        return explicit

    for parent in (project_dir, project_dir / "inputs"):
        if not parent.exists():
            continue
        for candidate in sorted(parent.iterdir()):
            if not candidate.is_file():
                continue
            normalized_name = candidate.name.lower().replace("-", "_")
            if any(
                marker in normalized_name
                for marker in ("ground_truth", "gold_standard", "goldstandard", "reference_network")
            ):
                return candidate
    return None


def _fit_expression_spline(
    pseudotime: np.ndarray,
    expression: np.ndarray,
    point_count: int = TRAJECTORY_SPLINE_POINT_COUNT,
) -> list[dict]:
    """Fit a low-complexity cubic spline to cell-level expression."""
    finite = np.isfinite(pseudotime) & np.isfinite(expression)
    x_values = np.asarray(pseudotime[finite], dtype=float)
    y_values = np.asarray(expression[finite], dtype=float)
    if not len(x_values):
        return []

    order = np.argsort(x_values, kind="stable")
    x_values = x_values[order]
    y_values = y_values[order]
    unique_x, inverse, counts = np.unique(
        x_values,
        return_inverse=True,
        return_counts=True,
    )
    y_sums = np.bincount(inverse, weights=y_values)
    unique_y = y_sums / counts

    if len(unique_x) == 1:
        return [
            {
                "pseudotime": float(unique_x[0]),
                "expression": float(unique_y[0]),
            }
        ]

    grid = np.linspace(
        float(unique_x[0]),
        float(unique_x[-1]),
        point_count,
    )
    if (
        len(unique_x) >= 8
        and float(np.ptp(unique_y)) > 0
    ):
        internal_knots = np.quantile(
            unique_x,
            np.linspace(
                0,
                1,
                TRAJECTORY_SPLINE_INTERNAL_KNOTS + 2,
            )[1:-1],
        )
        internal_knots = np.unique(internal_knots)
        knots = np.concatenate(
            (
                np.repeat(unique_x[0], 4),
                internal_knots,
                np.repeat(unique_x[-1], 4),
            )
        )
        try:
            # sqrt(count) preserves the least-squares contribution of cells
            # collapsed onto an identical pseudotime coordinate.
            spline = make_lsq_spline(
                unique_x,
                unique_y,
                knots,
                k=3,
                w=np.sqrt(counts.astype(float)),
            )
            fitted = np.asarray(spline(grid), dtype=float)
        except (ValueError, np.linalg.LinAlgError):
            spline = make_smoothing_spline(
                unique_x,
                unique_y,
                w=counts.astype(float),
            )
            fitted = np.asarray(spline(grid), dtype=float)
    elif len(unique_x) >= 5 and float(np.ptp(unique_y)) > 0:
        try:
            spline = make_smoothing_spline(
                unique_x,
                unique_y,
                w=counts.astype(float),
            )
            fitted = np.asarray(spline(grid), dtype=float)
        except (ValueError, np.linalg.LinAlgError):
            fitted = np.interp(grid, unique_x, unique_y)
    else:
        fitted = np.interp(grid, unique_x, unique_y)

    observed_min = float(np.min(y_values))
    observed_max = float(np.max(y_values))
    fitted = np.clip(fitted, observed_min, observed_max)
    return [
        {
            "pseudotime": float(x_value),
            "expression": float(y_value),
        }
        for x_value, y_value in zip(grid, fitted, strict=True)
    ]


def _expression_label(manifest: dict, *, preprocessed: bool) -> str:
    if preprocessed:
        return "Log-normalized expression"
    matrix_state = str(
        (manifest.get("preprocessing") or {}).get("matrix_state") or ""
    ).strip().lower()
    return {
        "raw": "Raw expression",
        "normalized": "Normalized expression",
        "log_normalized": "Log-normalized expression",
    }.get(matrix_state, "Expression")


def _principal_component_embedding(values: np.ndarray) -> np.ndarray:
    centered = values - np.mean(values, axis=0, keepdims=True)
    left_vectors, singular_values, _ = np.linalg.svd(centered, full_matrices=False)
    component_count = min(2, len(singular_values))
    coordinates = left_vectors[:, :component_count] * singular_values[:component_count]
    if component_count < 2:
        coordinates = np.pad(
            coordinates,
            ((0, 0), (0, 2 - component_count)),
            mode="constant",
        )
    return coordinates


def _sample_embedding_cell_indices(pseudotime: pd.DataFrame) -> np.ndarray:
    values = pseudotime.to_numpy(dtype=float)
    valid_indices = np.flatnonzero(np.isfinite(values).any(axis=1))
    if len(valid_indices) <= MAX_TRAJECTORY_EMBEDDING_CELLS:
        return valid_indices

    selected: set[int] = set()
    lineage_count = max(1, pseudotime.shape[1])
    lineage_quota = max(2, MAX_TRAJECTORY_EMBEDDING_CELLS // lineage_count)
    for column_index in range(pseudotime.shape[1]):
        lineage_values = values[:, column_index]
        lineage_indices = np.flatnonzero(np.isfinite(lineage_values))
        if not len(lineage_indices):
            continue
        ordered = lineage_indices[np.argsort(lineage_values[lineage_indices])]
        positions = np.linspace(
            0,
            len(ordered) - 1,
            min(lineage_quota, len(ordered)),
            dtype=int,
        )
        selected.update(int(ordered[position]) for position in positions)

    generator = np.random.default_rng(42)
    remaining = np.asarray(
        [index for index in valid_indices if int(index) not in selected],
        dtype=int,
    )
    if len(selected) < MAX_TRAJECTORY_EMBEDDING_CELLS and len(remaining):
        fill_count = min(
            MAX_TRAJECTORY_EMBEDDING_CELLS - len(selected),
            len(remaining),
        )
        selected.update(
            int(index)
            for index in generator.choice(remaining, size=fill_count, replace=False)
        )

    selected_indices = np.asarray(sorted(selected), dtype=int)
    if len(selected_indices) > MAX_TRAJECTORY_EMBEDDING_CELLS:
        selected_indices = np.sort(
            generator.choice(
                selected_indices,
                size=MAX_TRAJECTORY_EMBEDDING_CELLS,
                replace=False,
            )
        )
    return selected_indices


def _smooth_path(coordinates: np.ndarray) -> np.ndarray:
    if len(coordinates) < 3:
        return coordinates
    smoothed = coordinates.copy()
    smoothed[1:-1] = (
        coordinates[:-2] + (2 * coordinates[1:-1]) + coordinates[2:]
    ) / 4
    return smoothed


def _trim_terminal_hook(coordinates: np.ndarray) -> np.ndarray:
    """Remove a short endpoint reversal caused by sparse terminal bins."""
    if len(coordinates) < 8:
        return coordinates

    segment_lengths = np.linalg.norm(np.diff(coordinates, axis=0), axis=1)
    typical_length = float(np.median(segment_lengths))
    if typical_length <= 1e-9:
        return coordinates

    first_candidate = max(4, len(coordinates) - 6)
    for index in range(first_candidate, len(coordinates) - 2):
        reference = coordinates[index] - coordinates[max(0, index - 4)]
        current = coordinates[index + 1] - coordinates[index]
        following = coordinates[index + 2] - coordinates[index + 1]
        reference_length = float(np.linalg.norm(reference))
        current_length = float(np.linalg.norm(current))
        following_length = float(np.linalg.norm(following))
        if min(reference_length, current_length, following_length) <= 1e-9:
            continue
        current_alignment = float(np.dot(reference, current)) / (
            reference_length * current_length
        )
        following_alignment = float(np.dot(reference, following)) / (
            reference_length * following_length
        )
        if (
            current_alignment < -0.15
            and following_alignment < 0
            and current_length >= typical_length * 0.25
            and following_length >= typical_length * 0.25
        ):
            return coordinates[: index + 1]
    return coordinates


def _build_trajectory_embedding(
    expression: pd.DataFrame,
    pseudotime: pd.DataFrame,
) -> dict | None:
    cell_indices = _sample_embedding_cell_indices(pseudotime)
    if len(cell_indices) < 3:
        return None

    variances = expression.var(axis=1).sort_values(ascending=False)
    embedding_genes = list(variances.head(MAX_TRAJECTORY_EMBEDDING_GENES).index)
    matrix = expression.loc[embedding_genes].iloc[:, cell_indices].T.to_numpy(dtype=float)
    if not matrix.size:
        return None

    finite = np.isfinite(matrix)
    column_means = np.divide(
        np.where(finite, matrix, 0).sum(axis=0),
        np.maximum(finite.sum(axis=0), 1),
    )
    matrix = np.where(finite, matrix, column_means)
    column_standard_deviations = np.std(matrix, axis=0)
    informative = column_standard_deviations > 1e-9
    matrix = matrix[:, informative]
    if not matrix.shape[1]:
        return None
    matrix = (matrix - np.mean(matrix, axis=0)) / np.std(matrix, axis=0)
    matrix = np.clip(matrix, -8, 8)

    method = "PCA"
    coordinates = _principal_component_embedding(matrix)
    if len(cell_indices) >= 25:
        perplexity = min(30.0, max(2.0, (len(cell_indices) - 1) / 3))
        try:
            coordinates = TSNE(
                n_components=2,
                perplexity=perplexity,
                init="pca",
                learning_rate="auto",
                random_state=42,
            ).fit_transform(matrix)
            method = "t-SNE"
        except (ValueError, FloatingPointError):
            pass

    pseudotime_values = pseudotime.to_numpy(dtype=float)
    lineage_names = [str(value) for value in pseudotime.columns]
    points = []
    for coordinate, cell_index in zip(coordinates, cell_indices, strict=True):
        points.append(
            {
                "cell": str(expression.columns[cell_index]),
                "x": float(coordinate[0]),
                "y": float(coordinate[1]),
                "pseudotime": {
                    lineage_name: (
                        float(pseudotime_values[cell_index, lineage_index])
                        if np.isfinite(pseudotime_values[cell_index, lineage_index])
                        else None
                    )
                    for lineage_index, lineage_name in enumerate(lineage_names)
                },
            }
        )

    paths = []
    for lineage_index, lineage_name in enumerate(lineage_names):
        sampled_values = pseudotime_values[cell_indices, lineage_index]
        valid = np.isfinite(sampled_values)
        valid_count = int(valid.sum())
        if valid_count < 3:
            continue
        ranks = pd.Series(sampled_values[valid]).rank(method="first")
        bin_count = min(TRAJECTORY_PATH_BIN_COUNT, valid_count)
        bin_ids = pd.qcut(ranks, q=bin_count, labels=False, duplicates="drop")
        valid_coordinates = coordinates[valid]
        valid_pseudotime = sampled_values[valid]
        path_points = []
        for bin_id in sorted(int(value) for value in pd.unique(bin_ids)):
            selected = np.asarray(bin_ids == bin_id)
            path_points.append(
                {
                    "x": float(np.mean(valid_coordinates[selected, 0])),
                    "y": float(np.mean(valid_coordinates[selected, 1])),
                    "pseudotime": float(np.mean(valid_pseudotime[selected])),
                    "cell_count": int(selected.sum()),
                }
            )
        smoothed_coordinates = _smooth_path(
            np.asarray(
                [[point["x"], point["y"]] for point in path_points],
                dtype=float,
            )
        )
        smoothed_coordinates = _trim_terminal_hook(smoothed_coordinates)
        path_points = path_points[: len(smoothed_coordinates)]
        for point, smoothed_coordinate in zip(
            path_points,
            smoothed_coordinates,
            strict=True,
        ):
            point["x"] = float(smoothed_coordinate[0])
            point["y"] = float(smoothed_coordinate[1])
        paths.append({"name": lineage_name, "points": path_points})

    return {
        "method": method,
        "path_source": "pseudotime_bin_centroids",
        "sampled_cell_count": int(len(cell_indices)),
        "total_cell_count": int(len(expression.columns)),
        "points": points,
        "paths": paths,
    }


def _build_slingshot_trajectory_embedding(
    expression: pd.DataFrame,
    pseudotime: pd.DataFrame,
    *,
    embedding_path: Path,
    curves_path: Path,
    embedding_method: str,
) -> dict | None:
    """Load the coordinates and principal curves saved by Slingshot."""
    try:
        embedding_frame = pd.read_csv(embedding_path)
        curves_frame = pd.read_csv(curves_path)
    except (OSError, pd.errors.ParserError, UnicodeDecodeError):
        return None

    required_embedding = {"cell", "x", "y"}
    required_curves = {"lineage", "point_order", "x", "y", "pseudotime"}
    if not required_embedding.issubset(embedding_frame.columns):
        return None
    if not required_curves.issubset(curves_frame.columns):
        return None

    embedding_frame = embedding_frame.copy()
    embedding_frame = embedding_frame.dropna(subset=["cell"])
    embedding_frame["cell"] = embedding_frame["cell"].astype(str).str.strip()
    embedding_frame["x"] = pd.to_numeric(embedding_frame["x"], errors="coerce")
    embedding_frame["y"] = pd.to_numeric(embedding_frame["y"], errors="coerce")
    embedding_frame = embedding_frame.dropna(subset=["cell", "x", "y"])
    embedding_frame = embedding_frame.drop_duplicates(subset=["cell"], keep="first")
    coordinate_lookup = embedding_frame.set_index("cell")[["x", "y"]]

    pseudotime_values = pseudotime.to_numpy(dtype=float)
    lineage_names = [str(value) for value in pseudotime.columns]
    cell_indices = _sample_embedding_cell_indices(pseudotime)
    points = []
    for cell_index in cell_indices:
        cell_name = str(expression.columns[cell_index])
        if cell_name not in coordinate_lookup.index:
            continue
        coordinate = coordinate_lookup.loc[cell_name]
        points.append(
            {
                "cell": cell_name,
                "x": float(coordinate["x"]),
                "y": float(coordinate["y"]),
                "pseudotime": {
                    lineage_name: (
                        float(pseudotime_values[cell_index, lineage_index])
                        if np.isfinite(pseudotime_values[cell_index, lineage_index])
                        else None
                    )
                    for lineage_index, lineage_name in enumerate(lineage_names)
                },
            }
        )
    if len(points) < 3:
        return None

    curves_frame = curves_frame.copy()
    curves_frame = curves_frame.dropna(subset=["lineage"])
    curves_frame["lineage"] = curves_frame["lineage"].astype(str).str.strip()
    for column in ("point_order", "x", "y", "pseudotime"):
        curves_frame[column] = pd.to_numeric(
            curves_frame[column],
            errors="coerce",
        )
    curves_frame = curves_frame.dropna(
        subset=["lineage", "point_order", "x", "y", "pseudotime"],
    )

    paths = []
    for lineage_name in lineage_names:
        lineage_curve = curves_frame[
            curves_frame["lineage"] == lineage_name
        ].sort_values("point_order", kind="stable")
        if len(lineage_curve) < 2:
            continue
        if len(lineage_curve) > MAX_SLINGSHOT_CURVE_POINTS:
            positions = np.linspace(
                0,
                len(lineage_curve) - 1,
                MAX_SLINGSHOT_CURVE_POINTS,
                dtype=int,
            )
            lineage_curve = lineage_curve.iloc[np.unique(positions)]
        paths.append(
            {
                "name": lineage_name,
                "points": [
                    {
                        "x": float(row.x),
                        "y": float(row.y),
                        "pseudotime": float(row.pseudotime),
                        "cell_count": 1,
                    }
                    for row in lineage_curve.itertuples(index=False)
                ],
            }
        )
    if not paths:
        return None

    return {
        "method": embedding_method or "PCA",
        "path_source": "slingshot_curve",
        "sampled_cell_count": int(len(points)),
        "total_cell_count": int(len(expression.columns)),
        "points": points,
        "paths": paths,
    }


def _cached_trajectory_embedding(
    *,
    expression_path: Path,
    pseudotime_path: Path,
    expression: pd.DataFrame,
    pseudotime: pd.DataFrame,
    slingshot_embedding_path: Path | None = None,
    slingshot_curves_path: Path | None = None,
    slingshot_embedding_method: str = "PCA",
    cache_dir: Path | None = None,
) -> dict | None:
    expression_stat = expression_path.stat()
    pseudotime_stat = pseudotime_path.stat()
    slingshot_signature = None
    if slingshot_embedding_path and slingshot_curves_path:
        embedding_artifact_stat = slingshot_embedding_path.stat()
        curves_artifact_stat = slingshot_curves_path.stat()
        slingshot_signature = (
            str(slingshot_embedding_path.resolve()),
            embedding_artifact_stat.st_size,
            embedding_artifact_stat.st_mtime_ns,
            str(slingshot_curves_path.resolve()),
            curves_artifact_stat.st_size,
            curves_artifact_stat.st_mtime_ns,
            slingshot_embedding_method,
        )
    cache_key = (
        str(expression_path.resolve()),
        expression_stat.st_size,
        expression_stat.st_mtime_ns,
        str(pseudotime_path.resolve()),
        pseudotime_stat.st_size,
        pseudotime_stat.st_mtime_ns,
        MAX_TRAJECTORY_EMBEDDING_CELLS,
        MAX_TRAJECTORY_EMBEDDING_GENES,
        slingshot_signature,
    )
    if cache_key in _trajectory_embedding_cache:
        return _trajectory_embedding_cache[cache_key]

    # The layout takes seconds and is deterministic, so keep it across restarts.
    saved = None
    if cache_dir is not None:
        mark = json.dumps([sklearn_version, EMBEDDING_VERSION, cache_key])
        saved = cache_dir / f"{hashlib.sha256(mark.encode()).hexdigest()[:32]}.json"
        try:
            embedding = json.loads(saved.read_text(encoding="utf-8"))
            return _remember_embedding(cache_key, embedding)
        except (OSError, ValueError):
            pass

    embedding = None
    if slingshot_embedding_path and slingshot_curves_path:
        embedding = _build_slingshot_trajectory_embedding(
            expression,
            pseudotime,
            embedding_path=slingshot_embedding_path,
            curves_path=slingshot_curves_path,
            embedding_method=slingshot_embedding_method,
        )
    if embedding is None:
        embedding = _build_trajectory_embedding(expression, pseudotime)
    if saved is not None:
        try:
            atomic_write_json(saved, embedding)
        except OSError:
            pass  # Read-only storage only costs a recalculation.
    return _remember_embedding(cache_key, embedding)


def _remember_embedding(cache_key: tuple, embedding: dict | None) -> dict | None:
    if len(_trajectory_embedding_cache) >= TRAJECTORY_EMBEDDING_CACHE_LIMIT:
        oldest_key = next(iter(_trajectory_embedding_cache))
        _trajectory_embedding_cache.pop(oldest_key, None)
    _trajectory_embedding_cache[cache_key] = embedding
    return embedding


def build_trajectory_context(
    *,
    project_dir: Path,
    manifest: dict,
    requested_genes: list[str],
) -> dict:
    expression_path, uses_preprocessed_expression = _analysis_expression_path(
        project_dir,
        manifest,
    )
    pseudotime_path = _pseudotime_path(project_dir, manifest)
    if not expression_path or not pseudotime_path:
        return {"available": False, "reason": "Pseudotime is not available."}

    try:
        expression = read_expression_frame(expression_path)
        pseudotime = _read_pseudotime_frame(pseudotime_path, expression.columns)
    except (MatrixTransformationError, GeneOrderingGenerationError, OSError) as exc:
        return {"available": False, "reason": str(exc)}

    genes = [
        gene
        for gene in dict.fromkeys(str(value).strip() for value in requested_genes)
        if gene in expression.index
    ][:MAX_TRAJECTORY_GENES]
    if not genes:
        variances = expression.var(axis=1).sort_values(ascending=False)
        genes = [str(value) for value in variances.head(6).index]
    cascade_genes = list(
        dict.fromkeys(
            [
                *[
                    gene
                    for gene in dict.fromkeys(str(value).strip() for value in requested_genes)
                    if gene in expression.index
                ],
                *(
                    str(value)
                    for value in expression.var(axis=1)
                    .sort_values(ascending=False)
                    .index
                ),
            ]
        )
    )[:MAX_CASCADE_GENES]
    lineages: list[dict] = []
    for lineage_name in pseudotime.columns:
        lineage_values = pseudotime[lineage_name].to_numpy(dtype=float)
        valid = np.isfinite(lineage_values)
        valid_count = int(valid.sum())
        if valid_count < 3:
            continue

        valid_indices = np.flatnonzero(valid)
        trends = {
            gene: _fit_expression_spline(
                lineage_values[valid_indices],
                expression.loc[gene].to_numpy(dtype=float)[valid_indices],
            )
            for gene in genes
        }

        cascade_grid: list[float] = []
        cascade_expression: dict[str, list[float]] = {}
        for gene in cascade_genes:
            fitted = _fit_expression_spline(
                lineage_values[valid_indices],
                expression.loc[gene].to_numpy(dtype=float)[valid_indices],
                point_count=CASCADE_POINT_COUNT,
            )
            if not fitted:
                continue
            if not cascade_grid:
                cascade_grid = [round(point["pseudotime"], 4) for point in fitted]
            cascade_expression[gene] = [round(point["expression"], 4) for point in fitted]

        lineages.append(
            {
                "name": str(lineage_name),
                "cell_count": valid_count,
                "trends": trends,
                # Compact trends for the cascade heatmap: one shared grid per
                # lineage and one value per grid point for each gene.
                "cascade": {
                    "pseudotime": cascade_grid,
                    "expression": cascade_expression,
                },
            }
        )

    if not lineages:
        return {"available": False, "reason": "No usable pseudotime trajectory was found."}

    embedding = _cached_trajectory_embedding(
        expression_path=expression_path,
        pseudotime_path=pseudotime_path,
        expression=expression,
        pseudotime=pseudotime,
        slingshot_embedding_path=_existing_path(
            project_dir,
            manifest,
            path_keys=("pseudotime_embedding_path",),
            filename_keys=(),
            fallback_patterns=(),
        ),
        slingshot_curves_path=_existing_path(
            project_dir,
            manifest,
            path_keys=("pseudotime_curves_path",),
            filename_keys=(),
            fallback_patterns=(),
        ),
        slingshot_embedding_method=str(
            manifest.get("pseudotime_embedding_method") or "PCA"
        ),
        cache_dir=project_dir / "derived" / "trajectory_embedding",
    )

    return {
        "available": True,
        "genes": genes,
        "available_genes": [str(value) for value in expression.index],
        "lineages": lineages,
        "embedding": embedding,
        "expression_file": expression_path.name,
        "expression_label": _expression_label(
            manifest,
            preprocessed=uses_preprocessed_expression,
        ),
        "trend_method": "restricted_cubic_regression_spline",
        "pseudotime_file": pseudotime_path.name,
        "pseudotime_source": (
            "estimated" if manifest.get("pseudotime_estimated") else "uploaded"
        ),
        "trajectory_method": (
            str(manifest.get("pseudotime_trajectory_method") or "").strip()
            or None
        ),
    }


def _detect_delimiter(path: Path) -> str:
    sample = path.read_text(encoding="utf-8", errors="replace")[:65_536]
    try:
        return csv.Sniffer().sniff(sample, delimiters=",\t;").delimiter
    except csv.Error:
        return "\t" if "\t" in sample.partition("\n")[0] else ","


def _normalize_edge_header(value: str) -> str:
    return str(value).strip().lower().replace(" ", "_").replace("-", "_")


def read_ground_truth_edges(path: Path) -> list[dict]:
    delimiter = _detect_delimiter(path)
    frame = pd.read_csv(path, sep=delimiter)
    if frame.shape[1] < 2:
        raise ValueError("Ground-truth network must include regulator and target columns.")

    normalized_columns = {
        _normalize_edge_header(column): str(column) for column in frame.columns
    }
    source_column = next(
        (
            normalized_columns[name]
            for name in ("source", "regulator", "gene1", "tf", "from")
            if name in normalized_columns
        ),
        str(frame.columns[0]),
    )
    target_column = next(
        (
            normalized_columns[name]
            for name in ("target", "gene2", "to")
            if name in normalized_columns
        ),
        str(frame.columns[1]),
    )
    sign_column = next(
        (
            normalized_columns[name]
            for name in ("sign", "effect", "interaction", "edge_type", "type")
            if name in normalized_columns
        ),
        None,
    )

    edges: list[dict] = []
    seen: set[str] = set()
    for _, row in frame.iterrows():
        source = str(row[source_column]).strip()
        target = str(row[target_column]).strip()
        if not source or not target or source.lower() == "nan" or target.lower() == "nan":
            continue
        key = f"{source}\u0000{target}"
        if key in seen:
            continue
        seen.add(key)
        payload = {"source": source, "target": target}
        if sign_column is not None and pd.notna(row[sign_column]):
            payload["sign"] = str(row[sign_column]).strip()
        edges.append(payload)
    return edges


def _beeline_motif_summary(edges: list[dict]) -> dict:
    """Count BEELINE FBL, FFL, and MI motifs in a directed edge set."""
    adjacency: dict[str, set[str]] = {}
    non_self_edges: set[tuple[str, str]] = set()
    for edge in edges:
        source = str(edge.get("source", "")).strip()
        target = str(edge.get("target", "")).strip()
        if not source or not target or source == target:
            continue
        non_self_edges.add((source, target))
        adjacency.setdefault(source, set()).add(target)

    mutual_interactions = sum(
        1
        for source, target in non_self_edges
        if source < target and source in adjacency.get(target, set())
    )
    feedback_traversals = 0
    feed_forward_loops = 0
    for source, targets in adjacency.items():
        for target in targets:
            for third in adjacency.get(target, set()):
                if third == source or third == target:
                    continue
                if source in adjacency.get(third, set()):
                    feedback_traversals += 1
                if third in targets:
                    feed_forward_loops += 1

    return {
        "edge_count": len(non_self_edges),
        "feedback_loops": feedback_traversals // 3,
        "feed_forward_loops": feed_forward_loops,
        "mutual_interactions": mutual_interactions,
    }


def _read_analysis_gene_names(project_dir: Path, manifest: dict) -> set[str] | None:
    expression_path, _uses_preprocessed_expression = _analysis_expression_path(
        project_dir,
        manifest,
    )
    if not expression_path:
        return None

    delimiter = _detect_delimiter(expression_path)
    gene_names: set[str] = set()
    with expression_path.open(
        "r",
        encoding="utf-8-sig",
        errors="replace",
        newline="",
    ) as handle:
        reader = csv.reader(handle, delimiter=delimiter)
        next(reader, None)
        for row in reader:
            if not row:
                continue
            gene_name = str(row[0]).strip()
            if gene_name and gene_name.lower() != "nan":
                gene_names.add(gene_name)
    return gene_names


def build_ground_truth_context(*, project_dir: Path, manifest: dict) -> dict:
    path = _ground_truth_path(project_dir, manifest)
    if not path:
        return {"available": False}
    expr_path, _ = _analysis_expression_path(project_dir, manifest)
    cache_key = (
        str(project_dir.resolve()),
        _file_stat_key(path),
        _file_stat_key(expr_path),
    )
    cached = _lru_get(_ground_truth_cache, cache_key)
    if cached is not None:
        return cached
    try:
        uploaded_edges = read_ground_truth_edges(path)
        analysis_genes = _read_analysis_gene_names(project_dir, manifest)
    except (OSError, UnicodeError, ValueError, pd.errors.ParserError) as exc:
        return {"available": False, "reason": str(exc)}
    if not uploaded_edges:
        return {"available": False, "reason": "Ground-truth network is empty."}

    edges = [
        edge
        for edge in uploaded_edges
        if edge["source"] != edge["target"]
        and (
            analysis_genes is None
            or (
                edge["source"] in analysis_genes
                and edge["target"] in analysis_genes
            )
        )
    ]
    result = {
        "available": True,
        "filename": path.name,
        "edge_count": len(uploaded_edges),
        "eligible_edge_count": len(edges),
        "excluded_edge_count": len(uploaded_edges) - len(edges),
        "analysis_gene_count": (
            len(analysis_genes) if analysis_genes is not None else None
        ),
        "motif_reference": _beeline_motif_summary(uploaded_edges),
        "edges": edges,
    }
    _lru_put(_ground_truth_cache, cache_key, result, GROUND_TRUTH_CACHE_LIMIT)
    return result


def read_manifest_for_visualization(project_dir: Path) -> dict:
    project_path = project_dir / "project.json"
    if project_path.exists():
        return json.loads(project_path.read_text(encoding="utf-8"))
    manifest_path = project_dir / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        dataset = manifest.get("dataset") if isinstance(manifest.get("dataset"), dict) else {}
        return {
            **manifest,
            "expression_filename": dataset.get("expression_file"),
            "pseudotime_filename": dataset.get("pseudotime_file"),
            "ground_truth_filename": dataset.get("ground_truth_file"),
        }
    raise FileNotFoundError("Project manifest not found.")


def build_visualization_context(
    *,
    project_dir: Path,
    requested_genes: list[str],
) -> dict:
    manifest = read_manifest_for_visualization(project_dir)
    expr_path, _ = _analysis_expression_path(project_dir, manifest)
    pt_path = _pseudotime_path(project_dir, manifest)
    gt_path = _ground_truth_path(project_dir, manifest)
    manifest_file = (
        project_dir / "project.json"
        if (project_dir / "project.json").exists()
        else project_dir / "manifest.json"
    )
    slingshot_curves = project_dir / "slingshot_curves.json"
    cache_key = (
        str(project_dir.resolve()),
        _file_stat_key(manifest_file),
        _file_stat_key(expr_path),
        _file_stat_key(pt_path),
        _file_stat_key(gt_path),
        _file_stat_key(slingshot_curves),
        tuple(requested_genes),
    )
    cached = _lru_get(_visualization_context_cache, cache_key)
    if cached is not None:
        return cached

    result = {
        "trajectory": build_trajectory_context(
            project_dir=project_dir,
            manifest=manifest,
            requested_genes=requested_genes,
        ),
        "ground_truth": build_ground_truth_context(
            project_dir=project_dir,
            manifest=manifest,
        ),
    }
    _lru_put(
        _visualization_context_cache,
        cache_key,
        result,
        VISUALIZATION_CONTEXT_CACHE_LIMIT,
    )
    return result
