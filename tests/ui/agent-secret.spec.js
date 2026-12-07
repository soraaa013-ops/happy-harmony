import {test,expect} from '@playwright/test';
import {random,b64url} from '../../client/src/crypto.js';

test('Agent 凭据只在创建请求中出现，答复重试复用服务器返回的标识',async({page})=>{
  const origin='https://secret-agent.example',secret='test-account-synthetic-fixture';
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},{origin,deviceId:'f',deviceToken:b64url(random(32)),name:'Example'});
  let created=0,answered=0;
  await page.route(origin+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    let json={};
    if(path==='/v0/secrets' && req.method()==='POST'){
      const b=req.postDataJSON();expect(b.environment).toEqual({API_KEY:secret});expect(b.availableToAgents).toBe(true);
      created++;json={secret:{id:'new-id'}};
    }else{
      expect(req.postData() || '').not.toContain(secret);
      if(path==='/v0/secrets')json={secrets:[
        {id:'wrong',environmentVariables:['X'],availableToAgents:true},{id:'restricted',environmentVariables:['API_KEY'],availableToAgents:false},
        {id:'matching',environmentVariables:['api_key'],availableToAgents:true}
      ]};
      if(path==='/v0/bootstrap/desktop')json={config:{},bots:[{id:'b',name:'Bot',agent:{id:'a',title:'Open chat'}}]};
      if(path.endsWith('/bootstrap'))json={agent:{id:'a',title:'Open chat'},pending:[]};
      if(path.endsWith('/messages'))json={runs:[]};
      if(path.endsWith('/question'))json={question:answered===2?null:{id:'q',status:'pending',questions:[{id:'cred',question:'Choose credential',
        secretRequest:{suggestedId:'planned',description:'for testing',environmentVariables:[{name:'API_KEY'}]}}]}};
      if(path.endsWith('/answer')){
        expect(req.postDataJSON().answers).toEqual({cred:['new-id']});
        if(++answered===1)return route.fulfill({status:503,json:{error:'failed'}});
      }
    }
    return route.fulfill({json});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:'Open chat'}).click();
  await expect(hub.getByRole('button',{name:'使用 matching'})).toBeVisible();
  await expect(hub.getByRole('button',{name:'使用 restricted'})).toHaveCount(0);
  await hub.getByText('创建新凭据',{exact:true}).click();
  const input=hub.getByLabel('API_KEY',{exact:true});
  await input.fill(secret);
  await hub.getByRole('button',{name:'创建凭据并回答'}).click();
  await expect(input).toHaveValue('');
  await expect(hub).toContainText('回答未获确认');
  await expect(hub).not.toContainText(secret);
  await hub.getByRole('button',{name:'用已创建的凭据重试回答'}).click();
  await expect(hub.getByText('创建新凭据',{exact:true})).toHaveCount(0);
  expect(created).toBe(1);expect(answered).toBe(2);
});
