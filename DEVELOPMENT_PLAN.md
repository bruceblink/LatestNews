# LatestNews 主线开发计划

更新于 2026-12-18。审查基线为 `c61a812`，最近已验收代码主线为 `2dde1296982225d3515c74cf15364357b23b7653`；C1–C4、C5-A、本地 C5-B 恢复验收及 C5-C 质量门禁工具已合并。2026-12-13 按用户最新指令，远端 Cloudflare D1 环境不再作为开发、验收合并或进入后续开发阶段的阻塞项，本地 D1 回归通过即可；远端未验收项保留为条件性运维验证。桌面端按用户最新指令以编译成功和既有自动化回归为当前门禁，实机安装、升级、卸载及逐平台安装包提取不阻塞开发或发布准备。正式发布基线为 v0.9.3 / `c0f965d1030b9418b1fc93c8d0e348839ae72ecb`，与开发主线分开记录。本文件第 1 节、第 2 节和 2.10 当前路线是执行依据；第 2.1–2.9 和第 3–10 节保留已完成工作的历史、验收方法和约束，旧顺序或状态与当前路线冲突时以后者为准。证据见[2026-12-12 主线代码审查](docs/reviews/2026-12-12-main-audit.md)、[2026-11-26 主线复审](docs/reviews/2026-11-26-main-audit.md)及[前次代码审查](docs/reviews/2026-11-25-main-audit.md)。

## 1. 当前交付与审查

LatestNews 的主线是来源发现、关注、阅读、保存和回看。Web/PWA 与 Electron 共用 UI 及阅读状态。下一阶段由功能扩展转向正确性、可运维性和真实环境验收，不重复建设已实现的文章索引、事件注册表或档案界面。保留已批准的 Dashboard、导航、PWA 与桌面更新机制。

### 1.1 当前基线

