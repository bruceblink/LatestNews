# CI 优化与触发器验收（2026-12-13）

## 1. 实际基线

基线为 main d29a52fca921d12ed0e357c776ae4f3ead10aa0c。读取 GitHub Actions 主线 run 49100610798、49100610786 的公开 job/step 时间记录。下表为实际经过时间，不是计费分钟或未来优化结果。

| 作业 | 耗时 |
| --- | ---: |
| Windows desktop | 255 s |
| Windows 共享代码检查与构建 | 89 s |
| Windows 重复构建与安装器打包 | 107 s |
| Windows 安装器上传 | 5 s |
| Web Chromium E2E | 206 s |
| Electron E2E | 50 s |
| Crawler host smoke | 67 s |

Windows 作业的第二次构建、打包和上传合计 112 s，占该次作业的 43.9%。移除这两个步骤的节约为基线估算，不是优化后实测。两个 Linux 作业有重复 checkout、依赖安装、Node/pnpm 与 Electron 显示环境准备。合并后复用环境，可能减少累计 runner 时间；实际整体墙钟时间可能因串行执行而增加。Web E2E 仍独立并行。

## 2. 工作流调整

- Electron desktop：保留 Windows 2022、完整 Vitest、lint、Node/Web/Electron 类型检查、Node 与 Electron 编译及许可证核对。全量 Vitest 已包含原 test:electron 的 4 个文件，不再重复执行该子集。不再在常规 CI 构建和上传 Windows 安装器。
- Playwright E2E：Web 保持独立；Electron E2E 和原 crawler host smoke 合为一个 Ubuntu 24.04 作业，依赖与显示环境只准备一次。保留 Web/Electron E2E、Electron crawler host 和 Docker crawler host 两项 smoke。不使用 continue-on-error；失败的诊断工件保存 3 天，成功步骤仍有 GitHub 日志。使用本地已提交图标避免无关网络请求。
- Electron desktop 与 Playwright E2E：针对 main 的 push 和 pull_request 使用一致的路径白名单。运行时源码、依赖、编译配置、许可证及相关测试仍触发。纯文档、截图、编辑器配置和发布专用 Python 脚本不触发重型检查。纯单元测试或离线 TypeScript 诊断脚本仍触发 Windows 全量检查，不触发 E2E；保守保留全部 test/fixtures 及运行时源码路径。新增构建输入目录时同步维护白名单和测试。
- Release guard regression：仅面向 main 及相关发布脚本、测试、工作流和 package.json；过期运行取消。三个主线工作流的身份不变，package.json 版本变更同时触发三者。正式 Tag 预检仍须核对目标完整 SHA 的三个 main push 工作流最新运行均成功。
- Docker nightly release：保持 19:00 UTC 定时计划和 main 手动入口；只有最近 24 小时实际 Docker 构建输入发生变化才继续自动验证及构建。文档或截图单独修改不触发镜像构建。检查失败不继续。仍可手动运行；并发发布串行化，仅 build job 拥有 packages:write。不更改夜间镜像引用。
- Release：移除全量 Vitest 已覆盖的重复 Electron 测试子集。正式 Tag、五平台构建、Web、双架构镜像运行和签名、更新清单、18 项资产和不可变 Release 门禁全部保留。不修改仓库保护规则或真实部署环境。

## 3. 本地验收

Node.js 24.24.0；新增 6 项 YAML/触发规则回归，完整 135 文件/784 项 Vitest、51 项 Python Release 回归、ESLint、三端类型检查和 actionlint v1.7.7 检查全部通过。实际执行 Nightly 过滤步骤的临时 Git 历史测试：普通 README、crawler-platform/README.md 单独变更跳过；主线模拟运行时修改及手动触发允许；不访问真实发布服务。Git diff 检查通过。

此优化作为已获授权的 v0.9.2 版本准备 PR #66 的后续提交，不另开会与版本准备竞争主线的 PR。未创建 Tag 或 Release，未宣称优化后远端节省比例。应在新提交实际 CI 通过后，再按正式发布规范执行本地 Tag 创建。回退只撤销本轮 CI 工作流和回归测试，不回退已准备的版本字段或历史发布。
