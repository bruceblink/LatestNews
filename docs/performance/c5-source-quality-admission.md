# C5：固定部署来源质量观察准入

本切片只修改采样、报告和测试工具。不启动公网定时任务，不改动应用运行时、部署、D1、现有来源策略或 Release。

## 1. 目标与证据边界

旧报告按 origin 和 sourceId 汇总；run.commit 只表示采样工具提交。相同域名可能指向不同部署，重复 JSONL 行会增加原始统计数量，少量有效时间可能掩盖大量缺失时间。因此旧报告仅作为描述性数据。C5 是否满足准入条件以新增 acceptance 字段为准。

正式观察开始前，必须经授权通过 Cloudflare Get Pages Deployment API（GET /accounts/{account_id}/pages/projects/{project_name}/deployments/{deployment_id}）获取指定成功部署。核对 Git 仓库、完整 commit SHA、部署 ID、成功完成时间和实际返回的 URL。只保存以下脱敏字段，不保存 API Token、环境变量或原始完整 API 响应。

```json
{
  "success": true,
  "result": {
    "id": "12345678-1234-4234-8234-123456789abc",
    "short_id": "12345678",
    "project_name": "latestnews",
    "url": "https://12345678.latestnews-example.pages.dev",
    "is_skipped": false,
    "latest_stage": {
      "name": "deploy",
      "status": "success",
      "ended_on": "2026-12-01T00:00:00Z"
    },
    "deployment_trigger": {
      "type": "github:push",
      "metadata": {
        "commit_hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "commit_dirty": false
      }
    },
    "source": {
      "type": "github",
      "config": { "owner": "bruceblink", "repo_name": "LatestNews" }
    }
  }
}
```

以上为合成示例，不代表可访问的部署。Pages 可能分配带后缀的项目域名，因此使用实际 API URL 而非按项目名称拼接。只允许带 deployment short_id 的精确 HTTPS Pages 地址，不允许分支别名、主域名、路径、凭据、查询或重定向。仅接纳干净的 GitHub push 成功部署；手工上传、ad_hoc、跳过或失败部署不作为此模式下的证据。部署记录是由操作人员从已授权 API 获取并核对的输入；本地 JSON 文件不是签名证明，工具不能自行认证其真实性。正式验收时应再次只读核对同一个部署 ID 和 sourceCommit。

## 2. 操作方式

只在获得明确公网采样授权之后执行，使用干净的采样工具 Git 工作区、固定版本和独立日志目录。以下命令是复现模板，本次未执行任何公网采样。

```sh
pnpm source-quality:sample --deployment-proof /secure/pages-deployment.json \
  --samples 169 --interval-ms 3600000 \
  --output .data/source-quality/c5-samples.jsonl
pnpm source-quality:report --deployment-proof /secure/pages-deployment.json \
  --input .data/source-quality/c5-samples.jsonl \
  --output .data/source-quality/c5-report.json
```

169 个每小时轮次覆盖至少七天的首尾间隔，实际每轮还包括采集耗时。也可以分段手动执行，前提是同一来源的实际请求开始间隔至少 15 分钟，且请求不重叠。工具不创建任何后台调度。不得同时运行多个采样进程，不得用其他部署样本补齐缺失记录。保留失败记录，不回填伪造数据。若明确使用 --origin，必须与部署证据中的 URL 相等。采样 run 记录采样工具 Git 版本和独立 deployment 身份。旧 JSONL 仍可解析，缺少部署证据的报告显示 acceptance.status=not-evaluated，不用于 C5 正式验收。

## 3. 门禁

- 仅在明确部署 URL、指定观察窗口和当前观察清单内统计；列出窗口/地址/清单外排除数量。目标部署内缺少 run/round、部署身份不符、工具工作区不干净、间隔设置不足、非法状态/计数、时间不一致等证据阻断验收。
- 同一 run ID、round、sourceId 的完全一致副本只计一次；相同键的冲突记录立即拒绝。检查不同 run 的实际请求开始间隔及重叠；发现高频或并发重复尝试时阻断，不挑选成功样本。
- 每个当前清单来源至少 96 条独立有效尝试，首尾实际跨度至少 7 天；失败保留在分母。健康成功率至少 90%，健康非空率至少 80%，有效最新发布时间 P95 新鲜度不超过 24 小时。success/cache/empty 按健康 API 响应计，degraded-cache/stale-cache 与错误计失败；此指标不是上游直连成功率。
- 新鲜度覆盖门禁为全部独立尝试中健康非空且具有可核对最新发布时间的比例至少 80%。这是样本级覆盖，不是每条新闻的时间字段覆盖率；后者另行记录。时间不得晚于采样时刻，新鲜度必须等于两者差值。缺失时间不补造。
- acceptance.status 为 blocked、insufficient-data 或 eligible-for-review。后者仅表示输入证据和量化门禁满足，仍需维护者重新核对部署记录、来源策略、完整样本、权限及生产验收，不是 C5 已完成。指定证据后报告先保存，再在未满足时返回退出码 2；未指定证据时保留历史描述性报告行为。

