#!/usr/bin/env node
'use strict';

/**
 * Antigravity Powerpack CLI 统一入口
 */

const path = require('path');
const { loadConfig, saveConfig } = require('../src/core/config');
const orch = require('../src/core/orchestrator');
const autofix = require('../src/modules/context-autofix');

function parseFlags(argv) {
  const flags = {
    cmd: 'status',
    json: false,
    noDownload: false,
    limit: null,
    port: null,
    enable: [],
    disable: [],
  };

  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--auto-heal') { flags.cmd = 'auto-heal'; continue; }
    if (a === '--wait-for-update') { flags.cmd = 'wait-for-update'; continue; }
    if (a === '--help' || a === '-h') { flags.cmd = 'help'; continue; }
    if (a === '--json') { flags.json = true; continue; }
    if (a === '--no-download') { flags.noDownload = true; continue; }
    if (a === '--limit' && argv[i + 1]) { flags.limit = Number(argv[++i]); continue; }
    if (a === '--port' && argv[i + 1]) { flags.port = Number(argv[++i]); continue; }
    if (a === '--enable' && argv[i + 1]) { flags.enable.push(argv[++i]); continue; }
    if (a === '--disable' && argv[i + 1]) { flags.disable.push(argv[++i]); continue; }
    if (!a.startsWith('-')) pos.push(a);
  }
  if (pos.length) flags.cmd = pos[0];
  return flags;
}

function printHelp() {
  console.log(`
Antigravity Powerpack · 六合一模块化增强套件

用法:
  node bin/powerpack.js <command> [options]

命令:
  install | repair   安装或修复全部已启用模块（含 ASAR 补丁、CDP 热注入、后端 512K 扩展）
  status             全面诊断客户端 ASAR、代理端口、version.dll、Go 后端补丁与近期会话水位
  autofix            单独检测或设置后端上下文上限（--limit 512000 | 734000 | 256001..1048576）
  restore            从备份完整还原官方原版 app.asar 与 language_server.exe
  config             查看或修改当前模块开关、代理端口与主题偏好

选项:
  --port <PORT>      设置免 TUN 代理端口（如 7897 / 7890）
  --limit <TOKENS>   设置后端自动压缩触发阈值（默认 512000）
  --enable <MOD>     启用模块 (proxy|theme|i18nZh|dashboard|effortSlider|contextAutofix)
  --disable <MOD>    禁用模块
  --no-download      禁止自动下载 version.dll（仅复用本地文件或纯环境变量代理）
  --json             以 JSON 格式输出诊断结果
`);
}

function applyConfigOverrides(flags) {
  const cfg = loadConfig();
  const patch = {};
  if (flags.port !== null) {
    if (!Number.isInteger(flags.port) || flags.port < 1 || flags.port > 65535) {
      throw new Error(`无效代理端口: ${flags.port}`);
    }
    patch.proxy = { port: flags.port };
  }
  if (flags.limit !== null) {
    if (!Number.isInteger(flags.limit) || flags.limit <= autofix.DEFAULT_256K_TOKEN_LIMIT || flags.limit > autofix.MAX_CONTEXT_LIMIT) {
      throw new Error(`--limit 必须是 ${autofix.DEFAULT_256K_TOKEN_LIMIT + 1} 到 ${autofix.MAX_CONTEXT_LIMIT} 之间的整数`);
    }
    patch.contextAutofix = { contextLimit: flags.limit };
  }
  if (flags.enable.length || flags.disable.length) {
    patch.modules = {};
    for (const m of flags.enable) {
      if (!(m in cfg.modules)) throw new Error(`未知模块名: ${m}`);
      patch.modules[m] = true;
    }
    for (const m of flags.disable) {
      if (!(m in cfg.modules)) throw new Error(`未知模块名: ${m}`);
      patch.modules[m] = false;
    }
  }
  if (Object.keys(patch).length) {
    return saveConfig(patch);
  }
  return cfg;
}

