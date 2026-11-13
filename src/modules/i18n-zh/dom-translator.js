'use strict';

/**
 * Antigravity Powerpack · 高性能增量 DOM 本地化引擎 (原创 WeakMap + TreeWalker 实现)
 * 特点：
 * - 使用 WeakMap 记录原始文本节点，支持随时无损还原或动态刷新；
 * - 严格避开代码块、编辑器、用户提问区、终端及标注 data-ag-localization-skip="true" 的插件节点；
 * - 通过 requestAnimationFrame 合并高频 DOM 变化，避免流式输出期间卡顿。
 */

function createDomTranslatorScript(dictModuleSource) {
  // 将词典纯函数内联打包进浏览器可执行 IIFE（零外部依赖，支持 CDP 热注入）
  return `;(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof window.__AGPP_I18N_CLEANUP__ === 'function') {
    try { window.__AGPP_I18N_CLEANUP__(); } catch (_) {}
  }

  const dictMod = (() => {
    const module = { exports: {} };
    const exports = module.exports;
    ${dictModuleSource}
    return module.exports;
  })();

  const { translateString } = dictMod;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE', 'CODE', 'KBD', 'SAMP', 'TEXTAREA', 'SVG', 'MATH']);
  const UI_CONTROL_SELECTOR = 'button, [role="button"], [role="menuitem"], [role="option"], [role="tab"], label, summary';
  const PROSE_SELECTOR = '.prose, article, [data-testid*="markdown"], [contenteditable="true"], .monaco-editor, .cm-editor, .xterm';

  const originalTexts = new WeakMap();
  const translatedNodes = new Set();

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.closest('[data-ag-localization-skip="true"]')) return true;
    if (el.closest('.monaco-editor, .cm-editor, .xterm, [contenteditable="true"], pre, code')) return true;
    // 在 Markdown 正文/聊天内容中仅翻译显式控件按钮，绝不改写正文本身
    if (el.closest(PROSE_SELECTOR) && !el.closest(UI_CONTROL_SELECTOR)) return true;
    return false;
  }

  function translateTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    const parent = node.parentElement;
    if (!parent || isSkippedElement(parent)) return;
    const cur = node.nodeValue;
    if (!cur || !cur.trim()) return;
    const orig = originalTexts.has(node) ? originalTexts.get(node) : cur;
    const next = translateString(orig);
    if (next && cur !== next) {
      if (!originalTexts.has(node)) originalTexts.set(node, cur);
      node.nodeValue = next;
      translatedNodes.add(node);
    }
  }

  const ATTRS = ['aria-label', 'placeholder', 'title'];
  function translateElementAttrs(el) {
    if (!el || el.nodeType !== 1 || isSkippedElement(el)) return;
    for (let i = 0; i < ATTRS.length; i++) {
      const attr = ATTRS[i];
      const val = el.getAttribute(attr);
      if (!val) continue;
      const zh = translateString(val);
      if (zh && zh !== val) {
        if (!el.hasAttribute('data-agpp-orig-' + attr)) {
          el.setAttribute('data-agpp-orig-' + attr, val);
        }
        el.setAttribute(attr, zh);
      }
    }
  }

  function scanRoot(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      translateTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    const base = root.nodeType === 9 ? root.body : root;
    if (!base) return;
    if (base.nodeType === 1) translateElementAttrs(base);

    const walker = document.createTreeWalker(base, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 1) {
        if (isSkippedElement(node)) continue;
        translateElementAttrs(node);
      } else if (node.nodeType === 3) {
        translateTextNode(node);
      }
    }
  }

  const pendingRoots = new Set();
  let rafId = null;

  function flushPending() {
    rafId = null;
    if (pendingRoots.has(document.body)) {
      pendingRoots.clear();
      scanRoot(document.body);
      return;
    }
    for (const r of pendingRoots) scanRoot(r);
    pendingRoots.clear();
  }

  function scheduleRoot(el) {
    if (!el) return;
    pendingRoots.add(el);
    if (rafId === null) rafId = requestAnimationFrame(flushPending);
  }

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'characterData') {
        translateTextNode(m.target);
      } else if (m.type === 'attributes') {
        translateElementAttrs(m.target);
      } else if (m.type === 'childList') {
        for (let j = 0; j < m.addedNodes.length; j++) {
          scheduleRoot(m.addedNodes[j]);
        }
      }
    }
  });

  if (document.body) {
    scanRoot(document.body);
  } else {
    document.addEventListener('DOMContentLoaded', () => scanRoot(document.body), { once: true });
  }

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });

  window.__AGPP_I18N_ZH__ = {
    version: '1.0.0',
    rescan: () => scanRoot(document.body),
    stats: () => ({ translatedTextNodes: translatedNodes.size }),
  };

  window.__AGPP_I18N_CLEANUP__ = () => {
    observer.disconnect();
    if (rafId !== null) cancelAnimationFrame(rafId);
    for (const node of translatedNodes) {
      if (node.isConnected && originalTexts.has(node)) {
        node.nodeValue = originalTexts.get(node);
      }
    }
    translatedNodes.clear();
  };
})();`;
}

module.exports = {
  createDomTranslatorScript,
};
