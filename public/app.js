import {createController,MAX_INPUT} from './controller.js';
const $=id=>document.getElementById(id);
const sampleText='Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.';
const textEl=$('transcript'),runEl=$('run'),sampleEl=$('sample'),clearEl=$('clear'),copyEl=$('copy'),codeEl=$('code');
const show=(el,value)=>el.hidden=!value;
function element(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
function fillResults(result){
  $('summary').textContent=result.summary;
  $('task-count').textContent=String(result.tasks.length);
  const rows=$('tasks');rows.replaceChildren();
  if(!result.tasks.length){rows.append(element('div','no-tasks','На встрече не обсуждали задачи.'));return;}
  result.tasks.forEach((task,i)=>{
    const row=element('div','task-card'),num=element('div','task-index',String(i+1).padStart(2,'0')),content=element('div','task-content');
    content.append(element('div','task-title',task.title));
    const meta=element('div','task-meta');
    const field=(label,value,fallback)=>{const chip=element('span');chip.append(document.createTextNode(label+' '),element('strong','',value||fallback));return chip;};
    meta.append(field('Ответственный:',task.assignee,'не указан'),field('Срок:',task.due,'не указан'));content.append(meta);
    if(task.evidence){const details=element('details','task-details');details.append(element('summary','','Фрагмент встречи'),element('p','',task.evidence));content.append(details);}
    row.append(num,content);rows.append(row);
  });
}
let lastResult=null, lastStatus='';
const controller=createController({render(state){
  if(textEl.value!==state.text)textEl.value=state.text;
  $('charcount').textContent=state.text.length.toLocaleString('ru-RU')+' / '+MAX_INPUT.toLocaleString('ru-RU');
  const loading=state.status==='loading', success=state.status==='success', error=state.status==='error';
  textEl.disabled=loading;sampleEl.disabled=loading;clearEl.disabled=loading;runEl.disabled=loading;codeEl.disabled=loading;
  show(clearEl,state.text.length>0);show($('access'),state.accessCodeNeeded);
  show($('empty'),!loading&&!success);show($('loading'),loading);show($('results'),success);show(copyEl,success);
  show($('error'),error);$('error').textContent=state.error;
  runEl.querySelector('span').textContent=loading?'Обработка…':error?'Повторить запрос':'Сформировать итог';
  document.querySelector('.result-panel').setAttribute('aria-busy',String(loading));
  if(lastStatus!==state.status){$('live-status').textContent=loading?'Обрабатываем встречу':success?'Итог встречи готов':error?state.error:'';lastStatus=state.status;}
  $('result-subtitle').textContent=success?'Готово · '+state.elapsed.toLocaleString('ru-RU')+' сек.':'Резюме и список задач';
  if(success&&lastResult!==state.result){fillResults(state.result);lastResult=state.result;}
  if(error&&state.accessCodeNeeded&&!codeEl.value)codeEl.focus();
}});
textEl.addEventListener('input',()=>controller.setText(textEl.value));
sampleEl.addEventListener('click',()=>{controller.setText(sampleText);textEl.focus();});
clearEl.addEventListener('click',()=>{controller.reset();textEl.focus();});
runEl.addEventListener('click',()=>controller.run(codeEl.value));
textEl.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();controller.run(codeEl.value);}});
copyEl.addEventListener('click',async()=>{
  const result=controller.getState().result;if(!result)return;
  const output=['Резюме встречи',result.summary,'','Задачи',...(result.tasks.length?result.tasks.map(t=>'• '+t.title+(t.assignee?' — '+t.assignee:'')+(t.due?' (срок: '+t.due+')':'')):['На встрече не обсуждали задачи.'])].join('\n');
  try{await navigator.clipboard.writeText(output);copyEl.textContent='Скопировано';setTimeout(()=>copyEl.textContent='Копировать',1600);}catch{$('live-status').textContent='Копирование недоступно. Выделите текст вручную.';copyEl.textContent='Не удалось скопировать';}
});
controller.paint();