function printHumanStatus(st) {
  console.log('========================================================================');
  console.log('  Antigravity Powerpack · 运行状态全面诊断');
  console.log('========================================================================');
  console.log(`  安装目录 : ${st.installDir}`);
  console.log(`  数据目录 : ${st.dataDir}`);
  console.log(`  模块开关 : ${Object.entries(st.config.modules).map(([k, v]) => `${k}=${v ? '开' : '关'}`).join(' | ')}`);

  console.log('\n  [1] 客户端与热注入');
  const intText = st.client.asarIntegrity
    ? `SHA-256 校验 ${st.client.asarIntegrity.checked} 个文件，错误 ${st.client.asarIntegrity.errors} 个`
    : '未检测到 app.asar';
  console.log(`  - ASAR 状态 : ${st.client.asarPatched ? '[✓ 已注入 Powerpack]' : '[● 官方原版/未注入]'} (${intText})`);
  console.log(`  - 运行窗口  : ${st.client.cdpPort ? `[✓ 已连接 CDP 端口 ${st.client.cdpPort}]` : '[· 未运行或未开启 CDP]'}`);

  console.log('\n  [2] 免 TUN 代理');
  console.log(`  - 目标地址  : ${st.proxy.url} (${st.proxy.reachable ? '✓ 本地端口连通' : '✗ 本地端口未监听'})`);
  console.log(`  - DLL 组件  : ${st.proxy.dllPresent ? '✓ version.dll 已就绪' : '· 未检测到 version.dll'}`);

  console.log('\n  [3] Go 后端上下文与规则上限');
  for (const b of st.backend.binaries) {
    const runNote = b.runningProcesses?.length ? `运行中 PID=${b.runningProcesses.map((p) => p.pid).join(',')}` : '未运行';
    if (b.error) {
      console.log(`  - [✗] ${path.basename(b.path)}: ${b.error}`);
    } else {
      const limitText = b.status === 'ALREADY_PATCHED' ? `${b.context_limit.toLocaleString()} tokens` : '256,000 默认';
      console.log(`  - [${b.status === 'ALREADY_PATCHED' ? '✓' : '●'}] ${path.basename(b.path)} (${runNote}) -> ${b.status} | 上限 ${limitText}`);
    }
  }

  console.log('\n  [4] 近期会话实际上下文水位 (SQLite)');
  if (!st.backend.sessions.length) {
    console.log('  - 暂无历史会话数据库');
  } else {
    for (const s of st.backend.sessions) {
      const pct = s.usagePercent != null ? ` (${s.usagePercent}%)` : '';
      console.log(`  - ${s.cid.slice(0, 8)}.. | ${s.modelName || '未知模型'} | ${s.genUsedTokens ?? '?'} / ${s.genMaxContextTokens}${pct} [${s.state}]`);
    }
  }
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.cmd === 'help') {
    printHelp();
    return;
  }

  const cfg = applyConfigOverrides(flags);

  if (flags.cmd === 'auto-heal') {
    await orch.runAutoHeal();
    return;
  }
  if (flags.cmd === 'wait-for-update') {
    await orch.runWaitForUpdateWatcher();
    return;
  }
  if (flags.cmd === 'config') {
    console.log(JSON.stringify(cfg, null, 2));
    return;
  }
  if (flags.cmd === 'install' || flags.cmd === 'repair') {
    await orch.runInstallOrRepair({ allowDllDownload: !flags.noDownload });
    return;
  }
  if (flags.cmd === 'autofix') {
    const targets = autofix.discoverDefaultTargets();
    const res = targets.map((t) => autofix.patchTarget(t, {
      contextLimit: cfg.contextAutofix.contextLimit,
      pruneOld: cfg.contextAutofix.pruneOldBackups,
    }));
    if (flags.json) console.log(JSON.stringify(res, null, 2));
    else {
      for (const r of res) {
        if (r.status === 'LOCKED_RUNNING') {
          console.log(`[!] ${path.basename(r.path)} 正在运行并被系统锁定，请退出 Antigravity 后重试。`);
        } else {
          console.log(`[✓] ${path.basename(r.path)}: ${r.status} (${r.context_limit.toLocaleString()} tokens)`);
        }
      }
    }
    return;
  }
  if (flags.cmd === 'restore') {
    const r = orch.runRestoreAll();
    if (flags.json) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`[✓] 客户端 ASAR 还原: ${r.clientRestored ? '已还原官方原版' : '未找到原版备份或跳过'}`);
      for (const b of r.backend) {
        console.log(`  - ${path.basename(b.path)}: ${b.status}${b.error ? ` (${b.error})` : ''}`);
      }
    }
    return;
  }
  if (flags.cmd === 'status') {
    const st = await orch.runStatusDiagnostic();
    if (flags.json) console.log(JSON.stringify(st, null, 2));
    else printHumanStatus(st);
    return;
  }

  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('[✗] 执行失败:', err.message);
  process.exit(1);
});
