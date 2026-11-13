'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { DEFAULT_CONFIG } = require('../src/core/config');
const { buildRendererBundle } = require('../src/core/orchestrator');

const CLI = path.join(__dirname, '..', 'bin', 'powerpack.js');

test('CLI --help 正常输出帮助信息且退出码为 0', () => {
  const out = execFileSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' });
  assert.ok(out.includes('Antigravity Powerpack'));
  assert.ok(out.includes('install'));
  assert.ok(out.includes('autofix'));
});

test('buildRendererBundle 严格遵守模块开关配置', () => {
  const full = buildRendererBundle(DEFAULT_CONFIG);
  assert.equal(full.styles.length, 1);
  assert.deepEqual(full.scripts.map((s) => s.name), [
    'theme.js',
    'i18n-zh.js',
    'dashboard-ui.js',
    'effort-slider.js',
  ]);

  const minimalCfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  minimalCfg.modules.theme = false;
  minimalCfg.modules.i18nZh = false;
  const minimal = buildRendererBundle(minimalCfg);
  assert.equal(minimal.styles.length, 0);
  assert.deepEqual(minimal.scripts.map((s) => s.name), [
    'dashboard-ui.js',
    'effort-slider.js',
  ]);
});
