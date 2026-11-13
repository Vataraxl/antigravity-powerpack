// Antigravity Powerpack · Token & Context Telemetry Dashboard UI (轻量原创实现)
;(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (typeof window.__AGPP_DASHBOARD_CLEANUP__ === 'function') {
    try { window.__AGPP_DASHBOARD_CLEANUP__(); } catch (_) {}
  }
  // 升级兼容：若从旧版第三方看板切换过来，隐藏或清理遗留胶囊节点避免双徽章并排
  const legacyMeter = document.getElementById('ag-context-meter');
  if (legacyMeter) legacyMeter.style.display = 'none';

  const STYLE_ID = 'agpp-dashboard-style';
  const PILL_ID = 'agpp-dash-pill';
  const POPOVER_ID = 'agpp-dash-popover';

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${PILL_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 24px;
        padding: 0 9px;
        margin-right: 6px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 500;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        border: 1px solid rgba(148, 163, 184, 0.24);
        background: rgba(15, 23, 42, 0.45);
        color: #E2E8F0;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        backdrop-filter: blur(10px);
        transition: all 0.16s ease;
        -webkit-app-region: no-drag;
      }
      html:not(.dark):not(.theme-dark) body:not(.dark):not(.theme-dark):not(.dark-theme) #${PILL_ID} {
        background: rgba(255, 255, 255, 0.78);
        color: #1E293B;
        border-color: rgba(15, 23, 42, 0.14);
      }
      #${PILL_ID}.is-floating {
        position: fixed;
        top: 8px;
        right: 160px;
        z-index: 99990;
      }
      #${PILL_ID}:hover {
        border-color: var(--agpp-accent, #60A5FA);
        transform: translateY(-0.5px);
      }
      .agpp-dash-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
        background: #22C55E;
      }
      .agpp-dash-dot.is-warn { background: #F59E0B; }
      .agpp-dash-dot.is-danger { background: #EF4444; }
      .agpp-dash-dot.is-muted { background: #94A3B8; }
      #${POPOVER_ID} {
        position: fixed;
        top: 42px;
        right: 24px;
        z-index: 99999;
        width: 318px;
        padding: 14px;
        border-radius: 16px;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        background: rgba(17, 22, 32, 0.94);
        color: #F1F5F9;
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 22px 48px rgba(0, 0, 0, 0.48);
        backdrop-filter: blur(20px) saturate(145%);
        -webkit-backdrop-filter: blur(20px) saturate(145%);
        transition: opacity 0.16s ease, transform 0.16s ease;
      }
      html:not(.dark):not(.theme-dark) body:not(.dark):not(.theme-dark):not(.dark-theme) #${POPOVER_ID} {
        background: rgba(255, 255, 255, 0.96);
        color: #0F172A;
        border-color: rgba(15, 23, 42, 0.12);
        box-shadow: 0 20px 44px rgba(15, 23, 42, 0.18);
      }
      #${POPOVER_ID}.is-hidden {
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transform: translateY(-6px) scale(0.98);
      }
      .agpp-dp-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
      }
      .agpp-dp-title {
        font-size: 12.5px;
        font-weight: 600;
      }
      .agpp-dp-badge {
        font-size: 10.5px;
        padding: 2px 7px;
        border-radius: 999px;
        font-weight: 600;
        background: rgba(34, 197, 94, 0.16);
        color: #4ADE80;
      }
      .agpp-dp-badge.is-256k {
        background: rgba(245, 158, 11, 0.18);
        color: #FBBF24;
      }
      .agpp-dp-bar-bg {
        height: 7px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.22);
        overflow: hidden;
        margin: 6px 0 11px;
      }
      .agpp-dp-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #38BDF8, #6366F1);
        transition: width 0.25s ease;
      }
      .agpp-dp-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 7px;
        margin-bottom: 10px;
      }
      .agpp-dp-stat {
        padding: 7px 9px;
        border-radius: 10px;
        background: rgba(148, 163, 184, 0.08);
        border: 1px solid rgba(148, 163, 184, 0.12);
      }
      .agpp-dp-k {
        font-size: 10.5px;
        opacity: 0.7;
        margin-bottom: 2px;
      }
      .agpp-dp-v {
        font-size: 12.5px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .agpp-dp-foot {
        display: flex;
        justify-content: space-between;
        font-size: 10.5px;
        opacity: 0.68;
        border-top: 1px solid rgba(148, 163, 184, 0.14);
        padding-top: 8px;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function fmtK(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(n);
  }

  function fmtExact(n) {
    return n != null && Number.isFinite(n) ? n.toLocaleString() : '—';
  }

  function currentConversationId() {
    const m = location.pathname.match(/\/c\/([0-9a-f-]{8,})/i);
    return m ? m[1] : null;
  }

  let latestTelemetry = null;
  let popoverOpen = false;
  let pillEl = null;
  let popoverEl = null;

  function findTitlebarSlot() {
    const titlebar = document.querySelector('[class*="@container/titlebar"]');
    if (!titlebar) return null;
    const rightSlot = titlebar.querySelector('.justify-end');
    return rightSlot || titlebar;
  }

  function ensureDOM() {
    ensureStyles();
    if (!document.body) return;

    if (!pillEl || !pillEl.isConnected) {
      pillEl = document.getElementById(PILL_ID) || document.createElement('button');
      pillEl.id = PILL_ID;
      pillEl.type = 'button';
      pillEl.setAttribute('data-ag-localization-skip', 'true');
      pillEl.title = '查看实时上下文窗口与 Token 速率详情';
      pillEl.onclick = (e) => {
        e.stopPropagation();
        popoverOpen = !popoverOpen;
        renderPopover();
      };
      const slot = findTitlebarSlot();
      if (slot) {
        pillEl.classList.remove('is-floating');
        slot.insertBefore(pillEl, slot.firstChild);
      } else {
        pillEl.classList.add('is-floating');
        document.body.appendChild(pillEl);
      }
    }

    if (!popoverEl || !popoverEl.isConnected) {
      popoverEl = document.getElementById(POPOVER_ID) || document.createElement('div');
      popoverEl.id = POPOVER_ID;
      popoverEl.className = popoverOpen ? '' : 'is-hidden';
      popoverEl.setAttribute('data-ag-localization-skip', 'true');
      document.body.appendChild(popoverEl);
    }
  }

  function renderPill() {
    ensureDOM();
    if (!pillEl) return;
    const d = latestTelemetry?.latest;
    if (!d) {
      pillEl.innerHTML = '<span class="agpp-dash-dot is-muted"></span><span>上下文监测就绪</span>';
      return;
    }
    const pct = d.percent ?? (d.used && d.budget ? Number(((d.used / d.budget) * 100).toFixed(1)) : null);
    const dotCls = pct == null ? 'is-muted' : pct >= 85 ? 'is-danger' : pct >= 65 ? 'is-warn' : '';
    const tpsText = d.tps ? ` · ${Math.round(d.tps)} t/s` : '';
    const ratioText = d.budget ? `${fmtK(d.used)} / ${fmtK(d.budget)} (${pct}%)` : fmtK(d.used);
    pillEl.innerHTML = `<span class="agpp-dash-dot ${dotCls}"></span><span>${ratioText}${tpsText}</span>`;
  }

  function positionPopover() {
    if (!popoverEl || !pillEl) return;
    const rect = pillEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      popoverEl.style.top = `${Math.round(rect.bottom + 8)}px`;
      popoverEl.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`;
    }
  }

  function renderPopover() {
    ensureDOM();
    if (!popoverEl) return;
    popoverEl.classList.toggle('is-hidden', !popoverOpen);
    if (!popoverOpen) return;
    positionPopover();

    const d = latestTelemetry?.latest;
    if (!d) {
      popoverEl.innerHTML = '<div class="agpp-dp-head"><span class="agpp-dp-title">Powerpack 上下文看板</span></div><div style="font-size:12px;opacity:.75;">等待下一轮模型响应后即可读取最新 Token 与速度指标。</div>';
      return;
    }

    const pct = d.percent != null ? Math.min(100, Math.max(0, d.percent)) : 0;
    const isExpanded = d.budget && d.budget > 256000;
    const badgeCls = isExpanded ? 'agpp-dp-badge' : 'agpp-dp-badge is-256k';
    const badgeText = d.budget ? (isExpanded ? `已扩容 · ${fmtK(d.budget)}` : `默认上限 · ${fmtK(d.budget)}`) : '上限未知';
    const cacheRate = d.input > 0 && d.cached != null ? `${Math.round((d.cached / d.input) * 100)}% 命中` : '—';

    popoverEl.innerHTML = `
      <div class="agpp-dp-head">
        <span class="agpp-dp-title">Token 与速度遥测 · Powerpack</span>
        <span class="${badgeCls}">${badgeText}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;">
        <span>已用 <b>${fmtExact(d.used)}</b></span>
        <span>${pct.toFixed(1)}% / ${fmtExact(d.budget)}</span>
      </div>
      <div class="agpp-dp-bar-bg">
        <div class="agpp-dp-bar-fill" style="width:${pct}%"></div>
      </div>
      <div class="agpp-dp-grid">
        <div class="agpp-dp-stat">
          <div class="agpp-dp-k">总输入 / 缓存命中</div>
          <div class="agpp-dp-v">${fmtK(d.input)} (${cacheRate})</div>
        </div>
        <div class="agpp-dp-stat">
          <div class="agpp-dp-k">输出 (思考 + 回答)</div>
          <div class="agpp-dp-v">${fmtExact(d.output)} (${fmtExact(d.thinkingTokens)}+${fmtExact(d.responseTokens)})</div>
        </div>
        <div class="agpp-dp-stat">
          <div class="agpp-dp-k">吞吐速率 / 首字延迟</div>
          <div class="agpp-dp-v">${d.tps ? d.tps + ' t/s' : '—'} · TTFT ${d.ttftSec ?? '—'}s</div>
        </div>
        <div class="agpp-dp-stat">
          <div class="agpp-dp-k">流式生成速率</div>
          <div class="agpp-dp-v">${d.streamingTps ? d.streamingTps + ' t/s' : '—'}</div>
        </div>
      </div>
      <div class="agpp-dp-foot">
        <span>模型: ${d.modelName || '—'}</span>
        <span>7日活跃会话: ${latestTelemetry?.recent7d?.activeConversations ?? '—'}</span>
      </div>
    `;
  }

  async function refreshTelemetry() {
    try {
      let data = null;
      if (window.powerpackBridge && typeof window.powerpackBridge.getTelemetry === 'function') {
        data = await window.powerpackBridge.getTelemetry(currentConversationId());
      } else if (window.__AGPP_TELEMETRY_OVERRIDE__) {
        data = window.__AGPP_TELEMETRY_OVERRIDE__;
      }
      if (data && data.ok) {
        latestTelemetry = data;
        renderPill();
        if (popoverOpen) renderPopover();
      } else {
        renderPill();
      }
    } catch (_) {}
  }

  const onDocPointerDown = (e) => {
    if (popoverOpen && popoverEl && !popoverEl.contains(e.target) && (!pillEl || !pillEl.contains(e.target))) {
      popoverOpen = false;
      renderPopover();
    }
  };
  const onEscKey = (e) => {
    if (e.key === 'Escape' && popoverOpen) {
      popoverOpen = false;
      renderPopover();
    }
  };
  document.addEventListener('pointerdown', onDocPointerDown, true);
  window.addEventListener('keydown', onEscKey, true);

  refreshTelemetry();
  const pollTimer = setInterval(refreshTelemetry, 2500);

  window.__AGPP_DASHBOARD_UI__ = {
    refresh: refreshTelemetry,
    getState: () => latestTelemetry,
  };

  window.__AGPP_DASHBOARD_CLEANUP__ = () => {
    clearInterval(pollTimer);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    window.removeEventListener('keydown', onEscKey, true);
    document.getElementById(PILL_ID)?.remove();
    document.getElementById(POPOVER_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
  };
})();
