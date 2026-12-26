"""Pathway tables, the test behind them, and what each project is allowed."""
import hashlib
import json

import numpy as np
from scipy.stats import hypergeom

from app.api import results
from app.services import pathway_service as service
from app.services.group_comparison_service import compare_pathways

INTERFERON = ["IFIT1", "IFIT2", "IFIT3", "MX1", "OAS1", "ISG15", "RSAD2", "IFI6"]


def analyzed(count=200):
    """Interferon genes among genes of all kinds."""
    known = sorted(service.load_pathways("human")[1] - set(INTERFERON))
    return INTERFERON + known[:: len(known) // count][:count]


def make_project(tmp_path, genes, species="human"):
    (tmp_path / "expression.csv").write_text(
        "gene,c1,c2\n" + "".join(f"{gene},1,2\n" for gene in genes), encoding="utf-8")
    manifest = {"expression_filename": "expression.csv"}
    if species:
        manifest["dataset_species"] = species
    (tmp_path / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    return tmp_path


def test_bundled_tables_match_their_provenance():
    record = json.loads((service.DATA_ROOT / "pathways.json").read_text())
    for species, facts in record["species"].items():
        raw = (service.DATA_ROOT / f"{species}.tsv.gz").read_bytes()
        assert hashlib.sha256(raw).hexdigest() == facts["sha256"]
        pathways, genes = service.load_pathways(species)
        assert len(pathways) == facts["reactome_count"] + facts["go_count"]
        assert len(genes) == facts["gene_count"]
        assert all(record["min_genes"] <= len(row[3]) <= record["max_genes"] for row in pathways)
        # Renamed copies of ordinary pathways from the Disease branch.
        assert not any("SARS-CoV" in row[2] or "Influenza" in row[2] for row in pathways if row[0] == "reactome")


def test_interferon_genes_find_the_interferon_pathway():
    background = service.prepare_background(analyzed(), "human")
    result = service.find_pathways(background, INTERFERON)
    names = [name for row in result["pathways"] for name in (row["name"], *row["similar"])]
    assert "Interferon alpha/beta signaling" in names
    top = result["pathways"][0]
    expected = hypergeom.sf(len(top["genes"]) - 1, result["background"], top["size"], result["listed"])
    assert top["p_value"] == expected
    assert top["p_value"] <= top["q_value"] < 0.05
    assert not set(top["genes"]) & set(top["others"])
    assert len(top["genes"]) + len(top["others"]) == top["size"]


def test_random_lists_rarely_find_anything():
    genes = analyzed(400)
    background = service.prepare_background(genes, "human")
    rng = np.random.default_rng(3)
    found = sum(bool(service.find_pathways(background, rng.choice(genes, 40, replace=False))["pathways"])
                for _ in range(200))
    assert found <= 10


def test_a_regulator_is_not_its_own_evidence():
    background = service.prepare_background(analyzed(), "human")
    result = service.find_pathways(background, INTERFERON, "MX1")
    assert result["listed"] == len(INTERFERON) - 1
    assert all("MX1" not in row["genes"] + row["others"] for row in result["pathways"])


def test_mouse_other_species_and_small_projects(tmp_path):
    mouse = [gene.capitalize() for gene in analyzed()]
    assert service.prepare_background(mouse, "mouse")["available"]
    assert service.prepare_background(analyzed(), None)["reason"] == "species_missing"
    assert service.prepare_background(analyzed(), "zebrafish")["reason"] == "species_unsupported"
    small = service.project_pathways(project_dir=make_project(tmp_path, INTERFERON), genes=INTERFERON)
    assert (small["available"], small["reason"], small["known"]) == (False, "too_few_genes", 8)


def test_project_results_use_its_own_gene_names(tmp_path):
    # Labels may differ in case from the official symbols.
    genes = [gene.lower() for gene in INTERFERON] + analyzed()[len(INTERFERON):]
    found = service.project_pathways(project_dir=make_project(tmp_path, genes), genes=genes[:8])
    assert set(found["pathways"][0]["genes"]) <= set(genes[:8])
    assert found["sources"]["go"]["version"]


def test_group_pathways_follow_the_direction_of_change():
    genes = analyzed()
    rows = [{"gene": gene, "difference": 1.0 if gene in INTERFERON else -0.01, "changed": gene in INTERFERON} for gene in genes]
    spread = dict.fromkeys(genes, 1.0)
    tested = compare_pathways({"tested": True, "rows": rows}, spread, "human")
    assert tested["b"]["pathways"] and not tested["a"]["listed"]
    # Without donors the size of the difference decides.
    untested = compare_pathways(
        {"tested": False, "rows": [{k: row[k] for k in ("gene", "difference")} for row in rows]}, spread, "human")
    assert untested["b"] == tested["b"]


def test_the_route_serves_the_public_demo():
    from starlette.requests import Request
    from starlette.responses import Response

    request = Request({"type": "http", "method": "POST", "headers": [], "path": "/", "query_string": b""})
    answer = results.get_pathways("demo", results.PathwayRequest(genes=["SOX9"]), request, Response())
    assert answer["ok"] and answer["reason"] == "too_few_genes"
