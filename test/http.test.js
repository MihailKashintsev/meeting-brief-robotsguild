import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {makeHandler} from '../lib/http.js';
const env={LLM_API_KEY:'test-key',REVIEW_ACCESS_CODE:'review'};
const fixture={summary:'Результаты обсудили, конкретных задач не назвали.',tasks:[]};
test('HTTP integration: access, method, content, validation, result',async t=>{
 let upstream=0;
 const server=http.createServer(makeHandler({env,fetchImpl:async()=>{upstream++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(fixture)}}]}));}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(body,code='review',json=true)=>fetch(url,{method:'POST',headers:{'X-Review-Code':code,'Content-Type':json?'application/json':'text/plain'},body:JSON.stringify(body)});
 assert.equal((await fetch(url)).status,405);
 assert.equal((await post({text:'Текст'},'wrong')).status,403);
 assert.equal((await post({text:'Текст'},'review',false)).status,415);
 assert.equal((await post({text:'  '})).status,400);
 assert.equal(upstream,0);
 const ok=await post({text:'Результаты обсудили.'});
 assert.equal(ok.status,200);assert.deepEqual(await ok.json(),fixture);assert.equal(upstream,1);
 assert.equal(ok.headers.get('cache-control'),'no-store');
});

test('public deploy refuses requests without a sufficiently strong reviewer code',async t=>{ for(const review of ['', 'short']){const server=http.createServer(makeHandler({env:{VERCEL:'1',LLM_API_KEY:'fake',REVIEW_ACCESS_CODE:review},fetchImpl:async()=>assert.fail('never call model')}));await new Promise(r=>server.listen(0,'127.0.0.1',r));const result=await fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Текст'})});assert.equal(result.status,503);await new Promise(r=>server.close(r));}});

test('Vercel HTTP handler gates access before using the per-request platform token',async t=>{
 const credentials=[];
 const server=http.createServer(makeHandler({env:{VERCEL:'1',LLM_PROVIDER:'vercel',REVIEW_ACCESS_CODE:'review-test-long'},fetchImpl:async(url,opts)=>{
  credentials.push(opts.headers.Authorization);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(fixture)}}]}));
 }}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(token,code='review-test-long',text='Обсудили результаты.')=>fetch(url,{method:'POST',headers:{'X-Review-Code':code,'Content-Type':'application/json',...(token?{'x-vercel-oidc-token':token}:{})},body:JSON.stringify({text})});
 assert.equal((await post('test-token','wrong')).status,403);
 assert.equal((await post('test-token','review-test-long',' ')).status,400);
 assert.equal((await post(undefined)).status,503);
 assert.deepEqual(credentials,[]);
 assert.equal((await post('token-one')).status,200);
 assert.equal((await post('token-two')).status,200);
 assert.deepEqual(credentials,['Bearer token-one','Bearer token-two']);
});
