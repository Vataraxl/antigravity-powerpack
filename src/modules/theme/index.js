'use strict';

/**
 * Theme Studio 模块构建与样式装配
 */

const fs = require('fs');
const path = require('path');

function loadThemeAssets(themeCfg = {}) {
  const css = fs.readFileSync(path.join(__dirname, 'theme.css'), 'utf8');
  const runtime = fs.readFileSync(path.join(__dirname, 'theme-runtime.js'), 'utf8');
  const defaultsPrelude =
    `window.__AGPP_THEME_CSS__ = ${JSON.stringify(css)};\n` +
    `window.__AGPP_THEME_DEFAULTS__ = ${JSON.stringify({
      preset: themeCfg.preset || 'obsidian-glass',
      accent: themeCfg.accent || '#60A5FA',
      compact: Boolean(themeCfg.compact),
    })};\n`;
  return {
    cssId: 'agpp-theme-studio-css',
    css,
    js: defaultsPrelude + runtime,
  };
}

module.exports = {
  loadThemeAssets,
};
