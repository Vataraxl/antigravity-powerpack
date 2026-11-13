'use strict';

/**
 * 简体中文界面本地化模块入口
 */

const fs = require('fs');
const path = require('path');
const { createDomTranslatorScript } = require('./dom-translator');
const electronPatch = require('./electron-patch');

function buildRendererI18nScript() {
  const dictSource = fs.readFileSync(path.join(__dirname, 'dict.js'), 'utf8');
  return createDomTranslatorScript(dictSource);
}

module.exports = {
  buildRendererI18nScript,
  ...electronPatch,
};
