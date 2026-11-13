'use strict';

/**
 * Go 1.20+ pclntab 与 moduledata 符号自动定位与安全宿主挑选
 */

const { findInRange, int32LE } = require('./pe-image');

const TARGET_FUNCS = {
  GetPlannerConfig: 'google3/third_party/jetski/cortex_pb/cortex_go_proto.(*CascadeConfig).GetPlannerConfig',
  GetPlanModel: 'google3/third_party/jetski/cortex_pb/cortex_go_proto.(*CascadePlannerConfig).GetPlanModel',
  GetMaxTokenLimit: 'google3/third_party/jetski/cortex_pb/cortex_go_proto.(*CheckpointConfig).GetMaxTokenLimit',
  applyOverride: 'google3/third_party/jetski/cortex/config/config.applyFeatureProviderCheckpointOverrideConfig',
  checkpointNeeded: 'google3/third_party/oneharness/internal/core/hooks/hooks.checkpointNeeded',
  readGlobalRules: 'google3/third_party/jetski/cortex/customizations/customizations.(*Manager).readGlobalRules',
  parseRuleFile: 'google3/third_party/jetski/cortex/customizations/customizations.(*Manager).parseRuleFile',
  convertSkillPath: 'google3/third_party/jetski/cortex/customizations/customizations.convertSkillPath',
  computeTruncated: 'google3/third_party/jetski/cortex/customizations/customizations.(*Manager).computeTruncatedCustomizations',
};

const HOST_SYMBOL_MARKER = 'cortex_pb/cortex_go_proto.(*CheckpointConfig).';
const HOST_FALLBACK_SYMBOLS = [
  'google3/third_party/jetski/language_server/jetbox_state_store/jetbox_state_store.forwardChanges',
  'google3/third_party/jetski/language_server/auth_client/authclient.closeListeners',
  'google3/third_party/jetski/cortex/implicit/implicit.recordCortexTrajectory',
  'google3/third_party/jetski/language_server/streaming/streaming.(*CompletionStreamer).Close',
];
const HOST_PREFERENCE = [
  '(*CheckpointConfig).SetSessionSummaryPromptOverride',
  '(*CheckpointConfig).SetContextWindow',
  '(*CheckpointConfig).SetCheckpointPromptOverride',
  '(*CheckpointConfig).SetContinuationPromptOverride',
  ...HOST_FALLBACK_SYMBOLS,
];

const HOST_SPAN_X64 = 0x20 + 46;
const HOST_NOOP_ENTRY_X64 = Buffer.from('31c031db31c9c3', 'hex');
const DATA_SEGMENT_SKIP = [
  '__DWARF', '__LINKEDIT', '__eh_frame', '.debug', '.zdebug',
  '.reloc', '.rela', '.rsrc', '.symtab', '.strtab', '.comment', '.note',
];

