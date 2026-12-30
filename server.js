import http from 'node:http';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {makeHandler,send} from './lib/http.js';
try { process.loadEnvFile('.env'); } catch (e) { if(e.code !== 'ENOENT')throw e; }
const handle=makeHandler();
const assets={'/':['index.html','text/html; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/controller.js':['controller.js','text/javascript; charset=utf-8'],'/favicon.svg':['favicon.svg','image/svg+xml']};
const server=http.createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('x-content-type-options','nosniff');
  res.setHeader('referrer-policy','no-referrer');
  res.setHeader('x-frame-options','DENY');
  if(path==='/api/summarize')return handle(req,res);
  if(!['GET','HEAD'].includes(req.method)||!assets[path])return send(res,404,{error:{code:'NOT_FOUND',message:'Страница не найдена.'}});
  try{
    const [file,mime]=assets[path];const data=await fs.readFile(fileURLToPath(new URL('./public/'+file,import.meta.url)));
    res.setHeader('content-type',mime);res.setHeader('cache-control','no-store');res.end(req.method==='HEAD'?undefined:data);
  }catch{send(res,500,{error:{code:'FILE',message:'Не удалось загрузить страницу.'}});}
});
const port=Number(process.env.PORT??4173);
server.listen(port,'127.0.0.1',()=>console.log('Meeting Brief: http://127.0.0.1:'+port));
