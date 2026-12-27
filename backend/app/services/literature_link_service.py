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


@lru_cache(maxsize=1)
def load_mouse_orthologs() -> dict:
    """Mouse symbol -> the one human gene it clearly corresponds to, or ""."""
    source = json.loads((DATA_ROOT / "mouse_orthologs.json").read_text(encoding="utf-8"))
    with gzip.open(DATA_ROOT / "mouse_orthologs.tsv.gz", "rt", encoding="utf-8", newline="") as handle:
        human = {row["mouse"]: row["human"] for row in csv.DictReader(handle, delimiter="\t")}
    return {"source": source, "human": human}


def resolve_symbol(label: str, symbols, species: str = "human") -> str | None:
    """Return the official symbol for a project gene label, or None if unsure."""
    if label in symbols:
        return label
    match = _resolve_gene_name(label, species)
    if match and match[1] in TRUSTED_MATCHES:
        return match[0]
    return None


def build_literature_links(*, project_dir: Path) -> dict:
    manifest = read_manifest_for_visualization(project_dir)
    species = project_coordinate_species(manifest)
    if species not in ("human", "mouse"):
        preprocessing = manifest.get("preprocessing")
        recorded = manifest.get("dataset_species") or (
            isinstance(preprocessing, dict) and preprocessing.get("dataset_species"))
        return {
            "available": False,
            "reason": "species_unsupported" if recorded else "species_missing",
        }
    expression_path, _ = _analysis_expression_path(project_dir, manifest)
    cache_key = (str(project_dir.resolve()), species, _file_stat_key(expression_path))
    cached = _lru_get(_link_cache, cache_key)
    if cached is not None:
        return cached

    labels = _read_analysis_gene_names(project_dir, manifest)
    if not labels:
        return {"available": False, "reason": "genes_unavailable"}

    reference = load_literature_links()
    orthologs = load_mouse_orthologs() if species == "mouse" else None
    known = orthologs["human"] if orthologs else reference["symbols"]
    genes = {
        label: symbol
        for label in sorted(labels)
        if (symbol := resolve_symbol(label, known, species))
    }
    unmatched = []
    if orthologs:
        # The evidence uses human genes. A mouse gene without one clear human
        # counterpart is reported as such instead of being guessed from its name.
        unmatched = [label for label, symbol in genes.items() if not known.get(symbol)]
        genes = {label: known[symbol] for label, symbol in genes.items() if known.get(symbol)}
    present = set(genes.values())
    regulators = {
        symbol: reference["regulators"][symbol]
        for symbol in sorted(present)
        if symbol in reference["regulators"]
    }
    result = {
        "available": True,
        "database": reference["database"],
        # Set when genes were matched to human ones first.
        "orthologs": orthologs["source"] if orthologs else None,
        "gene_count": len(labels),
        # Project label -> human gene symbol. Labels that could not be matched are absent.
        "genes": genes,
        # Recognized genes with no single clear human counterpart.
        "unmatched": unmatched,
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
