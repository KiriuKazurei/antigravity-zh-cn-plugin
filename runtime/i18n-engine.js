/**
 * Antigravity GUI 简体中文汉化引擎 (插件运行时)
 * 纯浏览器 DOM 环境执行，无任何 Node.js 内置模块依赖。
 */
(function () {
  'use strict';

  const dictionary = window.__AGY_PLUGIN_I18N_DICT__;
  try {
    delete window.__AGY_PLUGIN_I18N_DICT__;
  } catch (_) {}

  if (!dictionary || typeof dictionary !== 'object') {
    return;
  }

  if (window.__AGY_I18N_ACTIVE__) {
    return;
  }
  window.__AGY_I18N_ACTIVE__ = true;

  const exactMap = new Map();
  const compiledPatterns = [];

  if (dictionary.exact && typeof dictionary.exact === 'object') {
    for (const [k, v] of Object.entries(dictionary.exact)) {
      if (typeof k === 'string' && typeof v === 'string') {
        exactMap.set(k, v);
      }
    }
  }

  if (Array.isArray(dictionary.patterns)) {
    for (const p of dictionary.patterns) {
      if (p && typeof p.regex === 'string' && typeof p.replacement === 'string') {
        try {
          compiledPatterns.push({
            regex: new RegExp(p.regex),
            replacement: p.replacement,
            chain: p.chain === true,
            chainOnly: p.chainOnly === true,
          });
        } catch (_) {}
      }
    }
  }

  const stats = {
    plugin: 'antigravity-zh-cn',
    exactCount: exactMap.size,
    patternCount: compiledPatterns.length,
    translatedCount: 0,
  };
  window.__AGY_I18N_STATS__ = stats;

  const IGNORE_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'CODE',
    'PRE',
    'NOSCRIPT',
    'TEXTAREA',
  ]);

  const IGNORE_ATTR_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'CODE',
    'PRE',
    'NOSCRIPT',
  ]);

  const IGNORE_CLASSES = [
    'monaco-editor',
    'xterm',
    'terminal',
    'code-block',
    'hljs',
  ];

  function shouldIgnoreElement(el, forAttributes = false) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tagSet = forAttributes ? IGNORE_ATTR_TAGS : IGNORE_TAGS;
    if (tagSet.has(el.tagName)) return true;
    if (!forAttributes && el.isContentEditable) return true;
    if (el.classList) {
      for (const cls of IGNORE_CLASSES) {
        if (el.classList.contains(cls)) return true;
      }
    }
    if (
      el.closest &&
      el.closest(
        forAttributes
          ? 'pre, code, .monaco-editor, .xterm'
          : 'pre, code, .monaco-editor, .xterm, textarea, [contenteditable="true"]'
      )
    ) {
      return true;
    }
    return false;
  }

  function translateString(str) {
    if (!str || typeof str !== 'string') return null;
    const trimmed = str.trim();
    if (!trimmed) return null;

    if (exactMap.has(trimmed)) {
      const translated = exactMap.get(trimmed);
      return str.replace(trimmed, () => translated);
    }

    if (trimmed.length > 300 || !/[A-Za-z]/.test(trimmed)) return null;

    let current = trimmed;
    let matched = false;
    let chained = false;

    for (const p of compiledPatterns) {
      if (p.chainOnly && !chained) continue;
      if (p.regex.test(current)) {
        current = current.replace(p.regex, p.replacement);
        matched = true;
        if (p.chain) {
          chained = true;
        } else {
          break;
        }
      }
    }

    if (matched) {
      return str.replace(trimmed, () => current);
    }

    return null;
  }

  let isModifyingDOM = false;

  function translateTextNode(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const parent = node.parentElement;
    if (!parent || shouldIgnoreElement(parent)) return;

    const original = node.nodeValue;
    const translated = translateString(original);
    if (translated && translated !== original) {
      node.nodeValue = translated;
      stats.translatedCount++;
    }
  }

  const TRANSLATED_ATTRS = ['placeholder', 'title', 'aria-label'];

  function translateElementAttributes(el, attrs = TRANSLATED_ATTRS) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
    if (shouldIgnoreElement(el, true)) return;

    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val) {
        const translated = translateString(val);
        if (translated && translated !== val) {
          el.setAttribute(attr, translated);
          stats.translatedCount++;
        }
      }
    }
  }

  function walkAndTranslate(root) {
    if (!root) return;
    if (root.nodeType === Node.ELEMENT_NODE && shouldIgnoreElement(root)) {
      if (root.tagName === 'TEXTAREA') {
        translateElementAttributes(root);
      }
      return;
    }

    if (root.nodeType === Node.TEXT_NODE) {
      translateTextNode(root);
      return;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      translateElementAttributes(root);
    }

    let child = root.firstChild;
    while (child) {
      walkAndTranslate(child);
      child = child.nextSibling;
    }
  }

  let scheduled = false;
  const dirtyRoots = new Set();
  const dirtyAttributes = new Map();

  const observer = new MutationObserver((mutations) => {
    if (isModifyingDOM) return;

    for (const m of mutations) {
      if (m.type === 'childList') {
        for (let i = 0; i < m.addedNodes.length; i++) {
          dirtyRoots.add(m.addedNodes[i]);
        }
      } else if (m.type === 'characterData') {
        dirtyRoots.add(m.target); // walkAndTranslate handles a text node directly.
      } else if (m.type === 'attributes') {
        if (!dirtyAttributes.has(m.target)) dirtyAttributes.set(m.target, new Set());
        dirtyAttributes.get(m.target).add(m.attributeName);
      }
    }
    if (!scheduled && (dirtyRoots.size || dirtyAttributes.size)) {
      scheduled = true;
      requestAnimationFrame(processDirtyNodes);
    }
  });

  function processDirtyNodes() {
    isModifyingDOM = true;
    try {
      for (const root of dirtyRoots) {
        if (root && root.isConnected !== false) {
          walkAndTranslate(root);
        }
      }
      dirtyRoots.clear();
      for (const [el, attrs] of dirtyAttributes) {
        if (el.isConnected !== false && (el.tagName === 'TEXTAREA' || !shouldIgnoreElement(el))) {
          translateElementAttributes(el, attrs);
        }
      }
      dirtyAttributes.clear();
      // Discard mutations triggered by our own DOM updates before unlocking.
      observer.takeRecords();
    } finally {
      isModifyingDOM = false;
      scheduled = false;
    }
  }

  function startObserving() {
    if (document.body) {
      isModifyingDOM = true;
      try {
        walkAndTranslate(document.body);
      } finally {
        observer.takeRecords();
        isModifyingDOM = false;
      }
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: TRANSLATED_ATTRS,
      });
    } else {
      setTimeout(startObserving, 30);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserving);
  } else {
    startObserving();
  }
})();
