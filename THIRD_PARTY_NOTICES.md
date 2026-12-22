# 第三方组件与灵感致谢声明 (Third-Party Notices & Credits)

本仓库 (`antigravity-powerpack`) 中的所有 JavaScript/CSS 源码、UI 组件、词库字典、测试及二进制解析实现均以 [MITNC-1.0](LICENSE) 协议全新编写；部分功能设计与兼容思路受开源社区先行探索启发，特此致谢并说明第三方二进制的获取边界。

---

## 1. 无内置编译二进制约定 (`version.dll`)

本仓库**不包含**任何预先编译的可执行文件或 `.dll` 二进制文件。

- 当您启用 **免 TUN 代理模块 (`proxy`)** 的 Winsock `version.dll` 注入能力时，本地安装器会：
  1. 优先复用本机已存在的 `version.dll`；或
  2. 从上游项目 [`yuaotian/antigravity-proxy`](https://github.com/yuaotian/antigravity-proxy) 的官方 GitHub Release 下载发布压缩包，并在本地使用 `SHA256SUMS.txt` 严格校验哈希后解压部署。
- 您也可以关闭 `proxy.useDll`，仅使用纯开源的 Electron `session.setProxy` + 子进程环境变量注入，或手动放入自行编译/信任的代理 DLL。
- `version.dll` 的版权与授权遵循其上游发布仓库的原始条款。

---

## 2. 思路参考与开源社区致谢

以下项目为本项目的功能设计、兼容性边界或技术路径提供了宝贵参考（所有模块均已在本仓库内按统一规范重写为轻量、纯 Node.js 原创实现）：

- **免 TUN 进程代理思路**：[`yuaotian/antigravity-proxy`](https://github.com/yuaotian/antigravity-proxy) 与 [`2531565073zzc-ux/antigravity-2.0-no-tun-login-proxy`](https://github.com/2531565073zzc-ux/antigravity-2.0-no-tun-login-proxy)
- **Go 后端 `pclntab` 与 256K 阈值分析思路**：[`TheAutomatic/antigravity-context-autofix`](https://github.com/TheAutomatic/antigravity-context-autofix)
- **轻量 Token 监测与桌面主题注入启发**：[`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer)（MIT）与 [`MCRYII/antigravity-custom-themes`](https://github.com/MCRYII/antigravity-custom-themes)（MIT）
