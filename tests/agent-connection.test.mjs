import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AgentPairCrypto, AgentClient, parseAgentLink} from '../client/src/agent-connection.js';
import {b64url} from '../client/src/crypto.js';
import {pairingEmoji} from '../client/src/pairing-emoji.js';
import {createHash} from 'node:crypto';
const hex=bytes=>Buffer.from(bytes).toString('hex');
const repeated=n=>new Uint8Array(32).fill(n);
test('Happy independent public-origin pairing vector and emoji table',()=>{
  const phone=new AgentPairCrypto(repeated(1),repeated(4));
  assert.equal(hex(phone.commitment),'ae75325169fe3b8d8571df1c5fd015ef9989051a0363e780322a09ebf2430caf');
  assert.equal(pairingEmoji.length,333);
  assert.equal(createHash('sha256').update(pairingEmoji.join('\n')).digest('hex'),'c22c3a00d5a68df075fecc8cb8b730a45817a246a5ca70fa3b75d248ac5b54e9');
  const link={origin:'https://agent.example.com:8443',port:8443,token:repeated(3)};
  const proof=phone.derive(Buffer.from('ce8d3ad1ccb633ec7b70c17814a5c76ecd029685050d344745ba05870e587d59','hex'),repeated(5),link);
  assert.equal(hex(proof.hash),'7970d4c0910e3587b6d066c371a2f61a84d0beb96671a071ff6a10e264af4825');
  assert.equal(hex(proof.deviceToken),'a175d3b4fea158aade7d1becf944f3d5eed2e62d7e73cbdcc4aec5e0a93a58a8');
  assert.equal(hex(proof.mobileMac),'33aae926bdc16f2560a9cecdf40f558bb6cf393e0ca5a1931bb0e75bd713502f');
  assert.equal(hex(proof.daemonMac),'876bd980d032036c848f77faaa191644e31504f10bd2a6713f669dac9bb8849f');
  assert.deepEqual(proof.emoji,['🇨🇳','✉️','🚠','🍼']);
  assert.throws(()=>phone.derive(repeated(0),repeated(5),link));
});
test('v2 pairing accepts exact canonical HTTPS origins, expiring links and origin-bound API calls',()=>{
  const qr={v:2,u:'https://agent.example.com',n:'Studio',t:b64url(repeated(2)),e:Date.now()+30000};
  const link=body=>'happy://direct?'+b64url(Buffer.from(JSON.stringify(body)));
  assert.equal(parseAgentLink(link(qr)).port,443);
  for(const body of [{...qr,v:1},{...qr,p:443},{...qr,e:0},{...qr,u:'http://agent.example.com'},{...qr,u:qr.u+'/'}]) assert.throws(()=>parseAgentLink(link(body)));
  const client=new AgentClient({origin:qr.u,deviceToken:qr.t});
  assert.throws(()=>client.request('//elsewhere.org/v0/projects'));
});

test('Happy independent private Tailcat address vector',()=>{
  const encoded=qr=>'happy://direct?'+b64url(Buffer.from(JSON.stringify(qr)));
  const qr={v:1,a:'tcFixedVectorAddress',p:24781,n:'Test',t:b64url(repeated(3)),e:Date.now()+30000};
  const link=parseAgentLink(encoded(qr));
  const phone=new AgentPairCrypto(repeated(1),repeated(4));
  const proof=phone.derive(Buffer.from('ce8d3ad1ccb633ec7b70c17814a5c76ecd029685050d344745ba05870e587d59','hex'),repeated(5),link);
  assert.equal(hex(proof.deviceToken),'05bf38156a0b81046b4e15f584760e0e8996efe81239e5efe4560fef29c20aeb');
  assert.equal(hex(proof.daemonMac),'81fa0f2f506f539f4ca3f22eeeac675850f3cd902719f14799fc6519266893c9');
  assert.deepEqual(proof.emoji,['🌀','👗','⏳','👟']);
  const c=new AgentClient({address:qr.a,port:qr.p,deviceToken:qr.t},request=>request);
  assert.deepEqual([c.request('/v0/config').address,c.request('/v0/config').port],[qr.a,qr.p]);
  for (const broken of [{...qr,p:0},{...qr,a:''},{...qr,u:'https://example.org'}]) assert.throws(()=>parseAgentLink(encoded(broken)));
});

test('Cloud archive cleanup hides task and descendant agents across duplicated workspace rows', async () => {
  const { archivedAgents, isArchived } = await import('../client/src/agent-catalog.js');
  for (const rec of [{status:'archiving'}, {status:'archived'}, {archivingAt:0}, {archivedAt:1}])
    assert.equal(isArchived(rec), true);
  for (const rec of [{status:'active',archivedAt:null}, {archivingAt:null}, undefined])
    assert.equal(isArchived(rec), false);
  const catalog={
    tasks:[{status:'archiving',agentId:'root',agent:{id:'root',subtasks:[{id:'child'}]}}],
    projects:[{id:'p',agents:[{id:'root'}, {id:'active',subtasks:[{id:'cleaning',archivingAt:2}]}]}]
  };
  assert.deepEqual([...archivedAgents(catalog)].sort(), ['child','cleaning','root']);
});

test('profile photos count streamed bytes even when the Agent omits the response length', async () => {
  const {readAgentPhoto}=await import('../client/src/agent-photos.js');
  const parts=[Uint8Array.of(1,2),Uint8Array.of(3)];
  const data=new Response(new ReadableStream({start(c){for(const p of parts)c.enqueue(p);c.close();}}));
  assert.deepEqual(await readAgentPhoto(data),Uint8Array.of(1,2,3));
  let cancelled=false;
  const oversized=new Response(new ReadableStream({
    start(c){c.enqueue(new Uint8Array(512*1024));c.enqueue(Uint8Array.of(1));},
    cancel(){cancelled=true;}
  }));
  await assert.rejects(readAgentPhoto(oversized),/头像过大/);
  assert.equal(cancelled,true);
});

test('channel range reads reject overlong bodies and preserve the authentication error for small ranges',async t=>{
  const {agentTransport}=await import('../client/src/agent-connection.js');
  const options={origin:'https://agent.invalid',path:'/v0/messaging/channels/c/files/'+'1'.repeat(64),responseType:'bytes',headers:{Range:'bytes=0-0'}};
  t.mock.method(globalThis,'fetch',async()=>new Response(Uint8Array.of(1,2),{status:206}));
  await assert.rejects(agentTransport(options),/超出范围/);
  globalThis.fetch.mock.mockImplementation(async()=>new Response('{"code":"unauthorized"}',{status:401}));
  await assert.rejects(agentTransport(options),error=>error.status===401 && error.code==='unauthorized');
});
