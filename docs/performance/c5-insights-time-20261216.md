# C5-C 阅读洞察热点发布时间验收

已验收基线：`c0b8145e7d275bd3ff5fb6ef03f473b22ff34a11`（PR #74）。主线 [Electron desktop](https://github.com/bruceblink/LatestNews/actions/runs/49761870216) 与 [Playwright E2E](https://github.com/bruceblink/LatestNews/actions/runs/49761870227) 均成功。

## 问题与实现

- 阅读洞察热点新闻使用独立相对时间格式化器，未来时间被裁剪为“刚刚”，越界值调用 Date.toISOString() 导致整个路由渲染失败；缓存中的越界数值同样触发。
- `HotNewsItem.publishedAt` 由聚合层归一化为 UTC 毫秒。新增 `articleMilliseconds` 校验已归一化数值（正、安全整数、合法 Date 范围），原始来源仍使用 `articleTimestamp` 的秒/毫秒和严格日历解析契约。已归一化数值不再猜测单位，包括早期 Unix 毫秒。
- 两种显示共用格式化核心；保留普通新闻的本地月日格式和阅读洞察的分钟/小时/天数格式。有效时间生成与标签一致的 ISO datetime；未来、越界、负数、分数、错误类型显示“时间未知”，不生成 time 元素。缺失字段保持省略，不伪造时间。
- 使用 PR #74 的共享分钟时钟和可见性监听器。保留来源、排序、阅读行为、缓存策略、API、D1、版本和 Release。对可读取的旧缓存仅作显示层降级，不回填时间、不丢弃有效新闻。未变更聚合评分或快照级时间格式化。

## 本地验证

- 先失败：3 个新增 Chromium 用例均失败；未来条目实际显示“刚刚”，错误远端响应、错误旧缓存均出现 Invalid time value。
- 修复后阅读洞察 20 项 Chromium E2E 全部成功，覆盖正常时间、未来时间、分钟刷新、长时间差、异常远端字段、缓存畸形字段及其他新闻保留；缓存复用不产生额外请求。
- 3 个专项 Vitest 文件、76 项通过；全量 138 文件、897 项通过；上海、檀香山时区各 75 项通过。既有阅读历史/来源详情 8 项 Chromium E2E 通过；ESLint、Node/Web/Electron 类型检查及 git diff --check 通过。

不代表七天真实来源质量、生产部署、远端 D1 或实机验证。
