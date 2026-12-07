import { random, b64url, b64 } from './crypto.js';

export function streamMedia(label, mime, size, getRange) {
  const bridge = window.HarmonyRandom;
  if (!bridge?.mediaRegister || !/^(video|audio)\/[\w.+-]+$/.test(mime) || !Number.isSafeInteger(size) || size < 1 || size > 1024**3) return;
  const open = document.createElement('button');
  open.textContent = label || '播放';
  open.type = 'button';
  open.onclick = () => {
    const id = b64url(random(12));
    const media = document.createElement(mime.split('/')[0]);
    media.controls = true;
    media.setAttribute('aria-label', label || '媒体播放');
    media.style.maxWidth = '100%';
    const incoming = async ({detail}) => {
      if (detail?.id !== id) return;
      const {key, start, end} = detail;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end >= size || end < start || end-start >= 524288) return;
      try {
        const bytes = await getRange({Range:'bytes='+start+'-'+end});
        if (!media.isConnected || bytes.length !== end-start+1) throw Error('媒体数据不完整');
        bridge.mediaFinish(key,b64(bytes));
      } catch { bridge.mediaFinish(key,''); }
    };
    try { bridge.mediaRegister(id,size,mime); }
    catch { open.textContent='无法打开媒体，点击重试'; return; }
    window.addEventListener('harmony-media-range',incoming);
    const observer = new MutationObserver(() => {
      if (!media.isConnected) {
        observer.disconnect(); window.removeEventListener('harmony-media-range',incoming); bridge.mediaClose(id);
      }
    });
    observer.observe(document.body,{childList:true,subtree:true});
    media.src='https://happy-media.invalid/'+id;
    media.onerror=()=>{ if (media.isConnected) {open.textContent='播放失败，点击重试'; media.replaceWith(open);} };
    open.replaceWith(media);
  };
  return open;
}
