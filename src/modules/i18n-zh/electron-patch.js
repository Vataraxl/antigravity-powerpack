'use strict';

/**
 * Electron 主进程菜单 / 托盘 / 更新器 / 对话框简体中文静态补丁
 * 基于 Antigravity stock app.asar 结构精确替换，不修改原有行为逻辑。
 */

const { EXACT_MAP } = require('./dict');

const I18N_MAIN_MARKER = '/* __AGPP_I18N_MAIN__ */';

function patchMenuJs(code) {
  if (!code || code.includes(I18N_MAIN_MARKER)) return code;
  const menuTranslations = {
    'File': EXACT_MAP['File'],
    'View': EXACT_MAP['View'],
    'Help': EXACT_MAP['Help'],
    'Window': EXACT_MAP['Window'],
    'New Window': EXACT_MAP['New Window'],
    'Actual Size': EXACT_MAP['Actual Size'],
    'Zoom In': EXACT_MAP['Zoom In'],
    'Zoom Out': EXACT_MAP['Zoom Out'],
    'Docs': EXACT_MAP['Docs'],
    'Connect to WSL': EXACT_MAP['Connect to WSL'],
    'Reopen Locally': EXACT_MAP['Reopen Locally'],
  };

  let out = `${I18N_MAIN_MARKER}\n` + code;
  // 汉化 menu.js 里通过字符串查找到的子菜单查找目标或标签（同时保留对英文菜单名的兼容查找）
  out = out.replace(
    "const viewMenuItem = appMenu.items?.find((item) => item.label === 'View');",
    "const viewMenuItem = appMenu.items?.find((item) => item.label === 'View' || item.label === '视图');"
  );
  out = out.replace(
    "const submenuItem = appMenu.items.find((item) => item.label === submenuLabel);",
    "const _zhMap = " + JSON.stringify(menuTranslations) + ";\n    const submenuItem = appMenu.items.find((item) => item.label === submenuLabel || item.label === _zhMap[submenuLabel]);"
  );
  // 包装 Menu.setApplicationMenu 以汉化顶层/子项标签，同时保留快捷键与 role
  const helper = `
function __agppTranslateMenuItems(items, map) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
        if (!item) continue;
        if (typeof item.label === 'string' && map[item.label]) {
            item.label = map[item.label];
        }
        if (item.submenu && item.submenu.items) {
            __agppTranslateMenuItems(item.submenu.items, map);
        }
    }
}
`;
  out = out.replace(
    'electron_1.Menu.setApplicationMenu(menu);',
    helper + '\n    __agppTranslateMenuItems(menu.items, ' + JSON.stringify(menuTranslations) + ');\n    electron_1.Menu.setApplicationMenu(menu);'
  );
  for (const eng of ['New Window', 'Actual Size', 'Zoom In', 'Zoom Out', 'Docs', 'Connect to WSL', 'Reopen Locally']) {
    out = out.split(`label: '${eng}'`).join(`label: '${menuTranslations[eng]}'`);
    out = out.split(`|| '${eng}'`).join(`|| '${menuTranslations[eng]}'`);
  }
  return out;
}

function patchTrayJs(code) {
  if (!code || code.includes(I18N_MAIN_MARKER)) return code;
  let out = `${I18N_MAIN_MARKER}\n` + code;
  const oldFn = `            countItem.label =
                (count > 0 ? \`\${count}\` : 'No') +
                    ' agent' +
                    (count === 1 ? '' : 's') +
                    ' running';`;
  const newFn = `            countItem.label = count > 0 ? \`\${count} 个智能体运行中\` : '暂无运行中的智能体';`;
  if (out.includes(oldFn)) {
    out = out.replace(oldFn, newFn);
  }
  return out;
}

function patchUpdaterJs(code) {
  if (!code || code.includes(I18N_MAIN_MARKER)) return code;
  let out = `${I18N_MAIN_MARKER}\n` + code;
  const pairs = [
    ['"Check for Updates"', `"${EXACT_MAP['Check for Updates']}"`],
    ['"Checking for Updates..."', `"${EXACT_MAP['Checking for Updates...']}"`],
    ['"Downloading Update..."', `"${EXACT_MAP['Downloading Update...']}"`],
    ['"Restart to Update"', `"${EXACT_MAP['Restart to Update']}"`],
  ];
  for (const [en, zh] of pairs) {
    out = out.split(en).join(zh);
  }
  return out;
}

function patchMainJs(code) {
  if (!code || code.includes(I18N_MAIN_MARKER)) return code;
  let out = `${I18N_MAIN_MARKER}\n` + code;
  out = out.split("label: 'No agents running'").join("label: '暂无运行中的智能体'");
  out = out.split("label: `Open ${electron_1.app.getName()}`").join("label: `打开 ${electron_1.app.getName()}`");
  out = out.split("label: 'Quit'").join("label: '退出'");
  out = out.split("label: 'New Window'").join("label: '新建窗口'");
  out = out.split("title: 'Confirm Quit'").join("title: '确认退出'");
  out = out.split("title: 'WSL distro not found'").join("title: '未找到 WSL 发行版'");
  return out;
}

module.exports = {
  I18N_MAIN_MARKER,
  patchMenuJs,
  patchTrayJs,
  patchUpdaterJs,
  patchMainJs,
};
