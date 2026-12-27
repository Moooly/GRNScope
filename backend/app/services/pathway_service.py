"""Which pathways a list of genes points to, judged against the genes analyzed."""
from __future__ import annotations

from collections import OrderedDict
import csv
from functools import lru_cache
import gzip
import json
from pathlib import Path

import numpy as np
from scipy.stats import hypergeom

from .gene_coordinate_service import project_coordinate_species
from .literature_link_service import resolve_symbol
from .visualization_context_service import (
    _analysis_expression_path,
    _file_stat_key,
    _lru_get,
    _lru_put,
    _read_analysis_gene_names,
    read_manifest_for_visualization,
)

DATA_ROOT = Path(__file__).resolve().parents[2] / "data" / "pathways"
# With fewer known genes, hardly any list could stand out from the rest.
MIN_BACKGROUND = 50
# Genes of a pathway that must be analyzed, and that must be in the list.
MIN_OVERLAP = 3
MAX_ADJUSTED_P = 0.05
# Pathways whose listed genes are mostly the same are reported once.
SAME_GENES = 0.5
CACHE_LIMIT = 16

_background_cache: OrderedDict[tuple, dict] = OrderedDict()


@lru_cache(maxsize=1)
def pathway_sources() -> dict:
    return json.loads((DATA_ROOT / "pathways.json").read_text(encoding="utf-8"))["sources"]


@lru_cache(maxsize=2)
def load_pathways(species: str) -> tuple[list[tuple[str, str, str, frozenset]], frozenset]:
    pathways = []
    with gzip.open(DATA_ROOT / f"{species}.tsv.gz", "rt", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            pathways.append((row["source"], row["id"], row["name"], frozenset(row["genes"].split("|"))))
    return pathways, frozenset().union(*(genes for *_, genes in pathways))


def prepare_background(labels, species: str | None) -> dict:
    """The pathways that can be tested among the genes of one project."""
    if species not in ("human", "mouse"):
        return {"available": False, "reason": "species_unsupported" if species else "species_missing"}
    pathways, known = load_pathways(species)
    by_symbol: dict[str, str] = {}
    for label in sorted(labels):
        symbol = resolve_symbol(label, known, species)
        if symbol in known:
            by_symbol.setdefault(symbol, label)
    if len(by_symbol) < MIN_BACKGROUND:
        return {"available": False, "reason": "too_few_genes", "minimum": MIN_BACKGROUND, "known": len(by_symbol)}
    present = frozenset(by_symbol)
    # Pathways with the same analyzed genes are one test. The broadest names it,
    # because these genes cannot support the narrower claim.
    unique: dict[frozenset, list[tuple]] = {}
    for source, key, name, genes in pathways:
        members = genes & present
        if MIN_OVERLAP <= len(members) < len(present):
            unique.setdefault(members, []).append((-len(genes), key, source, name))
    return {
        "available": True,
        "genes": frozenset(by_symbol.values()),
        "sets": [
            (sorted(names), frozenset(by_symbol[symbol] for symbol in members))
            for members, names in unique.items()
        ],
    }


def _title(name: str) -> str:
    # "mRNA splicing" keeps its first letter.
    return name if name[1:2].isupper() else name[:1].upper() + name[1:]


def find_pathways(background: dict, genes, without: str | None = None) -> dict:
    """One-sided hypergeometric test of every pathway, adjusted together.

    `without` leaves a regulator out of its own comparison.
    """
    if not background["available"]:
        return background
    pool = background["genes"] - {without}
    listed = pool.intersection(genes)
    candidates = []
    for names, members in background["sets"]:
        members = members - {without}
        if MIN_OVERLAP <= len(members) < len(pool):
            candidates.append((names, members, members & listed))
    result = {
        "available": True, "background": len(pool), "listed": len(listed),
        "tested": len(candidates), "pathways": [],
    }
    if not candidates or len(listed) < MIN_OVERLAP:
        return result
    p_values = hypergeom.sf(
        np.array([len(row[2]) for row in candidates]) - 1,
        len(pool), np.array([len(row[1]) for row in candidates]), len(listed),
    )
    from .group_comparison_service import adjust_p_values

    adjusted = adjust_p_values(p_values)
    significant = [
        (p, q, row) for p, q, row in zip(p_values, adjusted, candidates)
        if q < MAX_ADJUSTED_P and len(row[2]) >= MIN_OVERLAP
    ]
    # Clearest first, and on a tie the broadest.
    significant.sort(key=lambda item: (item[0], -len(item[2][2]), item[2][0][0]))
    kept: list[tuple[frozenset, dict]] = []
    for p, q, (names, members, hits) in significant:
        same = next((
            entry for found, entry in kept if len(found & hits) >= SAME_GENES * len(found | hits)
        ), None)
        if same is not None:
            same["similar"] += [_title(name) for *_, name in names]
            continue
        _, key, source, name = names[0]
        kept.append((hits, {
            "id": key, "source": source, "name": _title(name), "size": len(members),
            "genes": sorted(hits), "others": sorted(members - hits),
            "p_value": float(p), "q_value": float(q),
            # Other names for nearly the same genes.
            "similar": [_title(other) for *_, other in names[1:]],
        }))
    result["pathways"] = [entry for _, entry in kept]
    return result


def manifest_species(manifest: dict) -> str | None:
    """Human or mouse, another recorded species, or None if none was recorded."""
    species = project_coordinate_species(manifest)
    if species in ("human", "mouse"):
        return species
    preprocessing = manifest.get("preprocessing")
    return manifest.get("dataset_species") or (
        preprocessing.get("dataset_species") if isinstance(preprocessing, dict) else None)


def project_pathways(*, project_dir: Path, genes: list[str], without: str | None = None) -> dict:
    manifest = read_manifest_for_visualization(project_dir)
    expression_path, _ = _analysis_expression_path(project_dir, manifest)
    species = manifest_species(manifest)
    cache_key = (str(project_dir.resolve()), species, _file_stat_key(expression_path))
    background = _lru_get(_background_cache, cache_key)
    if background is None:
        background = prepare_background(_read_analysis_gene_names(project_dir, manifest), species)
        _lru_put(_background_cache, cache_key, background, CACHE_LIMIT)
    return {**find_pathways(background, genes, without), "sources": pathway_sources()}
