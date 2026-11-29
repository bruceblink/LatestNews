# N1-D：v0.9.1 正式资产验收与更新清单校验加固（2026-11-29）

## 基线和范围

开发基线 `8f78f36fdc6f841325d8ae9743767c5f0622248c`。正式 [v0.9.1 Release](https://github.com/bruceblink/LatestNews/releases/tag/v0.9.1)，ID 459576292，2026-11-26T16:23:27Z 发布，immutable=true；远端 tag 指向 `4a28eabcc9fd169564465f8765d5706a78644f37`。版本与开发提交分别记录，不重新发布或改动任何已有资产。

环境：隔离 Linux x64、Node 22.23.4、pnpm 12.21.0。最新 main 的冻结依赖离线安装成功，原基线 119 文件 665 Vitest 通过。

## 新发现：发布更新清单校验缺口

旧 `scripts/verify-update-assets.mjs` 校验被列举文件的 SHA-512 与大小，但 CLI 默认只要求三份清单；没有校验 legacy path/sha512 是否指向 files[0]，没有绑定清单到实际平台/架构，也未拒绝重复或不完整的文件列表。实际合并脚本已经显式要求四份清单并生成正确的 fallback；这项缺陷是独立验证器未能拒绝不一致输入，**不是 v0.9.1 已发布资产损坏的证据**。

在修改前运行新增 8 项测试：合法结构通过，7 个异常测试因为旧验证器错误接受输入而失败。修复后全部通过，再补缺少 DMG blockmap 及不同版本安装包的 2 个测试。保持既有 artifact 文件命名和更新机制，兼容目前 macOS arm64 以及既有测试中同时出现 x64/arm64 的输入。

- 默认验证 Windows、macOS、Linux amd64、Linux arm64 四份清单；按照当前版本和目标文件命名校验归属。拒绝重复条目、实际存在但未列入清单的同目标文件。
- 校验 fallback path/sha512 与第一条 files 记录一致。Windows/macOS 共用清单在包含 x64 时保持 x64 fallback，与原 prepareUpdateAssets 策略一致。
- 已有的 EXE/ZIP 分块映射检查扩展至 DMG；未改变差分更新算法。验证失败不生成新的 SHA256SUMS.txt。
- 发布完整库存仍由既有 immutable_release.py 的 expected_files/local_assets 校验；此处不替代库存、来源、签名和不可变约束。

## 正式 v0.9.1 资产验收

| 检查 | 实测 |
| --- | --- |
| GitHub 公开资产 | 18/18 实际下载，1,138,583,446 B；逐件大小和 GitHub SHA-256 匹配 |
| SHA256SUMS.txt | 全部 17 个非自身资产复算通过 |
| 更新清单 | 4/4；8 个引用文件的 SHA-512 和大小、平台/架构归属、fallback 均通过 |
| 分块映射 | 2 个 EXE、ZIP、DMG 均存在且摘要匹配；未实际运行差分升级 |
| 新验证器 | 对下载资产的独立副本运行；新生成 SHA256SUMS.txt 与下载原件逐字节相同 |
| DEB 包元数据 | latestnews-desktop、0.9.1、amd64 / arm64 与文件名一致 |

机器可读资产证据：[n1d-v0.9.1-release-2026-11-29.json](n1d-v0.9.1-release-2026-11-29.json)。通过 GitHub API 获取正式 Release 元数据，使用公开下载 URL 下载实际字节并独立复算，不以摘要元数据本身代替实测。未验证签名真实性、Windows/macOS 原生安装、OCI v0.9.1 镜像或 Docker 容器运行。

## 正式发布包实际运行

- Web.zip 提取至临时目录，运行已发布的 output/server/index.mjs；仅监听回环，使用独立 SQLite。首页、60 个来源目录、deployment health（app 0.9.1、cache ok、articleIndex ok、FTS audit verified、pending/untracked=0）、空库历史搜索 status=ok、SIGTERM 正常退出均通过。第一次测试断言错误使用 data.app 而非 data.checks.app，按实际 API 契约改正后重试通过，不属于应用启动失败。
- Linux amd64.deb 仅使用 dpkg-deb -x 提取，不执行系统安装或 maintainer script。使用既有 published-linux-https-smoke.ts，在 Xvfb 启动正式二进制；version=0.9.1、isPackaged=true、单窗口。临时可信 CA/NSS，实际渲染新闻标题，HTTP 配置被拒绝、原 HTTPS 配置不变；目录、认证能力、洞察和来源健康各一请求，pageerror=0，正常退出。仅隔离宿主使用 --no-sandbox；不代表正式 sandbox、实机托盘或安装/升级/卸载验收。证书工具通过临时提取 libnss3-tools 获取，不修改系统信任配置。
- 对生产部署健康接口的单次公开只读请求从该环境收到 HTTP 403；未定位拒绝来源，不判定线上故障或恢复。未触碰生产 D1、授权刷新、配置、调度或真实账户。

## 验收及回退

最终 120 个测试文件 675/675 Vitest（新增 10 项），33/33 Python 发布守卫、lint、Node/Web/Electron typecheck 通过。未修改应用运行时代码，未重建或替换 v0.9.1 正式资产。后续版本使用新验证器，回退仅涉及脚本和测试。N1-D 仍需原生安装、覆盖升级/卸载、签名、公证、AppImage/ARM64/Windows/macOS 实机、真实 Docker 和目标环境验收；不发布新版本，不提前启用 SyncHub v2、自动归属或混合检索。

复现：下载全部正式资产至独立目录，逐件与 GitHub API digest/size 比对，`sha256sum -c SHA256SUMS.txt`；在单独的资产副本运行 `node scripts/verify-update-assets.mjs <copy>`，用 `cmp` 与原清单比较。正式 Web 包和 Linux HTTPS 测试沿用 [v0.9.0 验收](n1d-v0.9.0-release.md) 的隔离方法，版本指定 0.9.1。
