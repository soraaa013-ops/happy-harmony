import { t } from './locale.js';

const paths = {
  search: 'M21 21l-5-5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  compose: 'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7 M10 14l1-4L19 2l3 3-8 8z',
  refresh: 'M20 11a8 8 0 1 0-2 7 M20 4v7h-7',
  back: 'M20 12H4m7-7-7 7 7 7',
  folder: 'M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  more: 'M4 12h1 M11.5 12h1 M19 12h1',
  plus: 'M12 5v14 M5 12h14',
  wave: 'M4 10v4 M8 6v12 M12 3v18 M16 7v10 M20 10v4',
  stop: 'M7 7h10v10H7z',
  up: 'M12 19V5m-6 6 6-6 6 6',
  close: 'M6 6l12 12M18 6 6 18'
};

function drawIcon(target) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[target.dataset.icon]);
  svg.append(path);
  target.prepend(svg);
  for (const key of ['aria-label', 'title']) {
    if (target.hasAttribute(key)) target.setAttribute(key, t(target.getAttribute(key)));
  }
}

export function sessionTitle(session) {
  const meta = session?.metadata;
  return meta?.name || meta?.summary?.text || shortPath(meta?.path) || session?.id || t('选择一个会话');
}

function shortPath(path) {
  return path?.split(/[/\\]/).filter(Boolean).pop();
}

export function sessionRow(session, selected, select, manage) {
  const meta = session.metadata || {};
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.sessionId = session.id;
  button.className = 'session';
  button.classList.toggle('selected', selected);
  button.classList.toggle('offline', !session.active || !!session.locked);
  button.setAttribute('aria-pressed', String(selected));
  button.disabled = !!session.locked;
  const state = session.locked ? t('无法解密') : session.active ? t('在线') : t('离线');
  const title = sessionTitle(session);
  const workspace = meta.path || meta.host || session.id;
  const project = shortPath(meta.path) || meta.host || meta.flavor || '';
  button.setAttribute('aria-label', [title, state, workspace].join(' · '));
  const avatar = document.createElement('span');
  avatar.className = 'classic-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  let hash = 2166136261;
  for (const char of session.id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  avatar.style.setProperty('--hue', (hash >>> 0) % 360);
  avatar.style.setProperty('--tilt', ((hash >>> 8) % 360) + 'deg');
  const content = document.createElement('span');
  content.className = 'classic-session-copy';
  const name = document.createElement('strong');
  name.textContent = title;
  const line = document.createElement('span');
  line.textContent = project;
  const detail = document.createElement('small');
  detail.textContent = workspace;
  content.append(name, line, detail);
  button.append(avatar, content);
  if (Object.keys(session.agentState?.requests || {}).length) {
    const dot = document.createElement('span');
    dot.className = 'classic-awaiting';
    dot.title = t('等待你的审批');
    button.append(dot);
    button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · ' + dot.title);
  }
  button.onclick = () => select(session.id);
  if (!manage || session.locked) return button;
  const wrapper = document.createElement('div'), archive = document.createElement('button');
  wrapper.className = 'classic-session-row';
  archive.type = 'button';
  archive.className = 'classic-swipe-archive';
  archive.textContent = t('归档会话');
  archive.hidden = true;
  archive.onclick = () => { reveal(false); manage(session.id, true); };
  wrapper.append(button, archive);
  function reveal(value) {
    wrapper.classList.toggle('revealed', value);
    archive.hidden = !value;
  }
  button.oncontextmenu = event => {
    event.preventDefault(); reveal(false); manage(session.id, false);
  };
  button.onkeydown = event => {
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      event.preventDefault(); manage(session.id, false);
    }
  };
  let start, swiped;
  button.onpointerdown = event => {
    start = event.isPrimary && event.pointerType !== 'mouse' ? [event.clientX,event.clientY] : null;
    swiped = false;
  };
  button.onpointercancel = () => { start = null; };
  button.onpointerup = event => {
    if (!start) return;
    const dx = event.clientX-start[0], dy = event.clientY-start[1];
    if (!meta.bot && Math.abs(dx)>48 && Math.abs(dx)>2*Math.abs(dy)) {
      swiped = true; reveal(dx<0);
    }
    start = null;
  };
  button.onclick = () => {
    if (swiped) { swiped=false; return; }
    if (!archive.hidden) { reveal(false); return; }
    select(session.id);
  };
  return wrapper;
}

