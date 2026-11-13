'use strict';

/**
 * Antigravity Powerpack 六合一核心编排器
 * 协调：No-TUN 代理 / Theme Studio / 简体中文界面 / Token 看板 / Astra 滑块 / Go 后端上下文扩展
 * 支持：install (修复/安装)、--auto-heal、--wait-for-update、status (全面诊断)、restore (还原官方原版)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { getInstallPaths, getPowerpackDataDir, getAntigravityUserDir } = require('./paths');
const { loadConfig, saveConfig } = require('./config');
const { createAsarEditor, writeAsarInPlace, verifyAsarIntegrity } = require('./asar');
const { hotInjectPayloads, readActiveDebugPort } = require('./cdp');

const proxyMod = require('../modules/proxy');
const themeMod = require('../modules/theme');
const i18nMod = require('../modules/i18n-zh');
const dashMod = require('../modules/dashboard');
const dashCollector = require('../modules/dashboard/collector-main');
const sliderMod = require('../modules/effort-slider');
const autofixMod = require('../modules/context-autofix');

const POWERPACK_ASAR_MARKER = '// === [Antigravity Powerpack Hooks] ===';
const AUTOHEAL_MARKER = '// === [Antigravity Powerpack Auto-Heal] ===';

function appendLog(msg) {
  try {
    const logPath = path.join(getPowerpackDataDir(), 'powerpack.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`, 'utf8');
  } catch (_) {}
}

function getRepoRoot() {
  return path.resolve(__dirname, '..', '..');
}

/**
 * 将当前工具链同步到 %APPDATA%\Antigravity\powerpack\repo，保证更新后脱离原目录仍可自动自愈
 */
function syncDeployedToolset() {
  const repoRoot = getRepoRoot();
  const dataDir = getPowerpackDataDir();
  const deployedRepo = path.join(dataDir, 'repo');

  if (path.resolve(repoRoot).toLowerCase() !== path.resolve(deployedRepo).toLowerCase()) {
    fs.mkdirSync(deployedRepo, { recursive: true });
    for (const rel of ['package.json', 'LICENSE', 'bin', 'src']) {
      const src = path.join(repoRoot, rel);
      const dst = path.join(deployedRepo, rel);
      if (fs.existsSync(src)) {
        fs.cpSync(src, dst, { recursive: true, force: true });
      }
    }
  }
  return deployedRepo;
}

/**
 * 构建前端注入脚本包（依据开关组装模块，生成 runtime 文件到多处保底目录）
 */
function buildRendererBundle(cfg, extraTelemetry = null) {
  const styles = [];
  const scripts = [];

  if (cfg.modules.theme) {
    const assets = themeMod.loadThemeAssets(cfg.theme);
    styles.push({ id: assets.cssId, css: assets.css });
    scripts.push({ name: 'theme.js', code: assets.js });
  }
  if (cfg.modules.i18nZh) {
    scripts.push({ name: 'i18n-zh.js', code: i18nMod.buildRendererI18nScript() });
  }
  if (cfg.modules.dashboard) {
    let dashCode = dashMod.getDashboardUiSource();
    if (extraTelemetry) {
      dashCode = `window.__AGPP_TELEMETRY_OVERRIDE__ = ${JSON.stringify(extraTelemetry)};\n` + dashCode;
    }
    scripts.push({ name: 'dashboard-ui.js', code: dashCode });
  }
  if (cfg.modules.effortSlider) {
    scripts.push({ name: 'effort-slider.js', code: sliderMod.getEffortSliderSource() });
  }

  return { styles, scripts };
}

function writeRuntimeAssetsToDisk(cfg, paths) {
  const { styles, scripts } = buildRendererBundle(cfg);
  const dirs = [
    path.join(getPowerpackDataDir(), 'runtime'),
    fs.existsSync(paths.resDir) ? path.join(paths.resDir, 'powerpack-runtime') : null,
  ].filter(Boolean);

  const manifest = {
    version: '1.0.0',
    modules: cfg.modules,
    styles: styles.map((s) => ({ id: s.id, file: `${s.id}.css` })),
    scripts: scripts.map((s) => s.name),
  };

  for (const dir of dirs) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const s of styles) {
        fs.writeFileSync(path.join(dir, `${s.id}.css`), s.css, 'utf8');
      }
      for (const sc of scripts) {
        fs.writeFileSync(path.join(dir, sc.name), sc.code, 'utf8');
      }
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    } catch (_) {}
  }
}

