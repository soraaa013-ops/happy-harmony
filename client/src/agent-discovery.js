import { t as uiText } from './locale.js';
import { isArchived } from './agent-catalog.js';

function newestArtifact(item, seen) {
  const subject=item.subject;
  if (!subject) return false;
  if (subject.type!=='artifact') return true;
  if (seen.has(subject.id)) return false;
  seen.add(subject.id);
  return true;
}

export function mountAgentDiscovery(host, client, {node,button,field,newId,openChat,openResource,hiddenAgent=()=>false,hiddenTask=()=>false}) {
  const request=(path,method='GET',body)=>client.request(path,{method,body});
  const enc=encodeURIComponent;
  function section(title) {
    const box=node('details'); box.append(node('summary',title)); host.append(box);return box;
  }
  const search=section(uiText('全局搜索')), query=field(search,'搜索会话、消息、文件或文稿','input'), hits=node('section');
  query.type='search'; query.maxLength=256;
  let searchVersion=0;
  async function find() {
    const q=query.value.trim(), version=++searchVersion;
    hits.replaceChildren(); if (!q) return;
    const {results=[],truncated,partial}=await request('/v0/search','POST',{q,limit:50});
    if (searchVersion!==version || !hits.isConnected) return;
    for (const hit of results) {
      if (isArchived(hit) || hiddenAgent(hit.agentId) || hiddenTask(hit.taskId)) continue;
      const row=node('article'), name=hit.title || hit.name || hit.text || hit.path || hit.snippet || hit.type;
      row.append(node('small',hit.type));
      if (hit.agentId) button(row,name,()=>openChat({id:hit.agentId,title:name}));
      else if (hit.artifactId || hit.surfaceId) button(row,name,()=>openResource(hit));
      else row.append(node('strong',name));
      if (hit.snippet && hit.snippet!==name) row.append(node('p',hit.snippet)); hits.append(row);
    }
    if (!hits.childElementCount) hits.append(node('p','没有匹配结果'));
    if (partial || truncated) hits.append(node('small','仅显示部分结果，请缩小搜索范围'));
  }
  const submit=button(search,'搜索服务器',find); query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit.click();}};search.append(hits);

  const feed=section(uiText('活动动态')), filter=field(feed,'动态范围','select'), entries=node('section'), sources=node('section');
  filter.add(new Option('我的动态','main'));
  filter.parentElement.hidden=true;
  let version=0, cursor, latest, loaded=new Set(), shownArtifacts=new Set(), supportsViews=false;
  async function page(more=false) {
    const view=filter.value, ticket=++version;
    const previous=more ? cursor : null;
    if (!more) latest=null;
    const result=await request('/v0/feed?limit=40&view='+view+(previous?'&before='+enc(previous):''));
    if (ticket!==version || !feed.isConnected) return;
    if (result.unreadByView && !supportsViews) {
      supportsViews=true;filter.add(new Option('团队动态','team'));filter.parentElement.hidden=false;
    }
    if (!more) {
      entries.replaceChildren(node('p','未读 '+(result.filteredUnread ?? result.unreadByView?.[view] ?? result.unread ?? 0)));
      latest=result.items?.[0]?.cursor;loaded=new Set();shownArtifacts=new Set();
    }
    const last=result.items?.at(-1)?.cursor;
    cursor=result.hasMore && previous!==last ? last : null;
    next.hidden=!cursor;
    for (const item of result.items || []) {
      if (loaded.has(item.id) || !newestArtifact(item,shownArtifacts)) continue;
      loaded.add(item.id);
      const {id,type}=item.subject;
      const row=node('article'), time=item.lastAt?new Date(item.lastAt).toLocaleString():'';
      row.append(node('strong',item.title || type+' · '+id),node('p',[item.latest?.type,time].filter(Boolean).join(' · ')));
      if (type==='agent') button(row,'查看会话',()=>openChat({id}));
      if (type==='artifact') button(row,uiText('查看文稿'),()=>openResource({artifactId:id}));
      if (!item.seenAt) button(row,uiText('标记已读'),async()=>{
        await request('/v0/feed/seen','POST',{subjects:[{type,id,through:item.cursor}],mutationId:newId()});await page();
      });
      entries.append(row);
    }
  }
  const refresh=button(feed,'刷新动态',()=>page());filter.onchange=()=>refresh.click();
  button(feed,'全部标记已读',async()=>{
    if (!latest || !confirm('将当前范围内已载入和更早的动态标记为已读？')) return;
    await request('/v0/feed/read-all','POST',{...(supportsViews?{view:filter.value}:{}),through:latest,mutationId:newId()});await page();
  });
  feed.append(entries);
  const next=button(feed,'更早的动态',()=>page(true));next.hidden=true;
  async function listSources() {
    const result=await request('/v0/feed/clusters'); if (!feed.isConnected)return;
    sources.replaceChildren();
    for(const cluster of result.clusters || []) {
      const row=node('details'),key=cluster.cluster;
      row.append(node('summary',key+' · '+(cluster.state || uiText('默认'))));
      for(const [method,label] of [['PUT',uiText('关注')],['DELETE',uiText('静音')]]) button(row,label,async()=>{
        await request('/v0/feed/subscriptions/'+enc(key),method,{mutationId:newId()});await listSources();
      });
      const items=node('div');button(row,'查看最近动态',async()=>{
        const data=await request('/v0/feed/clusters/'+enc(key)+'?limit=20');
        const shown=new Set();
        items.replaceChildren(...(data.entries || []).filter(e=>newestArtifact(e,shown)).map(e=>node('p',[e.subject?.type,e.subject?.id,e.latest?.type].filter(Boolean).join(' · '))));
      });row.append(items);sources.append(row);
    }
  }
  button(feed,'管理关注',listSources);feed.append(sources);
  feed.ontoggle=()=>{ if (feed.open && !entries.childElementCount) refresh.click(); };
  return {feed};
}