function bsearchFtab(data, ftabBase, nfunc, targetFuncOff) {
  let lo = 0;
  let hi = nfunc - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const foff = data.readUInt32LE(ftabBase + mid * 8 + 4);
    if (foff === targetFuncOff) return mid;
    if (foff < targetFuncOff) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function describeFunction(img, goTextVA, symbol, pcStart, pcEnd) {
  const vaStart = goTextVA + BigInt(pcStart);
  const fileStart = img.vaToFile(vaStart);
  return {
    symbol,
    pcStart,
    pcEnd,
    vaStart,
    vaEnd: goTextVA + BigInt(pcEnd),
    fileStart,
    fileEnd: fileStart + (pcEnd - pcStart),
  };
}

function locateGoFunctions(img) {
  const magic = Buffer.from([0xf1, 0xff, 0xff, 0xff, 0x00, 0x00, 0x01, 0x08]);
  const wantRev = new Map(Object.entries(TARGET_FUNCS).map(([k, v]) => [v, k]));
  const data = img.data;
  let pos = 0;

  while (true) {
    const idx = findInRange(data, magic, pos);
    if (idx === -1) break;
    pos = idx + 1;
    if (idx + 72 > data.length) continue;

    const nfuncBig = data.readBigUInt64LE(idx + 8);
    const textStart = data.readBigUInt64LE(idx + 24);
    const funcnameOffBig = data.readBigUInt64LE(idx + 32);
    const cuOffBig = data.readBigUInt64LE(idx + 40);
    const pclnOffBig = data.readBigUInt64LE(idx + 64);

    if (!(nfuncBig > 1000n && nfuncBig < 5000000n && funcnameOffBig < BigInt(data.length) && pclnOffBig < BigInt(data.length))) {
      continue;
    }
    const nfunc = Number(nfuncBig);
    const funcnameOff = Number(funcnameOffBig);
    const cuOff = Number(cuOffBig);
    const pclnOff = Number(pclnOffBig);
    const ftabBase = idx + pclnOff;
    const namesBase = idx + funcnameOff;
    if (ftabBase + (nfunc + 1) * 8 > data.length) continue;

    const namesEnd = cuOff > funcnameOff ? Math.min(data.length, idx + cuOff) : data.length;
    const firstFoff = data.readUInt32LE(ftabBase + 4);
    const lastFoff = data.readUInt32LE(ftabBase + (nfunc - 1) * 8 + 4);
    const funcrecStart = ftabBase + firstFoff;
    const funcrecEnd = Math.min(data.length, ftabBase + lastFoff + 64);

    function lookupNameOff(noff, hint = funcrecStart) {
      const needle = int32LE(noff);
      const starts = hint > funcrecStart ? [hint, funcrecStart] : [funcrecStart];
      for (const startPos of starts) {
        let cur = startPos;
        while (true) {
          const at = findInRange(data, needle, cur, funcrecEnd);
          if (at === -1) break;
          const i = bsearchFtab(data, ftabBase, nfunc, (at - 4) - ftabBase);
          if (i !== -1) {
            const sOff = data.readUInt32LE(ftabBase + i * 8);
            const eOff = data.readUInt32LE(ftabBase + (i + 1) * 8);
            return [[sOff, eOff], at + 4];
          }
          cur = at + 1;
        }
      }
      return [null, hint];
    }

    const found = {};
    for (const [k, sym] of Object.entries(TARGET_FUNCS)) {
      const symBuf = Buffer.from(sym, 'utf8');
      const wrapped = Buffer.concat([Buffer.from([0]), symBuf, Buffer.from([0])]);
      let at = findInRange(data, wrapped, Math.max(0, namesBase - 1), namesEnd);
      if (at === -1 && data.subarray(namesBase, namesBase + symBuf.length + 1).equals(Buffer.concat([symBuf, Buffer.from([0])]))) {
        at = namesBase - 1;
      }
      if (at !== -1) {
        const [bounds] = lookupNameOff((at + 1) - namesBase);
        if (bounds !== null) found[k] = bounds;
      }
    }

    if (Object.keys(found).length !== Object.keys(TARGET_FUNCS).length) {
      continue;
    }

    const hosts = {};
    const markerBuf = Buffer.from(HOST_SYMBOL_MARKER, 'utf8');
    let mPos = namesBase;
    let recHint = funcrecStart;
    while (true) {
      const at = findInRange(data, markerBuf, mPos, namesEnd);
      if (at === -1) break;
      const chunkStart = Math.max(0, namesBase - 1);
      const revIdx = data.subarray(chunkStart, at).lastIndexOf(0);
      const sStart = revIdx === -1 ? namesBase : chunkStart + revIdx + 1;
      const sEnd = findInRange(data, Buffer.from([0]), at, namesEnd);
      if (sEnd === -1) break;
      const name = data.subarray(sStart, sEnd).toString('utf8');
      if (!wantRev.has(name)) {
        const [bounds, nextHint] = lookupNameOff(sStart - namesBase, recHint);
        recHint = nextHint;
        if (bounds !== null) hosts[name] = bounds;
      }
      mPos = sEnd + 1;
    }
    for (const fbSym of HOST_FALLBACK_SYMBOLS) {
      const symBuf = Buffer.from(fbSym, 'utf8');
      const wrapped = Buffer.concat([Buffer.from([0]), symBuf, Buffer.from([0])]);
      let at = findInRange(data, wrapped, Math.max(0, namesBase - 1), namesEnd);
      if (at === -1 && data.subarray(namesBase, namesBase + symBuf.length + 1).equals(Buffer.concat([symBuf, Buffer.from([0])]))) {
        at = namesBase - 1;
      }
      if (at !== -1) {
        const [bounds] = lookupNameOff((at + 1) - namesBase);
        if (bounds !== null) hosts[fbSym] = bounds;
      }
    }

    let goTextVA = textStart;
    if (goTextVA === 0n) {
      const totalLen = BigInt(data.readUInt32LE(ftabBase + nfunc * 8));
      const execRanges = img.segments.filter((s) => s.isExec).map((s) => [s.va, s.va + s.vsize]);
      let pclnVA = null;
      for (const seg of img.segments) {
        if (idx >= seg.rawPtr && idx < seg.rawPtr + seg.rawSize) {
          pclnVA = seg.va + BigInt(idx - seg.rawPtr);
          break;
        }
      }
      if (pclnVA !== null) {
        const needle = Buffer.alloc(8);
        needle.writeBigUInt64LE(pclnVA, 0);
        for (const seg of img.segments) {
          if (seg.isExec || seg.rawSize < 256) continue;
          let sPos = seg.rawPtr;
          while (true) {
            const at = findInRange(data, needle, sPos, seg.rawPtr + seg.rawSize - 240);
            if (at === -1) break;
            for (let mOff = at + 8; mOff < at + 240; mOff += 8) {
              const minpc = data.readBigUInt64LE(mOff);
              const maxpc = data.readBigUInt64LE(mOff + 8);
              if (maxpc - minpc === totalLen && execRanges.some(([lo, hi]) => minpc >= lo && minpc < hi)) {
                goTextVA = minpc;
                break;
              }
            }
            if (goTextVA !== 0n) break;
            sPos = at + 1;
          }
          if (goTextVA !== 0n) break;
        }
      }
      if (goTextVA === 0n) {
        for (const seg of img.segments) {
          if (seg.isExec) continue;
          for (let off = seg.rawPtr; off < seg.rawPtr + seg.rawSize - 16; off += 8) {
            const minpc = data.readBigUInt64LE(off);
            const maxpc = data.readBigUInt64LE(off + 8);
            if (maxpc - minpc === totalLen && execRanges.some(([lo, hi]) => minpc >= lo && minpc < hi)) {
              goTextVA = minpc;
              break;
            }
          }
          if (goTextVA !== 0n) break;
        }
      }
    }
    if (goTextVA === 0n) {
      throw new Error('已找到 pclntab 但无法从 moduledata 解析 Go .text 基址');
    }

    const funcs = {};
    for (const [k, [sOff, eOff]] of Object.entries(found)) {
      funcs[k] = describeFunction(img, goTextVA, TARGET_FUNCS[k], sOff, eOff);
    }
    return { pclnOff: idx, goTextVA, funcs, hosts };
  }

  throw new Error(`未能在 pclntab 中定位所需的全部 ${Object.keys(TARGET_FUNCS).length} 个 Go 函数`);
}

function orderHostCandidates(hosts) {
  const ordered = [];
  const allNames = Object.keys(hosts);
  for (const suffix of HOST_PREFERENCE) {
    for (const n of allNames.filter((x) => x.endsWith(suffix) && !ordered.includes(x)).sort()) {
      ordered.push(n);
    }
  }
  const rest = allNames.filter((x) => !ordered.includes(x)).sort((a, b) => {
    const da = hosts[a][1] - hosts[a][0];
    const db = hosts[b][1] - hosts[b][0];
    return da !== db ? da - db : a.localeCompare(b);
  });
  return [...ordered, ...rest];
}

function goTextBounds(img, goTextVA) {
  for (const seg of img.segments) {
    if (seg.isExec && goTextVA >= seg.va && goTextVA < seg.va + seg.vsize) {
      return { lo: seg.rawPtr, hi: seg.rawPtr + seg.rawSize, delta: seg.va - BigInt(seg.rawPtr) };
    }
  }
  throw new Error('Go 代码段未位于可执行节内');
}

function collectTextReferencesX64(img, goTextVA, wantedSet) {
  if (wantedSet.size === 0) return new Map();
  const { lo, hi, delta } = goTextBounds(img, goTextVA);
  const data = img.data;
  const sites = new Map();
  const note = (target, site) => {
    if (wantedSet.has(target)) {
      if (!sites.has(target)) sites.set(target, []);
      sites.get(target).push(site);
    }
  };
  for (const [opcode, length, isSignedByte] of [[0xe8, 5, false], [0xe9, 5, false], [0xeb, 2, true]]) {
    let pos = lo;
    const end = hi - length;
    while (pos < end) {
      pos = findInRange(data, opcode, pos, end);
      if (pos < 0) break;
      const disp = isSignedByte ? data.readInt8(pos + 1) : data.readInt32LE(pos + 1);
      const site = BigInt(pos) + delta;
      note(site + BigInt(length) + BigInt(disp), site);
      pos += 1;
    }
  }
  return sites;
}

function storedAddressPresent(img, funcVA) {
  const needle = Buffer.alloc(8);
  needle.writeBigUInt64LE(funcVA, 0);
  for (const seg of img.segments) {
    if (!seg.rawSize || DATA_SEGMENT_SKIP.some((p) => seg.name.startsWith(p))) continue;
    if (findInRange(img.data, needle, seg.rawPtr, seg.rawPtr + seg.rawSize) !== -1) return true;
  }
  return false;
}

function validCheckpointEntryX64(img, func) {
  const code = img.data.subarray(func.fileStart, func.fileEnd);
  let branchAt = -1;
  if (code.subarray(0, 4).equals(Buffer.from('493b6610', 'hex'))) branchAt = 4;
  else if (code.subarray(0, 4).equals(Buffer.from('4c8da424', 'hex')) && code.subarray(8, 12).equals(Buffer.from('4d3b6610', 'hex'))) branchAt = 12;
  else if (code.subarray(0, 4).equals(Buffer.from('4c8d6424', 'hex')) && code.subarray(5, 9).equals(Buffer.from('4d3b6610', 'hex'))) branchAt = 9;
  else return false;

  if (code[branchAt] === 0x76 && code.length >= branchAt + 2) {
    const dest = branchAt + 2 + code.readInt8(branchAt + 1);
    return branchAt + 2 <= dest && dest < code.length;
  }
  if (code[branchAt] === 0x0f && code[branchAt + 1] === 0x86 && code.length >= branchAt + 6) {
    const dest = branchAt + 6 + code.readInt32LE(branchAt + 2);
    return branchAt + 6 <= dest && dest < code.length;
  }
  return false;
}

function entryHasNopFillX64(span) {
  let count = 0;
  for (let i = 0; i < span.length; i++) if (span[i] === 0x90) count++;
  return count >= 2;
}

function chooseTrampolineHost(img, funcs, hosts, goTextVA) {
  if (!hosts || Object.keys(hosts).length === 0) {
    throw new Error('未找到可用的 (*CheckpointConfig) 跳板宿主函数');
  }
  const required = new Set(Object.values(funcs).map((f) => f.symbol));
  const candidates = orderHostCandidates(hosts).filter((n) => !required.has(n));
  const records = {};
  for (const n of candidates) {
    records[n] = describeFunction(img, goTextVA, n, hosts[n][0], hosts[n][1]);
  }
  for (const name of candidates) {
    const func = records[name];
    if (func.fileEnd - func.fileStart >= HOST_SPAN_X64 &&
        img.data.subarray(func.fileStart, func.fileStart + HOST_NOOP_ENTRY_X64.length).equals(HOST_NOOP_ENTRY_X64)) {
      return { host: func, hostAmbiguous: false };
    }
  }
  const wanted = new Set(Object.values(records).map((r) => r.vaStart));
  const references = collectTextReferencesX64(img, goTextVA, wanted);
  const rejected = [];
  let firstUnclean = null;
  for (const name of candidates) {
    const func = records[name];
    const size = func.fileEnd - func.fileStart;
    if (size < HOST_SPAN_X64) { rejected.push(`${name}: ${size} bytes`); continue; }
    const sites = references.get(func.vaStart) || [];
    if (sites.some((s) => s < func.vaStart || s >= func.vaEnd)) { rejected.push(`${name}: branched to`); continue; }
    if (storedAddressPresent(img, func.vaStart)) { rejected.push(`${name}: address stored`); continue; }
    const span = img.data.subarray(func.fileStart, func.fileStart + HOST_NOOP_ENTRY_X64.length);
    if (validCheckpointEntryX64(img, func) && !entryHasNopFillX64(span)) {
      return { host: func, hostAmbiguous: firstUnclean !== null };
    }
    if (!firstUnclean) firstUnclean = func;
  }
  if (firstUnclean) return { host: firstUnclean, hostAmbiguous: true };
  throw new Error('没有未被引用的 (*CheckpointConfig) 宿主函数: ' + (rejected.slice(0, 4).join('; ') || 'none present'));
}

module.exports = {
  TARGET_FUNCS,
  HOST_SPAN_X64,
  HOST_NOOP_ENTRY_X64,
  locateGoFunctions,
  chooseTrampolineHost,
  validCheckpointEntryX64,
};
