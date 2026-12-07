import { mountLanguage, t } from './locale.js';
import { appendFilingInformation, appendPrivacyInformation, consentKey, consentReceipt, eraseBrowserStorage, eraseKey, publisher } from './privacy.js';

import { focusHeading } from './accessibility.js';

const app=document.querySelector('.app');
const gate=document.getElementById('privacy-start');
appendFilingInformation(document.querySelector('#welcome-screen .start-controls'));
const title=gate.querySelector('h1'), intro=gate.querySelector('p'), body=gate.querySelector('.privacy-start-body');
const actions=gate.querySelector('.privacy-start-actions');
const status=gate.querySelector('[role=status]');
function enterGate(name,description) {
  window.HarmonyRandom?.setBackAvailable?.(false);
  app.hidden=true;gate.hidden=false;
  gate.setAttribute('aria-label',t('隐私选择'));
  title.textContent=t(name);intro.textContent=t(description);
  body.replaceChildren();actions.replaceChildren();status.textContent='';
  focusHeading(title);
}
function button(text,onclick) {
  const b=document.createElement('button');b.type='button';b.textContent=t(text);b.onclick=onclick;actions.append(b);
  return b;
}
async function start(fromConsent=false) {
  app.hidden=false;gate.hidden=true;
  actions.replaceChildren();
  try {
    window.HarmonyRandom?.setDeviceUseAllowed?.(true);
    if(window.HarmonyRandom?.eraseDeviceData||publisher.name) {
      window.addEventListener('storage',event=>{
        if((event.key===consentKey||event.key===null) && localStorage.getItem(consentKey)!==consentReceipt) {
          window.HarmonyRandom?.setDeviceUseAllowed?.(false);
          location.reload();
        }
      });
    }
    await import('./app.js');
    if(fromConsent) focusHeading(document.getElementById('welcome-screen'));
  }
  catch {
    enterGate('应用未能启动','请重新打开应用，或检查设备存储是否可用。');
    button('重新载入',()=>location.reload());
  }
}
function choice(reading=false) {
  if(reading)window.HarmonyRandom?.setDeviceUseAllowed?.(false);
  enterGate(reading?'离线隐私说明':'使用前了解数据处理',
    reading?'以下内容随应用保存在本机。你可随时返回继续使用。':
    '连接服务器时，Happy Harmony 会使用你的配对凭据同步会话和文件。语音、云登录、订阅与推送按各自用途连接其他服务。');
  mountLanguage(actions);
  if(reading) appendPrivacyInformation(body);
  else {
    const detail=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=t('阅读隐私说明、运营者信息及个人权利');detail.append(summary);
    const text=document.createElement('div');appendPrivacyInformation(text);detail.append(text);body.append(detail);
  }
  button('同意并使用',()=>{
    try {localStorage.setItem(consentKey,consentReceipt);}
    catch {status.textContent=t('设备无法保存隐私选择，请检查存储后重试。');return;}
    void start(true);
  });
  if(!reading) button('不同意，仅阅读离线说明',()=>choice(true));
  else {
    button('返回',()=>choice());
    button('清除本机数据',()=>{
      if(!confirm(t('永久清除这台设备的登录、恢复密钥、草稿和记录？已导出的文件、服务器记录和远程推送绑定仍可能保留。')))return;
      try {sessionStorage.setItem(eraseKey,'armed');location.reload();}
      catch {status.textContent=t('未能开始清除，请检查设备存储。');}
    });
  }
}
function handleErase(armed) {
  window.HarmonyRandom?.setDeviceUseAllowed?.(false);
  enterGate('清除本机数据','鸿蒙将移除这个应用的本机文件并关闭应用。清除完成后，可重新打开并配对。');
  const erase=()=>{
    retry.disabled=true;
    try {
      sessionStorage.setItem(eraseKey,'retry');
      if(window.HarmonyRandom) {
        if(!window.HarmonyRandom.eraseDeviceData)throw Error();
        window.HarmonyRandom.eraseDeviceData();
      } else {
        eraseBrowserStorage(localStorage);
        sessionStorage.removeItem(eraseKey);
        location.replace(location.pathname+location.search);
      }
    } catch {failed();}
  };
  const retry=button('重新尝试清除',erase);
  const failed=()=>{
    status.textContent=t('尚未完成清除。请解锁设备后重试，或从系统应用管理中清除本应用数据。');
    retry.disabled=false;
  };
  window.addEventListener('harmony-erase-failed',failed);
  if(armed)erase(); else failed();
}
try {
  const erasing=sessionStorage.getItem(eraseKey);
  if(erasing) handleErase(erasing==='armed');
  else if((window.HarmonyRandom?.eraseDeviceData||publisher.name) && localStorage.getItem(consentKey)!==consentReceipt) choice();
  else void start();
} catch {
  enterGate('无法读取设备存储','请检查设备存储后重新打开应用。');
  button('重新载入',()=>location.reload());
}
