'use strict';

/**
 * 统一配置读取、校验与默认值合并
 */

const fs = require('fs');
const path = require('path');
const { getPowerpackDataDir } = require('./paths');

const DEFAULT_CONFIG = {
  modules: {
    proxy: true,
    theme: true,
    i18nZh: true,
    dashboard: true,
    effortSlider: true,
    contextAutofix: true,
  },
  proxy: {
    host: '127.0.0.1',
    port: 7897,
    type: 'socks5',
    useDll: true,
    updateDesktopShortcut: true,
  },
  theme: {
    preset: 'obsidian-glass',
    accent: '#60A5FA',
    compact: false,
  },
  contextAutofix: {
    contextLimit: 512000,
    pruneOldBackups: true,
  },
};

function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return base;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function getConfigPath(customDir) {
  return path.join(customDir || getPowerpackDataDir(), 'config.json');
}

function validateConfig(cfg) {
  const port = Number(cfg.proxy?.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    cfg.proxy.port = DEFAULT_CONFIG.proxy.port;
  } else {
    cfg.proxy.port = port;
  }
  const limit = Number(cfg.contextAutofix?.contextLimit);
  if (!Number.isInteger(limit) || limit <= 256000 || limit > 1048576) {
    cfg.contextAutofix.contextLimit = DEFAULT_CONFIG.contextAutofix.contextLimit;
  } else {
    cfg.contextAutofix.contextLimit = limit;
  }
  return cfg;
}

function loadConfig(customDir) {
  const cfgPath = getConfigPath(customDir);
  let parsed = null;
  try {
    if (fs.existsSync(cfgPath)) {
      parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch (_) {}
  return validateConfig(deepMerge(DEFAULT_CONFIG, parsed));
}

function saveConfig(partial, customDir) {
  const cfgPath = getConfigPath(customDir);
  const next = validateConfig(deepMerge(loadConfig(customDir), partial));
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

module.exports = {
  DEFAULT_CONFIG,
  getConfigPath,
  loadConfig,
  saveConfig,
  deepMerge,
};
