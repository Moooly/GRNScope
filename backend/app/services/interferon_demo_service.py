"""The group-comparison half of the public demo.

It is an ordinary completed project, shipped as one archive and unpacked into
the projects folder, so every results endpoint reads it like any other project.
It has no owner, which makes it read-only.
"""

from __future__ import annotations

import hashlib
import logging
import shutil
import tempfile
import zipfile
from pathlib import Path

from ..atomic_io import exclusive_file_lock
from ..config import INTERFERON_DEMO_ARCHIVE, INTERFERON_DEMO_ID, PROJECTS_ROOT

PROJECT_DIR_TOKEN = "${PROJECT_DIR}"
VERSION_FILE = ".demo-version"
logger = logging.getLogger(__name__)


def install_interferon_demo(
    archive: Path = INTERFERON_DEMO_ARCHIVE, projects_root: Path = PROJECTS_ROOT,
) -> Path:
    """Unpack the bundled project once per version, safely across workers."""
    destination = projects_root / INTERFERON_DEMO_ID
    version = hashlib.sha256(archive.read_bytes()).hexdigest()
    projects_root.mkdir(parents=True, exist_ok=True)
    with exclusive_file_lock(projects_root / f".{INTERFERON_DEMO_ID}.lock"):
        try:
            if (destination / VERSION_FILE).read_text(encoding="utf-8") == version:
                return destination
        except FileNotFoundError:
            pass
        staging = Path(tempfile.mkdtemp(prefix=f".{INTERFERON_DEMO_ID}-", dir=projects_root))
        try:
            with zipfile.ZipFile(archive) as bundle:
                bundle.extractall(staging)
            for path in staging.rglob("*.json"):
                text = path.read_text(encoding="utf-8")
                if PROJECT_DIR_TOKEN in text:
                    path.write_text(
                        text.replace(PROJECT_DIR_TOKEN, str(destination)), encoding="utf-8",
                    )
            (staging / VERSION_FILE).write_text(version, encoding="utf-8")
            staging.chmod(0o755)
            shutil.rmtree(destination, ignore_errors=True)
            staging.rename(destination)
        finally:
            shutil.rmtree(staging, ignore_errors=True)
    return destination


def install_interferon_demo_safely() -> None:
    """The site must start even when its demo cannot be unpacked."""
    try:
        install_interferon_demo()
    except Exception:
        logger.exception("The interferon demo could not be installed")
