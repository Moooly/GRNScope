"""Literature evidence: bundled data, gene matching and species boundaries."""
import asyncio
import hashlib
import json

from fastapi import HTTPException, Response
import pytest
from starlette.requests import Request

from app.api import results
from app.services import literature_link_service as service


def make_project(tmp_path, genes, species="human"):
    (tmp_path / "expression.csv").write_text(
        "gene,c1,c2\n" + "".join(f"{gene},1,2\n" for gene in genes), encoding="utf-8")
    manifest = {"expression_filename": "expression.csv"}
    if species:
        manifest["dataset_species"] = species
    (tmp_path / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    return tmp_path


def links(result):
    return {(row[0], row[1]): row[2:] for row in result["links"]}


def test_bundled_table_matches_its_provenance():
    raw = (service.DATA_ROOT / "human.tsv.gz").read_bytes()
    reference = service.load_literature_links()
    database = reference["database"]
    assert hashlib.sha256(raw).hexdigest() == database["sha256"]
    assert sum(map(len, reference["regulators"].values())) == database["link_count"]
    assert len(reference["regulators"]) == database["regulator_count"]
    sources = {source for targets in reference["regulators"].values()
               for link in targets.values() for source in link[5]}
    assert "GEREDB" not in sources
    assert "NFKB" not in reference["regulators"]


def test_known_links_and_signs(tmp_path):
    result = service.build_literature_links(
        project_dir=make_project(tmp_path, ["GATA1", "KLF1", "SNAI1", "CDH1", "STAT3", "SOCS3"]))
    found = links(result)
    assert found["GATA1", "KLF1"][:2] == ["stronger", "activation"]
    assert found["SNAI1", "CDH1"][:2] == ["stronger", "repression"]
    assert found["STAT3", "SOCS3"][1] == "mixed"
    assert len(found["SNAI1", "CDH1"][4]) <= 5 < found["SNAI1", "CDH1"][3]
    genes = {"GATA1", "KLF1", "SNAI1", "CDH1", "STAT3", "SOCS3"}
    assert all({regulator, target} <= genes for regulator, target in found)


def test_gene_labels_are_matched_without_guessing(tmp_path):
    result = service.build_literature_links(project_dir=make_project(
        tmp_path, ["ENSG00000102145.15", "klf1", "wt1pkts", "GATA1:KLF1", "NOTAGENE"]))
    assert result["genes"] == {"ENSG00000102145.15": "GATA1", "klf1": "KLF1", "wt1pkts": "WT1"}
    assert result["gene_count"] == 5
    assert ("GATA1", "KLF1") in links(result)


def test_covered_regulator_without_links_is_still_listed(tmp_path):
    result = service.build_literature_links(project_dir=make_project(tmp_path, ["GATA1", "ACTB"]))
    assert "GATA1" in result["regulators"]
    assert "ACTB" not in result["regulators"]


@pytest.mark.parametrize("species,reason", [(None, "species_missing"), ("mouse", "species_unsupported")])
def test_other_species_never_use_human_evidence(tmp_path, species, reason):
    result = service.build_literature_links(
        project_dir=make_project(tmp_path, ["GATA1", "KLF1"], species))
    assert result == {"available": False, "reason": reason}


def call_endpoint(project_id):
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b""})
    return asyncio.run(results.get_literature_links(project_id, request, Response()))


def test_demo_endpoint_and_missing_project():
    payload = call_endpoint("demo")
    assert payload["available"] is True
    assert payload["genes"]["WT1pKTS"] == "WT1"
    with pytest.raises(HTTPException) as error:
        call_endpoint("not-a-project")
    assert error.value.status_code in (403, 404)
