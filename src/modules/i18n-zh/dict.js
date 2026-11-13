'use strict';

/**
 * Antigravity 简体中文 UI 词典与动态模板规则 (原创自研词库)
 * 覆盖工作台、导航栏、输入框、模型选择器、权限控制、Artifact 面板、弹窗与菜单。
 */

const EXACT_MAP = {
  // === 导航与工作区 ===
  'Sidebar': '侧边栏',
  'Toggle Sidebar': '切换侧边栏',
  'Toggle Side Panel': '切换辅助面板',
  'Toggle Overview Panel': '切换概览面板',
  'Search Conversations': '搜索对话',
  'Search conversations': '搜索对话',
  'Search...': '搜索...',
  'New Conversation': '新建对话',
  'New conversation': '新建对话',
  'New Conversation in Project': '在项目中新建对话',
  'Create New Project': '创建新项目',
  'Create Project': '创建项目',
  'Open Folder': '打开文件夹',
  'Open Folder...': '打开文件夹...',
  'Open Project': '打开项目',
  'Open Workspace': '打开工作区',
  'Open Recent': '打开最近使用',
  'Close Window': '关闭窗口',
  'Close Folder': '关闭文件夹',
  'New Window': '新建窗口',
  'Reload Window': '重新加载窗口',
  'Go Back': '后退',
  'Go Forward': '前进',
  'Back': '返回',
  'Forward': '下一步',
  'Home': '首页',
  'Projects': '项目',
  'Workspaces': '工作区',
  'Conversations': '对话列表',
  'Conversation turns': '对话轮次',
  'Recent': '最近',
  'Pinned': '已置顶',
  'Pinned Actions': '固定操作',
  'Pin conversation': '置顶对话',
  'Unpin conversation': '取消置顶',
  'Archive': '归档',
  'Archive conversation': '归档对话',
  'Archived': '已归档',
  'Unarchive': '取消归档',
  'Display Options': '显示选项',
  'Project options': '项目选项',
  'More options': '更多选项',
  'More actions': '更多操作',
  'Today': '今天',
  'Yesterday': '昨天',
  'Last 7 Days': '最近 7 天',
  'Older': '更早',

  // === 输入栏、模型与权限 ===
  'Ask anything': '有问题随时问我…',
  'Ask anything...': '有问题随时问我…',
  'Ask Antigravity': '向 Antigravity 提问…',
  'Message input': '消息输入框',
  'Add context': '添加上下文',
  'Mention': '引用 (@)',
  'Attach file': '附加文件',
  'Attach Image': '附加图片',
  'Upload image': '上传图片',
  'Record voice memo': '录制语音备忘',
  'Start Voice mode': '开启语音模式',
  'Send': '发送',
  'Send message': '发送消息',
  'Stop': '停止',
  'Stop execution': '停止执行',
  'Select model': '选择模型',
  'Model': '模型',
  'Models': '模型列表',
  'Best of N': '多路优选 (Best of N)',
  'View Usage': '查看用量',
  'Usage': '用量统计',
  'Context Window': '上下文窗口',
  'Compact conversation': '压缩上下文对话',
  'Fork conversation': '从此处分叉对话',
  'Planning': '规划模式',
  'Execution': '执行模式',
  'Verification': '验证模式',
  'Fast': '快速',
  'Auto': '自动',
  'Turbo': '极速全自动 (Turbo)',
  'Ask every time': '每次询问',
  'Always allow': '始终允许',
  'Allow': '允许',
  'Allow Once': '仅允许本次',
  'Always Allow': '始终允许',
  'Deny': '拒绝',

  // === 工具执行、变更审核与 Artifact ===
  'Artifacts': '产物文档',
  'Artifact': '产物',
  'Implementation Plan': '实现计划',
  'Task List': '任务清单',
  'Walkthrough': '完成总结',
  'Overview': '概览',
  'Timeline': '时间线',
  'Changes': '变更',
  'Files Changed': '已变更文件',
  'Review Changes': '审查变更',
  'Review': '审查',
  'Diff': '差异对比',
  'Accept': '接受',
  'Accept All': '全部接受',
  'Reject': '拒绝',
  'Reject All': '全部拒绝',
  'Apply': '应用',
  'Revert': '还原',
  'Undo': '撤销',
  'Undo to this point': '回退到此节点',
  'Redo': '重做',
  'Run': '运行',
  'Run command': '运行命令',
  'Terminal': '终端',
  'Output': '输出',
  'Browser': '内置浏览器',
  'Preview': '预览',
  'Swarm': '多智能体协作 (Swarm)',
  'Agents': '智能体',
  'Subagents': '子智能体',
  'Copy': '复制',
  'Copied': '已复制',
  'Copied!': '已复制！',
  'Good response': '赞赏回答',
  'Bad response': '踩一下回答',
  'Regenerate': '重新生成',
  'Retry': '重试',
  'Continue': '继续',
  'Proceed': '继续执行',
  'Approve': '批准',
  'Scroll to Bottom': '滚动到底部',

  // === 设置与自定义扩展 ===
  'Settings': '设置',
  'General': '常规',
  'Appearance': '外观',
  'Theme': '主题',
  'Dark': '深色',
  'Light': '浅色',
  'System': '跟随系统',
  'Account': '账号',
  'Sign in': '登录',
  'Sign out': '退出登录',
  'Sign in with Google': '使用 Google 账号登录',
  'Authentication Required': '需要登录验证',
  'Customizations': '自定义配置',
  'Rules': '规则 (Rules)',
  'Workflows': '工作流',
  'Skills': '技能 (Skills)',
  'Plugins': '插件',
  'Marketplace': '插件市场',
  'MCP Servers': 'MCP 服务',
  'Memory': '长期记忆',
  'Notifications': '通知',
  'Keyboard Shortcuts': '快捷键',
  'Experimental': '实验性功能',
  'Telemetry': '遥测与诊断',
  'Privacy': '隐私',
  'Developer': '开发者',
  'Toggle Developer Tools': '切换开发者工具',

  // === 通用按钮与状态 ===
  'Save': '保存',
  'Cancel': '取消',
  'Close': '关闭',
  'Done': '完成',
  'Confirm': '确认',
  'Delete': '删除',
  'Remove': '移除',
  'Rename': '重命名',
  'Duplicate': '创建副本',
  'Edit': '编辑',
  'Refresh': '刷新',
  'Reset': '重置',
  'Export': '导出',
  'Import': '导入',
  'Install': '安装',
  'Uninstall': '卸载',
  'Update': '更新',
  'Enable': '启用',
  'Disable': '禁用',
  'Enabled': '已启用',
  'Disabled': '已禁用',
  'Details': '详情',
  'Show more': '展开更多',
  'Show less': '收起',
  'Loading...': '加载中…',
  'Loading': '加载中',
  'Empty': '暂无内容',
  'No results found': '未找到匹配结果',
  'Just now': '刚刚',
  'Error': '错误',
  'Warning': '警告',
  'Success': '成功',

  // === Electron 菜单与系统托盘 ===
  'File': '文件',
  'View': '视图',
  'Window': '窗口',
  'Help': '帮助',
  'About Antigravity': '关于 Antigravity',
  'Docs': '官方文档',
  'Zoom In': '放大',
  'Zoom Out': '缩小',
  'Actual Size': '实际大小',
  'Connect to WSL': '连接到 WSL',
  'Reopen Locally': '在本地重新打开',
  'Check for Updates': '检查更新',
  'Check for Updates...': '检查更新…',
  'Checking for Updates...': '正在检查更新…',
  'Downloading Update...': '正在下载更新…',
  'Restart to Update': '重启以完成更新',
  'Quit': '退出',
  'Confirm Quit': '确认退出',
  'Are you sure you want to quit?': '确定要退出 Antigravity 吗？',
  'Welcome to Antigravity': '欢迎使用 Antigravity',
};

