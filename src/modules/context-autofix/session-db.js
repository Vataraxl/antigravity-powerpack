'use strict';

/**
 * 基于 node:sqlite 读取近期 Antigravity 会话数据库的上下文窗口配置状态
 * 复用 dashboard/collector-main 中的零依赖 protobuf 解码器。
 */

const fs = require('fs');
const path = require('path');
const { getConversationDirs } = require('../../core/paths');
const {
  iterProtoFields,
  getLastField,
  getDbMtimeMs,
  parseGenMetadataRow,
} = require('../dashboard/collector-main');
const { DEFAULT_256K_TOKEN_LIMIT } = require('./x64-planner');

const ACCEPTED_LIMITS = new Set([512000, 734000, 900000, 983040]);

function inspectRecentSessions(limit = 5) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = require('node:sqlite'));
  } catch (_) {
    return [];
  }

  const allDbs = [];
  for (const dir of getConversationDirs()) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.db')) continue;
      const full = path.join(dir, f);
      try {
        allDbs.push({ name: f, full, mt: getDbMtimeMs(full) });
      } catch (_) {}
    }
  }
  allDbs.sort((a, b) => b.mt - a.mt);

  const results = [];
  for (const dbInfo of allDbs.slice(0, limit)) {
    let db = null;
    try {
      db = new DatabaseSync(dbInfo.full, { readOnly: true });
      const row = db.prepare('select idx, data from gen_metadata order by idx desc limit 1').get();
      if (!row || !row.data) continue;
      const gen = parseGenMetadataRow(row.data);
      if (!gen) continue;

      let execLimit = null;
      try {
        const er = db.prepare('select data from executor_metadata order by idx desc limit 1').get();
        if (er && er.data) {
          const eTop = iterProtoFields(Buffer.from(er.data));
          const e10 = getLastField(eTop, 10, 2);
          if (e10) {
            const e2 = getLastField(iterProtoFields(e10), 2, 2);
            if (e2) execLimit = getLastField(iterProtoFields(e2), 5, 0);
          }
        }
      } catch (_) {}

      const genLim = gen.budget;
      let state = 'OTHER_WINDOW';
      if (ACCEPTED_LIMITS.has(genLim) && (execLimit === null || ACCEPTED_LIMITS.has(execLimit))) {
        state = 'EXPECTED_WINDOW';
      } else if (genLim === DEFAULT_256K_TOKEN_LIMIT && (execLimit === null || execLimit === DEFAULT_256K_TOKEN_LIMIT)) {
        state = 'LIMITED_256K';
      } else if (execLimit !== null && genLim !== execLimit) {
        state = 'MIXED_LIMITS';
      }

      results.push({
        cid: path.basename(dbInfo.name, '.db'),
        idx: row.idx,
        modelName: gen.modelName,
        genUsedTokens: gen.used,
        genMaxContextTokens: genLim,
        executorMaxTokenLimit: execLimit,
        usagePercent: gen.percent,
        state,
      });
    } catch (_) {
    } finally {
      if (db) { try { db.close(); } catch (_) {} }
    }
  }
  return results;
}

module.exports = {
  ACCEPTED_LIMITS,
  inspectRecentSessions,
};
