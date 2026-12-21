// Disposable, loopback-only public-asset server. No database, cookies or account connectors.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
const root=path.resolve(new URL('../public/',import.meta.url).pathname);
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
const server=http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||u.pathname.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"qa_backend_unavailable"}');return;}
  const shell=u.pathname==='/'||u.pathname==='/guide'||u.pathname==='/mine'||u.pathname==='/staff'||u.pathname.startsWith('/s/');
  const file=path.resolve(root,shell?'index.html':'.'+decodeURIComponent(u.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(400);res.end();return;}
  const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end('not found');}
});
server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({qaUrl:'http://yorimichi-qa-'+randomBytes(6).toString('hex')+'.localhost:'+server.address().port,port:server.address().port,pid:process.pid,scope:'public-files-only, no DB'})));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>{console.log('QA_SERVER_STOPPED');process.exit(0);});});
