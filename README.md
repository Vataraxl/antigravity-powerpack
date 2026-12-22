# Antigravity Powerpack

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

面向 Google Antigravity 桌面客户端（Windows x64）的**模块化六合一开源增强套件**：将网络代理、视觉外观、中文界面、Token 遥测、推理强度滑块、Go 后端 512K/1M 上下文扩容与跨版本防更新自愈整合为统一、轻量、无第三方依赖的纯净 Node.js 工程。

---

## 核心特性（6 大可独立开关模块）

| 模块 | 代号 | 核心能力与技术实现 |
| :--- | :--- | :--- |
| **免 TUN 登录与子进程代理** | `proxy` | 注入 Electron/Node/`language_server.exe` 代理环境变量、更新桌面快捷方式 `--proxy-server`，按需从官方 Release 拉取并 SHA-256 校验 `version.dll`（本仓库零二进制托管） |
| **Theme Studio 视觉外观** | `theme` | ~15KB 轻量自研引擎：内置 **曜石毛玻璃 / 极夜极光 / 晨雾微光 / 暖纸护眼 / 官方原生** 5 套主题 + 5 种强调色 + 看图全屏毛玻璃胶囊修复（`Alt+T` 随时呼出面板） |
| **简体中文界面本地化** | `i18nZh` | 自研 Electron 主菜单/托盘/更新器静态补丁 + 基于 `WeakMap` 与 `TreeWalker` 的高性能增量翻译器（严格跳过代码块、终端、编辑器与用户消息正文） |
| **Token 与速度实时看板** | `dashboard` | 借助 Node.js 内置 `node:sqlite` 只读解码会话 WAL 数据库中的 protobuf 元数据：显示上下文占用进度、缓存命中率、思维链/回答分布、TTFT 与流式 `tok/s` |
| **Astra 风格推理强度滑块** | `effortSlider` | 仿 ChatGPT Astra 磁吸交互：底部输入栏迷你滑块胶囊 + 模型弹出面板内嵌宽幅调节卡（支持拖动磁吸、点击直跳与滚轮微调 `低 / 中 / 高 / Extra`） |
| **512K/1M 上下文与规则扩展** | `contextAutofix` | 纯 Node.js 解析 Windows PE32+ 与 Go 1.20+ `pclntab`：通过未引用 setter 跳板将自动压缩阈值由 `256K` 提升至 `512K`（可选 `734K` 或自定义），单规则文件上限放宽至 `1 MiB` |

> **防自动更新机制**：套件会自动向 `dist/updater.js` 注册退出自愈守望器（`--wait-for-update`）。客户端自动更新覆盖原文件并退出后，后台守望器会在新版就绪及旧进程释放锁定的瞬间自动完成全套 6 项恢复，并清理过期旧版后端备份。

---

## 环境要求

- **操作系统**：Windows 10 / Windows 11 x64
- **运行时**：**Node.js >= 22.5.0**（已内置 `node:sqlite` 与原生 `WebSocket`，**无需安装 Python、C++ 编译器或任何 npm 第三方依赖**）

---

## 快速上手

### 1. 克隆并运行一键安装

```powershell
git clone https://github.com/Vataraxl/antigravity-powerpack.git
cd antigravity-powerpack
node bin/powerpack.js install
```

或直接双击仓库内的中文批处理脚本：
- [`scripts/一键安装与修复.cmd`](scripts/%E4%B8%80%E9%94%AE%E5%AE%89%E8%A3%85%E4%B8%8E%E4%BF%AE%E5%A4%8D.cmd)
- [`scripts/查看诊断状态.cmd`](scripts/%E6%9F%A5%E7%9C%8B%E8%AF%8A%E6%96%AD%E7%8A%B6%E6%80%81.cmd)
- [`scripts/卸载并还原官方原版.cmd`](scripts/%E5%8D%B8%E8%BD%BD%E5%B9%B6%E8%BF%98%E5%8E%9F%E5%AE%98%E6%96%B9%E5%8E%9F%E7%89%88.cmd)

> **关于 `language_server.exe` 锁定提示**：如果运行 `install` 时 Antigravity 正在运行，客户端前端补丁会立即通过 CDP 热注入实时生效；后端 `language_server.exe` 因被系统占用会被安全跳过。只需**彻底关闭一次 Antigravity** 后双击桌面生成的 `Antigravity 一键修复插件.cmd` 即可写入 `512K` 上下文扩展补丁。

---

## CLI 常用命令

```powershell
# 全面诊断客户端 ASAR 完整性、CDP 窗口、代理连通性、Go 后端补丁与近期会话水位
node bin/powerpack.js status

# 自定义本地代理端口（例如 Clash / v2rayN 的 7890）
node bin/powerpack.js install --port 7890

# 将后端自动压缩阈值提升至 734,000 tokens（支持 256001..1048576）
node bin/powerpack.js autofix --limit 734000

# 按需单独启用或禁用指定模块
node bin/powerpack.js install --disable theme
node bin/powerpack.js install --enable theme

# 跳过在线拉取 version.dll（仅复用本地文件或纯环境变量代理）
node bin/powerpack.js install --no-download

# 完整还原官方原版 app.asar 与 language_server.exe
node bin/powerpack.js restore
```

可配置模块代号：`proxy` | `theme` | `i18nZh` | `dashboard` | `effortSlider` | `contextAutofix`。

---

## 目录结构

```text
antigravity-powerpack/
├─ bin/powerpack.js                 # 统一 CLI 入口
├─ scripts/                         # Windows 中文双击启动脚本
├─ src/
│  ├─ core/                         # 路径发现、配置中心、ASAR 重建器、CDP 热注入、自愈编排
│  └─ modules/
│     ├─ proxy/                     # 免 TUN 代理环境变量、快捷方式与 SHA-256 官方 DLL 拉取
│     ├─ theme/                     # Theme Studio 样式与热切换面板
│     ├─ i18n-zh/                   # 原创词典、WeakMap DOM 引擎、Electron 菜单/托盘汉化
│     ├─ dashboard/                 # node:sqlite + protobuf 遥测收集与 UI 看板
│     ├─ effort-slider/             # Astra 风格推理强度滑块
│     └─ context-autofix/           # Go pclntab 定位、x64 跳板计划、备份/调档/还原引擎
└─ test/                            # 基于 node:test 的单元测试与冒烟测试
```

---

## 运行测试

```powershell
npm run lint:syntax
npm test
```

---

## 安全、备份与致谢

- 客户端 `app.asar` 原版备份保留于安装目录 `resources/app.asar.stock-backup`；
- 后端 `language_server.exe` 原版备份与 JSON 清单存储于 `%USERPROFILE%\.gemini\agy-patches\`，每次修改前均执行字节与 SHA-256 严格校验；
- 本仓库代码采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) 协议（`LicenseRef-MITNC-1.0`），无任何预编译二进制与私有配置。第三方下载说明与开源灵感致谢详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
