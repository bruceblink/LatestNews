# C5-B：原生远端 Pages D1 验收交接

日期：2026-12-13（UTC+8）。实际应用源码基线：`0eafa095ee0920876e1a2b977b57c24a5d78efde`。隔离部署分支提交：`abe845bbb76001b6faf76defcffa5702ec53061f`。本切片仅交付测试工具、准入回归和验收记录，不合并隔离部署分支的 Wrangler 配置、目标描述文件或凭据，不改动生产环境。

## 1. 原生部署证据

Cloudflare API 复核独立项目 `latestnews-c5-native-20261213`：生产分支设置为专用测试分支 `test/c5-native-deploy-20261213`（此处 production 仅是隔离项目内部环境名称），绑定 LATESTNEWS_DB 指向独立库 `60762ab4-3566-4b72-8209-0380e6268fde`，与正式 latestnews 库 UUID 不同。兼容日期 2026-11-23，标志为 nodejs_compat、handle_cross_request_promise_resolution。通过原生 D1 查询确认 guard 表的 fixture 名和数据库 UUID 均匹配。

两个隔离部署均由 Cloudflare API 确认为 success，提交均为上述部署分支提交：

- 首次部署：`f0586e60-b122-4c04-a0ba-cb33e8d737ad`。
- 二次部署：`d22e9100-3a08-4a1f-a17f-f51ef11942ad`。

首次部署已保存五份历史 HTTP 探针记录。应用构建摘要：`b4e0addc9069290af2159ceeba83a1bf0d8b25ae64feeb2f9ed3843ce1ac0d01`。本轮核对记录，不将历史运行声明为本轮重新执行。

| 阶段 | 请求数 | 历史实际结果 |
| --- | ---: | --- |
| admission | 5 | 无凭据、未授权路由、错误方法均为 404；空库 managed 模式不可用 |
| legacy | 4 | 缓存仍可用，旧 schema 的索引不可用；维护返回 503 |
| initialize | 6 | 初始化后缓存可用；移除绑定时缓存和索引不可用，维护 503；恢复绑定后可读 |
| maintenance | 10 | 两项 ingest pending、一项 untracked 收敛为 0；并发请求之一得到 409 busy；FTS verified，40 篇文章 |
| corruption | 9 | FTS 审核过期时使用 like；维修后回到 FTS，40 篇文章，pending 为 0 |

历史证据文件 SHA-256（原始文件保留于隔离执行环境）：

- admission：3a61b6aab005abf456b45d76a9798fb23f4da6307195f925407a7014cb635e1e
- legacy：a2afd9ad4e7dcf5d3188d80a556b0233abfc2cc6622654980fffdf6460c1274c
- initialize：ca36ae3bb1fc1a91b473d7c401c37f5c4c2ad85bfc3d7cc4827d728516f1501a
- maintenance：cdf02ad7affe05d65e85e49279a0c250f25f9cea69a3b7f2abd7f91e4c5b7a26
- corruption：a7659851a4c6d2697615e4583cf3f6b623f3597514a6ee850dfccc47793fca1b

本轮（04:07 UTC 左右）经 Cloudflare API 再次核验独立项目、D1 UUID 和 guard 标记，然后仅执行 SELECT：articles=40，article_search=40，article_ingest_pending=0，article_fts_pending=0，article_ingest_checkpoint=3。五项查询元数据合计 83 行读、0 行写，不含 guard/元数据调用；该数值不是全部验收费用。二次部署后的数据库 SQL 状态仍一致，但尚未获取二次部署的带凭据应用级 persistence 记录。Git 分支更新还可能出现 idle 的非目标预览记录，不能用 latest_deployment 代替已指定的成功部署 ID。

## 2. 可复用验收工具与安全边界