## 4. 响应契约复验（2026-12-15）

采样器必须复用客户端的单源 API 响应契约，校验请求来源身份、响应状态、元数据计数及每条新闻的字段与 URL，不能只依据 HTTP 200 和数组长度判断健康。非法响应或非法 JSON 记录为 invalid-response、零条目，不保留正文或伪造时间；合法的空结果、缺失或未来发布时间仍按原规则处理。现有响应字节预算和超时不变。

新采样 run 记录 responseContractVersion=1，严格准入要求该字段；旧采样记录继续可读并允许描述性统计，不得回填该字段或混入新准入窗口。该字段表示工具采用的契约版本，不是签名或上游真实性证明。无需启动公网采样即可通过离线夹具及本地 CLI 验收。

本地复验：旧实现新增 8 项失败回归；修复后 7 个专项文件、69 项测试通过。Node 24.24.0 全量 135 文件、798 项通过（首次同时执行 lint、类型检查及全量测试时出现 7 项超时与 1 项清理 hook 超时；独立复跑使用 --maxWorkers=2，保持原测试超时、断言与覆盖范围）。ESLint、Node/Web/Electron 类型检查及 Git diff 检查通过。

## 5. 逐条发布时间覆盖（2026-12-15）

在通过单源响应契约校验后，采样器按返回条目记录 publishedItemCount：仅统计明确 pubDate 可规范为正整数 UTC 毫秒且不晚于 sampledAt 的条目。缺失、无法解析、未来时间及非正时间均不计入有效发布时间；不使用 updatedTime 或其他元数据补造 pubDate。同一时间或同一新闻在不同采样中出现时，按条目观测次数计数，不是全站去重文章数。有效空响应记录 0，失败响应不记录该字段。原最新发布时间与新鲜度沿用同一组有效时间。

每来源窗口新增 publicationTimeCoverage：

- measuredNonEmptySampleCount、unmeasuredNonEmptySampleCount：有测量与无测量的非空样本数量。
- measuredItemCount、unmeasuredItemCount：相应条目观测数量；旧 JSONL 缺失 publishedItemCount 表示未知，不计作有效或缺失时间。
- publishedItemCount、missingPublicationTimeItemCount：已测量条目中的有效时间和缺失/无效时间观测数量。
- measuredItemCoverage：publishedItemCount / measuredItemCount；分母为零时省略该值（未知，而非 0%）。混有旧记录时，这一比例仅适用于已测量子集，并非全窗口的真实覆盖率。

报告原始描述性窗口可包括降级缓存条目；严格准入窗口继续将降级、陈旧缓存和失败按不健康处理，不将其条目计入严格窗口的逐条覆盖率。相同 run/round/source 的副本去重仍由严格准入完成。接受已存在的契约版本 1 数据，不回填新字段，不将统计缺失等同于实际新闻时间缺失；若已提供新字段，则拒绝超量、非整数、负数及与 freshnessMs/newestPublishedAt 矛盾的证据。

例如 30 条新闻仅 1 条有时间，样本级 freshnessCoverage 仍可为 100%，条目级 measuredItemCoverage 则为 1/30（3.33%）。这是合成示例，不是公网观测。原样本级 80% 门禁及其他阈值不变，新增比例用于定位掘金等来源时间字段缺失，不代表已取得逐条时间质量 SLO 或七天观测通过。回退只撤销工具变更，不修改历史采样。

本地回归：18 项失败断言先在旧实现复现，修复后 7 个专项文件、82 项测试通过；全量 135 文件、811 项测试通过（Node 24.24.0，两个工作进程，原超时不变）；ESLint、Node/Web/Electron 类型检查和 Git diff 检查通过。CLI 通过本地回环服务器验证采样 JSONL 和报告统计的一致性；没有公网采样或生产状态变更。

## 6. 验收

新增合成七天窗口、真实 Pages 域名形态、部署混合、冲突副本、实际间隔、覆盖不足、缓存降级及命令行拒绝回归。真实 Cloudflare API 只读核查确认既有正式部署的域名确有项目后缀；隔离手工部署的 trigger 为 ad_hoc，故不混入观察模式。此次不产生真实七天观察结果；C5-B 二次部署应用级 persistence、原生恢复及 C5 真实来源观察仍未关闭。回退只撤销本切片的工具和文档，不改写原始 JSONL。

本次本地环境：Node.js 24.24.0；使用 C5-B 同一已安装依赖目录。6 个来源质量专项测试文件、47 项测试全部通过；全量 131 个 Vitest 文件、760 项测试全部通过；ESLint、Node/Web/Electron 类型检查和 Git diff 检查通过。已用真实历史正式部署 API 的脱敏字段调用解析器，确认接受实际带后缀的固定 URL；未向该 URL 发送来源采样请求。远端 CI 及真实长周期观测另行验收。
