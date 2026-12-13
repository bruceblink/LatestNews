"""离线测试手动发布标签的创建和复用边界。"""

import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "prepare_release_tag", Path(__file__).resolve().parents[1] / "scripts/prepare_release_tag.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PrepareReleaseTagTests(unittest.TestCase):
    def setUp(self):
        self.commit = "a" * 40

    def test_reuses_matching_remote_tag(self):
        with patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "package_version", return_value="0.8.3"), \
             patch.object(module, "remote_commit", return_value=self.commit), \
             patch.object(module, "create_tag") as create:
            self.assertEqual(module.prepare("bruceblink/LatestNews", "v0.8.3"), (self.commit, False))
        create.assert_not_called()

    def test_creates_missing_tag_and_confirms_commit(self):
        with patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "package_version", return_value="0.8.3"), \
             patch.object(module, "remote_commit", side_effect=[None, self.commit]), \
             patch.object(module, "require_current_main") as main, \
             patch.object(module, "verify_prepared_version") as version, \
             patch.object(module, "verify_ci") as ci, \
             patch.object(module, "create_tag") as create:
            self.assertEqual(module.prepare("bruceblink/LatestNews", "v0.8.3"), (self.commit, True))
        self.assertEqual(main.call_count, 2)
        version.assert_called_once_with("v0.8.3", self.commit)
        ci.assert_called_once_with("bruceblink/LatestNews", self.commit)
        create.assert_called_once_with("bruceblink/LatestNews", "v0.8.3", self.commit)

    def test_rejects_existing_tag_with_version_mismatch(self):
        with patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "package_version", return_value="0.8.2"), \
             patch.object(module, "remote_commit", return_value="b" * 40):
            with self.assertRaisesRegex(module.TagPreparationError, "version"):
                module.prepare("bruceblink/LatestNews", "v0.8.3")

    def test_rejects_version_mismatch(self):
        # Exercise the missing-tag path, not the mutable state of a real remote.
        with patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "package_version", return_value="0.8.2") as version, \
             patch.object(module, "remote_commit", return_value=None) as remote, \
             patch.object(module, "require_current_main") as main, \
             patch.object(module, "verify_ci") as ci, \
             patch.object(module, "create_tag") as create:
            with self.assertRaisesRegex(module.TagPreparationError, "version"):
                module.prepare("bruceblink/LatestNews", "v0.8.3")
        remote.assert_called_once_with("v0.8.3")
        version.assert_called_once_with(self.commit)
        main.assert_not_called()
        ci.assert_not_called()
        create.assert_not_called()

    def test_remote_lookup_failure_does_not_create_tag(self):
        with patch.object(module, "remote_commit", side_effect=module.TagPreparationError("remote unavailable")), \
             patch.object(module, "current_commit") as current, \
             patch.object(module, "create_tag") as create:
            with self.assertRaisesRegex(module.TagPreparationError, "remote unavailable"):
                module.prepare("bruceblink/LatestNews", "v0.8.3")
        current.assert_not_called()
        create.assert_not_called()

    def test_manual_preflight_is_read_only(self):
        with patch.object(module, "command", side_effect=["main", "", "", "", ""]), \
             patch.object(module, "remote_commit", return_value=None) as remote, \
             patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "require_current_main") as main, \
             patch.object(module, "verify_prepared_version") as version, \
             patch.object(module, "verify_ci") as ci, \
             patch.object(module, "create_tag") as create:
            self.assertEqual(module.check_prepared_tag("bruceblink/LatestNews", "v0.9.2"), self.commit)
        self.assertEqual(remote.call_count, 2)
        self.assertEqual(main.call_count, 2)
        version.assert_called_once_with("v0.9.2", self.commit)
        ci.assert_called_once_with("bruceblink/LatestNews", self.commit)
        create.assert_not_called()

    def test_manual_preflight_rejects_wrong_branch_dirty_tree_or_existing_local_tag(self):
        for values in (["dev"], ["main", " M README.md"], ["main", "", "v0.9.2"]):
            with self.subTest(values=values), patch.object(module, "command", side_effect=values), \
                 patch.object(module, "remote_commit") as remote, \
                 patch.object(module, "create_tag") as create:
                with self.assertRaises(module.TagPreparationError):
                    module.check_prepared_tag("bruceblink/LatestNews", "v0.9.2")
            remote.assert_not_called()
            create.assert_not_called()

    def test_manual_preflight_rejects_existing_remote_tag(self):
        with patch.object(module, "command", side_effect=["main", "", ""]), \
             patch.object(module, "remote_commit", return_value=self.commit), \
             patch.object(module, "verify_ci") as ci, \
             patch.object(module, "create_tag") as create:
            with self.assertRaisesRegex(module.TagPreparationError, "远端标签已存在"):
                module.check_prepared_tag("bruceblink/LatestNews", "v0.9.2")
        ci.assert_not_called()
        create.assert_not_called()

    def test_manual_preflight_rejects_failed_ci(self):
        with patch.object(module, "command", side_effect=["main", "", ""]), \
             patch.object(module, "remote_commit", return_value=None), \
             patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "require_current_main"), \
             patch.object(module, "verify_prepared_version"), \
             patch.object(module, "verify_ci", side_effect=module.TagPreparationError("CI failure")), \
             patch.object(module, "create_tag") as create:
            with self.assertRaisesRegex(module.TagPreparationError, "CI failure"):
                module.check_prepared_tag("bruceblink/LatestNews", "v0.9.2")
        create.assert_not_called()

    def test_manual_preflight_rejects_head_or_remote_tag_race(self):
        for commits, remote_refs in (([self.commit, "b" * 40], [None]), ([self.commit, self.commit], [None, self.commit])):
            with self.subTest(commits=commits, remote_refs=remote_refs), \
                 patch.object(module, "command", side_effect=["main", "", "", "", ""]), \
                 patch.object(module, "current_commit", side_effect=commits), \
                 patch.object(module, "remote_commit", side_effect=remote_refs), \
                 patch.object(module, "require_current_main"), \
                 patch.object(module, "verify_prepared_version"), \
                 patch.object(module, "verify_ci"), \
                 patch.object(module, "create_tag") as create:
                with self.assertRaises(module.TagPreparationError):
                    module.check_prepared_tag("bruceblink/LatestNews", "v0.9.2")
            create.assert_not_called()

    def run_record(self, workflow, **changes):
        return {
            "id": 1, "head_sha": self.commit, "head_branch": "main", "event": "push",
            "path": f".github/workflows/{workflow}", "status": "completed", "conclusion": "success",
            "repository": {"full_name": "bruceblink/LatestNews"},
            "head_repository": {"full_name": "bruceblink/LatestNews"},
        } | changes

    def test_ci_accepts_all_matching_runs(self):
        with patch.object(module, "workflow_runs", side_effect=lambda repo, workflow, commit: [self.run_record(workflow)]):
            module.verify_ci("bruceblink/LatestNews", self.commit)

    def test_ci_fails_closed(self):
        for changes in ({"status": "in_progress"}, {"conclusion": "failure"}, {"conclusion": "skipped"},
                        {"head_sha": "b" * 40}, {"event": "pull_request"}, {"head_branch": "dev"},
                        {"path": ".github/workflows/other.yml"}, {"head_repository": {"full_name": "other/fork"}}):
            with self.subTest(changes=changes), patch.object(
                module, "workflow_runs", side_effect=lambda repo, workflow, commit: [self.run_record(workflow, **changes)]
            ):
                with self.assertRaises(module.TagPreparationError):
                    module.verify_ci("bruceblink/LatestNews", self.commit)
        with patch.object(module, "workflow_runs", return_value=[]):
            with self.assertRaises(module.TagPreparationError):
                module.verify_ci("bruceblink/LatestNews", self.commit)

    def test_newer_failed_run_blocks_old_success(self):
        with patch.object(module, "workflow_runs", side_effect=lambda repo, workflow, commit: [
            self.run_record(workflow, id=2, conclusion="failure"), self.run_record(workflow)
        ]):
            with self.assertRaises(module.TagPreparationError):
                module.verify_ci("bruceblink/LatestNews", self.commit)

    def test_ci_failure_never_creates_tag(self):
        with patch.object(module, "current_commit", return_value=self.commit), \
             patch.object(module, "package_version", return_value="0.8.3"), \
             patch.object(module, "remote_commit", return_value=None), \
             patch.object(module, "require_current_main"), \
             patch.object(module, "verify_prepared_version"), \
             patch.object(module, "verify_ci", side_effect=module.TagPreparationError("CI failure")), \
             patch.object(module, "create_tag") as create:
            with self.assertRaisesRegex(module.TagPreparationError, "CI failure"):
                module.prepare("bruceblink/LatestNews", "v0.8.3")
        create.assert_not_called()

    def test_version_preparation_rejects_unreleased(self):
        with patch.object(module, "package_version", return_value="0.8.3"), patch.object(
            module, "command", side_effect=["当前源码版本为 `0.8.3`", "# Changelog\n## Unreleased\n## LatestNews 0.8.3"]
        ):
            with self.assertRaisesRegex(module.TagPreparationError, "CHANGELOG"):
                module.verify_prepared_version("v0.8.3", self.commit)

    def test_main_must_match_exact_commit(self):
        with patch.object(module, "command", return_value=f"{'b' * 40}\trefs/heads/main"):
            with self.assertRaises(module.TagPreparationError):
                module.require_current_main(self.commit)


if __name__ == "__main__":
    unittest.main()
