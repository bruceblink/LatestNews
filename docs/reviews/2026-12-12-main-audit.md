# 2026-12-12 主线代码审查

## 审查范围

审查基线为 `c61a812`，远端 `origin/main` 与本地 `main` 一致。范围包括 Feed、来源采集、缓存回退、文章索引、远端响应入口、相关测试和 `DEVELOPMENT_PLAN.md`。SyncHub 功能不在本次核心审查范围内。

本文使用三种状态。

- 本地验收表示当前代码和本地测试服务已验证。
- 目标环境验收表示使用实际 Pages 构建产物和独立 D1、真实来源或实际桌面环境验证。
- 生产验收表示指定生产版本取得了部署、数据、平台或运行证据。

三种状态不能互相替代。

## 当前基线

- Node.js `24.24.0`，`@types/node` `24.19.5`，pnpm `12.21.0`。
- Vitest 123 个测试文件、698 个测试通过。
- lint、Node/Web/Electron 类型检查、Node 构建和 Pages 构建通过。
- `node:24.24.0-alpine` Docker 构建通过，构建阶段和运行阶段的 `better-sqlite3` 检查通过。
- 现有 `dde480e` 已完成时间值归一化、来源接口输入边界和新闻条目字段大小限制的第一轮修复。
- 真实来源仍有明确限制。FreeBuf 当前出口收到 WAF HTTP 405，掘金最近一次 30 条采样仅 2 条取得发布时间。两项都不能标记为来源质量通过。

## 发现的问题

### P0-1 Feed 查询边界和过滤语义不一致

`server/utils/source-feed-query.ts:5-17` 对字符串长度、数组数量、标题和描述长度没有上限。`server/api/v1/feeds/json.get.ts:18-49` 与 `server/api/v1/feeds/rss.get.ts:18-49` 在解析后直接进入来源批量采集。大量无效来源、栏目或类型值会先参与选择和错误构造。POST 批量接口已有 512 KiB 和 100 项限制，GET Feed 没有等价限制。

同一入口没有拒绝非法 `since` 和 `limit`。`createSourceFeedPayload` 会保留原始字符串，`shared/source-batch-response.ts:11-13` 再把无法解析的值静默转换为无过滤。调用方会得到 200 响应，但时间筛选没有执行。

**影响**：公开 Feed 可能放大解析和错误响应资源，调用方无法判断筛选是否生效。错误值还可能触发来源采集后才返回结果。

**验收要求**：在采集前拒绝超长字符串、超量数组、非法时间、非正整数和小数限制值。验证 JSON Feed、RSS Feed、POST batch 和单源接口使用相同的字段语义。

### P0-2 单源接口在参数校验前执行来源读取

`server/api/v1/sources/[id]/items.get.ts:61-80` 先调用 `readSource`，再解析 `since` 和 `limit`。非法参数仍可能触发缓存读取、最新采集、健康记录和缓存写入，然后才返回 400。

**影响**：无效请求可以消耗来源采集资源，也可能改变健康和缓存状态。错误请求没有在入口边界停止。

**验收要求**：所有查询值先完成规范化和校验，再解析来源 ID 和执行 `readSource`。测试 400 请求不会调用 `readSource`，也不会创建采集任务。

### P0-3 批量 Feed 对已有缓存不执行刷新

`server/utils/resolve-entire-sources.ts:51-68` 把所有已有缓存直接放入响应，只有完全没有缓存的来源才进入 `fetchMissing`。`server/api/v1/sources/batch.post.ts:48` 固定使用 `preferCached: true`，没有显式的最新读取选项。

**影响**：Feed 刷新和批量请求可能长期返回过期缓存。来源详情接口的最新读取和 Feed 批量读取具有不同语义，用户无法从刷新操作得到一致结果。

**验收要求**：明确批量读取的 `latest` 或刷新策略。普通读取可先返回缓存并后台更新，显式刷新必须触发有界采集。成功、超时、失败和旧缓存回退必须在 `status`、`partial` 和错误中一致表示。

### P0-4 缓存读取只检查 URL，没有重新验证条目结构

`server/database/cache-store.ts:524-563` 的 `get` 和 `getEntire` 只调用 `filterSafeNewsItemLinks`。合法 URL 但缺少标题、ID、日期或包含超长字段的旧缓存仍可直接返回。`resolve-source-response.ts` 和 `resolve-entire-sources.ts` 会把这类记录视为可用缓存并跳过采集。

**影响**：旧缓存或损坏缓存可以阻止新采集，并把不符合 `NewsItem` 约束的数据带入 Feed、RSS、文章索引和客户端快照。文章 journal 重放失败发生在缓存已经被标记可用之后。

**验收要求**：缓存读取入口使用共享条目规范化。无效条目从返回数据中移除，全部无效时按缓存缺失或降级处理。读取不直接改写旧库。结构错误、超长字段和损坏 JSON 都要有回归测试。

### P1-1 同一来源的不同缓存写入没有顺序保证

`server/database/cache-store.ts:150-173` 只合并相同 payload。不同 payload 的写入会并发执行。较早采集如果较晚完成，`ON CONFLICT` 会用旧 payload 覆盖较新的结果。`updated=max(cache.updated+1,excluded.updated)` 只能生成递增值，不能判断哪次采集是最新观察。

**影响**：缓存、journal、文章索引可能暂时或持续出现旧内容覆盖新内容。现有测试只覆盖不同来源的并发写入，没有覆盖同一来源的交错完成。

**验收要求**：同一缓存键按观察序列或显式版本串行提交。旧写入不能覆盖新写入，journal checkpoint 和文章索引必须与最终缓存 payload 对应。覆盖请求取消、重启和 D1 请求边界。

