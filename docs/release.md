# LatestNews 正式 Release 规范

更新于 2026-12-13。本文件是正式发布的唯一操作依据。README 面向使用者，CHANGELOG 记录版本变化，DEVELOPMENT_PLAN 记录开发及验收状态，deployment.md 记录部署与回退。各文档不得使用不同的发布版本或混淆源码、正式发布和生产状态。

## 1. 状态与版本

- 开发主线：已合并的源码。`package.json` 的版本不是已发布证明。
- 版本准备：独立 PR，版本字段、README、CHANGELOG、开发计划和部署手册一致；无正式 Tag、无正式镜像、无 GitHub Release。
- 发布候选：合并后的完整提交 SHA；通过规定 CI 后才允许创建对应 `vMAJOR.MINOR.PATCH` 标签。预发布可以使用 `-rc.N`，不得成为稳定 latest。
- 正式发布：同一标签的不可变 GitHub Release；所有必须产物、镜像及适用签名已核验。
- 生产验收：真实部署、数据迁移、来源质量或物理设备验收记录，独立于正式发布。

遵循 SemVer；破坏性 API/数据兼容变更必须说明迁移及回退。已发布版本不复用，不移动或删除 Tag，不替换不可变 Release 资产。

## 2. 版本准备 PR

1. 核对远端 main、最后一个不可变 Release、未合并 PR、当前开发计划和阻塞事项。选择版本并明确发布范围、目标环境、兼容性和未验收限制。禁止将未合并代码计入发布说明。
2. 使用 `pnpm release` 或手工编辑根 `package.json` 版本。该脚本只改本地版本，不提交、不创建 Tag、不推送。同步生成/依赖版本字段（若适用），不得手工伪造锁文件。
3. README 更新源码版本和安装说明，不提前声明新版本已发布；将 CHANGELOG 的 Unreleased 内容收敛为首个 `## LatestNews <版本>` 段落，区分新增、修复、安全、构建和限制。准备阶段记录准备日期，不伪造发布日期；实际发布日期以 GitHub Release 为准。
4. DEVELOPMENT_PLAN.md 记录开发与验收基线、下一步及回退；docs/deployment.md 同步运行环境、迁移、健康检查和部署限制。`docs/04-desktop-updates.md` 同步更新通道及平台矩阵（如有变化）。签名、公证及生产验收必须有实际证据。
5. 本地检查：`pnpm install --frozen-lockfile`、`pnpm lint:check`、`pnpm typecheck`、`pnpm typecheck:electron`、`pnpm test --run`、`pnpm test:electron`、`pnpm build`、`pnpm build:pages`；影响运行行为时按开发计划执行相应 E2E、迁移及恢复验证。运行 `python3 -m unittest discover -s tests -p 'test_*release*.py' -v` 和 `git diff --check`。测试通过与未测范围分别记录。
6. 审阅 PR 并通过 PR CI，再按主线合并策略合并；不绕过保护规则、不跳过失败任务、不直接发布。

## 3. 正式 Tag 门禁

Tag 只能在版本准备 PR 合并后创建。核对远端 main 的目标完整 SHA，而不是 PR head SHA。该 SHA 的以下三个 main push 工作流最新运行均必须完成且成功：

- `.github/workflows/electron-desktop.yml`（Electron desktop）。
- `.github/workflows/e2e.yml`（Playwright E2E）。
- `.github/workflows/release-guard.yml`（Release guard regression）。

普通 CI 只对相关代码、构建输入及测试路径触发；Windows 检查以编译及全量测试为准，不重复生成或上传安装器。Playwright 工作流保留 Web E2E、Electron E2E、Electron 与 Docker crawler host smoke。根 package.json 的版本准备变更必须触发上述全部三个工作流。正式 Release 才执行完整平台打包与正式产物验收。失败、等待、跳过、取消、记录缺失、其他分支/事件/提交均不满足。版本准备 PR 必须实际更新版本字段，以触发三个工作流。记录每项 run ID 与提交 SHA。如果合并后 main 继续推进，重新准备并核对新提交；禁止用旧 SHA 的结果替代。PR 检查、nightly、手动 dispatch 不替代 main push CI。

默认常规入口：从 main 手动运行 `Release` 工作流，输入 `release_tag`，不填 `artifact_run_id`。`scripts/prepare_release_tag.py` 只读取专用创建令牌用于创建新引用；使用 Actions read token 验证 CI。版本、README、CHANGELOG 首节、远端 main 和 CI 都满足后创建 Tag，重新读取远端引用确认目标 SHA。Tag push 触发独立发布运行，发布前再次检查对应提交的 CI 和不可变 Release 设置。

