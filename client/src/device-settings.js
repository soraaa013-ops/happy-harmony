import releases from './upstream-changelog.json' with {type:'json'};
import { messageBody } from './rich-message.js';
import { mountPushSettings } from './push-settings.js';
import { localizeTemplate, mountLanguage } from './locale.js';
const themes = new Set(['system','light','dark']);
export function mountDeviceSettings(host,pushOptions) {
  host.innerHTML = `
    <details class="secondary-panel device-page">
      <summary>设备设置</summary>
      <div class="secondary-group device-preferences">
        <label><span id="device-theme-label">外观</span><select data-theme aria-labelledby="device-theme-label"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
        <label><span id="device-size-label">对话字号</span><select data-size aria-labelledby="device-size-label"><option value="14">标准</option><option value="17">大</option><option value="20">特大</option></select></label>
      </div>
      <div class="secondary-group device-alerts">
        <label data-alert hidden>应用运行时提醒我处理新审批<input type="checkbox"></label>
      </div>
      <details class="device-releases"><summary>Happy 官方更新记录</summary></details>
      <p data-result role="status"></p>
    </details>`;
  const changes=host.querySelector('.device-releases');
  changes.ontoggle=()=>{if(!changes.open || changes.childElementCount>1)return;
    for (const entry of releases.entries){const title=document.createElement('h3');title.textContent=entry.title;
      changes.append(title,messageBody(entry.markdown || entry.summary,true));}
  };
  localizeTemplate(host); mountLanguage(host.querySelector('.device-preferences'));
  const theme=host.querySelector('[data-theme]'), size=host.querySelector('[data-size]');
  const alert=host.querySelector('[data-alert]'), enabled=alert.querySelector('input');
  const result=host.querySelector('[data-result]'), scheme=matchMedia('(prefers-color-scheme: dark)');
  try {
    const s=JSON.parse(localStorage.getItem('hh.display') || '{}');
    theme.value=themes.has(s.theme)?s.theme:'system';
    size.value=['14','17','20'].includes(s.size)?s.size:'14';
    enabled.checked=s.alert===true;
  } catch {}
  const apply=()=>{
    document.documentElement.dataset.palette=(theme.value==='system' ? scheme.matches ? 'dark':'light' : theme.value);
    document.documentElement.style.setProperty('--message-size',size.value+'px');
  };
  function store() {
    apply();
    try {localStorage.setItem('hh.display',JSON.stringify({theme:theme.value,size:size.value,alert:enabled.checked}));}
    catch {result.textContent='当前环境无法保存设备设置';}
  }
  theme.onchange=store; size.onchange=store; scheme.addEventListener('change',apply); apply();
  const bridge=window.HarmonyRandom;
  alert.hidden=!bridge?.requestAlerts;
  enabled.onchange=()=>{
    if (!enabled.checked) {store(); return;}
    enabled.disabled=true;
    bridge.requestAlerts();
  };
  window.addEventListener('harmony-alert-permission',e=>{
    enabled.disabled=false; enabled.checked=e.detail?.enabled===true;
    result.textContent=enabled.checked?'已开启运行时审批提醒':'系统未授权通知'; store();
  });
  const push=mountPushSettings(host.querySelector('.device-alerts'),pushOptions);
  let last;
  return {
    syncPush:push.sync, logoutPush:push.logout,
    update(sessions) {
      const current=new Set();
      for (const s of sessions) for (const id of Object.keys(s.agentState?.requests || {})) current.add(JSON.stringify([s.id,id]));
      if (last && enabled.checked && !alert.hidden && [...current].some(key=>!last.has(key))) bridge.notifyApproval();
      last=current;
    },
    reset() {last=undefined;}
  };
}
