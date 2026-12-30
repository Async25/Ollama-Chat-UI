import {buildServer} from './server.mjs'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import net from 'node:net'
const temp=net.createServer().listen(0,'127.0.0.1')
await once(temp,'listening')
const port=temp.address().port
temp.close()
const s=buildServer(port).listen(0,'127.0.0.1')
await once(s,'listening')
async function api(route,data,expected=200){
 const r=await fetch('http://127.0.0.1:'+s.address().port+'/api/'+route,data?{
 method:'POST',headers:{'x-chat-local':'1','content-type':'application/json'},body:JSON.stringify(data)
 }:{})
 const raw=await r.text()
 assert.equal(r.status,expected,raw.slice(-400))
 return route==='chat'&&r.ok?raw.trim().split('\n').map(JSON.parse):JSON.parse(raw)
}
let started=false
try{
 assert.equal((await api('status')).online,false)
 console.log('start',await api('start',{}),port)
 started=true
 const {models}=await api('status')
 const model=models.sort((a,b)=>a.size-b.size)[0].name
 const args={model,options:{num_ctx:4096,num_predict:64,temperature:0.3},keep_alive:'5m'}
 console.log('models',models.map(m=>m.name))
 await api('load',{...args,options:{num_ctx:0}},400)
 await api('chat',{...args,messages:[{role:'system',content:'test'}]},400)
 await api('load',{...args,model:'bogus'},400)
 await api('metrics')
 console.log('load',model,await api('load',args))
 const loaded=(await api('status')).running[0]
 console.log('loaded',loaded?.name,loaded?.context_length)
 assert.equal(loaded.name,model)
 const out=await api('chat',{...args,messages:[{role:'user',content:'Reply with just the word Hello.'}]})
 console.log('chat',out.map(e=>e.message.content).join(''),out.at(-1).eval_count)
 assert(out.at(-1).done&&out.at(-1).eval_count)
 console.log('metrics',(await api('metrics')).samples.at(-1))
 console.log('unload',await api('unload',{model}))
 await sleep(800)
 assert.equal((await api('status')).running.length,0)
}finally{
 try{if(started)console.log('stop',await api('stop',{}))}finally{s.close()}
}

