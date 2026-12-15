# Immutable Release and artifact recovery

## Prerequisites

- Enable repository immutable releases and retain existing tag protections.
- Configure `RELEASE_ADMIN_TOKEN` if the default workflow token cannot read
  the immutable-releases endpoint. Use a repository-scoped token with
  Administration: read, not Administration: write. The regular workflow
  `GITHUB_TOKEN` performs release operations; the admin-read token only reads
  the setting. Do not use the token to bypass rulesets.
- A manual `workflow_dispatch` run uses `RELEASE_TAG_TOKEN` to create the
  requested remote tag when it does not exist. The token must be a repository
  secret with fine-grained `Contents: write` permission for this repository and
  must be allowed by the repository's tag-creation rules. The workflow checks
  the tag against the checked-out `package.json` version and refuses to move an
  existing tag. Creating the tag starts the normal tag-triggered release run;
  the manual run stops after tag preparation to avoid duplicate builds.
- An existing remote release tag must resolve to the intended commit and match
  the version in that commit's `package.json`. Pushes and recovery runs for the
  same release version share one concurrency group.
- Configure the repository secret before dispatching a new release: in
  **Settings → Secrets and variables → Actions**, create `RELEASE_TAG_TOKEN`
  with a fine-grained token restricted to `bruceblink/LatestNews` and
  **Contents: Read and write**. The token owner must also be allowed to create
  tags by the repository or organization ruleset. Never reuse the
  `RELEASE_ADMIN_TOKEN`; it is read-only and must not perform mutations.
- The expected installer/metadata contract is the 18 assets produced by the
  five Electron desktop targets and the Web package. macOS release builds use
  Apple Silicon only. Update the explicit
  contract and tests together if packaging changes.

## Recovery after a publication-only failure

Dispatch `.github/workflows/release.yml` from a trusted revision containing the
fixed workflow, supplying `release_tag` and, only for publishing recovery,
`artifact_run_id`. The source run must be a completed push-triggered run from the exact same tag,
repository, workflow and commit. Only single-attempt source runs are accepted
automatically. All required source checks, five desktop builds, Web build and
verified Docker build must succeed. All seven evidence archives (including
Docker proof) must exist, be non-expired and match GitHub's SHA-256. Recovery
does not rebuild an image or skip signature verification. An earlier run with
skipped builds and zero artifacts cannot be recovered by supplying its run ID.

The guard verifies the real remote tag, checks out its commit, and validates
all local release assets. Drafts must carry the matching source commit and run
ID marker. Identical uploaded assets are retained; differing, incomplete,
unknown or duplicate assets cause a hard failure. No automatic deletion or
replacement is permitted. The final publication rechecks the remote tag,
immutable setting and all remote asset digests, then publishes by release ID
and checks the result. If publication might have succeeded but confirmation
fails, inspect the release instead of retrying blindly.

## v0.8.1 incident (2026-11-24)

The old recovery run 45233674380 created only a local tag and failed while
publishing an uploaded draft. GitHub reported that the tag name was previously
used by an immutable release. The remote tag and release returned 404. GitHub
reserves deleted immutable-release tag names; do not attempt to recreate,
force-move or delete a tag, change protections, or republish the same version.

Source run 45212759432, commit
`6358e316f0db5a38677feac65a1186fe78771250`, has seven non-expired artifacts at
inspection time; the Docker job was cancelled. Preserve the original artifacts
and their metadata as historical build evidence before their expiration on
2026-12-07 UTC. They are NOT valid assets for a new version. A replacement
version such as v0.8.2 must have its version changed in source and build all
packages and updater metadata again. Do not rename v0.8.1 binaries or edit
only their manifests.

## v0.9.2 incident (2026-12-13)

The tag points to 8d870662112a881a2b4f34e24933424a2bd57096. Run 49113741206 returned success with only the context job executed; all builds, publication and image promotion were skipped. No release or recovery artifacts exist. Keep the original tag unchanged. The replacement v0.9.3 uses the corrected root job and explicit terminal outcome check. A new version must be prepared, merged and checked by exact-main CI before its tag is created.

## v0.9.3 incident (2026-12-13)

Tag v0.9.3 points to c0f965d1030b9418b1fc93c8d0e348839ae72ecb.
Source run 49118542330 (attempt 1) completed all source checks, five desktop builds,
Web and Docker verification. Publication stopped at "Draft creation could not
be confirmed". Later authenticated inspection confirmed draft 480478856 with
the exact source commit/run marker and zero assets. All seven archives exist.
This is a publication-only failure; the initial read did not confirm the
draft. The underlying GitHub visibility cause is not independently proven.
At failure time the approved recovery was to preserve the tag, draft and original run attempt, then use workflow_dispatch from
main with release_tag=v0.9.3 and artifact_run_id=49118542330; do not rerun the
original build run or create another version. Recovery still verifies archive
digests, image signature, remote tag and all 18 final assets.

New draft confirmation uses bounded read-only retries (seven reads, at most
31 seconds of backoff, excluding request time). It does not repeat draft
creation or publication mutations. Unexpected identity, mismatched provenance,
API failure or a draft still absent after retries fails closed. The recovery path applies only to an unfinished publication; inspect actual release state before retrying.

## v0.9.3 recovery completed

Verified on 2026-12-15 (read-only GitHub API and Actions job logs):

- [Immutable release v0.9.3](https://github.com/bruceblink/LatestNews/releases/tag/v0.9.3): ID 480478856, published 2026-12-13T14:31:39Z, draft=false, immutable=true, 18 assets, latest release at inspection.
- Remote tag commit: `c0f965d1030b9418b1fc93c8d0e348839ae72ecb`. Exact preparation push CI runs [Release guard](https://github.com/bruceblink/LatestNews/actions/runs/49118140314), [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49118140356), [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49118140374) succeeded.
- Original [source run 49118542330](https://github.com/bruceblink/LatestNews/actions/runs/49118542330) failed only during publication. [Recovery 49121463846](https://github.com/bruceblink/LatestNews/actions/runs/49121463846) succeeded: publication job 151104115897 reports 18 verified assets and Cosign keyless verification; promotion job 151105098162 pushed the verified digest as latest; terminal job 151105192575 passed. Build jobs intentionally skipped in publishing-only recovery.
- OCI index digest: `sha256:277bdc8349941e781fa747983c4e8dca64db6331d95ba67463ff2ead2c5e4572`.
- [PR #68](https://github.com/bruceblink/LatestNews/pull/68) was merged after publication at `51b104c0e71ecbf18ea3b33f638a4d9d8ed7befd`; its separate [main CI](https://github.com/bruceblink/LatestNews/actions/runs/49303443856) succeeded. This preventive fix is not part of the v0.9.3 artifact tree.

No new build, publication, tag change or production deployment is required for this incident. Asset checks are workflow and API evidence, not a fresh independent download/recomputation of all assets. Desktop signing/notarization is not claimed; physical installations and production deployment are separate evidence.

## Regression tests

Run locally (Python 3.12 and Git):

```sh
python3 -m unittest discover -s tests -p test_immutable_release.py -v
```

The tests use temporary local Git repositories and simulated GitHub operations;
no real GitHub release is created, changed or published. A real GitHub Actions
run on an approved new tag remains necessary for end-to-end acceptance.
