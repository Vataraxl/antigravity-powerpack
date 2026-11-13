'use strict';

/**
 * 免 TUN 代理增强模块 (No-TUN Proxy Module)
 * 1. 为 Electron 与 language_server.exe 子进程注入 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY 环境变量；
 * 2. 生成并维护 version.dll 配套的 config.json 代理规则（默认屏蔽 UDP/直连 DNS，过滤目标进程）；
 * 3. 仓库零二进制策略：按需复用本机或从 yuaotian/antigravity-proxy 官方 Release 拉取并校验 SHA-256；
 * 4. 可选同步更新 Windows 桌面 / 开始菜单快捷方式的 --proxy-server 启动参数。
 */

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { getAntigravityUserDir } = require('../../core/paths');

const PROXY_ENV_MARKER = '// === [Powerpack Proxy Env] ===';

function buildProxyUrl(proxyCfg) {
  const scheme = proxyCfg.type === 'http' ? 'http' : 'socks5';
  return `${scheme}://${proxyCfg.host}:${proxyCfg.port}`;
}

function buildHttpFallbackUrl(proxyCfg) {
  return `http://${proxyCfg.host}:${proxyCfg.port}`;
}

/**
 * 生成与 Antigravity 2.x/3.x language_server.exe 兼容的 version.dll 配置文件
 */
function buildDllConfig(proxyCfg) {
  return {
    fake_ip: {
      cidr: '198.18.0.0/15',
      enabled: true,
    },
    _generator: 'antigravity-powerpack',
    _note: 'Local proxy config for Antigravity No-TUN support. Customize proxy.port to match your proxy client.',
    traffic_logging: false,
    target_processes: [
      'language_server_windows',
      'language_server.exe',
      'Antigravity.exe',
      'node.exe',
    ],
    proxy_rules: {
      allowed_ports: [80, 443],
      udp_fallback: 'block',
      ipv6_mode: 'proxy',
      routing: {
        rules: [],
        use_default_private: true,
        default_action: 'proxy',
        enabled: true,
        priority_mode: 'order',
      },
      udp_mode: 'block',
      dns_mode: 'direct',
    },
    child_injection_mode: 'filtered',
    timeout: {
      recv: 5000,
      connect: 5000,
      send: 5000,
    },
    log_level: 'info',
    child_injection: true,
    proxy: {
      port: proxyCfg.port,
      type: proxyCfg.type || 'socks5',
      host: proxyCfg.host || '127.0.0.1',
    },
    child_injection_exclude: [],
  };
}

function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m) {
      map.set(m[2].trim(), m[1].toLowerCase());
    }
  }
  return map;
}

