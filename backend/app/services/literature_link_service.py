"""Literature-reported regulatory links among one project's genes."""
from __future__ import annotations

from collections import OrderedDict
import csv
from functools import lru_cache
import gzip
import json
from pathlib import Path

from .gene_coordinate_service import _resolve_gene_name, project_coordinate_species
from .visualization_context_service import (
    _analysis_expression_path,
    _file_stat_key,
    _lru_get,
    _lru_put,
    _read_analysis_gene_names,
    read_manifest_for_visualization,
)

DATA_ROOT = Path(__file__).resolve().parents[2] / "data" / "literature_links"
CACHE_LIMIT = 16
# Guesses made from part of a label are fine for drawing a chromosome position
# but not for claiming that a paper is about this gene.
TRUSTED_MATCHES = {"exact", "curated_alias", "versionless_gene_id", "case_insensitive"}

_link_cache: OrderedDict[tuple, dict] = OrderedDict()


@lru_cache(maxsize=1)
def load_literature_links() -> dict:
    database = json.loads((DATA_ROOT / "human.json").read_text(encoding="utf-8"))
    regulators: dict[str, dict[str, list]] = {}
    with gzip.open(DATA_ROOT / "human.tsv.gz", "rt", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            regulators.setdefault(row["regulator"], {})[row["target"]] = [
                row["tier"],
                row["sign"],
                row["family"] == "1",
                int(row["paper_count"]),
                row["pmids"].split("|") if row["pmids"] else [],
                row["sources"].split("|"),
            ]
    symbols = {target for targets in regulators.values() for target in targets}
    symbols.update(regulators)
    return {"database": database, "regulators": regulators, "symbols": symbols}


def resolve_symbol(label: str, symbols: set[str]) -> str | None:
    """Return the database symbol for a project gene label, or None if unsure."""
    if label in symbols:
        return label
    match = _resolve_gene_name(label, "human")
    if match and match[1] in TRUSTED_MATCHES:
        return match[0]
    return None


def build_literature_links(*, project_dir: Path) -> dict:
    manifest = read_manifest_for_visualization(project_dir)
    species = project_coordinate_species(manifest)
    if species != "human":
        return {
            "available": False,
            "reason": "species_unsupported" if species else "species_missing",
        }
    expression_path, _ = _analysis_expression_path(project_dir, manifest)
    cache_key = (str(project_dir.resolve()), _file_stat_key(expression_path))
    cached = _lru_get(_link_cache, cache_key)
    if cached is not None:
        return cached

    labels = _read_analysis_gene_names(project_dir, manifest)
    if not labels:
        return {"available": False, "reason": "genes_unavailable"}

    reference = load_literature_links()
    genes = {
        label: symbol
        for label in sorted(labels)
        if (symbol := resolve_symbol(label, reference["symbols"]))
    }
    present = set(genes.values())
    regulators = {
        symbol: reference["regulators"][symbol]
        for symbol in sorted(present)
        if symbol in reference["regulators"]
    }
    result = {
        "available": True,
        "database": reference["database"],
        "gene_count": len(labels),
        # Project label -> gene symbol. Labels that could not be matched are absent.
        "genes": genes,
        # Regulators the database covers, including those with no link in this project.
        "regulators": list(regulators),
        # [regulator, target, tier, sign, family, paper_count, pmids, sources]
        "links": [
            [regulator, target, *targets[target]]
            for regulator, targets in regulators.items()
            for target in sorted(present.intersection(targets))
        ],
    }
    _lru_put(_link_cache, cache_key, result, CACHE_LIMIT)
    return result
