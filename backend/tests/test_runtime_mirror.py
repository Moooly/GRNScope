import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.services import beeline_service


class RuntimeMirrorTest(unittest.TestCase):
    def remove(self, folder_name):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        mirror = root / "mirror"
        for project in ("gone", "kept"):
            (mirror / project / "PEARSON").mkdir(parents=True)
        with (
            patch.object(beeline_service, "PROJECTS_ROOT", root / folder_name),
            patch.dict(
                "os.environ", {"GRNSCOPE_SPACE_FREE_RUNTIME_ROOT": str(mirror)}
            ),
        ):
            beeline_service.remove_project_runtime_mirror("gone")
        return sorted(path.name for path in mirror.iterdir())

    def test_only_the_deleted_project_is_removed(self):
        self.assertEqual(self.remove("with space"), ["kept"])

    def test_nothing_outside_is_touched_without_spaces(self):
        self.assertEqual(self.remove("plain"), ["gone", "kept"])


if __name__ == "__main__":
    unittest.main()
