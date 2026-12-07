import { isArchived } from './agent-catalog.js';
import { readVersionFile } from './artifact-preview.js';
import { operationId } from './agent-documents.js';
import { genUi } from './rich-message.js';

function button(label, click) {
  const item = document.createElement('button');
  item.type = 'button';
  item.textContent = label;
  item.onclick = click;
  return item;
}
function dialog(title) {
  const el = document.createElement('dialog'),
    heading = document.createElement('h3'),
    body = document.createElement('div');
  el.style.cssText = 'max-height:85vh;width:min(90vw,660px);box-sizing:border-box;overflow:auto;padding:16px';
  heading.textContent = title;
  el.append(
    button('关闭', () => el.close()),
    heading,
    body
  );
  document.body.append(el);
  el.addEventListener('close', () => el.remove(), { once: true });
  el.showModal();
  return { el, body };
}
function input(parent, caption, value, secret = false) {
  const label = document.createElement('label'),
    el = document.createElement('input');
  el.type = secret ? 'password' : 'text';
  el.autocomplete = 'off';
  el.value = value || '';
  label.textContent = caption;
  label.append(el);
  parent.append(label);
  return el;
}
async function secretForm(agent, actionPath, spec, element, agentId, alive) {
  if (!Array.isArray(spec?.variables) || !spec.variables.length) return false;
  const { el, body } = dialog('保存密钥并授权给 Agent ' + agentId),
    status = document.createElement('p');
  const id = input(body, '密钥名称', spec.id),
    desc = input(body, '说明', spec.description);
  const fields = spec.variables.map((v) => [
    v.name,
    input(body, v.name + (v.description ? ' · ' + v.description : ''), '', true)
  ]);
  let attempt, old;
  const submit = button('保存并授权', async () => {
    if (!alive()) {
      el.close();
      return;
    }
    submit.disabled = true;
    try {
      const name = id.value.trim();
      if (!/^[a-z][a-z0-9_-]{1,31}$/.test(name))
        throw Error('密钥名须为 2 到 32 位小写字母、数字、下划线或短横线');
      if (!old || old.name !== name) {
        try {
          const r = await agent.request('/v0/secrets/' + encodeURIComponent(name));
          old = { name, version: r.secret.version };
          status.textContent = '已有同名密钥（版本 ' + old.version + '）。再次保存将更新已填写的变量。';
          submit.textContent = '更新并授权';
          return;
        } catch (e) {
          if (e.status !== 404) throw e;
          old = { name, version: null };
        }
      }
      if (!alive() || !el.open) return;
      const environment = Object.fromEntries(
        fields.map(([k, v]) => [k, v.value]).filter(([, v]) => v !== '')
      );
      if (!Object.keys(environment).length) throw Error('请填写变量值');
      const payload = {
        element,
        secret: { id: name, description: desc.value, environment },
        ...(old.version == null ? {} : { ifMatch: old.version })
      };
      const json = JSON.stringify(payload);
      if (!attempt || attempt.json !== json) attempt = { json, id: operationId() };
      await agent.request(actionPath, {
        method: 'POST',
        body: { ...payload, id: attempt.id, mutationId: attempt.id }
      });
      fields.forEach(([, v]) => {
        v.value = '';
      });
      el.close('saved');
    } catch (e) {
      status.textContent = e.message;
      if (e.status === 409) {
        old = null;
        attempt = null;
      }
    } finally {
      submit.disabled = false;
    }
  });
  body.append(submit, status);
  return new Promise((resolve) =>
    el.addEventListener('close', () => resolve(el.returnValue === 'saved'), { once: true })
  );
}

