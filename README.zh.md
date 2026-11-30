# dsh-sync-alan

[![test](https://github.com/L-Y-Zhing-01/dsh-sync-alan/actions/workflows/test.yml/badge.svg)](https://github.com/L-Y-Zhing-01/dsh-sync-alan/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

在多台电脑之间同步 **非官方 DeepSeek Harness（DSH）插件**及其启用状态。云端清单存放在坚果云 WebDAV。

[English](README.md) | 简体中文

`dsh-sync-alan` 是一个 DSH bundle，包含 Host 插件和 **设置 → 插件同步** 页面。它把当前 profile 中已安装的第三方插件记录下来；在另一台电脑登录后安装缺失的可移植插件，并以云端清单的 `enabled` 字段作为启用状态的权威来源。

> 由 `dsh-plugin-sync` 改名而来。清单路径、凭据键、HTTP bridge 和状态目录继续保留 `dsh-plugin-sync` 命名空间，因此已有的云端清单、应用密码和 profile 配置不受影响；安装新包前请先移除旧 bundle。

## 为什么需要它

换电脑后，社区插件通常需要逐个搜索、重装，并重新回忆哪些被禁用。这个插件把状态保存成坚果云 WebDAV 上的一个小 JSON 文件：

- npm / GitHub 插件不再需要“搜索、安装、重启、重复”的手工流程。
- 禁用就是禁用，**禁用不会卸载**。
- 官方 bundle 通过 DSH 安装自带的权威列表排除，不复制名单。
- 本地新增插件在自动禁用或上传前可见。
- 首次同步不会在已有丰富插件生态的电脑上批量禁用插件。

## 要求

- 支持插件 bundle 的 DeepSeek Harness（`dsh >= 0.2.0`）。
- Node.js 18.17+（用于测试和 WebDAV 客户端）。
- 坚果云账号和**坚果云应用密码**。
- 本插件自身必须先安装；它无法在未安装时引导自己。

## 安装

在 DSH 中打开 **插件 → 添加插件**，选择本目录；或执行等价的插件管理器操作：

```text
plugin_manager install_bundle target="<dsh-sync-alan 的绝对路径>"
```

安装后重启 DSH profile，让 Host 和 Client 两部分完全加载。

## 快速开始

1. 登录坚果云网页，进入 **账户信息 → 安全选项 → 第三方应用管理**，生成应用密码。不要使用登录密码。
2. 在 DSH 打开 **设置 → 插件同步**。
3. 保留默认 WebDAV 地址 `https://dav.jianguoyun.com/dav/`，填写坚果云邮箱和应用密码，清单路径保留默认 `/dsh-plugin-sync/dsh-plugin-sync.json`。
4. 点击「测试连接」，再点击「保存连接」。首次测试会在目录不存在时通过 `MKCOL` 创建 `dsh-plugin-sync/`。
5. 如果云端清单为空，按首次同步引导勾选本机插件，确认内联的“新增/更新 N 个插件”提示后上传。
6. 在另一台电脑安装本插件，填写同一组坚果云账号和应用密码，等待登录后的自动拉取。新安装的 Host 插件可能需要重启 profile。

应用密码保存在 DSH 凭据库中，不写进插件配置。默认凭据文件是明文 YAML（`~/.dsh/.credentials.yaml`），只受操作系统文件权限保护。建议为本插件单独生成一个应用密码，以便随时撤销而不影响其他应用。

## 同步内容

云端清单结构：

```json
{
  "schema_version": 1,
  "updated_at": "2026-11-30T06:30:00.000Z",
  "profile_hint": "desktop",
  "plugins": [
    {
      "name": "dsh-free-search",
      "version": "0.9.88",
      "source": { "type": "npm", "spec": "dsh-free-search@0.9.88" },
      "origin": "user-added",
      "portability": "portable",
      "enabled": true
    }
  ]
}
```

- `enabled`：上传时读取本机实际状态写入；拉取时以云端值应用到目标设备。拉取不会用本地值覆盖云端。
- `origin`：`user-added` 或 `bundled`；读取时忽略 `bundled`。
- `portability`：本地路径和 tarball 为 `machine-bound`，npm / GitHub 为 `portable`。本机专用来源不会自动安装，也不会进入可上传列表。
- `schema_version`：目前为 `1`；未知版本会明确报错，不猜测结构。

完整契约见 [docs/CONFIGURATION.md](docs/CONFIGURATION.md) 和 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 同步决策

### 拉取与对齐

| 情况 | 行为 |
|---|---|
| 云端有、本地无、可移植 | 通过 `pluginManager.installBundle(spec, { enabled, saveExact, expected })` 安装，再应用云端 `enabled` |
| 云端有、本地无、本机专用 | 标记「需手动处理」，不安装 |
| 两边都有、版本相同 | 通过 `pluginManager.setBundleEnabled` 应用云端 `enabled` |
| 两边都有、本地版本更高 | 更新云端 `version` 和可移植 `source`，保留云端 `enabled`，再对齐启用状态 |
| 两边都有、本地版本更低 | 标记「版本不一致」；不降级，也不自动升级到云端版本 |
| 本地有、云端无 | 首次同步后禁用但保留安装；可通过 `disableLocalOnly` 关闭该行为 |
| `@deepseek-ai/` scope 但未命中官方列表 | 灰色「待人工确认」；不自动上传、安装或禁用 |

### 版本处理

- 版本比较支持 `1.2.3`、`v1.2.3`、预发布版本和 build metadata。
- 本地版本**更高**：拉取时自动修正云端版本，保留云端 `enabled`。
- 本地版本**更低**：显示本机/云端两个版本，并提供「升级到最新版」。该操作调用 `pluginManager.listVersions()` 和 `pluginManager.updateBundle()`，目标是已发布的最新兼容版本，**不是云端清单里的版本号**。
- 若注册表最新版仍低于云端，插件会保留差异提示，不会假装已经解决。

### 首次同步

当云端清单不存在、为空，或从未成功拉取时：

- 不安装、不禁用、不启用、不覆盖任何本地状态；
- 本地插件保持当前启用状态；
- UI 显示首次同步引导，并要求显式确认上传。

之后的常规拉取才以云端 `enabled` 为权威。

### 上传与移除

- 只有 `user-added + portable + third-party + 云端无记录` 的插件进入上传勾选列表。
- 确认文案明确写出本次新增/更新多少个插件。
- 上传时写入每个勾选插件当前的实际 `enabled`。
- 未勾选的本地插件不进入本次上传，云端旧记录保持不动。
- 已记录且版本相同的插件在本地切换启用状态后，云端行出现「上传状态」按钮。
- 「从云端移除」是独立操作，只删除云端记录，不卸载本机插件。

## 官方插件判定

代码不保存官方名单副本，而是两段式校验：

1. 包名不以 `@deepseek-ai/` 开头 → `third-party`。
2. 以 `@deepseek-ai/` 开头时，作为直接依赖读取 `@deepseek-ai/dsh-official-bundles`，合并以下导出中的包名：
   `PROFILE_TEMPLATES`、`DEFAULT_PROFILE_BUNDLES`、`OPTIONAL_BUNDLES`、`PROTECTED_PLUGINS`、`HIDDEN_BUNDLES`、`ON_DEMAND_BUNDLES`、`RETIRED_BUNDLES`，以及当前版本存在的 `CONNECTOR_BUNDLES`、`EXTENSION_BUNDLES`、`MORE_BUNDLES`、`EXPERIMENTAL_BUNDLES`、`OFFICIAL_ON_DEMAND_CATALOG`。
3. 命中任一列表 → `official`；scope 匹配但未命中，或官方包无法加载 → `suspected-official-needs-review`。

`needs-review` 是 fail-closed 状态，永远不进入自动上传、安装或禁用流程。

## 安全与隐私

- WebDAV 密码保存为 DSH 凭据记录（默认键 `dsh-plugin-sync/nutstore-app-password`），不写入 `package.json`、profile patch、清单或日志。
- Client 永远收不到应用密码，只能看到 `configured` 布尔值。
- 设置页 bridge 会拒绝 Origin 不是 DSH 页面来源的浏览器请求；写操作还要求 JSON 和 `X-DSH-Plugin-Sync: 1`。它是本地管理接口，不是带身份认证的远程 API。
- 清单包含插件名、版本、来源、可移植性、origin 和启用状态；不包含插件配置、API Key、模型设置，也不包含可移植插件的本机绝对路径。
- DSH 凭据文件是明文 YAML。以当前 OS 用户运行的本地进程（包括 Agent 工具进程）不受本插件隔离。
- 默认服务器使用 HTTPS。若改用明文 HTTP，Basic Auth 的安全性取决于该网络。
- 没有基于 ETag 的多写锁，不要在两台机器上同时上传。详见 [SECURITY.md](SECURITY.md)。

## 设置界面

**设置 → 插件同步** 包含：

- 坚果云连接、测试、保存、清除应用密码。
- 自动拉取、自动安装、仅本地禁用、云端 enabled 对齐开关。
- 首次同步引导。
- 云端已记录列表：名称、版本、状态、启用开关、可移植性、版本操作、显式移除。
- 本地未记录列表：仅可上传插件有复选框。
- 状态：已同步 / 仅本地 / 仅云端 / 版本不一致 / 需手动处理 / 待人工确认。
- 内联任务进度、步骤结果、错误详情、重试和最近同步时间。

所有确认都内联展示，自动同步不使用 modal 阻塞。安装需要重启时会提示。

## 限制

- 不迁移插件自身配置、API Key 或模型选择。
- 不自动升级已安装插件；低版本需要显式点击升级。
- 本地路径 / tarball 为本机专用。
- 插件无法安装自己，新电脑需先安装本插件。
- 安装 Host 插件后可能需要重启 profile。
- 没有多写冲突解决。
- 设置 UI 仅 Web；headless profile 仍可通过 Host 服务和账号触发同步。

## 开发与测试

无需构建步骤：bundle 是纯 ESM，`client.js` 是浏览器模块。运行：

```bash
npm test
```

测试覆盖官方判定、清单规范化与合并、本地清单、WebDAV（含坚果云 `AncestorsNotFound`）、首次同步安全、启用状态对齐、版本修正/升级和 AC-04 状态上传。

架构、测试策略和新增存储后端的方法见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 文档

- [配置](docs/CONFIGURATION.md)
- [架构](docs/ARCHITECTURE.md)
- [故障排查](docs/TROUBLESHOOTING.md)
- [开发](docs/DEVELOPMENT.md)
- [发布](docs/RELEASING.md)
- [贡献](CONTRIBUTING.md)
- [安全策略](SECURITY.md)
- [变更日志](CHANGELOG.md)

## 许可证

[MIT](LICENSE) © 2026 L-Y-Zhing-01
