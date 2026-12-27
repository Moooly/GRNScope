from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import anndata
import numpy as np

from app.services.anndata_service import convert_h5ad_to_csv, inspect_h5ad_expression


class AnnDataServiceTests(unittest.TestCase):
    def test_inspects_matrices_and_converts_selected_layer(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source_path = root / "expression.h5ad"
            destination_path = root / "expression.csv"
            data = np.array(
                [
                    [1.0, 2.0, 0.0],
                    [3.0, 4.0, 5.0],
                ]
            )
            adata = anndata.AnnData(
                X=data,
                obs={"cell_type": ["A", "B"]},
                var={"gene_symbol": ["Gene1", "Gene2", "Gene3"]},
            )
            adata.obs_names = ["cell_a", "cell_b"]
            adata.var_names = ["Gene1", "Gene2", "Gene3"]
            adata.layers["counts"] = data * 2
            adata.write_h5ad(source_path)

            inspection = inspect_h5ad_expression(source_path)
            conversion = convert_h5ad_to_csv(
                source_path=source_path,
                destination_path=destination_path,
                matrix_key="layer:counts",
            )

            self.assertEqual(inspection["format"], "h5ad")
            self.assertEqual(
                [matrix["key"] for matrix in inspection["matrices"]],
                ["X", "layer:counts"],
            )
            self.assertEqual(conversion["selected_matrix"], "layer:counts")
            self.assertEqual(conversion["gene_count"], 3)
            self.assertEqual(conversion["cell_count"], 2)
            self.assertEqual(
                destination_path.read_text(encoding="utf-8"),
                ",cell_a,cell_b\n"
                "Gene1,2.0,6.0\n"
                "Gene2,4.0,8.0\n"
                "Gene3,0.0,10.0\n",
            )


if __name__ == "__main__":
    unittest.main()


def test_upload_queues_one_conversion_across_concurrent_workers(tmp_path, monkeypatch):
    import json
    from concurrent.futures import ThreadPoolExecutor
    from unittest.mock import Mock

    from fastapi import BackgroundTasks, UploadFile
    from app.api import projects
    from app.atomic_io import atomic_write_json
    from app.services import job_service

    root = tmp_path / "project"
    root.mkdir()
    atomic_write_json(root / "project.json", {
        "project_id": "project", "latest_job_id": "job",
        "upload_status": "waiting_for_upload", "selected_algorithms": ["PEARSON"],
        "expression_matrix_layer": "layer:counts", "preprocessing": {"matrix_state": "raw"},
    })
    atomic_write_json(root / "metadata.json", {})
    atomic_write_json(root / "jobs.json", [projects.build_job_manifest("project", "job", ["PEARSON"], "false")])
    adata = anndata.AnnData(np.ones((2, 3)))
    adata.var_names = ["A", "B", "C"]
    adata.obs_names = ["cell1", "cell2"]
    adata.layers["counts"] = np.arange(6).reshape(2, 3)
    example = tmp_path / "example.h5ad"
    adata.write_h5ad(example)
    monkeypatch.setattr(projects, "queue_enabled", lambda: False)
    convert = Mock(wraps=convert_h5ad_to_csv)
    monkeypatch.setattr(job_service, "convert_h5ad_to_csv", convert)
    tasks = BackgroundTasks()
    with example.open("rb") as stream:
        upload = UploadFile(stream, filename=example.name)
        args = (root, "project", tasks, upload, None, None, None, None, None)
        assert projects._store_project_dataset(*args)["ok"]
        assert projects._store_project_dataset(*args)["ok"]
    assert len(tasks.tasks) == 1
    assert not convert.called
    destination = root / "expression__example.csv"
    assert not destination.exists()
    with ThreadPoolExecutor(2) as pool:
        assert all(pool.map(lambda _: job_service._prepare_anndata(root, "job"), range(2)))
    assert convert.call_count == 1
    assert destination.read_text().splitlines()[-1] == "C,2.0,5.0"
    completed = json.loads((root / "project.json").read_text())
    assert completed["h5ad_conversion_status"] == "completed"
    assert (completed["gene_count"], completed["cell_count"]) == (3, 2)


def test_interrupted_invalid_anndata_records_setup_failure(tmp_path):
    import json
    from app.api.projects import build_job_manifest
    from app.atomic_io import atomic_write_json
    from app.services.job_service import _prepare_anndata

    destination = tmp_path / "expression.csv"
    source = tmp_path / "input.h5ad"
    source.write_bytes(b"incomplete input")
    atomic_write_json(tmp_path / "project.json", {
        "h5ad_conversion_status": "running", "expression_source_path": str(source),
        "expression_path": str(destination), "preprocessing": {},
    })
    atomic_write_json(tmp_path / "metadata.json", {})
    atomic_write_json(tmp_path / "jobs.json", [build_job_manifest("project", "job", ["PEARSON"], "false")])
    partial = tmp_path / ".expression.csv.part"
    partial.write_text("partial output")
    assert not _prepare_anndata(tmp_path, "job")
    assert not _prepare_anndata(tmp_path, "job")
    assert source.exists() and not destination.exists() and not partial.exists()
    job = json.loads((tmp_path / "jobs.json").read_text())[0]
    assert job["overall_status"] == "SetupFailed"
    assert job["setup_error_type"] == "anndata_conversion"
    assert job["tasks"][0]["status"] == "NotStarted"
