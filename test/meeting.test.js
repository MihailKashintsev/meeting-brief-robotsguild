import test from 'node:test';
import assert from 'node:assert/strict';
import {AppError,normalizeInput,buildMessages,validateResult,summarize} from '../lib/meeting.js';
const transcript='Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.';
const example={summary:'Команда договорилась выпустить первую версию в пятницу.',tasks:[{title:'Подготовить макет',assignee:'Аня',due:null,evidence:'Аня подготовит макет'},{title:'Проверить форму',assignee:'Борис',due:null,evidence:'Борис проверит форму'}]};
const env={LLM_API_KEY:'test-placeholder-not-real',LLM_MODEL:'deepseek-flash'};
const provider=(result,finish_reason='stop')=>async()=>new Response(JSON.stringify({choices:[{finish_reason,message:{content:JSON.stringify(result)}}]}));
test('input trim, empty and oversized validation',()=>{
  assert.equal(normalizeInput({text:'  текст  '}),'текст');
  for(const entry of [{text:'   '},{},null,{text:55}])assert.throws(()=>normalizeInput(entry),e=>e.code==='EMPTY');
  assert.throws(()=>normalizeInput({text:'x'.repeat(18001)}),e=>e.code==='TOO_LONG');
});
test('instructions remain separate, example Friday is project milestone',()=>{
 const messages=buildMessages(transcript);
 assert.match(messages[0].content,/не переносить дату релиза проекта/i);
 assert.equal(JSON.parse(messages[1].content).meeting_transcript,transcript);
 assert.deepEqual(validateResult(example,transcript),example);
});
test('rejects invented deadline not evidenced by direct task',()=>{
 assert.throws(()=>validateResult({...example,tasks:[{...example.tasks[0],due:'в пятницу'}]},transcript),e=>e.code==='INVALID_MODEL_REPLY');
});
test('rejects invented assignee and evidence',()=>{
 assert.throws(()=>validateResult({...example,tasks:[{...example.tasks[0],assignee:'Иван'}]},transcript),e=>e.code==='INVALID_MODEL_REPLY');
 assert.throws(()=>validateResult({...example,tasks:[{...example.tasks[0],evidence:'Иван подготовит макет'}]},transcript),e=>e.code==='INVALID_MODEL_REPLY');
});
test('explicit assignee and task deadline accepted',()=>{
 const v={summary:'Договорились подготовить отчёт.',tasks:[{title:'Подготовить отчёт',assignee:'Антон',due:'к среде',evidence:'Антон подготовит отчёт к среде'}]};
 assert.deepEqual(validateResult(v,'Антон подготовит отчёт к среде.'),v);
});
test('no tasks explicitly supported',()=>assert.deepEqual(validateResult({summary:'Обсудили результаты.',tasks:[]},'Обсудили результаты.'),{summary:'Обсудили результаты.',tasks:[]}));
test('required shape, no silent fallback',()=>{
 for(const data of [{summary:'',tasks:[]},{summary:'Итог',tasks:null},{summary:'Итог',tasks:[{title:'Макет',evidence:'Аня подготовит макет',assignee:'Аня'}]}]) assert.throws(()=>validateResult(data,transcript),e=>e.code==='INVALID_MODEL_REPLY');
});
test('duplicate tasks removed',()=>assert.equal(validateResult({...example,tasks:[example.tasks[0],example.tasks[0]]},transcript).tasks.length,1));
test('server calls real endpoint contract with JSON mode and server key only; fake response in test',async()=>{
 const actual=await summarize(transcript,{env,fetchImpl:async(url,options)=>{
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   assert.equal(options.headers.Authorization,'Bearer test-placeholder-not-real');
   const body=JSON.parse(options.body);assert.equal(body.model,'deepseek-flash');assert.equal(body.response_format.type,'json_object');
   assert.equal(JSON.parse(body.messages[1].content).meeting_transcript,transcript);
   return provider(example)();
 }});
 assert.deepEqual(actual,example);
});
test('OpenRouter restricts provider to DeepSeek model',async()=>{
 await assert.rejects(summarize(transcript,{env:{LLM_PROVIDER:'openrouter',LLM_MODEL:'openrouter/free',LLM_API_KEY:'fake'},fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');
});
test('provider failures mapped to clear statuses, no response secret leak',async()=>{
 for(const [status,code] of [[429,'RATE'],[401,'PROVIDER_ACCESS'],[402,'PROVIDER_QUOTA'],[500,'PROVIDER']]){
  await assert.rejects(summarize(transcript,{env,fetchImpl:async()=>new Response('private response body',{status})}),e=>e.code===code&&!e.message.includes('private response body'));
 }
});
test('incomplete and invalid JSON responses rejected',async()=>{
 await assert.rejects(summarize(transcript,{env,fetchImpl:provider(example,'length')}),e=>e.code==='INVALID_MODEL_REPLY');
 await assert.rejects(summarize(transcript,{env,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'bad'}}]}))}),e=>e.code==='INVALID_MODEL_REPLY');
});
test('missing configuration aborts without calling model',async()=>await assert.rejects(summarize(transcript,{env:{},fetchImpl:async()=>assert.fail()}),e=>e.status===503));
test('timeout aborts and error is retryable',async()=>await assert.rejects(summarize(transcript,{env,timeoutMs:10,fetchImpl:async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}))}),e=>e.code==='TIMEOUT'));