| 范围 | 开发/验收状态 | 剩余条件 |
| --- | --- | --- |
| 发布 | [v0.9.3](https://github.com/bruceblink/LatestNews/releases/tag/v0.9.3) 已正式发布；远端标签指向 `c0f965d1030b9418b1fc93c8d0e348839ae72ecb` | 原构建与发布恢复门禁通过，18 项资产和不可变状态核对通过；独立重新下载、实机安装升级及生产部署另验。见 [Release 验收记录](docs/release-recovery.md#v093-recovery-completed) |
| 开发 | 已验收代码基线 `2dde1296982225d3515c74cf15364357b23b7653`，源码版本字段 0.9.3；Node 24.24.0、`@types/node` 24.19.5、pnpm 12.21.0，React 18.3.1 | C1–C4、C5-A、本地 C5-B、C5-C 质量工具及 C6 本地包装检查已合并；发布后 PR #68/#69/#70/#71/#72/#73/#74/#75/#76/#77/#78/#79/#80/#81/#82/#83/#84/#85/#86/#87/#88/#89 已合并；PR #89 合并前及 main push Electron desktop 与 Playwright E2E CI 均成功；保留未发布的 v0.9.2 Tag |
| 回归 | C4 主线 CI 成功；C5-A 128 文件、738 项测试；安全来源替换 128 文件、744 项测试、lint、Node/Web/Electron 类型检查和 Node/Pages 构建通过 | 本地 D1 功能回归与实际 Pages 恢复演练已通过；远端 D1 验收延期且不阻塞主线，七天来源质量、实机与正式发布仍分别记录 |
| N3/N5 采集 | N3-E 输入安全、本地可信插件/来源/宿主、SourceEngine/FetchScheduler 已实现；A15 固定清单响应边界已加固；`dde480e` 完成时间筛选、来源 API 输入边界和条目字段限制第一轮修复；`90b8cd8` 完成 C1 Feed 与来源接口边界；`2c64793` 完成 C2 缓存读取、刷新和写入顺序；`3a50087` 完成 C3 Feed 与文章索引一致性 | 真实来源质量、目标宿主、D1 缓存读写和进程重启仍待验收 |
| N4 数据与事件 | A01–A05 本地回归已通过；持久 journal、原子 FTS 恢复、人工事件审批/别名已实现；#33 100,010 键三轮 7.208→4.222 s | A10/A11、持续写入及旧库迁移按本地回归推进；远端 D1 为条件性运维验证，自动事件归属保持禁用 |
| N4 性能与质量 | 72,000 全 API、45,000 回环 HTTP；Web/Electron 各 5 冷/5 暖启动；独立质量复核工具与候选集已就绪 | Web/Electron 各 1800 秒隔离长测通过；真实上游、双人复核和保留集确认仍待验；RRF 仍禁用 |
| Web/PWA/Electron | /archive 历史检索、事件详情及阅读操作已接入，本地专项通过；生产 Pages 已使用 `pnpm build:pages` 部署 | 目标部署检索、实机安装/升级/卸载、长测；桌面 local 模式不声称有服务端历史 |
| N2 / SyncHub | A07、A12、A14 保留历史记录；v2 CAS/tombstone 参考模型未启用 | 按用户要求长期冻结，不进入当前核心路线。恢复开发前需要新的明确授权和真实服务接口约定 |

### 1.2 状态定义与优先级

- 已实现：功能代码合并。 本地验收通过：规定的可复现测试通过。 生产验收通过：指定部署/发布版本具备实测证据。三者分别记录，不互相替代。
- P0：下一轮版本交付或扩展前优先修复或明确隔离的数据、安全风险；P1：可靠性、核心产品闭环及关键验收；P2：条件性优化、扩展。P0 不表示已发生生产事故。
- A01–A06、A08 的本地修复已合并，生产迁移/实机另列。A07 未关闭。新增 A09–A13 已隔离复现，A14/A15 为静态风险，详见[本轮复审](docs/reviews/2026-11-26-main-audit.md)。

### 1.3 版本治理（2026-12-15）

[正式 Release 规范](docs/release.md)为唯一发布操作依据；本计划只记录准入条件与事实状态。开发提交、版本准备提交、正式 Tag、不可变 GitHub Release、镜像签名和生产验收分别记录。正式版本为 v0.9.3 / `c0f965d1030b9418b1fc93c8d0e348839ae72ecb`；发布恢复成功，保留未发布的 v0.9.2 Tag。PR #68/#69/#70/#71/#72/#73/#74/#75/#76/#77/#78/#79/#80/#81/#82 在发布后合并，不追记为 v0.9.3 已发布内容。不得重发 v0.9.3 或移动历史 Tag。未来准备 PR 同步 README、CHANGELOG、开发计划和部署手册以及版本字段；合并后仅在目标 SHA 的 main push CI 全部成功时创建 Tag。记录 CI run ID、签名验证结果、镜像 digest、Release ID 与资产校验结果。目标环境未验证的内容保留限制。

发布证据见 [v0.9.3 恢复验收](docs/release-recovery.md#v093-recovery-completed)。当前继续 C5/C6 独立本地切片，保留七天实际来源观测、双人盲审和实机未验收状态，不启用自动事件归属或 RRF。

## 2. 后续执行路线（当前）

| 顺序 | 切片 | 优先级 | 目标 / 依赖 |
| --- | --- | --- | --- |
| 1 | C1：Feed 与来源接口边界 | P0 | `90b8cd8` 已完成；Feed selector、标题/描述、时间和数量边界已统一；单源接口在读取前校验；article search 空数组拒绝；124 个测试文件、706 项测试、lint、类型检查和 Node/Pages 构建通过 |
| 2 | C2：缓存读取、刷新和写入顺序 | P0 | `2c64793` 已完成；缓存读取使用共享条目字段映射，损坏或全部无效的快照按缺失处理；普通批量读取后台更新过期缓存，显式刷新触发有界采集并保留旧缓存；同一来源写入按观察顺序串行提交；124 个测试文件、710 项测试、lint、类型检查和 Node/Pages 构建通过 |
| 3 | C3：Feed 与文章索引一致性 | P1 | `3a50087` 已完成；Feed 和 JSON/RSS 导出按规范 URL 聚合多个来源，历史恢复同步计数和来源状态，文章批量写入统计按唯一 URL计算，阅读状态使用规范 URL；125 个测试文件、716 项测试、lint、类型检查、Node/Pages 构建和 Feed resilience E2E 通过 |
| 4 | C4：原始条目资源上限和远端响应校验 | P1 | PR #54 已合并至 `8b45c17`；Playwright E2E 和 Electron desktop 远端工作流均成功，进入 C5。原始条目最多检查 1000 项，远端响应流最多 25 MiB，统一校验 Feed、来源与桌面桥接响应 |
| 5 | C5：目标 D1 与真实来源验收 | P1 | C5-A 本地 Pages 产物、远端独立 D1 REST SQL 与 Time Travel 验证完成；FreeBuf 已按用户要求从候选来源目录移除，替换为安全客与嘶吼；历史 C5-A 观测保留。C5-B 本地实际 Pages 构建产物、独立 D1 模拟、认证重启、journal/FTS 修复与独立快照恢复已验收（PR #63）；远端二次部署应用级持久化及原生恢复延期、不阻塞主线。C5-C 来源质量工具已合并；七天公网观察须另行授权，不阻塞本地开发。见[交接记录](docs/performance/c5-native-pages-handoff-20261213.md) |
| 6 | C6：独立质量和桌面编译验收 | P1 | 桌面编译与既有自动化回归为门禁；本地 Linux amd64 候选 deb 内容验收通过（PR #65），实机安装升级卸载与包提取改为可选证据；冻结候选双人盲审仅作为启用自动归属/RRF 的门禁；正式发布 Web/Docker 和资产完整性规则保持不变 |
| 冻结 | N2 / SyncHub、Embedding/ANN、外部向量服务和非受信插件扩展 | 条件性 | 按用户要求不进入当前核心路线。恢复前需要新的授权、服务接口约定和独立回退方案 |

2026-12-12 调整：N3-G1、N4-P1、N3-G2、N4-P2、N4-P3 和 N4-R 保留为已完成历史记录，不再列为当前开发顺序。当前顺序改为 C1 → C2 → C3 → C4，再进入目标 D1、真实来源、独立质量和实机验收。SyncHub 长期冻结，不新增同步能力，不接触真实服务。独立切片不混入同一个 PR。除非另有指令，所有 PR 采用 Rebase and merge；合并后确认主线已包含变更，再删除对应已合并开发分支，不删除主线代码，不改写已有主线历史。2.1–2.9 保留既有切片详细验收与交付规则；2.10 记录本次代码审查后的当前准入条件。

2026-11-28 主线同步：v0.9.1 已发布。发布后主线完成 Unix 秒级时间解析和来源更新时间回退，修复洞察时间分布无数据的问题；Toast 已统一使用全局表面、边框、阴影、状态色和焦点令牌；Pages 构建入口已切换到 `pnpm build:pages`；全局表单控件、原生选择框和滚动条声明已补齐。生产部署 `2bdbb5b1-e459-4f68-81ad-8b6acfd28f5b` 已通过。静态 UI 审计剩余两个语义拖拽/对话框关闭按钮提示和 `.scrollbar-hidden` 几何例外，当时不作为主线代码缺陷。N5-A15 已完成本地边界测试，真实上游和目标宿主仍按条件性验收处理。当时没有新的、已授权且不依赖外部环境的代码切片。2026-12-12 的 C1–C6 路线以本次代码审查为准，SyncHub 继续长期冻结。

### 2.1 N3-E：统一条目输入安全边界

目标：修复 A06。明确新闻 URL/mobileUrl 的允许协议、凭据、长度与无效格式规则；统一传统来源、配置来源、可信插件、API 返回和旧缓存渲染边界。外链 HTTP/HTTPS 兼容与图片 HTTPS 策略分别处理。不把可信 JS 进程隔离描述为任意第三方代码安全沙箱。

验收：恶意/非 HTTP(S)、带凭据、畸形 URL、合法 URL、旧缓存、图片失败以及来源输出质量计数。验证 Web/Electron 阅读与导出行为；非法条目不进入新历史索引，旧数据不因读取自动删除。先进行安全测试，再确定具体过滤/迁移策略。

2026-11-25 N3-E 已完成 A06 修复。新增共享 URL 策略及 NewsLink，传统/配置/插件、SQLite/D1 缓存和历史索引、Electron JSON 缓存、Feed/洞察/导出与阅读导航共用边界。主 URL 非法拒绝，非法可选移动 URL 回退主 URL，旧历史记录保留且禁止跳转；读旧库不重写，不改变 schema 或合法身份。98 个 Vitest 文件 529 项通过（+10），lint、三端 typecheck、Node/Pages/Electron 构建、Web 阅读流程 2 项与图片失败 1 项、Electron 阅读流程 2 项通过；实际 Pages 构建产物的隔离 D1 URL 用例及原回归通过。详情及限制见[新闻 URL 边界验收](docs/performance/news-url-boundary.md)。生产数据、配置和发布不变；N4-L1 为下一切片。

### 2.2 N4-L1：文章身份、时间和原子写入

目标：修复 A01/A02/A04。将规范 URL 的真实等价关系作为最终判定，哈希不得成为唯一相等依据；新身份使用碰撞安全方案。旧 articleKey/eventId、来源原始 ID 与外部历史链接不重算、不丢失；升级方案先验证兼容与回退。原子 upsert/来源映射处理并发、取消、部分失败及同源 ID 变化。统一索引时间为 UTC 毫秒或 NULL；保留原始 payload，明确未知时间在 since 查询中是否包含，禁止 SQLite 混合类型比较。时间/URL 规则迁移须使用确定性测试。

验收：A01 两不同 URL 同时存在；同一 URL 两来源并发保留两条映射，重复写入幂等；旧 articleKey/事件关联及 API 仍可读。覆盖秒/毫秒/ISO/非法/缺失/时区时间、相同时间排序。Node SQLite 和隔离 D1 在实际连接器上复验，失败不破坏旧缓存。先建立失败回归，再提交修复；不就地修改生产库。

2026-11-25：N4-L1 已实现规范 URL 原子 upsert 与来源关联、SHA-256 新 articleKey（实际 URL 决定身份，候选冲突使用独立 UUID）、历史主键/事件保留及 UTC 毫秒索引时间。SQLite immediate transaction 与 D1 batch 分别验证原子回滚。旧来源表唯一约束及时间值通过幂等迁移调整；原始 payload 保留，未知时间从显式 since 结果排除。全量 99 文件、537 项 Vitest，lint/Node-Web/Electron typecheck、Node/Pages 构建与隔离 D1 回归通过（包含原注册表及 URL 回归）。参见[文章身份与原子写入验收](docs/performance/news-article-identity.md)。目标库迁移需先备份、禁止旧写入器与新版本混跑，未执行生产写入。N4-L2 为下一阶段。

### 2.3 N4-L2：索引一致性、迁移及恢复

目标：修复 A03，完善缓存与文章/FTS 状态分离。检测重复、缺失、孤立及过期 FTS 记录，而非只比较 count。避免并发 rebuild 与增量写入竞争、读到半成品；有界分批重建和失败恢复。定义版本化 schema、迁移幂等、旧库升级、备份/恢复、INIT_TABLE true/false 的实际行为；禁用 DDL 初始化仍应按已有 schema 探测查询能力。设计持久补写/对账机制，索引失败时缓存仍可读，但不把 refreshed 当成索引完整。新增不含敏感数据的索引、事件、积压/恢复诊断。

验收：同数量但错误 FTS、增量更新失败、进程中断、重建时并发写/查、旧 schema 升级/重启、INIT_TABLE 两模式、缺失绑定与不可写环境。重复/缺失记录为零或明确降级，完整查询不返回重复 articleKey。验证 Node/Pages 的 SQL 能力、分批上限、回退/恢复。留存策略先报告数据增长和成本，未经批准不删除任何历史记录。

2026-11-25：N4-L2 已实现持久来源快照 journal/checkpoint、FTS 待修复队列、分批持久游标、同数量错误对账、修复时字面回退及独立部署索引健康状态；INIT_TABLE=false 探测已有 schema，旧库仍可用来源缓存。新增 SQLite 运维命令 articles:maintain。100 文件、545 项 Vitest、lint、三端类型检查、Node/Pages 构建及隔离 D1 故障/恢复回归通过；实际 SQLite 备份、迁移、恢复副本及修复命令验证通过。生产 D1 备份/恢复、扫描成本、积压容量和大库迁移仍待验证。journal 自身不可用时只保证最新未覆盖缓存快照可对账；不自动丢弃未处理队列。详见[索引一致性与恢复](docs/performance/news-article-recovery.md)。下一阶段 N4-M。

### 2.4 N4-M：持久事件治理与冲突语义

目标：修复 A05。明确区分展示聚类、候选事件、已注册身份和冲突状态。把用户 hiddenUrls、readUrls、source 选择、topicLimit 等展示参数与全局持久归属分开；设计可信的采集/受控协调入口。候选恰与已注册 ID 一致也不能声称已完成关联。保留旧 id/eventId 字段兼容，为历史查询提供可判断的身份状态；原成员与人工别名均保留，禁止静默自动合并。事件候选哈希碰撞、跨时间窗口与旧 ID 兼容纳入测试。

验收：A05 复现返回明确冲突/候选状态；用户不同过滤、不同到达顺序、并发协调不造成展示选项决定全局成员；兼容已注册历史详情、游标和人工别名。无索引时仍可返回洞察。N4-H 独立标注前不启用语义自动归属。

2026-11-25：N4-M 已实现展示聚类只读归属、五种 identityStatus、规范成员 SHA-256 候选 ID、显式人工归属 CLI 与原子审批记录；保留旧事件及人工别名，不启用自动归属。101 文件、551 项 Vitest、lint、三端类型检查、Node/Pages 构建与隔离 D1 事件回归通过。真实人工审核和生产 D1 运维路径待验证。详见[事件治理](docs/performance/news-event-governance.md)。

### 2.5 N4-N：端到端性能、容量与质量验收

目标：补足 N4-C 全 API 对照，覆盖新增历史查询和数据库增长，不在测量前修改并发默认值。

- 复用 performance:baseline、performance:http-collection、performance:article-index；用隔离 30 来源、相同构建/机器/缓存状态、回环上游与固定种子。先校准预热及状态验证，比较 4/6/8 并发，每档每场景至少 1000 请求，至少 3 次独立运行，区分队列/上游/规范化/索引/缓存/响应与后台写入。状态不一致的运行不得用于比较。
- 文章量 1k/10k/100k（测试数据），比较英文 FTS、中文字面、混合词、事件分页、索引重建和并发写入；记录 P50/P95/P99、错误率、内存、磁盘、数据增长、实际 D1 的行读写/费用（如有授权），不把本地 SQLite 时延外推到生产。
- 复用 Web waterfall 和 Electron lifecycle，固定冷暖启动 5 次及 30 分钟阅读/切页，验证 A08 关闭窗口记录上限。提出 SLO/容量门槛须注明环境和测量结果，由基线决定；无实测收益不调整生产配置。
- 补 N4-H 独立标签复核和未用于规则调整的保留集。按语言、来源、同实体不同事件、版本、安全公告及无答案检索分层，报告 TP/FP/FN、Precision/Recall、nDCG 与样本范围；争议标签保留审核理由。没有独立审核人员时保留 proposed 状态，明确质量验收阻塞，仅阻断自动归属/混合检索启用，不阻断安全修复或已明确能力的基础历史查询。

验收：可复现基线与对照报告，所有状态/结果校验通过，列出瓶颈、改动证据和回退条件。目标 D1 未授权或不可用时保持条件性，不宣称生产验收。

2026-11-25：N4-N 新增 1k/10k/100k 容量基准和原始聚合结果，回环调度 900 请求状态校验通过。全 API pilot 暴露 Node IPC 退出判定问题，改为等待 close；修复后仍有 30 来源冷缓存预热不符合完整响应预期，不纳入对照。100k 修复在 12 秒预算后仍 pending。552 项测试、lint、三端类型检查及 Node 构建通过。未调整生产并发；正式多轮压测、长测、独立标注仍未验收。详见[容量与性能 pilot](docs/performance/n4n-capacity-pilot.md)。基础历史产品闭环可继续，自动语义归属保持禁用。

2026-11-25（N4-N 校准）：修复同一 Cache 实例重复 journal replay、相同在途 payload 重复保存及基准波次跨后台补写；新增显式来源并发参数（默认仍为 8），等待 cache/checkpoint 一致且 journal/FTS 积压为零。4/6/8 各一轮、4 客户端、每场景 12 请求，8 个场景全部通过（288 请求，状态错配 0），记录响应与后台补写时延、完整吞吐。572 项 Vitest、lint、类型检查、Node/Pages 构建、本地 D1 16 检查点通过。详见 [API 校准](docs/performance/n4n-api-calibration.md)。不是正式三轮压测，不依据 pilot 改默认并发。

2026-11-25（N4-N FTS）：修复重建每页重复扫描虚表的问题。持久清理（每批最多 200 个 FTS rowid）、按文章主键重建（50 个 key）、补写及事务内一致性校验；repairing 保持字面回退，新写入进入 pending，旧游标重启清理，不修改源文章/事件。相同父提交和 12 秒预算：100,000+10 篇旧方案处理 5,300 key 后 pending，新方案两次完整 100,010 key、6.566/6.350 秒、最终一致性通过。574 Vitest、lint、类型检查、Node/Pages 构建、本地 D1 17 检查点通过。详见[FTS 容量恢复对照](docs/performance/n4n-fts-rebuild.md)。生产 D1 扫描费用、长时写入、正式多轮 API 和独立质量门槛仍单列。

2026-11-25（N4-N 正式 API 第一轮）：基准 formatVersion 3 新增仅隔离 Node 预加载器启用的阶段追踪；记录采集排队、插件执行、规范化、缓存读取/提交、索引排队/补写/修复及后台等待。4/6/8 各一轮、30 客户端、每场景 1,000 请求、8 场景共 24,000 请求，状态错配、API 错误、追踪校验失败均为 0。30 来源冷缓存 P95 2,998.992/3,014.456/3,068.616 ms；来源排队下降而插件执行耗时上升，不能由单轮判定最优并发。默认 8 不变。577 Vitest、lint、三端类型检查、Node/Pages 构建及隔离 D1 17 检查点通过。详见[正式 API 对照](docs/performance/n4n-api-formal.md)，仍需另两轮、真实上游/长测、独立标注与目标 D1。完整 API fixture 无网络权限，不能当作真实上游 RTT 测量。

2026-11-25（N4-N 回环 HTTP 千样本第一轮）：4/6/8 各 1,000 请求/场景、30 客户端、固定 seed 20261123，五类场景共 15,000 请求，全部符合预期；14,277 成功、297 个预期 HTTP 错误及 426 个预期取消，错配与未清空调度任务为零。分散来源 P95 随并发提高下降，单 Origin 约 261–263 ms，保持每 Origin 最大并发 2。组件数据与 24,000 个全 API 请求分开，不改变默认并发。见[正式 API 与回环 HTTP 对照](docs/performance/n4n-api-formal.md)。

2026-11-25（N4-N 三轮正式对照）：同一 Node 构建入口 SHA-256 7d69c441…；4/6/8 各三次独立运行、30 客户端，每场景 1,000 请求，全部 72,000 API 请求通过状态、HTTP 与阶段追踪门槛，重算全部响应样本 P50/P95/P99。另完成三轮回环组件共 45,000 请求（42,831 成功、891 预期错误、1,278 预期取消），零状态错配、零残留调度任务。30 来源冷缓存各档三轮 P95 中位数为 2,998.992/3,014.456/3,068.616 ms，保持默认 8，不认定插件资源竞争为已证实根因。测试报告与完整样本见[正式 API 对照](docs/performance/n4n-api-formal.md)。正式样本门槛关闭；生产 D1、真实上游、冷暖启动与 30 分钟运行、独立人工标注仍分别验收。

2026-11-25（N4-N 客户端启动）：新增 performance:client-runtime 隔离回环夹具和冷暖启动/阅读切页长测工具；Web/Electron 5 对冷暖启动均通过，首条报道可见中位数分别为 381.966/352.853、779.677/767.438 ms。20 秒阅读切页预检通过，不替代 1,800 秒正式长测。详见[客户端运行时验收](docs/performance/n4n-client-runtime.md)。无生产配置、运行时或发布修改；正式长测、真实源站、独立标注与目标 D1 仍单列。

2026-11-25（N4-N 独立质量复核）：新增 performance:quality-review，生成无既有答案/预测的双人审核包、校验 SHA-256 与完整性声明、保留争议并只评分共识；真实聚类整组/独立配对与 SQLite/字符/RRF 检索、分层/无答案指标，automaticAdmission=false。已有 73 篇/36 查询；冻结 [未审核候选保留集](test/fixtures/news-quality-holdout-candidate.json) 63 篇/22 查询，六渠道、16 中文/47 英文，精确 URL/标题/查询不重叠检查通过，但语义/事件重叠和未接触调参证明仍需独立人工审核。589 Vitest（新增 12）、lint、三端类型检查通过；旧 proposed 评分基线不变。详见[独立质量复核流程](docs/performance/n4n-quality-review.md)。未伪造人工评审或计算新候选预测，自动归属和混合检索继续禁用。

2026-11-25（P0 Pages 可用性）：生产 /insights 加载失败；部署健康和文章检索各 25 秒未响应，D1 直接 SQL 可用（71 缓存、818 文章、21 pending，身份迁移完成）。已分离 Pages 请求级 D1 cache 与后台 journal 维护，限制单请求补写并使用 30 篇集合批次、10 topic 批量身份解析；Node 路径保持原行为。592 Vitest、lint、三端类型检查、Node/Pages 构建、实际 Pages 隔离 D1 17 原检查点及生产规模积压专项通过；详见[Pages 热修复](docs/performance/pages-d1-availability-hotfix.md)。生产自动部署后的接口验收单列，不手工清理数据库，不发布版本。

2026-11-26（N4-N FTS 专项复验）：在已合并的有界重建基础上，三轮 100,010 key 本地 SQLite 完整对照均通过，50→200 键仅改变 SQLite build 页，恢复中位数 7.208→4.222 秒，事务数 2,504→1,004；保留完整原子校验及 D1 50 键。文件库 SIGKILL（提交前/后）、重开与跨连接交错写入通过；本地 Miniflare 221 篇 D1 connector 检查通过。593 Vitest、lint、三端类型检查通过。详见[专项复验](docs/performance/n4n-fts-recovery-profile.md)。生产 D1、长时间写入和最终审计锁占用仍未验收。

2026-11-26（N4-N 客户端长测）：首次 600 秒检查点 Web/Electron 监听器 802→2650 / 831→2550，直接 Chromium document visibilitychange 回归 6→18 确认 useMount 丢弃清理函数；主动终止基线。修复相对时间、搜索、滚动监听及 toast Timer 后，同工具双端各完整 1800 秒、120/120 轮、31 个采样通过，零跳过/异常，阅读历史四次核验均 30 条、API 503 降级恢复成功、退出进程归零。Web 新鲜 Feed 重载目录与 batch 零增量。监听器首末 833→482 / 862→358，RSS 前后窗口仍有温和增长，不声称所有泄漏均排除。657 Vitest、89 Chromium E2E、lint、三端类型检查及 Web/Electron 构建通过。详见[报告](docs/performance/n4n-client-endurance.md)。真实上游、独立人工质量、N4-P3 正式混合长测及目标 D1 保持开放。

### 2.6 N4-O：历史检索与事件详情

目标：让用户真正使用 N4-E/G/I/J 已交付的能力。新增历史文章检索入口（不替换 Ctrl/Cmd+K 的来源搜索），支持查询、来源、时间、明确的结果上限与空状态；事件详情支持规范/别名、分页、来源及时间、当前视图和历史成员的区分；复用收藏、稍后读、已读和外链。优先使用现有 TanStack Router/Query、共享 v1 类型及 Node Manifest；不增加独立前端框架。

验收：Web/PWA 和 Electron 远端可访问；Electron local/离线明确区分本地快照/JSON 缓存与服务端历史（不可用时不显示伪造结果），auto 不将 401/403/429 等正常错误当作离线回退。覆盖请求取消、快速切换查询、404/503、部分失败、分页无重复、旧 API、导航回退和 320/390/768/1024/1440 布局、浅深主题及键盘可达性。不得让新历史路由破坏现有阅读路径。

2026-11-25：N4-O 新增 /archive，保持来源搜索，复用 v1 历史检索、持久事件分页及阅读操作；区分远端/桌面本地与离线；保留别名、来源、时间与上限提示。557 项单测、三端 typecheck、lint、Node/Pages/Electron 构建通过；Web 专项及 Electron 回环验收通过。详见[新闻档案验收](docs/performance/news-archive-acceptance.md)。目标部署、未完成的性能/质量门槛不由 UI 测试替代。

### 2.7 N2-D、N3-F、N1-D 与 N5

N2-D：在 N2-C 基础上定义收藏/阅读记录删除、离线旧设备、清空历史、重试和账户/服务切换的同步语义。先与 SyncHub/认证服务对齐协议，再设计版本化 tombstone、保留期及旧客户端兼容；A07 成为回归，两个隔离客户端实测冲突和恢复。不可擅自修改外部服务/生产数据。

2026-11-25：N2-D 核实 SyncHub 44e8b37 只支持无条件覆盖 PUT，版本号无 CAS 语义。完成[删除协议参考模型](docs/performance/synchub-deletion-protocol.md)与六个专项测试（含 A07、清空、旧写、重试和账户隔离），未启用生产 v2，真实服务双客户端验收仍阻塞。

N3-F：沿用 N3-A/B/C/D。使用固定 RSS/JSON/HTML fixtures、真实代表来源和受控 HTTPS 验证目录/采集/缓存回退；取得指定 Pages 部署的 D1 并发、读写/重启、断开、游标刷新及健康诊断证据。七天公网来源质量观察按第 8 节执行，需先确认目标版本和恢复授权。停止把本地 smoke 与目标生产部署混为一谈。

2026-11-25：N3-F 完成[本地来源与真实宿主专项](docs/performance/n3f-source-host-acceptance.md)：84 个来源/宿主/统计测试、真实 Node 构建 8 项检查、Electron utility process 对照、Web 5 项及本地 D1 16 个检查点通过；Docker、目标 D1 和公网观察未执行。

N1-D：下一版本候选须通过 P0 与核心 P1，执行第 6 节发布前门槛。验证真实 Windows 安装/覆盖升级/卸载、托盘、异常恢复与 long-run；macOS/Linux 实机或明确未验收。当前矩阵 5 个桌面目标 + Web 包，macOS x64 是否恢复需单独决策；复算公开资产摘要、更新元数据、双架构镜像启动、迁移备份/恢复；评估固定 Docker 基础镜像版本/摘要。无新发布授权不创建标签、不发布、不调整分支保护。

2026-11-25：N1-D [桌面预检](docs/performance/n1d-desktop-delivery-precheck.md)：A08 关闭快照有界、10,000 次模拟循环、568 单测、32 发布守卫、14 未打包 Electron E2E、本地 Linux amd64 DEB 和更新元数据校验通过；解包正式程序 E2E 11 通过/1 失败/2 未执行（HTTP fixture 与 HTTPS 策略不兼容），原生最小化探针未通过。v0.9.0 的正式资产、SHA-256 和更新清单由 immutable Release 工作流核验；Windows 实机、macOS/Linux 原生安装和长时运行仍待验收。

N5：只有真实独立升级需求或维护者、插件协议和宿主稳定性证据满足后启动。跨节点数据读取、自动事件合并、Embedding/ANN 和付费检索服务保持条件性，N4-K 的实验代码不接入生产。

### 2.8 每个切片的交付规则

每个切片从最新 main 独立分支开发；先复现、再实现、再执行验收。记录基线、改动、实测/未测、兼容与回退；一次切片一次 PR，审阅后合并，再进入下一切片。生产变更、迁移清理和版本发布另行授权。PR 不得把 lint/单测/本地构建当作生产验收；远端检查按确切提交记录，未完成不得写成通过。

自有 HTTP API 继续使用 /api/v1。接口变更同步共享类型、Web/Electron、OpenAPI、Node Manifest 和文档；退役路径返回 404。所有质量阈值与样本边界注明来源和适用环境。不删除历史测试记录，不调整已有定时任务。

### 2.9 2026-11-26 新增切片与准入门槛

以下为待开发/待验收目标，不代表已经达标。新增阈值为本地候选准入规则，生产 SLO 需在指定部署上另定。保留旧接口、原始数据与已通过回归；失败时停止推广并回退至兼容版本，不恢复不安全行为。

#### N3-G1（P0）：公开诊断错误边界

- 输入：A09；审查 source-health、source-health-events、公共 health/diagnostics/node/federation 与 Electron 本地诊断的错误投影，含所有 legacy/plugin/configured 适配器。
- 实现：定义稳定错误分类与允许公开的有限长度文本；在进入内存、持久记录、API、日志前区分公开与内部错误，不依赖只对某一种 token 正则替换。兼容现有 v1 字段，不返回 raw exception、URL 查询、认证头、内部路径、堆栈、完整响应。
- 验收：合成凭据、带 query 的 URL、异常对象/嵌套 cause、超长消息、插件失败及失败日志；JSON、文本报告、节点清单、持久行均无合成秘密，公开状态与失败分类仍正确。旧事件的读取需安全投影；生产历史清理单独授权。回退只能保留安全的通用错误文本。

2026-11-26：N3-G1 新增共享错误分类及固定公开文本、健康事件写入/历史读取投影、采集 API 和 Electron 本地采集错误边界。606 Vitest（109 文件）、lint、三端类型检查、Node/Pages/Electron 构建及隔离 Pages/D1 smoke 通过；不重写历史生产记录，不改变 D1 绑定或同步协议。详见[专项报告](docs/performance/n3g1-public-error-boundary.md)。下一切片 N4-P1。

#### N2-D1（P0，延后）：SyncHub 连接及凭据边界

- 输入：A12；共享 URL 规范、Web 请求、Electron main 验证与 secure storage。
- 实现：统一 HTTPS origin-only 校验，HTTP 仅显式开发且 loopback；禁止带凭据/查询/片段的目标，禁止跨 origin 认证重定向。验证 HTTP 状态及业务 code=0/合法未初始化 404 NOT_FOUND；非 JSON、非成功业务码、超时/取消不得保存配置。Web/桌面统一期限与响应大小边界；不改变服务 v1 协议。
- 验收：mock + loopback HTTPS 正/反例，HTTP 公网目标在发请求前拒绝，错误业务码不更新配置，跨 origin 跳转不携带 key，已有合法配置继续可用；凭据不进入日志。旧 HTTP 配置提示重新验证，不静默迁移到未经确认的地址。

#### N4-P1（P0）：FTS 审核和就绪语义

- 输入：A10；区分轻量 capability probe、持久审核证据、恢复状态与查询结果。仅 phase=ready、队列空不足以证明完整性；旧库缺审核证据不能直接标为已验证。
- 实现：设计向后兼容的持久审核版本/代次与最近审核时间；审核失效、过期或失败时明确降级；在独立维护流程中执行完整审计并原子发布，保留 generation/cursor 防护。不能在每个 Pages 交互请求执行十万行审计；外部损坏在审核窗口内仍可能未发现，明确该边界。
- 验收：缺失、重复、孤立、过期内容、无审核证据的 legacy schema、跨进程重开、审核失败/中断和并发写入；发现异常时 LIKE 回退或明确 unavailable，禁止伪造 ready；恢复后完整审计、精确结果与 pending=0。对 100k 夹具测健康探测与 FTS 请求 P95、行扫描/语句数，证明未把全量审核移入热路径。保留旧 schema 和迁移回退说明。

2026-11-26：N4-P1 添加持久证据表及 24 小时有效期；完整审核与 ready 事务原子提交，Pages fast path 不全量扫描；A10、过期、失败与真实 SQLite SIGKILL 回归、实际 Pages/隔离 D1 4 组 smoke 通过。10 万篇健康/唯一命中 FTS 每请求分别 13/7 次 SQL prepare（基线 14/8）；详见[报告](docs/performance/n4p1-fts-audit.md)。N4-P3 持续写入和 N4-P4 目标 D1 未完成；下一切片 N3-G2。

#### N3-G2（P1）：请求级健康事件与观测

- 输入：A13；复用 request-d1.ts 已建立的 binding 捕获，不再让 Pages 的持久事件依赖 mutable global 或跨请求 promise。
- 实现：显式传递请求持久化上下文与 waitUntil 所有权；singleflight 共享采集事件不得重复记账，取消/异常时保留定义好的记录语义。Node 可保留进程级实例。明确公开内存摘要是实例/窗口，若读取持久数据则注明覆盖范围、时间和版本；勿把 20 条近期事件当七天完整统计。
- 验收：双绑定隔离、请求结束/取消、同源并发、冷启动及重启、持久化故障不阻塞主采集；实际 Pages 产物 + Miniflare/workerd 并发测试；健康 JSON/文本与旧 API 兼容，A09 不回归。

2026-11-26：N3-G2 移除 mutable global D1 binding；请求级 binding/初始化及 waitUntil，单次实际采集一次事件。实际 workerd 验证跨请求 AbortController 失败后改为 Pages 请求内去重和队列、同步网络 admission 租约；Node 仍进程级去重。健康摘要标注实例范围。112 文件 623 项、lint/三端 typecheck、Node/Pages 构建、隔离 D1 6 个新检查点及既有回归通过；见[专项报告](docs/performance/n3g2-request-source-health.md)。目标 D1 与真实上游未验，下一切片 N4-P2。

#### N4-P2（P1）：独立有界维护与积压治理

- 输入：A11。以持久 journal 为事实，不以请求数或单实例 replayTail 作为全局完成条件。
- 实现：设计独立有界维护入口与租约/幂等工作语义，优先利用已有维护 CLI、受控刷新与实际运行环境；兼容 Node 和 D1，禁止新增未授权公开写接口。每轮限制处理量、耗时、并发和重试；记录 pending 数量、最老年龄、重试次数、成功/失败与剩余量，处理毒消息而不静默丢弃。跨请求重复处理必须安全；不承诺 exactly-once。缓存命中和索引状态分开报告。
- 验收：三轮 30 来源写入夹具、一次批量保存后无后续 UI 请求、重启/超时/取消、积压混合重试、同时新写和维护；有限输入结束后队列可收敛至 0，持续输入下观察积压与处理速率；无重复、丢失或旧内容覆盖，无前台请求等待全量修复。D1 先在实际 Pages 构建的隔离环境完成，生产调度另行授权。

2026-11-26：N4-P2 新增持久租约、分片进度、退避和受控维护 API/CLI drain；默认 5、最多 20 个分片，每分片最多 30 条，软预算 5 秒（不能抢占原子 DB 操作/全量审核）。113 文件 631 项、lint/三端类型检查、Pages 构建、实际 Pages 隔离 D1 新增 5 个检查点及 33 个既有回归通过。三轮各 30 来源与有限积压收敛通过；持续吞吐、锁成本及 30 分钟混合负载仍留 P3。详见[报告](docs/performance/n4p2-bounded-maintenance.md)。

#### N4-P3（P1）：在线写入与最终审核成本

- 输入：#33 三轮 100,010 键对照，SQLite 重建页 50→200、耗时中位数 7.208→4.222 秒；单页事务 P95 增长且最终审核约 600–770 ms。D1 仍为 50，不外推。
- 实验：同一提交、SQLite 配置、夹具和预热策略下比较 50/200；1k/10k/100k，至少三轮；独立连接持续读/写并测真实锁等待，记录写入端到端 P50/P95/P99、错误与重试、event-loop delay、verify 最大事务时间、RSS、队列年龄与恢复总时长。加入 30 分钟混合负载；负载速率由无修复对照校准，不使用无限请求当正常流量。
- 准入：零一致性差错、停止输入后可收敛、无未解释写入失败；初步候选规则为恢复中位数优于 50 页、正常负载写入 P95 不劣于同负载 50 页超过 20%，P99/最大审核暂停明确记录并根据实测设预算。超过候选规则则缩小页、控制每轮工作量或优化审计 SQL；不通过删除全量校验/放宽事务安全来达标。未测不能宣称生产 SLO。

2026-11-26：N4-P3 基于独立 SQLite 文件的三个进程/连接，真实 Cache.set、ArticleIndex.search、Cache.runArticleMaintenance。无重建校准发现逐条 FTS 更新造成竞争；仅将 leased SQLite journal 分片复用集合式 SQL。27 轮 1k/10k/100k、50/100/200 对照（固定 1 快照/s、2 检索/s），最终一致性均通过；100k 在线 100 键相对 50 键恢复中位数 35.422→21.825 秒、写 P95 243.937→237.982ms，三轮无跳过；200 键有两次写跳过与 3.48s 尾延迟。因此在线默认 100，直接 rebuild 200、D1 build/pending 50 不变。不宣称生产 SLO；详见[报告](docs/performance/n4p3-online-load.md)。90 秒重复重建诊断仅完成 45/90 写、77/180 读，最终一致但吞吐未达标，事件循环约 13.5s 停顿原因待查；正式 1800 秒混合负载门槛保持开放，脚本和复现命令已提供；目标 D1 与真实来源另验。最终代码 637/637 Vitest、lint/三端类型检查、Node/Pages/Electron 构建及六组隔离 D1 smoke 通过。

2026-11-26：N4-P3 后续新增慢 SQL 墙钟/进程 CPU、独立宿主心跳和 PSI、临时 DELETE/WAL 对照与文件结果交接。90 秒 DELETE/WAL 各完整通过一轮；正式 1800 秒实际执行后子进程退出 0 但父进程未收到结果，且有维护不可用告警，不能确认吞吐或最终一致性。结果改为独立目录原子文件发布，7200 样本交接及真实多进程验证通过。修复后 90 秒 DELETE 完成 89/90 写、178/180 读，最终一致但仍未达吞吐；最大 journal BEGIN 获取约 2832ms，独立心跳最大 5ms，重叠采样 I/O 压力较高，未定位历史 13.5 秒根因。保留生产默认；在稳定专用环境复测并重新执行正式 1800 秒，不能跳过准入。详见[停顿诊断](docs/performance/n4p3-stall-diagnostics.md)。 最终工具新增严格预定槽位/周期校验、逾期唤醒拒绝、排空统计与安全 SQLite 错误码、单事务分段记录；60 秒 DELETE/WAL 各 60 写/120 读及两次重建全部通过，I/O full 压力差异显著，未改变默认或重新宣称 1800 秒通过。 116 文件 647/647 Vitest、lint、三端类型检查通过。此次变更仅性能工具/测试/报告，不关闭 N4-P3 正式负载准入。

2026-11-26：N4-P3 正式 SQLite 在线混合负载验收通过。基线 bb90b1f，100k/100 键/DELETE/FULL，60 秒无重建校准与三组 DELETE/WAL 配对全部通过，写 P95 分轮中位数 250.401/62.907ms；不改变默认。正式 1800 秒全部 1800 写/3600 读、六次重建（21.863–22.885 秒），零跳过/错误/重试，最终 101916 篇、verified、pending/untracked=0。写 P95/P99 185.026/237.756ms、读 P95/P99 141.730/155.631ms，最大 BEGIN 获取 730.890ms、verify held 523.151ms；74 次维护租约 busy 非 SQLite BUSY。新增离线工具核对八轮各五份证据文件；[正式报告](docs/performance/n4p3-formal-online-acceptance.md) 保留历史失败、共享压力和候选预算边界。历史 13.5 秒停顿未复现，不宣称根因已证明。完成本地 SQLite 子门槛，真实 D1/上游及 WAL 生产采纳另验；下一独立代码切片 N5-A15，N2 延后。

#### N2-D2 / D3（P1）：账户隔离及删除协议

- D2：A14；定义本地匿名资料、账号、服务端点和稳定服务身份的所有权，禁止以密钥明文作为 storage key。切换时停止/取消旧会话的异步 bootstrap 和上传，按范围管理快照、队列及重试；用户显式确认才导入旧资料。用两个隔离假账户、慢请求、离线重启、跨标签页、重新登录验证无意外跨范围读写。旧本地数据保留并提供明确迁移，不自动上传至新账户。
- D3：A07；依赖 D2 及 SyncHub v2 的真实服务能力。先验证条件写入/冲突处理、版本与 tombstone 保留期，处理离线旧设备、清空历史、删除后重建、重试、旧客户端及 tombstone GC。不得以客户端参考模型宣称服务端已经支持 CAS。服务不支持时明确禁用相关 v2 承诺。双客户端真实契约与隔离环境验收通过才考虑推广；外部仓库和真实数据修改另行批准。

#### N1-D（P1，并行）：正式发布资产与实机

- 对已发布 v0.9.0 从 tag、commit、workflow、资产 SHA-256、更新清单/签名及公开 Docker 镜像逐项核验；下载至隔离目录，禁止重建或覆盖不可变资产。按正式版本、主线候选分开记录。
- 在可用平台测试实际安装、启动、卸载、覆盖升级、托盘、关闭/恢复、包内 HTTPS/API 代理、离线和读取；补上历史正式包 HTTP fixture 与 HTTPS 策略冲突、原生最小化未验收的问题，不用放松生产 HTTPS 通过测试。检查无损升级、回滚和持久数据。
- 双架构 Docker 使用临时卷和回环 fixture 测启动、重启、备份/恢复与 SQLite ABI；评估固定基础镜像摘要。没有真实平台时明确未验收，不因 CI 包装成功而宣称实机成功。下个版本需另行决定，不主动发布。

2026-11-26：v0.9.0 18/18 公开资产实际下载（1,138,699,189 字节）复算 SHA-256 全匹配，17 项 SHA256SUMS、四份更新清单 8 项 SHA-512 及大小通过；公开 GHCR OCI index 与源作业摘要一致，amd64/arm64 revision 均为 baacb5d。正式 Web.zip 独立 Node 22/SQLite 启动、目录及历史 API 通过；Linux amd64.deb 提取后实际 packaged 0.9.0 在临时受信 HTTPS 夹具显示新闻、拒绝 HTTP 且配置不变，复用脚本通过。签名、实机安装/升级/回退、AppImage 集成与 Docker 实际运行仍开放。详见[报告](docs/performance/n1d-v0.9.0-release.md)。

2026-11-29：同步 main 8f78f36、正式 v0.9.1/4a28eab。N1-D 新发现更新清单校验缺口：旧验证器接受 7 类构造异常，修复默认四清单、平台/架构与版本、fallback、重复/遗漏文件、DMG blockmap 校验。675/675 Vitest、33/33 Python 发布守卫、lint 与三端类型检查通过。v0.9.1 18/18 资产实际下载并复算摘要，17 项 SHA256SUMS、四清单 8 引用 SHA-512 和大小及新 verifier 复算清单逐字节通过；正式 Web 包与 Linux amd64 提取包临时可信 HTTPS 启动通过。实机安装/升级/签名、OCI 与 Docker 实际运行仍未验收。详见[验收报告](docs/performance/n1d-v0.9.1-release.md)。不发布新版本；SyncHub 依照既定延后决策保持隔离。

#### N4-R（P1，用户反馈）：Web 短期重载缓存

- 复用完整洞察、Feed、来源条目与目录的短期快照，保留原始保存时间、筛选/API 隔离、容量约束与手动刷新；过期快照先呈现再正常校验。Web 新增缓存不扩展到 Electron、归档或凭据。
- 2026-11-26：同延迟夹具三轮生产静态构建浏览器对照，刷新首条报道可见中位数 1878.4→196.3 ms，目标目录/洞察接口由各一次降至零次；652 Vitest、87 Chromium E2E、lint、三端类型检查通过。首次打开与生产真实延迟不作提升承诺。详见[验收](docs/performance/web-reload-cache-2026-11-26.md)。N4-P3 长测门槛不变。

- 2026-11-26 后续：#41 合并后的独立审阅指出正常空洞察被正数校验拒绝。允许非负整数 itemCount，继续拒绝 resolvedSourceCount=0 的全部来源失败；至少一个来源已解析的部分空结果仍按 30 秒处理且不得覆盖完整快照。浏览器回归确认空结果刷新不请求接口、显式查询仍请求；653 Vitest（117 文件）、88 Chromium E2E、lint、三端类型检查及静态生产构建通过。详见 N4-R 验收报告；未修改后端和生产部署。

#### N4-N（P1，并行）：长测与独立质量

- 已完成 performance:client-runtime 双端各 1800 秒隔离阅读/切页验收，修复四处生命周期清理遗漏；见[报告](docs/performance/n4n-client-endurance.md)。保留内存趋势和单次启动观察，实际生产多来源、正式包托盘/最小化及全网离线长测不混同；已有 PWA 离线 E2E。
- 按独立质量复核流程冻结候选集，由两名独立审核者完成聚类和检索标注，保留分歧、审查语义重叠，按分层/无答案样本计算准确性及召回。评估中文查询成本及漏召回；只有预先声明的质量门槛与运行成本均满足才讨论自动归属/RRF，不伪造人工标签。
- 2026-11-27：#47 合并后候选为 103 篇/48 查询；N4-N.4 新增当前证据采集、固定摘要冻结及维护者准入声明校验，201 次访问保留 194 个最新观测与 7 个旧观测。39 篇历史 RSS 原始响应未保留；362 项维护者核验仍待处理，automaticAdmission=false。详见[证据冻结报告](docs/performance/n4n-quality-holdout-admission.md)。正式盲审与评分仍未执行。
- 2026-11-27 后续：#48 合并后补验 26 个失败位置，25 个恢复；20 个 HN 官方备用 API 身份匹配。原 194 位置合并视图 193 个取得当前内容；原文 candidate-060 仍失败。8 条原 Solidot RSS UTC 时间与当前页面 UTC+8 分钟值一致，仅支持时区假设。固定补验证据独立保存、原冻结摘要不变；新旧标题级语义线索与查询改写复核见[补验报告](docs/performance/n4n-quality-holdout-followup.md)。362 项维护者核验仍待处理，不启用正式评分。
- 2026-11-27：#49 合并后完成最终候选最小修订，隔离 019/020/022/060，补入四篇有当前页面证据的中文报道。保持 103 篇/48 查询，中文 38 篇（36.9%），全部原文有当前观测，36 篇历史 RSS 响应未保留。固定新候选、维护清单和新冻结摘要，728 项本地测试通过，官方隔离包结构校验通过。离线数据治理开发结束，正式准入仍为 blocked-draft，362 项维护者声明待真实核验；双人独立盲审及评分保持硬门槛。见[最终候选与人工交接](docs/performance/n4n-quality-holdout-final-candidate.md)。

#### N3-F / N4-P4（P1，目标环境）：生产迁移前验收

- 先使用明确授权的独立 D1 测试库和实际 Pages 产物，记录兼容日期、计划/运行 SQL、远端批次耗时、CPU/行读取与写入、计费和预算；执行 1k/10k/100k、故障恢复、并发与热路径、旧库导入、备份/恢复演练。不用本地 Miniflare 的时延推算 D1。
- 只有指定版本、绑定、数据脱敏、备份与回滚、权限和成本预算均明确后，才申请目标生产库迁移/发布权限。真实来源质量观察按第 8 节：至少 7 天及每源 96 条有效样本，不恢复或新建定时任务而未经授权。
- 真实宿主：Node/Docker/Pages/Electron 的失败隔离、来源新鲜度、缓存/索引降级、健康指标、跨请求绑定一致性；保持默认采集并发 8，只有目标负载实测才考虑调整。

2026-11-29：N3-F [真实来源预检](docs/performance/n3f-live-source-pilot.md) 在隔离实际 Node 服务进行四源一次冷采集；掘金/HN/IT之家均 30 条，FreeBuf RSS HTTP 405（独立 GET 同结果，未证明其他出口失败）。HN JSON 与可信 HTML plugin 丢失提交时间，新增真实字段映射及 UTC/ID 匹配校验；采样工具排除未来和无效时间，不伪造 freshness。修复后 HN 30/30 有时间字段，679 Vitest、lint、三端类型检查、Node/Pages 构建、Node/Electron 宿主与隔离 D1 17 检查点通过。内置 HN plugin 0.1.1 保留原权限/ID，不自动覆盖已安装版本。真实七天质量观察、FreeBuf、掘金时间、生产目标环境仍待验；不新建任务、远端 D1 或新 Release。下一阶段 N4-P4 在独立绑定、预算与回滚条件明确后执行。

2026-11-29：N3-F 按用户要求复查 FreeBuf 与掘金。FreeBuf 官方 RSS/旧 feed/首页/分类 API、同出口原生 HTTPS 和独立 Chromium 均 405；确认 Tengine/WAF HTML，不能认定是解析错误或断言生产出口也失败。修复 RSS/Atom alternate 链接、发布时间、XML 验证、来源链接约束、失败保留缓存；不求解访问挑战或依赖未验证代理。掘金 rank 时间为 0，从匹配 canonical/文章 ID 的公开页面有界补全（最多 8 次、并发 2、1.8 秒预算，Node 标量时间缓存）；实际新样本 30 条中 2 条有时间，完整覆盖仍待验。691 Vitest、lint、三端类型检查、Node/Pages 构建、Node/Electron 宿主及隔离 D1 17 检查点通过。两内置插件更新为 0.1.1，掘金增加明确发布者 GET 权限，不自动替换已安装包。详见[复查与修复记录](docs/performance/n3f-freebuf-juejin-repair.md)。FreeBuf 真实数据仍阻塞，须确认发布方允许的订阅或采集出口；不标记为恢复，不修改生产配置。N4-P4 保持前置条件。

#### N5（条件性）：联邦与插件边界

- A15：先对固定上游 manifest 实施明确的响应字节上限与整个读取期限，流式拒绝超限/中止，保持 DNS pinning 与禁止重定向；测试超大 Content-Length、chunked 超限、慢 body、连接取消、无残余任务及合法清单。
- 不启用不受信 JS 插件，不建设分布式索引、跨节点条目写入或向量库。实际独立升级需求/外部维护者与稳定协议成立后再拆新切片；已经配置上游的环境应先加固 A15。

2026-11-26：N5-A15 已为上游节点清单读取增加 256 KiB 固定响应上限。读取前检查 `Content-Length`，分块读取超过上限时立即取消流；DNS、请求头、响应体共用原有 3 秒总期限，Node pinned transport 在收到超限分块时销毁连接。17 项联邦客户端测试、Node 类型检查和 ESLint 通过。未请求真实上游，目标 Pages 与生产网络验收仍待授权；详见[联邦响应边界验收](docs/performance/n5-a15-upstream-response-bounds.md)。


### 2.10 2026-12-12 代码审查后的当前准入条件

本节对应[2026-12-12 主线代码审查](docs/reviews/2026-12-12-main-audit.md)。C1、C2、C3、C4 已完成，当前执行 C5。C5-A 的 SQL 证据与 C5-B 本地恢复证据分开记录。自 2026-12-13 用户调整验收要求起，本地实际 Pages 产物与独立 D1 回归为当前开发门禁；不要求远端 D1 凭据、部署、Time Travel 或容量实测。历史远端未完成事项保留为未验收，不以本地证据冒充远端。每个切片先建立失败回归，再修改实现。

2026-12-12：C1 由 `90b8cd8` 完成。Feed JSON/RSS 查询增加 selector、文本、数组、时间和整数限制，非法参数在来源采集前返回 400；单源 items 在 `readSource` 前校验；batch 标量输入和 article search 查询数组增加边界；新增 Feed API、来源 items、文章 search 和共享筛选回归。Node `24.24.0` 下 124 个测试文件、706 项测试、lint、Node/Web/Electron typecheck、Node 构建和 Pages 构建通过。构建中的图标 404、Vite native config 提示和本地 D1 缓存提示仍保留，未执行真实 D1、真实上游和实机验收。

2026-12-12：C2 由 `2c64793` 完成。缓存读取使用共享 `NewsItem` 规范化，损坏或全部无效的快照按缓存缺失处理，读取旧库不改写原始记录；同一来源写入按调用观察顺序串行，并拒绝较旧观察覆盖较新内容；普通批量读取会在有界后台任务中更新过期缓存，显式 `latest` 刷新等待有界采集并在失败时保留旧缓存；Feed 刷新按钮发送 `latest`。Node `24.24.0` 下 124 个测试文件、710 项测试、lint、Node/Web/Electron typecheck、Node 构建和 Pages 构建通过。构建中的图标 404、Vite native config 提示和本地 D1 缓存提示仍保留，未执行真实 D1、真实上游和实机验收。下一切片为 C3。

2026-12-12：C3 由 `3a50087` 完成。Feed 和 JSON/RSS 导出使用共享规范 URL 聚合，保留多个来源映射和稳定展示条目；Feed 来源筛选、来源统计、隐藏和阅读状态使用聚合后的来源及规范 URL；历史 Feed 只恢复明确省略或失败的来源，当前空结果保持为空，并同步最终来源计数、条目计数和部分状态；文章顺序写入与批量写入按唯一规范 URL统计，来源映射读取顺序固定。Node `24.24.0` 下 125 个测试文件、716 项测试、lint、Node/Web/Electron typecheck、Feed resilience E2E、Node 构建和 Pages 构建通过。构建中的图标 404、Vite native config 提示和本地 D1 缓存提示仍保留，未执行真实 D1、真实上游、实机和 Docker 运行验收。下一切片为 C4。

2026-12-12：C4 候选由 `b0078a5` 实现。原始条目只检查前 1000 项，独立记录截断计数，保留单条字段和最终 30 项限制；远端来源及 Feed 使用 25 MiB 流式字节预算及 15 秒超时，校验来源 ID、状态、条目和计数；Electron bridge 及浏览器快照复用共享结构校验。无效远端数据按 502 处理，符合原回退规则时使用可信本地来源，保留 4xx 错误语义。4 项失败回归先复现；Node 24.24.0、pnpm 12.21.0 下 127 个测试文件、735 项测试、lint、Node/Web/Electron typecheck、Node/Pages 构建、3 项 Chromium Feed resilience E2E 通过。构建跳过在线图标获取，保留 Vite native config 和本地 D1 提示；E2E 使用模拟来源响应。尚未验收真实 D1、真实上游、Electron 实机、Docker 运行或生产部署。C5 以本切片合并确认为准入条件。交付说明：原 Sprite 本地验收提交 `a341912` 与远端候选 `b0078a5` 的完整 Git tree SHA 均为 `2794ddb6d60cbd64a19c8b676a75afdcead92943`；因 Sprite 缺少推送认证，使用已授权的 GitHub 连接器重建远端提交，作者账户为 bruceblink，提交邮箱为 GitHub noreply。

2026-12-13：PR #54 合并前复审，补齐来源健康探测 E2E 的 v1 元数据；阅读流程 E2E 验证非法远端主 URL 和 mobileUrl 均导致刷新失败、保留上次有效结果，且历史非法链接仍不可导航。Node 24.24.0、pnpm 12.21.0、Chromium 本地通过 configured-source-flow、health-actions、reading-flow 和 source-actions 共 15 项 E2E；两份修改的测试文件 ESLint 通过。仅调整测试契约和验收记录，未修改已验收运行时代码。远端工作流结果另行记录，不把本地 E2E 视为实机或生产验收。

2026-12-13：C4 [PR #54](https://github.com/bruceblink/LatestNews/pull/54) 合并至 `8b45c17`，两项远端工作流通过，生产 Pages 部署成功。C5-A [独立 D1 SQL 验证与 Pages 构建产物回归](docs/performance/c5-d1-acceptance-2026-12-13.md) 已完成实测：Miniflare 5 六组 38 个检查点、Miniflare 4 FTS audit 4 个检查点、真实独立远端 D1 五项 REST SQL 探针及 Time Travel 恢复通过；128 文件、738 项 Vitest、lint、三端类型检查通过。FreeBuf HTTP 405，掘金 30 条中 0 条有有效发布时间。未改变生产资源。C5-B 原生远端 Pages 绑定和七天来源质量仍待验收。

2026-12-13：按用户要求独立调整网络安全来源，详见[来源替换与北京时间解析验收](docs/performance/security-source-replacement-2026-12-13.md)。FreeBuf 退役，新增安全客和嘶吼，保留 Seebug Paper。明确的无时区日期时间默认 UTC+8；缺失时间不填补。真实 RSS 样本两源各 20 条，按新规则回放均 20/20 有有效发布时间。C5-A 已独立合并，C5-B 原生目标绑定与七天观察门禁不变。

2026-12-13：C5-B [原生远端 Pages D1 验收交接](docs/performance/c5-native-pages-handoff-20261213.md)。复核独立项目的两个成功部署、真实 D1 guard、既有五阶段 HTTP 探针；本轮只读确认 40 篇文章、40 条 FTS 记录、ingest/FTS pending 均为 0。新增部署 ID、私有 gate 摘要与应用 artifact SHA-256 准入，提交测试工具及回归；不合并专用部署配置或凭据。二次部署应用级 persistence、原生 Time Travel 恢复、持续写入/容量与七天真实来源门禁保持开放。

#### C1：Feed 与来源接口边界（P0）

- 统一 Feed GET、来源 batch、单源 items 和文章 search 的字符串、数组、时间和数量规则。每个 selector 限制单值长度和数组数量，标题/描述限制输出长度。
- 在来源读取前完成 `since`、`limit`、`maxItems` 和查询数组校验。非法值返回 400，不能触发来源采集、健康记录或缓存写入。空数组和重复参数必须有稳定的 400 或明确去重结果。
- JSON Feed 和 RSS 使用相同的选择器、过滤和错误语义。批量响应的 `itemCount`、`unfilteredItemCount`、`partial` 和错误列表必须与实际数据一致。
- 验收包括超长 query、101 个 selector、重复 selector、非法时间、零值、小数、未来时间、空 `q=[]`、超长标题/描述和 413 请求体。运行共享单测、API 单测、lint、三端类型检查和全量测试。

#### C2：缓存读取、刷新和写入顺序（P0）

- 在 `Cache.get` 和 `getEntire` 使用共享 `NewsItem` 字段映射。无效条目不能作为可用缓存返回。读取旧库不改写原始记录，全部无效时按缓存缺失或降级处理。
- 为批量 Feed 定义普通读取和显式刷新两种路径。普通读取可以先返回缓存并在有界后台任务中更新，显式刷新必须触发来源采集。采集超时、失败和写入失败必须保留旧缓存并返回可解释状态。
- 同一来源的不同 payload 按观察序列串行写入，或使用明确版本拒绝旧写入。journal、checkpoint、缓存 payload 和文章索引必须对应同一份观察。
- 验收同一来源交错完成的旧/新写入、请求取消、进程重启、D1 请求绑定隔离、损坏 JSON、合法 URL 但无效字段、旧缓存回退和后台写入失败。验证单源、batch、Feed、洞察读取到相同的缓存状态。

#### C3：Feed 与文章索引一致性（P1）

- 明确 Feed 是否按文章规范 URL 去重。默认保持文章唯一语义，多个来源显示为同一条文章的来源集合，除非产品需求明确要求保留来源副本。同步修正批量文章写入的新增/更新统计，避免同一快照重复规范 URL 产生错误计数。
- 修复历史 Feed 合并后的元数据。只对明确省略或失败的来源恢复历史内容，保留当前错误并同步 `partial`、来源计数和条目计数。当前空结果不能自动替换为历史内容。
- 验收跟踪参数、移动域名、不同原始 ID、多个来源同 URL、隐藏 URL、阅读状态和文章搜索。检查 Feed 数量、文章索引数量、来源映射和历史快照的结果一致。

#### C4：原始条目资源上限和远端响应校验（P1）

- 在来源规范化入口增加原始数组数量或字节预算。超过预算时停止解析并记录截断质量计数。保留单条字段大小和最终条数限制。
- 在远端 API 和 Electron bridge 入口使用共享响应校验。异常结构按 502 或明确的本地降级处理，不把未验证数据写入 Feed 或浏览器快照。
- 验收超大数组、超大响应、缺字段、错误类型、未知状态、非法条目、远端 5xx 和本地回退。验证客户端错误提示、旧结果保留和快照写入条件。

#### C5：目标 D1 与真实来源验收（P1）

- 当前 D1 开发验收：使用实际 Pages 构建产物和独立本地 Miniflare D1，验证旧 schema、初始化开关、journal/FTS pending 收敛、重启、并发写入、索引损坏、备份恢复和连接失败。涉及 Node SQLite 的变更继续执行对应本地回归。PR #63 已通过本地恢复演练及主线 CI；后续按变更范围复跑。
- 远端 Cloudflare D1 仅在另有明确授权和资源时进行条件性运维验证，不再作为合并或后续开发的准入条件；不申请或重置凭据、不调用远端写 API、不重建隔离部署。保留已取得的远端 SQL、部署、绑定、恢复及费用记录，不能将本地 Miniflare/SQLite 结果表述为远端结果。
- 保留 FreeBuf 的 HTTP 405 历史证据；按用户要求退役该来源，新增安全客和嘶吼。继续验证替代来源及掘金的发布时间覆盖和七天质量观察。不使用代理或伪造时间关闭问题。

2026-12-13：来源质量观察新增独立部署准入和报告门禁，见[固定部署来源质量观察准入](docs/performance/c5-source-quality-admission.md)。旧报告仅供描述性统计；明确实际部署 ID、完整源码 SHA、固定 Pages URL、独立去重与实际间隔后才评估七天质量。新增样本级发布时间覆盖至少 80% 的条件，降级/陈旧缓存不计健康成功。C5-B 的认证持久化与原生恢复仍未完成，未启动公网定时采样；C6 准入不变。

2026-12-13：基于 main 972389b 的本地实际 Pages 产物，新增认证恢复演练。四来源并发 journal 写入 40 篇，关闭重启后收敛；FTS 故障降级并恢复；封闭运行时快照恢复出完整 40 篇，独立活动库 41 篇不受影响。六项检查点通过。全量 132 个 Vitest 文件/769 项、46 项 Release 回归、ESLint 及三端类型检查通过。详见[本地恢复演练](docs/performance/c5-native-pages-handoff-20261213.md)。此为候选工具验收，不关闭远端 C5-B 或 C5-C 门禁。

2026-12-13：用户明确远端 D1 环境可忽略，本地测试通过即可。主线不再等待 C5-B 远端访问凭据，已完成的本地验收保持有效；C5-C 七天实际来源观察仍为条件性运维事项，不自动恢复调度。后续可按本地验证范围推进 C6 及独立开发切片；不降低 GitHub CI、现行正式 Release 门禁或独立人工质量及实机证据要求。新增[真实来源单轮预检及诊断](docs/performance/c5-source-pilot-2026-12-13.md)。

2026-12-15：C5-C 响应契约独立切片复验。采样器复用单源 API 契约，拒绝错源、无效新闻、计数不符及非法 JSON；新采样证据记录 responseContractVersion=1，旧记录仅供描述性统计、不回填。8 项先失败回归，修复后 7 个专项文件/69 项、全量 135 文件/798 项、ESLint 与三端类型检查通过。详见[固定部署来源质量观察准入](docs/performance/c5-source-quality-admission.md#4-响应契约复验2026-12-15)。本地回归不是七天观察；不调整采样策略，不启动公网定时任务。

2026-12-15：PR #70 合并至 `8e25b49afc15320c640210e6afc57cb36d2b7f8c` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49559268887) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49559268817) 的 main push CI 均成功。C5-C 本轮独立切片补全逐条发布时间覆盖观测，区分已测量、有有效时间、无有效时间和历史未测量条目；严格窗口仅统计健康响应，保持原样本级门禁和采样策略。18 项先失败回归复现后，7 个专项文件/82 项、全量 135 文件/811 项、ESLint 和三端类型检查通过。详见[逐条发布时间覆盖](docs/performance/c5-source-quality-admission.md#5-逐条发布时间覆盖2026-12-15)。不执行公网采样、不改变生产来源、D1、自动事件归属或 RRF。

2026-12-16：PR #71 合并至 `1f31c68c45372b54c99fe39b93706645bcf980e4` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49565490609) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49565490377) 的 main push CI 均成功。C5-C 独立切片针对掘金有界详情补全的候选饥饿：Node 进程内记录实际发起的请求，优先未尝试条目，再按尝试顺序优先最久未尝试条目；独立标量历史最多 512 项、24 小时，排行榜顺序、每轮最多 8 个详情、并发 2、1.8 秒预算及有效发布时间证据规则不变。3 项失败回归先复现，修复后 2 个专项文件/39 项、全量 135 文件/817 项、ESLint 与三端类型检查通过。详情见[掘金补全公平调度](docs/performance/n3f-freebuf-juejin-repair.md#2026-12-16-掘金补全公平调度)。不执行公网采样、生产写入、修改插件权限或 Release；插件无进程内缓存模式仍保持原排序，不宣称七天来源观察通过。

2026-12-16：PR #72 合并至 `c3da012b65e6c1c3b4c7300d6c97897137126aef` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49684059603) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49684059586) 的 main push CI 均成功。C5-C 独立切片修复共享发布时间的非法日历日期与时钟滚动：校验公历年月日、闰年、时分秒和明确时区偏移，再确定性转换 UTC 毫秒；保留数值秒/毫秒、合法日历日期、ISO 样式时间、RSS 日期及安全客/嘶吼明确的 UTC+8 本地时钟规则。无法确定格式或时间返回未知；不改写既有历史时间。掘金插件 0.1.2、安全客和嘶吼插件 0.1.1，权限、安装状态、应用版本与正式 Release 不变。16 项先失败回归，9 个专项文件/121 项、全量 136 文件/856 项、Shanghai/Honolulu 两时区各 57 项、ESLint 与三端类型检查通过。详见[发布时间日历边界验收](docs/performance/c5-publication-calendar-20261216.md)。真实七天来源观察仍须授权，不变更现有准入条件。

2026-12-16：PR #73 合并至 `179c268ef29dfceee30013215a09cd2032fd8cca` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49755661955) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49755662052) 的 main push CI 均成功。C5-C 客户端相对时间切片复用共享严格解析契约，拒绝未来或非法时间，刷新时直接从当前输入派生标签；每个 Jotai Store 共享分钟定时器和可见性监听器，明确未知时间，不改写历史数据。9 项先失败单元回归及 Chromium 先失败回归已复现，首轮 2 个专项文件/56 项、全量 137 文件/877 项、ESLint、三端类型检查及 5 个来源详情 Chromium E2E 通过；PR #74 首轮 Web CI 旧监听器数量断言失败，改为不随条目数量增长并增加独立订阅/清理验证后，3 个专项文件/57 项、全量 138 文件/878 项及 8 项 Chromium E2E 通过。详见[客户端相对时间验收](docs/performance/c5-relative-time-20261216.md)。不变更来源质量、生产、D1、发布或实机验收条件。

2026-12-16：PR #74 合并至 `c0b8145e7d275bd3ff5fb6ef03f473b22ff34a11` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49761870216) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49761870227) 的 main push CI 均成功。C5-C 阅读洞察热点发布时间切片校验已归一化 UTC 毫秒，统一相对时间格式化核心，不二次猜测时间单位；复用共享时钟，避免未来时间冒充“刚刚”与越界日期触发路由异常。正常条目及可读取的旧缓存保留；异常时间仅降级显示、不回填。3 项 Chromium 先失败，修复后 20 项阅读洞察 E2E、3 个专项文件/76 项、全量 138 文件/897 项、两时区各 75 项、既有阅读历史/来源详情 8 项 E2E、ESLint 及三端类型检查通过。详见[阅读洞察热点发布时间验收](docs/performance/c5-insights-time-20261216.md)。不改变排名、缓存、来源、D1、发布及实机条件。

2026-12-17：PR #75 合并至 `2eba5c30a32afb372115a6169cbbc6ca63d9ddd2` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49764428308) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49764434299) 的 main push CI 均成功。C5-C 后续独立切片校验阅读洞察的快照更新时间、完整有序连续等宽时间分桶与数量、关键词总数及去重来源边界；异常面板或单个关键词独立降级，有效刷新恢复。不变更聚合器、排名、缓存、生产来源与正式 Release。4 项 Chromium 先失败回归，修复后 24 项阅读洞察 E2E、全量 139 文件/926 项、UTC 与 Asia/Hong_Kong 两时区各 79 项、ESLint 及三端类型检查通过。详见[阅读洞察时间序列与快照时间验收](docs/performance/c5-insights-trend-20261217.md)。PR CI 与合并后 main push CI 独立验收，保留七天真实来源观察和实机边界。

2026-12-17：PR #76 合并至 `3b19f07a6870e7d0fb0c2212f4446d3f656c875c` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49908389335) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49908389581) 的 main push CI 均成功。C5-C 后续切片校验分类占比及来源活跃度完整数组、标识唯一性、正安全整数计数、降序与快照总量；按生产端两位小数舍入约束校验分类比例，不错误要求舍入和为 1。有效空快照及未产生内容的响应来源保持合法，异常面板独立降级并在有效刷新时恢复。分类扇区和来源柱形按实际数量绘制，不修改生产聚合、缓存、API 与排名。4 项 Chromium 先失败回归，修复后 28 项阅读洞察 E2E、全量 140 文件/966 项、ESLint 及三端类型检查通过。详见[阅读洞察分类占比与来源活跃度验收](docs/performance/c5-insights-aggregate-20261217.md)。保持正式 Release、远端 D1、七天真实来源观察和实机验收边界，不降低门禁。

2026-12-17：PR #77 合并至 `ad6e2d42945563816ec62707376548da497ab5f4` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49913044357) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49913044261) 的 main push CI 均成功。C5-C 话题聚类独立切片校验完整成员、计数及来源集合，保留部分覆盖、同文章 ID/URL、多展示分组共享同一持久事件的合法情形；对完整返回列表内重复展示 ID 及错误话题独立降级，拒绝超出快照的统计。仅在明确 registered 且满足既有新闻档案事件 ID 契约时提供历史链接，异常归属不丢弃合法报道。展开状态回退至有效可见分组，保持原排序、聚类、缓存、API 和持久归属。4 项 Chromium 先失败回归，修复后 32 项阅读洞察 E2E、全量 141 文件/1008 项、ESLint 和三端类型检查通过。[话题统计与事件归属显示验收](docs/performance/c5-insights-topic-20261217.md)。保持现有 Release、远端 D1、真实来源观察和实机边界。

2026-12-17：PR #78 合并至 `63d7035013f3e12680d00f3a5224fd9660339465` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49934814363) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49934814337) 的 main push CI 均成功。本轮 C5-C 热点排行独立切片校验完整列表的原始排名、唯一展示 ID、代表报道、信号和分类计数，异常行保留原位置且不参与交互；全局统计无法一致时面板降级。保留评分相同、合法重复 URL、未知扩展来源、部分覆盖和无效时间戳的原有降级语义。不重新排名、评分或修改 API、缓存与阅读状态。51 项共享校验及四项先失败 E2E，修复后 36 项阅读洞察 Chromium 测试和首页冒烟通过；全量复验 142 文件/1059 项、ESLint 与三端类型检查通过。首次并行全量测试有一项既有来源质量命令测试超时，原配置独立及全量复验均成功，原因未确认。[热点排行显示与阅读交互验收](docs/performance/c5-insights-hot-20261217.md)。保持现有 Release、远端 D1、真实来源观察和实机边界；本轮 PR 和主线 CI 独立验收。

2026-12-17：PR #79 合并至 `044a5a6da91ffac39854eaaacc500079df11e63c` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49939535744) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49939535759) 的 main push CI 均成功。本轮 C5-C 关键词趋势独立切片校验完整列表、词条唯一性、原始排序、实际显示快照的北京时间网格与单个词条的快照上界；有效频率作为逐桶约束，异常独立降级，允许多个词条覆盖相同报道。缓存保持原请求范围，刷新有效结果后恢复。不修改计算、排序、API、缓存结构及持久化。新增共享校验 33 项、四项先失败 Chromium 回归及一项范围切换测试；全部阅读洞察 Chromium 回归 41 项，原配置 Vitest 143 文件/1092 项复验、ESLint 与三端类型检查通过。首次全量中既有爬虫插件打包用例超时，独立及全量复验通过，未修改阈值，原因未确认。[关键词趋势显示验收](docs/performance/c5-insights-keyword-trends-20261217.md)。保持现有 Release、远端 D1、真实来源观察和实机边界，本轮 PR 和 main push CI 分别验收。

2026-12-17：PR #80 合并至 `914c1b36d8876c8cebf9063ce11f46923c9d94ae` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50032132380) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50032132666) 的 main push CI 均成功。本轮 C5-C 来源健康完整快照独立切片统一验证 Web API 与 Electron 本地 IPC 的成功响应，检查来源身份、状态、完整集合计数、质量与事件，不重算统计或切换实例；已有网络/服务器错误回退保持。异常快照保留上次有效数据，初始异常显示未知，独立无效的数值型快照时间不丢弃合法统计，诊断文件名使用 unknown-time。新增共享 47 项及通路、真实生产结果和诊断回归，四文件专项 92 项，四项先失败 E2E 修复后成功，相关 Chromium 105 项及最终健康 6 项、全量 Vitest 144 文件/1144 项、ESLint 与三端类型检查通过。首次类型检查发现新测试夹具的动态来源 ID 品牌类型不匹配，使用既有构造函数修正后专项与三端检查通过；未修改门禁。[来源健康快照显示与服务入口验收](docs/performance/c5-source-health-snapshot-20261217.md)。保持现有 Release、远端 D1、真实来源观察和实机边界，本轮 PR 和 main push CI 独立验收。

2026-12-17：PR #81 合并至 `2a18296fc8161c5114d302c8ef216fc842331a1e` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50039896784) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50039896692) 的 main push CI 均成功。C5-C 阅读洞察响应契约独立切片统一服务入口和浏览器重载缓存的外层校验，区分完整、可用部分、真正空请求和所有来源不可用；异常或无可用来源的非空查询拒绝写入当前查询数据和重载缓存，合法已解析空内容保留。桌面本地聚合的 partial 按最终遗漏集合计算，成功响应异常不改变传输范围；保留现有面板独立降级、缓存完整快照优先和错误回退语义。9 项失败单元及 2 项 Chromium 回归先复现，修复后专项 5 文件/94 项、全量 145 文件/1195 项、44 项阅读洞察 Chromium E2E、ESLint 和三端类型检查通过。首次专项发现既有本地全解析 partial 标记不一致，修正后复验通过。[阅读洞察响应契约与缓存准入验收](docs/performance/c5-insights-envelope-20261217.md)。不改变 v1 API、排名、来源、D1、生产、正式 Release 或实机边界。

2026-12-17：PR #82 合并至 `9a3b1287dc36637a2c0f7faf08e3b171708cd28f` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50043325385) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50043325463) 的 main push CI 均成功。C5-C 来源元数据契约独立切片统一 v1 来源目录、详情、Web/桌面服务及重载缓存的身份、计数与引用校验；远端完整目录验证后才抽取动态来源，IPC 与持久化动态目录严格拒绝异常行，保留先前有效目录与更新时间；真实空目录维持原有退役语义。来源详情必须匹配请求及 canonical 身份，重载缓存同时绑定请求键；保留静态来源兼容、有效重定向和原网络回退。10 项先失败单元及 2 项 Chromium 回归，修复后专项 5 文件/103 项、全量 146 文件/1244 项、相关 Chromium 60 项及 ESLint 和三端类型检查通过。[来源元数据响应契约与运行时目录缓存准入验收](docs/performance/c5-source-metadata-contract-20261217.md)。不改变 API 版本、采集、缓存键与时效、真实来源观察、D1、生产、正式 Release 或实机边界。

2026-12-17：PR #83 合并至 `2847f0df2724a47b7d521083ef0857b217a7e3f5` 后，[Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50051914658) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50051914651) 的 main push CI 均成功。C5-C 新闻档案契约独立切片验证查询回显、来源、UTC 起点、限制、原始计数及索引状态；逐行隔离异常文章，保留正常同页结果；严格检查前进游标，并绑定首屏规范事件身份与注册时间，发生变化时保留旧页并允许重新加载事件。兼容稀疏及空分页、旧别名、已加载文章去重、授权、限流、离线及服务端错误；不声称服务端快照一致性。修复前 2 项服务测试失败，修复后专项 2 文件/55 项、全量 147 文件/1257 项、相关 Chromium 62 项、Electron E2E 14 项与 ESLint、三端类型检查通过；Electron 首次 CI 发现旧夹具缺少 query、generatedAt，修正夹具不放宽门禁。[新闻档案响应契约与事件分页一致性验收](docs/performance/c5-archive-contract-20261217.md)。不改变 API 版本、真实来源观察、D1、生产、正式 Release 或实机边界。

2026-12-17：PR #84 合并至 `759282b4ced15ddb6b329446c6528177611b9713` 后，主线 Electron desktop 与 Playwright E2E CI 均成功。C5-C 单源来源过滤响应契约独立切片将请求的 `since` 和 `limit` 与远端响应元数据绑定；远端忽略过滤或缺少回显时拒绝响应，并保留已有本地回退规则。空字符串、字符串/数字归一化、动态来源及授权错误语义保持不变。专项 2 文件/56 项通过；相关全量回归、类型检查和构建证据见 PR #84。[单源来源过滤响应契约验收](docs/performance/c5-source-filter-contract-20261217.md)。不改变 API 版本、真实来源观察、D1、生产、正式 Release 或实机边界。

2026-12-18：PR #85 经 Electron 阅读流程测试夹具补齐可选 `limit` 回显后，两项 PR CI 均成功，Rebase 合并至 `2ef5c2649d86e2b34cf3a39529272e17bc532db6`。对应 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50190660948) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50190661001)。本轮 C5-C 批量来源过滤响应契约独立切片统一单源与批量的 `since`、`limit` 请求回显校验；混合采集继续在合并后应用原过滤，保留动态来源和授权错误语义。旧实现 2 项失败回归，修复后专项 2 文件/58 项、全量 147 文件/1261 项、ESLint、三端类型检查、静态 Web 构建和 3 项 Chromium Feed 回归通过。[批量来源过滤响应契约验收](docs/performance/c5-batch-filter-contract-20261218.md)。远端 D1、真实来源观察、正式 Release 和实机边界不变。

2026-12-18：PR #86 经 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50192181153) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50192181152) 成功后合并至 `296ac1881c22c626fb6a305a04f2a8f74d8557b4`；合并后 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50195431026) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50195431014) 均成功。本轮 C5-C 来源过滤内容契约独立切片复用已有过滤器，拒绝回显正确但存在早于起点、未知或无效发布时间的条目；保留无时间筛选、边界相等、兼容日期字段、合法空结果及已有错误回退。不改写远端结果或采集规则。6 项失败回归先复现，修复后专项 2 文件/66 项、全量 147 文件/1269 项、ESLint 与三端类型检查、Node/Pages/静态 Web 构建和 3 项 Chromium Feed 回归通过。[来源过滤内容契约验收](docs/performance/c5-filter-content-contract-20261218.md)。候选 PR CI 与合并后主线 CI 分别验收。下一独立切片核对批量来源选择契约，兼容动态目录、合法别名和部分响应。远端 D1、真实来源观察、正式 Release 和实机边界保持不变。

2026-12-18：PR #87 经 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50219623231) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50219623177) 成功后 Rebase 合并至 `d18f9353cd756a5d1c89862c050381b0dbc82605`；合并后 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50220409145) 成功，[Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50220409121) 也成功。本轮后续独立切片绑定批量响应的 `column` 与 `type` 选择器，复用生产端字符串归一化、保留顺序与重复值，拒绝错误回显。7 项失败回归先复现，修复后专项 3 文件/80 项、全量 147 文件/1278 项、ESLint 与三端类型检查、Node/Pages/静态 Web 构建、3 项 Chromium Feed 回归通过。[批量来源选择器回显契约验收](docs/performance/c5-batch-selector-contract-20261218.md)。不依据客户端目录强制重建远端选源集合，后续独立验证显式来源身份、合法别名及遗漏诊断。候选 PR CI 及 main push CI 分开确认；远端 D1、真实来源观察、正式 Release 和实机边界不变。

2026-12-18：PR #88 经 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50221166656) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50221166487) 成功后合并至 `bb66c135fb637a99a1aca0741781fed988893b2e`；合并后 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50227282177) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50227282171) 均成功。本轮后续独立切片验证显式来源选择范围，拒绝不属于请求的响应来源、遗漏 ID 和来源专属错误诊断；已知重定向使用规范 ID，未知远端来源不依赖本地注册状态，列/类型展开不按本地目录推断。4 项失败回归先复现，修复后专项 3 文件/86 项、全量 147 文件/1284 项、ESLint 与三端类型检查、Node/Pages/静态 Web 构建通过；静态产物扩展 Chromium 46 项及单独 PWA 1 项通过，8 项主题颜色缩写断言在 PR #88 原静态产物同样失败，完整远端 CI 另验。[批量显式来源身份验收](docs/performance/c5-explicit-source-identity-20261218.md)。下一独立切片验证未返回的请求来源是否有明确遗漏或拒绝诊断，需更新客户端及浏览器的完整快照夹具；本轮不宣称覆盖完整性。候选 PR CI 及 main push CI 分别确认；远端 D1、真实来源观察、正式 Release 和实机边界不变。

2026-12-18：PR #89 已合并至 `2dde1296982225d3515c74cf15364357b23b7653`；[PR Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50233704258)、[PR Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50233704214)、[main Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/50242786276) 与 [main Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/50242786298) 均成功。本轮 C5-C 后续独立切片补齐仅显式来源请求的完整性，要求每个来源返回、明确遗漏或提供原 ID/规范 ID 的来源专属拒绝诊断；通用错误不能解释静默缺失。保留重定向、重复请求、动态来源和远端列/类型展开边界。3 项失败回归先复现，修复后专项 2 文件/85 项、全量 147 文件/1288 项、ESLint、三端类型检查、Node/Pages/静态 Web 构建与静态回环 Chromium 47 项通过（本地排除此前 8 项主题颜色断言，远端 CI 不变）。[批量显式来源完整性验收](docs/performance/c5-explicit-source-completeness-20261218.md)。候选 PR 与主线 CI 独立验收。下一切片核对拒绝诊断与请求计数的生产语义，区分重复选择器和重定向。远端 D1、真实来源观察、正式 Release 和实机边界不变。

#### C6：独立质量和桌面编译验收（P1）

- 完成冻结候选的双人盲审和保留集确认。`automaticAdmission=false` 继续保持，未完成独立质量证据前不启用自动事件归属或 RRF。
- 按用户最新指令，桌面开发与发布准备以 Electron 编译成功、既有单元测试及 CI 通过为准；不要求实机安装、升级、卸载、逐平台安装包提取、托盘或原生窗口实测。保留历史验证工具与证据，实际未测范围标记为未验收。
- 正式 Release 仍须完成现有五平台构建、Web 包、双架构 Docker 验证、资产完整性及适用签名门禁；不将编译成功表述为系统级安装、独立人工复核或生产验收成功。

2026-12-13：C6 首个本地候选包验收切片。基于 main 4e6472a 构建 Linux amd64 deb，独立提取验证 app.asar、完整许可证、外部 worker 和五个内置插件的身份、权限与工件摘要，并复核本次生成的更新清单。新增 8 项包装回归；全量 134 个 Vitest 文件/778 项与 46 项 Release 回归通过。见[Linux 候选安装包内容验收](docs/performance/c6-desktop-package-acceptance-2026-12-13.md)。仅本地内容验收，不等同于实机安装、签名、正式资产或人工质量准入；打包器窗口关联提示仍待实际桌面验证。

2026-12-13：用户要求评估与准备新 Release。候选 v0.9.2 基线 d29a52f（PR #65 已合并），包含自 v0.9.1 以来已合并的来源替换、缓存/索引一致性、安全边界及发布治理修复。版本准备同步 package.json、README、CHANGELOG、开发计划及部署手册；实际正式 Tag 由用户本地创建，必须先通过版本准备 PR 与目标 main 的三个 push CI。现行编译、本地测试和 Release 产物门禁不降低。版本准备候选实测：冻结依赖安装成功且锁文件不变；135 个 Vitest 文件/784 项（含 6 项 CI 触发及门禁回归）、20 项 Electron 专项、51 项 Release Python 回归（新增 5 项本地 Tag 预检）、ESLint、三端类型检查、Node/Pages/Electron 实际构建均通过；Electron 产物清单版本 0.9.2。构建跳过在线 favicon 获取，Pages 无缓存探针按预期输出本地 D1 不可用提示；不执行实机安装。远端 D1、实机安装及独立人工标签不冒充已验收；自动事件归属与 RRF 保持禁用。未发布时正式版本仍为 v0.9.1 / 4a28eab；新版本回退采用独立修复提交与兼容备份，不移动历史标签。

2026-12-13：按用户要求在 v0.9.2 版本准备 PR #66 收尾阶段优化 CI。普通 Windows CI 不再重复打包、上传安装器或重复执行已包含于全量 Vitest 的 Electron 子集；保持 Node/Electron 编译、类型检查和全量测试。Playwright 工作流合并 Electron 与 crawler host 作业，保留全部 E2E/宿主 smoke；正常通过不上传诊断工件。两个常规工作流按代码、构建和测试依赖路径触发，版本变更仍触发三个主线发布门禁；Nightly 保留计划，仅主线最近 24 小时 Docker 构建输入变化时继续。完整发布矩阵、镜像及签名、资产校验门禁不变。见[CI 优化与触发器验收](docs/performance/ci-optimization-2026-12-13.md)。

2026-12-13：v0.9.2 Tag 已成功推送（8d870662112a881a2b4f34e24933424a2bd57096），Release run [49113741206](https://github.com/bruceblink/LatestNews/actions/runs/49113741206) 只完成远端上下文校验，后续源码、构建、发布及提升全部跳过，没有恢复工件或正式 Release。修复将可选 Tag 创建合入统一根作业，明确三类执行模式，加入终态校验与失败回归，保留所有正式构建和签名/工件门禁；发布说明使用已发布的 v0.9.1 基线。以 v0.9.3 重建，保留 v0.9.2 Tag，不移动、不删除、不重跑旧工作流、不伪造恢复工件。现行实机和远端 D1 可选验证边界保持不变。本地验收：旧工作流两项新增策略回归失败，修复后 8 项策略回归、135 个 Vitest 文件/786 项、59 项 Release Python 回归、ESLint、三端类型检查、actionlint、实际模式选择脚本 8 种组合通过；冻结依赖安装锁文件不变，Node/Pages/Electron 实际构建通过，Electron 清单为 0.9.3。Pages 无绑定本地探针保留缓存不可用提示，未执行实机安装。待版本准备修复 PR 与对应 main push 三项 CI 全部通过后，由用户本地创建 v0.9.3 Tag。

## 3. 图片请求边界

应用通用服务只返回条目数据，浏览器或 Electron 渲染页面直接加载来源提供的 HTTPS 图片，禁止发送页面引用地址。访问失败时隐藏图标，文章链接和文本继续显示。客户端还会处理已缓存的旧代理地址，避免请求退役路由。

验收覆盖正常图片地址、无图或格式错误、旧缓存、源站图片请求失败。Node 与 Pages 的旧代理路由应返回 404，OpenAPI 和文档同步移除描述。运行 lint、类型检查、Vitest、Node 和 Pages 构建以及 Web、Electron 相关交互测试。回退只涉及图片来源和渲染，保留文章记录。

2026-11-22 已验证 Node 构建产物和 Pages Worker 的 404。457 项 Vitest、69 项 Chromium 和 11 项 Electron 测试通过。Web 在可见 Chromium 窗口复查了图片加载与无图回退。Electron 自动化检查了关注页图片。Computer Use 无法连接本机辅助服务。

## 4. N2 阅读、离线与同步

### N2-C 布局上传与同步

检查入口为 [自动布局同步](src/hooks/useSync.ts)、[账户菜单](src/components/header/menu.tsx)和[布局服务](src/services/metadata.service.ts)。

1. 使用本地测试响应延迟第一次上传。在它完成前改动关注或栏目。验收旧请求完成时新布局仍显示待同步，后续提交包含最新布局。核对自动、手动、重试和本地覆盖云端入口。同一客户端按顺序写入。登录下载或应用重启后，未提交的本地编辑仍可重试。
2. 验收上传失败后本地可读且可重试。沿用现有布局格式和 API。运行 lint、两组类型检查、Vitest 和 Web/Electron 相关 E2E。回退仅撤销布局上传协调和状态反馈。
3. 准备 WSL 中的独立 Docker 认证及 SyncHub 测试环境。使用两个隔离客户端验证登录取消、过期、退出、布局、收藏、历史、离线编辑、冲突与重试。服务未准备好时，记录客户端回归和真实集成缺口。新闻、认证和 SyncHub 配置分别记录。
4. 现有收藏按 URL 合并。跨设备删除先明确两端删除、离线旧设备重连和旧客户端行为，再决定是否需要删除标记、保留期及格式迁移。

2026-11-22 使用本地测试响应验证了延迟上传、重启重试、登录回调、切换账户和覆盖操作。Node `22.23.4`、pnpm `12.21.0` 下，457 项 Vitest、74 项 Chromium、11 项 Electron 测试通过。另在 WSL Ubuntu-24.04 的 Docker 中构建 SyncHub 源码，用 PostgreSQL 17 和两个 HTTP 客户端验证偏好、阅读历史和收藏的读写。SyncHub 发布镜像 `0.2.1` 缺少这些接口。本地尚无提供 `/api/sync/me` 的实际认证服务，完整跨端验收待补。

### N2-A/B 共享阅读与离线回归

沿用发现、关注、Feed、详情、阅读历史、收藏和稍后读的现有入口。涉及路由、存储或 PWA 时，检查前进后退、重启、网络恢复及旧数据读取。离线快照覆盖列表和阅读元数据；外链正文由原站提供。过期 Feed 快照显示保存时间，更新需用户确认，Electron 使用自己的更新流程。回退按组件或快照切片恢复，保留用户存储。

## 5. N3 来源与采集维护

### N3-C 动态目录与关注

入口为 [目录服务](src/services/runtime-source-catalog.service.ts)、[数据请求](src/services/source.service.ts)和[配置型来源说明](docs/deployment.md#配置型-rssjson-来源)。

1. 以“远端失败、本地成功”及反向场景核对来源。只有来源所属目录确认停用或移除时才标为停用。保持动态来源 ID、用户关注、已保存文章和离线快照兼容。目录超过首屏等待期限或稍后恢复时，验收发现列表与已关注状态一致。
2. 通过 WSL 启动 Docker Node 服务及本地 RSS/JSON 测试服务，验证目录、关注、Feed、详情、收藏、历史、停用及同一配置重启。分别验证同源和独立前端的 CORS。配置型来源继续要求 HTTPS 并拒绝私网地址；若本地服务需测试专用传输，单独记录注入范围与生产校验结果。
3. 执行 Vitest、Web 与 Electron E2E、Node 和 Pages 构建及浏览器窗口检查。回退目录刷新或缓存变更，保留用户记录。

2026-11-22 的客户端检查通过 457 项 Vitest、77 项 Chromium、11 项 Electron 测试及 Node、Pages 构建。可见 Chromium 窗口直连 WSL Docker 的 Node `22.23.5` 服务，验证了同源及跨源发现、关注、详情、Feed、收藏、历史和页面重载。容器使用 `127.0.0.1:15192`，重启后仍返回同一插件条目，验收后已停止并移除。插件返回固定测试数据，配置型 RSS/JSON 的本地 HTTPS 服务验收仍待补。

### N3-A/B/D 采集与宿主

- Node 的 `SourceEngine` 负责来源注册、请求合并、调度、输出规范化和健康反馈。传统 getter、受信插件、配置型来源各负责采集细节。Electron 使用自己的插件 provider，保留进程故障隔离及当前资源上限。独立进程仅执行维护者审核过的 `trusted-js`。
- N3-A。并发读取同一来源时共享一次采集。取消前台请求只结束该请求的等待。达到读取时限时，已交给宿主后台继续的缓存任务能完成写入。最后一个调用方取消时，采集引擎向适配器发出取消信号。宿主关闭时，取消排队和运行中的任务。来源健康统计不记录取消。仍需在实际 Pages 环境验证断开通知，并继续核对 RSS、JSON API 和 HTML 代表来源的条目字段与缓存回退。
- N3-B 使用 `pnpm test:crawler:electron` 和 `pnpm test:crawler:docker` 核对同包摘要、输出、资源限制与退出清理。补缓存不可写、可读旧缓存、恢复后再写。分别记录采集状态与缓存保存状态。
- 使用本地服务跑完 `POST /api/v1/sources/refresh` 的全部游标页。核对令牌、到期与强制采集、空结果与失败保留旧数据，并从目录、单源和批量接口读取同一份缓存。目标 Pages 的 D1 实写需第 8 节测试环境。
- N3-D 按实际失败定位服务、采集出口、源站或解析。优先使用公开接口或订阅源，保留错误和旧缓存。每个来源修复准备稳定回归数据及停用或插件回退方式。新增来源按需求小批处理。

2026-11-22 两份 Compose 配置已接入运行时刷新令牌。在 WSL Ubuntu-24.04 的 Docker 29.1.3 中，用 Node `22.23.5` 容器和 SQLite 遍历强制刷新接口的 19 页、56 个来源。容器无外网，测试插件正好写入一条，外部来源返回空结果或失败。检查未配置令牌返回 503、缺失或错误令牌返回 401、未到刷新间隔返回 `fresh`。单源和批量均读到同一条缓存。SQLite 拒绝写入时接口标记该来源失败并保留旧缓存。恢复写入后刷新成功，重启后缓存仍可读。验收使用容器内 4444 端口，完成后移除测试容器和卷。

同日，WSL Docker 使用隔离容器的 4444 端口和可暂停的本地测试插件。单源和批量请求共享一次采集。最后一个调用方断开后，采集进程退出，健康状态和 SQLite 缓存保持原样。已有缓存的批量请求返回遗漏来源列表后，后台采集写入同一份 SQLite。定时刷新断开后使用原游标重试，结果可从读取接口获取。发送 `SIGTERM` 后，仍在运行的后台采集收到取消，容器约 1.5 秒后以状态码 0 退出。测试容器已移除。

Windows Node `22.23.4`、pnpm `12.21.0` 的 lint、类型检查、Vitest、Node 和 Pages 构建通过。Electron `44.9.0` 的类型检查、20 项专项测试和同包输出检查通过。使用 Miniflare 的本地 `workerd` 运行 Pages 构建产物，用固定 RSS、JSON 和 HTML 响应核对条目。强制刷新写入 D1，随后通过单源和批量接口读回，重启后仍能读取。此本地运行时未观察到 TCP 断开触发 `Request.signal`，目标 Pages 项目仍需实测。回退范围限于采集任务生命周期、相关 API 行为和说明。

## 6. N1 桌面稳定性与交付

### N1-C Windows 原生验收

使用隔离安装目录和同一测试用户目录。先在主窗口注入单次及连续渲染退出，检查恢复上限、失败提示、可见或最小化状态、托盘唤醒、退出和更新安装。再使用实际发布包验证新装、覆盖升级、任务栏和快捷方式图标、Alt 键、托盘恢复/刷新/退出及卸载。检查关注、收藏、历史、新闻 API 设置和缓存保留，完全退出后无残留采集进程。

本轮 Electron E2E 可作为正常工作流证据。完成本项需记录原生窗口行为，构建或无头结果单独保留。回退只涉及窗口生命周期或安装器。旧版自动更新证据可参考[桌面应用更新](docs/04-desktop-updates.md)。

2026-11-22 在隔离 Windows 测试配置中使主窗口渲染进程退出两次。首次退出后窗口自动加载首页。第二次显示原生提示，通过 Computer Use 点击「重新加载」后回到首页。Electron 构建、20 项专项测试和 12 项端到端测试通过。

### N1-A/B 版本与产物

- 依赖维护时从官方发布核对 Vite、pnpm、Node 及插件兼容范围。同步包声明、`packageManager`、锁文件、CI、Docker 版本和 README。按 `.nvmrc` 指定版本完成冻结安装、代码检查、构建和 E2E。
- 下一版获发布授权后，从前一标签范围生成双语说明。核对当前五个桌面架构目标（Windows x64/arm64、Linux x64/arm64、macOS arm64）、Web 包、四份更新元数据、分块文件、许可证、大小和 SHA-256/SHA-512；从公开资产实测下载安装。Docker 分别核对版本标签、架构、索引摘要、拉取及容器健康。
- 回退采用独立修复提交。已发布标签和安装包保留。需要重复监测发布时，先记录仓库、运行 ID、提交和 job ID，再由只读代理持续检查。

## 7. N4 性能与界面打磨

1. 先量后改。复用 `performance:baseline`、`performance:web-baseline`、`performance:web-waterfall` 和 `performance:electron-lifecycle`。固定版本、数据量和缓存状态，记录 5 次冷启动、5 次暖启动、30 分钟阅读切页及托盘恢复的请求、时延和内存。Node 比较命中、冷缓存和部分命中，每档至少 1,000 个请求。
2. 2026-11-04 的对照中，Node 插件并发从 4 提至 8 后，30 来源冷缓存 P95 从约 3.18 秒升至 4.98 秒。下一轮先复测和定位开销。限制首屏体积、请求数或资源占用前，先记录可重复基线。
3. 保留共用导航、账户、主题与洞察顺序。检查七个主要界面的窄屏和宽屏、浅深主题、键盘与触屏、错误和空状态。在确认重复或冲突后，按页面归并公共面板、按钮和表单样式。Feed 的匹配总数、可显示上限和部分来源失败需要能直接辨认。洞察图表保留实际数据、时间范围、键盘操作和失败后的旧结果。
4. 以同一构建条件复测，至少交付一个有前后数据的改进。视觉变更检查 320/390/768/1024/1440 像素布局和可见窗口，触屏主要操作目标沿用 44 像素要求。回退只撤销具体优化或样式。

2026-11-22 修复 Node 性能脚本。部分命中时，响应必须包含所有已有缓存的来源。未返回的来源必须逐个列入遗漏来源清单，并在下一批测量前补齐 SQLite 缓存。后台写入不计入请求时延。Windows Node `22.23.4` 使用 `06b97a6` 构建，以 30 并发运行 8 个场景，每个场景 1,000 个请求。无 HTTP 或来源状态错误。30 来源全命中、冷采集、部分命中的 P95 分别为 34 毫秒、2,924 毫秒、327 毫秒。部分命中场景记录 8,708 个仍在采集的来源返回项，所有批次均补齐缓存。本次数据作为后续优化的基线。

## 8. 运行边界与条件性任务

Node/Docker 支持完整服务端采集和受信插件，Pages 使用兼容 Worker。Electron 加载包内界面，不启动 Nitro 服务；`auto` 只在规定的网络、超时和 5xx 情况回退本地，保留 401/403/429 和成功空结果的含义。Node SQLite、Pages D1、桌面采集缓存和离线快照分别管理。维持既有来源及条目标识、v1 API 和各自的凭据边界。

| 事项 | 开始条件和验收 |
| --- | --- |
| 七天公网质量观察 | 条件性运维质量验证，不阻塞本地开发。用户恢复任务且部署版本明确。按当前策略每源至少 96 条有效样本且实际跨度至少 7 天，保留成功与失败记录。检查成功率至少 90%、非空率至少 80%、P95 新鲜度不超过 24 小时。采样间隔至少 15 分钟 |
| D1 | 本地实际 Pages 构建及独立 Miniflare D1 回归为开发验收条件。远端绑定、持久化、Time Travel 和容量为条件性运维验证，延期且不阻塞主线；另行明确授权后执行 |
| 桌面实机、签名与公证 | 实机安装、升级、卸载为可选证据，不阻塞编译验收或版本准备。正式 Release 仍记录实际构建、资产完整性、签名及公证状态；有明确签名发行要求时才等待对应凭据 |
| N5 独立插件试点 | N3 通过后，至少两个适配器存在独立升级需求，或有明确的外部维护方。先验收兼容、健康、升级和回退 |
| 节点联邦 | 使用本地 Docker 节点和测试凭据验收权限、限流、凭据轮换、熔断与日志。跨节点条目读取需有明确使用方和单独接口设计 |

## 9. 验证与记录

| 变更 | 检查入口 |
| --- | --- |
| 共享逻辑、来源和 API | `pnpm lint:check`、`pnpm typecheck`、`pnpm test --run`、`pnpm build`。影响 Pages 时追加 `pnpm build:pages` |
| Web/PWA | `pnpm build:web:test`、`pnpm test:e2e:web`。PWA 测试用构建产物的绝对路径配置 `LATESTNEWS_PWA_TEST_ROOT` |
| Electron | `pnpm typecheck:electron`、`pnpm test:electron`、`pnpm electron:build`、`pnpm test:e2e:electron`。原生窗口或安装器用例单独记录 |
| Docker 与同步 | 通过 WSL 核对发行版、服务、镜像版本、端口、真实连接及清理 |
| 计划 | Markdown 链接、标题层级、UTF-8/LF 和 `git diff --check` |

每个切片记录提交、环境、实际结果和回退范围。真实窗口、自动化、服务集成和发布产物分别记录。使用内置浏览器、Chromium 或 Electron 验证界面。计划项合并到本文件，历史计划和明细通过 Git 追溯。

相关说明见[安装与使用](README.md#安装与使用)、[部署运维](docs/deployment.md)、[API v1](docs/api-v1.md)、[节点联邦接口](docs/node-federation-contract.md)、[插件开发工具](crawler-platform/README.md)和[贡献指南](CONTRIBUTING.md)。

## 10. N4-B 至 N4-K：检索与采集运行时演进（2026-11-23）

本节是 2026-11-22 性能基线后的增量计划。参考 Exa 的查询执行、增量索引和混合检索原则，但不引入 Exa 付费依赖或重建其搜索引擎。现有 N1/N2/N3/N4 的验收优先级和部署边界保持不变。各切片必须使用独立 PR，以利验证和回退。

### N4-B（阶段一，P0）：SourceEngine 与 FetchScheduler 可选追踪

**目的**：准确分离队列、适配器执行、网络与规范化开销，为性能优化建立可复现证据。当前 SourceEngine 的 `onSuccess(id, durationMs, itemCount)` 记录从采集发起至规范化完成的整体耗时，不能独立说明排队时间；其含义必须保持不变。

- 给 SourceEngine/任务队列与 FetchScheduler 添加可选、无副作用的 span 观测钩子，统一使用单调时钟计算阶段耗时。最低覆盖 `source.queue`、`source.collect`、`source.normalize`、`http.queue`、`http.request`；缓存与响应耗时在独立切片或已有 API 计时点补充。每条记录包含阶段、持续时间、结果类别、可选来源 ID 和采集关联标识。默认无记录开销且不输出到公共 API。
- `requestId` 对应 HTTP 调用，`collectionId` 对应真实的共享采集操作，`fetchId` 对应上游 HTTP 尝试。多个请求共享同一 `collectionId`，不重复计数采集耗时。不可将后台缓存写入耗时加进已结束的 API 时延。
- 不改变 `maxConcurrent=8`、`maxQueued=100`、`queueTimeoutMs=8000` 和每 Origin `maxPerKey=2` 的默认策略；保留 AbortSignal、Singleflight、取消、错误分类、缓存回退及来源健康计数的原有行为。
- 追踪回调抛异常不得改变调用方的成功、失败或取消结果。异步工作仅输出可序列化、无凭据、无正文的指标；不记录 Token、Cookie、请求头和文章文本。
- 测试覆盖直通/排队、同源并发、排队取消、在途超时、队列溢出、最后调用方离开后取消、共享采集完成和观测回调异常。禁止为测量修改生产超时与重试策略。
- 验收：现有 Vitest 与类型检查通过，额外追踪专项测试通过，主线功能/状态返回保持不变；可区分各层耗时，但任何性能改善结论必须来自后续对照实验。

### N4-C（阶段一补充，P0）：可控 HTTP 采集基准与调度对照

- 扩展 `scripts/performance/api-baseline.ts` 或新增独立脚本，以本地可控 HTTP 服务模拟固定延迟、抖动、429/503、单 Origin 拥塞与客户端取消。维持原 30 来源本地插件场景作为可比基线。
- 分别采集 `4/6/8` 个 SourceEngine 并发配置的完整指标，单次至少 1000 请求，保持同机器、同提交、同缓存状态、相同并发请求量与稳定种子。禁用真实外网调用。
- 报告端到端 P50/P95/P99、有效请求率、队列等待分布、上游耗时、错误/取消率、缓存命中与后台待完成数量。区分基准脚本 HTTP 耗时和后台补缓存耗时。
- 旧基线：2026-11-22、30 来源、30 并发，P95 全缓存 34ms、冷采集 2924ms、部分缓存 327ms；2026-11-04 的并发 4→8 曾使冷采集 P95 从约 3.18s 恶化至约 4.98s。这两次试验的硬件、脚本和负载可能不同，不作为直接的 A/B 结论。
- 验收：复现实验条件和误差范围完整，确认瓶颈后再决定是否变更调度器；保持原脚本场景标签与状态校验。

2026-11-23 N4-C 已交付组件级回环 HTTP 基准、5 个确定性场景和 4/6/8 并发对照。Node 22.23.4、30 客户端、每场景/每档 1000 样本，合计 15000 个逻辑采集请求。所有状态与注入结果匹配。单 Origin 受每 Origin 并发 2 限制，增加 SourceEngine 并发的端到端收益很小。详情和可复现命令见 [N4-C HTTP 组件基准](docs/performance/http-collection-baseline.md)。**注意**：本结果不是 Nitro API 基线，未包含缓存、响应编解码或 ofetch 重试。既有 API 基线在隔离 Linux 环境的烟测存在预热失败或部分返回，不具备跨场景的对照证据。生产并发配置不变；完整 API 对照、重复实验和缓存数据仍待补齐。

### N4-D（阶段二，P1）：新闻事件质量与稳定标识

- 基于 `shared/news-insights.ts` 已有的 URL 规范化、关键词和并查集聚类增强事件匹配，不重复建设 TopicEvents。先构建至少 200 对标注样本，再加入项目实体、版本号、事件类型及时间窗口约束。对不确定候选可选用语义相似度，但必须独立评测。
- 防止依靠弱关键词通过并查集链式误合并。定义持久的 `eventId` 与旧 `topicEvents.id` 兼容策略；更新后事件标识不因一条新报道而改变。
- 验收：报告 Precision/Recall、中文/英文报道、跨版本和安全事件的误合并/漏合并。保持用户关注、已读、收藏与现有 v1 响应兼容。

2026-11-23 已完成 N4-D 首个实现切片。事件候选现在使用实体、版本号、事件类型和 7 天时间窗口约束，并在组级合并前检查稳定锚点，避免弱关键词链式合并。新增 200 对确定性标注样本，包含中文、英文、跨版本和安全事件场景。当前样本 Precision 为 1.00，Recall 为 1.00。`TopicEvent.id` 保留旧 URL 集合哈希，新增稳定 `eventId` 供后续持久化使用。真实来源人工标注、事件回填和数据库索引仍属于后续工作。

### N4-E（阶段三，P1/P2）：增量文章索引与可选混合检索

- 保留当前按来源 JSON 列表的缓存表与快速读取路径。新增文章级持久化、来源映射和事件关联；按规范化 URL、原始 ID 和内容指纹做幂等 Upsert。索引构建失败不得阻塞既有新闻 API。
- 先用 Node SQLite FTS5 建立 BM25/全文基线，再核对 Pages D1 和 Electron 平台能力；中文分词及短查询限制应独立测试。仅在离线标注数据证明增量价值后，引入可选 Embedding、ANN 与 RRF 排名融合。
- 验收：历史记录查询正确、重复采集幂等、迁移/重建及回退可执行、索引大小与查询 P95 有数据，并验证 Node/Pages/Electron 的明确能力边界。

2026-11-23 已完成 N4-E 首个 Node SQLite 切片。新增文章记录、来源映射、规范化 URL、原始 ID、内容指纹和可选 `eventId`。缓存写入会尝试幂等 Upsert，文章索引失败只记录警告。Node better-sqlite3 已验证 FTS5 建表、启动缺行重建、文件重启持久化、失败回退、英文查询、中文短查询模式、事件关联和 `/api/v1/articles/search`。1,000 篇测试文章、200 次查询的本地基准为 SQLite 文件 806,912 bytes、P95 0.184 ms，复现命令为 `pnpm performance:article-index`。Pages D1 的 FTS5 兼容性已有官方文档依据，但目标 D1 尚未实测。Electron 仍使用 JSON 缓存，不接入该索引。真实 D1 验收和中文分词质量继续作为后续切片。

2026-11-23 线上只读探针确认 `https://news.likanug.top` 的 OpenAPI 已发布文章搜索接口。部署健康接口返回 HTTP 200，但缓存状态为 `unavailable`。文章搜索返回 HTTP 503，线上 D1 读写和重启持久化仍未验收。

Cloudflare API 检查确认 `latestnews` D1 数据库已绑定到 Pages 生产配置的 `LATESTNEWS_DB`。部署 `026f15c4` 的所有阶段成功，健康接口缓存状态为 `ok`。D1 已创建 `articles`、`article_sources` 和 `article_search` 表，采集写入后各有 16 行。重试部署后，`/api/v1/articles/search?q=Nvidia` 返回 `searchMode: "fts"` 和 1 条结果，线上 D1 读写、FTS5 和重启持久化已取得证据。

### N4-F（阶段三补充，P1）：事件标识持久化与一致性（2026-11-25）

基于 `1a3240d`，补齐 N4-D/N4-E 的历史报道回填边界。共享聚类算法仍计算候选标识；服务端从已索引文章的事件关联中复用唯一已有 ID。使用单条 SQLite 语句原子地为未关联文章赋值，禁止覆盖已关联文章；出现多个已有 ID 时保留原关联，返回候选 ID，不自动合并。无索引、索引故障和离线计算保留候选。兼容旧 `TopicEvent.id`、v1 字段及现有表，不执行迁移。

- 验收：更早报道、部分来源、隐藏报道、重复请求、冲突、并发交错、150 篇文章的单组绑定、文件数据库重开、故障回退及洞察/文章查询一致性。
- Linux 隔离工作树，Node 22.23.4、pnpm 12.21.0、better-sqlite3 13.0.3（SQLite 3.53.4）。专项 5 个文件 31 项、全量 92 个文件 495 项通过；lint、Node/Web 与 Electron 类型检查、Node 构建、Pages 构建与产物检查通过。冻结依赖从现有缓存安装；构建跳过在线图标抓取。并发用例是本地连接上的调用交错，不是分布式压力试验。
- 目标 D1 的 SQL 兼容、并发及真实持久化尚未验证。此切片不处理无重叠文章的跨窗口匹配、旧冲突修复、哈希冲突或客户端离线 ID 协调，不声明全局事件 ID 保证。
- 回退仅撤销本切片代码，不删除文章或迁移表。下一步在隔离 D1 绑定验证后，再评估事件注册表、真实来源标注和中文查询质量。

2026-11-25：N4-F 已由 [PR #8](https://github.com/bruceblink/LatestNews/pull/8) 合并至主线 `88e0a69`。Miniflare 4.20260730.0 的本地 workerd 使用兼容日期 2026-08-06（生产为 2026-11-23），验证实际 Pages 构建产物的洞察与 FTS 查询、历史回填、部分来源、隐藏报道、150 篇关联、10 组重叠并发及重启持久化。未写入生产 D1，未宣称生产分布式并发验收。

### N4-G（阶段三补充，P1）：事件注册表和历史查询（2026-11-25）

基于 N4-F 主线 `88e0a69`。新增 `news_events` 表和文章事件成员索引，保留原 `articles.event_id` 作为成员关系。初始化幂等回填旧 ID；SQLite 触发器在文章关联的同一条 SQL 语句中注册新 ID。不重算、不覆盖原有标识。注册时间是注册表写入时间，不代表事件发生时间。

- 新增只读 `GET /api/v1/events/{eventId}`，默认 30、最多 100 条，使用 `nextCursor` / `after` 按文章主键分页。返回历史文章及来源映射，不依赖当前来源缓存，不引入新的写入 API。更新共享响应类型、节点清单、OpenAPI 和 API 文档；旧 API 行为不变。
- 旧数据库需使用 `INIT_TABLE=true` 完成一次加法式 schema 初始化，再按运维策略设置为 false；表或旧成员回填不可用时返回 503，未知事件返回 404。普通来源读取、文章索引及 FTS 故障边界保留。
- 验收：Linux，Node 22.23.4 / pnpm 12.21.0，94 个 Vitest 文件 501 项通过（N4-F 基线 495，新增 6 项）。ESLint、Node/Web 与 Electron 类型检查、Node 和 Pages 生产构建均通过；实际 Node HTTP 产物使用临时 SQLite 验证标识、历史分页、缓存删除、节点清单和 OpenAPI。实际 Pages 产物使用本地 D1 验证旧 schema 迁移、150 篇文章的 100/50 分页、10 组并发关联、冲突保护、缓存删除、重启持久化及 503 回退。复现见[事件注册表验收](docs/performance/news-event-registry.md)。构建跳过在线图标抓取，未触碰生产数据库。
- 限制：本切片不自动合并冲突、不解析别名、不推断无共同文章的跨窗口关系，不改变候选哈希算法；分页不是固定快照或发布时间排序。后续应先基于真实新闻人工标注评估错误合并风险，再实现显式合并与别名。目标 D1、Web/Electron UI E2E 和大数据量性能另行验收。
- 回退：撤销代码和新 API，保留数据库表、触发器和文章关联；不删除已注册 ID。如果另行清理新表，必须先按批准的迁移流程移除依赖触发器并备份。

### N4-H（阶段三补充，P1）：真实新闻标注与聚类质量基线（2026-11-25）

基于 N4-G 主线 `4f8fed4`，新增真实 RSS/Hacker News 语料、离线评测脚本和回归测试。73 条报道记录（70 个规范化原文 URL）、43 个初步事件标签、6 个采集渠道，按近期报道、软件发布、安全公告分组，共 1,038 个配对（59 正例）。标签为助手初标，尚未独立人工复核；定向样本不代表生产准确率。

- 主线整组聚类 TP/FP/FN/TN 为 44/3/15/976，Precision 93.62%、Recall 74.58%、F1 83.02%；独立配对分别为 84.00%、71.19%、77.06%。8 个中英文正例仅召回 4 个。报告难例、跨来源、不同原文 URL、输入顺序和 HN 时间敏感性。
- 对照试验仅将 AI 加入事件通用词表：FP 从 3 降为 2，FN 从 15 增为 16，F1 从 83.02% 降为 82.69%；候选撤销，不改变生产规则。回归测试要求固定初标集的 FP 与 FN 都不增加。
- 验收：Node 22.23.4 / pnpm 12.21.0，95 个 Vitest 文件 505 项全部通过（新增 4 项），ESLint、Node/Web 与 Electron 类型检查通过。
- 复现命令 `pnpm performance:news-events`，详情见[真实新闻事件质量基线](docs/performance/news-event-real-quality.md)。不新增运行时依赖或 API，不写入生产数据库。
- 后续先独立人工复核标签、补充跨语言和同产品不同动作的样本并建立保留集，再评估实体别名、事件类型和版本规范化。显式事件合并、别名与跨窗口关联在独立 PR 中实现；不自动改写已持久化事件。中文检索与相关性排序另行评估。

### N4-I（P1）：显式事件关系与别名（2026-11-25）

新增 `news_event_aliases`（原 ID、规范 ID、审核人、证据、批准时间）。仅允许本地运维显式批准；不开放公共写接口。只读对比两条已注册事件的有限成员标题、原文 URL、时间和共享词，结果为待审核证据，不自动打分或合并；支持人工选择不重叠时间窗口的事件。数据库约束拒绝未知 ID、循环、链式别名及改写已有批准记录。保留原文章关联；已批准别名的历史查询聚合成员，洞察协调按规范 ID 处理，未知/未批准冲突仍保留候选。历史 API 保留请求 ID，可选返回 canonicalEventId；文章搜索中的 eventId 仍为原始关联。

- 验收：Node 22.23.4 / pnpm 12.21.0，全量 96 个文件、510 项测试通过（新增 5 项），lint、Node/Web/Electron 类型检查、Node 与 Pages 构建通过。本地 workerd D1 脚本验证显式别名、循环拒绝、规范关联及重启持久化；仍使用兼容日期 2026-08-06，不代表生产 D1。
- 运维接口及边界见[事件关系审核](docs/performance/news-event-aliases.md)。部署先用 INIT_TABLE=true 初始化附加表；旧 schema 仍支持原有历史查询。没有自动跨窗口识别、自动合并或生产写入，N4-H 的独立人工复核和保留集依然待补。若需要撤销批准，须备份并审核已新增的规范成员；代码回退保留原关联和别名表。

### N4-J（P1）：中文标题检索与相关性排序（2026-11-25）

保留英文 FTS5/BM25；中文、混合词和字面符号使用有界参数化子串查询。避免 FTS 命中部分中文标题后提前返回，支持空白分词 AND、标题优先排序、原有 source/since/limit 过滤及确定性主键排序。q 最大 256 UTF-16 code unit；兼容既有 searchMode。没有新增索引表或依赖。

- 基于 N4-H 73 条真实报道和 15 个初标查询，与 N4-I 主线 df813df 对照：TP/FP/FN 从 13/0/8 变为 21/1/0；Precision 100% → 95.45%，Recall 61.90% → 100%；300 次内存 SQLite 查询 P95 为 0.369 → 0.375 ms。不能外推生产规模或证明性能改进。中文子串扫描、大库延迟、独立相关性标注、词典分词和语义扩展仍待评估。
- 验收：96 个 Vitest 文件 515 项通过（新增 5 项）；lint、Node/Web/Electron 类型检查、Node/Pages 构建及隔离 D1 中文查询回归通过。详情见[中文标题检索](docs/performance/news-article-chinese-search.md)，复现 pnpm performance:chinese-search。

### N4-K（P2）：混合检索与 RRF 离线评估（2026-11-25）

新增离线字符标题检索器、RRF 排名融合与质量评测命令 pnpm performance:hybrid-search。不依赖外部服务或模型。以 N4-J 主线 a519d3f 实际 ArticleIndex.search 为基线，复用 73 篇报道，固定 21 个新初标查询（45 个相关标签，4 个无答案），候选深度 20、返回深度 5。字符通道为加权 N-gram 字面近似检索，不是语义向量或 ANN。

- 主线/字符/RRF 微召回率@5 分别 48.89%/66.67%/66.67%，微精确率 100%/76.92%/76.92%，nDCG@5 0.6746/0.8584/0.8584。21 个 RRF 与字符通道排名完全相同。每方法 420 次本地热查询 P95 0.495/0.075/0.563 ms；不含建库、HTTP 与增量更新。非独立标签，不证明生产质量或大规模性能。
- 验收：97 个 Vitest 文件 519 项通过（新增 4 项）；ESLint、Node/Web/Electron 类型检查通过。本次仅离线评测，无运行时代码变更，不重建或部署生产产物。
- 结论：没有证据证明 RRF 相对最佳单通道的增益，暂不引入生产混合检索、Embedding/ANN 或外部依赖。继续保留 N4-J 生产路径。详见[混合检索评估](docs/performance/news-hybrid-retrieval.md)。N4-I/J/K 开发切片结束；完整 N4-C API 对照、N4-H 独立复核/保留集、生产 D1 和规模化检索性能等仍需按原计划单独验收，不将离线评测视为生产验收。

### 切片通用交付、顺序与安全限制

历史交付顺序为 N4-B 计划 PR → 审阅与合并 → N4-B 代码 PR → N4-C 基准 PR → N4-D → N4-E → N4-F → N4-G → N4-H → N4-I → N4-J → N4-K。当前后续执行顺序见第 2 节。阶段一仅包括 N4-B；N4-C 需要单独的对照测试与评审。每个 PR 包含影响文件、用例、实测与未测项、向后兼容声明及回退策略。运行 `pnpm lint:check`、`pnpm typecheck`、`pnpm test --run`，影响构建时运行 `pnpm build`；基准脚本需在隔离缓存和回环网络下运行。

不得擅自配置 Exa Key、启用付费服务、改动现有定时技术简报、变更部署密钥或生产容器。未经完整评估不引入独立 Rust 检索服务、外部向量数据库或新 Agent Runtime。
