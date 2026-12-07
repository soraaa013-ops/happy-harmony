import { b64 } from './crypto.js';
import { exportBackup, importBackup, maxBackupBytes } from './migration-backup.js';
import { serverOrigin, terminalPublicKey } from './happy-client.js';

function element(tag,text) {
  const el=document.createElement(tag);
  if(text!=null) el.textContent=text;
  return el;
}

export function mountMigration(host,{bridge,getAccount,getServer,restore,linkPhone,linkDesktop,scan}) {
  const panel=element('details'),body=element('section'),status=element('p');
  panel.className='secondary-panel migration-page';
  body.className='migration-sections';
  status.setAttribute('role','status');
  panel.append(element('summary','手机与桌面迁移'),body,status);host.append(panel);
  let generation=0, group;
  function startGroup(title, description) {
    const heading=element('h3',title);
    group=element('div');
    group.className='secondary-group';
    if(description) group.append(element('p',description));
    body.append(heading,group);
  }
  function field(label,type) {
    const wrap=element('label',label),input=element('input');
    input.type=type;wrap.append(input);group.append(wrap);return input;
  }
  function action(title,run) {
    const b=element('button',title);b.type='button';group.append(b);
    b.onclick=async()=>{
      const id=generation;b.disabled=true;status.textContent='';
      try { await run(()=>id===generation); }
      catch(e){if(id===generation)status.textContent=e.message;}
      finally{b.disabled=false;}
    };
  }
  function external(label,url) {
    const a=element('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';
    if(bridge?.openExternal) a.onclick=e=>{e.preventDefault();bridge.openExternal(url);};
    const p=element('p');p.append(a);group.append(p);
  }
  function save(value) {
    const name='happy-account.happybackup';
    if(bridge?.saveFile) {
      const done=e=>{status.textContent=e.detail?.error || '已保存加密备份';};
      window.addEventListener('harmony-save',done,{once:true});
      try{bridge.saveFile(name,b64(new TextEncoder().encode(value)));}catch(e){window.removeEventListener('harmony-save',done);throw e;}
    } else {
      const a=element('a'),url=URL.createObjectURL(new Blob([value],{type:'application/octet-stream'}));
      a.download=name;a.href=url;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      status.textContent='已请求下载加密备份';
    }
  }
  function refresh() {
    generation++;body.replaceChildren();status.textContent='';
    const account=getAccount();
    startGroup('从 Happy Desktop 连接','在最新版 Happy Desktop 中选择要连接的电脑或远程服务器，打开 Settings › Mobile access，扫描或粘贴配对码。');
    external('下载 Happy Desktop','https://happy.engineering');
    external('查看官方迁移说明','https://happy.engineering/migrate');
    const qr=field('桌面移动访问配对链接','password');qr.autocomplete='off';
    async function desktop(raw) {
      const value=raw.trim();qr.value='';
      if(!value.startsWith('happy://direct?')){
        terminalPublicKey(value);
        if(!window.confirm('这个二维码使用经典 Happy 服务器转发。继续关联这台电脑？'))return;
      }
      await linkDesktop(value);
    }
    action('使用桌面配对链接',()=>desktop(qr.value));
    if(bridge?.scanTerminal)action('扫描桌面移动访问码',async()=>desktop(await scan(qr)));
    startGroup('转移经典 Happy 账户');
    if(account) {
      group.append(element('p','可在新手机上选择“用旧手机授权”，再用本机的“关联电脑或另一部手机”扫描新手机的账户码。也可以导出加密的账户备份，在另一台 Happy Harmony 导入。'));
      startGroup('导出加密账户备份');
      const password=field('新备份口令（至少 12 个字符）','password'),confirm=field('再次输入新备份口令','password');
      password.autocomplete=confirm.autocomplete='new-password';
      action('导出加密账户备份',async current=>{
        if(password.value!==confirm.value)throw Error('两次输入的口令不同');
        const pass=password.value;password.value=confirm.value='';
        const secret=Uint8Array.from(account.crypto.secret);
        try {
          const backup=await exportBackup(account.server,secret,pass);
          if(current() && account===getAccount())save(backup);
        } finally {secret.fill(0);}
      });
    } else {
      group.append(element('p','旧手机登录经典 Happy 后，用它扫描新手机生成的账户二维码。两台手机必须使用同一个 Happy 后端。'));
      const server=field('旧手机使用的 Happy 后端','url');server.value=getServer();
      action('用旧手机授权',()=>linkPhone(serverOrigin(server.value)));
      startGroup('导入加密账户备份');
      const file=field('Happy Harmony 加密账户备份','file');file.accept='.happybackup,application/octet-stream';
      const pass=field('已有备份口令','password');pass.autocomplete='off';
      action('导入加密账户备份',async current=>{
        const picked=file.files?.[0];
        if(!picked || picked.size>maxBackupBytes)throw Error('请选择有效的账户备份文件');
        const password=pass.value;pass.value='';
        const data=await importBackup(await picked.text(),password);
        try{
          if(current() && !getAccount() && window.confirm('使用备份中的账户登录 '+data.server+'？'))await restore(data.server,data.secret);
        } finally{data.secret.fill(0);}
      });
    }
  }
  panel.ontoggle=()=>{if(!panel.open)refresh();};
  refresh();return {refresh};
}
