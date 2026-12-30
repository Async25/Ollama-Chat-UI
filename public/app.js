import {icons,marked,purify,hljs} from './vendor/ui.js'
import {paint} from './art.js'
import {pickModel,contextDefault,limit} from './profile.js'

const $=id=>document.getElementById(id)
const all=s=>document.querySelectorAll(s)
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true}))svg.setAttribute(k,v)
  for(const [tag,attrs] of icons[name]){
    const node=document.createElementNS(svg.namespaceURI,tag)
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
    svg.append(node)
  }
  if(name==='LoaderCircle')svg.classList.add('spin')
  return svg
}
function el(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text)node.textContent=text
  return node
}
function btn(name,title,action){
  const b=el('button','icon')
  b.title=title;b.setAttribute('aria-label',title);b.onclick=action;b.append(icon(name))
  return b
}
all('[data-i]').forEach(e=>e.append(icon(e.dataset.i)))
all('[data-i2]').forEach(e=>e.prepend(icon(e.dataset.i2)))
paint($('wave'))
let toastTimer
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3600)
}
function confirmDialog(title,body,label,action,value){
  const d=$('dialog')
  d.querySelector('h2').textContent=title
  d.querySelector('p').textContent=body
  $('title').hidden=value===undefined;$('title').value=value||''
  $('confirm').textContent=label;$('confirm').classList.toggle('danger',value===undefined)
  $('confirm').onclick=()=>{d.close();action($('title').value.trim())}
  $('cancel').onclick=()=>d.close()
  $('title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('confirm').click()}
  d.showModal()
  if(value!==undefined)$('title').select()
}
async function api(route,data,signal){
  let r
  try{
    r=await fetch('/api/'+route,data?{method:'POST',headers:{'Content-Type':'application/json','X-Chat-Local':'1'},body:JSON.stringify(data),signal}:{signal})
  }catch(e){
    if(e.name==='AbortError')throw e
    throw Error('本地聊天服务连接失败，请重新运行 start.cmd。')
  }
  if(!r.ok)throw Error((await r.json()).error)
  return route==='chat'?r:r.json()
}
const short=s=>s?.replace(/:latest$/,'')||'选择模型'
const local=(key,def)=>{try{return JSON.parse(localStorage.getItem(key))??def}catch{return def}}
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{toast('浏览器本地存储空间不足，未能保存。')}}
const leftSmall=matchMedia('(max-width:790px)'),rightSmall=matchMedia('(max-width:1080px)')
const layout=$('shell').classList
function closeDrawers(){layout.remove('showLeft','showRight')}
function togglePanel(side,query,show){
  if(query.matches){
    const open=show??!layout.contains('show'+side)
    closeDrawers();layout.toggle('show'+side,open)
  }else{
    layout.toggle('fold'+side,show===undefined?!layout.contains('fold'+side):!show)
  }
  $('toggleRight').title=(rightSmall.matches?!layout.contains('showRight'):layout.contains('foldRight'))?'展开参数设置':'收起参数设置'
}
$('shade').onclick=closeDrawers
if(rightSmall.matches)$('toggleRight').title='展开参数设置'
$('openLeft').onclick=$('foldLeft').onclick=()=>togglePanel('Left',leftSmall)
$('toggleRight').onclick=$('closeRight').onclick=()=>togglePanel('Right',rightSmall)
for(const query of [leftSmall,rightSmall])query.onchange=()=>{closeDrawers();layout.remove('foldLeft','foldRight')}
$('context').onclick=()=>{togglePanel('Right',rightSmall,true);$('num_ctx').select()}
document.addEventListener('keydown',e=>{
  if($('dialog').open)return
  if(e.key==='Escape'){closeDrawers();closeMenu()}
  if(e.altKey&&e.code==='KeyN'){e.preventDefault();newChat()}
})