需要配置 `RELEASE_TAG_TOKEN`（最小 Contents: write，允许创建版本引用）与 `RELEASE_ADMIN_TOKEN`（Administration: read，仅核验不可变设置）；严禁在仓库、日志中记录令牌。仓库应配置 `v*` Tag ruleset，仅允许指定发布主体创建，禁止更新和删除。当前工作流能阻断自身创建和无 CI 的发布，但仓库规则由管理员配置；直接 Git push/API 创建引用无法由事后 CI 阻止。不得未经门禁使用 Git/API 直接创建 Tag，不得使用 `gh release create` 绕过正式发布工作流。

### 经授权的本地 Tag 创建

用户明确自行创建 Tag 时，允许使用以下只读预检后的本地流程；创建者仍须拥有仓库规则允许的权限，不能修改保护规则绕过权限。预检不创建引用，检查当前分支、干净工作区、本地/远端 Tag 不存在、版本与文档、精确远端 main SHA 及三个最新 main push CI。须在已合并版本准备 PR 后执行。示例为 v0.9.3：

```bash
git switch main
git pull --ff-only origin main
git fetch origin --tags
gh auth status
target_sha=$(git rev-parse HEAD)
GITHUB_REPOSITORY=bruceblink/LatestNews python3 scripts/prepare_release_tag.py --check-prepared v0.9.3 &&
  test "$(git rev-parse HEAD)" = "$target_sha" &&
  git tag v0.9.3 "$target_sha" &&
  git push origin refs/tags/v0.9.3
```

仅在预检通过后创建并推送，立即核对远端 Tag 指向与预检输出的提交一致。不要与自动创建 Tag 的 workflow_dispatch 并行执行。推送失败时不移动或强制覆盖任何标签，先核对远端引用及权限。Tag push 仍经正式 Release 的版本、CI、不可变设置、构建及完整性门禁；本地预检不是发布成功证据。

桌面以编译和既有自动化回归作为开发及版本准备门禁，实机安装、升级、卸载和逐平台提取为可选证据；远端 D1 及公网观察不阻塞版本准备。正式 Release 的构建矩阵、镜像运行与签名、资产校验规则不变。实际未测范围必须如实记录。

Release 使用统一的前置根作业，选择 tag-build、created-tag 或 artifact-recovery 三种互斥模式。Tag push 必须完成全部规定构建及发布；手动创建新 Tag 的运行只能报告 Tag 已创建，真正发布由独立 Tag push 运行完成。工件恢复只能复用经过验证的既有同 Tag 构建工件。终态校验拒绝缺失、失败或意外跳过的必需作业，不以工作流绿色状态替代实际发布。变更说明以 CHANGELOG 明确列出的上一已发布版本为基线，而非未发布的中间 Tag。

## 4. 构建与镜像门禁

Release 工作流确认远端 Tag、版本和 CI 后才运行源码验证与构建。源码验证失败时不得运行任何发布构建。桌面目标为 Windows x64/ARM64、macOS Apple Silicon、Linux x64/ARM64；Web 为 Node 部署 ZIP。要求许可证包、安装包、更新清单、blockmap、18 项预期发布资产及 SHA256SUMS.txt；验证更新清单对应文件、版本、大小和 SHA-512。独立 Pages 部署另按部署手册验收。

Docker 必须按 `linux/amd64` 和 `linux/arm64` 构建并推送至独立候选标签 `candidate-<run>-<attempt>`。根据 Buildx 输出的 index digest 拉取并检查两个架构，逐一运行 SQLite、隔离容器启动及 HTTP 健康检查。不得使用生产数据库或生产密钥。只有通过才使用 GitHub OIDC 的 Cosign keyless 签名，并用精确工作流身份和 OIDC issuer 验证该 digest；再创建版本引用，已有版本引用仅允许同一 digest。保存该 run 的 `docker-proof-<tag>` 工件，包含源 SHA、digest、架构、run ID、签名身份及烟测状态。

实际核验示例（VERSION 为不含 v 的版本，DIGEST 和 REPO 来自正式 Release）：

