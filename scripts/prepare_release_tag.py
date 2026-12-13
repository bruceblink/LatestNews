"""为手动发布创建或复用已校验的远端版本标签。"""

import argparse
import json
import os
import re
import subprocess


class TagPreparationError(RuntimeError):
    """表示版本标签无法安全创建或复用。"""


SEMVER = re.compile(
    r"v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)"
    r"(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?"
)


def require(condition, message):
    if not condition:
        raise TagPreparationError(message)


def command(*args):
    """执行只读 Git 命令，并保留可诊断的失败信息。"""
    try:
        return subprocess.check_output(args, text=True, stderr=subprocess.PIPE).strip()
    except subprocess.CalledProcessError as exc:
        raise TagPreparationError(f"命令失败: {' '.join(args)}") from exc


def validate_tag(tag):
    require(SEMVER.fullmatch(tag) is not None, "发布标签必须使用 v1.2.3 或 v1.2.3-rc.1 格式")


def current_commit():
    return command("git", "rev-parse", "HEAD")


def package_version(commit):
    try:
        package = json.loads(command("git", "show", f"{commit}:package.json"))
    except (json.JSONDecodeError, TagPreparationError) as exc:
        raise TagPreparationError("无法读取目标提交的 package.json 版本") from exc
    version = package.get("version")
    require(isinstance(version, str) and version, "目标提交缺少有效的 package.json version")
    return version


def remote_commit(tag):
    """读取轻量标签或附注标签指向的提交；标签不存在时返回 None。"""
    result = subprocess.run(
        ["git", "ls-remote", "origin", f"refs/tags/{tag}", f"refs/tags/{tag}^{{}}"],
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode == 0 and not result.stdout.strip():
        return None
    if result.returncode == 2 and not result.stdout.strip():
        return None
    if result.returncode != 0:
        raise TagPreparationError("无法读取远端标签；请检查网络和 Git 凭据")
    refs = {}
    for line in result.stdout.splitlines():
        sha, name = line.split("\t", 1)
        require(re.fullmatch(r"[0-9a-f]{40}", sha) and name not in refs, "远端标签响应无效")
        refs[name] = sha
    ref = f"refs/tags/{tag}"
    require(ref in refs, "远端标签响应缺少目标引用")
    return refs.get(ref + "^{}", refs[ref])


REQUIRED_WORKFLOWS = ("electron-desktop.yml", "e2e.yml", "release-guard.yml")


def verify_prepared_version(tag, commit):
    require(tag == f"v{package_version(commit)}", "标签版本与目标提交的 package.json version 不一致")
    readme = command("git", "show", f"{commit}:README.md")
    changelog = command("git", "show", f"{commit}:CHANGELOG.md")
    require(f"当前源码版本为 `{tag[1:]}`" in readme, "README.md 源码版本不一致")
    headings = re.findall(r"^## (.+)$", changelog, re.MULTILINE)
    require(bool(headings) and headings[0] == f"LatestNews {tag[1:]}",
            "CHANGELOG.md 首节必须为目标版本，不能保留未发布条目")


def require_current_main(commit):
    require(command("git", "ls-remote", "origin", "refs/heads/main") == f"{commit}\trefs/heads/main",
            "只允许从远端 main 的当前版本准备提交创建新标签")


def workflow_runs(repo, workflow, commit):
    endpoint = f"repos/{repo}/actions/workflows/{workflow}/runs?branch=main&event=push&head_sha={commit}&per_page=100"
    try:
        data = json.loads(command("gh", "api", endpoint))
        runs = data["workflow_runs"]
        require(isinstance(runs, list) and data["total_count"] == len(runs),
                f"{workflow}: 无法完整核对 CI 运行记录")
        return runs
    except (TagPreparationError, ValueError, KeyError, TypeError) as exc:
        raise TagPreparationError(f"{workflow}: 无法读取完整 CI 证据") from exc


def verify_ci(repo, commit):
    """只接受目标 SHA 的 main push 工作流最新运行成功；PR/dispatch/旧 SHA 不替代。"""
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "目标提交 SHA 无效")
    for workflow in REQUIRED_WORKFLOWS:
        runs = workflow_runs(repo, workflow, commit)
        require(bool(runs), f"{workflow}: 缺少目标提交的 main push CI")
        for run in runs:
            require(isinstance(run.get("id"), int) and
                    run.get("head_sha") == commit and run.get("head_branch") == "main" and
                    run.get("event") == "push" and
                    run.get("path", "").split("@", 1)[0] == f".github/workflows/{workflow}" and
                    run.get("repository", {}).get("full_name", "").lower() == repo.lower() and
                    run.get("head_repository", {}).get("full_name", "").lower() == repo.lower(),
                    f"{workflow}: CI 记录身份不匹配")
        latest = max(runs, key=lambda run: run["id"])
        require(latest.get("status") == "completed" and latest.get("conclusion") == "success",
                f"{workflow}: 最新 CI 尚未成功 (run {latest['id']})")
        print(f"Verified {workflow}: run {latest['id']} ({commit})")


