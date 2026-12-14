import {createHash} from 'node:crypto';
import {test,expect} from '@playwright/test';
import {b64url} from '../../client/src/crypto.js';

test.use({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai'});
const origin='https://messaging-qa.happy-clusters.com',base='/v0/messaging';
async function fixture(page,{unsupported=0,cloud=true}={}) {
  await page.addInitScript(info=>{
    window.HarmonyRandom={loadAgent:()=>JSON.stringify(info)};
  },{origin,name:'测试团队',cloud,memberId:'me',historyKey:b64url(new Uint8Array(32).fill(20)),oauth:{accessToken:'test-messaging'}});
  const users=[{id:'me',name:'小我'},{id:'lin',name:'小林'},{id:'li',name:'小李'},{id:'he',name:'小何'}];
  const catalog={profile:{userId:'me'},teammates:users,config:{},bots:[],tasks:[],projects:[],workspaces:[]};
  const channel=(id,name,extra={})=>({id,name,kind:'channel',topic:'',visibility:'public',version:'channel-1',...extra});
  const record=(id,seq,text,extra={})=>({id,channelId:'z',seq,text,authorUserId:'lin',version:'msg-1',...extra});
  const makeJoined=c=>({channel:c,membership:{role:'admin',notify:'mentions'},read:{unread:0,readSeq:1}});
  const joined=[makeJoined(channel('z','zulu')),makeJoined(channel('alpha','alpha')),makeJoined(channel('old',null,{kind:'dm',dmUserIds:['me','li'],lastMessageAt:1})),makeJoined(channel('new',null,{kind:'dm',dmUserIds:['me','lin'],lastMessageAt:2}))];
  joined[0].read={unread:2,mentions:1,readSeq:0};
  const browse=channel('pub','public-room');
  const members=[{userId:'me',role:'admin'},{userId:'lin',role:'member'}];
  const history=[record('other',2,'此前的讨论',{createdAt:1700000000000}),record('own',3,'本人的消息',{authorUserId:'me'})];
  const writes=[],reads=[],files=new Map();
  let firstSend=true, editConflict=true;
  await page.route(origin+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname,method=req.method();
    expect(req.headers().authorization).toBe('Bearer test-messaging');
    const isUpload=method==='PUT' && p.includes('/uploads/');
    const data=isUpload ? null : req.postDataJSON(),headers=req.headers();
    const ok=json=>route.fulfill({json}), fail=status=>route.fulfill({status,json:{code:'test_error'}});
    if(p==='/v0/bootstrap/desktop')return ok(catalog);
    if(!p.startsWith(base))return ok({});
    if(method==='GET')reads.push(p+url.search);else writes.push({p,method,data,headers});
    if(p===base+'/channels' && method==='GET')return unsupported?fail(unsupported):ok({channels:joined});
    if(p===base+'/channels/browse')return ok({channels:joined.some(j=>j.channel.id==='pub')?[]:[browse]});
    if(p===base+'/channels' || p===base+'/dms'){
      const dm=p.endsWith('/dms'), c=dm?channel('group',null,{kind:'dm',dmUserIds:['me',...data.userIds]}):channel('made',data.name,{topic:data.topic,visibility:data.visibility});
      const item=makeJoined(c);joined.push(item);return ok(item);
    }
    const [,id,suffix]=/^\/v0\/messaging\/channels\/([^/]+)(.*)$/.exec(p);
    if(isUpload){
      const digest=suffix.split('/').pop(),range=headers['content-range'];
      if(range?.startsWith('bytes */'))return ok({upload:{digest,total:Number(range.split('/')[1]),received:[]}});
      const bytes=req.postDataBuffer() || Buffer.alloc(0);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest);
      const file={digest,name:url.searchParams.get('name'),mime:headers['content-type'],size:bytes.length,kind:'document'};
      files.set(digest,{file,bytes});return ok({file});
    }
    if(suffix.startsWith('/files/')){
      const {bytes}=files.get(suffix.split('/').pop());expect(headers.range).toBe('bytes=0-'+(bytes.length-1));
      return route.fulfill({status:206,body:bytes});
    }
    if(suffix==='/join'){const item=makeJoined(browse);joined.push(item);return ok(item);}
    const item=joined.find(j=>j.channel.id===id);
    if(!item)return fail(404);
    if(!suffix && method==='GET')return ok(item);
    if(!suffix && method==='PATCH'){
      if(headers['if-match']!==item.channel.version)return fail(412);
      Object.assign(item.channel,data,{version:'channel-2'});if(data.archived)item.channel.archivedAt=2;return ok({channel:item.channel});
    }
    if(suffix==='/members' && method==='GET')return ok({members});
    if(suffix==='/members' && method==='POST'){members.push(...data.userIds.map(userId=>({userId,role:'member'})));return ok({members});}
    if(suffix.startsWith('/members/') && method==='DELETE'){members.splice(members.findIndex(m=>m.userId===suffix.slice(9)),1);return ok({});}
    if(suffix==='/membership'){item.membership.notify=data.notify;return ok({membership:item.membership});}
    if(suffix==='/read' || suffix==='/unread'){
      item.read=suffix==='/read'?{readSeq:data.seq,unread:0}:{readSeq:0,unread:0,markedUnread:true};
      return ok({read:item.read});
    }
    if(suffix==='/leave'){joined.splice(joined.indexOf(item),1);return ok({});}
    if(suffix==='/messages' && method==='GET'){
      const before=url.searchParams.get('beforeSeq'),after=url.searchParams.get('afterSeq');
      const all=id==='z'?history:[];
      return ok({messages:before?[record('back',1,'更早的历史')]:after?all.filter(m=>m.seq>Number(after)):all,
        nextBeforeSeq:id==='z' && !before && !after ? 2 : null});
    }
    if(suffix==='/messages' && method==='POST'){
      if(firstSend){firstSend=false;return route.abort('failed');}
      const m=record(data.id,4,data.text,{authorUserId:'me',mentions:data.mentions,attachments:data.attachments?.map(a=>files.get(a.digest).file)});history.push(m);return ok({message:m});
    }
    if(suffix.startsWith('/messages/')){
      const m=history.find(m=>'/messages/'+m.id===suffix);
      if(method==='PATCH' && editConflict){editConflict=false;m.version='msg-concurrent';m.text='电脑上改过的版本';return fail(412);}
      if(headers['if-match']!==m.version)return fail(412);
      if(method==='DELETE')Object.assign(m,{status:'deleted',text:'',version:'msg-3'});
      else Object.assign(m,{text:data.text,mentions:data.mentions,version:'msg-2'});
      return ok({message:m});
    }
    return fail(404);
  });
  await page.goto('/#agent');
  const entry=page.getByRole('button',{name:'频道与私聊',exact:true});
  if(cloud)await entry.click();
  return {hub:page.locator('.team-messaging'),writes,reads,entry,joined,history};
}

