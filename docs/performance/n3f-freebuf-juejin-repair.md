# N3-F FreeBuf 访问故障与掘金发布时间修复

2026-11-29；基线 ff6e518。先前 N3-F 实测发现 FreeBuf 405、掘金 30 条中 0 条保留发布时间。用户随后明确反馈其浏览器可访问 FreeBuf；这只能证明该浏览器的访问路径正常，不证明部署出口能读取订阅。

## FreeBuf：访问路径与解析是两个问题

在同一个隔离 Linux 环境进行有界只读诊断，未使用账户 Cookie、代理、TLS 验证关闭或访问挑战求解：

| 请求 | 结果 |
| --- | --- |
| 官方 /rss、旧 /feed、首页、公开分类 API | HTTP 405，HTML 而非数据 |
| Node 原生 HTTPS 请求 /rss | HTTP 405，HTML |
| 独立 Chromium 正常导航首页、/rss | 均 HTTP 405，HTML，页面标题 405 |
| 实际 Node 构建单源 API | HTTP 405，未取得文章 |

响应头 Server=Tengine，Cookie 名称 acw_tc，拒绝页包含 WAF/aliyun 字样。此为访问拦截的证据，但不能断定 IP、速率、TLS 或其他规则中哪项触发。公开 [RSSHub #22027](https://github.com/DIYgod/RSSHub/issues/22027) 记录相似的 WAF 405；不采用其挑战求解方式。更换解析器、User-Agent 或原生 HTTP 库没有被证明能解除当前限制。

修复能独立验证的采集缺陷：

- 保留 FreeBuf 官方 /rss、来源 ID 及现有 URL hash ID；服务端明确接受 RSS/Atom 文档，使用有界 fetch，不重试访问拒绝，不自动跨站或跟随未知重定向。
- 统一服务端与可信插件的 Feed 解析。XML 验证，拒绝 DTD、HTML 拒绝页、空 Feed 和非 FreeBuf 链接；最多 30 个不同条目。
- SDK 识别 Atom alternate 链接而非 self/enclosure，优先 published/pubDate 而非 updated；仅有 updated 时维持原有兼容语义。有效时间统一 UTC 毫秒。
- 405 继续进入既有健康失败和 stale-cache 降级；不写空的成功快照，不伪造新闻，不覆盖上次可用数据。没有缓存时如实返回错误。
- 内置插件 0.1.1，原权限不变；不会自动覆盖已安装插件。

**真实 FreeBuf 抓取仍未恢复。** 当前没有验证成功的备用官方入口。后续需要由发布方允许目标采集出口，或使用发布方批准的订阅地址；若有这样的地址，可以使用现有 Node 配置型 RSS（见 docs/deployment.md 的精确 HTTPS 主机白名单、DNS 检查与受限传输）。不能把另一个站点的数据或历史缓存记为 FreeBuf 新鲜数据。实际生产 Pages 出口是否同样受限仍未验证。

## 掘金：保留热榜并有限补全发布时间

实际 rank API 返回 50 条，其中全部 ctime/mtime 为 0。公开文章 detail API 返回 err_no=2；两篇公开文章页返回 HTTP 200，canonical 与文章 ID 一致，头部 BlogPosting JSON-LD 的 mainEntityOfPage 及正文 Article data-entry-id 一致，datePublished 与页面真实字段相符。

优先使用有效 rank ctime，否则在 1.8 秒预算内、每轮最多 8 个、最多 2 并发的公开文章页请求补全前 30 个热榜条目。严格匹配 canonical、BlogPosting/Article 实体或文章 wrapper ID；拒绝无时区、未来时间和互相冲突的时间。不使用 mtime、采集时间、ID 推算日期。详情失败仍返回热榜；取消保持原语义。Node 仅缓存已验证的标量时间，最多 512 个、24 小时，不跨请求共享 Promise；重启/不同 isolate 不能保证复用。可信插件 0.1.1 新增同一发布者的 https://juejin.cn GET 权限，仍受宿主请求/字节/时间限制，不自动升级现有安装。插件有独立的可选详情等待预算；宿主完成收集时取消剩余请求。

修复前 30/30 返回、0 有时间；第一次候选错误假定 datePublished 位于普通 head meta 且单页等待不足，仍为 0/30，保留失败证据。核对真实 DOM 和响应时延后修正：实际 Node 单源 API HTTP 200/success，30 条，2 条有真实时间，3368.1 ms；索引健康且待补写为 0。其余未验证时间不填，不宣称 30 条全部补齐。单轮时延不能作为生产 SLO。

## 回归与边界

121 文件、691/691 Vitest（新增 12），lint、Node/Web/Electron typecheck、Node/Pages 构建、Node 实际 host API 8 项、Electron/Node 宿主一致性、隔离 D1 17 个检查点通过。测试覆盖真实结构的匹配、Atom 发布字段/alternate link、拒绝错误文档及 405 缓存保留、并发和请求数量上限、时间缓存、取消及错误降级。插件 manifest、fixture 和 bundle 校验通过。

本轮不更改生产数据库、部署配置或 Release。N3-F 真实 FreeBuf 访问、掘金完整时间覆盖、七天质量观察及 N4-P4 目标 D1 仍待独立验收。不存在已验证的生产访问恢复结论。
