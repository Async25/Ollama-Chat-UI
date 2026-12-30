import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pickModel,contextDefault} from './public/profile.js'
import {buildServer} from './server.mjs'
import {createServer} from 'node:http'
import {once} from 'node:events'
const models=[{name:'A',size:12e9},{name:'B',size:3e9,details:{context_length:3072}}]
test('changed models, low RAM, loaded and saved models, empty list',()=>{
 assert.equal(pickModel(models,[],'old-model',8),'B')
 assert.equal(pickModel(models,[models[1]],'missing',32),'B')
 assert.equal(pickModel(models,[models[1]],'A',32),'A')
 assert.equal(pickModel([],models,'A',32),'')
 assert.equal(contextDefault(models[1],32),3072)
 assert.equal(contextDefault(models[0],16),4096)
 assert.equal(contextDefault(models[0],6),2048)
 assert.equal(contextDefault(models[0],32),8192)
})
test('older model metadata, cloud and embedding filters, model list changes',async()=>{
 let tags=[{name:'text',size:1},{name:'remote:cloud'},{name:'remote',remote_model:'xyz'},{name:'vec',capabilities:['embedding']}]
 const ollama=createServer((req,res)=>{
  const routes={'/api/tags':{models:tags},'/api/version':{version:'test'},'/api/ps':{models:[]},
    '/api/show':{capabilities:['completion','thinking'],model_info:{'general.architecture':'abc','abc.context_length':4096}}}
  res.end(JSON.stringify(routes[req.url]))
 }).listen(0,'127.0.0.1')
 await once(ollama,'listening')
 const app=buildServer(ollama.address().port).listen(0,'127.0.0.1')
 await once(app,'listening')
 const url='http://127.0.0.1:'+app.address().port+'/api/'
 try{
  const status=async()=>await (await fetch(url+'status')).json()
  const first=await status()
  assert.deepEqual(first.models.map(m=>m.name),['text'])
  assert.equal(first.models[0].details.context_length,4096)
  assert.ok(first.models[0].capabilities.includes('thinking'))
  tags=[{name:'different',capabilities:['completion'],details:{context_length:8192}}]
  assert.equal((await status()).models[0].name,'different')
  assert.equal((await fetch(url+'stop',{method:'POST'})).status,403)
  assert.equal((await fetch(url+'status',{headers:{origin:'https://example.org'}})).status,403)
 }finally{app.close();ollama.close()}
})