let state={models:[],running:[],online:false},selected=local('selected',''),busy='',controller,active=null,history=[]
let config,storageId='',fingerprint='',ramGB=0
const current=()=>state.models.find(m=>m.name===selected)
const loaded=()=>state.running.find(m=>m.name===selected)
const ctxMax=()=>limit(current())
const fmt=n=>n>=1024&&n%1024===0?n/1024+'K':String(n)
const defaults=()=>({num_ctx:contextDefault(current(),ramGB),temperature:0.7,top_p:0.9,repeat_penalty:1.1,num_predict:-1,keep_alive:'5m',think:false})
const controls=[
 ['temperature','温度',0,2,0.1,'控制回答的随机性。值越低越稳定，值越高越有变化。'],
 ['top_p','Top P',0,1,0.01,'按累积概率筛选候选词。值越小，选词范围越窄。'],
 ['repeat_penalty','重复惩罚',0,2,0.05,'大于 1 时降低重复用词的概率。设置为 1 可关闭惩罚。']
]
for(const [id,title,min,max,step,tip] of controls){
  const group=el('div','control')
  group.innerHTML='<label for="'+id+'">'+title+'<span data-tip="'+tip+'"></span><input type="number" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'"></label><input type="range" aria-label="'+title+'" id="'+id+'Range" min="'+min+'" max="'+max+'" step="'+step+'"><div class="ends"><span>'+min+'</span><span>'+max+'</span></div>'
  $('sampling').append(group)
  $(id+'Range').oninput=e=>{config[id]=+e.target.value;apply()}
}
for(const node of all('[data-tip]')){
  node.append(icon('CircleHelp'));node.tabIndex=0;node.setAttribute('aria-label',node.dataset.tip)
  node.onmouseenter=node.onfocus=()=>{
    const tip=$('tooltip'),box=node.getBoundingClientRect()
    tip.hidden=false;tip.textContent=node.dataset.tip
    tip.style.left=Math.max(10,Math.min(innerWidth-tip.offsetWidth-12,box.x-80))+'px'
    tip.style.top=(box.y>110?box.y-tip.offsetHeight-10:box.bottom+10)+'px'
  }
  node.onmouseleave=node.onblur=()=>$('tooltip').hidden=true
}
document.addEventListener('scroll',()=>$('tooltip').hidden=true,true)
function setProfile(force=false){
  const m=current()
  const id='params.'+fingerprint+'.'+(m?.digest||selected)
  if(!force&&id===storageId)return
  storageId=id
  config={...defaults(),...local(id,{})}
  config.num_ctx=Math.min(ctxMax(),config.num_ctx)
  apply(false)
}
function apply(persist=true){
  if(persist)save(storageId,config)
  for(const [id,,min,max] of controls){
    $(id).value=config[id]
    $(id+'Range').value=config[id]
    $(id+'Range').style.setProperty('--fill',100*(config[id]-min)/(max-min)+'%')
  }
  $('num_ctx').max=ctxMax()
  $('num_ctx').title=current()?.details?.context_length?'上下文上限 '+fmt(ctxMax()):'模型未报告上下文上限'
  $('num_ctx').value=config.num_ctx
  $('num_predict').value=config.num_predict
  $('keep_alive').value=config.keep_alive
  for(const b of all('#presets button')){
    const n=parseInt(b.textContent)*1024
    b.disabled=n>ctxMax();b.classList.toggle('active',n===config.num_ctx)
    b.onclick=()=>{config.num_ctx=n;apply()}
  }
  $('reason').setAttribute('aria-pressed',config.think)
  usage()
}
function usage(){
  const n=active?.messages.at(-1)?.tokens||0
  $('usage').textContent=n.toLocaleString('en-US')+' / '+fmt(config.num_ctx)
  document.querySelector('.meter').style.setProperty('--usage',Math.min(100,n/config.num_ctx*100)+'%')
  const used=loaded()?.context_length
  $('ctxHint').textContent=used&&used!==config.num_ctx?'当前已加载 '+fmt(used)+'，下次发送时将按新长度重新加载。':n>=config.num_ctx?'已达到上下文上限，早期消息可能被截断。':''
}
for(const input of all('.settings input[type=number],.settings select')){
  input.onchange=()=>{
    let value=input.id==='keep_alive'?(input.value==='-1'?-1:input.value):+input.value
    if(input.type==='number'){
      if(!input.value)return apply(false)
      const clamped=Math.min(+input.max,Math.max(+input.min,value))
      value=input.id==='num_ctx'?Math.round(clamped):+clamped.toFixed(2)
      if(value!==+input.value)toast('已将参数调整为 '+value)
    }
    config[input.id]=value;apply()
  }
  input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
}
$('reason').onclick=()=>{config.think=!config.think;apply()}
$('reset').onclick=()=>{config=defaults();apply();toast('已恢复当前模型的默认参数')}
function args(){
  const {keep_alive,think,...options}=config
  return {model:selected,keep_alive,think,options}
}
function closeMenu(){$('models').hidden=true;$('model').setAttribute('aria-expanded','false')}
document.addEventListener('click',e=>{if(!e.target.closest('.picker'))closeMenu()})
function choose(name){
  selected=name;save('selected',name)
  setProfile();closeMenu();renderStatus()
}
function menu(){
  const list=$('models')
  const heading=el('div','','本地模型 · '+state.models.length)
  heading.append(btn('RefreshCw','刷新模型列表',async()=>{await refresh();menu()}))
  list.replaceChildren(heading)
  if(!state.models.length)list.append(el('p','',state.online?'未找到本地聊天模型，请先在 Ollama 中安装。':'请先启动 Ollama。'))
  for(const m of state.models){
    const b=el('button','choice'+(selected===m.name?' selected':''))
    const on=state.running.find(r=>r.name===m.name)
    const label=el('span','truncate',m.name)
    label.append(el('small','',[m.details?.parameter_size,m.details?.quantization_level,(m.size/1e9).toFixed(1)+' GB',m.details?.context_length?fmt(m.details.context_length)+' 上下文':'',on?'已加载':''].filter(Boolean).join('  ·  ')))
    b.title=m.name;b.append(el('i','dot'+(on?' ok':'')),label)
    if(selected===m.name)b.append(icon('Check'))
    b.onclick=()=>choose(m.name);list.append(b)
  }
}
$('model').onclick=()=>{
  if(!$('models').hidden)return closeMenu()
  menu();$('models').hidden=false;$('model').setAttribute('aria-expanded','true')
}
function renderStatus(){
  const on=state.online, running=loaded(),has=!!current()
  const blocked=!!(busy||controller||state.busy)
  $('online').textContent=busy==='start'?'正在启动':busy==='stop'?'正在停止':on?'Ollama 运行中':'Ollama 已停止'
  $('online').classList.toggle('ok',on)
  $('online').title=on?'Ollama v'+state.version:state.error||''
  $('power').disabled=blocked
  $('power').classList.toggle('stop',on)
  $('power').classList.toggle('start',!on)
  $('power').replaceChildren(icon('Power'),on?'':'启动')
  $('power').title=on?'停止 Ollama 服务':'启动 Ollama 服务'
  $('power').setAttribute('aria-label',$('power').title)
  $('model').disabled=blocked
  $('modelName').textContent=has?short(selected):on?'选择模型':'本地模型'
  $('model').title=has?selected:'选择模型'
  $('loaded').classList.toggle('ok',!!running)
  $('loaded').textContent=running?'已加载':'未加载'
  $('loaded').title=running?'显存占用 '+(running.size_vram/1073741824).toFixed(2)+' GB':'发送消息将自动加载模型'
  $('load').disabled=blocked||!has
  $('load').classList.toggle('off',!!running)
  $('load').replaceChildren(...(busy==='load'||busy==='unload'?[icon('LoaderCircle')]:[]),running?'卸载':'加载')
  $('load').title=running?'从内存卸载，不删除模型文件':'按当前参数加载模型'
  $('reason').hidden=!current()?.capabilities?.includes('thinking')
  $('text').placeholder=!on?'请先启动 Ollama 服务':has?'输入消息…':'请先在 Ollama 中安装本地聊天模型'
  $('send').disabled=!controller&&(blocked||!has||!$('text').value.trim())
  $('send').title=controller?'停止生成':'发送消息'
  $('send').classList.toggle('stop',!!controller)
  $('send').replaceChildren(icon(controller?'Square':'ArrowUp'))
  $('new').disabled=!!controller
  usage()
}
let refreshTask
async function refresh(){
  if(refreshTask)return refreshTask
  refreshTask=(async()=>{
    try{
      state=await api('status')
      if(state.online&&!current()){
        selected=pickModel(state.models,state.running,selected,ramGB)
        if(selected)save('selected',selected)
      }
      if(state.online)setProfile()
    }catch(e){state={online:false,models:[],running:[],error:e.message}}
    renderStatus()
  })().finally(()=>refreshTask=null)
  return refreshTask
}
async function operate(action){
  if(busy||controller)return
  busy=action;renderStatus()
  try{
    await api(action,args())
    toast({start:'Ollama 已启动',stop:'Ollama 已停止',load:'模型已加载',unload:'模型已卸载'}[action])
  }catch(e){toast(e.message)}
  finally{if(refreshTask)await refreshTask;await refresh();busy='';renderStatus()}
}
$('power').onclick=()=>state.online?confirmDialog('停止 Ollama？','将停止本机 Ollama 服务和关联的托盘应用，所有已加载模型会被卸载，其他正在使用它的程序也会中断。','停止服务',()=>operate('stop')):operate('start')
$('load').onclick=()=>operate(loaded()?'unload':'load')


