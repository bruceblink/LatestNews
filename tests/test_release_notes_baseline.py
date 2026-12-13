"""Keep release notes complete if an earlier tag never produced a Release."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "generate_release_notes", Path(__file__).resolve().parents[1] / ".github/scripts/generate_release_notes.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReleaseNotesBaselineTests(unittest.TestCase):
    def test_reviewed_published_baseline_skips_abandoned_tag(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "CHANGELOG.md"
            path.write_text("# Changelog\n\n## LatestNews 0.9.3\n\n对比范围：v0.9.1..版本准备提交。\n\n## LatestNews 0.9.2\n", encoding="utf-8")
            with patch.object(module, "git", return_value="v0.9.1\n") as git:
                self.assertEqual(module.prepared_baseline("v0.9.3", path), "v0.9.1")
                git.assert_called_once_with("tag", "--merged", "v0.9.3", "--list", "v0.9.1")

    def test_rejects_unreachable_or_missing_prepared_baseline(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "CHANGELOG.md"
            for body in ("No baseline", "对比范围：v0.9.3..版本准备提交。", "对比范围：v0.9.1..版本准备提交。"):
                path.write_text("# Changelog\n\n## LatestNews 0.9.3\n\n" + body + "\n", encoding="utf-8")
                with patch.object(module, "git", return_value=""), self.assertRaises(SystemExit):
                    module.prepared_baseline("v0.9.3", path)


if __name__ == "__main__":
    unittest.main()
