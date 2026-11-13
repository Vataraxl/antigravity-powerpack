'use strict';

/**
 * Antigravity Go 后端二进制补丁器、备份清单管理与恢复器
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { getInstallPaths, getPatchesBackupDir } = require('../../core/paths');
const { sha256Buf, BinaryImage } = require('./pe-image');
const { HOST_NOOP_ENTRY_X64, locateGoFunctions, chooseTrampolineHost, validCheckpointEntryX64 } = require('./go-pclntab');
const { DEFAULT_256K_TOKEN_LIMIT, DEFAULT_CONTEXT_LIMIT, MAX_CONTEXT_LIMIT, buildX64Plan } = require('./x64-planner');
const { inspectRecentSessions } = require('./session-db');

function selectRestoreBackup(target, backupDir, currentSha = null) {
  const cur = currentSha || sha256Buf(fs.readFileSync(target));
  const baseName = path.basename(target);
  const targetResolved = path.resolve(target).toLowerCase();
  if (!fs.existsSync(backupDir)) {
    throw new Error(`备份目录不存在: ${backupDir}`);
  }
  const manifests = fs.readdirSync(backupDir)
    .filter((f) => f.startsWith(`${baseName}-`) && f.includes('-manifest-') && f.endsWith('.json'))
    .sort()
    .reverse();

  let corruptedMatch = null;
  for (const fname of manifests) {
    const mfPath = path.join(backupDir, fname);
    try {
      const mdata = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
      const original = mdata.sha256;
      if (typeof original !== 'string' || !/^[0-9a-f]{64}$/.test(original)) continue;
      const bakPath = mdata.backup_path;
      if (!bakPath || !fs.existsSync(bakPath)) continue;
      if (sha256Buf(fs.readFileSync(bakPath)) !== original) continue;
      if (cur === mdata.patched_sha256 || cur === original) {
        return { manifestPath: mfPath, manifest: mdata, backupPath: bakPath };
      }
      const recResolved = typeof mdata.path === 'string' ? path.resolve(mdata.path).toLowerCase() : null;
      if (!corruptedMatch && recResolved === targetResolved && mdata.interrupted_write === true && cur === mdata.corrupted_disk_sha256) {
        corruptedMatch = { manifestPath: mfPath, manifest: mdata, backupPath: bakPath };
      }
    } catch (_) {}
  }
  if (corruptedMatch) return corruptedMatch;
  throw new Error(`未在 ${backupDir} 中找到与当前二进制匹配的已验证备份: ${target}`);
}

function recordedHashRole(target, sha256, backupDir) {
  if (!backupDir || !fs.existsSync(backupDir)) return null;
  const baseName = path.basename(target);
  const files = fs.readdirSync(backupDir).filter((f) => f.startsWith(`${baseName}-`) && f.includes('manifest') && f.endsWith('.json')).sort();
  for (const fname of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(backupDir, fname), 'utf8'));
      if (data.sha256 === sha256) return 'original';
      if (data.patched_sha256 === sha256) return 'patched';
    } catch (_) {}
  }
  return null;
}

function analyzeBuffer(data, { targetPath = '<buffer>', backupDir = getPatchesBackupDir(), contextLimit = null } = {}) {
  const sha256 = sha256Buf(data);
  const img = new BinaryImage(data);
  const { pclnOff, goTextVA, funcs, hosts } = locateGoFunctions(img);

  const tryUpgrade = () => {
    if (!backupDir || targetPath === '<buffer>') return null;
    try {
      const { manifest, backupPath } = selectRestoreBackup(targetPath, backupDir, sha256);
      if (sha256 === manifest.patched_sha256 && path.resolve(backupPath) !== path.resolve(targetPath)) {
        const bakData = fs.readFileSync(backupPath);
        const bakInfo = analyzeBuffer(bakData, { targetPath: backupPath, backupDir: false, contextLimit });
        if (bakInfo.status === 'UNPATCHED') {
          bakInfo.path = path.resolve(targetPath);
          bakInfo.target_disk_sha256 = sha256;
          bakInfo.upgrade_from_backup = backupPath;
          return bakInfo;
        }
      }
    } catch (_) {}
    return null;
  };

  try {
    const { host, hostAmbiguous } = chooseTrampolineHost(img, funcs, hosts, goTextVA);
    const funcsWithHost = { ...funcs, trampolineHost: host };
    let selectedLimit = contextLimit || DEFAULT_CONTEXT_LIMIT;
    if (contextLimit == null) {
      const start = host.fileStart;
      if (data.subarray(start, start + HOST_NOOP_ENTRY_X64.length).equals(HOST_NOOP_ENTRY_X64)) {
        const candidate = data.readUInt32LE(start + 0x20 + 31);
        if (candidate > DEFAULT_256K_TOKEN_LIMIT && candidate <= MAX_CONTEXT_LIMIT) {
          selectedLimit = candidate;
        }
      }
    }

    const plan = buildX64Plan(img, funcsWithHost, selectedLimit);

    let allAfter = true;
    let allFixedBefore = true;
    for (const c of plan.changes) {
      const off = parseInt(c.offset, 16);
      const aft = Buffer.from(c.after, 'hex');
      const bef = Buffer.from(c.before, 'hex');
      const cur = data.subarray(off, off + aft.length);
      if (!cur.equals(aft)) allAfter = false;
      if (c.fixed_before && !cur.equals(bef)) allFixedBefore = false;
    }

    const checkpointNeededIntact = validCheckpointEntryX64(img, funcs.checkpointNeeded);
    let status;
    if (allAfter && checkpointNeededIntact) {
      status = 'ALREADY_PATCHED';
    } else if (allFixedBefore && checkpointNeededIntact) {
      const entry = plan.changes.find((c) => c.name === 'trampolineHost_entry');
      const tramp = plan.changes.find((c) => c.name === 'trampolineHost_trampoline');
      const entryAft = Buffer.from(entry.after, 'hex');
      const entryAt = parseInt(entry.offset, 16);
      const originalEntry = !data.subarray(entryAt, entryAt + entryAft.length).equals(entryAft) &&
        (!hostAmbiguous || backupDir === false || recordedHashRole(targetPath, sha256, backupDir) === 'original');
      let partial = false;
      for (const ch of [entry, tramp]) {
        const curB = Buffer.from(ch.before, 'hex');
        const patB = Buffer.from(ch.after, 'hex');
        if (curB.equals(patB) || curB.subarray(0, 5).equals(patB.subarray(0, 5))) partial = true;
      }
      status = (originalEntry && !partial) ? 'UNPATCHED' : 'UNKNOWN_OR_PARTIAL';
    } else {
      status = 'UNKNOWN_OR_PARTIAL';
    }

    if (status === 'UNKNOWN_OR_PARTIAL') {
      const up = tryUpgrade();
      if (up) return up;
    }

    const serializedFuncs = {};
    for (const [k, v] of Object.entries(funcsWithHost)) {
      serializedFuncs[k] = {
        symbol: v.symbol,
        pc_start: '0x' + v.pcStart.toString(16),
        pc_end: '0x' + v.pcEnd.toString(16),
        va_start: '0x' + v.vaStart.toString(16),
        va_end: '0x' + v.vaEnd.toString(16),
        file_start: '0x' + v.fileStart.toString(16),
        file_end: '0x' + v.fileEnd.toString(16),
      };
    }

    return {
      path: targetPath === '<buffer>' ? '<buffer>' : path.resolve(targetPath),
      format: img.fmt,
      arch: img.arch,
      size: data.length,
      sha256,
      pclntab_offset: '0x' + pclnOff.toString(16),
      go_text_va: '0x' + goTextVA.toString(16),
      status,
      compatible: status === 'UNPATCHED' || status === 'ALREADY_PATCHED',
      context_limit: selectedLimit,
      host_entry: hostAmbiguous ? 'unverified' : 'recognised',
      field_offsets: plan.fieldOffsets,
      functions: serializedFuncs,
      changes: plan.changes,
    };
  } catch (err) {
    const up = tryUpgrade();
    if (up) return up;
    throw err;
  }
}

function analyzeBinary(targetPath, opts = {}) {
  return analyzeBuffer(fs.readFileSync(targetPath), { ...opts, targetPath });
}

function discoverDefaultTargets() {
  const { progDir, backendExePath } = getInstallPaths();
  const home = os.homedir();
  const candidates = [
    path.join(home, '.gemini', 'bin', 'agy.exe'),
    path.join(home, '.local', 'bin', 'agy.exe'),
    backendExePath,
    path.join(progDir, 'agy.exe'),
  ];
  const unique = new Map();
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) {
        const res = path.resolve(c);
        if (!unique.has(res.toLowerCase())) unique.set(res.toLowerCase(), res);
      }
    } catch (_) {}
  }
  return Array.from(unique.values());
}

function getBinaryVersion(targetPath) {
  try {
    const pkgCand = path.resolve(path.dirname(targetPath), '..', 'app', 'package.json');
    if (fs.existsSync(pkgCand)) {
      const pkg = JSON.parse(fs.readFileSync(pkgCand, 'utf8'));
      if (pkg.version) return 'v' + String(pkg.version).trim();
    }
  } catch (_) {}
  return 'unknown';
}

function runningBackends(targets) {
  const names = new Set(targets.map((t) => path.basename(t).toLowerCase()));
  try {
    const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    const found = [];
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)","(\d+)"/);
      if (m && names.has(m[1].toLowerCase())) {
        found.push({ pid: Number(m[2]), name: m[1] });
      }
    }
    return found;
  } catch (_) {
    return [];
  }
}

function pruneOldBackups(backupDir, targets) {
  if (!fs.existsSync(backupDir)) return [];
  const currentByName = new Map();
  const digestByPath = new Map();
  const installedSet = new Set();

  for (const t of targets) {
    try {
      const res = path.resolve(t).toLowerCase();
      const digest = sha256Buf(fs.readFileSync(res));
      if (!currentByName.has(path.basename(res))) currentByName.set(path.basename(res), new Set());
      currentByName.get(path.basename(res)).add(digest);
      digestByPath.set(res, digest);
      installedSet.add(res);
    } catch (_) {}
  }

  const entries = [];
  for (const f of fs.readdirSync(backupDir).filter((x) => x.includes('manifest') && x.endsWith('.json')).sort()) {
    const full = path.join(backupDir, f);
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (data && typeof data === 'object') entries.push([full, data]);
    } catch (_) {}
  }

  const keep = new Set();
  const stale = [];
  for (const [mf, data] of entries) {
    const nameKey = path.basename(mf).split('-', 1)[0];
    const hashes = currentByName.get(nameKey);
    const bakPath = typeof data.backup_path === 'string' && data.backup_path ? path.resolve(data.backup_path) : null;
    const recPath = typeof data.path === 'string' && data.path ? path.resolve(data.path).toLowerCase() : null;
    const orig = typeof data.sha256 === 'string' && /^[0-9a-f]{64}$/.test(data.sha256) ? data.sha256 : null;
    const pat = typeof data.patched_sha256 === 'string' && /^[0-9a-f]{64}$/.test(data.patched_sha256) ? data.patched_sha256 : null;

    if (!hashes || !orig || !pat || !recPath || !installedSet.has(recPath)) {
      keep.add(mf.toLowerCase());
      if (bakPath) keep.add(bakPath.toLowerCase());
      continue;
    }
    const instDigest = digestByPath.get(recPath);
    if (instDigest === pat || instDigest === orig) {
      keep.add(mf.toLowerCase());
      if (bakPath) keep.add(bakPath.toLowerCase());
    } else {
      stale.push([mf, bakPath]);
    }
  }

  const removed = [];
  for (const [mf, bak] of stale) {
    for (const p of [bak, mf]) {
      if (!p) continue;
      const lp = path.resolve(p).toLowerCase();
      if (keep.has(lp) || !fs.existsSync(p)) continue;
      try {
        const size = fs.statSync(p).size;
        fs.unlinkSync(p);
        removed.push({ path: p, size });
      } catch (_) {
        break;
      }
    }
  }
  return removed;
}

function replaceTargetSafely(outBuf, targetPath, expectedDiskSha256) {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.${path.basename(targetPath)}-patch-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(tmpPath, 'wx');
    try {
      fs.writeSync(fd, outBuf, 0, outBuf.length, 0);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (sha256Buf(fs.readFileSync(targetPath)) !== expectedDiskSha256) {
      throw new Error(`替换前目标文件已变更: ${targetPath}`);
    }
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      if (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') {
        const lockedErr = new Error(`无法替换 ${targetPath}：文件正被运行进程锁定 (${err.code})`);
        lockedErr.code = 'BACKEND_LOCKED';
        throw lockedErr;
      }
      throw err;
    }
  } finally {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
    }
  }
}

function patchTarget(targetPath, {
  backupDir = getPatchesBackupDir(),
  contextLimit = DEFAULT_CONTEXT_LIMIT,
  dryRun = false,
  pruneOld = true,
} = {}) {
  const resolvedTarget = path.resolve(targetPath);
  const info = analyzeBinary(resolvedTarget, { backupDir, contextLimit });
  if (dryRun || info.status === 'ALREADY_PATCHED') {
    return { ...info, modified: false };
  }
  if (info.status !== 'UNPATCHED') {
    throw new Error(`拒绝修补 ${resolvedTarget}：当前状态为 ${info.status}`);
  }

  const procs = runningBackends([resolvedTarget]);
  if (procs.length > 0) {
    return { ...info, status: 'LOCKED_RUNNING', modified: false, runningProcesses: procs };
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const ver = getBinaryVersion(resolvedTarget);
  const baseName = path.basename(resolvedTarget);
  const targetDiskSha = info.target_disk_sha256 || info.sha256;
  const rollbackBytes = fs.readFileSync(resolvedTarget);
  if (sha256Buf(rollbackBytes) !== targetDiskSha) {
    throw new Error('分析期间目标文件发生变动，请重试');
  }
  const rawBytes = info.upgrade_from_backup ? fs.readFileSync(info.upgrade_from_backup) : rollbackBytes;
  if (sha256Buf(rawBytes) !== info.sha256) {
    throw new Error('原版源字节 SHA-256 校验失败');
  }

  const backupFile = path.join(backupDir, `${baseName}-${ver}-original-${info.sha256.slice(0, 16)}.bak`);
  if (fs.existsSync(backupFile)) {
    if (sha256Buf(fs.readFileSync(backupFile)) !== info.sha256) {
      throw new Error(`已存在同路径备份但 SHA-256 不匹配: ${backupFile}`);
    }
  } else {
    const bfd = fs.openSync(backupFile, 'wx');
    try {
      fs.writeSync(bfd, rawBytes, 0, rawBytes.length, 0);
      fs.fsyncSync(bfd);
    } finally {
      fs.closeSync(bfd);
    }
  }

  const out = Buffer.from(rawBytes);
  for (const c of info.changes) {
    const off = parseInt(c.offset, 16);
    const bef = Buffer.from(c.before, 'hex');
    const aft = Buffer.from(c.after, 'hex');
    if (bef.length !== aft.length || !out.subarray(off, off + bef.length).equals(bef)) {
      throw new Error(`偏移 ${c.offset} (${c.purpose}) 原字节校验失败`);
    }
    aft.copy(out, off);
  }

  const patchedCheck = analyzeBuffer(out, { targetPath: '<verify>', backupDir: false, contextLimit });
  if (patchedCheck.status !== 'ALREADY_PATCHED') {
    throw new Error(`内存预验证失败：生成镜像状态为 ${patchedCheck.status}`);
  }

  const patchedSha = sha256Buf(out);
  const pathTag = crypto.createHash('sha256').update(resolvedTarget.toLowerCase()).digest('hex').slice(0, 8);
  const manifestName = `${baseName}-${ver}-manifest-${info.sha256.slice(0, 16)}-${pathTag}-${patchedSha.slice(0, 16)}.json`;
  const manifestPath = path.join(backupDir, manifestName);

  const manifestObj = {
    ...info,
    backup_path: backupFile,
    version: ver,
    patched_sha256: patchedSha,
    patched_size: out.length,
    patched_by: 'antigravity-powerpack',
    patched_at: new Date().toISOString(),
  };

  const prevManifest = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null;
  fs.writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2) + '\n', 'utf8');

  try {
    replaceTargetSafely(out, resolvedTarget, targetDiskSha);
  } catch (err) {
    let diskNow = null;
    try { diskNow = sha256Buf(fs.readFileSync(resolvedTarget)); } catch (_) {}
    if (diskNow === targetDiskSha) {
      if (prevManifest) fs.writeFileSync(manifestPath, prevManifest);
      else try { fs.unlinkSync(manifestPath); } catch (_) {}
    } else if (diskNow !== patchedSha) {
      manifestObj.interrupted_write = true;
      if (diskNow) manifestObj.corrupted_disk_sha256 = diskNow;
      try { fs.writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2) + '\n', 'utf8'); } catch (_) {}
    }
    if (err.code === 'BACKEND_LOCKED') {
      return { ...info, status: 'LOCKED_RUNNING', modified: false, runningProcesses: [] };
    }
    throw err;
  }

  const postCheck = analyzeBinary(resolvedTarget, { backupDir, contextLimit });
  if (postCheck.status !== 'ALREADY_PATCHED') {
    throw new Error(`写入后磁盘验证失败：当前状态 ${postCheck.status}`);
  }

  const removedBackups = pruneOld ? pruneOldBackups(backupDir, [resolvedTarget]) : [];
  return {
    ...postCheck,
    modified: true,
    backup_path: backupFile,
    manifest_path: manifestPath,
    pruned_backups: removedBackups,
  };
}

function restoreTarget(targetPath, { backupDir = getPatchesBackupDir() } = {}) {
  const resolvedTarget = path.resolve(targetPath);
  const procs = runningBackends([resolvedTarget]);
  if (procs.length > 0) {
    return { path: resolvedTarget, operation: 'restore', status: 'LOCKED_RUNNING', runningProcesses: procs };
  }
  const beforeBytes = fs.readFileSync(resolvedTarget);
  const beforeSha = sha256Buf(beforeBytes);
  const { manifestPath, manifest, backupPath } = selectRestoreBackup(resolvedTarget, backupDir, beforeSha);
  const bakBytes = fs.readFileSync(backupPath);
  if (sha256Buf(bakBytes) !== manifest.sha256) {
    throw new Error(`备份哈希校验失败: ${backupPath}`);
  }
  replaceTargetSafely(bakBytes, resolvedTarget, beforeSha);
  if (sha256Buf(fs.readFileSync(resolvedTarget)) !== manifest.sha256) {
    throw new Error(`恢复后磁盘文件哈希校验失败: ${resolvedTarget}`);
  }
  return {
    path: resolvedTarget,
    operation: 'restore',
    status: 'RESTORED',
    before_sha256: beforeSha,
    restored_sha256: manifest.sha256,
    backup_path: backupPath,
    manifest_path: manifestPath,
  };
}

function inspectAllStatus({ targets, contextLimit = null } = {}) {
  const list = targets && targets.length ? targets.map((t) => path.resolve(t)) : discoverDefaultTargets();
  const binaries = list.map((t) => {
    try {
      const info = analyzeBinary(t, { backupDir: getPatchesBackupDir(), contextLimit });
      return { ...info, runningProcesses: runningBackends([t]) };
    } catch (err) {
      return { path: t, status: 'UNSUPPORTED_OR_UNRECOGNIZED', compatible: false, error: err.message, runningProcesses: runningBackends([t]) };
    }
  });
  return { binaries, sessions: inspectRecentSessions(5) };
}

module.exports = {
  inspectAllStatus,
  discoverDefaultTargets,
  runningBackends,
  patchTarget,
  restoreTarget,
  analyzeBuffer,
  analyzeBinary,
  pruneOldBackups,
};
