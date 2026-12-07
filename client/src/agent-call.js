import { isArchived } from './agent-catalog.js';
import { AccountCrypto, unb64 } from './crypto.js';
import { operationId } from './agent-documents.js';
import { mountCallV3 } from './call-v3.js';

export function mountAgentCall(host, agent, navigate, home, startConversation) {
  const client = {token:true,sessions:new Map(),crypto:new AccountCrypto(unb64(agent.credentials.historyKey || agent.credentials.deviceToken))};
  let catalog = {modes:[],defaults:{}}, focused = null, rendered = new Map();
  const url = id => '/v0/agents/' + encodeURIComponent(id);
  function pick(model,effort,current) {
    const code = model || current.modelId || catalog.defaults.modelId;
    const choices = catalog.modes.filter(m=>m.modelId===code || m.name===code);
    const choice = choices.find(m=>m.providerId===current.providerId) || choices[0] || (!code && catalog.modes[0]);
    if (!choice || (effort && !choice.efforts.includes(effort) && choice.defaultEffort !== effort)) throw Error('Model or effort not available on this computer.');
    return {providerId:choice.providerId,modelId:choice.modelId,effort:effort || (choice.modelId===current.modelId && current.effort) || choice.defaultEffort || 'medium',
      permissionMode:current.permissionMode || 'auto',serviceTier:current.serviceTier || null};
  }
  function row(item,type,path) {
    return {id:item.id, active:item.canSendMessages !== false && !isArchived(item),
      thinking:item.status==='running' || item.working === true,updatedAt:item.updatedAt,createdAt:item.createdAt,
      agentState:item.pendingQuestionId || item.status==='needsInput' || item.status==='needs_input' ? {requests:{pending:true}} : {},
      metadata:{name:item.title,path,flavor:'rig',bot:type==='bots',task:type==='tasks',modelMode:item.mode?.modelId,effortLevel:item.mode?.effort,
        models:catalog.modes.map(m=>({code:m.modelId,value:m.name,efforts:m.efforts}))}};
  }
  client.messages = async (id,recentOnly=false) => {
    const rows=[],seen=new Set(), visited=new Set(); let before;
    do {
      const page = await agent.request(url(id)+'/messages?limit=100&omitToolData=true'+(before?'&before='+encodeURIComponent(before):''));
      const found = (page.runs || []).flatMap(run=>run.messages || []).filter(m=>m.id && !seen.has(m.id));
      for (const m of found) seen.add(m.id);
      rows.push(...found);
      const next = page.runs?.[0]?.id;
      if (recentOnly || !page.hasMore || !next || visited.has(next) || !found.length) break;
      visited.add(next); before=next;
    } while (true);
    return rows.sort((a,b)=>a.createdAt-b.createdAt).map((m,i)=>({id:m.id,seq:i+1,record:{
      role:m.role==='assistant'?'agent':m.role,content:{type:'text',text:(m.content || []).filter(b=>b.type==='text').map(b=>b.text || '').join('\n')}
    }}));
  };
  client.recentCallMessages = id => client.messages(id,true);
  client.setCallModes = async (s,patch) => {
    const state=await agent.request(url(s.id)+'/bootstrap');
    const mode=pick(patch.modelMode,patch.effortLevel,state.draft?.value || state.mode || catalog.defaults);
    // Mode accompanies /send. The computer's draft is the user's unsent text.
    s.metadata.modelMode=mode.modelId; s.metadata.effortLevel=mode.effort;
  };
  client.prepareMessage = (id,text,options)=>({id,text,options,localId:operationId()});
  client.sendPrepared = async (m,permitted = () => true)=>{
    const state=await agent.request(url(m.id)+'/bootstrap');
    const mode=pick(m.options.model,m.options.effort,state.draft?.value || state.mode || catalog.defaults);
    if (!permitted()) throw Error('Call ended.');
    if (state.agent?.pendingQuestionId || isArchived(state.agent) || state.agent?.canSendMessages === false) throw Error('Conversation cannot take a message now.');
    const {message}=await agent.request(url(m.id)+'/send',{method:'POST',body:{id:m.localId,text:m.text,delivery:'steer',
      clientMetadata:{composer:'mobile',source:'voice'},mode}});
    if (!message?.id) throw Error('Machine did not confirm receipt.');
  };
  client.startCallWork = async ({to,text,model,effort,isCurrent}) => {
    const kind = to.toLowerCase().startsWith('new-bot')?'bot':'task';
    const name = to.split(':').slice(1).join(':').trim();
    const mode = pick(model,effort,catalog.defaults);
    if (!isCurrent()) throw Error('Call ended.');
    const agentId = operationId();
    const result=await agent.request('/v0/'+kind+'s',{method:'POST',body:{id:operationId(),workspaceId:operationId(),
      agentId,mutationId:operationId(),...(name?{name}:{})}});
    if (!result[kind] || !isCurrent()) throw Error('New work could not receive its first message.');
    const item={id:agentId,title:name || (kind==='bot'?'New Bot':'New Task'),mode};
    const s=row(item,kind+'s',name);
    rendered.set(s.id,item);client.sessions.set(s.id,s);
    await client.sendPrepared(client.prepareMessage(s.id,text,{model:mode.modelId,effort:mode.effort}),isCurrent);
    return s;
  };
  const call = mountCallV3({host,startConversation,getClient:()=>client,getSessions:()=>[...client.sessions.values()],getFocus:()=>client.sessions.get(focused),
    openSession:id=>{const item=rendered.get(id);if(item)return navigate(item);},goHome:()=>{focused=null;home();}});
  function update(data,config,archivedIds=new Set()) {
    catalog=config;const sessions=new Map(),items=new Map();
    function add(item,kind,path) {
      if (!item?.id || isArchived(item) || archivedIds.has(item.id) || items.has(item.id)) return;
      items.set(item.id,item);sessions.set(item.id,row(item,kind,path));
      for (const sub of item.subtasks || []) add(sub,'subtasks',path);
    }
    for(const kind of ['projects','workspaces','tasks','bots']) for(const owner of data[kind] || []) {
      if (isArchived(owner)) continue;
      for(const item of owner.agents || [])add(item,kind,owner.name);
      if(owner.agent)add(owner.agent,kind,owner.name);
    }
    rendered=items;client.sessions=sessions;call.update();
  }
  return {update,focus(id){focused=id;call.update();},dispose(){call.dispose();client.crypto.destroy();client.sessions.clear();}};
}
