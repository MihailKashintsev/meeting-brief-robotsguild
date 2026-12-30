// Explicit, opt-in live checks. Each nonempty fixture invokes the configured model.
import http from 'node:http';
import assert from 'node:assert/strict';
import {makeHandler} from '../lib/http.js';

try{process.loadEnvFile('.env');}catch(e){if(e.code!=='ENOENT')throw e;}
const fixtures=[
  {name:'Friday milestone',text:'Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.',
   assert(result){assert.match(result.summary,/пятниц/i);assert.equal(result.tasks.length,2);assert.deepEqual(result.tasks.map(t=>t.assignee).sort(),['Аня','Борис']);assert.ok(result.tasks.every(t=>t.due===null));}},
  {name:'No tasks',text:'Обсудили результаты прошлого месяца. Все отметили улучшение качества.',
   assert(result){assert.equal(result.tasks.length,0);}},
  {name:'Explicit deadline',text:'Антон подготовит отчёт к среде.',
   assert(result){assert.equal(result.tasks.length,1);assert.equal(result.tasks[0].assignee,'Антон');assert.match(result.tasks[0].due,/сред/);}}
];
const server=http.createServer(makeHandler());
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
 const url='http://127.0.0.1:'+server.address().port+'/api/summarize';
 for(const item of fixtures){
   const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(process.env.REVIEW_ACCESS_CODE?{'X-Review-Code':process.env.REVIEW_ACCESS_CODE}:{})},body:JSON.stringify({text:item.text})});
   const result=await response.json();
   if(!response.ok)throw new Error(item.name+' '+response.status+' '+result.error?.code);
   item.assert(result);console.log('PASS',item.name,JSON.stringify(result));
 }
 console.log('3/3 live HTTP/model fixtures passed; only synthetic transcripts used.');
}finally{await new Promise(r=>server.close(r));}
