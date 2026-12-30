<!-- AI AGENTS: When modifying this project, keep AGENT-README.md in sync. -->

<div id="readme-top"></div>

# Re:Mark

[English](./README.md) | [简体中文](./README.zh-CN.md)

> **纯粹的浏览器原生书签同步与即时搜索扩展，基于你的私有 GitHub Gist。** 在 Chrome、Edge 与 Firefox 间无缝同步书签，无第三方服务器、无 AI 外部依赖、无宽泛网页权限。

---

## 目录

- [核心特性](#核心特性)
- [快速开始](#快速开始)
- [使用说明](#使用说明)
- [配置项](#配置项)
- [隐私与权限](#隐私与权限)
- [开源协议](#开源协议)
- [AI 代理文档](#ai-代理文档)

## 核心特性

- **原生书签优先与增量更新**：直接读写 Chrome、Edge 与 Firefox 原生书签树，动态适配跨浏览器根目录，拉取与合并时采用增量 Diff 更新，保留未改动书签的原生 ID 与添加时间。
- **智能同步与 ETag 自动刷新**：在浏览器启动、打开弹窗（60 秒 TTL）与定时周期（默认 15 分钟）通过 HTTP `If-None-Match`（`304 Not Modified`）零配额探测远端变更；默认开启自动静默拉取（可在设置中切换为仅徽标提醒），支持「发现已有 Gist」、一键智能同步以及瞬时网络/限流故障指数退避自动重试。
- **真三方合并与防误删保护**：本地记录上次同步基线快照，合并时精准保留双端删除操作并展示增删改预览；检测到异常大幅缩水（如清空或减少 ≥30%）时自动拦截上传；每次覆盖、合并、恢复或清空前自动保存一份本地快照，支持一键撤销（Undo）。
- **精准故障与 Token 过期提醒**：区分 `401` Token 过期、`403` 权限不足、`404` Gist 不存在、速率限制、防误删拦截与网络异常；工具栏状态徽标持久可见（`×`/`!`/`↻`/`↓`），设置页内置最近 25 条同步活动日志，并提供直达设置页的系统通知与弹窗修复条。
- **处处即开即搜（弹窗 + 地址栏 Omnibox）**：400×520 固定 App Shell 弹窗，打开即聚焦搜索框，支持最近添加与文件夹筛选条、Chrome/Edge 离线 Favicon（Firefox 自动回退本地域名首字母徽章）、悬停复制/后台打开、键盘导航（`↑`/`↓`、`Enter`、`Cmd/Ctrl+Enter`）、全局快捷键 `Alt+Shift+B` 及地址栏输入 `rm <关键词>` 快速检索。
- **JSON 与标准 HTML 双向备份恢复**：支持导出与导入 Re:Mark JSON 快照及浏览器通用的 Netscape HTML 书签文件，恢复前严格校验结构。
- **自适应界面与多语言切换**：支持即时生效的 **跟随系统 / 浅色 / 深色** 主题与 **自动 / English / 简体中文** 界面语言。

## 快速开始

### 环境要求

- Node.js `>=22.12.0 <23`
- [Bun](https://bun.sh) `>=1.1`

### 安装方式

#### 方式一：Chrome 网上应用店

直接访问 [Chrome 网上应用店 - Re:Mark](https://chromewebstore.google.com/detail/remark/pddjamjepimjeemnpmbhgcfkbkplnfkk) 安装。

#### 方式二：源码构建

```bash
git clone https://github.com/mgrsc/Re-Mark.git
cd Re-Mark/extension
bun install
bun run build          # Chrome / Edge -> extension/.output/chrome-mv3
bun run build:firefox  # Firefox       -> extension/.output/firefox-mv2
```

- **Chrome / Edge**：访问 `chrome://extensions/`（或 `edge://extensions/`），开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `extension/.output/chrome-mv3`。
- **Firefox**：访问 `about:debugging#/runtime/this-firefox`，点击「临时加载附加组件」，选择 `extension/.output/firefox-mv2/manifest.json`。

### 验证测试与类型检查

```bash
cd extension
bun test
bunx tsc --noEmit
```

## 使用说明

1. 点击扩展弹窗右上角设置图标进入 **Re:Mark 设置**（也可随时按 `Alt+Shift+B` 打开弹窗）。
2. 生成具备 `gist` 权限的 GitHub Classic Token（或授予 **Gists: Read and write** 的 Fine-grained Token），填入 **GitHub Token**。
3. **Gist ID** 首次使用可留空（首次上传自动创建私有 Gist）；在第二台设备同步时可点击 **查找已有 Gist** 一键选择，或手动粘贴 Gist ID。
4. 点击 **测试连接** 验证账号与 Gist 权限后，点击 **保存设置**（或直接点击 **保存并立即同步**）。
5. 随时按 `Alt+Shift+B` 打开弹窗即时搜索、按最近或文件夹筛选、点击一键 **同步**，或在浏览器地址栏输入 `rm <关键词>` 快速直达书签。

## 配置项

所有配置仅保存在本机 `browser.storage.local`：

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `githubToken` | `""` | 具备 `gist` 权限的 GitHub Token（仅用于访问 GitHub 官方 API） |
| `gistId` | `""` | 可选已有 Gist ID；留空则在首次上传时自动创建私有 Gist |
| `autoSync` | `false` | 开启后在书签变动防抖延迟结束后自动上传 |
| `syncDelay` | `5` | 自动上传前等待分钟数（`1`–`60`） |
| `autoPull` | `true` | 开启后当本地无独立修改且远端更新时自动增量静默拉取；关闭后仅显示待更新徽标提醒 |
| `remoteCheckInterval` | `15` | 定时通过 ETag 检查远端变更的间隔分钟数（`0` 为关闭，或 `5`–`180`） |
| `theme` | `"system"` | 外观主题：`system`（跟随系统）、`light`（浅色）或 `dark`（深色），即时生效 |
| `language` | `"auto"` | 界面语言：`auto`（跟随浏览器）、`en` 或 `zh`，即时生效 |

## 隐私与权限

完整隐私声明见 [extension/PRIVACY.md](./extension/PRIVACY.md)。本扩展仅申请 `bookmarks`、`storage`、`alarms`、`notifications`、`favicon`（仅 Chrome/Edge 读取本机离线缓存图标）、`omnibox`（地址栏 `rm` 本地搜索），以及 `api.github.com` 与 `gist.githubusercontent.com` 域名访问权限。

## 开源协议

[MIT](LICENSE)

## AI 代理文档

架构说明、模块职责、错误码与测试命令请查看 [AGENT-README.md](./AGENT-README.md)。