function buildUtilsHookBlock() {
  return `\n${POWERPACK_ASAR_MARKER}
function __installPowerpackWindow(win) {
    try {
        const electron_ = require('electron');
        const fs_ = require('fs');
        const path_ = require('path');
        try { require('./powerpack-collector').registerDashboardIpc(electron_); } catch (_) {}

        const wc = (typeof getHubWebContents === 'function' ? getHubWebContents(win) : null) || win?.webContents;
        if (!wc || wc.__agppHooked) return;
        wc.__agppHooked = true;

        const injectAll = () => {
            try {
                const candidateDirs = [
                    path_.join(process.resourcesPath || '', 'powerpack-runtime'),
                    path_.join(process.env.APPDATA || '', 'Antigravity', 'powerpack', 'runtime'),
                ];
                let runtimeDir = null;
                for (const d of candidateDirs) {
                    if (fs_.existsSync(path_.join(d, 'manifest.json'))) {
                        runtimeDir = d;
                        break;
                    }
                }
                if (!runtimeDir) return;
                const mf = JSON.parse(fs_.readFileSync(path_.join(runtimeDir, 'manifest.json'), 'utf8'));
                for (const st of mf.styles || []) {
                    const cssPath = path_.join(runtimeDir, st.file);
                    if (fs_.existsSync(cssPath)) {
                        const css = fs_.readFileSync(cssPath, 'utf8');
                        if (css.trim()) wc.insertCSS(css).catch(() => {});
                    }
                }
                for (const scFile of mf.scripts || []) {
                    const jsPath = path_.join(runtimeDir, scFile);
                    if (fs_.existsSync(jsPath)) {
                        const js = fs_.readFileSync(jsPath, 'utf8');
                        if (js.trim()) wc.executeJavaScript(js, true).catch(() => {});
                    }
                }
            } catch (_) {}
        };

        wc.on('dom-ready', injectAll);
        wc.on('did-finish-load', injectAll);
    } catch (_) {}
}
`;
}

function buildUpdaterAutoHealBlock(deployedCliPath) {
  return `\n${AUTOHEAL_MARKER}
try {
    const _cp = require('child_process');
    const _el = require('electron');
    let _agppHealSpawned = false;
    const _spawnHeal = () => {
        if (_agppHealSpawned) return;
        _agppHealSpawned = true;
        try {
            const child = _cp.spawn('node', [${JSON.stringify(deployedCliPath)}, '--wait-for-update'], {
                detached: true,
                stdio: 'ignore',
                windowsHide: true,
            });
            child.unref();
        } catch (_) {}
    };
    electron_updater_1.autoUpdater.on('update-downloaded', () => {
        try { _el.app.on('will-quit', _spawnHeal); } catch (_) {}
    });
} catch (_) {}
`;
}

function isClientAsarPatched(paths = getInstallPaths()) {
  try {
    if (!fs.existsSync(paths.asarPath)) return false;
    const buf = fs.readFileSync(paths.asarPath);
    return buf.includes(Buffer.from(POWERPACK_ASAR_MARKER)) && buf.includes(Buffer.from(AUTOHEAL_MARKER));
  } catch (_) {
    return false;
  }
}

function isBackendReady(cfg, paths = getInstallPaths()) {
  if (!cfg.modules.contextAutofix) return true;
  if (!fs.existsSync(paths.backendExePath)) return true;
  try {
    const rep = autofixMod.inspectAllStatus({
      targets: [paths.backendExePath],
      contextLimit: cfg.contextAutofix.contextLimit,
    });
    return rep.binaries.every((b) => b.status === 'ALREADY_PATCHED');
  } catch (_) {
    return true;
  }
}