```bash
IMAGE=ghcr.io/bruceblink/latestnews
TAG=v<VERSION>
docker buildx imagetools inspect "$IMAGE@$DIGEST"
docker buildx imagetools inspect "$IMAGE:${TAG#v}" --format '{{.Manifest.Digest}}'
cosign verify \
  --certificate-identity "https://github.com/bruceblink/LatestNews/.github/workflows/release.yml@refs/tags/$TAG" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  "$IMAGE@$DIGEST"
```

正式版本 digest 必须与证据相等。验证失败则禁止 GitHub Release 发布；不跳过签名验证、不只按 tag 拉取。手动 Docker 和 nightly 只能发布各自候选/夜间标签。稳定 GitHub Release 不可变发布成功后，且仍为当前最新稳定 Release，才提升 `latest`；预发布不提升。提升失败需标记发布验收未完成，不修改不可变资产。

## 5. 签名与正式 GitHub Release

- 镜像：必须验证 Cosign 签名、OIDC issuer 和精确 Tag 工作流身份。镜像签名不代表安装包或 Git Tag 已签名。
- 桌面：验证适用的 Windows Authenticode、macOS codesign 与 notarization；核对发布者身份和证书链。当前项目未配置桌面签名及公证凭证，工作流生成的无签名包必须在 README 与 Release notes 明示；不得宣称签名桌面包、已公证或 macOS 自动安装已通过。要求签名桌面发行时，凭证缺失是阻塞。
- Git Tag：当前自动 Tag 为轻量引用，不是签名 Tag；核对远端引用与完整提交 SHA。正式 GitHub Release 的不可变状态和 SHA-256 是完整性证据，不替代发布者签名。
- Release notes 由标签差异生成，记录源码 SHA、原运行 ID、镜像 digest、签名/架构范围和真实验收限制。先创建或复用同一提交及 run 标记的草稿，核对全部资产名称、大小、SHA-256 与远端 digest，再发布；发布后重新核对 `immutable=true`、`draft=false`、`tag_name`、远端 Tag 和资产清单。禁止覆盖同名资产。
- 独立核验：从 Releases 下载真实资产和 SHA256SUMS.txt，执行 `sha256sum -c SHA256SUMS.txt`；核对更新清单、运行日志和镜像签名。生产部署前固定 digest 并核对健康检查，结果记录到开发计划或独立验收报告。

## 6. 失败与回退

任何门禁失败都停止后续步骤。构建失败不能复用其他提交、其他 run、混合 attempt 或不同 Tag 的产物。仅发布汇总失败时允许从 main 使用原 Tag 与 `artifact_run_id`：原运行必须是同一 Tag 的 push，源码检查、五个桌面目标、Web、Docker 验证均成功，7 个证据归档齐全且 ZIP digest 匹配；恢复时再次验证镜像证据和签名。历史不含 Docker proof 的运行不满足新规范，不自动补造证据。

已有正式版本不删除、不改写；未发布候选失败保留日志、标注状态，按实际情况使用新版本准备提交或原运行发布恢复。生产回退使用上一已验收 digest/安装包和相容数据库备份，不删除用户数据、生产 D1 或持久卷。无法回退的 schema 变更必须先解决迁移方案，不得宣告回退成功。

2026-12-13 事件：v0.9.2 Tag 指向 8d870662112a881a2b4f34e24933424a2bd57096，Release run 49113741206 前置检查成功、其余发布作业跳过、没有工件或正式 Release。旧运行重跑仍使用原工作流提交，不能加载本次修复；不存在符合发布恢复规则的原工件。保留 v0.9.2 Tag，以新版本 v0.9.3 完整重建，禁止移动、删除原 Tag 或把旧绿色运行视为发布成功。

## 7. 发布验收记录

[v0.9.3 正式发布恢复记录](release-recovery.md#v093-recovery-completed) 已核对。v0.9.3 是最新不可变 Release（2026-12-15 核验）；不重复执行本节旧候选示例，不变更已有 Tag。

每次正式发布记录：版本、准备 PR、目标 SHA、三个 CI run ID、Tag 指向、发布 run ID、镜像 index digest/平台/烟测/签名身份及结果、桌面签名及公证状态、GitHub Release URL/ID/不可变状态/18 项资产复核、最新镜像提升结果，以及 Web/Pages、D1、真实来源、实机验收与回退限制。

参考：[GitHub Actions 工作流运行 API](https://docs.github.com/rest/actions/workflow-runs)、[Sigstore Cosign CI](https://docs.sigstore.dev/quickstart/quickstart-ci/)、[部署运维](deployment.md)、[桌面应用更新](04-desktop-updates.md)。
