let incoming;


function render() {
  for (const button of document.querySelectorAll('[data-share-target]')) button.hidden = !incoming || !!incoming.error;
}

function receive() {
  const raw = window.HarmonyRandom?.takeShare?.();
  if (!raw) return;
  try { incoming = JSON.parse(raw); } catch { return; }
  const banner = document.getElementById('incoming-share');
  banner.hidden = false;
  banner.querySelector('span').textContent = incoming.error || '已收到系统分享。打开目标会话，在输入框旁选择「添加分享内容」。';
  banner.querySelector('button').onclick = clear;
  render();
}

function clear() {
  incoming = null;
  document.getElementById('incoming-share').hidden = true;
  render();
}

export function listenForShares() {
  window.addEventListener('harmony-share', receive);
  receive();
}

export function shareTarget(host, draft, input) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '添加分享内容';
  host.append(button);
  button.dataset.shareTarget = '';
  button.hidden = !incoming || !!incoming.error;
  button.onclick = () => {
    if (!incoming || draft.disabled || input.disabled) return;
    if (incoming.data) {
      if (input.files?.length) {
        document.querySelector('#incoming-share span').textContent = '输入框已有附件，请先发送或移除，再添加分享内容。';
        return;
      }
      const bytes = Uint8Array.from(atob(incoming.data), char => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], incoming.name, {type:incoming.mime}));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    if (incoming.text) {
      draft.value += (draft.value ? '\n' : '') + incoming.text;
      draft.dispatchEvent(new Event('input', {bubbles:true}));
    }
    clear();
    draft.focus();
  };
}
