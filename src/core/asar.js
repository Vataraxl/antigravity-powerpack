'use strict';

/**
 * 纯 Node.js Electron ASAR 解析、SHA-256 块完整性重算、JS 语法门禁与原位安全读写引擎
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function calcIntegrity(buf, blockSize = 4194304) {
  const blocks = [];
  for (let i = 0; i < buf.length; i += blockSize) {
    const chunk = buf.subarray(i, Math.min(buf.length, i + blockSize));
    blocks.push(crypto.createHash('sha256').update(chunk).digest('hex'));
  }
  if (blocks.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  }
  return {
    algorithm: 'SHA256',
    hash: crypto.createHash('sha256').update(buf).digest('hex'),
    blockSize,
    blocks,
  };
}

/**
 * 从二进制 Buffer 解析 ASAR 目录结构与数据切片
 */
function parseAsarBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) {
    throw new Error('无效的 ASAR 数据');
  }
  const headerSize = buf.readUInt32LE(8);
  const jsonLen = buf.readUInt32LE(12);
  const dataStart = 12 + headerSize;
  if (dataStart > buf.length || 16 + jsonLen > dataStart) {
    throw new Error('ASAR 文件头长度异常');
  }
  const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonLen));
  const dataBuf = buf.subarray(dataStart);
  return { header, dataBuf };
}

/**
 * 构建虚拟 ASAR 编辑器，支持读取/写入修改条目并重新计算 SHA-256 完整性
 */
function createAsarEditor(baseBuf) {
  const { header, dataBuf } = parseAsarBuffer(baseBuf);
  const modified = new Map();

  function getEntry(relPath, createIfMissing = false) {
    const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
    let cur = header;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!cur.files) cur.files = {};
      if (!cur.files[p]) {
        if (!createIfMissing) return null;
        cur.files[p] = i === parts.length - 1 ? {} : { files: {} };
      }
      cur = cur.files[p];
    }
    return cur;
  }

  function readFile(relPath) {
    const norm = relPath.replace(/\\/g, '/');
    if (modified.has(norm)) return modified.get(norm);
    const entry = getEntry(norm);
    if (!entry || entry.offset === undefined) return null;
    const off = Number(entry.offset);
    return dataBuf.toString('utf8', off, off + entry.size);
  }

  function readBuffer(relPath) {
    const norm = relPath.replace(/\\/g, '/');
    if (modified.has(norm)) {
      const v = modified.get(norm);
      return Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8');
    }
    const entry = getEntry(norm);
    if (!entry || entry.offset === undefined) return null;
    const off = Number(entry.offset);
    return dataBuf.subarray(off, off + entry.size);
  }

  function writeFile(relPath, content) {
    const norm = relPath.replace(/\\/g, '/');
    getEntry(norm, true);
    modified.set(norm, content);
  }

  function listFiles(node = header, prefix = '') {
    const out = [];
    if (!node || !node.files) return out;
    for (const [k, v] of Object.entries(node.files)) {
      const p = prefix ? `${prefix}/${k}` : k;
      if (v.files) out.push(...listFiles(v, p));
      else out.push(p);
    }
    return out;
  }

  function verifySyntax() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy_pp_chk_'));
    let checked = 0;
    try {
      for (const [relPath, content] of modified.entries()) {
        if (!relPath.endsWith('.js')) continue;
        const target = path.join(tmpDir, `${checked}_${path.basename(relPath)}`);
        fs.writeFileSync(target, content);
        execFileSync(process.execPath, ['--check', target], { windowsHide: true, stdio: 'pipe' });
        checked++;
      }
      return checked;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  function buildBuffer() {
    verifySyntax();
    const outHeader = JSON.parse(JSON.stringify(header));
    const setEntry = (relPath) => {
      const parts = relPath.split('/').filter(Boolean);
      let cur = outHeader;
      for (let i = 0; i < parts.length; i++) {
        if (!cur.files) cur.files = {};
        if (!cur.files[parts[i]]) cur.files[parts[i]] = i === parts.length - 1 ? {} : { files: {} };
        cur = cur.files[parts[i]];
      }
      return cur;
    };

    const chunks = [];
    let currentOffset = dataBuf.length;
    for (const [relPath, content] of modified.entries()) {
      const entry = setEntry(relPath);
      const fileBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
      const blockSize = (entry.integrity && entry.integrity.blockSize) || 4194304;
      entry.size = fileBuf.length;
      entry.offset = String(currentOffset);
      entry.integrity = calcIntegrity(fileBuf, blockSize);
      chunks.push(fileBuf);
      currentOffset += fileBuf.length;
    }

    const newJson = Buffer.from(JSON.stringify(outHeader), 'utf8');
    const pad = (4 - (newJson.length % 4)) % 4;
    const headerStructSize = 8 + newJson.length + pad;
    const payloadSize = 4 + newJson.length + pad;
    const hdrBuf = Buffer.alloc(8 + headerStructSize);
    hdrBuf.writeUInt32LE(4, 0);
    hdrBuf.writeUInt32LE(headerStructSize, 4);
    hdrBuf.writeUInt32LE(payloadSize, 8);
    hdrBuf.writeUInt32LE(newJson.length, 12);
    newJson.copy(hdrBuf, 16);

    return Buffer.concat([hdrBuf, dataBuf, ...chunks]);
  }

  return {
    header,
    modified,
    readFile,
    readBuffer,
    writeFile,
    listFiles,
    verifySyntax,
    buildBuffer,
  };
}

/**
 * 验证 ASAR 文件内全部条目的 SHA-256 块与全文件哈希是否完好
 */
function verifyAsarIntegrity(asarPath) {
  const buf = fs.readFileSync(asarPath);
  const { header, dataBuf } = parseAsarBuffer(buf);
  let checked = 0;
  let errors = 0;

  function walk(node) {
    if (node.files) {
      for (const child of Object.values(node.files)) walk(child);
      return;
    }
    if (node.integrity && node.offset !== undefined && !node.unpacked) {
      checked++;
      const off = Number(node.offset);
      const slice = dataBuf.subarray(off, off + node.size);
      const digest = crypto.createHash('sha256').update(slice).digest('hex');
      if (digest !== node.integrity.hash) errors++;
    }
  }
  walk(header);
  return { checked, errors };
}

/**
 * 原位覆写 ASAR（即使 Electron 保持读取句柄也可在 Windows 上刷新写入）
 */
function writeAsarInPlace(asarPath, finalBuf) {
  const fd = fs.openSync(asarPath, 'r+');
  try {
    fs.ftruncateSync(fd, finalBuf.length);
    fs.writeSync(fd, finalBuf, 0, finalBuf.length, 0);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {
  calcIntegrity,
  parseAsarBuffer,
  createAsarEditor,
  verifyAsarIntegrity,
  writeAsarInPlace,
};
