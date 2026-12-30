<div align="center">

<img alt="Re:Mark logo" src="./extension/public/icon/128.png" width="80">

# Re:Mark

**基于私有 GitHub Gist 的跨浏览器原生书签同步与即时搜索扩展。**

[![Release](https://img.shields.io/github/v/release/Mgrsc/Re-Mark?style=flat-square)](https://github.com/Mgrsc/Re-Mark/releases)
[![Build](https://img.shields.io/github/actions/workflow/status/Mgrsc/Re-Mark/build-extension.yml?style=flat-square&label=build)](https://github.com/Mgrsc/Re-Mark/actions/workflows/build-extension.yml)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/pddjamjepimjeemnpmbhgcfkbkplnfkk?style=flat-square&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk)

[English](./README.md) · **简体中文**

</div>

**Re:Mark** 通过你的私有 GitHub Gist 在 Chrome、Edge 与 Firefox 间同步和搜索原生浏览器书签，不依赖第三方服务器、无平台锁定，也不申请宽泛网页访问权限。

## 核心特性

- **原生书签优先：** 直接读写 Chrome、Edge 与 Firefox 原生书签树，支持跨浏览器根目录映射与增量更新，保留未改动节点的原生 ID 与创建时间。
- **ETag 私有 Gist 同步：** 在浏览器启动、打开弹窗（60 秒 TTL）及可配置定时周期内，通过 HTTP `If-None-Match`（`304 Not Modified`）检测远端变更，支持静默自动拉取、已有 Gist 发现与有界退避重试。
- **真三方合并与防误删保护：** 记录上次同步基线快照以准确保留双端删除操作，合并前展示增删改预览，拦截异常大幅缩水（减少 ≥ 30% 或清空），并在每次覆盖、合并、恢复或清空前保存一键 **撤销（Undo）** 快照。
- **精准故障与 Token 提醒：** 区分 `401` Token 过期、`403` 权限不足、`404` Gist 不存在、速率限制与网络异常，配合工具栏状态徽标（`×`、`!`、`↻`、`↓`）、最近 25 条活动日志及直达设置页的系统通知。
- **弹窗与地址栏即时搜索：** 固定尺寸弹窗支持打开即聚焦的多关键词搜索、最近添加与文件夹筛选、离线 Favicon（Chrome / Edge）或域名首字母徽章（Firefox）、键盘导航（`Alt+Shift+B`）及地址栏 `rm <关键词>` 检索。
- **便携备份与恢复：** 支持导出和导入 Re:Mark JSON 快照及浏览器通用 Netscape HTML 书签文件，并在恢复前校验结构。
- **自适应界面与双语切换：** 支持即时生效的 **跟随系统 / 浅色 / 深色** 主题与 **自动 / English / 简体中文** 语言切换。

## 快速开始

### 安装

- **Chrome / Edge：** 直接从 [Chrome 网上应用店](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk) 安装，或前往 [GitHub Releases](https://github.com/Mgrsc/Re-Mark/releases/latest) 下载 `remark-chrome.zip`。
- **Firefox（`>= 109.0`）：** 前往 [GitHub Releases](https://github.com/Mgrsc/Re-Mark/releases/latest) 下载 `remark-firefox.zip`。

<details>
<summary>发布压缩包手动加载步骤</summary>

1. 解压下载的压缩包（`remark-chrome.zip` 或 `remark-firefox.zip`）。
2. **Chrome / Edge：** 打开 `chrome://extensions/`（或 `edge://extensions/`），开启「开发者模式」，点击「加载已解压的扩展程序」，选择解压后的目录。
3. **Firefox：** 打开 `about:debugging#/runtime/this-firefox`，点击「临时加载附加组件」，选择解压目录中的 `manifest.json`。

</details>

### 连接 GitHub Gist

1. 按 `Alt+Shift+B` 打开 Re:Mark 弹窗，点击右上角设置图标进入 **设置**。
2. 生成具备 `gist` 权限的 GitHub Classic Token（或授予 **Gists: Read and write** 的 Fine-grained Token），填入 **GitHub Token**。
3. 首次使用可将 **Gist ID** 留空（首次上传会自动创建私有 Gist）；在第二台浏览器上可点击 **查找已有 Gist** 直接选择已有记录。
4. 点击 **测试连接** 验证通过后，点击 **保存并立即同步**。

## 使用说明

- **弹窗快速检索：** 按 `Alt+Shift+B` 打开弹窗并输入关键词，按 **最近** 或文件夹筛选，使用 `↑` / `↓`、`Enter`（当前页打开）或 `Cmd/Ctrl+Enter`（后台标签打开）导航。
- **地址栏检索：** 在浏览器地址栏输入 `rm <关键词>`，直接匹配并跳转本地书签。
- **手动同步与恢复：** 在弹窗中一键触发 **同步**，遇到三方冲突时预览差异后合并，必要时对最近一次拉取、合并、恢复或清空执行 **撤销**。
- **备份与迁移：** 在 **设置** 中导入或导出 JSON 快照及标准 Netscape HTML 书签文件。

## 配置项

所有配置仅保存在本机 `browser.storage.local`。

| 配置项 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `githubToken` | 是 | `""` | 具备 `gist` 权限的 GitHub Token（仅用于请求 GitHub API） |
| `gistId` | 否 | `""` | 目标 Gist ID；留空时将在首次上传自动创建私有 Gist |
| `autoSync` | 否 | `false` | 开启后在本地书签变动防抖结束后自动上传 |
| `syncDelay` | 否 | `5` | 自动上传前的防抖等待分钟数（`1`–`60`） |
| `autoPull` | 否 | `true` | 本地无独立修改且远端更新时自动增量静默拉取；关闭后仅显示徽标提醒 |
| `remoteCheckInterval` | 否 | `15` | 定时通过 ETag 检查远端变更的间隔分钟数（`0` 为关闭，或 `5`–`180`） |
| `theme` | 否 | `"system"` | 外观主题：`system`（跟随系统）、`light`（浅色）或 `dark`（深色） |
| `language` | 否 | `"auto"` | 界面语言：`auto`（跟随浏览器）、`en` 或 `zh` |

## 隐私与权限

Re:Mark 将设置、Token、快照与同步日志严格保存在本机 `browser.storage.local`，网络请求仅发往 `https://api.github.com/*` 与 `https://gist.githubusercontent.com/*`。扩展仅申请 `bookmarks`、`storage`、`unlimitedStorage`、`alarms`、`notifications`、`omnibox`（`rm`）及 `favicon`（仅 Chrome / Edge 本机离线缓存）。

完整隐私政策见 [extension/PRIVACY.md](./extension/PRIVACY.md)。

## 本地开发

需要 Node.js `>= 22.12.0` 与 [Bun](https://bun.sh) `>= 1.1`。

```bash
git clone https://github.com/Mgrsc/Re-Mark.git
cd Re-Mark/extension
bun install
bun test
bunx tsc --noEmit
bun run build          # Chrome / Edge -> extension/.output/chrome-mv3
bun run build:firefox  # Firefox       -> extension/.output/firefox-mv2
```

架构说明、模块职责、错误码体系与开发参考见 [AGENT-README.md](./AGENT-README.md)。
