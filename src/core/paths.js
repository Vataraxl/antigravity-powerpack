'use strict';

/**
 * 统一路径发现与目录解析工具
 * 兼容 Windows 默认用户安装路径，并支持通过环境变量覆写。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function getAppDataDir() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}

function getLocalAppDataDir() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

/**
 * 查找 Antigravity 桌面客户端安装根目录（Windows x64 默认路径或 AGY_INSTALL_DIR）。
 */
function findAntigravityInstallDir() {
  if (process.env.AGY_INSTALL_DIR && fs.existsSync(process.env.AGY_INSTALL_DIR)) {
    return path.resolve(process.env.AGY_INSTALL_DIR);
  }
  const candidates = [
    path.join(getLocalAppDataDir(), 'Programs', 'antigravity'),
    path.join(getLocalAppDataDir(), 'Programs', 'Antigravity'),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Antigravity') : null,
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Antigravity') : null,
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'resources', 'app.asar'))) {
      return path.resolve(dir);
    }
  }
  return candidates[0];
}

function getInstallPaths() {
  const progDir = findAntigravityInstallDir();
  const resDir = path.join(progDir, 'resources');
  return {
    progDir,
    resDir,
    asarPath: path.join(resDir, 'app.asar'),
    bakPath: path.join(resDir, 'app.asar.bak'),
    stockBackupPath: path.join(resDir, 'app.asar.stock-backup'),
    backendExePath: path.join(resDir, 'bin', 'language_server.exe'),
  };
}

/**
 * Powerpack 运行时持久化目录（%APPDATA%\Antigravity\powerpack）
 * 独立于 Git 仓库目录部署，保障原目录移动或清理后自愈仍然有效。
 */
function getPowerpackDataDir() {
  if (process.env.AGY_POWERPACK_HOME) {
    return path.resolve(process.env.AGY_POWERPACK_HOME);
  }
  return path.join(getAppDataDir(), 'Antigravity', 'powerpack');
}

function getAntigravityUserDir() {
  return path.join(getAppDataDir(), 'Antigravity');
}

function getPatchesBackupDir() {
  return path.join(os.homedir(), '.gemini', 'agy-patches');
}

function getConversationDirs() {
  const geminiRoot = path.join(os.homedir(), '.gemini');
  return [
    path.join(geminiRoot, 'antigravity', 'conversations'),
    path.join(geminiRoot, 'antigravity-cli', 'conversations'),
  ];
}

module.exports = {
  getAppDataDir,
  getLocalAppDataDir,
  findAntigravityInstallDir,
  getInstallPaths,
  getPowerpackDataDir,
  getAntigravityUserDir,
  getPatchesBackupDir,
  getConversationDirs,
};