test('Twelver official URL + explicit DeepSeek model, prompt-only JSON contract',async()=>{const result=await summarize(transcript,{env:{LLM_PROVIDER:'twelver',LLM_BASE_URL:'https://twelver.ru/api/ai/test_config-123/v1',LLM_API_KEY:'fake',LLM_MODEL:'deepseek-flash'},fetchImpl:async(url,opts)=>{assert.equal(url,'https://twelver.ru/api/ai/test_config-123/v1/chat/completions');assert.equal(opts.redirect,'error');const body=JSON.parse(opts.body);assert.equal(body.model,'deepseek-flash');assert.equal(body.response_format,undefined);return provider(example)();}});assert.deepEqual(result,example);});
test('Twelver prevents arbitrary endpoints and unapproved model',async()=>{for(const base of ['http://twelver.ru/api/ai/foo/v1','https://twelver.ru.evil.invalid/api/ai/foo/v1','https://twelver.ru/api/ai/foo/v1?x=y','https://twelver.ru@evil.invalid/api/ai/foo/v1','https://twelver.ru:9000/api/ai/foo/v1','https://twelver.ru/api/other/foo/v1'])await assert.rejects(summarize(transcript,{env:{LLM_PROVIDER:'twelver',LLM_BASE_URL:base,LLM_API_KEY:'fake'},fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');await assert.rejects(summarize(transcript,{env:{LLM_PROVIDER:'twelver',LLM_BASE_URL:'https://twelver.ru/api/ai/foo/v1',LLM_API_KEY:'fake',LLM_MODEL:'auto'},fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');});

test('Twelver .app official alternate host is allowed',async()=>{const result=await summarize(transcript,{env:{LLM_PROVIDER:'twelver',LLM_BASE_URL:'https://twelver.app/api/ai/test_config-123/v1',LLM_API_KEY:'fake',LLM_MODEL:'deepseek-flash'},fetchImpl:async(url)=>{assert.equal(url,'https://twelver.app/api/ai/test_config-123/v1/chat/completions');return provider(example)();}});assert.deepEqual(result,example);});

test('Vercel authenticates with each invocation token, fixed model and endpoint; ignores stale secret',async()=>{
 const runtime={VERCEL:'1',LLM_PROVIDER:'vercel',LLM_API_KEY:'other-provider-invalid',VERCEL_OIDC_TOKEN:'stale'};
 for(const token of ['oidc-first-test','oidc-rotated-test']){
  const result=await summarize(transcript,{env:runtime,oidcToken:token,fetchImpl:async(url,options)=>{
   assert.equal(url,'https://ai-gateway.vercel.sh/v1/chat/completions');
   assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'error');
   const body=JSON.parse(options.body);assert.equal(body.model,'deepseek/deepseek-v4.1-flash');assert.equal(body.response_format.type,'json_object');assert.equal(body.reasoning.effort,'none');
   return provider(example)();
  }});assert.deepEqual(result,example);
 }
 await assert.rejects(summarize(transcript,{env:runtime,fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');
});
test('Vercel local credentials never use incoming header, and reject alternate model',async()=>{
 const local={LLM_PROVIDER:'vercel',VERCEL_OIDC_TOKEN:'local-oidc-test'};
 await summarize(transcript,{env:local,oidcToken:'forged-header',fetchImpl:async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer local-oidc-test');return provider(example)();}});
 await assert.rejects(summarize(transcript,{env:{LLM_PROVIDER:'vercel'},oidcToken:'forged-header',fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');
 await assert.rejects(summarize(transcript,{env:{...local,LLM_MODEL:'openai/gpt-5.5'},fetchImpl:async()=>assert.fail()}),e=>e.code==='CONFIG');
});

test('Vaaya uses only exact free DeepSeek slug at fixed endpoint, no paid fallback',async()=>{
 const vaaya={LLM_PROVIDER:'vaaya',LLM_API_KEY:'fake-vaaya-test-key'};
 const result=await summarize(transcript,{env:vaaya,fetchImpl:async(url,options)=>{
  assert.equal(url,'https://vaaya.ai/api/llm/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer fake-vaaya-test-key');assert.equal(options.redirect,'error');
  const body=JSON.parse(options.body);assert.equal(body.model,'deepseek/deepseek-v4.1-flash:free');assert.equal(body.max_tokens,3000);assert.equal(body.response_format,undefined);
  return provider(example)();
 }});assert.deepEqual(result,example);
 for(const model of ['deepseek/deepseek-v4.1-flash','vaaya/free','vaaya/cheap','deepseek/deepseek-v4-pro'])await assert.rejects(summarize(transcript,{env:{...vaaya,LLM_MODEL:model},fetchImpl:async()=>assert.fail('never call a paid or unspecified route')}),e=>e.code==='CONFIG');
 let calls=0;await assert.rejects(summarize(transcript,{env:vaaya,fetchImpl:async()=>{calls++;return new Response('quota',{status:429});}}),e=>e.code==='RATE'&&e.message.includes('платного переключения нет'));assert.equal(calls,1);
});
