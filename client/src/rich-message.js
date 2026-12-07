import { genUiChart } from './gen-ui-chart.js';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: false, breaks: true });
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content || '图片');

function openLink(text) {
  const uri = new URL(text);
  if (uri.protocol !== 'https:' || uri.username || uri.password) return;
  if (window.HarmonyRandom?.openExternal) window.HarmonyRandom.openExternal(uri.href);
  else window.open(uri.href, '_blank', 'noopener,noreferrer');
}

export function messageBody(text, rich) {
  const el = document.createElement(rich ? 'div' : 'pre');
  if (!rich) {
    el.textContent = text;
    return el;
  }
  el.className = 'markdown';
  el.innerHTML = md.render(String(text || ''));
  for (const code of el.querySelectorAll('code.language-mermaid')) {
    const source=code.textContent;
    if (!source || source.length>32000) continue;
    const open=document.createElement('button');open.type='button';open.textContent='查看 Mermaid 图表';
    open.onclick=()=>window.HarmonyRandom?.openDiagram ? window.HarmonyRandom.openDiagram(source) :
      window.open('diagram.html#'+encodeURIComponent(source),'_blank','noopener,noreferrer');
    code.parentElement.after(open);
  }
  for (const link of el.querySelectorAll('a')) {
    const target = link.getAttribute('href');
    link.removeAttribute('href');
    if (!/^https:\/\//i.test(target)) continue;
    link.href = target;
    link.onclick = (event) => {
      event.preventDefault();
      openLink(target);
    };
  }
  return el;
}

export function genUi(documentData, compose, options = {}) {
  const root = document.createElement('section');
  root.className = 'gen-ui';
  const fallback = () => {
    root.textContent = documentData?.fallback || '此版本无法展示这份交互内容';
    return root;
  };
  const elements = documentData?.elements;
  if (
    documentData?.genuiRender !== 1 ||
    !elements ||
    Object.keys(elements).length > 4000 ||
    (!options.image && Object.values(elements).some((item) => item?.type === 'image'))
  )
    return fallback();
  const groups = new Map();
  const icons = {
    check: '✓',
    x: '×',
    alert: '⚠',
    info: 'ⓘ',
    clock: '◷',
    calendar: '▦',
    user: '♙',
    users: '♙♙',
    file: '▤',
    folder: '▱',
    code: '‹›',
    terminal: '>_',
    link: '↗',
    search: '⌕',
    star: '☆',
    heart: '♡',
    download: '↓',
    upload: '↑',
    play: '▶',
    pause: 'Ⅱ',
    image: '▧',
    chart: '▥',
    globe: '◎',
    bolt: 'ϟ',
    lock: '⚿',
    sparkles: '✧',
    'arrow-right': '→',
    'arrow-up-right': '↗',
    'arrow-up': '↑',
    'arrow-down': '↓',
    'chevron-right': '›',
    copy: '▢'
  };
  let budget = 4000;
  function action(control, a, id, group) {
    let run;
    if (a?.type === 'open' && /^https:\/\//i.test(a.url)) run = () => openLink(a.url);
    else if (a?.type === 'copy' && navigator.clipboard) run = () => navigator.clipboard.writeText(a.text);
    else if (a?.type === 'message' && compose) run = () => compose(a.text);
    else if (options.action) run = options.action(a, id);
    if (!run) {
      control.disabled = true;
      return;
    }
    if (group) {
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(control);
    }
    control.onclick = async (e) => {
      e.stopPropagation();
      control.disabled = true;
      try {
        const done = await run();
        if (group && done !== false) {
          for (const member of groups.get(group)) member.disabled = true;
          return;
        }
      } catch (err) {
        options.onError?.(err);
      }
      control.disabled = false;
    };
  }
  function render(id, depth) {
    if (--budget < 0 || depth > 64 || !Object.hasOwn(elements, id)) return null;
    const item = elements[id],
      p = item?.props || {};
    if (!item) return null;
    let el = document.createElement('div');
    if (item.type === 'switch') {
      const slot = item.slots?.[window.innerWidth < 700 ? 'compact' : 'regular'];
      for (const child of Array.isArray(slot) ? slot : [slot]) {
        const r = render(child, depth + 1);
        if (r) el.append(r);
      }
    } else if (['box', 'grid', 'scroll', 'press'].includes(item.type)) {
      if (item.type === 'grid') {
        el.style.display = 'grid';
        el.style.gridTemplateColumns = (p.columns || [])
          .slice(0, 6)
          .map((c) => (c.width === 'auto' ? 'auto' : 'minmax(0,1fr)'))
          .join(' ');
        el.style.gap = '7px';
      } else if (item.type === 'press') {
        el = document.createElement('button');
        el.type = 'button';
        action(el, p.action, id, p.group);
      } else {
        const row = item.type === 'scroll' || p.direction === 'row';
        el.style.display = 'flex';
        el.style.flexDirection = row ? 'row' : 'column';
        el.style.gap = p.gap === 'none' ? '0' : '7px';
        if (p.wrap) el.style.flexWrap = 'wrap';
        if (p.role === 'card') {
          el.style.border = '1px solid currentColor';
          el.style.borderRadius = '10px';
          el.style.padding = '12px';
        }
        if (item.type === 'scroll') {
          el.style.overflowX = 'auto';
          el.style.scrollSnapType = 'x mandatory';
        }
      }
      for (const key of item.children || []) {
        const child = render(key, depth + 1);
        if (child) el.append(child);
      }
    } else if (item.type === 'text') {
      for (const s of p.spans || []) {
        let span = document.createElement(s.link ? 'button' : 'span');
        if (s.link) {
          span.type = 'button';
          action(span, { type: 'open', url: s.link }, id);
        }
        if (s.strong) span.style.fontWeight = 'bold';
        if (s.emphasis) span.style.fontStyle = 'italic';
        if (s.code) span.style.fontFamily = 'monospace';
        span.textContent = s.text;
        el.append(span);
      }
      if (['heading', 'title', 'value'].includes(p.role)) {
        el.style.fontWeight = 'bold';
        el.style.fontSize = p.role === 'title' ? '1.4em' : '1.12em';
      }
      if (p.align === 'end') el.style.textAlign = 'end';
    } else if (item.type === 'image') {
      if (options.image) el = options.image(p, documentData.viewers?.[p.viewer?.group]);
      else el.textContent = p.alt || documentData.fallback || '图片';
    } else if (item.type === 'code') {
      const pre = document.createElement('pre');
      pre.textContent = p.text;
      el.append(pre);
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = '复制代码';
      action(copy, { type: 'copy', text: p.text }, id);
      el.append(copy);
    } else if (item.type === 'icon') {
      el = document.createElement('span');
      el.textContent = icons[p.name] || p.name;
      el.setAttribute('aria-label', p.name);
    } else if (item.type === 'pill') {
      el = document.createElement('span');
      el.textContent = (icons[p.icon] ? icons[p.icon] + ' ' : '') + (p.text || '');
    } else if (item.type === 'marker') {
      el.textContent = { done: '✓', pending: '○', active: '◉', failed: '×' }[p.status] || '○';
      el.setAttribute('aria-label', p.status || 'pending');
    } else if (item.type === 'bar') {
      el = document.createElement('progress');
      el.max = 1;
      el.value = p.value;
    } else if (item.type === 'plot' || item.type === 'spark') el = genUiChart(p, item.type === 'spark');
    else if (item.type === 'button') {
      el = document.createElement('button');
      el.type = 'button';
      el.textContent = p.label;
      action(el, p.action, id, p.group);
    } else return null;
    return el;
  }
  try {
    const content = render(documentData.root, 0);
    if (!content) return fallback();
    root.append(content);
    return root;
  } catch {
    return fallback();
  }
}