export async function openGenUiPreview(agent, filesBase, manifest, alive = () => true, openPlugin) {
  const render = manifest.files?.find(
    (f) => f.path === '.genui/render.json' && f.mimeType === 'application/json'
  );
  if (!render) throw Error('此版本缺少 Gen UI 渲染文档');
  const content = await readVersionFile(agent, filesBase, render, alive, 4 * 1024 * 1024);
  const doc = JSON.parse(new TextDecoder().decode(content));
  const canonical = /^\/v0\/artifacts\/[^/]+\/versions\/[1-9]\d*\/files$/.test(filesBase);
  const origin = canonical && manifest.createdBy?.kind === 'agent' && manifest.createdBy.agentId;
  let state, health;
  if (doc.genuiRender === 1) {
    const types = new Set(Object.values(doc.elements || {}).map((e) => e?.props?.action?.type));
    [state, health] = await Promise.all([
      origin && (types.has('message') || types.has('secret')) ? agent.request('/v0/agents/' + encodeURIComponent(origin) + '/bootstrap').catch(() => null) : null,
      (types.has('secret') || types.has('plugin')) ? agent.request('/v0/health').catch(() => null) : null
    ]);
  }
  if (!alive()) return;
  const { el, body } = dialog(manifest.title || 'Gen UI'),
    status = document.createElement('p');
  const active = () => alive() && el.open;
  const urls = new Map();
  el.addEventListener(
    'close',
    () => {
      for (const promise of urls.values()) promise.then((u) => URL.revokeObjectURL(u)).catch(() => {});
      urls.clear();
    },
    { once: true }
  );
  const imageUrl = (path) => {
    if (!urls.has(path)) {
      const file = manifest.files.find(
        (f) => f.path === path && /^image\/(?:png|jpeg|webp|gif|avif)$/.test(f.mimeType)
      );
      if (!file) throw Error('图片未列入此版本');
      urls.set(
        path,
        readVersionFile(agent, filesBase, file, active, 32 * 1024 * 1024).then((bytes) =>
          URL.createObjectURL(new Blob([bytes], { type: file.mimeType }))
        )
      );
    }
    return urls.get(path);
  };
  function drawImage(p, group) {
    const figure = document.createElement('figure'),
      img = document.createElement('img');
    img.style.cssText = 'display:block;max-width:100%;max-height:50vh;object-fit:contain';
    img.alt = p.alt || '';
    figure.append(img);
    const set = async (item) => {
      try {
        const src = await imageUrl(item.file);
        if (active()) img.src = src;
      } catch (e) {
        if (active()) img.alt = (p.alt || '图片') + ' · ' + e.message;
      }
    };
    void set(p);
    if (p.overlay) {
      const cap = document.createElement('figcaption');
      cap.textContent = p.overlay;
      figure.append(cap);
    }
    if (Array.isArray(group) && group.length) {
      const show = () => {
        const view = dialog('图片');
        let index = Math.min(group.length - 1, Math.max(0, p.viewer.index || 0)),
          seq = 0;
        const picture = new Image(),
          caption = document.createElement('p');
        picture.style.maxWidth = '100%';
        const load = async (delta) => {
          index = (index + group.length + delta) % group.length;
          const item = group[index],
            version = ++seq;
          try {
            const src = await imageUrl(item.file);
            if (active() && view.el.open && version === seq) {
              picture.src = src;
              picture.alt = item.alt;
              caption.textContent = item.caption || item.alt;
            }
          } catch (e) {
            if (version === seq) caption.textContent = e.message;
          }
        };
        view.body.append(
          picture,
          caption,
          button('上一张', () => load(-1)),
          button('下一张', () => load(1))
        );
        void load(0);
      };
      figure.append(button('查看图片', show));
    }
    return figure;
  }
  const canSend = state?.agent && !isArchived(state.agent) && state.agent.canSendMessages !== false;
  const opts = {
    image: drawImage,
    onError: (e) => {
      status.textContent = e.message;
    },
    action: (a, id) => {
      if (a?.type === 'plugin' && health?.capabilities?.plugins && openPlugin && typeof a.plugin?.id === 'string') {
        return async () => {
          if (!active()) return false;
          await openPlugin(a.plugin.id, active);
          el.close();
        };
      }
      if (a?.type === 'secret' && canSend && health?.capabilities?.artifactSecretActions)
        return () =>
          active() &&
          secretForm(agent, filesBase.replace(/\/files$/, '/actions'), a.secret, id, origin, active);
      if (a?.type === 'message' && canSend && typeof a.text === 'string' && a.text.trim()) {
        let messageId = operationId();
        return async () => {
          if (!active()) return false;
          const path = '/v0/agents/' + encodeURIComponent(origin);
          const latest = await agent.request(path + '/bootstrap');
          if (!active()) return false;
          const mode = latest.draft?.value || latest.mode;
          if (
            !mode?.providerId ||
            !mode.modelId ||
            isArchived(latest.agent) ||
            latest.agent?.canSendMessages === false
          )
            throw Error('该 Agent 当前无法接收消息');
          await agent.request(path + '/send', {
            method: 'POST',
            body: {
              id: messageId,
              text: a.text,
              delivery: 'steer',
              mode,
              clientMetadata: { composer: 'mobile', source: 'gen_ui' }
            }
          });
          messageId = operationId();
          status.textContent = '消息已发送';
        };
      }
      return null;
    }
  };
  body.append(genUi({ ...doc, fallback: doc.fallback || manifest.summary }, null, opts), status);
}