function fetchBuffer(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https://') ? https : http;
    const req = client.get(url, {
      headers: { 'User-Agent': 'antigravity-powerpack/1.0' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
        const nextUrl = new URL(res.headers.location, url).toString();
        res.resume();
        return resolve(fetchBuffer(nextUrl, maxRedirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} while fetching ${url}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(25000, () => req.destroy(new Error(`Timeout fetching ${url}`)));
    req.on('error', reject);
  });
}

async function downloadVerifiedVersionDll(cacheDir) {
  const relJson = await fetchBuffer('https://api.github.com/repos/yuaotian/antigravity-proxy/releases/latest');
  const release = JSON.parse(relJson.toString('utf8'));
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const winZipAsset = assets.find((a) => /ide-win-x64\.zip$/i.test(a.name));
  const shaAsset = assets.find((a) => /SHA256SUMS\.txt$/i.test(a.name));
  if (!winZipAsset || !shaAsset) {
    throw new Error('未能从官方 Release 中找到 win-x64 压缩包或 SHA256SUMS.txt');
  }

  const shaMap = parseSha256Sums((await fetchBuffer(shaAsset.browser_download_url)).toString('utf8'));
  const expectedSha = shaMap.get(winZipAsset.name);
  if (!expectedSha) {
    throw new Error(`SHA256SUMS.txt 中缺少 ${winZipAsset.name} 的校验值`);
  }

  const zipBuf = await fetchBuffer(winZipAsset.browser_download_url);
  const actualSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  if (actualSha !== expectedSha) {
    throw new Error(`ZIP 哈希校验失败 (expected=${expectedSha}, actual=${actualSha})`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy_proxy_dl_'));
  try {
    const zipPath = path.join(tmpDir, winZipAsset.name);
    const extractDir = path.join(tmpDir, 'out');
    fs.writeFileSync(zipPath, zipBuf);
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
    ], { windowsHide: true });

    // 递归查找解压产物中的 version.dll
    const stack = [extractDir];
    let dllFound = null;
    while (stack.length) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile() && entry.name.toLowerCase() === 'version.dll') {
          dllFound = full;
          break;
        }
      }
      if (dllFound) break;
    }
    if (!dllFound) {
      throw new Error('下载的发布压缩包内未找到 version.dll');
    }

    fs.mkdirSync(cacheDir, { recursive: true });
    const cachedDll = path.join(cacheDir, 'version.dll');
    fs.copyFileSync(dllFound, cachedDll);
    return { source: `github:${release.tag_name}`, dllPath: cachedDll, sha256: actualSha };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function findExistingVersionDll(progDir, cacheDir) {
  const legacyBackup = path.join(getAntigravityUserDir(), 'proxy-backup', 'version.dll');
  const candidates = [
    path.join(cacheDir, 'version.dll'),
    path.join(progDir, 'version.dll'),
    legacyBackup,
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

/**
 * 部署 No-TUN 代理（config.json + version.dll），兼容进程运行锁定与缓存复用
 */
async function deployProxyFiles({ progDir, cacheDir, proxyCfg, allowDownload = true }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const cfgObj = buildDllConfig(proxyCfg);
  const cfgText = JSON.stringify(cfgObj, null, 2) + '\n';
  fs.writeFileSync(path.join(cacheDir, 'config.json'), cfgText, 'utf8');
  if (fs.existsSync(progDir)) {
    fs.writeFileSync(path.join(progDir, 'config.json'), cfgText, 'utf8');
  }

  let dllStatus = 'skipped';
  if (proxyCfg.useDll !== false) {
    let sourceDll = findExistingVersionDll(progDir, cacheDir);
    if (!sourceDll && allowDownload) {
      const dl = await downloadVerifiedVersionDll(cacheDir);
      sourceDll = dl.dllPath;
      dllStatus = `downloaded(${dl.source})`;
    } else if (sourceDll) {
      const cachedDll = path.join(cacheDir, 'version.dll');
      if (path.resolve(sourceDll).toLowerCase() !== path.resolve(cachedDll).toLowerCase()) {
        fs.copyFileSync(sourceDll, cachedDll);
      }
      dllStatus = 'reused-local';
    } else {
      dllStatus = 'missing';
    }

    const cachedDll = path.join(cacheDir, 'version.dll');
    const dstDll = path.join(progDir, 'version.dll');
    if (fs.existsSync(cachedDll) && fs.existsSync(progDir)) {
      try {
        const needCopy = !fs.existsSync(dstDll) || fs.statSync(dstDll).size !== fs.statSync(cachedDll).size;
        if (needCopy) fs.copyFileSync(cachedDll, dstDll);
      } catch (err) {
        if (err.code === 'EBUSY' || err.code === 'EPERM') {
          dllStatus = 'locked-in-use';
        } else {
          throw err;
        }
      }
    }
  }

  return { dllStatus, configPath: path.join(progDir, 'config.json') };
}

/**
 * 向 dist/utils.js 注入子进程代理环境变量（适配所有平台，无需 DLL 即可生效部分链路）
 */
function patchUtilsProxyEnv(utilsContent, proxyCfg) {
  if (utilsContent.includes(PROXY_ENV_MARKER)) return utilsContent;
  const proxyUrl = buildHttpFallbackUrl(proxyCfg);
  const helper = `\n${PROXY_ENV_MARKER}
function __applyPowerpackProxyEnv(envObj) {
    try {
        if (!envObj || typeof envObj !== 'object') return;
        const url = ${JSON.stringify(proxyUrl)};
        for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) {
            if (!envObj[k]) envObj[k] = url;
        }
        if (!envObj.ALL_PROXY && !envObj.all_proxy) {
            envObj.ALL_PROXY = ${JSON.stringify(buildProxyUrl(proxyCfg))};
        }
        if (!envObj.NO_PROXY && !envObj.no_proxy) {
            envObj.NO_PROXY = '127.0.0.1,localhost,::1';
        }
    } catch (_) {}
}
__applyPowerpackProxyEnv(process.env);
`;
  let out = utilsContent.replace('"use strict";', '"use strict";\n' + helper);
  const setupMarker = 'function setupNodeWrapper(env) {';
  if (out.includes(setupMarker)) {
    out = out.replace(setupMarker, setupMarker + '\n    __applyPowerpackProxyEnv(env);');
  }
  return out;
}

function updateWindowsShortcuts({ progDir, proxyCfg }) {
  if (process.platform !== 'win32' || proxyCfg.updateDesktopShortcut === false) return [];
  const exePath = path.join(progDir, 'Antigravity.exe');
  if (!fs.existsSync(exePath)) return [];
  const proxyArg = `--proxy-server="http://${proxyCfg.host}:${proxyCfg.port}"`;
  const lnkCandidates = [
    path.join(os.homedir(), 'Desktop', 'Antigravity.lnk'),
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Antigravity.lnk'),
  ];
  const updated = [];
  for (const lnk of lnkCandidates) {
    if (!fs.existsSync(lnk)) continue;
    try {
      const ps = `
        $sh = New-Object -ComObject WScript.Shell;
        $s = $sh.CreateShortcut('${lnk.replace(/'/g, "''")}');
        $s.TargetPath = '${exePath.replace(/'/g, "''")}';
        $s.Arguments = '${proxyArg.replace(/'/g, "''")}';
        $s.Save();
      `;
      execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
      updated.push(lnk);
    } catch (_) {}
  }
  return updated;
}

function testProxyReachable(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (_) {}
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

module.exports = {
  PROXY_ENV_MARKER,
  buildProxyUrl,
  buildHttpFallbackUrl,
  buildDllConfig,
  parseSha256Sums,
  deployProxyFiles,
  patchUtilsProxyEnv,
  updateWindowsShortcuts,
  testProxyReachable,
};