function patchClientAsar(cfg, paths, deployedRepo) {
  if (!fs.existsSync(paths.asarPath)) {
    throw new Error(`未找到 Antigravity 核心文件: ${paths.asarPath}`);
  }

  // 若当前 ASAR 未被 Powerpack 或旧补丁修改过，刷新一份干净原版备份
  const currentAsarBuf = fs.readFileSync(paths.asarPath);
  const isDirty = currentAsarBuf.includes(Buffer.from(POWERPACK_ASAR_MARKER)) ||
    currentAsarBuf.includes(Buffer.from('AGY_ZH_ENGINE_START')) ||
    currentAsarBuf.includes(Buffer.from('installContextMeter'));
  if (!isDirty) {
    fs.copyFileSync(paths.asarPath, paths.stockBackupPath);
    fs.copyFileSync(paths.asarPath, paths.bakPath);
  }

  const basePath = fs.existsSync(paths.stockBackupPath) ? paths.stockBackupPath : paths.asarPath;
  const editor = createAsarEditor(fs.readFileSync(basePath));

  const pkg = JSON.parse(editor.readFile('package.json') || '{}');

  // 1. dist/powerpack-collector.js (供主进程 IPC 直接使用，零外部路径依赖)
  const collectorSrc = fs.readFileSync(path.join(__dirname, '..', 'modules', 'dashboard', 'collector-main.js'), 'utf8');
  editor.writeFile('dist/powerpack-collector.js', collectorSrc);

  // 2. dist/utils.js (窗口钩子 + Proxy 环境变量)
  let utils = editor.readFile('dist/utils.js');
  if (utils) {
    if (cfg.modules.proxy) {
      utils = proxyMod.patchUtilsProxyEnv(utils, cfg.proxy);
    }
    if (!utils.includes(POWERPACK_ASAR_MARKER)) {
      utils = utils.replace(
        "titleBarStyle: 'hidden',",
        "titleBarStyle: 'hidden',\n        autoHideMenuBar: true,"
      );
      const marker = '    void win.loadURL(url);';
      utils = utils.replace(marker, '    __installPowerpackWindow(win);\n' + marker);
      utils = utils.replace(/\n+$/, '') + '\n' + buildUtilsHookBlock();
    }
    editor.writeFile('dist/utils.js', utils);
  }

  // 3. dist/preload.js (Dashboard IPC Bridge)
  if (cfg.modules.dashboard) {
    const preload = editor.readFile('dist/preload.js');
    if (preload) {
      editor.writeFile('dist/preload.js', dashMod.patchPreloadForDashboard(preload));
    }
  }

  // 4. Electron 主进程简体中文菜单/托盘/对话框/更新器 + 自愈触发
  if (cfg.modules.i18nZh) {
    const menu = editor.readFile('dist/menu.js');
    if (menu) editor.writeFile('dist/menu.js', i18nMod.patchMenuJs(menu));

    const tray = editor.readFile('dist/tray.js');
    if (tray) editor.writeFile('dist/tray.js', i18nMod.patchTrayJs(tray));

    const mainJs = editor.readFile('dist/main.js');
    if (mainJs) editor.writeFile('dist/main.js', i18nMod.patchMainJs(mainJs));
  }

  let updater = editor.readFile('dist/updater.js');
  if (updater) {
    if (cfg.modules.i18nZh) {
      updater = i18nMod.patchUpdaterJs(updater);
    }
    if (!updater.includes(AUTOHEAL_MARKER)) {
      const cliEntry = path.join(deployedRepo, 'bin', 'powerpack.js');
      updater = updater.replace(/\n+$/, '') + '\n' + buildUpdaterAutoHealBlock(cliEntry);
    }
    editor.writeFile('dist/updater.js', updater);
  }

  const finalBuf = editor.buildBuffer();
  writeAsarInPlace(paths.asarPath, finalBuf);

  return {
    version: pkg.version || 'unknown',
    asarSizeMb: (finalBuf.length / 1048576).toFixed(2),
    modifiedCount: editor.modified.size,
  };
}

function createDesktopRepairScript(deployedRepo) {
  if (process.platform !== 'win32') return null;
  const desktopDir = path.join(os.homedir(), 'Desktop');
  if (!fs.existsSync(desktopDir)) return null;
  const cmdPath = path.join(desktopDir, 'Antigravity 一键修复插件.cmd');
  const cliPath = path.join(deployedRepo, 'bin', 'powerpack.js');
  const content = `@echo off\r\nchcp 65001 >nul\r\necho 正在运行 Antigravity Powerpack 六合一修复与诊断...\r\nnode "${cliPath}" repair\r\necho.\r\npause\r\n`;
  fs.writeFileSync(cmdPath, content, 'utf8');
  return cmdPath;
}

/**
 * 执行完整六合一安装/修复（客户端 ASAR + 代理 + 运行时脚本 + CDP 热注入 + 后端上下文补丁）
 */