export function mountClassicUi($, getPicture) {
  const workspace = $('workspace'), sheet = $('classic-sheet'), shelf = $('classic-tools');
  for (const target of workspace.querySelectorAll('[data-icon]')) drawIcon(target);
  const tool = selector => workspace.querySelector(selector).closest('details');
  const machines = tool('[data-id="spawn"]'), settings = tool('[data-id="session-name"]');
  const call = tool('[data-call="agent"]'), voice = tool('[data-id="usage"]');
  const attachment = document.createElement('div'), thumb = document.createElement('img');
  const filename = document.createElement('span'), remove = document.createElement('button');
  attachment.className = 'classic-attachment';
  thumb.alt = '';
  remove.type = 'button';
  remove.dataset.icon = 'close';
  remove.setAttribute('aria-label',t('移除图片'));
  drawIcon(remove);
  attachment.append(thumb,filename,remove);
  const editor = $('photo-editor');
  editor.prepend(attachment);
  let previewFile, previewUrl;
  function updateAttachment() {
    const file = getPicture();
    if (file !== previewFile) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewFile = file; previewUrl = file ? URL.createObjectURL(file) : null;
      if (previewUrl) thumb.src = previewUrl; else thumb.removeAttribute('src');
      filename.textContent = file?.name || '';
    }
    remove.disabled = $('picture').disabled;
    editor.querySelector('[data-open]').disabled = remove.disabled;
  }
  remove.onclick = () => {
    $('picture').value = '';
    $('picture').dispatchEvent(new Event('change',{bubbles:true}));
  };
  $('picture').addEventListener('change', updateAttachment);
  editor.querySelector('dialog').addEventListener('close',updateAttachment);
  const files = $('session-files'), info = $('chat-detail'), extras = $('classic-add-menu');
  const callBar = document.querySelector('.ongoing-call');
  const callAnchor = document.createComment('classic call controls');
  callBar.before(callAnchor);
  shelf.append(machines, settings, call, voice);
  let page;
  function discardPage() {
    if (!page) return;
    const details = page.matches('details') ? page : page.querySelector('details');
    details.open = false;
    if (page === call) callAnchor.after(callBar);
    shelf.append(page);
    page = null;
  }
  function close() {
    if (sheet.open) sheet.close();
    discardPage();
  }
  function open(target) {
    if (target.hidden) return;
    discardPage();
    page = target;
    $('classic-sheet-notice').hidden = true;
    const details = target.matches('details') ? target : target.querySelector('details');
    $('classic-sheet-title').textContent = details.querySelector(':scope > summary').textContent;
    if (target === call) $('classic-sheet-body').append(callBar);
    $('classic-sheet-body').append(target);
    details.open = true;
    if (!sheet.open) sheet.showModal();
  }
  sheet.addEventListener('close', () => { if (!sheet.open) discardPage(); });
  sheet.addEventListener('click', event => { if (event.target === sheet) {
    const rect = sheet.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  } });
  $('classic-dismiss').onclick = close;
  $('picture').addEventListener('change', () => { if (page === extras) close(); });
  $('classic-results').onclick = close;
  function fitWorkspace() {
    if (!workspace.getClientRects().length) return;
    const viewport = window.visualViewport;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const tabs = $('tab-bar')?.getBoundingClientRect();
    const bottom = tabs?.height ? Math.min(tabs.top, viewportBottom) : viewportBottom;
    const height = Math.max(0, bottom - workspace.getBoundingClientRect().top);
    workspace.style.setProperty('--classic-height', height + 'px');
  }
  const observer = new ResizeObserver(fitWorkspace);
  for (const id of ['tab-bar','notice','launch-link','incoming-share']) {
    if ($(id)) observer.observe($(id));
  }
  observer.observe(callBar);
  window.addEventListener('resize', fitWorkspace);
  window.visualViewport?.addEventListener('resize',fitWorkspace);
  window.visualViewport?.addEventListener('scroll',fitWorkspace);
  const actions = [['classic-new', machines], ['classic-compose', machines], ['classic-call', call], ['classic-voice', voice],
    ['classic-files', files], ['classic-info', info], ['classic-add', extras], ['classic-model', settings]];
  for (const [id, target] of actions) $(id).onclick = () => open(target);
  const filter = $('classic-filter'), search = $('classic-search');
  search.onclick = () => {
    filter.hidden = !filter.hidden;
    search.setAttribute('aria-expanded', String(!filter.hidden));
    if (filter.hidden) {
      $('session-filter').value = '';
      $('session-filter').dispatchEvent(new Event('input'));
    } else $('session-filter').focus();
  };
  function fitDraft() {
    const draft = $('draft');
    draft.style.height = 'auto';
    draft.style.height = Math.min(120, Math.max(44, draft.scrollHeight)) + 'px';
  }
  $('draft').addEventListener('input', fitDraft);
  window.addEventListener('happy-back', event => {
    if (event.defaultPrevented || !workspace.getClientRects().length) return;
    if (sheet.open) { event.preventDefault(); close(); }
    else if (workspace.classList.contains('chat-open')) { event.preventDefault(); $('back').click(); }
    else if (!filter.hidden) { event.preventDefault(); search.click(); }
  });
  return {
    close, fitDraft, updateAttachment,
    showSettings(archive) {
      open(settings);
      if (archive) {
        settings.querySelector('[data-id="archive"]').click();
        settings.lastElementChild?.scrollIntoView({block:'nearest'});
      }
    },
    update(session) {
      extras.hidden = files.hidden && $('picture-label').hidden;
      for (const [id, target] of actions) $(id).hidden = target.hidden;
      $('classic-call').parentElement.hidden = call.hidden;
      const meta = session?.metadata || {};
      const flavor = {codex:'Codex',claude:'Claude',gemini:'Gemini',openclaw:'OpenClaw',agy:'Antigravity'}[meta.flavor] || meta.flavor;
      $('classic-model').textContent = [meta.modelMode || flavor || t('会话设置'),meta.effortLevel].filter(Boolean).join(' · ');
      $('classic-model').setAttribute('aria-label', t('会话设置') + ' · ' + $('classic-model').textContent);
      if (page?.hidden) close();
      fitWorkspace();
    },
    reset() {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null; previewFile = undefined; thumb.removeAttribute('src');
      close();
      filter.hidden = true;
      search.setAttribute('aria-expanded', 'false');
    }
  };
}
