'use strict';

/**
 * Chrome DevTools Protocol (CDP) 热注入客户端
 * 允许在不重启 Antigravity 窗口的情况下实时注入 CSS 与前端运行时脚本。
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { getAntigravityUserDir } = require('./paths');

function readActiveDebugPort(userDir = getAntigravityUserDir()) {
  const portFile = path.join(userDir, 'DevToolsActivePort');
  if (!fs.existsSync(portFile)) return null;
  const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
  const port = Number(firstLine);
  return Number.isInteger(port) && port > 0 ? port : null;
}

function fetchDebugTargets(port) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/json/list`, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const pages = JSON.parse(body);
          resolve(pages.filter((p) => p.type === 'page' && /^https:\/\/127\.0\.0\.1:\d+\//.test(p.url)));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.setTimeout(2000, () => req.destroy(new Error('CDP request timeout')));
    req.on('error', reject);
  });
}

async function evaluateOnPage(wsUrl, expression) {
  if (typeof WebSocket !== 'function') {
    throw new Error('当前 Node.js 环境不支持全局 WebSocket');
  }
  const ws = new WebSocket(wsUrl);
  try {
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return await new Promise((resolve, reject) => {
      const id = 1;
      const timer = setTimeout(() => reject(new Error('CDP evaluate timeout')), 5000);
      const handler = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.id === id) {
            clearTimeout(timer);
            ws.removeEventListener('message', handler);
            if (msg.exceptionDetails) {
              reject(new Error(msg.exceptionDetails.text || 'CDP evaluation exception'));
            } else {
              resolve(msg.result?.result?.value);
            }
          }
        } catch (_) {}
      };
      ws.addEventListener('message', handler);
      ws.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true },
      }));
    });
  } finally {
    try { ws.close(); } catch (_) {}
  }
}

/**
 * 向所有运行中的 Antigravity 主窗口注入一组样式与脚本载荷
 */
async function hotInjectPayloads({ styles = [], scripts = [] }) {
  const port = readActiveDebugPort();
  if (!port) return { active: false, injectedPages: 0 };

  let targets = [];
  try {
    targets = await fetchDebugTargets(port);
  } catch (_) {
    return { active: false, injectedPages: 0 };
  }
  if (!targets.length) return { active: false, injectedPages: 0 };

  let injectedPages = 0;
  for (const target of targets) {
    try {
      for (const { id, css } of styles) {
        if (!css || !css.trim()) continue;
        await evaluateOnPage(target.webSocketDebuggerUrl, `(() => {
          let el = document.getElementById(${JSON.stringify(id)});
          if (!el) { el = document.createElement('style'); el.id = ${JSON.stringify(id)}; document.head.appendChild(el); }
          el.textContent = ${JSON.stringify(css)};
        })()`);
      }
      for (const code of scripts) {
        if (!code || !code.trim()) continue;
        await evaluateOnPage(target.webSocketDebuggerUrl, code);
      }
      injectedPages++;
    } catch (_) {}
  }
  return { active: true, port, injectedPages, totalPages: targets.length };
}

module.exports = {
  readActiveDebugPort,
  fetchDebugTargets,
  evaluateOnPage,
  hotInjectPayloads,
};