def create_tag(repo, tag, commit):
    token = os.environ.get("RELEASE_TAG_TOKEN", "")
    require(token, "缺少 RELEASE_TAG_TOKEN；请配置具有 Contents: write 的仓库 Secret")
    payload = json.dumps({"ref": f"refs/tags/{tag}", "sha": commit})
    env = os.environ.copy()
    env["GH_TOKEN"] = token
    # 只允许专用标签令牌创建引用，不把管理令牌用于写操作。
    env.pop("RELEASE_ADMIN_TOKEN", None)
    try:
        subprocess.run(
            ["gh", "api", "--method", "POST", f"repos/{repo}/git/refs", "--input", "-"],
            input=payload,
            text=True,
            env=env,
            check=True,
        )
    except subprocess.CalledProcessError as exc:
        raise TagPreparationError(
            f"无法创建远端标签 {tag}；请确认令牌具有 Contents: write 且被允许创建标签"
        ) from exc


def prepare(repo, tag):
    """校验版本并创建或复用指向当前提交的远端标签。"""
    validate_tag(tag)
    existing = remote_commit(tag)
    if existing is not None:
        require(tag == f"v{package_version(existing)}", "标签版本与目标提交的 package.json version 不一致")
        return existing, False
    commit = current_commit()
    require(tag == f"v{package_version(commit)}", "标签版本与目标提交的 package.json version 不一致")
    require_current_main(commit)
    verify_prepared_version(tag, commit)
    verify_ci(repo, commit)
    require_current_main(commit)
    create_tag(repo, tag, commit)
    require(remote_commit(tag) == commit, "标签创建后无法确认其提交指向")
    return commit, True


def check_prepared_tag(repo, tag):
    """Read-only preflight for an explicitly authorized local tag creator."""
    validate_tag(tag)
    require(command("git", "symbolic-ref", "--quiet", "--short", "HEAD") == "main",
            "本地发布预检只允许在 main 分支执行")
    require(not command("git", "status", "--porcelain"), "本地工作区必须干净")
    require(not command("git", "tag", "--list", tag), "本地标签已存在；不得移动或复用")
    require(remote_commit(tag) is None, "远端标签已存在；不得移动或复用")
    commit = current_commit()
    require_current_main(commit)
    verify_prepared_version(tag, commit)
    verify_ci(repo, commit)
    require_current_main(commit)
    require(current_commit() == commit, "本地 HEAD 在预检期间发生变化")
    require(not command("git", "status", "--porcelain"), "本地工作区在预检期间发生变化")
    require(not command("git", "tag", "--list", tag), "本地标签在预检期间已创建")
    require(remote_commit(tag) is None, "远端标签在预检期间已创建")
    return commit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag")
    checks = parser.add_mutually_exclusive_group()
    checks.add_argument("--check-ci", action="store_true", help="只读核验已有标签的版本准备与 CI")
    checks.add_argument("--check-prepared", action="store_true", help="只读核验尚未创建标签的本地 main 与 CI")
    args = parser.parse_args()
    repo = os.environ["GITHUB_REPOSITORY"]
    if args.check_prepared:
        commit = check_prepared_tag(repo, args.tag)
        print(f"Ready for authorized local tag {args.tag}: {commit} (read-only; no tag created)")
        return
    if args.check_ci:
        validate_tag(args.tag)
        commit = remote_commit(args.tag)
        require(commit is not None, "远端标签不存在")
        verify_prepared_version(args.tag, commit)
        verify_ci(repo, commit)
        return
    require(os.environ.get("GITHUB_REF") == "refs/heads/main", "手动发布只能从 main 启动")
    validate_tag(args.tag)
    if os.environ.get("SOURCE_RUN_ID"):
        require(remote_commit(args.tag) is not None, "恢复发布必须使用已有远端标签")
    commit, created = prepare(repo, args.tag)
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as stream:
            stream.write(f"commit={commit}\ncreated={'true' if created else 'false'}\n")
    action = "Created" if created else "Reused"
    print(f"{action} remote release tag {args.tag}: {commit}")


if __name__ == "__main__":
    try:
        main()
    except TagPreparationError as exc:
        raise SystemExit(str(exc)) from exc
