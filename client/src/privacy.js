import { t } from './locale.js';
import {policyVersion,policyRevision,filingLookupUrl,privacyDisclosure} from './privacy-policy.js';
export const consentKey = 'hh.privacy.consent';
export const eraseKey = 'hh.privacy.erase';
export const publisher = {
  name: typeof HAPPY_HARMONY_PUBLISHER_NAME === 'string' ? HAPPY_HARMONY_PUBLISHER_NAME : '',
  policy: typeof HAPPY_HARMONY_PRIVACY_URL === 'string' ? HAPPY_HARMONY_PRIVACY_URL : '',
  support: typeof HAPPY_HARMONY_SUPPORT_URL === 'string' ? HAPPY_HARMONY_SUPPORT_URL : ''
};

const iapVerifier = typeof HAPPY_HARMONY_IAP_VERIFIER_ORIGIN === 'string' ? HAPPY_HARMONY_IAP_VERIFIER_ORIGIN : '';
const usesWebBilling = typeof HAPPY_HARMONY_REVENUECAT_WEB_KEY === 'string' && !!HAPPY_HARMONY_REVENUECAT_WEB_KEY;
export const consentReceipt = JSON.stringify([policyVersion,policyRevision,publisher.name,publisher.policy,publisher.support,iapVerifier,usesWebBilling]);

function elem(tag,text) {
  const item=document.createElement(tag);
  if(text) item.textContent=text;
  return item;
}
function section(host,title,body) {
  const group=elem('section');
  group.append(elem('h3',title),elem('p',body));
  host.append(group);
  return group;
}
function action(host,label,run) {
  const button=elem('button',t(label));
  button.type='button'; button.onclick=run; host.append(button);
  return button;
}
function external(host,label,address) {
  const target=new URL(address);
  if(target.protocol==='mailto:') {
    const label=elem('label',t('联系邮箱')), addressBox=elem('input');
    addressBox.readOnly=true; addressBox.value=address.slice('mailto:'.length);
    label.append(addressBox); host.append(label);
    const result=elem('p'); result.setAttribute('role','status');
    action(host,t('复制邮箱'),async()=>{
      addressBox.select();
      try { await navigator.clipboard.writeText(addressBox.value); result.textContent=t('已复制联系邮箱。'); }
      catch { addressBox.focus(); addressBox.select(); result.textContent=t('请复制已选中的邮箱。'); }
    });
    host.append(result);
  } else if(target.protocol==='https:' && !target.username && !target.password) {
    action(host,label,()=>{
      const bridge=window.HarmonyRandom;
      if(bridge?.openExternal) bridge.openExternal(target.href);
      else window.open(target.href,'_blank','noopener,noreferrer');
    });
  }
}
export function appendFilingInformation(host) {
  const number=typeof HAPPY_HARMONY_APP_FILING_NUMBER==='string' ? HAPPY_HARMONY_APP_FILING_NUMBER : '';
  if(!number)return;
  const block=elem('div');block.className='app-filing';
  block.append(elem('span',number));
  const lookup=elem('a',t('工信部备案查询'));
  lookup.href=filingLookupUrl;lookup.target='_blank';lookup.rel='noopener noreferrer';
  lookup.onclick=event=>{
    if(window.HarmonyRandom?.openExternal){
      event.preventDefault();
      window.HarmonyRandom.openExternal(filingLookupUrl);
    }
  };
  block.append(lookup);host.append(block);
}

export function appendPrivacyInformation(host) {
  const policy=privacyDisclosure({name:publisher.name,iapVerifier,usesWebBilling});
  host.append(elem('p',policy.introduction));
  appendFilingInformation(host);
  if(publisher.policy) external(host,t('查看运营者隐私政策'),publisher.policy);
  for(const {heading,text} of policy.sections) section(host,heading,text);
  const rights=section(host,t('运营者联系渠道'),'如需查阅、修正、删除个人数据或注销账户，请联系发行方或所使用服务的管理员。');
  if(publisher.support) external(rights,t('联系运营者处理账户或隐私请求'),publisher.support);
  else rights.append(elem('p','本构建未配置发行方联系地址。自建部署请联系提供服务器或安装包的管理员。'));
  host.append(elem('small','本地数据说明更新于 '+policyVersion));
}