async function runInstallOrRepair({ allowDllDownload = true, updateDesktopScript = true, silent = false } = {}) {
  const cfg = loadConfig();
  const paths = getInstallPaths();
  const deployedRepo = syncDeployedToolset();
  saveConfig(cfg); // 确保配置文件持久化存在

  const report = {
    version: null,
    proxy: null,
    asar: null,
    cdp: null,
    backend: null,
    desktopScript: null,
  };

  // 1. 代理配置与按需下载校验 version.dll
  if (cfg.modules.proxy) {
    const cacheDir = path.join(getPowerpackDataDir(), 'cache');
    report.proxy = await proxyMod.deployProxyFiles({
      progDir: paths.progDir,
      cacheDir,
      proxyCfg: cfg.proxy,
      allowDownload: allowDllDownload,
    });
    proxyMod.updateWindowsShortcuts({ progDir: paths.progDir, proxyCfg: cfg.proxy });
  }

  // 2. 分发运行时 CSS/JS 资产并修补 ASAR
  writeRuntimeAssetsToDisk(cfg, paths);
  report.asar = patchClientAsar(cfg, paths, deployedRepo);
  report.version = report.asar.version;

  if (updateDesktopScript) {
    report.desktopScript = createDesktopRepairScript(deployedRepo);
  }

  // 3. CDP 实时热注入当前运行中的 Antigravity 窗口
  const snapshot = dashCollector.readConversationTelemetry(null);
  const { styles, scripts } = buildRendererBundle(cfg, snapshot?.ok ? snapshot : null);
  report.cdp = await hotInjectPayloads({
    styles,
    scripts: scripts.map((s) => s.code),
  });

  // 4. 后端 Go 二进制上下文扩展补丁 (512K / 734K / 自定义)
  if (cfg.modules.contextAutofix) {
    const targets = autofixMod.discoverDefaultTargets();
    report.backend = targets.map((t) => autofixMod.patchTarget(t, {
      contextLimit: cfg.contextAutofix.contextLimit,
      pruneOld: cfg.contextAutofix.pruneOldBackups,
    }));
  }

  if (!silent) {
    printInstallSummary(cfg, report);
  }
  appendLog(`Install/Repair finished (v${report.version}, cdp=${report.cdp?.injectedPages || 0})`);
  return report;
}

function printInstallSummary(cfg, rep) {
  console.log('========================================================================');
  console.log('  Antigravity Powerpack · 六合一开源增强套件');
  console.log('========================================================================');
  console.log(`[✓] 客户端版本: v${rep.version} | ASAR (${rep.asar.asarSizeMb} MB, ${rep.asar.modifiedCount} 个文件已通过语法门禁)`);
  if (rep.proxy) {
    console.log(`[✓] 免 TUN 代理: ${cfg.proxy.type}://${cfg.proxy.host}:${cfg.proxy.port} | DLL 状态: ${rep.proxy.dllStatus}`);
  }
  const enabledNames = Object.entries(cfg.modules).filter(([, v]) => v).map(([k]) => k).join(', ');
  console.log(`[✓] 已启用模块: ${enabledNames}`);
  if (rep.cdp && rep.cdp.active && rep.cdp.injectedPages > 0) {
    console.log(`[✓] CDP 热注入已实时生效 (端口 ${rep.cdp.port}, ${rep.cdp.injectedPages} 个窗口)`);
  }
  if (rep.backend) {
    for (const b of rep.backend) {
      if (b.status === 'LOCKED_RUNNING') {
        const pids = (b.runningProcesses || []).map((p) => p.pid).join(',');
        console.log(`[!] ${path.basename(b.path)} (PID=${pids}) 正在运行并被系统锁定：客户端插件已生效，彻底退出 Antigravity 后运行一次修复脚本即可写入 ${cfg.contextAutofix.contextLimit.toLocaleString()} tokens 补丁。`);
      } else if (b.modified) {
        console.log(`[✓] 后端上下文已扩展至 ${b.context_limit.toLocaleString()} tokens: ${path.basename(b.path)}`);
      } else {
        console.log(`[✓] 后端上下文已是最新扩展状态 (${b.context_limit.toLocaleString()} tokens): ${path.basename(b.path)}`);
      }
    }
  }
  if (rep.desktopScript) {
    console.log(`[✓] 桌面修复脚本已同步: ${rep.desktopScript}`);
  }
}