- c5-native-pages-build.mjs：仅接受隔离项目配置，包装实际 Pages 产物，不替换应用逻辑；生产 Wrangler 配置直接拒绝。
- c5-native-pages-wrapper.mjs：在委派请求前验证私有门禁、固定路由与方法、真实 D1 guard；默认不初始化；缺失绑定的降级仅在受控测试中触发。
- c5-native-pages-local-smoke.mjs：使用独立本地 Miniflare D1，不能替代远端验收。
- c5-native-pages-remote-smoke.mjs 与 c5-native-pages-proof.mjs：仅允许固定的独立部署地址。运行前必须提供与目标摘要匹配的私有 token，以及经 Cloudflare API 确认的完整部署 ID；除初始 admission 之外，必须明确提供预期应用 artifact SHA-256。验证实际 proof 与来源 commit、绑定、产物摘要一致后才继续请求；禁止 HTTP redirect。新增四项准入回归。此前五份远端记录使用的是旧版探针，未重新执行新增摘要门禁。
- test/c5-native-pages-wrapper.test.ts：四项包装隔离测试；test/c5-native-pages-proof.test.ts：四项客户端准入测试。

### 从独立工作区复现构建（2026-12-13 补充）

针对 PR #58 的 P2 审查意见，构建入口现与 smoke 工具共用 C5_NATIVE_TARGET_FILE。其值可为绝对路径或相对于仓库根目录的路径。仅当未设置此变量时，兼容既有隔离部署分支根目录的 c5-native-target.json。显式设置空字符串、纯空白、缺失路径或无效 JSON 时立即失败，不回退到其他目标。CF_PAGES_BRANCH 一旦设置，也必须精确匹配目标分支；空值不视为本地构建。

使用一次性工作区或专用隔离部署分支；不要在生产 main 工作目录修改 Wrangler 配置。先独立核对隔离项目、D1 UUID、实际应用源码提交和专用分支，并记录所有生产 D1 UUID 排除列表。以下描述文件为**合成示例**，必须替换为已核验的目标；不能直接用于远端部署。

```json
{
  "projectName": "latestnews-c5-native-20261213-example",
  "databaseId": "11111111-1111-4111-8111-111111111111",
  "sourceCommit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "branch": "test/c5-native-deploy-20261213-example",
  "productionDatabaseIds": ["22222222-2222-4222-8222-222222222222"],
  "gateSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
}
```

描述文件只允许上述六个字段，不包含明文 token、账户凭据或其他任意配置。gateSha256 是私有随机 32 字节十六进制 token 的 UTF-8 字符串 SHA-256。通过受控方式生成 token，将它保存在仓库外的私有文件中，权限仅限当前执行主体；不要打印或提交 token。将描述文件另存到仓库外，或者仅在明确隔离的历史部署分支使用其兼容文件。构建只读取描述文件，不读取 token 文件。

在隔离工作区准备 Wrangler 配置：name 与 projectName 一致；pages_build_output_dir=dist；只绑定一个 LATESTNEWS_DB，database_name 与 projectName 一致，database_id 与目标 UUID 一致且不在生产排除列表中；不设置 preview_database_id 或 env。保留应用的兼容日期和标志。生产 Wrangler 配置和不匹配的 CF_PAGES_BRANCH 均在启动 pnpm 之前拒绝。不要在正常生产部署工作流调用此入口。

```sh
export C5_NATIVE_TARGET_FILE=/secure/c5-native-target.json
node scripts/performance/c5-native-pages-build.mjs
export C5_NATIVE_TOKEN_FILE=/secure/c5-native-token
export LATESTNEWS_MINIFLARE_DIR=/tmp/latestnews-c5-miniflare
node scripts/performance/c5-native-pages-local-smoke.mjs
```

构建输出实际应用 SHA-256；该摘要只标识被包装的 application.js，不证明远端部署成功。远端复验仍须按部署 ID 及可信的应用摘要独立核对。此步骤不上传产物、不调用 Cloudflare 写 API。

