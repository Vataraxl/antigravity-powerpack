'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const { parseGenMetadataRow } = require('../src/modules/dashboard/collector-main');
const { loadConfig, saveConfig } = require('../src/core/config');

function encodeVarint(v) {
  let n = BigInt(v);
  const bytes = [];
  while (n >= 0x80n) {
    bytes.push(Number(n & 0x7fn) | 0x80);
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function encodeFieldVarint(fieldNum, val) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(val)]);
}

function encodeFieldBytes(fieldNum, buf) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(buf.length), buf]);
}

test('protobuf gen_metadata 解码准确计算上下文占比、缓存与速度指标', () => {
  const windowMeta = Buffer.concat([
    encodeFieldVarint(1, 150000),
    encodeFieldVarint(4, 512000),
  ]);
  const f9 = encodeFieldBytes(10, windowMeta);
  const usage = Buffer.concat([
    encodeFieldVarint(2, 5000),    // uncached input
    encodeFieldVarint(3, 1000),    // output total
    encodeFieldVarint(5, 145000),  // cacheRead
    encodeFieldVarint(9, 400),     // thinking
    encodeFieldVarint(10, 600),    // response
  ]);
  const ttft = Buffer.concat([encodeFieldVarint(1, 2), encodeFieldVarint(2, 0)]);
  const streaming = Buffer.concat([encodeFieldVarint(1, 8), encodeFieldVarint(2, 0)]);
  const chat = Buffer.concat([
    encodeFieldVarint(3, 1528),
    encodeFieldBytes(4, usage),
    encodeFieldBytes(9, f9),
    encodeFieldBytes(11, ttft),
    encodeFieldBytes(12, streaming),
    encodeFieldBytes(19, Buffer.from('gemini-4-hydrogen', 'utf8')),
  ]);
  const row = encodeFieldBytes(1, chat);

  const parsed = parseGenMetadataRow(row);
  assert.equal(parsed.modelName, 'gemini-4-hydrogen');
  assert.equal(parsed.budget, 512000);
  assert.equal(parsed.input, 150000);
  assert.equal(parsed.output, 1000);
  assert.equal(parsed.used, 151000);
  assert.equal(parsed.thinkingTokens, 400);
  assert.equal(parsed.responseTokens, 600);
  assert.equal(parsed.ttftSec, 2);
  assert.equal(parsed.streamingSec, 8);
  assert.equal(parsed.tps, 100);
  assert.equal(parsed.streamingTps, 125);
});

test('配置读取与边界校验拦截越界阈值与非法端口', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agpp_cfg_'));
  try {
    const saved = saveConfig({
      proxy: { port: 99999 },
      contextAutofix: { contextLimit: 100000 },
    }, tmpDir);
    assert.equal(saved.proxy.port, 7897);
    assert.equal(saved.contextAutofix.contextLimit, 512000);

    const valid = saveConfig({
      proxy: { port: 7890 },
      contextAutofix: { contextLimit: 734000 },
    }, tmpDir);
    assert.equal(valid.proxy.port, 7890);
    assert.equal(valid.contextAutofix.contextLimit, 734000);
    assert.equal(loadConfig(tmpDir).contextAutofix.contextLimit, 734000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
