const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

console.log('Testing plugin zh-CN.json and i18n-engine.js...');
const dictPath = path.join(__dirname, 'zh-CN.json');
const enginePath = path.join(__dirname, 'i18n-engine.js');
assert(fs.existsSync(dictPath), 'zh-CN.json must exist');
assert(fs.existsSync(enginePath), 'i18n-engine.js must exist');

const dict = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
assert(dict.exact && typeof dict.exact === 'object', 'exact must be an object');
assert(Array.isArray(dict.patterns), 'patterns must be an array');
assert(dict.tray && typeof dict.tray === 'object', 'tray must be an object');
assert(Array.isArray(dict.preserved_proper_nouns), 'preserved_proper_nouns must be an array');

// Validate engine syntax and verify zero Node require() calls
const engineCode = fs.readFileSync(enginePath, 'utf8');
assert(!/\brequire\s*\(/.test(engineCode), 'i18n-engine.js must not call require()');
new vm.Script(engineCode, { filename: 'i18n-engine.js' });

// Validate preserved proper nouns
for (const noun of dict.preserved_proper_nouns) {
  if (dict.exact[noun]) {
    assert(
      dict.exact[noun].toLowerCase().includes(noun.toLowerCase()),
      `Proper noun ${noun} must remain preserved in "${dict.exact[noun]}"`
    );
  }
}

// Validate patterns
for (const p of dict.patterns) {
  const re = new RegExp(p.regex);
  if (p.regex.includes('Thought for')) {
    assert.strictEqual('Thought for 3s'.replace(re, p.replacement), '思考了 3 秒');
    assert.strictEqual('Thought for 3.2s'.replace(re, p.replacement), '思考了 3.2 秒');
  }
  if (p.regex.includes('files? changed')) {
    assert.strictEqual('5 files changed'.replace(re, p.replacement), '共更改了 5 个文件');
  }
  if (p.regex.includes('Plugin:')) {
    assert.strictEqual('Plugin: antigravity-zh-cn'.replace(re, p.replacement), '插件: antigravity-zh-cn');
  }
  if (p.regex.includes('MCP servers? failed')) {
    assert.strictEqual('2 MCP servers failed to start'.replace(re, p.replacement), '2 个 MCP 服务器启动失败');
  }
}

// Validate permission preset & runtime authorization translations
const requiredExact = [
  'Every command requires approval.',
  'Ask before sensitive operations.',
  'Automatically decide if commands run.',
  'Run all commands without restrictions.',
  'Runtime permission',
  'Confirm the command is safe to run outside of the sandbox with full network and disk access.',
  'Yes, allow this time',
  'Yes, and always allow in this conversation',
  'Yes, and always allow',
  'Allow once',
  'Allow for conversation',
  'Always allow',
  'Deny with note',
  'Tell the agent what to do instead...',
  '(tell the agent what to do instead)',
  'Other (write your answer)',
  'Skip',
  'Submit',
  'Continue',
  'No',
];
for (const key of requiredExact) {
  assert(typeof dict.exact[key] === 'string' && dict.exact[key].length > 0, `Missing exact translation for: ${key}`);
}

// Verify i18n-engine.js translates TEXTAREA attributes (e.g. placeholder) while ignoring TEXTAREA text content
const fakeDoc = {
  readyState: 'complete',
  body: null,
};
const textareaTextNode = { nodeType: 3, nodeValue: 'Yes, allow this time', parentElement: null };
const tokens = "$& $$ $'";
const attrs = {
  title: '  Literal tokens  ',
  placeholder: '(tell the agent what to do instead)',
  'aria-label': 'Edit permission target',
};
const textareaEl = {
  nodeType: 1,
  tagName: 'TEXTAREA',
  isContentEditable: false,
  classList: { contains: () => false },
  closest: () => null,
  getAttribute: (k) => attrs[k] ?? null,
  setAttribute: (k, v) => { attrs[k] = v; },
  firstChild: textareaTextNode,
  nextSibling: null,
  isConnected: true,
};
textareaTextNode.parentElement = textareaEl;
const buttonTextNode = { nodeType: 3, nodeValue: 'Submit', parentElement: null };
const buttonAttrs = { title: '  Requires manual confirmation: ' + tokens + '  ' };
const buttonEl = {
  nodeType: 1,
  tagName: 'BUTTON',
  isContentEditable: false,
  classList: { contains: () => false },
  closest: () => null,
  getAttribute: (k) => buttonAttrs[k] ?? null,
  setAttribute: (k, v) => { buttonAttrs[k] = v; },
  firstChild: buttonTextNode,
  nextSibling: textareaEl,
  isConnected: true,
};
buttonTextNode.parentElement = buttonEl;
fakeDoc.body = {
  nodeType: 1,
  tagName: 'BODY',
  isContentEditable: false,
  classList: { contains: () => false },
  closest: () => null,
  getAttribute: () => null,
  setAttribute: () => {},
  firstChild: buttonEl,
  nextSibling: null,
  isConnected: true,
};
const sandboxWindow = {
  __AGY_PLUGIN_I18N_DICT__: { ...dict, exact: { ...dict.exact, 'Literal tokens': tokens, ['E'.repeat(301)]: 'exact' },
    patterns: [...dict.patterns, { regex: '^中文$', replacement: 'unexpected regex match' }] },
};
let observeChanges;
const ctx = vm.createContext({
  window: sandboxWindow,
  document: fakeDoc,
  Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
  MutationObserver: class {
    constructor(cb) { observeChanges = cb; }
    observe() {}
    takeRecords() { return []; }
  },
  requestAnimationFrame: (fn) => fn(),
  setTimeout,
});
vm.runInContext(engineCode, ctx);
assert.strictEqual(buttonTextNode.nodeValue, '提交');
assert.strictEqual(attrs.placeholder, '（告诉 Agent 改为执行什么操作）');
assert.strictEqual(attrs.title, '  ' + tokens + '  ');
assert.strictEqual(attrs['aria-label'], '编辑权限目标');
assert.strictEqual(buttonAttrs.title, '  需要人工确认: ' + tokens + '  ');
assert.strictEqual(textareaTextNode.nodeValue, 'Yes, allow this time', 'TEXTAREA text content must not be translated');

function translate(text) {
  buttonTextNode.nodeValue = text;
  observeChanges([{ type: 'characterData', target: buttonTextNode }]);
  return buttonTextNode.nodeValue;
}

assert.strictEqual(translate('Allow running npm test outside the sandbox?'), '允许running npm test outside the sandbox？');
assert.strictEqual(translate('Save rule to always allow git push?'), '保存规则以始终允许git push？');
assert.strictEqual(translate("Yes, and always allow 'rm' in this conversation"), '是，并在当前对话中始终允许“rm”');
assert.strictEqual(translate("Yes, and always allow 'rm'"), '是，并始终允许“rm”');
assert.strictEqual(translate("Yes, save rule for 'curl' globally"), '是，全局保存针对“curl”的规则');
assert.strictEqual(translate('Yes, allow downloads from example.com for this run'), '是，在本次运行中允许从 example.com 下载');
assert.strictEqual(translate('Conflicts with your configured Ask permission: command(rm)'), '与您配置的询问权限规则冲突: command(rm)');
assert.strictEqual(translate('Requires manual confirmation: hook-name'), '需要人工确认: hook-name');
assert.strictEqual(translate('Submit (↵)'), '提交 (↵)');
assert.strictEqual(translate('Skip (Esc), Skip All (Ctrl+Esc)'), '跳过 (Esc)，全部跳过 (Ctrl+Esc)');
assert.strictEqual(
  translate('Default and Auto need the terminal sandbox, which isn\'t available on this host.'),
  'Default and Auto 需要终端沙箱，但当前主机不支持该功能。'
);

// Validate Models & Usage page translations and chained quota duration patterns
assert.strictEqual(translate('Models & Usage'), '模型与用量');
assert.strictEqual(translate('Your Plan: Google AI Pro'), '当前方案: Google AI Pro');
assert.strictEqual(translate('Available AI Credits: 250'), '可用 AI 积分: 250');
assert.strictEqual(
  translate('You have used some of your weekly limit, it will fully refresh in 6 days, 18 hours.'),
  '您已使用部分每周额度，将在 6 天 18 小时后完全重置。'
);
assert.strictEqual(
  translate('You have used some of your 5-hour limit, it will fully refresh in 4 hours, 48 minutes.'),
  '您已使用部分 5 小时额度，将在 4 小时 48 分钟后完全重置。'
);
assert.strictEqual(
  translate('Weekly limit, resets in 6d 18h'),
  '每周限额，将在 6 天 18 小时后重置'
);
assert.strictEqual(
  translate('5h limit, resets in 45m'),
  '5 小时限额，将在 45 分钟后重置'
);
assert.strictEqual(translate('5h limit'), '5 小时限额');
assert.strictEqual(
  translate('Resets in <1m'),
  '将在不到 1 分钟后重置'
);
// Ensure chainOnly rules do not trigger on standalone strings
assert.strictEqual(translate('6 days, 18 hours'), '6 days, 18 hours');

// Validate Antigravity v2.35.1 sentence-case settings & new UI strings
assert.strictEqual(translate('Enable AI credit overages'), '启用 AI 积分超额使用');
assert.strictEqual(translate('Automatic check for updates'), '自动检查更新');
assert.strictEqual(translate('Browser JavaScript execution policy'), '浏览器 JavaScript 执行策略');
assert.strictEqual(translate('Context and quota indicator'), '上下文与额度指示器');
assert.strictEqual(translate('Plugin permissions'), '插件权限');
assert.strictEqual(translate('Type your own answer'), '输入您自己的回答');

buttonAttrs.title = 'Submit';
buttonAttrs.placeholder = 'Continue';
buttonTextNode.nodeValue = 'Skip';
observeChanges([{ type: 'attributes', target: buttonEl, attributeName: 'title' }]);
assert.strictEqual(buttonAttrs.title, '提交');
assert.strictEqual(buttonAttrs.placeholder, 'Continue', 'other attributes must stay untouched');
assert.strictEqual(buttonTextNode.nodeValue, 'Skip', 'attribute changes must leave descendants untouched');
assert.strictEqual(translate('Skip'), '跳过');
assert.strictEqual(buttonAttrs.placeholder, 'Continue', 'text updates must leave parent attributes untouched');

const longText = 'Plugin: ' + 'x'.repeat(293);
assert.strictEqual(translate(longText.slice(0, 300)), '插件: ' + 'x'.repeat(292));
assert.strictEqual(translate(longText), longText);
assert.strictEqual(translate('中文'), '中文', 'no ASCII letters should bypass the pattern loop');
assert.strictEqual(translate('E'.repeat(301)), 'exact', 'exact entries take precedence over pruning');

console.log(`Passed! exact=${Object.keys(dict.exact).length}, patterns=${dict.patterns.length}, tray=${Object.keys(dict.tray).length}`);