本次独立复跑：Node.js 24.24.0、pnpm 12.21.0；基于 main f50780c 的本地候选，在一次性工作区使用合成 D1 UUID、独立随机 token 和仓库外目标文件，首先验证生产配置被拒绝，再以合成 Wrangler 配置完成实际 Pages 构建、输出检查及 Miniflare 5 原生包装 7 个检查点。构建应用 SHA-256 为 ac44e6d6de0fb4561e667816068446d7d2aa20ca55989069c75fa0def280c6c6。保留既有无本地 D1 缓存及兼容标志提示；不作为远端部署证据。测试结束恢复工作区原 Wrangler 配置并清理合成私有输入。3 个专项测试文件、13 项测试通过；全量 132 个 Vitest 文件、765 项测试通过；ESLint、三端类型检查和 Git diff 检查通过。

复验必须另行建立/确认专用测试分支、独立 D1 与受控夹具。先核对部署项目、完整部署 ID、成功状态、绑定 UUID、应用源码、测试 guard 和产物摘要。私有 token 文件不得提交、打印或写入证据。禁止直接访问生产域名、生产数据库或复制生产配置。远端脚本不负责创建数据库、部署、写 SQL 夹具、恢复 bookmark 或修改项目配置。

在受控执行环境设置 C5_NATIVE_TARGET_FILE、C5_NATIVE_TOKEN_FILE、C5_NATIVE_ORIGIN、C5_NATIVE_DEPLOYMENT_ID 和 C5_NATIVE_ARTIFACT_SHA256，然后运行：

```sh
node scripts/performance/c5-native-pages-remote-smoke.mjs persistence
```

其中 origin 必须是 API 返回的指定隔离部署 URL，artifact 为事先验证的该部署应用摘要；二次部署必须使用其自身的部署证据，不能自动沿用首次摘要。初始 admission 可以先获得摘要，但仅针对初始化前的独立空库。

### 空值准入回归与独立环境复核（2026-12-13）

PR #60 的合并后 P2 审查指出空环境变量可能选择历史目标。失败回归先复现了 C5_NATIVE_TARGET_FILE 空字符串与 CF_PAGES_BRANCH 空字符串两个问题。修复后仅未设置的目标变量允许历史路径；空字符串、纯空白与空分支拒绝，仍保留有效显式路径和历史分支兼容行为。 Node.js 24.24.0：3 个专项测试文件、17 项测试通过；全量 132 个 Vitest 文件、769 项测试通过；ESLint、三端类型检查和 Git diff 检查通过。

08:52 UTC 之后只读核对 Cloudflare 隔离项目、独立 D1 UUID、正式项目的生产/预览 D1 绑定排除列表、专用分支、二次部署 ID d22e9100-3a08-4a1f-a17f-f51ef11942ad 与 guard。二次部署仍为 success，部署提交仍为 abe845bbb76001b6faf76defcffa5702ec53061f。五条 COUNT 查询结果为 articles=40、article_search=40、article_ingest_pending=0、article_fts_pending=0、article_ingest_checkpoint=3；成功响应 meta 合计 83 行读、0 行写（不含 guard 查询）。这是当前隔离 D1 的 SQL 状态证据，不是带凭据的应用层持久化或 Time Travel 恢复证据。未向生产库发送 SQL，未重置门禁、修改任何部署或数据库。

### 本地实际 Pages 产物重启与备份恢复演练（2026-12-13）

新增 [c5-native-pages-recovery-smoke.mjs](../../scripts/performance/c5-native-pages-recovery-smoke.mjs)。使用本节的独立工作区、仓库外目标描述文件、私有 gate 文件和合成 Wrangler 配置，按以下顺序执行；不要使用生产 Wrangler 或真实生产 D1。

```sh
node scripts/performance/c5-native-pages-build.mjs
node scripts/performance/c5-native-pages-recovery-smoke.mjs
```