### P1-2 Feed 与文章索引使用不同的文章唯一语义

`shared/unified-feed.ts:154-190` 使用 `sourceId:item.id` 生成展示 ID，只按来源和标题排序，没有按规范 URL 去重。`server/database/article-index.ts` 使用规范 URL唯一约束，并把同一 URL 的多个来源合并到 `article_sources`。

**影响**：同一文章从多个来源返回时，Feed 可能重复显示，而历史索引只返回一篇。用户看到的条目数量、隐藏 URL、阅读状态和文章搜索结果可能不一致。

**验收要求**：明确 Feed 是展示来源副本还是文章唯一列表。若使用文章唯一列表，按规范 URL 合并来源并保持稳定排序。验证重复 URL、跟踪参数、移动域名和不同原始 ID。

### P1-3 Feed 历史合并后元数据没有同步

`src/routes/feed.tsx:423-433` 将被省略或空结果来源替换为历史 `stale-cache` 数据，但没有同步 `meta.partial`、`resolvedSourceCount`、`omittedSourceIds`、条目计数和错误列表。真实空来源也可能被历史内容替换。

**影响**：内容和状态提示可能不一致。用户可能看到历史文章，却看不到仍有来源失败，或者把当前空结果误认为旧缓存。

**验收要求**：只对明确省略或失败的来源恢复历史数据。恢复后重新计算来源状态和计数，保留当前错误。当前明确返回空结果时不能自动替换历史数据。

### P1-4 规范化函数仍会遍历无界的原始条目数组

`shared/news-item-schema.ts:69-117` 限制了最终保存条数和单字段大小，但会先遍历并解析整个适配器返回数组。异常来源返回大量条目时，CPU、内存和质量计数仍然无界。

**影响**：条目字段大小限制不能阻止大数组造成的资源消耗。

**验收要求**：在来源适配器输出入口增加原始条目数量或序列化字节预算。超过预算时停止解析并记录截断计数。保留最终有效条数上限和质量统计。

### P1-5 远端批量响应没有统一运行时校验

`src/services/source.service.ts:129-137` 的 `fetchRemoteSourceBatch` 直接返回 `myFetch<SourceBatchResponse>`。桌面远端路径和 `src/routes/feed.tsx` 随后直接访问 `data`、`meta` 和来源条目。现有 `src/services/news-reload-schema.ts` 只校验持久化快照，不校验实时远端响应。

**影响**：配置型远端 API 返回异常结构时，客户端可能抛出 TypeError，或把越界字段写入界面和本地快照。

**验收要求**：在远端和桌面桥接入口使用共享响应校验。异常响应按 502 或可解释的本地降级处理。测试缺字段、错误类型、超量数组、未知状态和错误条目。

### P1-6 文章搜索空数组可能绕过 400 并触发异常

`server/api/v1/articles/search.get.ts:10-29` 将 `q=[]` 转换为 `undefined`，随后调用 `parsed.data.q.trim()`。Zod 对空数组的解析结果是成功且字段缺失，因此该请求不会返回稳定的 400。

**影响**：畸形查询可能返回 500 或依赖框架的异常映射。

**验收要求**：查询数组最多接受一个非空字符串，空数组、重复数组、超长字符串和空白字符串都返回 400。加入直接 HTTP 回归测试。

### P1-7 批量文章写入的更新统计不准确

`server/database/article-index.ts:341-449` 在同一快照内按规范 URL 去重后使用 `valid.length - inserted` 计算 `updated`。同一快照包含两个相同规范 URL 且数据库原来没有该 URL 时，实际写入一篇新文章，但统计会报告一篇新增和一篇更新。

**影响**：健康指标、维护结果和性能报告中的新增/更新数量不可信。文章数据本身仍按规范 URL 保持唯一。

**验收要求**：更新统计使用去重后的数量。加入同一快照重复规范 URL、已有文章重复更新和多个来源映射测试，分别核对文章行数、来源映射和返回计数。

## 已确认的正确性基础

- SourceEngine 已具备来源并发上限、排队上限、超时、请求合并和取消传播的实现与测试。
- `dde480e` 已统一秒、毫秒和带时区时间值，并在显式 `since` 查询中排除未知时间条目。
- 来源批量 POST、洞察 POST 和新闻条目字段已具备第一轮请求体、数组、URL、文本和日期边界。
- ArticleIndex 已具备持久 journal、FTS 审核证据、分批维护、维护任务锁保护和缓存可读的降级路径。
- 本地 Node SQLite、Pages 构建产物和 Docker Node 24 镜像已有较完整的回归证据。

这些基础不能替代目标 D1、真实来源、真实远端响应和实际桌面环境验收。

## 本轮验证

已执行以下检查。

- `fnm exec --using 24.24.0 pnpm install --frozen-lockfile`
- `fnm exec --using 24.24.0 pnpm lint:check`
- `fnm exec --using 24.24.0 pnpm typecheck`
- `fnm exec --using 24.24.0 pnpm typecheck:electron`
- `fnm exec --using 24.24.0 pnpm test --run`
- `fnm exec --using 24.24.0 pnpm build`
- `fnm exec --using 24.24.0 pnpm build:pages`
- `docker build --progress=plain -t latestnews:node24-validation .`
- 四份 GitHub Actions YAML 文件解析

结果为 123 个测试文件、698 个测试通过。构建仍有两个图标下载 404、Vite native config 提示和本地 D1 缓存提示。Pages 脚本最终验证通过。未执行真实生产 D1、真实上游七天观察、真实远端异常响应和实机安装验收。
