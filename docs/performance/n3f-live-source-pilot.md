# N3-F：真实来源预检与 Hacker News 时间字段修复（2026-11-29）

开发基线 `530f39428ea95b2506d8eae173aa988e4c2f793b`，正式版本 v0.9.1 不变。隔离 Linux x64、Node 22.23.4 / pnpm 12.21.0。实际构建 Node/Nitro，临时 HOME、独立 SQLite、回环端口，无生产配置/凭据；对选定公开来源执行一次冷采集。只保存聚合指标，不保存文章正文、凭据或原始异常。此预检不是七天观察，不代表生产出口、长期可用率或延迟 SLO。

## 真实上游预检

| 默认服务端来源 | HTTP | 返回状态 | 条目 | 有时间字段 | 单次耗时 ms |
| --- | ---: | --- | ---: | ---: | ---: |
| FreeBuf RSS | 405 | 请求失败 | 0 | 0 | 1071.0 |
| 掘金 JSON | 200 | success | 30 | 0 | 1897.6 |
| Hacker News JSON | 200 | success | 30 | 0 | 300.5 |
| IT之家 HTML | 200 | success | 30 | 30 | 1715.4 |

来源健康 3 healthy / 1 failing / 56 idle，cache/index ok，pending/untracked=0。FreeBuf 当前公开 RSS URL 的独立 GET 也返回 405；不能仅凭此断定所有地区或 Pages 出口失败，不绕过访问限制，不自动替换未验证源站。掘金返回字段包含 ctime/mtime，本次抽查前 3 条皆为 0；不使用伪造发布时间。

HN Algolia front_page API 实际返回 30 条，全部提供 created_at_i 和 created_at。旧服务端转换未保留时间。HN HTML 也提供 age title；两条实际观察的 discussion ID 50682659/50681616 与官方 Firebase item API UTC 时间分别一致（2026-11-28T22:12:15Z、2026-11-28T20:19:37Z）。内置可信 HTML 插件同样漏掉该字段。另发现 source-quality sampler 将未来时间夹为 0ms 新鲜度，可能误判。

## 修改

- 默认 HN JSON adapter 保留有效的 Unix 秒级 created_at_i，缺失/无效时使用合法 created_at，统一 UTC 毫秒；无可用值则不填。语义为 HN 讨论提交时间，而非外链原文发布时间。保留 ID、讨论 URL、标题和分数。
- 可信 HTML plugin 从紧邻的 subtext row 中匹配同一个 discussion ID 的 age title，仅接受已核对的 UTC 秒级格式。无效日期、其他条目的时间、相对年龄不作为发布时间。内置包 manifest/catalog 版本由 0.1.0 升至 0.1.1；权限及 source ID 不变，不发布独立插件或应用版本。既有桌面 profile 的已安装插件由原 seeder 保留，未自动升级；新版包供新 profile 或显式升级使用。
- 采样工具复用 articleTimestamp，排除非法、零值、负值、无时区时钟及未来时间；没有可用时间时省略新鲜度，不声称 0ms。watchlist 标识默认 HN JSON 服务端 adapter，并明确可选 HTML 插件。原有历史报告不重写。
- 三项新增回归用例在修复前真实失败，修复后通过；另新增全无有效时间的采样测试。插件 fixture 同步，验证真实 manifest/fixture 包。无生产 schema、权限、并发、更新策略或依赖改变。

## 验收

修复后的实际 Node 构建再次冷采集 HN：HTTP 200/success，30/30 条有时间字段，425.8ms，索引状态 ok、pending/untracked=0。两次不同时间上游数据只对照时间字段保留，不计算性能改善比例。HTML 插件修复通过固定回归及 package fixture，而不是本轮在线插件生产验收。

120 个 Vitest 文件 679/679（新增 4）；lint、Node/Web/Electron typecheck；Node/Pages build；实际 Node host 8 项 smoke；实际 Node/Electron utility-process 插件包 RSS/JSON 输出一致；实际 Pages 构建 + Miniflare/workerd D1 17 检查点通过（本地兼容日期 2026-08-06）。无 Docker/Podman，不执行镜像运行。

原始聚合结果：[n3f-live-source-pilot-2026-11-29.json](n3f-live-source-pilot-2026-11-29.json)。

复现：`LATESTNEWS_SKIP_FAVICON_FETCH=true pnpm build`；在独立临时工作目录/ HOME 用清洁 env 启动构建产物，HOST/NITRO_HOST=127.0.0.1、独立端口、ENABLE_CACHE=true、INIT_TABLE=true。不配置同步、外部插件或生产 DB。每个选定来源一次 GET /api/v1/sources/:id/items?latest=true&limit=30，记录 HTTP、状态、itemCount、有 pubDate 数及耗时；等待正常后台补写并查询部署健康，SIGTERM 退出。可复用 `pnpm source-quality:sample --origin http://127.0.0.1:<port> --source freebuf,juejin,hackernews,ithome --samples 1` 生成标准采样记录；不要使用同一缓存作为冷采集对照。公开生产采样仍按最短 15 分钟、至少七天及每源 96 条有效样本的既定门槛，不自动创建任务。

## 剩余条件

FreeBuf 访问边界、掘金无发布时间、目标 Pages 的真实采集和取消、真实 Docker 及七天质量观察仍待验收。N4-P4 需要明确授权的独立远端 D1 绑定、兼容日期、备份/回滚和读取/写入费用预算。当前本地 D1 smoke 不等于远端 D1 规模与成本验收。未修改生产数据、部署、调度、Release 或延后的 SyncHub 功能。