async function runStatusDiagnostic() {
  const cfg = loadConfig();
  const paths = getInstallPaths();
  const cdpPort = readActiveDebugPort();
  const asarPatched = isClientAsarPatched(paths);
  let asarIntegrity = null;
  if (fs.existsSync(paths.asarPath)) {
    asarIntegrity = verifyAsarIntegrity(paths.asarPath);
  }
  const proxyReachable = cfg.modules.proxy
    ? await proxyMod.testProxyReachable(cfg.proxy.host, cfg.proxy.port)
    : null;
  const dllPresent = fs.existsSync(path.join(paths.progDir, 'version.dll'));
  const backendStatus = autofixMod.inspectAllStatus({ contextLimit: null });

  return {
    installDir: paths.progDir,
    dataDir: getPowerpackDataDir(),
    config: cfg,
    client: {
      asarPatched,
      asarIntegrity,
      cdpPort,
    },
    proxy: {
      url: `${cfg.proxy.type}://${cfg.proxy.host}:${cfg.proxy.port}`,
      reachable: proxyReachable,
      dllPresent,
    },
    backend: backendStatus,
  };
}

function runRestoreAll() {
  const paths = getInstallPaths();
  const res = { clientRestored: false, backend: [], cleaned: [] };

  if (fs.existsSync(paths.stockBackupPath) && fs.existsSync(paths.asarPath)) {
    const stockBuf = fs.readFileSync(paths.stockBackupPath);
    writeAsarInPlace(paths.asarPath, stockBuf);
    res.clientRestored = true;
  }

  const runtimeDir = path.join(paths.resDir, 'powerpack-runtime');
  if (fs.existsSync(runtimeDir)) {
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    res.cleaned.push(runtimeDir);
  }

  for (const t of autofixMod.discoverDefaultTargets()) {
    try {
      res.backend.push(autofixMod.restoreTarget(t));
    } catch (err) {
      res.backend.push({ path: t, status: 'SKIPPED_OR_ERROR', error: err.message });
    }
  }
  return res;
}

async function runAutoHeal() {
  const cfg = loadConfig();
  const paths = getInstallPaths();
  if (!isClientAsarPatched(paths)) {
    appendLog('Detected unpatched client ASAR in --auto-heal mode. Repairing...');
    await runInstallOrRepair({ allowDllDownload: false, updateDesktopScript: false, silent: true });
    return;
  }
  if (!isBackendReady(cfg, paths)) {
    const targets = autofixMod.discoverDefaultTargets();
    if (targets.length && autofixMod.runningBackends(targets).length === 0) {
      appendLog('Detected unpatched unlocked backend in --auto-heal mode. Patching...');
      for (const t of targets) {
        autofixMod.patchTarget(t, {
          contextLimit: cfg.contextAutofix.contextLimit,
          pruneOld: cfg.contextAutofix.pruneOldBackups,
        });
      }
    }
  }
}

async function runWaitForUpdateWatcher() {
  const cfg = loadConfig();
  const paths = getInstallPaths();
  appendLog('Started Powerpack --wait-for-update watcher...');
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const needClient = !isClientAsarPatched(paths);
      const needBackend = !isBackendReady(cfg, paths);
      if (!needClient && !needBackend) continue;

      await new Promise((r) => setTimeout(r, 2000));
      if (!isClientAsarPatched(paths)) {
        await runInstallOrRepair({ allowDllDownload: false, updateDesktopScript: false, silent: true });
      }
      if (!isBackendReady(cfg, paths)) {
        const targets = autofixMod.discoverDefaultTargets();
        if (targets.length && autofixMod.runningBackends(targets).length === 0) {
          for (const t of targets) {
            autofixMod.patchTarget(t, {
              contextLimit: cfg.contextAutofix.contextLimit,
              pruneOld: cfg.contextAutofix.pruneOldBackups,
            });
          }
        }
      }
      if (isClientAsarPatched(paths) && isBackendReady(cfg, paths)) {
        appendLog('All Powerpack modules healed cleanly after update.');
        return;
      }
    } catch (err) {
      appendLog(`Update watcher retry: ${err.message}`);
    }
  }
}

module.exports = {
  POWERPACK_ASAR_MARKER,
  AUTOHEAL_MARKER,
  buildRendererBundle,
  runInstallOrRepair,
  runStatusDiagnostic,
  runRestoreAll,
  runAutoHeal,
  runWaitForUpdateWatcher,
};