export function eraseBrowserStorage(storage) {
  // A development preview can share its HTTP origin with other local apps.
  const prefixes=['hh.draft.v1.','hh.agent.endpoint.','hh.cloud.account.','hh.guest.session.','hh-call-'];
  const keys=new Set(['hh.display','hh.interface.language','hh-billing-install','hh-iap-restore',consentKey]);
  const stored=Array.from({length:storage.length},(_,i)=>storage.key(i));
  for (const k of stored) if(k && (keys.has(k)||prefixes.some(p=>k.startsWith(p)))) storage.removeItem(k);
}
export function setupPrivacy(host,{logoutPush}={}) {
  const policy=elem('div'); policy.className='privacy-policy';
  appendPrivacyInformation(policy); host.append(policy);
  section(host,t('配对与支持'),'在电脑的项目目录运行 happy codex，首次登录选择 Mobile App。手机点「配对我的电脑」扫描终端码。自建服务需使用与 CLI 相同的 relay 地址。相机不可用时，可在连接选项输入配对链接。');
  const controls=section(host,t('管理本机数据'),'撤回同意后会停止本客户端的联网功能，再次同意后可以继续使用已保存的身份。清除本机数据会移除保存的登录、草稿、通话记录和设置；手机上的应用会关闭。请先备份恢复密钥，如有订阅请保留购买凭证。');
  const status=elem('p');
  status.setAttribute('role','status');
  controls.append(status);
  const clean=action(controls,t('清除本机数据'),async()=>{
    if(!confirm(t('清除这台设备的账户密钥、登录凭据、草稿和本地记录？请先备份恢复密钥。服务器记录及已导出的文件仍保留。'))) return;
    clean.disabled=true;
    try {
      const bridge=window.HarmonyRandom;
      if(bridge?.pushRead?.()) {
        status.textContent=t('正在撤销这台设备的后台推送绑定…');
        await logoutPush?.();
        if(bridge.pushRead() && !confirm(t('推送服务器尚未确认解绑。继续清除会丢失本机解绑凭据，之后需由服务器管理员移除该绑定。仍要清除吗？'))) {
          status.textContent=t('已取消清除。联网后可重新解绑。'); return;
        }
      }
      sessionStorage.setItem(eraseKey,'armed');
      location.reload();
    } catch { status.textContent=t('未能开始清除，请检查设备存储后重试。'); }
    finally { clean.disabled=false; }
  });
  if(window.HarmonyRandom?.eraseDeviceData||publisher.name||localStorage.getItem(consentKey)) {
    action(controls,t('撤回同意'),()=>{
      if(!confirm(t('撤回后将停止本客户端的联网功能，已保存的本机数据会保留。继续吗？')))return;
      try {localStorage.removeItem(consentKey);window.HarmonyRandom?.setDeviceUseAllowed?.(false);location.reload();}
      catch {status.textContent=t('无法更新隐私选择，请检查设备存储。');}
    });
  }
  const credits=elem('details'),summary=elem('summary',t('开源许可')),body=elem('div');
  credits.className='privacy-licenses';credits.append(summary,body);host.append(credits);
  let loading=false;
  function showLicenses() {
    if(loading || !credits.open)return;
    if(typeof window.happyLicenseNotices==='string') {
      body.replaceChildren(elem('pre',window.happyLicenseNotices));return;
    }
    loading=true; body.replaceChildren(elem('p',t('正在读取随包许可…')));
    const script=elem('script');script.src='licenses.js';
    script.onload=()=>{loading=false;script.remove();if(typeof window.happyLicenseNotices==='string')showLicenses();else failed();};
    const failed=()=>{loading=false;script.remove();body.replaceChildren(elem('p',t('无法读取随包许可。')));action(body,t('重试读取开源许可'),showLicenses);};
    script.onerror=failed;document.head.append(script);
  }
  credits.ontoggle=showLicenses;
}