const REGEX_RULES = [
  [/^Select model,\s*current:\s*(.+)$/i, '选择模型，当前：$1'],
  [/^Agent permissions preset selector,\s*current:\s*(.+)$/i, 'Agent 权限预设，当前：$1'],
  [/^Turn (\d+) of (\d+)$/i, '第 $1 / $2 轮'],
  [/^Step (\d+) of (\d+)$/i, '第 $1 / $2 步'],
  [/^Showing (\d+) of (\d+)$/i, '显示 $1 / $2'],
  [/^Load older messages,\s*showing (\d+) of (\d+)$/i, '加载更早消息（当前 $1 / $2）'],
  [/^Thought for less than a second$/i, '思考不到 1 秒'],
  [/^Thought for (\d+(?:\.\d+)?)s$/i, '已思考 $1 秒'],
  [/^Thought for (\d+(?:\.\d+)?) seconds?$/i, '已思考 $1 秒'],
  [/^Thinking for (\d+(?:\.\d+)?)s$/i, '正在思考 $1 秒'],
  [/^(\d+) files? changed$/i, '已变更 $1 个文件'],
  [/^Edited (\d+) lines?$/i, '已编辑 $1 行'],
  [/^Read (\d+) lines?$/i, '已读取 $1 行'],
  [/^Ran (\d+) commands?$/i, '已运行 $1 条命令'],
  [/^Explored (\d+) files?$/i, '已浏览 $1 个文件'],
  [/^(\d+) agents? running$/i, '$1 个智能体运行中'],
  [/^No agents? running$/i, '暂无运行中的智能体'],
  [/^Open (.+)$/i, '打开 $1'],
  [/^(\d+) minutes? ago$/i, '$1 分钟前'],
  [/^(\d+) hours? ago$/i, '$1 小时前'],
  [/^(\d+) days? ago$/i, '$1 天前'],
  [/^Cancel \(Ctrl\+([A-Z])\)$/i, '取消 (Ctrl+$1)'],
];

/**
 * 跳过明显的代码路径、URL、数字序号与长段落英文，防止污染代码片段和用户输入
 */
function shouldSkipText(trimmed) {
  if (!trimmed || trimmed.length > 140) return true;
  if (!/[A-Za-z]{2}/.test(trimmed)) return true;
  if (/^(https?:\/\/|file:\/\/|\/|[A-Za-z]:\\|~\/)/.test(trimmed)) return true;
  if (/^\d+(\.\d+)?[KMB%]?$/.test(trimmed)) return true;
  return false;
}

function translateString(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (shouldSkipText(trimmed)) return null;

  let zh = EXACT_MAP[trimmed];
  if (!zh) {
    for (let i = 0; i < REGEX_RULES.length; i++) {
      const [re, tpl] = REGEX_RULES[i];
      if (re.test(trimmed)) {
        zh = trimmed.replace(re, tpl);
        break;
      }
    }
  }
  if (!zh || zh === trimmed) return null;
  const leading = raw.slice(0, raw.indexOf(trimmed));
  const trailing = raw.slice(raw.indexOf(trimmed) + trimmed.length);
  return leading + zh + trailing;
}

module.exports = {
  EXACT_MAP,
  REGEX_RULES,
  shouldSkipText,
  translateString,
};
