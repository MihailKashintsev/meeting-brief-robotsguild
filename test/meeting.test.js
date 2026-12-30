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
 for(const [status,code] of [[429,'RATE'],[401,'PROVIDER_ACCESS'],[402,'PROVIDER_ACCESS'],[500,'PROVIDER']]){
  await assert.rejects(summarize(transcript,{env,fetchImpl:async()=>new Response('private response body',{status})}),e=>e.code===code&&!e.message.includes('private response body'));
 }
});
test('incomplete and invalid JSON responses rejected',async()=>{
 await assert.rejects(summarize(transcript,{env,fetchImpl:provider(example,'length')}),e=>e.code==='INVALID_MODEL_REPLY');
 await assert.rejects(summarize(transcript,{env,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'bad'}}]}))}),e=>e.code==='INVALID_MODEL_REPLY');
});
test('missing configuration aborts without calling model',async()=>await assert.rejects(summarize(transcript,{env:{},fetchImpl:async()=>assert.fail()}),e=>e.status===503));
test('timeout aborts and error is retryable',async()=>await assert.rejects(summarize(transcript,{env,timeoutMs:10,fetchImpl:async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}))}),e=>e.code==='TIMEOUT'));
