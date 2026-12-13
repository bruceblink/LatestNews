# C5-A：独立 D1 SQL 验证与 Pages 构建产物回归

日期：2026-12-13（UTC+8）。运行时代码基线：`8b45c17727546563de0020c937c664db3b9a814b`。C4 PR #54 已合并，Playwright E2E（49042468633）与 Electron desktop（49042468645）均为 success。Cloudflare Pages 生产部署 f996507d-d883-4b8a-99a7-80c5e70e8926 对应同一主线，状态 success；本轮只读核查该部署及绑定，不修改生产配置、部署、数据库或 Release。

## 1. 本地构建产物与测试工具

Node.js 24.24.0、pnpm 12.21.0，冻结锁文件安装。Pages 构建及输出校验通过，跳过在线 favicon 获取。Worker 文件 SHA-256：`9656f5a5152b0fdaa6cee3e1241a9e6b353805e4d9f16129d0067428b1e7cff2`。构建保留既有 Vite 与无本地 D1 绑定提示。

Miniflare 5.20261208.1 的构造选项与 v4 不兼容；直接传入旧选项失败。官方转换器不接受旧的 external loopback 哨兵，且不会自动保留 d1Persist。新增隔离测试加载器：转换为 v5 配置，显式映射独立持久化目录，以固定 503 fetcher 拒绝上游；保留受控 mock fetcher。继续支持 Miniflare 4.20260730.0。生产兼容日期为 2026-11-23，标志为 nodejs_compat、handle_cross_request_promise_resolution，后者在当前 workerd 已默认为启用。测试不采用真实上游、不使用生产绑定。修正历史 Pages smoke 断言：30 个原始条目含同一规范 URL 的重复项，C3 语义为 29 个新增、0 个更新，非 29 个新增、1 个更新；保留碰撞、最终标题、来源映射及批次数量检查。

最终使用生产兼容日期及标志的 Miniflare 5 回归：

- article-fts-audit-d1-smoke：4 个检查点。
- article-maintenance-d1-smoke：5 个检查点。
- pages-cache-availability-smoke：4 个检查点；71 个缓存、818 篇索引文章、21 项 pending，12 个并行读取不触发 journal replay；55 来源 insights 完成后仅恢复 1 项 journal，下一请求继续恢复 1 项。最终一轮读取样本约 101.111–103.356 ms，insights 4166.37 ms。仅为本次本地隔离环境样本，不作为生产 SLO。
- article-recovery-d1-smoke：2 个检查点，221 篇文章，首次 FTS rebuild 页大小 50。
- event-registry-d1-smoke：17 个检查点，包括 legacy schema、索引与 journal、并发和重启、事件治理、索引损坏、503 降级。
- source-health-d1-smoke：6 个检查点，包括请求所有权、缓存回退、重启持久化和队列上限。

六组全部通过（38 个检查点）。Miniflare v4 兼容日期 2026-08-06 的 FTS audit 4 个检查点通过。全量 128 Vitest 文件、738/738 测试、ESLint、Node/Web/Electron typecheck、git diff --check 通过。新增三项准入测试拒绝生产库、错误目标及非空应用库。

复现（Miniflare 独立安装，不修改项目锁文件）：

```sh
pnpm install --frozen-lockfile
LATESTNEWS_SKIP_FAVICON_FETCH=true pnpm build:pages
npm install --prefix /tmp/latestnews-c5-miniflare --no-audit --no-fund --no-save miniflare@5.20261208.1
export LATESTNEWS_MINIFLARE_DIR=/tmp/latestnews-c5-miniflare
export LATESTNEWS_D1_TEST_COMPAT_DATE=2026-11-23
for script in article-fts-audit-d1-smoke article-maintenance-d1-smoke pages-cache-availability-smoke article-recovery-d1-smoke event-registry-d1-smoke source-health-d1-smoke; do
    pnpm exec tsx --tsconfig tsconfig.node.json "scripts/performance/$script.mjs" || exit 1
done
```

## 2. 独立远端 D1 REST SQL 兼容性

Cloudflare 账户原有 1 个 D1，创建独立测试库 latestnews-c5-validation-20261213（UUID 292b9b60-9179-4da2-a988-b3a48f2c6f84），关闭 read replication；与生产 latestnews 的 UUID 不同。未创建公开测试部署、未变更订阅或其他资源。REST 查询返回 served_by_region=APAC、served_by_colo=SIN、served_by_primary=true。SQLite 版本函数被平台拒绝（HTTP 400 / 7500），不推断版本。先按名称及 UUID 验证隔离目标，再确认不存在应用表。探针仅在新建的合成数据测试库运行，绝不可用于生产或已有数据的数据库。该库保留测试数据供审计，不能直接视作干净的原生 Pages 集成测试库。