const stats=[
 ['Cpu','CPU','#6fe2bf',s=>s.cpu],
 ['MemoryStick','内存','#81aeff',(s,data)=>s.used/data.ram*100],
 ['Gpu','GPU','#b7a0fc',s=>s.gpu?.pct],
 ['Microchip','显存','#efb571',s=>s.gpu?.total&&s.gpu.used!=null?s.gpu.used/s.gpu.total*100:null]
]
for(const [name,label,color] of stats){
  const row=el('div','metric');row.style.setProperty('--color',color)
  row.append(icon(name),el('span','metricName',label),el('canvas'),el('strong','','—'))
  $('metrics').append(row)
}
function graph(c,arr,color){
  const w=c.clientWidth,h=c.clientHeight
  if(!w||!h)return
  const ctx=c.getContext('2d')
  c.width=w*2;c.height=h*2;ctx.scale(2,2)
  if(!arr.length)return
  const dx=w/Math.max(1,arr.length-1)
  const g=ctx.createLinearGradient(0,0,0,h)
  g.addColorStop(0,color+'55');g.addColorStop(1,color+'08')
  ctx.beginPath()
  const floor=Math.max(0,Math.min(...arr)-4),ceil=Math.max(...arr,floor+12)+2
  for(let i=0;i<arr.length;i++){
    const x=i*dx
    const y=h-2-(arr[i]-floor)/(ceil-floor)*(h-4)
    if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y)
  }
  ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.lineJoin='round';ctx.stroke()
  ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.fillStyle=g;ctx.fill()
}
async function measure(){
  try{
    const data=await api('metrics')
    ramGB=data.ram/1073741824
    if(!fingerprint){
      fingerprint=data.cpuName+'-'+Math.round(ramGB)
      setProfile()
    }
    const last=data.samples.at(-1)
    if(!last)return
    const gpu=last.gpu
    $('live').textContent='实时';$('live').classList.add('ok')
    stats.forEach(([,label,color,fn],i)=>{
      const row=$('metrics').children[i],value=fn(last,data)
      const arr=data.samples.slice(-40).map(s=>fn(s,data)).filter(Number.isFinite)
      const capacity=i===1?ramGB:i===3&&gpu?gpu.total/1024:0
      row.querySelector('span').textContent=i===3&&gpu?.shared?'共享':label
      const title=[data.cpuName,'物理内存',gpu?.name,gpu?.shared?'共享 GPU 内存':'专用显存'][i]
      const number=row.querySelector('strong')
      number.textContent=Number.isFinite(value)?Math.round(value)+'%':'—'
      if(capacity&&Number.isFinite(value)){
        number.textContent=(value*capacity/100).toFixed(1)
        number.append(el('small','',' / '+(+capacity.toFixed(1))+' GB'))
      }
      row.title=(title||label)+' · '+(Number.isFinite(value)?Math.round(value)+'%':'暂不可用')
      graph(row.querySelector('canvas'),arr,color)
    })
    $('device').title=gpu?[gpu.name,Number.isFinite(gpu.power)?gpu.power.toFixed(1)+' W':''].join(' '):data.cpuName
    $('device').replaceChildren(el('span','truncate',gpu?.name?.replace(/NVIDIA GeForce /g,'')||(data.samples.length<5?'正在检测显卡…':'未检测到 GPU 数据')),el('span','',Number.isFinite(gpu?.temp)?gpu.temp+' °C':''))
  }catch{
    $('live').classList.remove('ok');$('live').textContent='已断开'
    all('.metric strong').forEach(e=>e.textContent='—')
    $('device').textContent='监控服务已断开'
  }
}
let db
async function database(){
  const req=indexedDB.open('ollama-chat',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('chats',{keyPath:'id'})
  db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=reject})
  const chats=db.transaction('chats').objectStore('chats').getAll()
  chats.onsuccess=()=>{history=chats.result.sort((a,b)=>b.time-a.time);renderHistory()}
}
function storeChat(c,remove=false){
  history=history.filter(item=>item.id!==c.id)
  if(!remove){c.time=Date.now();history.unshift(c)}
  renderHistory()
  if(!db){save('history',history);return}
  const tx=db.transaction('chats','readwrite')
  tx.onabort=()=>toast('本次对话未能保存，请检查浏览器存储空间。')
  const table=tx.objectStore('chats')
  if(remove)table.delete(c.id);else table.put(c)
}
$('search').onclick=()=>{
  $('query').hidden=!$('query').hidden
  $('query').value='';renderHistory()
  if(!$('query').hidden)$('query').focus()
}
$('query').oninput=renderHistory
function renderHistory(){
  const q=$('query').value.toLowerCase().trim()
  const chats=history.filter(c=>c.title.toLowerCase().includes(q)||c.messages.some(m=>m.content.toLowerCase().includes(q)))
  const list=$('history')
  list.replaceChildren()
  if(!chats.length){
    const empty=el('div','empty')
    empty.append(icon(q?'Search':'MessageSquareDashed'),q?'未找到相关对话':'暂无对话记录')
    list.append(empty)
  }
  for(const c of chats){
    const item=el('div','hist'+(c.id===active?.id?' active':''))
    const open=el('button','openChat')
    open.title=c.title;open.append(icon('MessageSquare'),el('span','',c.title))
    open.onclick=()=>{
      if(controller)return toast('请先停止当前生成。')
      active=c;closeDrawers()
      if(!busy&&state.models.some(m=>m.name===c.model))choose(c.model)
      $('text').value='';size();renderChat();renderHistory()
    }
    item.append(open,btn('Pencil','重命名',()=>{
      confirmDialog('重命名对话','','保存',title=>{if(title){c.title=title;storeChat(c)}},c.title)
    }),btn('Trash2','删除对话',()=>{
      if(controller&&c===active)return toast('请先停止当前生成。')
      confirmDialog('删除这段对话？','将从当前浏览器中永久删除这段对话。','删除',()=>{
        if(c===active)newChat()
        storeChat(c,true)
      })
    }))
    list.append(item)
  }
}
function newChat(){
  if(controller)return
  active=null;closeDrawers();$('text').value='';$('query').value=''
  size();renderHistory();renderChat();$('text').focus()
}
$('new').onclick=newChat

