'use strict';

/**
 * Token Telemetry Dashboard 模块协调器
 */

const fs = require('fs');
const path = require('path');

const DASHBOARD_PRELOAD_MARKER = '/* __AGPP_DASHBOARD_PRELOAD__ */';

function patchPreloadForDashboard(preloadContent) {
  if (!preloadContent || preloadContent.includes(DASHBOARD_PRELOAD_MARKER)) {
    return preloadContent;
  }
  const bridgeSnippet = `\n${DASHBOARD_PRELOAD_MARKER}
try {
    const _cb = require('electron').contextBridge;
    const _ir = require('electron').ipcRenderer;
    _cb.exposeInMainWorld('powerpackBridge', {
        getTelemetry: (cid) => _ir.invoke('agpp:telemetry', cid),
        version: '1.0.0',
    });
} catch (_) {}
`;
  return preloadContent + bridgeSnippet;
}

function getDashboardUiSource() {
  return fs.readFileSync(path.join(__dirname, 'dashboard-ui.js'), 'utf8');
}

module.exports = {
  DASHBOARD_PRELOAD_MARKER,
  patchPreloadForDashboard,
  getDashboardUiSource,
};
