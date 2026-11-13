'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { translateString, shouldSkipText } = require('../src/modules/i18n-zh/dict');
const { patchMenuJs, patchTrayJs, patchUpdaterJs } = require('../src/modules/i18n-zh/electron-patch');

test('基础 UI 词典与空白保留行为准确', () => {
  assert.equal(translateString('Settings'), '设置');
  assert.equal(translateString('Workspace'), '工作区');
  assert.equal(translateString('Antigravity'), '反重力智能编程');
  assert.equal(translateString('Automations'), '自动化任务');
  assert.equal(translateString('Pinned Conversations'), '置顶对话');
  assert.equal(translateString('Ask anything, @ to mention, / for actions'), '输入任何问题，@ 引用上下文，/ 触发指令');
  assert.equal(translateString('  New Conversation  '), '  新建对话  ');
  assert.equal(translateString('Stop execution'), '停止执行');
});

test('动态正则模板正确匹配计数、耗时与模型状态', () => {
  assert.equal(translateString('Turn 3 of 11'), '第 3 / 11 轮');
  assert.equal(translateString('Thought for 6.5s'), '已思考 6.5 秒');
  assert.equal(translateString('Worked for 6m'), '已运行 6 分钟');
  assert.equal(translateString('Running npm test'), '正在执行 npm test');
  assert.equal(translateString('3 files changed'), '已变更 3 个文件');
  assert.equal(
    translateString('Select model, current: Gemini 4 Hydrogen Extra'),
    '选择模型，当前：Gemini 4 Hydrogen Extra'
  );
  assert.equal(translateString('No agents running'), '暂无运行中的智能体');
  assert.equal(translateString('2 agents running'), '2 个智能体运行中');
});

test('安全白名单跳过路径、URL 与数字，避免误翻正文', () => {
  assert.equal(shouldSkipText('https://github.com/Vataraxl'), true);
  assert.equal(shouldSkipText('C:\\Users\\demo\\file.js'), true);
  assert.equal(shouldSkipText('/usr/local/bin/node'), true);
  assert.equal(shouldSkipText('154.2K'), true);
  assert.equal(translateString('https://antigravity.google/docs'), null);
});

test('Electron 主进程静态补丁保持幂等性', () => {
  const menuSample = `
    function setupApplicationMenu() {
      const menu = electron_1.Menu.getApplicationMenu();
      addItemToSubmenu(menu, 'File', 0, new electron_1.MenuItem({ label: 'New Window' }));
      electron_1.Menu.setApplicationMenu(menu);
    }
  `;
  const once = patchMenuJs(menuSample);
  const twice = patchMenuJs(once);
  assert.equal(once, twice);
  assert.ok(once.includes('新建窗口'));
  assert.ok(once.includes('__agppTranslateMenuItems'));

  const traySample = `countItem.label = (count > 0 ? \`\${count}\` : 'No') + ' agent' + (count === 1 ? '' : 's') + ' running';`;
  assert.ok(patchUpdaterJs('MenuUpdateStep["CheckForUpdates"] = "Check for Updates";').includes('检查更新'));
  assert.equal(patchTrayJs(patchTrayJs(traySample)), patchTrayJs(traySample));
});
