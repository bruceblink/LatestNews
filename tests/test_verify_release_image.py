"""Offline verification-mode contract tests. Docker, registry and Cosign are mocked."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/verify_release_image.sh"
DIGEST = "sha256:" + "a" * 64
COMMIT = "b" * 40
REPO = "bruceblink/LatestNews"
TAG = "v0.9.2"
IMAGE = "ghcr.io/bruceblink/latestnews"


class VerifyImageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / "docker-proof").mkdir()
        self.proof = {
            "image": IMAGE, "digest": DIGEST, "commit": COMMIT, "tag": TAG,
            "identity": f"https://github.com/{REPO}/.github/workflows/release.yml@refs/tags/{TAG}",
            "run": "123", "platforms": ["linux/amd64", "linux/arm64"],
            "smoke": "success", "signature": "verified",
        }
        self.env = os.environ | {
            "PATH": str(self.root) + os.pathsep + os.environ["PATH"],
            "IMAGE": IMAGE, "RELEASE_COMMIT": COMMIT, "RELEASE_TAG": TAG,
            "GITHUB_REPOSITORY": REPO, "GITHUB_RUN_ID": "456", "SOURCE_RUN_ID": "123",
            "GITHUB_OUTPUT": str(self.root / "output"), "MOCK_DIGEST": DIGEST,
            "MOCK_ARCH": "arm64", "MOCK_SIGNATURE": "0",
        }
        self.mock("docker", """#!/bin/bash
set -eu
if [[ "$*" == *"--raw"* ]]; then
    printf '{"manifests":[{"platform":{"os":"linux","architecture":"amd64"}},{"platform":{"os":"linux","architecture":"%s"}}]}' "$MOCK_ARCH"
else
    echo "$MOCK_DIGEST"
fi
""")
        self.mock("cosign", """#!/bin/bash
set -eu
[[ "$*" == *"--certificate-identity https://github.com/bruceblink/LatestNews/.github/workflows/release.yml@refs/tags/v0.9.2"* ]]
[[ "$*" == *"--certificate-oidc-issuer https://token.actions.githubusercontent.com"* ]]
[[ "$*" == *"ghcr.io/bruceblink/latestnews@sha256:"* ]]
exit "$MOCK_SIGNATURE"
""")

    def mock(self, name, content):
        p = self.root / name
        p.write_text(content)
        p.chmod(0o755)

    def run_verify(self):
        (self.root / "docker-proof/image.json").write_text(json.dumps(self.proof))
        return subprocess.run(["bash", str(SCRIPT), "verify"], cwd=self.root, env=self.env,
                              capture_output=True, text=True)

    def test_exact_proof_and_signed_digest(self):
        result = self.run_verify()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "output").read_text(), f"digest={DIGEST}\n")

    def test_changed_registry_digest_rejected(self):
        self.env["MOCK_DIGEST"] = "sha256:" + "c" * 64
        self.assertNotEqual(self.run_verify().returncode, 0)

    def test_missing_architecture_rejected(self):
        self.env["MOCK_ARCH"] = "amd64"
        self.assertNotEqual(self.run_verify().returncode, 0)

    def test_failed_signature_rejected(self):
        self.env["MOCK_SIGNATURE"] = "1"
        self.assertNotEqual(self.run_verify().returncode, 0)

    def test_unrelated_proof_rejected(self):
        for key, value in (("commit", "d" * 40), ("run", "999"), ("tag", "v0.9.3"),
                           ("signature", "missing"), ("smoke", "failure")):
            with self.subTest(key=key):
                original = self.proof[key]
                self.proof[key] = value
                self.assertNotEqual(self.run_verify().returncode, 0)
                self.proof[key] = original


if __name__ == "__main__":
    unittest.main()
