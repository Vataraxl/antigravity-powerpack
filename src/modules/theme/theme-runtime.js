// Antigravity Powerpack · Theme Studio (轻量原生主题与毛玻璃开关)
;(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (typeof window.__AGPP_THEME_CLEANUP__ === 'function') {
    try { window.__AGPP_THEME_CLEANUP__(); } catch (_) {}
  }
  document.getElementById('agy-custom-theme-base-css')?.remove();

  const STYLE_ID = 'agpp-theme-studio-inline-css';
  const STORAGE_KEY = 'agpp:theme-studio:v1';
  const PRESETS = [
    { id: 'obsidian-glass', label: '曜石毛玻璃', dot: '#111827', dark: true },
    { id: 'midnight-aurora', label: '极夜极光', dot: '#0EA5E9', dark: true },
    { id: 'mist-minimal', label: '晨雾微光', dot: '#F1F5F9', dark: false },
    { id: 'warm-sepia', label: '暖纸护眼', dot: '#E7D8C0', dark: false },
    { id: 'native', label: '官方原生', dot: '#64748B', dark: null },
  ];
  const ACCENTS = ['#60A5FA', '#10B981', '#F59E0B', '#A855F7', '#F43F5E'];

  const DEFAULT_PREFS = Object.assign(
    { preset: 'obsidian-glass', accent: '#60A5FA', glass: true, compact: false },
    window.__AGPP_THEME_DEFAULTS__ || {}
  );

  function ensureInlineCss() {
    const cssText = window.__AGPP_THEME_CSS__;
    if (!cssText) return;
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== cssText) el.textContent = cssText;
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign({}, DEFAULT_PREFS, JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, DEFAULT_PREFS);
  }

  function savePrefs(prefs) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (_) {}
  }

  let prefs = loadPrefs();
  const initialBodyDark = document.body ? document.body.classList.contains('dark') : true;

  function syncLightDarkClasses(presetDark) {
    if (!document.body) return;
    const useDark = presetDark === null ? initialBodyDark : presetDark;
    document.documentElement.classList.toggle('dark', useDark);
    document.body.classList.toggle('dark', useDark);
    document.body.classList.toggle('dark-theme', useDark);
    document.body.classList.toggle('theme-dark', useDark);
    document.body.classList.toggle('theme-light', !useDark);
  }

  function applyTheme(next) {
    ensureInlineCss();
    prefs = Object.assign({}, prefs, next);
    savePrefs(prefs);
    const root = document.documentElement;
    root.setAttribute('data-agpp-theme', prefs.preset);
    root.setAttribute('data-agpp-glass', prefs.glass ? '1' : '0');
    root.setAttribute('data-agpp-compact', prefs.compact ? '1' : '0');
    root.style.setProperty('--agpp-accent', prefs.accent || '#60A5FA');
    const presetObj = PRESETS.find((p) => p.id === prefs.preset);
    syncLightDarkClasses(presetObj ? presetObj.dark : null);
    renderControls();
  }

  let panel = null;
  let fab = null;
  let isOpen = false;

  function ensureUI() {
    ensureInlineCss();
    if (!document.body) return;
    if (!document.getElementById('agpp-theme-fab')) {
      fab = document.createElement('button');
      fab.id = 'agpp-theme-fab';
      fab.type = 'button';
      fab.setAttribute('data-ag-localization-skip', 'true');
      fab.title = '主题与视觉外观 (Alt+T)';
      fab.innerHTML = '<span>🎨</span><span>主题</span>';
      fab.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePanel(!isOpen);
      });
      document.body.appendChild(fab);
    }
    if (!document.getElementById('agpp-theme-panel')) {
      panel = document.createElement('div');
      panel.id = 'agpp-theme-panel';
      panel.className = 'is-hidden';
      panel.setAttribute('data-ag-localization-skip', 'true');
      document.body.appendChild(panel);
    }
  }

  function renderControls() {
    ensureUI();
    if (!panel) return;
    panel.classList.toggle('is-hidden', !isOpen);
    panel.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'agpp-ts-head';
    head.innerHTML = '<span class="agpp-ts-title">Theme Studio · 视觉外观</span>';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'agpp-ts-close';
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => togglePanel(false));
    head.appendChild(closeBtn);
    panel.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'agpp-ts-grid';
    for (const p of PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agpp-ts-chip' + (prefs.preset === p.id ? ' is-active' : '');
      const sw = document.createElement('span');
      sw.className = 'agpp-ts-swatch';
      sw.style.background = p.dot;
      const lbl = document.createElement('span');
      lbl.textContent = p.label;
      btn.appendChild(sw);
      btn.appendChild(lbl);
      btn.addEventListener('click', () => applyTheme({ preset: p.id }));
      grid.appendChild(btn);
    }
    panel.appendChild(grid);

    const accentsRow = document.createElement('div');
    accentsRow.className = 'agpp-ts-accents';
    const accLbl = document.createElement('span');
    accLbl.style.fontSize = '11.5px';
    accLbl.style.opacity = '0.78';
    accLbl.textContent = '强调色';
    accentsRow.appendChild(accLbl);
    for (const hex of ACCENTS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'agpp-ts-dot' + (prefs.accent === hex ? ' is-active' : '');
      dot.style.background = hex;
      dot.addEventListener('click', () => applyTheme({ accent: hex }));
      accentsRow.appendChild(dot);
    }
    panel.appendChild(accentsRow);

    const makeToggle = (label, key) => {
      const row = document.createElement('label');
      row.className = 'agpp-ts-toggle';
      const txt = document.createElement('span');
      txt.textContent = label;
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = Boolean(prefs[key]);
      chk.addEventListener('change', () => applyTheme({ [key]: chk.checked }));
      row.appendChild(txt);
      row.appendChild(chk);
      return row;
    };
    panel.appendChild(makeToggle('弹层毛玻璃模糊 (Glassmorphism)', 'glass'));
    panel.appendChild(makeToggle('紧凑排版字号', 'compact'));
  }

  function togglePanel(open) {
    isOpen = typeof open === 'boolean' ? open : !isOpen;
    renderControls();
  }

  const onKeyDown = (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      togglePanel();
    } else if (e.key === 'Escape' && isOpen) {
      togglePanel(false);
    }
  };
  const onDocPointerDown = (e) => {
    if (isOpen && panel && !panel.contains(e.target) && (!fab || !fab.contains(e.target))) {
      togglePanel(false);
    }
  };
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onDocPointerDown, true);

  applyTheme(prefs);
  const timer = setInterval(ensureUI, 1500);

  window.__AGPP_THEME_STUDIO__ = {
    open: () => togglePanel(true),
    close: () => togglePanel(false),
    setPreset: (preset) => applyTheme({ preset }),
    getPrefs: () => Object.assign({}, prefs),
  };

  window.__AGPP_THEME_CLEANUP__ = () => {
    clearInterval(timer);
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.getElementById('agpp-theme-panel')?.remove();
    document.getElementById('agpp-theme-fab')?.remove();
    document.getElementById(STYLE_ID)?.remove();
  };
})();
