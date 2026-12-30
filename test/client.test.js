import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../public/controller.js';
test('empty input and spaces never send a network request',async()=>{
 let calls=0;const app=createController({fetchImpl:async()=>++calls,render:()=>{}});
 for(const input of ['', ' \t\n ']){app.setText(input);await app.run();assert.equal(app.getState().status,'error');}
 assert.equal(calls,0);
});
test('loading state then result and preserved text',async()=>{
 let release;let noted=[];const app=createController({fetchImpl:()=>new Promise(r=>release=r),render:s=>noted.push(s.status)});
 app.setText('Аня подготовит макет');const p=app.run();assert.equal(app.getState().status,'loading');
 release(new Response(JSON.stringify({summary:'Готовят макет.',tasks:[]})));await p;
 assert.equal(app.getState().status,'success');assert.equal(app.getState().text,'Аня подготовит макет');
 assert.ok(noted.includes('loading'));assert.equal(app.getState().result.tasks.length,0);
});
test('server error preserves input and retry reuses it',async()=>{
 let count=0;const calls=[];const app=createController({fetchImpl:async(url,opts)=>{calls.push(JSON.parse(opts.body));return ++count===1?new Response(JSON.stringify({error:{message:'Повторите запрос'}}),{status:502}):new Response(JSON.stringify({summary:'Успех',tasks:[]}));},render:()=>{}});
 app.setText('Исходник');await app.run();assert.equal(app.getState().status,'error');assert.equal(app.getState().error,'Повторите запрос');
 assert.equal(app.getState().text,'Исходник');await app.retry();assert.equal(app.getState().status,'success');
 assert.deepEqual(calls,[{text:'Исходник'},{text:'Исходник'}]);
});
test('duplicate submit while loading is ignored',async()=>{
 let release,calls=0;const app=createController({fetchImpl:()=>{calls++;return new Promise(r=>release=r);},render:()=>{}});
 app.setText('Текст');const p=app.run();await app.run();assert.equal(calls,1);
 release(new Response(JSON.stringify({summary:'Итог',tasks:[]})));await p;
});
test('network error keeps text and can be retried',async()=>{
 const app=createController({fetchImpl:async()=>{throw new Error('Failed to fetch');},render:()=>{}});
 app.setText('Решили');await app.run();assert.equal(app.getState().status,'error');assert.match(app.getState().error,/Нет соединения/);assert.equal(app.getState().text,'Решили');
});
test('access code prompt only on server access error, code in header on retry',async()=>{
 let n=0;const app=createController({fetchImpl:async(url,o)=>{n++;if(n===1)return new Response(JSON.stringify({error:{code:'ACCESS',message:'Введите код'}}),{status:403});assert.equal(o.headers['X-Review-Code'],'review-only');return new Response(JSON.stringify({summary:'Итог',tasks:[]}));},render:()=>{}});
 app.setText('Текст');await app.run();assert.equal(app.getState().accessCodeNeeded,true);await app.retry('review-only');assert.equal(app.getState().accessCodeNeeded,false);
});

test('editing transcript after a result invalidates old output',async()=>{const app=createController({fetchImpl:async()=>new Response(JSON.stringify({summary:'Итог',tasks:[]})),render:()=>{}});app.setText('Первый текст');await app.run();app.setText('Второй текст');assert.equal(app.getState().status,'idle');assert.equal(app.getState().result,null);});