实际执行五项 SQL 兼容性探针：

- 按旧 article_sources 唯一约束迁移 SQL 序列替换表，保留旧映射，并允许两个不同 article_key 使用同一 source_id/raw_item_id：2 篇文章、2 个映射。
- 4 个并发 REST 请求分别提交 cache/journal 原子批次：4 条缓存、4 项 pending。
- 失效租约 CHECK(id=1) fence 在前置缓存写入之后故意失败：整批回滚，缓存仍为 4 条，无泄漏。额外复查明确得到 CHECK constraint failed，不将任意失败当作正确拒绝。
- journal/checkpoint SQL 层收敛：4 个 checkpoint、0 个 pending。此项只验证检查点和删除的 SQL 原子兼容性，不代表实际应用 journal 重放调度已在远端运行。
- 注入缺失 FTS 行，使用应用的行一致性检查 SQL 检出，再恢复索引及清空 FTS pending；MATCH 返回 2 个预期 article_key。

探针 32 个 query 请求、57 条成功 SQL、成功响应的 meta 累计 rows_read=144、rows_written=90、SQL duration=5.7481 ms、最大 size_after=98304 bytes，端到端 9721 ms。失败请求缺少计费 meta；额外准入、复查、Time Travel 和资源创建未计入。根据 Cloudflare D1 官方 [计费说明](https://developers.cloudflare.com/d1/platform/pricing/)，此用量相对于 Free 日额度很小（5,000,000 读、100,000 写，5 GB 存储、10 个库），但未核对账户总用量和实际账单，不宣称费用为零。

新增 scripts/performance/c5-d1-sql-probe.mjs：使用实际 Cloudflare API adapter 的 request({method,path,query,body}) 形式，按账户 ID、目标 UUID、专用名称、明确的生产 UUID 排除列表及远端名称/UUID 校验准入。先查询应用表是否存在，非空立即停止；不自动重置或清理已有数据库。原始 SQL 探针已在实际远端执行；准入封装和更严格的 CHECK 错误匹配在其后补充，准入有三项单元回归，CHECK 失败类别另有远端复查。复跑须使用新的明确授权隔离库；不要重复运行到本轮保留的非空库。

Time Travel：在同一专用测试库获取 bookmark `00000002-00000020-00005140-1f4383fe58b7a447ce06395f21326bf1`，将 article_key=a 的标题改为 C5Fixture recovery mutation，确认已写入；调用 /time_travel/restore 恢复该书签，随后 SELECT 验证标题恢复为 C5Fixture a、另一个标题仍为 C5Fixture b、pending=0、fts_pending=0、fts_rows=2。仅测试库执行恢复。没有对生产库或生产部署进行 Time Travel、备份导出或故障注入。

**证据边界：** 远端 REST SQL 与本地实际 Pages 产物回归是两种独立证据。原生远端 Pages D1 binding 尚未执行，不能将二者拼接为端到端目标环境通过。Sprite 无 Cloudflare CLI 凭据；当前生产 Pages preview_deployment_setting=none，不为测试改动它。C5-B 需要获授权的独立测试绑定和预览运行环境，使用干净/明确受控的 legacy fixtures，运行实际 Pages 产物的初始化开关、真实绑定重启、并发、恢复及连接失败回归，记录实际行读写与成本。保留本轮测试库，不清理生产数据。

## 3. 真实来源单轮采样

2026-12-13T00:29:53.893Z，隔离 Node.js 直接调用现有发布方适配器。无生产 API、生产缓存、凭据、代理、挑战求解或周期调度；retry=0、拒绝重定向，保留既有响应字节限制、掘金详情 8 次/并发 2/1.8 秒预算。

- FreeBuf：HTTP 405，HTTP_FAILED，0 条，1055 ms。此出口仍受限制。
- 掘金：30 条，0 条获得有效发布时间，3271 ms。此前 11 月 29 日单轮为 2/30，不足以判断时间覆盖趋势。

复现：`pnpm exec tsx --tsconfig tsconfig.node.json scripts/performance/c5-live-source-pilot.ts`。仅在允许的采集入口低频执行。此次不是七天来源质量观察，不自动恢复周期任务、不伪造时间、不将单轮结果外推为生产出口结论。

## 4. 状态及回退

C5-A（本地 D1 回归工具、远端 SQL/Time Travel、来源单轮复查）已有证据。C5 总阶段仍未完成，原生目标 Pages 绑定端到端验收、目标环境连接故障及七天真实来源质量门禁未完成；C6 不提前开始。回退仅撤销本切片测试脚本和文档，不变更生产 runtime、数据库、配置或发布版本。保留独立远端测试库及本地验收记录，后续受控清理需单独确认。