function copy(text){
  if(!navigator.clipboard)return toast('浏览器无法访问剪贴板，请手动复制。')
  navigator.clipboard.writeText(text).then(()=>toast('已复制')).catch(()=>toast('无法访问剪贴板，请手动复制。'))
}
function markdown(parent,text,done){
  const html=marked.parse(text,{breaks:true,gfm:true})
  parent.innerHTML=purify.sanitize(html,{
    ALLOWED_TAGS:'p br strong em del blockquote pre code span a h1 h2 h3 h4 h5 h6 ul ol li hr table thead tbody tr th td sub sup'.split(' '),
    ALLOWED_ATTR:['href','class','start','align'],ALLOW_DATA_ATTR:false
  })
  for(const a of parent.querySelectorAll('a')){
    if(!/^https?:\/\//i.test(a.getAttribute('href')||''))a.removeAttribute('href')
    else{a.target='_blank';a.rel='noopener noreferrer'}
  }
  for(const node of parent.querySelectorAll('[class]')){
    if(!node.matches('pre>code')||!/^language-[\w+#.-]+$/.test(node.className))node.removeAttribute('class')
  }
  if(!done)return
  for(const code of parent.querySelectorAll('pre>code')){
    const language=code.className.replace('language-',''),raw=code.textContent
    const head=el('div','codehead',language||'代码')
    head.append(btn('Copy','复制代码',()=>copy(raw)))
    code.parentNode.prepend(head)
    if(raw.length<80000&&language&&hljs.getLanguage(language))code.innerHTML=hljs.highlight(raw,{language}).value
  }
}
function renderMessage(m,live=false){
  const a=el('article',m.role),actions=el('div','actions')
  const user=m.role==='user',body=el('div','body')
  if(user)body.textContent=m.content
  else{
    const header=el('div','author',short(m.model))
    const logo=el('img');logo.src='/logo.svg';logo.alt='';header.prepend(logo)
    const thought=el('details'),thinking=el('p')
    thought.append(el('summary','',live?'正在思考…':'思考过程'),thinking)
    a.append(header,thought)
    thought.hidden=!m.thinking;thinking.textContent=m.thinking||''
    if(!live)markdown(body,m.content,true)
  }
  a.append(body)
  if(live){
    const wait=el('div','pending',loaded()?'正在生成…':'正在加载模型…')
    wait.prepend(icon('LoaderCircle'));a.append(wait);return a
  }
  if(m.error)a.append(el('div','error',m.error))
  if(m.content)actions.append(btn('Copy','复制',()=>copy(m.content)))
  if(user)actions.append(btn('Pencil','放入输入框',()=>{if(!controller){$('text').value=m.content;size();$('text').focus()}}))
  if(!user&&active.messages.at(-1)===m){
    actions.append(btn('RefreshCw','重新生成',()=>send(true)))
  }
  if(m.speed)actions.append(el('span','',m.count+' tokens  ·  '+m.speed+' tokens/s'))
  if(m.stopped)actions.append(el('span','','已停止'))
  if(m.limit)actions.append(el('span','','已达到生成上限'))
  a.append(actions)
  return a
}
const feed=$('scroll')
const atBottom=()=>feed.scrollHeight-feed.scrollTop-feed.clientHeight<80
const end=()=>{feed.scrollTop=feed.scrollHeight;$('bottom').hidden=true}
feed.onscroll=()=>$('bottom').hidden=atBottom()||!active
$('bottom').onclick=end
function renderChat(){
  $('welcome').hidden=!!active;$('messages').hidden=!active
  $('messages').replaceChildren(...(active?.messages.map(m=>renderMessage(m))||[]))
  usage();end()
}
function size(){
  const input=$('text')
  input.style.height='auto';input.style.height=input.scrollHeight+'px'
  renderStatus()
}
$('text').oninput=size
$('text').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
    e.preventDefault();if(!controller)send()
  }
}
for(const b of all('.ideas button'))b.onclick=()=>{
  $('text').value=b.dataset.prompt;size();$('text').focus()
}
$('send').onclick=()=>controller?controller.abort():send()
async function send(retry=false){
  if(controller||busy)return
  if(!current())return toast(state.online?'请选择本地模型。':'请先启动 Ollama。')
  const text=$('text').value.trim()
  if(!retry&&!text)return
  if(!active)active={id:crypto.randomUUID(),messages:[],title:text.slice(0,40),time:Date.now()}
  if(retry)active.messages.pop()
  else{
    active.messages.push({role:'user',content:text})
    $('text').value='';size()
  }
  const messages=active.messages.filter(m=>m.content).map(({role,content})=>({role,content}))
  active.model=selected
  const m={role:'assistant',model:selected,content:'',thinking:''}
  controller=new AbortController()
  renderStatus();renderChat()
  active.messages.push(m);storeChat(active)
  const a=renderMessage(m,true);$('messages').append(a)
  const details=a.querySelector('details'),wait=a.querySelector('.pending'),body=a.querySelector('.body')
  end();$('text').focus()
  let paintTimer,done=false
  function paintMessage(){
    paintTimer=null
    const stick=atBottom()
    wait.hidden=!!(m.thinking||m.content)
    details.hidden=!m.thinking;details.querySelector('p').textContent=m.thinking
    if(m.content){
      details.querySelector('summary').textContent='思考过程'
      markdown(body,m.content,false)
    }
    if(stick)end()
  }
  function processLine(line){
    if(!line.trim())return
    const part=JSON.parse(line)
    if(part.error)throw Error(part.error)
    m.content+=part.message?.content||''
    m.thinking+=part.message?.thinking||''
    if(!paintTimer)paintTimer=setTimeout(paintMessage,55)
    if(part.done){
      done=true;m.tokens=(part.prompt_eval_count||0)+(part.eval_count||0)
      m.count=part.eval_count;m.limit=part.done_reason==='length'
      if(m.count&&part.eval_duration)m.speed=(m.count*1e9/part.eval_duration).toFixed(1)
    }
  }
  try{
    const r=await api('chat',{...args(),messages},controller.signal)
    const reader=r.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer=''
    while(true){
      const chunk=await reader.read()
      if(chunk.done)break
      const lines=(buffer+chunk.value).split('\n')
      buffer=lines.pop()
      for(const line of lines)processLine(line)
    }
    processLine(buffer)
    if(!done)throw Error('生成意外中断，可以重新生成。')
    if(!m.content&&!m.thinking)throw Error('模型没有返回内容。')
  }catch(e){
    if(controller.signal.aborted)m.stopped=true
    else m.error=e.message
  }finally{
    clearTimeout(paintTimer)
    const stick=atBottom()
    const opened=details.open
    controller=null
    const result=renderMessage(m)
    result.querySelector('details').open=opened
    a.replaceWith(result)
    storeChat(active);renderStatus()
    if(stick)end()
    $('acc').textContent=m.error||'生成已结束'
    refresh()
  }
}
setProfile()
renderHistory()
database().catch(()=>{db=null;history=local('history',[]);renderHistory()})
await measure()
await refresh()
setInterval(()=>{if(!document.hidden)measure()},1000)
setInterval(()=>{if(!document.hidden&&!busy)refresh()},3500)
document.onvisibilitychange=()=>{if(!document.hidden){measure();refresh()}}

