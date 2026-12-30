import {timingSafeEqual} from 'node:crypto';
import {AppError,normalizeInput,summarize} from './meeting.js';
const MAX_BODY_BYTES=90000;
export function send(res,status,value) {
  res.statusCode=status;
  res.setHeader('content-type','application/json; charset=utf-8');
  res.setHeader('cache-control','no-store');
  res.setHeader('x-content-type-options','nosniff');
  res.end(JSON.stringify(value));
}
function checkAccess(req,env){
  const wanted=env.REVIEW_ACCESS_CODE?.trim();
  const isPublic=env.VERCEL==='1'||env.NODE_ENV==='production';
  if(isPublic&&(!wanted||wanted.length<12))throw new AppError(503,'CONFIG','Доступ к демонстрации не настроен.');
  if(!wanted)return;
  const actual=req.headers['x-review-code'];
  const a=Buffer.from(typeof actual==='string'?actual:'');
  const b=Buffer.from(wanted);
  if(a.length!==b.length||!timingSafeEqual(a,b))throw new AppError(403,'ACCESS','Введите код доступа для демонстрации.');
}
async function readJson(req){
  if (!String(req.headers['content-type']??'').toLowerCase().startsWith('application/json')) throw new AppError(415,'CONTENT','Ожидается JSON-запрос.');
  // Some serverless runtimes pre-parse JSON; enforce the same byte limit there.
  if(req.body!==undefined){
    const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
    if(Buffer.byteLength(raw)>MAX_BODY_BYTES)throw new AppError(413,'SIZE','Слишком большой запрос.');
    try{return JSON.parse(raw);}catch{throw new AppError(400,'JSON','Некорректный JSON-запрос.');}
  }
  let size=0; const chunks=[];
  for await (const chunk of req){
    size+=Buffer.byteLength(chunk);
    if(size>MAX_BODY_BYTES)throw new AppError(413,'SIZE','Слишком большой запрос.');
    chunks.push(Buffer.from(chunk));
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError(400,'JSON','Некорректный JSON-запрос.');}
}
export function makeHandler({env=process.env,fetchImpl=fetch}={}){
  // Per-process bound. Public deploys also require a provider-side hard spending cap:
  // a serverless instance can restart or scale out, so this is not a global budget.
  const requests=[];
  function limit(){const now=Date.now();while(requests.length&&requests[0]<now-600000)requests.shift();if(requests.length>=12)throw new AppError(429,'LOCAL_RATE','Слишком много запросов. Попробуйте через несколько минут.');requests.push(now);}
  return async function handler(req,res) {
    try{
      if(req.method!=='POST'){
        res.setHeader('allow','POST');
        throw new AppError(405,'METHOD','Используйте POST.');
      }
      checkAccess(req,env);
      const text=normalizeInput(await readJson(req));
      limit();
      // The Vercel platform injects this server-only header on every real invocation.
      // Local requests cannot supply credentials via headers.
      const oidcToken=env.VERCEL==='1'&&typeof req.headers['x-vercel-oidc-token']==='string'?req.headers['x-vercel-oidc-token']:undefined;
      const result=await summarize(text,{env,fetchImpl,oidcToken});
      send(res,200,result);
    }catch(err){
      const error=err instanceof AppError?err:new AppError(500,'INTERNAL','Не удалось обработать встречу. Попробуйте ещё раз.');
      send(res,error.status,{error:{code:error.code,message:error.message}});
      // Never log transcripts, provider response bodies or API keys.
    }
  };
}
