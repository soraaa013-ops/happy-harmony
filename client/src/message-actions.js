import { t } from './locale.js';
export function generatedLabel() {
  const label = document.createElement('span');
  label.className = 'generated-label';
  label.textContent = t('AI 生成');
  return label;
}
export function shareBody(parts) {
  return parts.map(({text, generated}) => generated ? t('AI 生成') + '\n' + text : text).join('\n');
}
export function messageActions(text, raw, timestamp, shareText = text) {
  const actions=document.createElement('details');
  actions.className='message-actions';
  const label=document.createElement('summary'); label.textContent=t('消息详情'); actions.append(label);
  const time=new Date(timestamp);
  if (timestamp && Number.isFinite(time.getTime())) {
    const when=document.createElement('time'); when.dateTime=time.toISOString(); when.textContent=time.toLocaleString(); actions.append(when);
  }
  const copy=document.createElement('button'); copy.type='button'; copy.textContent=t('复制消息');
  copy.onclick=async ()=>{
    try {await navigator.clipboard.writeText(text);copy.textContent=t('已复制');}
    catch {const box=document.createElement('textarea');box.value=text;box.readOnly=true;actions.append(box);box.select();}
  };
  actions.append(copy);
  if(window.HarmonyRandom?.shareText || navigator.share) {
    const share=document.createElement('button'); share.type='button'; share.textContent=t('分享消息');
    share.onclick=async()=>{
      try {
        if (window.HarmonyRandom?.shareText) window.HarmonyRandom.shareText(shareText);
        else await navigator.share({text:shareText});
      } catch(e) {if(e.name!=='AbortError')share.textContent=t('分享失败');}
    };
    actions.append(share);
  }
  if (raw != null) {
    const details=document.createElement('pre');
    actions.ontoggle=()=>{details.textContent=actions.open?JSON.stringify(raw,null,2):'';};
    actions.append(details);
  }
  return actions;
}
