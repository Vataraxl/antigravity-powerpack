'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseSha256Sums, buildDllConfig, patchUtilsProxyEnv, buildProxyUrl } = require('../src/modules/proxy');

test('SHA256SUMS 解析支持带星号或普通格式', () => {
  const sample = [
    '921786c4abb49f81059cba92e5682adedcff2c975128158628695f344e137c45  antigravity-proxy-v2.6.3-ide-win-x64.zip',
    '4e01fb0181ff2bcebeee8f1482aa5b55b97ed33bb7d013e692ffa26d94c7aa85 *antigravity-proxy-v2.6.3-cli-win-x64.zip',
  ].join('\n');
  const map = parseSha256Sums(sample);
  assert.equal(
    map.get('antigravity-proxy-v2.6.3-ide-win-x64.zip'),
    '921786c4abb49f81059cba92e5682adedcff2c975128158628695f344e137c45'
  );
  assert.equal(
    map.get('antigravity-proxy-v2.6.3-cli-win-x64.zip'),
    '4e01fb0181ff2bcebeee8f1482aa5b55b97ed33bb7d013e692ffa26d94c7aa85'
  );
});

test('代理配置生成器正确输出目标进程与自定义端口', () => {
  const cfg = buildDllConfig({ host: '127.0.0.1', port: 10808, type: 'socks5' });
  assert.equal(cfg.proxy.port, 10808);
  assert.equal(cfg.proxy.type, 'socks5');
  assert.ok(cfg.target_processes.includes('language_server.exe'));
  assert.ok(cfg.target_processes.includes('Antigravity.exe'));
  assert.equal(buildProxyUrl({ host: '127.0.0.1', port: 10808, type: 'socks5' }), 'socks5://127.0.0.1:10808');
});

test('utils.js 代理环境变量注入幂等且涵盖 setupNodeWrapper', () => {
  const src = '"use strict";\nfunction setupNodeWrapper(env) {\n  return env;\n}\n';
  const patched = patchUtilsProxyEnv(src, { host: '127.0.0.1', port: 7897, type: 'socks5' });
  assert.ok(patched.includes('__applyPowerpackProxyEnv(process.env)'));
  assert.ok(patched.includes('setupNodeWrapper(env) {\n    __applyPowerpackProxyEnv(env);'));
  assert.equal(patchUtilsProxyEnv(patched, { host: '127.0.0.1', port: 7897, type: 'socks5' }), patched);
});
