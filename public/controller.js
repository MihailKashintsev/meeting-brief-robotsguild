export const MAX_INPUT=18000;
export function createController({fetchImpl=fetch,render}) {
  const state={text:'',status:'idle',error:'',result:null,startedAt:null,elapsed:null,accessCodeNeeded:false};
  const paint=()=>render({...state});
  function setText(text){if(state.text!==text && state.status==='success'){state.status='idle';state.result=null;state.elapsed=null;}state.text=text;if(state.status==='error') {state.status='idle';state.error='';} paint();}
  async function run(accessCode=''){
    if(state.status==='loading')return;
    if(!state.text.trim()){state.status='error';state.error='Вставьте текст встречи, чтобы сформировать итог.';paint();return;}
    if(state.text.length>MAX_INPUT){state.status='error';state.error='Сократите расшифровку до 18 000 символов.';paint();return;}
    state.status='loading';state.error='';state.result=null;state.startedAt=Date.now();state.elapsed=null;paint();
    try{
      const response=await fetchImpl('/api/summarize',{method:'POST',
        headers:{'Content-Type':'application/json',...(accessCode?{'X-Review-Code':accessCode}:{})},
        body:JSON.stringify({text:state.text.trim()})});
      const data=await response.json();
      if(!response.ok){state.accessCodeNeeded=data?.error?.code==='ACCESS';throw new Error(data?.error?.message||'Не удалось обработать встречу.');}
      if(typeof data?.summary!=='string'||!Array.isArray(data.tasks))throw new Error('Сервер вернул неполный результат.');
      state.accessCodeNeeded=false;state.result=data;state.status='success';state.elapsed=Math.round((Date.now()-state.startedAt)/100)/10;
    }catch(err){state.status='error';state.error=err?.message==='Failed to fetch'?'Нет соединения с сервером. Проверьте сеть и повторите.':(err?.message||'Не удалось обработать встречу.');}
    paint();
  }
  function reset(){if(state.status==='loading')return;Object.assign(state,{text:'',status:'idle',error:'',result:null,startedAt:null,elapsed:null});paint();}
  return{setText,run,retry:run,reset,getState:()=>({...state}),paint};
}