所需环境变量：C5_NATIVE_TARGET_FILE、C5_NATIVE_TOKEN_FILE、LATESTNEWS_MINIFLARE_DIR。脚本核对六字段目标、隔离 Wrangler 配置、gate SHA-256 及实际 application.js 摘要。所有数据写入仅发生在本次创建的 Miniflare 临时持久化目录，固定禁用真实上游；脚本不调用 Cloudflare API，不上传或部署任何资产。

实测基线：main 972389b549c23123d8fce0a43b24d35051b63c03；Node.js 24.24.0、pnpm 12.21.0、Miniflare 5.20261208.1。最终构建 application.js SHA-256：7bb07d09c5455349ad3e7c060a88a85bcee59a524c64f5647577acfc2c52f2cc。错误 gate 输入在启动运行时前拒绝，诊断不输出明文 token。实际 Pages 构建输出校验通过，认证包装应用完成以下六个检查点：

- 无数据库 guard 时拒绝应用初始化；建立合成 guard 后初始化，4 个来源并发写入 cache/journal 原子批次，共 40 篇新闻、4 项 pending。
- 关闭并重新打开运行时，确认 4 项 pending 持久化；并发调用维护接口及有界继续维护，pending 收敛为 0，FTS 返回全部 40 篇。
- 再次关闭并打开运行时，使用 managed 模式和认证 API 比较完整 articleKey、规范 URL、标题和来源集合，40 篇全部一致。
- 故意删除一个 FTS 记录并使 audit 失效，确认 FTS 行数 39，搜索降级到 LIKE 且完整记录仍一致；通过应用维护恢复至 40 条 FTS 记录及 FTS 查询，完整投影一致。
- 完全关闭运行时后复制持久化目录作为快照；再次打开活动库，通过 journal 修改一篇标题并新增一篇，查询返回 41 篇，原文章身份不变。
- 关闭活动库，将快照复制到独立恢复目录并重新打开。认证查询精确恢复原 40 篇、健康状态及零积压；再次打开活动库仍为修改后的 41 篇。未覆盖打开的数据库，也未使用外部数据目录。

最终一轮记录 28 个经认证的 proof/应用请求（另有一次无 guard 拒绝探针）、5 个维护请求、0 个 HTTP 409，最大单次请求约 69 ms。此并发运行未观察到 busy，因此不将其作为 409 竞争验收证据；既有远端竞争记录仍独立保留。记录仅代表本地合成负载的功能验收，不作为生产 SLO、容量结论或远端 Time Travel 证据。两次实际构建应用摘要不同，分别核对各自运行的产物摘要，不声称字节级可复现构建。测试结束清理合成 token、临时数据库和快照，恢复工作区原 Wrangler 配置。 全量 132 个 Vitest 文件、769 项测试及 46 项 Release 回归通过；ESLint、Node/Web/Electron 类型检查和 Git diff 检查通过。

## 3. 当前验收状态与延期事项

**2026-12-13 用户调整验收要求：** 远端 Cloudflare D1 环境不再阻塞主线。PR #63 已合并并通过主线 CI，本地实际 Pages 构建、独立 Miniflare D1、认证重启、journal/FTS 修复及快照恢复满足本阶段本地 D1 开发验收。后续按变更范围继续本地回归。下文保留的远端未验收事项延期，只有获得新的明确授权时才恢复；不申请或重置远端凭据，不重建隔离部署，不将本地结果视为远端实测。

### 历史远端待验收记录（非当前开发门禁）

C5-B 部分通过，不等同于完整生产验收。仍待独立认证的二次部署应用级 persistence、原生绑定 Time Travel 恢复（C5-A REST SQL 恢复证据不得替代）、真实持续写入/容量与七天来源观察。当前未取得可用于二次部署的私有门禁文件，不重置门禁、不重建独立部署，不伪造运行记录。本轮仅执行只读复核，未改动生产或隔离数据、Cloudflare 项目配置、版本、Tag 或 Release。
