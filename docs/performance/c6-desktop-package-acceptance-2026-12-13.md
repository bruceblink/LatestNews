# C6：Linux 桌面候选安装包内容验收

## 1. 范围与实际环境

2026-12-13，基于开发主线 4e6472a3dd00f35f1be3f31f8d70370a311d1c79，在隔离 Linux x86_64 工作区使用 Node.js 24.24.0、Electron 44.9.0 与现有 electron-builder 配置生成 amd64 .deb。候选仍使用源码版本 0.9.1；它不是已发布的 v0.9.1 资产，也不是新正式版本。没有创建 Tag、GitHub Release 或上传资产。无需远端 D1 或真实生产服务。

本轮执行了独立来源目录生成、五个内置插件打包、Electron main/preload/renderer 构建、独立包清单与许可证准备、图标生成、Linux deb 打包。跳过 favicon 外部采集，使用现有本地资源；不更改受版本控制的文件或生产配置。打包时使用 --publish never。通过 dpkg-deb -x 提取候选包至新建临时目录，不安装系统包、不执行 maintainer scripts，不启动应用。验证完成后清理临时提取目录。

## 2. 实测产物

- 文件名：LatestNews-0.9.1-Linux-amd64.deb
- 字节数：101320260
- SHA-256：b0810b14e9cb805085611d22558db5a3b2f8650b50ced7e337410030516479b1
- deb 控制字段：Package=latestnews-desktop、Version=0.9.1、Architecture=amd64、Installed-Size=295720 KiB。
- app.asar：4050006 字节；SHA-256 866170b2f0f9ace941def586c91fe2727d083bd7682651b699a7bef5e0779167。
- 独立 crawler worker：SHA-256 7a606813f217e9710121bd7248b31cca682e0352f6a7a42ac40d3149aa7b07bb。
- 实际提取包和构建的 linux-unpacked/resources 均通过内容验收，app.asar 摘要一致。提取包的桌面可执行文件具备执行权限，并存在 latestnews-desktop.desktop；Exec 指向 /opt/LatestNews/latestnews-desktop，StartupWMClass=LatestNews。
- 单独复核本次构建生成的 latest-linux.yml：deb 文件名、实际大小和 SHA-512 与清单一致。此项不是下述通用 ASAR 验收工具的输入或检查项。

| 内置采集插件 | 版本 | 工件 SHA-256 |
| --- | --- | --- |
| org.latestnews.pcbeta | 0.1.0 | 42976949fbe674304af4439355a8fd23cbe511cd0437fe049497732a3dc1a25c |
| org.latestnews.anquanke | 0.1.0 | b23825199efe7109eadaad53641cfc807d1fa8ba029b8fdf6a04c8d28a96ba29 |
| org.latestnews.4hou | 0.1.0 | b79e37b328e22137098d9fb995aa6bb8cf6ef5c498a44591d1a265786b4d14dc |
| org.latestnews.juejin | 0.1.1 | ba15f33532a6d829c5c9f44e6bc0a5c1a4f8805841ec003bfc8c134ae47f1a1a |
| org.latestnews.hackernews | 0.1.1 | 69fca919efe4d0e17e09b5ec132272dad5edb9bc2c5678770c3fbdb028e8bb20 |

所有摘要仅标识本次实际产物。不声称字节级可复现构建、发行签名验证或正式资产身份。

## 3. 新增只读内容验收

scripts/performance/c6-desktop-package-smoke.ts 读取已提取的 Electron resources 目录：

- 对照当前源码版本，检查 app.asar 内的包身份、GPL-3.0-only 许可证、空运行依赖、main/preload/renderer 入口和完整许可证内容；拒绝缺失或未打入 ASAR 的必需文件、顶层 node_modules 和重复内置插件目录。
- 检查外部图标、独立 worker 的字节一致性；内置插件集合必须与当前目录完全一致，不允许重新带入退役 FreeBuf 包。
- 使用现有 manifest 解析与工件校验逻辑，比较当前源码中的版本、目标、权限、限制与来源描述，仅允许入口变为 plugin.mjs；核对插件 manifest 和 bundle 的 SHA-256，并返回各插件摘要。
- 工具仅验证内容结构和相应字节/元数据约束，不执行插件、不安装或启动应用、不验证发布者身份，也不证明任意自洽 bundle 由指定源码编译。

复现（Linux amd64，使用专用本地工作区及尚未发布的构建）：

```sh
export LATESTNEWS_SKIP_FAVICON_FETCH=true
pnpm electron:package:linux
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
dpkg-deb -x release/LatestNews-0.9.1-Linux-amd64.deb "$work"
pnpm exec tsx --tsconfig tsconfig.node.json \
  scripts/performance/c6-desktop-package-smoke.ts \
  "$work/opt/LatestNews/resources"
```

实际本轮只构建 deb，使用现有配置：
```sh
pnpm electron:build
pnpm exec electron-builder --projectDir out --config ../electron-builder.yml \
  --linux deb --x64 --publish never
```

在其他平台，可把已提取的 Resources/resources 目录显式传入同一工具；本轮没有取得其他平台实际包的验收证据。

## 4. 回归、限制与后续

新增 8 项离线包装回归，合计 3 个专项测试文件/20 项通过；全量 Vitest 134 文件/778 项、46 项 Release Python 回归、ESLint、Node/Web/Electron 类型检查和 Git diff 检查通过。

electron-builder 输出 desktopName 未设置及 linux.syncDesktopName 的窗口关联提示。此次没有修改打包器配置，尚未验证实际桌面环境的窗口关联、托盘、冷启动、安装、升级、卸载及用户数据保留。按用户 2026-12-13 最新指令，这些实机与逐平台安装包提取检查仅作为可选证据，不再作为开发或版本准备门禁；以编译及现有自动化回归通过为准。独立质量审核候选仍为 blocked-draft，不能由自动测试代替真实双人盲审。正式 Release 门禁保持不变。
