"""Fail closed when a Release workflow finishes without its required jobs."""
import json
import os
import re

BUILD_JOBS = ("verify", "desktop", "web", "docker")
ALL_JOBS = ("release-context", *BUILD_JOBS, "publish", "promote-latest")


class OutcomeError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise OutcomeError(message)


def verify_outcome(needs, event, ref, tag, source_run):
    require(isinstance(needs, dict) and set(needs) == set(ALL_JOBS),
            "Missing or unexpected release dependency evidence")
    require(all(isinstance(job, dict) for job in needs.values()),
            "Malformed release dependency evidence")
    require(re.fullmatch(r"v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?", tag),
            "Invalid release tag")

    def result(name, expected):
        require(needs[name].get("result") == expected,
                f"{name}: expected {expected}, got {needs[name].get('result', 'missing')}")

    result("release-context", "success")
    outputs = needs["release-context"].get("outputs") or {}
    require(isinstance(outputs, dict), "Invalid release context outputs")
    mode = outputs.get("mode")
    require(re.fullmatch(r"[a-f0-9]{40}", outputs.get("commit") or ""),
            "Missing verified release commit")
    if mode == "created-tag":
        require(event == "workflow_dispatch" and ref == "refs/heads/main" and not source_run,
                "Tag-only completion is permitted only for a new-tag dispatch from main")
        for name in (*BUILD_JOBS, "publish", "promote-latest"):
            result(name, "skipped")
        return "Tag created; separate tag-push workflow must finish publication"

    if mode == "tag-build":
        require(event == "push" and ref == f"refs/tags/{tag}" and not source_run,
                "Normal release must use the matching tag-push event")
        for name in BUILD_JOBS:
            result(name, "success")
    elif mode == "artifact-recovery":
        require(event == "workflow_dispatch" and ref == "refs/heads/main"
                and re.fullmatch(r"[1-9]\d*", source_run),
                "Artifact recovery must use a verified source run from main")
        for name in BUILD_JOBS:
            result(name, "skipped")
    else:
        raise OutcomeError("Unknown release entry mode")

    result("publish", "success")
    published = needs["publish"].get("outputs") or {}
    require(isinstance(published, dict) and
            re.fullmatch(r"sha256:[a-f0-9]{64}", published.get("image-digest") or ""),
            "Published release is missing verified image digest")
    result("promote-latest", "skipped" if "-" in tag else "success")
    return "Required release jobs completed; immutable publication verified by publish job"


if __name__ == "__main__":
    try:
        print(verify_outcome(
            json.loads(os.environ["RELEASE_NEEDS"]),
            os.environ["GITHUB_EVENT_NAME"], os.environ["GITHUB_REF"],
            os.environ["RELEASE_TAG"], os.environ.get("SOURCE_RUN_ID", ""),
        ))
    except (OutcomeError, KeyError, TypeError, ValueError) as exc:
        raise SystemExit(str(exc)) from exc
