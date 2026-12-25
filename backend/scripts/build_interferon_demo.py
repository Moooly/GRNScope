"""Pack a completed group-comparison project as the public interferon demo.

Run with backend/.venv/bin/python backend/scripts/build_interferon_demo.py PROJECT_DIR.
Expression values, labels, settings and results are copied as they are. Owner
and sharing details are removed, and so are files that only the run needed.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app.config import INTERFERON_DEMO_ARCHIVE, INTERFERON_DEMO_ID  # noqa: E402
from app.services.group_comparison_service import HALF_SCOPES  # noqa: E402
from app.services.interferon_demo_service import PROJECT_DIR_TOKEN  # noqa: E402

PRIVATE_KEYS = {"owner_id", "client_id", "notification_email", "expires_at"}
# The page never shows the halves of each group. It only counts their edges.
HALF_EDGE_KEYS = {
    "source", "target", "score", "mean_rank", "observed_runs", "run_count",
}
SKIPPED = {"_beeline_runtime", "derived", "diagnostics", "run_manifests", "scopes", "share.json"}
SAMPLES = BACKEND.parent / "frontend" / "public" / "samples"
README = """GRNScope two-group sample
=========================

CD14+ monocytes from the blood of 8 people with lupus. Each person's cells were
cultured for 6 hours without (Control) or with interferon beta (Interferon).

Kang et al. (2018), Nature Biotechnology   https://doi.org/10.1038/nbt.4042
Data, GEO GSE96583                         https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE96583

InterferonExpression.csv  120 genes in 1,600 cells: 100 random cells per person
                          and condition. The genes are the 30 regulators and 90
                          other genes that vary most between these monocytes.
                          Values are ln(1 + counts per 10,000).
CellLabels.csv            the condition, donor and cell type of each cell.

In New project, add the expression file and choose Human and Log-normalized. Then
open More options, Differential network analysis, and add the labels file.
"""


def pack_json(path: Path, root: Path, *, slim: bool) -> bytes:
    text = path.read_text(encoding="utf-8").replace(str(root), PROJECT_DIR_TOKEN)
    # Every other place that names the project, including inside checksummed records.
    text = text.replace(root.name, INTERFERON_DEMO_ID)
    payload = json.loads(text)
    if path.parent == root and isinstance(payload, dict):
        payload = {k: v for k, v in payload.items() if k not in PRIVATE_KEYS}
        if path.name in {"project.json", "metadata.json"}:
            payload["is_demo"] = True
    if slim:
        for scope in HALF_SCOPES:
            edges = payload["scopes"][scope]["top_edges"]
            payload["scopes"][scope]["top_edges"] = [
                {key: edge[key] for key in HALF_EDGE_KEYS if key in edge} for edge in edges
            ]
    return json.dumps(payload, separators=(",", ":")).encode()


def build(root: Path, destination: Path, samples: Path) -> None:
    root = root.resolve()
    jobs = json.loads((root / "jobs.json").read_text(encoding="utf-8"))
    if jobs[-1]["overall_status"] != "Completed":
        raise SystemExit("Only a fully completed project can become the demo.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_LZMA) as bundle:
        for path in sorted(root.rglob("*")):
            name = path.relative_to(root)
            if not path.is_file() or name.parts[0] in SKIPPED or path.name.startswith("."):
                continue
            unused = "scopes" in name.parts and ("runs" in name.parts or set(name.parts) & set(HALF_SCOPES))
            if path.suffix in {".log", ".yaml"} or unused:
                continue
            if path.suffix == ".json":
                content = pack_json(path, root, slim=path.name == "result.json")
            else:
                content = path.read_bytes()
            if re.search(rb"/(private|Users|home|data\d)/", content):
                raise SystemExit(f"{name} still names a folder on this computer.")
            info = zipfile.ZipInfo(name.as_posix(), date_time=(2026, 12, 25, 0, 0, 0))
            # Results repeat themselves, so this is half the size of a usual ZIP.
            info.compress_type = zipfile.ZIP_LZMA
            bundle.writestr(info, content)
    expression = next(root.glob("expression__*.csv")).read_bytes()
    labels = next(root.glob("cell_labels__*.csv")).read_bytes()
    (samples / "sample_group_expression.csv").write_bytes(expression)
    (samples / "sample_group_labels.csv").write_bytes(labels)
    with zipfile.ZipFile(samples / "grnscope-group-sample.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
        for name, content in (
            ("InterferonExpression.csv", expression), ("CellLabels.csv", labels),
            ("README.txt", README.encode()),
        ):
            info = zipfile.ZipInfo(name, date_time=(2026, 12, 25, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            bundle.writestr(info, content)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    build(parser.parse_args().project, INTERFERON_DEMO_ARCHIVE, SAMPLES)
