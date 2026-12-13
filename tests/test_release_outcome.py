"""Release outcome tests, including the real v0.9.2 skipped-build incident."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "verify_release_outcome", Path(__file__).resolve().parents[1] / "scripts/verify_release_outcome.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

TAG = "v0.9.3"
COMMIT = "a" * 40
DIGEST = "sha256:" + "b" * 64


def evidence(mode="tag-build", prerelease=False):
    needs = {name: {"result": "success", "outputs": {}} for name in module.ALL_JOBS}
    needs["release-context"]["outputs"] = {"commit": COMMIT, "mode": mode}
    needs["publish"]["outputs"] = {"image-digest": DIGEST}
    if mode != "tag-build":
        for name in module.BUILD_JOBS:
            needs[name]["result"] = "skipped"
    if mode == "created-tag":
        needs["publish"] = {"result": "skipped", "outputs": {}}
    if mode == "created-tag" or prerelease:
        needs["promote-latest"]["result"] = "skipped"
    return needs


class ReleaseOutcomeTests(unittest.TestCase):
    def check(self, needs, event="push", tag=TAG, ref=None, run=""):
        return module.verify_outcome(needs, event, ref or f"refs/tags/{tag}", tag, run)

    def test_normal_stable_and_prerelease(self):
        self.assertIn("completed", self.check(evidence()))
        self.assertIn("completed", self.check(evidence(prerelease=True), tag=TAG + "-rc.1"))

    def test_actual_v092_skip_pattern_is_not_success(self):
        needs = evidence()
        for name in (*module.BUILD_JOBS, "publish", "promote-latest"):
            needs[name]["result"] = "skipped"
        with self.assertRaisesRegex(module.OutcomeError, "verify: expected success"):
            self.check(needs, tag="v0.9.2")

    def test_all_required_jobs_fail_closed(self):
        for job in module.ALL_JOBS:
            for status in ("skipped", "failure", "cancelled"):
                needs = evidence()
                needs[job]["result"] = status
                with self.subTest(job=job, status=status), self.assertRaises(module.OutcomeError):
                    self.check(needs)

    def test_manual_new_tag_dispatch_is_not_publication(self):
        needs = evidence("created-tag")
        self.assertIn("separate tag-push", self.check(needs, "workflow_dispatch", ref="refs/heads/main"))
        for event, ref, run in (("push", f"refs/tags/{TAG}", ""), ("workflow_dispatch", "refs/heads/dev", ""),
                                ("workflow_dispatch", "refs/heads/main", "123")):
            with self.assertRaises(module.OutcomeError):
                self.check(needs, event, ref=ref, run=run)
        needs["publish"]["result"] = "success"
        with self.assertRaises(module.OutcomeError):
            self.check(needs, "workflow_dispatch", ref="refs/heads/main")

    def test_manual_artifact_recovery(self):
        needs = evidence("artifact-recovery")
        self.assertIn("completed", self.check(needs, "workflow_dispatch", ref="refs/heads/main", run="123"))
        for run in ("", "x", "0"):
            with self.assertRaises(module.OutcomeError):
                self.check(needs, "workflow_dispatch", ref="refs/heads/main", run=run)
        needs["publish"]["result"] = "skipped"
        with self.assertRaises(module.OutcomeError):
            self.check(needs, "workflow_dispatch", ref="refs/heads/main", run="123")

    def test_rejects_wrong_event_ref_and_missing_evidence(self):
        with self.assertRaises(module.OutcomeError):
            self.check(evidence(), "workflow_dispatch", ref="refs/heads/main")
        with self.assertRaises(module.OutcomeError):
            self.check(evidence(), ref="refs/tags/v0.9.2")
        needs = evidence()
        del needs["docker"]
        with self.assertRaises(module.OutcomeError):
            self.check(needs)
        for field, value in (("mode", "unknown"), ("commit", "")):
            needs = evidence()
            needs["release-context"]["outputs"][field] = value
            with self.assertRaises(module.OutcomeError):
                self.check(needs)
        needs = evidence()
        needs["publish"]["outputs"] = {}
        with self.assertRaisesRegex(module.OutcomeError, "image digest"):
            self.check(needs)


if __name__ == "__main__":
    unittest.main()
