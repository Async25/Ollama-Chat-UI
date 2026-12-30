import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,extname} from 'node:path'
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {once} from 'node:events'
import {monitor} from './metrics.mjs'

const root = fileURLToPath(new URL('.',import.meta.url))
const files = new Set(['/index.html','/app.js','/style.css','/logo.svg','/vendor/ui.js','/art.js','/profile.js'])
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}
const address = port=>'http://127.0.0.1:'+port
const fail = (message, status=400)=>{throw Object.assign(new Error(message),{status})}
const send = (res,data,status=200)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
async function input(req){
  const chunks=[]
  let bytes=0
  for await (const data of req) {
    if ((bytes+=data.length)>16*1024*1024) fail('对话超过 16 MB，请新建对话。',413)
    chunks.push(data)
  }
  try{return JSON.parse(Buffer.concat(chunks))}catch{fail('请求格式不正确')}
}
function options(data,model){
  const out={}
  for(const [name,min,max,integer] of [
    ['num_ctx',512,Math.min(model.details?.context_length||524288,524288),true],
    ['num_predict',-1,131072,true],['temperature',0,2],['top_p',0,1],['repeat_penalty',0,2]
  ]){
    const value=data.options?.[name]
    if(value===undefined)continue
    if(!Number.isFinite(value)||value<min||value>max||(integer&&!Number.isInteger(value))||
       (name==='num_predict'&&value===0))fail('无效参数 '+name)
    out[name]=value
  }
  if(![-1,'1m','5m','15m','30m','1h'].includes(data.keep_alive))fail('无效的驻留时间')
  return {options:out,keep_alive:data.keep_alive}
}
function configuredPort(){
  const host=process.env.OLLAMA_HOST||''
  const port=Number(host.match(/^(?:http:\/\/)?(?:127\.0\.0\.1|localhost|0\.0\.0\.0):(\d+)\/?$/i)?.[1])
  return port>0&&port<65536&&port!==3210?port:11434
}
export function buildServer(ollamaPort=configuredPort()){
  const base=address(ollamaPort)+'/api/'
  const metrics=monitor()
  let serviceBusy=false, pending=0
  async function ollama(path,body,signal=AbortSignal.timeout(3500)){
    let response
    try{
      response=await fetch(base+path,{redirect:'error',signal,...(body?{
        method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}
      }:{})})
    }catch(e){
      if(e.name==='AbortError')throw e
      fail(e.name==='TimeoutError'?'Ollama 响应超时，请稍后再试。':'无法连接 Ollama，请先启动服务。',503)
    }
    if(!response.ok)fail((await response.json().catch(()=>null))?.error||'Ollama 请求失败',502)
    return response
  }
  const metadata=new Map()
  async function detailsFor(m){
    if(m.details?.context_length&&m.capabilities?.length)return m
    const key=m.digest||m.name+'@'+m.modified_at
    if(!metadata.has(key)){
      metadata.set(key,(async()=>{
        const info=await (await ollama('show',{model:m.name})).json()
        const fields=info.model_info||{}
        return {context:fields[fields['general.architecture']+'.context_length'],
          capabilities:info.capabilities,remote:!!(info.remote_model||info.remote_host)}
      })().catch(()=>{metadata.delete(key);return {}}))
    }
    const info=await metadata.get(key)
    return {...m,remote_model:info.remote,capabilities:m.capabilities||info.capabilities,
      details:{...m.details,context_length:m.details?.context_length||info.context}}
  }
  async function list(){
    const {models}=await (await ollama('tags')).json()
    const local=models.filter(m=>!m.remote_model&&!m.remote_host&&!/(:|-)cloud$/i.test(m.name)
      &&(!m.capabilities?.length||m.capabilities.includes('completion')))
    const result=[]
    for(let i=0;i<local.length;i+=4){
      result.push(...await Promise.all(local.slice(i,i+4).map(detailsFor)))
    }
    return result.filter(m=>!m.remote_model&&(!m.capabilities?.length||m.capabilities.includes('completion')))
  }
  async function status(){
    try{
      const [models,running,v]=await Promise.all([list(),ollama('ps').then(r=>r.json()),ollama('version').then(r=>r.json())])
      return {online:true,version:v.version,models,running:running.models,busy:serviceBusy}
    }catch(e){return {online:false,models:[],running:[],busy:serviceBusy,error:e.message}}
  }
  async function service(start){
    if(serviceBusy||pending)fail('有操作正在进行，请稍后重试。',409)
    serviceBusy=true
    try{
      const current=await status()
      if(start===current.online)return {online:start}
      if(start){
        const defaultPath=join(process.env.LOCALAPPDATA||'','Programs','Ollama','ollama.exe')
        const child=spawn(existsSync(defaultPath)?defaultPath:'ollama.exe',['serve'],{
          env:{...process.env,OLLAMA_HOST:'127.0.0.1:'+ollamaPort},windowsHide:true,
          detached:true,stdio:'ignore'
        })
        try{await once(child,'spawn')}catch{fail('找不到 ollama.exe，请检查安装路径。',500)}
        child.unref()
      }else{
        try{
          await promisify(execFile)('powershell.exe',[
            '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
            join(root,'stop-ollama.ps1'),String(ollamaPort)
          ],{windowsHide:true,timeout:15000})
        }catch{fail('无法停止该进程，请从 Ollama 托盘菜单退出后重试。',500)}
      }
      for(let i=0;i<40;i++){
        await sleep(300)
        const result=await status()
        if(result.online===start && (start||i>1))return {online:start}
      }
      fail('Ollama 状态尚未改变，请检查服务和端口。',500)
    }finally{serviceBusy=false}
  }
  async function modelAction(path,data,res){
    if(serviceBusy)fail('服务正在切换状态。',409)
    const controller=new AbortController()
    res.once('close',()=>controller.abort())
    pending++
    try{
      const model=(await list()).find(m=>m.name===data.model)
      if(!model)fail('本地没有这个模型，请重新选择。')
      const basePayload={model:model.name}
      if(path!=='/unload')Object.assign(basePayload,options(data,model))
      if(path!=='/chat'){
        const payload={...basePayload,stream:false}
        if(path==='/unload')payload.keep_alive=0
        const result=await (await ollama('generate',payload,controller.signal)).json()
        if(result.error)fail(result.error,502)
        return send(res,{ok:true})
      }
      if(!Array.isArray(data.messages)||!data.messages.length)fail('请输入消息。')
      const messages=data.messages.map(({role,content})=>{
        if(!['user','assistant'].includes(role)||typeof content!=='string')fail('无效的消息。')
        return {role,content}
      })
      const payload={...basePayload,messages,stream:true}
      if(model.capabilities?.includes('thinking')){
        payload.think=/gptoss/i.test(model.details?.family||'')?(data.think?'high':'low'):data.think===true
      }
      const upstream=await ollama('chat',payload,controller.signal)
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'})
      for await(const chunk of upstream.body){
        if(!res.write(chunk))await once(res,'drain',{signal:controller.signal})
      }
      res.end()
    }finally{pending--}
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    try{
      const port=req.socket.localPort
      if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)||
        (req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)||
        (req.headers['sec-fetch-site']==='cross-site' &&
          !(req.method==='GET'&&req.headers['sec-fetch-mode']==='navigate'&&req.url==='/')))fail('仅限本机访问',403)
      const path=req.url.split('?')[0]
      if(req.method==='GET'){
        if(path==='/api/status')return send(res,await status())
        if(path==='/api/metrics')return send(res,metrics.read())
        if(path==='/api/health')return send(res,{app:'ollama-chat-local'})
        const file=path==='/'?'/index.html':path
        if(files.has(file)){
          const content=await readFile(join(root,'public',file))
          res.writeHead(200,{'Content-Type':types[extname(file)]+'; charset=utf-8'})
          return res.end(content)
        }
      }
      if(req.method==='POST'&&path.startsWith('/api/')){
        if(req.headers['x-chat-local']!=='1'||req.headers['content-type']!=='application/json')fail('无效请求',403)
        const data=await input(req)
        const action=path.slice(4)
        if(action==='/start'||action==='/stop')return send(res,await service(action==='/start'))
        if(['/chat','/load','/unload'].includes(action))return await modelAction(action,data,res)
      }
      fail('未找到',404)
    }catch(e){
      if(res.destroyed)return
      if(res.headersSent)return res.destroy()
      send(res,{error:e.status?e.message:'本地请求处理失败'},e.status||500)
    }
  })
  server.on('close',()=>metrics.close())
  return server
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const port=3210, url=address(port), server=buildServer()
  function open(){
    if(process.argv.includes('--open'))spawn('explorer.exe',[url],{stdio:'ignore',windowsHide:true}).unref()
  }
  server.on('error',async e=>{
    const existing=await fetch(url+'/api/health',{signal:AbortSignal.timeout(2500)}).then(r=>r.json()).catch(()=>null)
    if(e.code==='EADDRINUSE'&&existing?.app==='ollama-chat-local')return open()
    console.error('Cannot listen at '+url,e.message)
    process.exitCode=1
  })
  server.listen(port,'127.0.0.1',()=>{
    console.log('Ollama Chat   '+url+'\nKeep this window open. Press Ctrl+C to exit the chat server.')
    open()
  })
}