test('频道与私聊入口按连接类型提供，旧集群显示可返回的说明',async({page})=>{
  const {hub}=await fixture(page,{unsupported:501});
  await expect(hub.getByRole('status')).toHaveText('此服务器尚未提供团队消息。');
  await hub.getByRole('button',{name:'返回上一级'}).click();
  await expect(page.getByRole('button',{name:'频道与私聊'})).toBeVisible();
});
test('私人 Agent 服务器首页不请求团队频道',async({page})=>{
  const {reads,entry}=await fixture(page,{cloud:false});
  await expect(page.getByRole('button',{name:'服务器设置'})).toBeVisible();
  await expect(entry).toHaveCount(0);expect(reads).toEqual([]);
});
test('浏览加入、频道与私聊创建、通知、成员、版本化修改及离开',async({page})=>{
  const {hub,writes}=await fixture(page);
  const btn=name=>hub.getByRole('button',{name,exact:true});
  await expect(hub.locator('.agent-session-row')).toHaveText(['# alpha','# zulu · 2 条未读 · 1 条提及','小林','小李']);
  await btn('浏览频道').click();await btn('加入 public-room').click();await expect(hub.getByRole('heading',{name:'# public-room'})).toBeVisible();
  await btn('返回上一级').click();await btn('创建频道').click();
  await hub.getByLabel('频道名称').fill('New Team');await hub.getByLabel('主题').fill('实现版本发布');await hub.getByLabel('可见范围').selectOption('private');
  await hub.getByText('选择团队成员',{exact:true}).click();await hub.getByRole('checkbox',{name:'小林'}).check();
  await btn('确认创建').click();await btn('频道详情').click();
  await hub.getByRole('combobox',{name:'通知',exact:true}).selectOption('none');await btn('保存通知').click();await expect(hub.getByRole('status')).toHaveText('已更新通知');
  await hub.getByText('添加成员',{exact:true}).click();await hub.getByRole('checkbox',{name:'小李'}).check();await btn('确认添加').click();
  page.once('dialog',d=>d.accept());await btn('移除 小李').click();
  await expect(btn('移除 小李')).toHaveCount(0);
  await hub.getByLabel('主题').fill('新版主题');await btn('保存频道').click();
  await expect.poll(()=>writes.filter(w=>w.p.endsWith('/made') && w.method==='PATCH').length).toBe(1);
  await btn('标为未读').click();await expect(btn('# new-team · 未读')).toBeVisible();
  await btn('# new-team · 未读').click();await btn('频道详情').click();
  page.once('dialog',d=>d.accept());await btn('离开频道').click();await expect(btn('# new-team')).toHaveCount(0);
  await btn('发起私聊').click();await hub.getByText('选择团队成员',{exact:true}).click();await hub.getByRole('checkbox',{name:'小何'}).check();await btn('开始私聊').click();
  await expect(hub.getByRole('heading',{name:'小何'})).toBeVisible();await btn('频道详情').click();
  await expect(btn('离开频道')).toHaveCount(0);await expect(btn('归档频道')).toHaveCount(0);
  expect(writes.find(w=>w.p===base+'/channels').data).toMatchObject({name:'new-team',topic:'实现版本发布',visibility:'private',userIds:['lin']});
  expect(writes.find(w=>w.p===base+'/dms').data).toEqual({userIds:['he']});
  expect(writes.find(w=>w.p.endsWith('/made')&&w.method==='PATCH').headers['if-match']).toBe('channel-1');
});
test('频道消息向前分页、加密恢复待确认投递、原 ID 重试、本人编辑与删除冲突保护',async({page})=>{
  const {hub,writes,reads}=await fixture(page);
  const btn=name=>hub.getByRole('button',{name,exact:true});
  const open=()=>hub.getByRole('button',{name:/^# zulu/}).click();
  await open();await expect(hub.getByText('此前的讨论',{exact:true})).toBeVisible();
  await btn('更早的消息').click();await expect(hub.getByText('更早的历史',{exact:true})).toBeVisible();
  expect(reads.some(p=>p.includes('beforeSeq=2'))).toBe(true);
  const other=hub.getByRole('article').filter({hasText:'此前的讨论'});
  await other.getByText('消息操作').click();await expect(other.getByRole('button',{name:'编辑消息'})).toHaveCount(0);
  await expect(other.locator('details pre')).toHaveCount(0);
  await hub.getByLabel('消息内容').fill('待确认的团队消息');
  await hub.getByText('提及成员',{exact:true}).click();await hub.getByRole('checkbox',{name:'小林'}).check();await btn('发送消息').click();
  await expect(btn('重试发送')).toBeEnabled();
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('待确认的团队消息');
  await page.reload();await page.getByRole('button',{name:'频道与私聊'}).click();await open();await btn('重试发送').click();
  await expect(hub.getByLabel('消息内容')).toHaveValue('');
  const sends=writes.filter(w=>w.p.endsWith('/messages'));
  expect(sends).toHaveLength(2);expect(sends[1].data).toEqual(sends[0].data);expect(sends[0].data.mentions).toEqual(['lin']);
  const row=text=>hub.getByRole('article').filter({has:hub.page().getByText(text,{exact:true})});
  await row('本人的消息').getByText('消息操作').click();await row('本人的消息').getByRole('button',{name:'编辑消息'}).click();
  await hub.getByLabel('消息内容').fill('保留冲突草稿');await btn('保存修改').click();await expect(hub.getByRole('status')).toContainText('变更');await expect(hub.getByLabel('消息内容')).toHaveValue('保留冲突草稿');
  await btn('查看最新消息').click();await row('电脑上改过的版本').getByText('消息操作').click();await row('电脑上改过的版本').getByRole('button',{name:'编辑消息'}).click();
  await hub.getByLabel('消息内容').fill('已核对并修改');await btn('保存修改').click();
  await row('已核对并修改').getByText('消息操作').click();page.once('dialog',d=>d.accept());await row('已核对并修改').getByRole('button',{name:'删除消息'}).click();
  await expect(hub.getByText('消息已删除',{exact:true})).toBeVisible();
  expect(writes.filter(w=>w.p.endsWith('/messages/own')).map(w=>w.headers['if-match'])).toEqual(['msg-1','msg-concurrent','msg-2']);
  await other.getByText('消息操作').click();await other.getByRole('button',{name:'从此处标为未读'}).click();
  await expect(hub.getByRole('heading',{name:'团队消息'})).toBeVisible();
  expect(writes.find(w=>w.p.endsWith('/unread')).data).toEqual({seq:2});
  expect(writes.some(w=>w.p.endsWith('/read') && w.data.seq===3)).toBe(true);
});


test('前台刷新同步新回复、已编辑的消息和列表未读数，保留输入草稿',async({page})=>{
  await page.clock.install();
  const {hub,history,joined}=await fixture(page);
  const row=hub.getByRole('button',{name:/^# zulu/});
  await row.focus();
  joined[0].read.unread=4;
  await page.clock.fastForward(8200);
  await expect(row).toContainText('4 条未读');await expect(row).toBeFocused();await row.click();
  const input=hub.getByLabel('消息内容',{exact:true});
  await input.fill('继续写版本说明');await expect(hub.getByText('此前的讨论',{exact:true})).toBeVisible();
  await expect(hub.getByText('提及成员',{exact:true})).toBeVisible();
  history.push({id:'reply',channelId:'z',seq:4,authorUserId:'lin',text:'同事的新回复',version:'m1'});
  await page.clock.fastForward(5100);
  await expect(hub.getByRole('article').filter({hasText:'同事的新回复'})).toBeVisible();
  history[0].text='同事更正后的讨论';history[0].version='m2';
  for(let i=0;i<2;i++){await page.clock.fastForward(5100);await page.waitForLoadState('networkidle');}
  await expect(hub.getByRole('article').filter({hasText:'同事更正后的讨论'})).toBeVisible();
  await expect(input).toHaveValue('继续写版本说明');
  expect(await hub.evaluate(host=>host.scrollWidth<=window.innerWidth)).toBe(true);
});

test('频道草稿加密恢复，纯附件消息断网后重试并保存原文件',async({page})=>{
  const {hub,writes}=await fixture(page);
  const open=()=>hub.getByRole('button',{name:/^# zulu/}).click();
  const reenter=async()=>{await page.reload();await page.getByRole('button',{name:'频道与私聊'}).click();await open();};
  await open();await expect(hub.getByRole('separator').getByText('未读消息')).toBeVisible();
  const draft=hub.getByLabel('消息内容');
  await draft.fill('尚未发送的草稿');await reenter();await expect(draft).toHaveValue('尚未发送的草稿');
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('尚未发送的草稿');
  await draft.fill('');const bytes=Buffer.from('hello attachment');
  await hub.getByLabel('添加附件').setInputFiles({name:'资料.txt',mimeType:'text/plain',buffer:bytes});
  await hub.getByRole('button',{name:'发送消息',exact:true}).click();
  await expect(hub.getByRole('button',{name:'重试发送'})).toBeEnabled();
  await reenter();await expect(hub.locator('.channel-picks')).toContainText('资料.txt');
  await expect(hub.locator('.channel-outgoing')).toContainText('等待确认');
  await hub.getByRole('button',{name:'重试发送'}).click();
  const save=hub.getByRole('button',{name:'保存 资料.txt'});await expect(save).toBeVisible();
  await expect(hub.locator('.channel-outgoing')).toBeHidden();
  await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:async()=>({createWritable:async()=>({
    write:async b=>{window.savedAttachment=new TextDecoder().decode(b);},close:async()=>{},abort:async()=>{}
  })})}));
  await save.click();await expect(hub.getByText('已保存',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>window.savedAttachment)).toBe(bytes.toString());
  const sent=writes.filter(w=>w.p.endsWith('/messages') && w.method==='POST');
  expect(sent).toHaveLength(2);expect(sent[1].data).toEqual(sent[0].data);
  expect(sent[0].data.text).toBe('');expect(sent[0].data.attachments).toEqual([{name:'资料.txt',digest:createHash('sha256').update(bytes).digest('hex')}]);
  expect(writes.filter(w=>w.method==='PUT')).toHaveLength(2);
});

test('本地文件授权失效后保留草稿，重新选择文件前不会发送残缺消息',async({page})=>{
  const {hub,writes}=await fixture(page);
  const room=()=>hub.getByRole('button',{name:/^# zulu/}).click();
  await room();const file={name:'draft.txt',mimeType:'text/plain',buffer:Buffer.from('draft file')};
  await hub.getByLabel('消息内容').fill('一起发出');await hub.getByLabel('添加附件').setInputFiles(file);
  await hub.getByRole('button',{name:'返回上一级'}).click();await room();
  await expect(hub.locator('.channel-picks')).toHaveText('draft.txt移除附件');
  await page.reload();await page.getByRole('button',{name:'频道与私聊'}).click();await room();
  await expect(hub.getByLabel('消息内容')).toHaveValue('一起发出');
  await expect(hub.locator('.channel-picks')).toContainText('请重新选择附件');
  await hub.getByRole('button',{name:'发送消息',exact:true}).click();
  expect(writes.filter(w=>w.p.endsWith('/messages'))).toHaveLength(0);
  await hub.getByLabel('添加附件').setInputFiles(file);await expect(hub.locator('.channel-picks')).toHaveText('draft.txt移除附件');
  await hub.getByRole('button',{name:'发送消息',exact:true}).click();await expect(hub.getByRole('button',{name:'重试发送'})).toBeEnabled();
});

test('窄屏频道按作者、日期和未读分组，并保留 Markdown 与提及',async({page})=>{
  const {hub,history}=await fixture(page);
  await page.setViewportSize({width:390,height:844});
  history.splice(0,history.length,...[
    {id:'a',seq:1,authorUserId:'lin',text:'**发布检查**',createdAt:1700000000000},
    {id:'b',seq:2,authorUserId:'lin',text:'@小我 请看这个改动，命令是 `@小我`。',mentions:['me'],createdAt:1700000050000},
    {id:'c',seq:3,authorUserId:'me',text:'文件已经更新。',createdAt:1700000200000},
  ].map(x=>({channelId:'z',...x})));
  await hub.getByRole('button',{name:/^# zulu/}).click();
  const posts=hub.locator('article');
  await expect(posts.nth(0).locator('.markdown strong')).toHaveText('发布检查');
  await expect(posts.nth(1).locator('mark')).toHaveText('@小我');
  await expect(posts.nth(1).locator('code')).toHaveText('@小我');
  await expect(posts.nth(1).locator('.channel-author')).toBeHidden();
  await expect(posts.nth(0).locator('.channel-author')).toHaveText('小林');
  await expect(hub.locator('.channel-divider')).toHaveCount(1);
  await expect(hub).toHaveScreenshot('channel-390.png',{animations:'disabled',caret:'hide',maxDiffPixelRatio:0.004});
  await page.setViewportSize({width:320,height:568});
  await expect(hub.getByLabel('添加附件')).toBeVisible();
  expect(await hub.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
});
