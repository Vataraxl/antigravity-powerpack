'use strict';

/**
 * x86_64 机器码指令解码、46 字节跳板生成及 24K/20K 规则上限修改计划生成器
 */

const { findInRange, uint32LE, int32LE } = require('./pe-image');
const { HOST_SPAN_X64, HOST_NOOP_ENTRY_X64 } = require('./go-pclntab');

const DEFAULT_256K_TOKEN_LIMIT = 256000;
const DEFAULT_CONTEXT_LIMIT = 512000;
const HIGH_CONTEXT_LIMIT = 734000;
const MAX_CONTEXT_LIMIT = 1048576;

function buildX64Plan(img, funcs, contextLimit = DEFAULT_CONTEXT_LIMIT) {
  const data = img.data;
  const fbytes = (k) => data.subarray(funcs[k].fileStart, funcs[k].fileEnd);

  const bPlanner = fbytes('GetPlannerConfig');
  if (!bPlanner.subarray(0, 7).equals(Buffer.from('4885c07405488b', 'hex')) || bPlanner[7] !== 0x40 || bPlanner[9] !== 0xc3) {
    throw new Error(`GetPlannerConfig 机器码不符合预期: ${bPlanner.subarray(0, 12).toString('hex')}`);
  }
  const plannerOff = bPlanner[8];

  const bModel = fbytes('GetPlanModel');
  if (!bModel.subarray(0, 6).equals(Buffer.from('4885c074048b', 'hex')) || bModel[6] !== 0x40 || bModel[8] !== 0xc3) {
    throw new Error(`GetPlanModel 机器码不符合预期: ${bModel.subarray(0, 12).toString('hex')}`);
  }
  const planModelOff = bModel[7];

  const bLimit = fbytes('GetMaxTokenLimit');
  if (!bLimit.subarray(0, 6).equals(Buffer.from('4885c074048b', 'hex')) || bLimit[6] !== 0x40 || bLimit[8] !== 0xc3) {
    throw new Error(`GetMaxTokenLimit 机器码不符合预期: ${bLimit.subarray(0, 12).toString('hex')}`);
  }
  const maxLimitOff = bLimit[7];

  const bApply = fbytes('applyOverride');
  const fApply = funcs.applyOverride;
  const epilogueNeedle = Buffer.from('31c9c9c3', 'hex');
  const tailIdx = bApply.indexOf(epilogueNeedle);
  if (tailIdx < 9 || bApply.indexOf(epilogueNeedle, tailIdx + 1) !== -1) {
    throw new Error('未能唯一定位 applyFeatureProviderCheckpointOverrideConfig 返回序列 (31 c9 c9 c3)');
  }

  const fChk = funcs.trampolineHost;
  if (fChk.fileEnd - fChk.fileStart < HOST_SPAN_X64) {
    throw new Error(`${fChk.symbol} 体积不足以容纳跳板`);
  }
  const chkVA = fChk.vaStart;
  const chkFoff = fChk.fileStart;
  const trampVA = chkVA + 0x20n;
  const trampFoff = chkFoff + 0x20;

  const exitRelA = tailIdx - 6;
  const exitCurA = bApply.subarray(exitRelA, exitRelA + 6);
  const exitRelB = tailIdx - 9;
  const exitCurB = bApply.subarray(exitRelB, exitRelB + 9);
  const trampDone = data.subarray(trampFoff + 35, trampFoff + 41);

  let exitLayout, checkpointOff, exitRel;
  if (exitCurA.subarray(0, 3).equals(Buffer.from('488948', 'hex')) && exitCurA.subarray(4, 6).equals(Buffer.from('31db', 'hex'))) {
    exitLayout = 'rax_rcx';
    checkpointOff = exitCurA[3];
    exitRel = exitRelA;
  } else if (exitCurB.subarray(0, 3).equals(Buffer.from('488942', 'hex')) && exitCurB.subarray(4, 9).equals(Buffer.from('4889d031db', 'hex'))) {
    exitLayout = 'rdx_rax';
    checkpointOff = exitCurB[3];
    exitRel = exitRelB;
  } else if (trampDone.subarray(0, 3).equals(Buffer.from('488948', 'hex')) && trampDone.subarray(4, 6).equals(Buffer.from('31db', 'hex')) && exitCurA[0] === 0xe9 && exitCurA[5] === 0x90) {
    exitLayout = 'rax_rcx';
    checkpointOff = trampDone[3];
    exitRel = exitRelA;
  } else if (trampDone.subarray(0, 3).equals(Buffer.from('488942', 'hex')) && trampDone.subarray(4, 6).equals(Buffer.from('31db', 'hex')) && exitCurB[0] === 0xe9 && exitCurB.subarray(5, 9).equals(Buffer.from('904889d0', 'hex'))) {
    exitLayout = 'rdx_rax';
    checkpointOff = trampDone[3];
    exitRel = exitRelB;
  } else {
    throw new Error(`未识别的 applyOverride 出口指令: ${exitCurB.toString('hex')}`);
  }

  const exitVA = fApply.vaStart + BigInt(exitRel);
  const exitFoff = fApply.fileStart + exitRel;
  const jmpToTrampRel = Number(trampVA - (exitVA + 5n));
  if (jmpToTrampRel < -0x80000000 || jmpToTrampRel > 0x7fffffff) {
    throw new Error('跳板地址超出 32 位相对跳转范围');
  }
  const jmpBackRel = Number((exitVA + 6n) - (trampVA + 46n));

  let exitBefore, exitAfter, trampAfter;
  if (exitLayout === 'rax_rcx') {
    exitBefore = Buffer.from([0x48, 0x89, 0x48, checkpointOff, 0x31, 0xdb]);
    exitAfter = Buffer.concat([Buffer.from([0xe9]), int32LE(jmpToTrampRel), Buffer.from([0x90])]);
    trampAfter = Buffer.concat([
      Buffer.from('4885c9741e', 'hex'),
      Buffer.from([0x48, 0x8b, 0x50, plannerOff]),
      Buffer.from('4885d27415', 'hex'),
      Buffer.from([0x8b, 0x51, maxLimitOff]),
      Buffer.from('81fa', 'hex'),
      uint32LE(DEFAULT_256K_TOKEN_LIMIT),
      Buffer.from('750a0f1f00', 'hex'),
      Buffer.from([0xc7, 0x41, maxLimitOff]),
      uint32LE(contextLimit),
      Buffer.from([0x48, 0x89, 0x48, checkpointOff, 0x31, 0xdb, 0xe9]),
      int32LE(jmpBackRel),
    ]);
  } else {
    exitBefore = Buffer.from([0x48, 0x89, 0x42, checkpointOff, 0x48, 0x89, 0xd0, 0x31, 0xdb]);
    exitAfter = Buffer.concat([Buffer.from([0xe9]), int32LE(jmpToTrampRel), Buffer.from('904889d0', 'hex')]);
    trampAfter = Buffer.concat([
      Buffer.from('4885c0741e', 'hex'),
      Buffer.from([0x48, 0x8b, 0x4a, plannerOff]),
      Buffer.from('4885c97415', 'hex'),
      Buffer.from([0x8b, 0x48, maxLimitOff]),
      Buffer.from('81f9', 'hex'),
      uint32LE(DEFAULT_256K_TOKEN_LIMIT),
      Buffer.from('750a0f1f00', 'hex'),
      Buffer.from([0xc7, 0x40, maxLimitOff]),
      uint32LE(contextLimit),
      Buffer.from([0x48, 0x89, 0x42, checkpointOff, 0x31, 0xdb, 0xe9]),
      int32LE(jmpBackRel),
    ]);
  }
  if (trampAfter.length !== 46) {
    throw new Error(`内部错误：跳板长度应为 46 字节，实际 ${trampAfter.length}`);
  }
  const chkEntryAfter = HOST_NOOP_ENTRY_X64;

  // 单文件规则/技能上限：24000 -> 1048576 (1 MiB)
  const ruleSites = [];
  const patBefore = Buffer.from('b9c05d0000', 'hex');
  const patAfter = Buffer.from('b900001000', 'hex');
  for (const k of ['readGlobalRules', 'parseRuleFile', 'convertSkillPath']) {
    const fb = fbytes(k);
    const idxs = [];
    for (let i = 0; i <= fb.length - 5; i++) {
      const s = fb.subarray(i, i + 5);
      if (s.equals(patBefore) || s.equals(patAfter)) idxs.push(i);
    }
    if (idxs.length !== 1) {
      throw new Error(`${k} 中应唯一匹配 1 处 24000/1048576 限制，实际找到 ${idxs.length} 处`);
    }
    const rel = idxs[0];
    ruleSites.push([k, funcs[k].vaStart + BigInt(rel), funcs[k].fileStart + rel, patBefore, patAfter]);
  }

  // 聚合预算：20000 -> 131072
  const fbTrunc = fbytes('computeTruncated');
  const fTrunc = funcs.computeTruncated;
  const r9ZeroBefore = Buffer.from('41b900000000', 'hex');
  const r9DefBefore = Buffer.from('41b9204e0000', 'hex');
  const r9After = Buffer.from('41b900000200', 'hex');
  const midPat = Buffer.from('eb094885d2', 'hex');
  const edxZeroBefore = Buffer.from('31d2eb05ba204e0000', 'hex');
  const edxAfter = Buffer.from('ba00000200660f1f00', 'hex');

  const r9PairIdxs = [];
  for (let i = 0; i <= fbTrunc.length - 17; i++) {
    const a = fbTrunc.subarray(i, i + 6);
    const b = fbTrunc.subarray(i + 6, i + 11);
    const c = fbTrunc.subarray(i + 11, i + 17);
    if ((a.equals(r9ZeroBefore) || a.equals(r9After)) && b.equals(midPat) && (c.equals(r9DefBefore) || c.equals(r9After))) {
      r9PairIdxs.push(i);
    }
  }
  const edxIdxs = [];
  for (let i = 0; i <= fbTrunc.length - 9; i++) {
    const s = fbTrunc.subarray(i, i + 9);
    if (s.equals(edxZeroBefore) || s.equals(edxAfter)) edxIdxs.push(i);
  }
  if (r9PairIdxs.length !== 1 || edxIdxs.length !== 1) {
    throw new Error('未能在 computeTruncatedCustomizations 中匹配 0x4e20 预算指令');
  }
  const r9Rel = r9PairIdxs[0];
  const idxR9 = r9Rel + 11;
  const edxRel = edxIdxs[0];
  const idxEdx = edxRel + 4;

  const storeR9Disp32 = findInRange(fbTrunc, Buffer.from('44898c24', 'hex'), idxR9, idxR9 + 128);
  const storeEdxDisp32 = findInRange(fbTrunc, Buffer.from('899424', 'hex'), idxEdx, idxEdx + 64);
  const storeR9Disp8 = findInRange(fbTrunc, Buffer.from('44894c24', 'hex'), idxR9, idxR9 + 128);
  const storeEdxDisp8 = findInRange(fbTrunc, Buffer.from('895424', 'hex'), idxEdx, idxEdx + 64);

  let budgetSites;
  if (storeR9Disp32 !== -1 && storeEdxDisp32 !== -1) {
    const dispA = fbTrunc.subarray(storeR9Disp32 + 4, storeR9Disp32 + 8);
    const dispB = fbTrunc.subarray(storeEdxDisp32 + 3, storeEdxDisp32 + 7);
    const budget1Before = Buffer.concat([Buffer.from('8b9c24', 'hex'), dispB]);
    const budget1After = Buffer.from('bb000002006690', 'hex');
    const budget2Before = Buffer.concat([Buffer.from('8b8424', 'hex'), dispA]);
    const budget2After = Buffer.from('b8000002006690', 'hex');
    const callMatches = [];
    for (let i = 0; i <= fbTrunc.length - 18; i++) {
      const p1 = fbTrunc.subarray(i, i + 7);
      const p2 = fbTrunc.subarray(i + 7, i + 10);
      const p3 = fbTrunc.subarray(i + 10, i + 17);
      if ((p1.equals(budget1Before) || p1.equals(budget1After)) &&
          p2.equals(Buffer.from('4889c1', 'hex')) &&
          (p3.equals(budget2Before) || p3.equals(budget2After)) &&
          fbTrunc[i + 17] === 0xe8) {
        callMatches.push(i);
      }
    }
    if (callMatches.length !== 1) {
      throw new Error(`computeTruncatedCustomizations 调用点预算匹配数量异常: ${callMatches.length}`);
    }
    const cRel = callMatches[0];
    budgetSites = [
      ['customizations_budget', 'customizations token budget -> 131072', cRel, budget1Before, budget1After],
      ['rules_budget', 'rules token budget -> 131072', cRel + 10, budget2Before, budget2After],
    ];
  } else if (storeR9Disp8 !== -1 && storeEdxDisp8 !== -1) {
    budgetSites = [
      ['rules_budget_zero', 'rules token budget (zero fallback) -> 131072', r9Rel, r9ZeroBefore, r9After],
      ['rules_budget_default', 'rules token budget (default 20000) -> 131072', idxR9, r9DefBefore, r9After],
      ['customizations_budget', 'customizations token budget -> 131072', edxRel, edxZeroBefore, edxAfter],
    ];
  } else {
    throw new Error('未能定位 computeTruncatedCustomizations 栈槽存储指令');
  }

  const changes = [
    {
      name: 'applyOverride_exit',
      purpose: `applyFeatureProviderCheckpointOverrideConfig: jump to ${contextLimit} token context trampoline`,
      va: '0x' + exitVA.toString(16),
      offset: '0x' + exitFoff.toString(16),
      before: exitBefore.toString('hex'),
      after: exitAfter.toString('hex'),
      fixed_before: true,
    },
    {
      name: 'trampolineHost_entry',
      purpose: `${fChk.symbol}: no-op return at entry`,
      va: '0x' + chkVA.toString(16),
      offset: '0x' + chkFoff.toString(16),
      before: data.subarray(chkFoff, chkFoff + chkEntryAfter.length).toString('hex'),
      after: chkEntryAfter.toString('hex'),
      fixed_before: false,
    },
    {
      name: 'trampolineHost_trampoline',
      purpose: `${fChk.symbol}+0x20: universal 1M context max_token_limit=${contextLimit} trampoline`,
      va: '0x' + trampVA.toString(16),
      offset: '0x' + trampFoff.toString(16),
      before: data.subarray(trampFoff, trampFoff + trampAfter.length).toString('hex'),
      after: trampAfter.toString('hex'),
      fixed_before: false,
    },
  ];

  for (const [k, va, foff, bBef, bAft] of ruleSites) {
    changes.push({
      name: `${k}_limit`,
      purpose: `${k}: per-file byte limit 24000 -> 1048576`,
      va: '0x' + va.toString(16),
      offset: '0x' + foff.toString(16),
      before: bBef.toString('hex'),
      after: bAft.toString('hex'),
      fixed_before: true,
    });
  }
  for (const [bName, bDesc, bRel, bBef, bAft] of budgetSites) {
    changes.push({
      name: bName,
      purpose: `computeTruncatedCustomizations: ${bDesc}`,
      va: '0x' + (fTrunc.vaStart + BigInt(bRel)).toString(16),
      offset: '0x' + (fTrunc.fileStart + bRel).toString(16),
      before: bBef.toString('hex'),
      after: bAft.toString('hex'),
      fixed_before: true,
    });
  }

  return {
    fieldOffsets: {
      planner: plannerOff,
      plan_model: planModelOff,
      max_token_limit: maxLimitOff,
      checkpoint: checkpointOff,
    },
    changes,
  };
}

module.exports = {
  DEFAULT_256K_TOKEN_LIMIT,
  DEFAULT_CONTEXT_LIMIT,
  HIGH_CONTEXT_LIMIT,
  MAX_CONTEXT_LIMIT,
  buildX64Plan,
};
