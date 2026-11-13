'use strict';

/**
 * Antigravity Powerpack · 遥测收集器 (主进程 / 纯 node:sqlite 只读解析 protobuf)
 * 负责读取本地 conversation SQLite WAL 数据库，计算当前对话上下文使用率、
 * 缓存命中率、思维链输出占比、TTFT / tok/s 以及近期 7 天会话统计。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function getConversationDirs() {
  const geminiRoot = path.join(os.homedir(), '.gemini');
  return [
    path.join(geminiRoot, 'antigravity', 'conversations'),
    path.join(geminiRoot, 'antigravity-cli', 'conversations'),
  ];
}

function readVarint(buf, pos) {
  let val = 0n;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error('Truncated protobuf varint');
    const b = buf[pos++];
    val |= BigInt(b & 127) << BigInt(i * 7);
    if (b < 128) return [Number(val), pos];
  }
  throw new Error('Invalid protobuf varint');
}

function iterProtoFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, nextPos] = readVarint(buf, pos);
    pos = nextPos;
    const fieldNum = tag >>> 3;
    const wire = tag & 7;
    if (fieldNum < 1) throw new Error('Invalid field number');
    let val;
    if (wire === 0) {
      [val, pos] = readVarint(buf, pos);
    } else if (wire === 2) {
      const [len, lenEnd] = readVarint(buf, pos);
      pos = lenEnd;
      if (len > buf.length - pos) throw new Error('Truncated length-delimited field');
      val = buf.subarray(pos, pos + len);
      pos += len;
    } else if (wire === 1) {
      if (8 > buf.length - pos) throw new Error('Truncated fixed64 field');
      val = Number(buf.readBigUInt64LE(pos));
      pos += 8;
    } else if (wire === 5) {
      if (4 > buf.length - pos) throw new Error('Truncated fixed32 field');
      val = buf.readUInt32LE(pos);
      pos += 4;
    } else {
      throw new Error(`Unsupported wire type ${wire}`);
    }
    fields.push([fieldNum, wire, val]);
  }
  return fields;
}

function getLastField(fields, num, wire) {
  for (let i = fields.length - 1; i >= 0; i--) {
    if (fields[i][0] === num && (wire === undefined || fields[i][1] === wire)) {
      return fields[i][2];
    }
  }
  return null;
}

function parseDurationSec(buf) {
  if (!Buffer.isBuffer(buf)) return 0;
  try {
    const f = iterProtoFields(buf);
    const sec = getLastField(f, 1, 0) || 0;
    const nano = getLastField(f, 2, 0) || 0;
    return sec + nano / 1e9;
  } catch (_) {
    return 0;
  }
}

function parseGenMetadataRow(rawData) {
  const top = iterProtoFields(Buffer.from(rawData));
  const chatBuf = getLastField(top, 1, 2);
  if (!chatBuf) return null;
  const chat = iterProtoFields(chatBuf);

  const modelId = getLastField(chat, 3, 0);
  const modelBuf = getLastField(chat, 19, 2);
  const modelName = modelBuf ? modelBuf.toString('utf8') : null;

  let estimatedUsed = null;
  let maxContextTokens = null;
  const f9 = getLastField(chat, 9, 2);
  if (f9) {
    const f9Fields = iterProtoFields(f9);
    const f10 = getLastField(f9Fields, 10, 2);
    if (f10) {
      const winFields = iterProtoFields(f10);
      estimatedUsed = getLastField(winFields, 1, 0);
      maxContextTokens = getLastField(winFields, 4, 0);
    }
  }

  let uncachedInput = null;
  let cacheRead = null;
  let outputTokens = null;
  let thinkingTokens = null;
  let responseTokens = null;
  const usageBuf = getLastField(chat, 4, 2);
  if (usageBuf) {
    const uf = iterProtoFields(usageBuf);
    uncachedInput = getLastField(uf, 2, 0) ?? 0;
    outputTokens = getLastField(uf, 3, 0) ?? 0;
    cacheRead = getLastField(uf, 5, 0) ?? 0;
    thinkingTokens = getLastField(uf, 9, 0) ?? 0;
    responseTokens = getLastField(uf, 10, 0) ?? Math.max(0, outputTokens - thinkingTokens);
  }

  const ttftSec = parseDurationSec(getLastField(chat, 11, 2));
  const streamingSec = parseDurationSec(getLastField(chat, 12, 2));
  const totalSec = ttftSec + streamingSec;

  const inputTotal = uncachedInput !== null ? (uncachedInput + cacheRead) : null;
  const used = inputTotal !== null ? (inputTotal + (outputTokens || 0)) : estimatedUsed;
  const percent = used !== null && maxContextTokens > 0 ? Number(((used / maxContextTokens) * 100).toFixed(1)) : null;
  const tps = outputTokens > 0 && totalSec > 0 ? Number((outputTokens / totalSec).toFixed(1)) : null;
  const streamingTps = outputTokens > 0 && streamingSec > 0 ? Number((outputTokens / streamingSec).toFixed(1)) : null;

  return {
    modelId,
    modelName,
    used,
    estimatedUsed,
    budget: maxContextTokens,
    percent,
    input: inputTotal,
    uncachedInput,
    cached: cacheRead,
    output: outputTokens,
    thinkingTokens,
    responseTokens,
    ttftSec: ttftSec > 0 ? Number(ttftSec.toFixed(2)) : null,
    streamingSec: streamingSec > 0 ? Number(streamingSec.toFixed(2)) : null,
    durationSec: totalSec > 0 ? Number(totalSec.toFixed(2)) : null,
    tps,
    streamingTps,
  };
}

function getDbMtimeMs(dbPath) {
  let mt = fs.statSync(dbPath).mtimeMs;
  if (fs.existsSync(dbPath + '-wal')) {
    mt = Math.max(mt, fs.statSync(dbPath + '-wal').mtimeMs);
  }
  return mt;
}

function findConversationDb(cid) {
  const dirs = getConversationDirs();
  if (cid) {
    for (const d of dirs) {
      const p = path.join(d, `${cid}.db`);
      if (fs.existsSync(p)) return p;
    }
  }
  let newest = null;
  let newestMt = -1;
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith('.db')) continue;
      const full = path.join(d, f);
      try {
        const mt = getDbMtimeMs(full);
        if (mt > newestMt) {
          newestMt = mt;
          newest = full;
        }
      } catch (_) {}
    }
  }
  return newest;
}

function readConversationTelemetry(cid) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = require('node:sqlite'));
  } catch (_) {
    return { ok: false, error: '当前 Node 版本不支持内置 node:sqlite' };
  }

  const dbPath = findConversationDb(cid);
  if (!dbPath) {
    return { ok: false, error: '尚未检测到活跃对话数据库' };
  }

  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db.prepare('select idx, data from gen_metadata order by idx desc limit 1').get();
    if (!row || !row.data) {
      return { ok: true, cid: path.basename(dbPath, '.db'), latest: null, recent7d: null };
    }
    const latest = parseGenMetadataRow(row.data);
    if (latest) latest.turnIdx = row.idx;

    // 汇总近 7 天所有会话的简明分布
    const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;
    let recentSessions = 0;
    for (const d of getConversationDirs()) {
      if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d)) {
        if (!f.endsWith('.db')) continue;
        try {
          if (getDbMtimeMs(path.join(d, f)) >= sevenDaysAgo) recentSessions++;
        } catch (_) {}
      }
    }

    return {
      ok: true,
      cid: path.basename(dbPath, '.db'),
      latest,
      recent7d: { activeConversations: recentSessions },
      collectedAt: Date.now(),
    };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    if (db) {
      try { db.close(); } catch (_) {}
    }
  }
}

let ipcRegistered = false;
function registerDashboardIpc(electronModule) {
  if (ipcRegistered) return;
  const ipcMain = electronModule?.ipcMain;
  if (!ipcMain || typeof ipcMain.handle !== 'function') return;
  ipcRegistered = true;
  ipcMain.handle('agpp:telemetry', (_event, cid) => {
    try {
      return readConversationTelemetry(typeof cid === 'string' && /^[0-9a-f-]+$/i.test(cid) ? cid : null);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

module.exports = {
  iterProtoFields,
  getLastField,
  getDbMtimeMs,
  parseGenMetadataRow,
  readConversationTelemetry,
  registerDashboardIpc,
};
