import { t as uiText } from './locale.js';
// Keep this text safe to copy without editing. Never include server addresses or account data.
export function mountSupportInfo(host,version) {
  const group=document.createElement('section'), heading=document.createElement('h3');
  const description=document.createElement('p'), copy=document.createElement('button');
  const output=document.createElement('textarea'), status=document.createElement('p');
  heading.textContent=uiText('联系支持时提供的信息');
  description.textContent=uiText('可复制版本、界面语言和网络状态，附在你的问题说明中。');
  copy.type='button'; copy.textContent=uiText('复制诊断摘要');
  output.readOnly=true; output.hidden=true; output.rows=4; output.setAttribute('aria-label',uiText('诊断摘要'));
  status.setAttribute('role','status');
  copy.onclick=async()=>{
    output.value=['Happy Harmony '+version,uiText('客户端')+' '+(window.HarmonyRandom?uiText('鸿蒙'):uiText('浏览器')),
      uiText('界面语言')+' '+document.documentElement.lang,uiText('网络')+' '+(navigator.onLine?uiText('在线'):uiText('离线'))].join('\n');
    output.hidden=false;
    try {await navigator.clipboard.writeText(output.value); status.textContent=uiText('已复制诊断摘要。');}
    catch {output.focus(); output.select(); status.textContent=uiText('请复制选中的内容。');}
  };
  group.append(heading,description,copy,output,status); host.append(group);
}
