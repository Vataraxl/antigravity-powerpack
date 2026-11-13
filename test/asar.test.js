'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { calcIntegrity, createAsarEditor, verifyAsarIntegrity, parseAsarBuffer } = require('../src/core/asar');

function makeSyntheticAsar(files) {
  const header = { files: {} };
  const chunks = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const buf = Buffer.from(text, 'utf8');
    header.files[name] = {
      size: buf.length,
      offset: String(offset),
      integrity: calcIntegrity(buf),
    };
    chunks.push(buf);
    offset += buf.length;
  }
  const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const pad = (4 - (jsonBuf.length % 4)) % 4;
  const headerStructSize = 8 + jsonBuf.length + pad;
  const payloadSize = 4 + jsonBuf.length + pad;
  const hdr = Buffer.alloc(8 + headerStructSize);
  hdr.writeUInt32LE(4, 0);
  hdr.writeUInt32LE(headerStructSize, 4);
  hdr.writeUInt32LE(payloadSize, 8);
  hdr.writeUInt32LE(jsonBuf.length, 12);
  jsonBuf.copy(hdr, 16);
  return Buffer.concat([hdr, ...chunks]);
}

test('ASAR 解析、文件修改、新增与 SHA-256 块完整性重算校验通过', () => {
  const orig = makeSyntheticAsar({
    'package.json': JSON.stringify({ name: 'demo', version: '2.31.2' }),
    'main.js': 'const x = 1;\n',
  });

  const editor = createAsarEditor(orig);
  assert.equal(editor.readFile('main.js'), 'const x = 1;\n');
  editor.writeFile('main.js', 'const x = 2;\n');
  editor.writeFile('nested/extra.js', 'module.exports = () => 42;\n');

  const rebuilt = editor.buildBuffer();
  const parsed = parseAsarBuffer(rebuilt);
  assert.ok(parsed.header.files.nested.files['extra.js']);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agpp_asar_test_'));
  try {
    const outFile = path.join(tmpDir, 'test.asar');
    fs.writeFileSync(outFile, rebuilt);
    const check = verifyAsarIntegrity(outFile);
    assert.equal(check.errors, 0);
    assert.equal(check.checked, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ASAR 语法门禁能够拦截非法 JS 代码', () => {
  const orig = makeSyntheticAsar({ 'main.js': 'const ok = true;\n' });
  const editor = createAsarEditor(orig);
  editor.writeFile('main.js', 'const broken = (;\n');
  assert.throws(() => editor.buildBuffer());
});
