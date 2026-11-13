// =============================================================================
// Antigravity Astra Effort Slider v1.0
// 为 Antigravity 客户端提供 ChatGPT 6 Astra 风格「拖动磁吸」推理强度切换 UI：
//   1. 底部输入栏内嵌迷你磁吸胶囊滑动条（紧邻模型切换按钮）
//   2. 模型弹出面板内嵌 Astra 宽幅滑动面板（替代原生二级悬停子菜单）
// 特性：
//   - 通过 React Fiber 直连 ModelSelectorProvider，不依赖易碎文本模拟点击
//   - 支持按住拖动（含磁吸阻力手感 + 实时气泡预览）、点击直跳与滚轮微调
//   - 完整适配浅色 / 深色主题及 Antigravity Custom Themes v2.3 全系列皮肤
//   - 全节点标记 data-ag-localization-skip="true"，避免与一键汉化引擎冲突
// =============================================================================
;(function () {
    'use strict';
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // 幂等清理（支持热重载 / CDP 重复注入升级）
    if (typeof window.__AGY_ASTRA_SLIDER_CLEANUP__ === 'function') {
        try { window.__AGY_ASTRA_SLIDER_CLEANUP__(); } catch (_) {}
    }

    const STYLE_ID = 'agy-astra-effort-slider-style';
    const MINI_WRAP_CLASS = 'agy-astra-mini-wrap';
    const POPUP_DECK_ID = 'agy-astra-popup-deck';
    const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];
    const EFFORT_LABEL_RE = /^(.*?)\s*\((low|medium|high|xhigh|max)(?:\s+thinking)?\)\s*$/i;

    const EFFORT_META = {
        low: {
            short: '低',
            en: 'Low',
            title: '低 · Low',
            desc: '极速轻量思考 · 简单问答与快速编辑',
            accent: '#38BDF8',
            gradient: 'linear-gradient(135deg, #0284C7, #38BDF8)',
            glow: 'rgba(56, 189, 248, 0.36)',
            trackTint: 'rgba(56, 189, 248, 0.22)'
        },
        medium: {
            short: '中',
            en: 'Medium',
            title: '中 · Medium',
            desc: '均衡速度与深度 · 日常开发主力推荐',
            accent: '#6366F1',
            gradient: 'linear-gradient(135deg, #3B82F6, #6366F1)',
            glow: 'rgba(99, 102, 241, 0.38)',
            trackTint: 'rgba(99, 102, 241, 0.22)'
        },
        high: {
            short: '高',
            en: 'High',
            title: '高 · High',
            desc: '深度推理规划 · 多文件重构与复杂排错',
            accent: '#A855F7',
            gradient: 'linear-gradient(135deg, #6366F1, #A855F7)',
            glow: 'rgba(168, 85, 247, 0.42)',
            trackTint: 'rgba(168, 85, 247, 0.24)'
        },
        xhigh: {
            short: 'Extra',
            en: 'Extra',
            title: 'Extra · 极限',
            desc: '极限算力思考 · 架构攻坚与高难验证',
            accent: '#EC4899',
            gradient: 'linear-gradient(135deg, #8B5CF6, #EC4899 54%, #F59E0B)',
            glow: 'rgba(236, 72, 153, 0.45)',
            trackTint: 'rgba(236, 72, 153, 0.24)'
        },
        max: {
            short: 'Max',
            en: 'Max',
            title: 'Max · 上限',
            desc: '无上限推理预算 · 最高思考深度',
            accent: '#EF4444',
            gradient: 'linear-gradient(135deg, #EC4899, #EF4444)',
            glow: 'rgba(239, 68, 68, 0.45)',
            trackTint: 'rgba(239, 68, 68, 0.25)'
        }
    };

    // ---------------- 工具：深浅主题精准探测 ----------------
    function parseColorLuminance(colorStr) {
        if (!colorStr) return null;
        const hex = colorStr.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        let r, g, b;
        if (hex) {
            let h = hex[1];
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            r = parseInt(h.slice(0, 2), 16);
            g = parseInt(h.slice(2, 4), 16);
            b = parseInt(h.slice(4, 6), 16);
        } else {
            const rgb = colorStr.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
            if (!rgb) return null;
            r = parseFloat(rgb[1]);
            g = parseFloat(rgb[2]);
            b = parseFloat(rgb[3]);
        }
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }

    function detectDarkTheme() {
        try {
            const root = document.documentElement;
            const body = document.body;
            const rootScheme = (getComputedStyle(root).colorScheme || '').toLowerCase();
            const bodyScheme = body ? (getComputedStyle(body).colorScheme || '').toLowerCase() : '';
            if (bodyScheme === 'light' || rootScheme === 'light') return false;
            if (bodyScheme === 'dark' || rootScheme === 'dark') {
                // 双重校验前景色亮度，防止某些自定义浅色皮肤忘记改 colorScheme
                const fgLum = parseColorLuminance(getComputedStyle(root).getPropertyValue('--foreground'));
                if (fgLum !== null && fgLum < 0.42) return false;
                return true;
            }
            const fgLum = parseColorLuminance(getComputedStyle(root).getPropertyValue('--foreground'));
            if (fgLum !== null) return fgLum >= 0.48;
            if (body && (body.classList.contains('dark') || body.classList.contains('theme-dark'))) return true;
        } catch (_) {}
        return true;
    }

    // ---------------- 工具：React Fiber 状态直连 ----------------
    function getFiber(el) {
        if (!el) return null;
        const k = Object.keys(el).find(
            (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')
        );
        return k ? el[k] : null;
    }

    function readModelContext(triggerBtn) {
        const start = getFiber(triggerBtn);
        if (!start) return null;

        let cur = start;
        let providerVal = null;
        let silentSetModel = null;

        for (let i = 0; i < 45 && cur; i++) {
            const props = cur.memoizedProps;
            if (!providerVal && props && props.value && typeof props.value === 'object') {
                const v = props.value;
                if ('effortIndex' in v && 'modelOptions' in v && 'selectedModel' in v) {
                    providerVal = v;
                }
            } else if (providerVal && props && typeof props.setSelectedModel === 'function') {
                // iMc 传给 YLc 的 setSelectedModel 不会自动关闭弹出层；
                // YLc 传入 XLc.Provider 的包装函数则等于 providerVal.setSelectedModel 且会 setIsOpen(false)。
                if (props.setSelectedModel !== providerVal.setSelectedModel) {
                    silentSetModel = props.setSelectedModel;
                    break;
                }
            }
            cur = cur.return;
        }

        if (!providerVal) return null;

        return {
            provider: providerVal,
            selectedModel: providerVal.selectedModel || null,
            modelOptions: providerVal.modelOptions || [],
            effortIndex: providerVal.effortIndex instanceof Map ? providerVal.effortIndex : new Map(),
            bestOfN: providerVal.bestOfNConfig || { isBestOfNEnabled: false },
            contextWindow: providerVal.contextWindow || null,
            open: Boolean(providerVal.open),
            setIsOpen: typeof providerVal.setIsOpen === 'function' ? providerVal.setIsOpen : null,
            silentSetModel: silentSetModel || providerVal.setSelectedModel,
            closingSetModel: providerVal.setSelectedModel
        };
    }

    function parseModelEffort(option, effortIndex) {
        if (!option) return null;
        if (effortIndex instanceof Map) {
            for (const [base, map] of effortIndex.entries()) {
                for (const [eff, opt] of map.entries()) {
                    if (opt === option || opt.label === option.label || (option.value !== undefined && opt.value === option.value)) {
                        return { base, effort: eff };
                    }
                }
            }
        }
        const m = EFFORT_LABEL_RE.exec(option.label || '');
        if (m) return { base: m[1].trim(), effort: m[2].toLowerCase() };
        return null;
    }

    function getBaseEfforts(ctx, baseName) {
        if (!ctx || !baseName) return [];
        const map = ctx.effortIndex.get(baseName);
        if (!map || map.size < 2) return [];
        const items = [];
        for (const eff of EFFORT_ORDER) {
            const opt = map.get(eff);
            if (opt) {
                items.push({
                    effort: eff,
                    option: opt,
                    meta: EFFORT_META[eff] || {
                        short: eff,
                        en: eff,
                        title: eff,
                        desc: '',
                        accent: '#6366F1',
                        gradient: 'linear-gradient(135deg, #3B82F6, #6366F1)',
                        glow: 'rgba(99, 102, 241, 0.36)',
                        trackTint: 'rgba(99, 102, 241, 0.22)'
                    },
                    disabled: Boolean(opt.disabled),
                    quota: opt.quotaInfo && typeof opt.quotaInfo.remainingFraction === 'number'
                        ? opt.quotaInfo.remainingFraction
                        : null
                });
            }
        }
        return items;
    }

    function pickDefaultEffortIndex(items, currentBase, currentEffort, targetBase) {
        if (!items.length) return -1;
        if (currentBase === targetBase && currentEffort) {
            const idx = items.findIndex((it) => it.effort === currentEffort);
            if (idx >= 0) return idx;
        }
        const med = items.findIndex((it) => it.effort === 'medium' && !it.disabled);
        if (med >= 0) return med;
        const firstEnabled = items.findIndex((it) => !it.disabled);
        return firstEnabled >= 0 ? firstEnabled : 0;
    }

    function findNearestEnabledIndex(items, targetIdx) {
        if (!items.length) return -1;
        const clamped = Math.max(0, Math.min(items.length - 1, targetIdx));
        if (!items[clamped].disabled) return clamped;
        for (let d = 1; d < items.length; d++) {
            if (clamped + d < items.length && !items[clamped + d].disabled) return clamped + d;
            if (clamped - d >= 0 && !items[clamped - d].disabled) return clamped - d;
        }
        return clamped;
    }

    // ---------------- 统一样式注入 ----------------
    function ensureStyles() {
        let styleEl = document.getElementById(STYLE_ID);
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = STYLE_ID;
            (document.head || document.documentElement).appendChild(styleEl);
        }
        styleEl.textContent = `
/* 隐藏原生右侧二级悬停子菜单（精准排除外层主面板），交由内嵌 Astra 宽幅滑块统一管理 */
[data-base-ui-portal] [role="menu"]:has([data-testid="model-selector-effort-option"]):not(:has([data-testid="model-selector-panel"])),
[data-base-ui-portal] div[role="presentation"]:has([data-testid="model-selector-effort-option"]):not(:has([data-testid="model-selector-panel"])) {
  display: none !important;
  pointer-events: none !important;
  visibility: hidden !important;
}

/* 移除原生多档模型行右侧多余的小三角指示图标 */
[data-testid="model-selector-panel"] [data-agy-astra-chevron="1"] {
  display: none !important;
}

/* 当弹出面板内嵌 Astra 滑动块时，适当放宽高度避免列表过度挤压 */
[data-testid="model-selector-panel"].agy-astra-enhanced-panel {
  max-height: min(440px, 76vh) !important;
  min-width: 296px !important;
}

/* ====== 通用 Astra 变量（明/暗主题自适应） ====== */
.agy-astra-scope.agy-astra-dark {
  --astra-track-bg: rgba(255, 255, 255, 0.065);
  --astra-track-border: rgba(255, 255, 255, 0.11);
  --astra-text-muted: rgba(226, 232, 240, 0.60);
  --astra-text-hover: rgba(248, 250, 252, 0.92);
  --astra-text-active: #FFFFFF;
  --astra-tick-dot: rgba(255, 255, 255, 0.22);
  --astra-deck-bg: rgba(255, 255, 255, 0.04);
  --astra-deck-border: rgba(255, 255, 255, 0.09);
  --astra-deck-title: rgba(241, 245, 249, 0.96);
  --astra-deck-sub: rgba(148, 163, 184, 0.92);
  --astra-float-bg: rgba(15, 23, 42, 0.94);
  --astra-float-border: rgba(255, 255, 255, 0.16);
  --astra-float-text: #F8FAFC;
  --astra-thumb-ring: rgba(255, 255, 255, 0.28);
}

.agy-astra-scope.agy-astra-light {
  --astra-track-bg: rgba(15, 23, 42, 0.06);
  --astra-track-border: rgba(15, 23, 42, 0.10);
  --astra-text-muted: rgba(30, 41, 59, 0.62);
  --astra-text-hover: rgba(15, 23, 42, 0.92);
  --astra-text-active: #FFFFFF;
  --astra-tick-dot: rgba(15, 23, 42, 0.16);
  --astra-deck-bg: rgba(99, 102, 241, 0.045);
  --astra-deck-border: rgba(100, 116, 139, 0.16);
  --astra-deck-title: #1B2A4A;
  --astra-deck-sub: #526787;
  --astra-float-bg: rgba(255, 255, 255, 0.97);
  --astra-float-border: rgba(148, 163, 184, 0.42);
  --astra-float-text: #0F172A;
  --astra-thumb-ring: rgba(255, 255, 255, 0.55);
}

/* ====== A. 底部工具栏迷你胶囊滑动条 ====== */
.${MINI_WRAP_CLASS} {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  margin-left: 2px;
  font-family: inherit;
  z-index: 5;
}

.${MINI_WRAP_CLASS}.is-hidden {
  display: none !important;
}

.${MINI_WRAP_CLASS} .agy-astra-track {
  position: relative;
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  align-items: center;
  height: 25px;
  padding: 2px;
  border-radius: 9999px;
  background: var(--astra-track-bg) !important;
  border: 1px solid var(--astra-track-border) !important;
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
  cursor: grab;
  overflow: visible;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
}

.${MINI_WRAP_CLASS} .agy-astra-track:hover {
  border-color: rgba(139, 92, 246, 0.35) !important;
}

.${MINI_WRAP_CLASS} .agy-astra-track.is-dragging {
  cursor: grabbing;
}

.${MINI_WRAP_CLASS}.is-compact .agy-astra-step-label {
  font-size: 10.5px;
  padding: 0 5px;
}

.${MINI_WRAP_CLASS}:not(.is-compact) .agy-astra-step-label {
  font-size: 11px;
  padding: 0 8px;
}

/* 渐变算力条填充底层 */
.agy-astra-fill {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  border-radius: 9999px;
  opacity: 0.34;
  pointer-events: none;
  z-index: 0;
  transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1), background 0.22s ease;
}

/* 磁吸滑块拇指胶囊 */
.agy-astra-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  border-radius: 9999px;
  pointer-events: none;
  z-index: 1;
  box-shadow: inset 0 1px 0 var(--astra-thumb-ring), 0 2px 8px var(--astra-glow, rgba(99, 102, 241, 0.38));
  transition: transform 0.25s cubic-bezier(0.22, 1.24, 0.36, 1), background 0.22s ease, box-shadow 0.22s ease;
}

.agy-astra-track.is-dragging .agy-astra-fill,
.agy-astra-track.is-dragging .agy-astra-thumb {
  transition: background 0.16s ease, box-shadow 0.16s ease !important;
}

/* 刻度标签项 */
.agy-astra-step {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-width: 0;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  padding: 0 !important;
  margin: 0 !important;
  cursor: inherit;
  outline: none !important;
}

.agy-astra-step-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  color: var(--astra-text-muted) !important;
  letter-spacing: 0.01em;
  transition: color 0.18s ease, transform 0.18s ease, opacity 0.18s ease;
}

.agy-astra-step:hover:not(.is-disabled) .agy-astra-step-label {
  color: var(--astra-text-hover) !important;
}

.agy-astra-step.is-active .agy-astra-step-label {
  color: var(--astra-text-active) !important;
  font-weight: 600;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
}

.agy-astra-step.is-disabled {
  opacity: 0.36;
  cursor: not-allowed;
}

/* 拖动时跟随的浮动提示气泡 */
.agy-astra-float-tip {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  transform: translateX(-50%) translateY(4px) scale(0.95);
  opacity: 0;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 8px;
  background: var(--astra-float-bg) !important;
  color: var(--astra-float-text) !important;
  border: 1px solid var(--astra-float-border) !important;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  z-index: 999999;
  transition: opacity 0.14s ease, transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.agy-astra-track.is-dragging .agy-astra-float-tip {
  opacity: 1;
  transform: translateX(-50%) translateY(0) scale(1);
}

.agy-astra-float-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  flex-shrink: 0;
}

/* ====== B. 模型弹出面板内嵌 Astra 宽幅滑块卡片 ====== */
#${POPUP_DECK_ID} {
  flex-shrink: 0;
  margin: 6px 4px 4px;
  padding: 9px 10px 8px;
  border-radius: 10px;
  background: var(--astra-deck-bg) !important;
  border: 1px solid var(--astra-deck-border) !important;
  display: flex;
  flex-direction: column;
  gap: 7px;
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
}

#${POPUP_DECK_ID}.is-hidden {
  display: none !important;
}

.agy-astra-deck-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.agy-astra-deck-title-group {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.agy-astra-deck-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 5px;
  flex-shrink: 0;
  color: #FFFFFF !important;
}

.agy-astra-deck-model {
  font-size: 12px;
  font-weight: 600;
  color: var(--astra-deck-title) !important;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agy-astra-deck-tag {
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--astra-track-bg) !important;
  color: var(--astra-deck-sub) !important;
  border: 1px solid var(--astra-track-border) !important;
  flex-shrink: 0;
}

.agy-astra-deck-badge {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 9999px;
  color: #FFFFFF !important;
  flex-shrink: 0;
  letter-spacing: 0.01em;
  box-shadow: 0 1px 6px var(--astra-glow, rgba(99, 102, 241, 0.32));
}

#${POPUP_DECK_ID} .agy-astra-track {
  position: relative;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  align-items: center;
  width: 100%;
  height: 32px;
  padding: 3px;
  border-radius: 10px;
  background: var(--astra-track-bg) !important;
  border: 1px solid var(--astra-track-border) !important;
  box-sizing: border-box;
  touch-action: none;
  cursor: grab;
  overflow: visible;
}

#${POPUP_DECK_ID} .agy-astra-track.is-dragging {
  cursor: grabbing;
}

#${POPUP_DECK_ID} .agy-astra-fill,
#${POPUP_DECK_ID} .agy-astra-thumb {
  top: 3px;
  bottom: 3px;
  left: 3px;
  border-radius: 7px;
}

#${POPUP_DECK_ID} .agy-astra-step-label {
  font-size: 12px;
  padding: 0 4px;
}

.agy-astra-deck-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  line-height: 1.25;
  color: var(--astra-deck-sub) !important;
  min-width: 0;
}

.agy-astra-deck-desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agy-astra-deck-quota {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}
`;
    }

    // ---------------- 共享磁吸滑动轨道控制器 (zero duplication!) ----------------
    function createSliderTrack(options) {
        const {
            showFloatingTip = true,
            paddingPx = 2,
            onPreview = null,
            onCommit = null,
            stopAllPointer = false
        } = options || {};

        const track = document.createElement('div');
        track.className = 'agy-astra-track';
        track.setAttribute('role', 'slider');
        track.setAttribute('data-ag-localization-skip', 'true');

        const fill = document.createElement('div');
        fill.className = 'agy-astra-fill';
        const thumb = document.createElement('div');
        thumb.className = 'agy-astra-thumb';

        let floatTip = null;
        let floatDot = null;
        let floatText = null;
        if (showFloatingTip) {
            floatTip = document.createElement('div');
            floatTip.className = 'agy-astra-float-tip';
            floatDot = document.createElement('span');
            floatDot.className = 'agy-astra-float-dot';
            floatText = document.createElement('span');
            floatTip.appendChild(floatDot);
            floatTip.appendChild(floatText);
            track.appendChild(floatTip);
        }

        track.appendChild(fill);
        track.appendChild(thumb);

        let state = {
            items: [],
            activeIndex: 0,
            keySignature: '',
            pointerDown: false,
            hasDragged: false,
            startX: 0,
            dragVisualIdx: 0,
            hoverPreviewIdx: 0,
            stepEls: [],
            lastWheelAt: 0
        };

        function applyVisualPosition(visualIdx, activeIdx) {
            const count = state.items.length;
            if (!count) return;
            const innerW = Math.max(1, track.clientWidth - paddingPx * 2);
            const stepW = innerW / count;
            const clampedVisual = Math.max(0, Math.min(count - 1, visualIdx));
            const clampedActive = findNearestEnabledIndex(state.items, activeIdx);
            const item = state.items[clampedActive] || state.items[0];
            const meta = item.meta;

            thumb.style.width = `${stepW.toFixed(2)}px`;
            thumb.style.transform = `translate3d(${(clampedVisual * stepW).toFixed(2)}px, 0, 0)`;
            thumb.style.background = meta.gradient;
            track.style.setProperty('--astra-glow', meta.glow);

            // 填充从最左端到当前拇指右缘
            const fillW = Math.min(innerW, Math.max(stepW, (clampedVisual + 1) * stepW));
            fill.style.width = `${fillW.toFixed(2)}px`;
            fill.style.background = meta.gradient;

            if (floatTip && floatDot && floatText) {
                const centerLeft = paddingPx + (clampedVisual + 0.5) * stepW;
                floatTip.style.left = `${centerLeft.toFixed(2)}px`;
                floatDot.style.background = meta.gradient;
                floatText.textContent = `${meta.title} · ${meta.desc.split('·')[0].trim()}`;
            }

            state.stepEls.forEach((btn, idx) => {
                const active = idx === clampedActive;
                if (btn.classList.contains('is-active') !== active) {
                    btn.classList.toggle('is-active', active);
                }
            });
            track.setAttribute('aria-valuemin', '0');
            track.setAttribute('aria-valuemax', String(Math.max(0, count - 1)));
            track.setAttribute('aria-valuenow', String(clampedActive));
            track.setAttribute('aria-valuetext', meta.title);
        }

        function clientXToIndices(clientX) {
            const count = state.items.length;
            if (count <= 1) return { continuous: 0, nearest: 0 };
            const rect = track.getBoundingClientRect();
            const innerW = Math.max(1, rect.width - paddingPx * 2);
            const stepW = innerW / count;
            const minCenter = rect.left + paddingPx + stepW * 0.5;
            const maxCenter = rect.left + paddingPx + innerW - stepW * 0.5;
            const span = Math.max(1, maxCenter - minCenter);
            const ratio = Math.max(0, Math.min(1, (clientX - minCenter) / span));
            const continuous = ratio * (count - 1);
            const nearest = findNearestEnabledIndex(state.items, Math.round(continuous));

            // 磁吸曲线：靠向最近刻度点做轻微非线性吸附，松手时准确落位
            const delta = continuous - Math.round(continuous);
            const magnetized = Math.round(continuous) + Math.sign(delta) * Math.pow(Math.abs(delta), 1.38) * 0.68;
            return { continuous: magnetized, nearest };
        }

        function handleDragMove(clientX) {
            const { continuous, nearest } = clientXToIndices(clientX);
            state.dragVisualIdx = continuous;
            state.hoverPreviewIdx = nearest;
            applyVisualPosition(continuous, nearest);
            if (typeof onPreview === 'function' && state.items[nearest]) {
                onPreview(state.items[nearest], nearest);
            }
        }

        track.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || !state.items.length) return;
            e.preventDefault();
            if (stopAllPointer) e.stopPropagation();

            state.pointerDown = true;
            state.hasDragged = false;
            state.startX = e.clientX;
            state.hoverPreviewIdx = state.activeIndex;
            try { track.setPointerCapture(e.pointerId); } catch (_) {}
        });

        track.addEventListener('pointermove', (e) => {
            if (!state.pointerDown) return;
            e.preventDefault();
            if (stopAllPointer) e.stopPropagation();
            if (!state.hasDragged && Math.abs(e.clientX - state.startX) >= 4) {
                state.hasDragged = true;
                track.classList.add('is-dragging');
            }
            if (state.hasDragged) {
                handleDragMove(e.clientX);
            }
        });

        const endDrag = (e, cancelled) => {
            if (!state.pointerDown) return;
            if (stopAllPointer) e.stopPropagation();
            const wasDragged = state.hasDragged;
            state.pointerDown = false;
            state.hasDragged = false;
            track.classList.remove('is-dragging');
            try {
                if (e && typeof e.pointerId === 'number' && track.hasPointerCapture(e.pointerId)) {
                    track.releasePointerCapture(e.pointerId);
                }
            } catch (_) {}

            let targetIdx = state.activeIndex;
            if (!cancelled) {
                if (e && typeof e.clientX === 'number') {
                    // 点击直接按点中格子均匀分桶；拖动则按中心点距离磁吸
                    if (!wasDragged) {
                        const rect = track.getBoundingClientRect();
                        const innerW = Math.max(1, rect.width - paddingPx * 2);
                        const rel = Math.max(0, Math.min(0.9999, (e.clientX - (rect.left + paddingPx)) / innerW));
                        targetIdx = Math.floor(rel * state.items.length);
                    } else {
                        targetIdx = clientXToIndices(e.clientX).nearest;
                    }
                } else {
                    targetIdx = state.hoverPreviewIdx;
                }
            }
            const safeIdx = findNearestEnabledIndex(state.items, targetIdx);
            state.activeIndex = safeIdx;
            applyVisualPosition(safeIdx, safeIdx);
            const chosen = state.items[safeIdx];
            if (!cancelled && chosen && !chosen.disabled && typeof onCommit === 'function') {
                onCommit(chosen, safeIdx);
            } else if (typeof onPreview === 'function' && chosen) {
                onPreview(chosen, safeIdx);
            }
        };

        track.addEventListener('pointerup', (e) => endDrag(e, false));
        track.addEventListener('pointercancel', (e) => endDrag(e, true));
        track.addEventListener('mousedown', (e) => { if (stopAllPointer) e.stopPropagation(); });
        track.addEventListener('click', (e) => { if (stopAllPointer) e.stopPropagation(); });

        // 滚轮切换档位
        track.addEventListener('wheel', (e) => {
            if (state.items.length < 2) return;
            const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
            if (Math.abs(delta) < 4) return;
            e.preventDefault();
            if (stopAllPointer) e.stopPropagation();

            const now = Date.now();
            if (now - state.lastWheelAt < 110) return;
            state.lastWheelAt = now;

            // 上滚 (delta < 0) 或右滑增加思考强度，反之降低
            const step = delta < 0 ? 1 : -1;
            const nextRaw = Math.max(0, Math.min(state.items.length - 1, state.activeIndex + step));
            const nextIdx = findNearestEnabledIndex(state.items, nextRaw);
            if (nextIdx !== state.activeIndex && state.items[nextIdx] && !state.items[nextIdx].disabled) {
                state.activeIndex = nextIdx;
                applyVisualPosition(nextIdx, nextIdx);
                if (typeof onCommit === 'function') onCommit(state.items[nextIdx], nextIdx);
            }
        }, { passive: false });

        function update(items, activeIdx) {
            if (state.pointerDown) return; // 按下或拖动时不打断手势渲染

            const sig = items.map((it) => `${it.effort}:${it.disabled ? 1 : 0}`).join('|');
            if (sig !== state.keySignature) {
                state.keySignature = sig;
                state.stepEls.forEach((el) => el.remove());
                state.stepEls = [];

                items.forEach((it) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.tabIndex = -1;
                    btn.className = 'agy-astra-step' + (it.disabled ? ' is-disabled' : '');
                    btn.setAttribute('data-ag-localization-skip', 'true');
                    btn.title = `${it.meta.title} — ${it.meta.desc}`;

                    const span = document.createElement('span');
                    span.className = 'agy-astra-step-label';
                    span.textContent = it.meta.short;
                    btn.appendChild(span);

                    track.appendChild(btn);
                    state.stepEls.push(btn);
                });
            }

            state.items = items;
            state.activeIndex = Math.max(0, Math.min(items.length - 1, activeIdx));
            requestAnimationFrame(() => {
                if (!state.pointerDown) applyVisualPosition(state.activeIndex, state.activeIndex);
            });
        }

        function refreshLayout() {
            if (!state.pointerDown && state.items.length) {
                applyVisualPosition(state.activeIndex, state.activeIndex);
            }
        }

        return { el: track, update, refreshLayout, isDragging: () => state.pointerDown };
    }

    // ---------------- A. 底部输入栏迷你磁吸滑动条挂载与同步 ----------------
    const triggerWidgets = new WeakMap();

    function findComposerAnchor(triggerBtn) {
        const footer = triggerBtn.closest('.agy-composer-footer');
        if (footer && footer.firstElementChild && footer.firstElementChild.contains(triggerBtn)) {
            const leftRow = footer.firstElementChild;
            let direct = triggerBtn;
            while (direct && direct.parentElement !== leftRow) {
                direct = direct.parentElement;
            }
            if (direct) return { leftRow, afterEl: direct };
        }
        const flexRow = triggerBtn.closest('.flex-1') || triggerBtn.parentElement?.parentElement?.parentElement;
        if (flexRow) {
            let direct = triggerBtn;
            while (direct && direct.parentElement !== flexRow) {
                direct = direct.parentElement;
            }
            if (direct) return { leftRow: flexRow, afterEl: direct };
        }
        return {
            leftRow: triggerBtn.parentElement,
            afterEl: triggerBtn
        };
    }

    function syncMiniSliders(isDark) {
        const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
        triggers.forEach((triggerBtn) => {
            const ctx = readModelContext(triggerBtn);
            const { leftRow, afterEl } = findComposerAnchor(triggerBtn);
            if (!leftRow || !afterEl) return;

            let widget = triggerWidgets.get(triggerBtn);
            if (!widget || !widget.wrap.isConnected || widget.wrap.parentElement !== leftRow) {
                if (widget && widget.wrap && widget.wrap.parentElement) {
                    try { widget.wrap.remove(); } catch (_) {}
                }
                const wrap = document.createElement('div');
                wrap.className = `${MINI_WRAP_CLASS} agy-astra-scope`;
                wrap.setAttribute('data-ag-localization-skip', 'true');

                let latestCtx = null;
                let latestItems = [];

                const slider = createSliderTrack({
                    showFloatingTip: true,
                    paddingPx: 2,
                    stopAllPointer: true,
                    onCommit: (chosen) => {
                        const liveCtx = readModelContext(triggerBtn) || latestCtx;
                        if (!liveCtx || !chosen || !chosen.option) return;
                        if (liveCtx.selectedModel && liveCtx.selectedModel.label === chosen.option.label) return;
                        const cw = liveCtx.contextWindow ? liveCtx.contextWindow.selected : undefined;
                        liveCtx.silentSetModel(chosen.option, cw);
                        scheduleSync();
                    }
                });
                wrap.appendChild(slider.el);

                // 确保在左侧工具行内紧跟模型按钮组之后插入
                afterEl.insertAdjacentElement('afterend', wrap);

                const ro = new ResizeObserver(() => slider.refreshLayout());
                ro.observe(wrap);

                widget = {
                    wrap,
                    slider,
                    ro,
                    setState(nextCtx, nextItems) {
                        latestCtx = nextCtx;
                        latestItems = nextItems;
                    },
                    getItems: () => latestItems
                };
                triggerWidgets.set(triggerBtn, widget);
            }

            const { wrap, slider } = widget;
            wrap.classList.toggle('agy-astra-dark', isDark);
            wrap.classList.toggle('agy-astra-light', !isDark);

            // 基于左侧工具行剩余可用宽度决定完整/紧凑/隐藏
            const rowW = leftRow.clientWidth || 560;
            const modelBoxW = afterEl.getBoundingClientRect().width || 160;
            const remainW = rowW - modelBoxW - 36;
            wrap.classList.toggle('is-compact', remainW < 210);
            if (remainW < 115) {
                wrap.classList.add('is-hidden');
                return;
            }

            if (!ctx || (ctx.bestOfN && ctx.bestOfN.isBestOfNEnabled)) {
                wrap.classList.add('is-hidden');
                return;
            }

            const parsed = parseModelEffort(ctx.selectedModel, ctx.effortIndex);
            if (!parsed) {
                wrap.classList.add('is-hidden');
                return;
            }

            const items = getBaseEfforts(ctx, parsed.base);
            if (items.length < 2) {
                wrap.classList.add('is-hidden');
                return;
            }

            const activeIdx = pickDefaultEffortIndex(items, parsed.base, parsed.effort, parsed.base);
            widget.setState(ctx, items);
            wrap.classList.remove('is-hidden');
            slider.update(items, activeIdx);
        });
    }

    // ---------------- B. 模型弹出面板内嵌 Astra 宽幅滑块挂载与同步 ----------------
    let popupState = {
        panel: null,
        deck: null,
        slider: null,
        targetBase: null,
        hoverTimer: null,
        pointerInsideDeck: false
    };

    function findActiveTriggerForPanel() {
        const expanded = document.querySelector('[data-testid="model-selector-trigger"][aria-expanded="true"]');
        if (expanded) return expanded;
        return document.querySelector('[data-testid="model-selector-trigger"]');
    }

    function isChevronIcon(svg) {
        let f = getFiber(svg);
        for (let i = 0; i < 4 && f; i++) {
            const name = f.memoizedProps && f.memoizedProps.name;
            if (typeof name === 'string') {
                return name === 'chevron_right' || name === 'keyboard_arrow_right';
            }
            f = f.return;
        }
        return false;
    }

    function hideRedundantRowChevrons(panel) {
        const groups = panel.querySelectorAll('[data-testid="model-selector-effort-group"]');
        groups.forEach((groupSpan) => {
            const row = groupSpan.closest('[role="menuitem"]');
            if (!row) return;
            const svgs = Array.from(row.querySelectorAll('svg'));
            for (const svg of svgs) {
                if (isChevronIcon(svg)) {
                    svg.setAttribute('data-agy-astra-chevron', '1');
                }
            }
        });
    }

    function bindPopupRowHover(panel, refreshDeckFn) {
        if (panel.dataset.agyAstraHoverBound === '1') return;
        panel.dataset.agyAstraHoverBound = '1';

        panel.addEventListener('pointerover', (e) => {
            if (popupState.pointerInsideDeck) return;
            const row = e.target && e.target.closest ? e.target.closest('[role="menuitem"]') : null;
            if (!row) return;
            const groupEl = row.querySelector('[data-testid="model-selector-effort-group"]');
            if (!groupEl) return;
            const base = groupEl.getAttribute('data-model-base') || (groupEl.textContent || '').trim();
            if (!base || base === popupState.targetBase) return;

            if (popupState.hoverTimer) clearTimeout(popupState.hoverTimer);
            popupState.hoverTimer = setTimeout(() => {
                if (popupState.pointerInsideDeck) return;
                popupState.targetBase = base;
                refreshDeckFn();
            }, 145);
        });

        panel.addEventListener('pointerleave', () => {
            if (popupState.hoverTimer) {
                clearTimeout(popupState.hoverTimer);
                popupState.hoverTimer = null;
            }
        });
    }

    function syncPopupDeck(isDark) {
        const panel = document.querySelector('[data-testid="model-selector-panel"]');
        if (!panel) {
            if (popupState.hoverTimer) {
                clearTimeout(popupState.hoverTimer);
                popupState.hoverTimer = null;
            }
            popupState.panel = null;
            popupState.targetBase = null;
            popupState.pointerInsideDeck = false;
            return;
        }

        const triggerBtn = findActiveTriggerForPanel();
        const ctx = readModelContext(triggerBtn);
        if (!ctx) return;

        panel.classList.add('agy-astra-enhanced-panel');
        hideRedundantRowChevrons(panel);

        if (!popupState.deck || !panel.contains(popupState.deck)) {
            const deck = document.createElement('div');
            deck.id = POPUP_DECK_ID;
            deck.className = 'agy-astra-scope';
            deck.setAttribute('data-ag-localization-skip', 'true');

            // 阻止在滑块卡片上的点击/拖动误触原生菜单关闭或高亮事件
            ['pointerdown', 'mousedown', 'click'].forEach((ev) => {
                deck.addEventListener(ev, (e) => e.stopPropagation());
            });
            deck.addEventListener('pointerenter', () => {
                popupState.pointerInsideDeck = true;
                if (popupState.hoverTimer) {
                    clearTimeout(popupState.hoverTimer);
                    popupState.hoverTimer = null;
                }
            });
            deck.addEventListener('pointerleave', () => {
                popupState.pointerInsideDeck = false;
            });

            const head = document.createElement('div');
            head.className = 'agy-astra-deck-head';

            const titleGroup = document.createElement('div');
            titleGroup.className = 'agy-astra-deck-title-group';

            const icon = document.createElement('span');
            icon.className = 'agy-astra-deck-icon';
            icon.innerHTML = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 1C8.3 4.8 11.2 7.7 15 8C11.2 8.3 8.3 11.2 8 15C7.7 11.2 4.8 8.3 1 8C4.8 7.7 7.7 4.8 8 1Z" fill="currentColor"/></svg>';

            const modelNameEl = document.createElement('span');
            modelNameEl.className = 'agy-astra-deck-model';

            const tagEl = document.createElement('span');
            tagEl.className = 'agy-astra-deck-tag';

            titleGroup.appendChild(icon);
            titleGroup.appendChild(modelNameEl);
            titleGroup.appendChild(tagEl);

            const badgeEl = document.createElement('span');
            badgeEl.className = 'agy-astra-deck-badge';

            head.appendChild(titleGroup);
            head.appendChild(badgeEl);

            const foot = document.createElement('div');
            foot.className = 'agy-astra-deck-foot';
            const descEl = document.createElement('span');
            descEl.className = 'agy-astra-deck-desc';
            const quotaEl = document.createElement('span');
            quotaEl.className = 'agy-astra-deck-quota';
            foot.appendChild(descEl);
            foot.appendChild(quotaEl);

            const updateDeckLabels = (item, isCurrentModel) => {
                if (!item) return;
                icon.style.background = item.meta.gradient;
                badgeEl.style.background = item.meta.gradient;
                badgeEl.style.setProperty('--astra-glow', item.meta.glow);
                badgeEl.textContent = item.meta.title;
                tagEl.textContent = isCurrentModel ? '当前模型' : '预览调节';
                descEl.textContent = item.meta.desc;
                quotaEl.textContent = item.quota !== null ? `剩余配额 ${Math.round(item.quota * 100)}%` : '拖动或滚轮调档';
            };

            const slider = createSliderTrack({
                showFloatingTip: false,
                paddingPx: 3,
                stopAllPointer: true,
                onPreview: (item) => {
                    const liveCtx = readModelContext(findActiveTriggerForPanel()) || ctx;
                    const curParsed = parseModelEffort(liveCtx.selectedModel, liveCtx.effortIndex);
                    const isSameModel = curParsed && curParsed.base === popupState.targetBase;
                    updateDeckLabels(item, isSameModel);
                },
                onCommit: (chosen) => {
                    const liveCtx = readModelContext(findActiveTriggerForPanel()) || ctx;
                    if (!liveCtx || !chosen || !chosen.option) return;
                    if (!liveCtx.selectedModel || liveCtx.selectedModel.label !== chosen.option.label) {
                        const cw = liveCtx.contextWindow ? liveCtx.contextWindow.selected : undefined;
                        liveCtx.silentSetModel(chosen.option, cw);
                    }
                    scheduleSync();
                }
            });

            deck.appendChild(head);
            deck.appendChild(slider.el);
            deck.appendChild(foot);

            // 锚定在可滚动模型列表下方、底部 View Usage 上方（弹出后距离鼠标最近）
            const listContainer = panel.firstElementChild;
            if (listContainer && listContainer.nextSibling) {
                panel.insertBefore(deck, listContainer.nextSibling);
            } else {
                panel.appendChild(deck);
            }

            popupState.deck = deck;
            popupState.slider = slider;
            popupState.modelNameEl = modelNameEl;
            popupState.updateDeckLabels = updateDeckLabels;
        }

        popupState.panel = panel;
        popupState.deck.classList.toggle('agy-astra-dark', isDark);
        popupState.deck.classList.toggle('agy-astra-light', !isDark);
        bindPopupRowHover(panel, () => syncPopupDeck(detectDarkTheme()));

        if (ctx.bestOfN && ctx.bestOfN.isBestOfNEnabled) {
            popupState.deck.classList.add('is-hidden');
            return;
        }

        const parsed = parseModelEffort(ctx.selectedModel, ctx.effortIndex);
        if (!popupState.targetBase) {
            popupState.targetBase = (parsed && ctx.effortIndex.get(parsed.base)?.size >= 2)
                ? parsed.base
                : null;
            if (!popupState.targetBase) {
                for (const [base, map] of ctx.effortIndex.entries()) {
                    if (map.size >= 2) {
                        popupState.targetBase = base;
                        break;
                    }
                }
            }
        }

        const items = getBaseEfforts(ctx, popupState.targetBase);
        if (items.length < 2) {
            popupState.deck.classList.add('is-hidden');
            return;
        }

        popupState.deck.classList.remove('is-hidden');
        popupState.modelNameEl.textContent = popupState.targetBase;

        const isSameModel = Boolean(parsed && parsed.base === popupState.targetBase);
        const activeIdx = pickDefaultEffortIndex(
            items,
            parsed ? parsed.base : null,
            parsed ? parsed.effort : null,
            popupState.targetBase
        );
        if (!popupState.slider.isDragging()) {
            popupState.updateDeckLabels(items[activeIdx] || items[0], isSameModel);
            popupState.slider.update(items, activeIdx);
        }
    }

    // ---------------- 主调度循环与自愈观察 ----------------
    let rafId = null;

    function runSync() {
        rafId = null;
        try {
            ensureStyles();
            const isDark = detectDarkTheme();
            syncMiniSliders(isDark);
            syncPopupDeck(isDark);
        } catch (_) {}
    }

    function scheduleSync() {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(runSync);
    }

    const observer = new MutationObserver((mutations) => {
        for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            const target = m.target;
            if (target && target.nodeType === 1) {
                if (target.id === STYLE_ID || (target.closest && target.closest('.agy-astra-scope'))) {
                    continue;
                }
            }
            if (m.type === 'childList') {
                if (m.addedNodes.length || m.removedNodes.length) {
                    scheduleSync();
                    return;
                }
            } else if (m.type === 'attributes') {
                if (
                    target === document.body ||
                    target === document.documentElement ||
                    (target && target.matches && target.matches('[data-testid="model-selector-trigger"], [data-testid="model-selector-panel"]'))
                ) {
                    scheduleSync();
                    return;
                }
            }
        }
    });

    observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-label', 'aria-expanded', 'class', 'style']
    });

    const onResize = () => scheduleSync();
    window.addEventListener('resize', onResize);

    // 托盘重开 / 皮肤切色兜底巡检
    const timer = setInterval(scheduleSync, 1500);

    // 立即首次执行
    runSync();

    window.__AGY_ASTRA_SLIDER_CLEANUP__ = () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (popupState.hoverTimer) clearTimeout(popupState.hoverTimer);
        clearInterval(timer);
        observer.disconnect();
        window.removeEventListener('resize', onResize);
        document.querySelectorAll('.' + MINI_WRAP_CLASS).forEach((el) => el.remove());
        const deck = document.getElementById(POPUP_DECK_ID);
        if (deck) deck.remove();
        const st = document.getElementById(STYLE_ID);
        if (st) st.remove();
        document.querySelectorAll('[data-agy-astra-chevron]').forEach((el) => el.removeAttribute('data-agy-astra-chevron'));
    };
})();
