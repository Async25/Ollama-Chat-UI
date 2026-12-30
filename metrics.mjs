import {fileURLToPath} from 'node:url'
import os from 'node:os'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'

function times() {
  let total = 0, idle = 0
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle
    total += Object.values(cpu.times).reduce((a,b)=>a+b,0)
  }
  return {total,idle}
}

export function monitor(fallback=false) {
  const cpuName = os.cpus()[0]?.model, ram = os.totalmem()
  let previous = times(), gpu, lastRead = 0, processGPU, lastGPU = 0, retry = 0
  const samples = []
  function startGPU(){
    const child = fallback ? spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./gpu.ps1',import.meta.url)),String(process.pid)],{windowsHide:true,stdio:['ignore','pipe','ignore']}) : spawn('nvidia-smi.exe', [
      '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw',
      '--id=0','--format=csv,noheader,nounits'
    ], {windowsHide:true,stdio:['ignore','pipe','ignore']})
    processGPU = child
    child.on('error',()=>{})
    child.on('close',(code)=>{
      if(processGPU === child) processGPU = null
      if (code && lastRead>Date.now()-12000) {
        if(fallback)retry=Date.now()+60000
        fallback=true
      } else if(fallback && code===0)retry=Date.now()+60000
    })
    createInterface({input:child.stdout}).on('line',line=>{
      if (fallback) {
        try{gpu=JSON.parse(line);lastGPU=Date.now()}catch{}
        return
      }
      const [name,pct,used,total,temp,power] = line.split(/,\s*/)
      if (!total) return
      gpu = {name, pct:+pct, used:+used, total:+total, temp:+temp, power:+power}
      lastGPU = Date.now()
    })
  }
  function sample(){
    const now = Date.now()
    if (now-lastRead > 12000) {
      processGPU?.kill()
      samples.length=0
      return
    }
    if (!processGPU && now >= retry) startGPU()
    const t = times(), delta = t.total-previous.total
    if (delta>0) {
      const cpu = Math.min(100,Math.max(0,Math.round(100*(1-(t.idle-previous.idle)/delta))))
      samples.push({time:now,cpu,used:ram-os.freemem(),gpu:now-lastGPU<4000?gpu:null})
      if(samples.length>60) samples.shift()
    }
    previous=t
  }
  const timer = setInterval(sample,1000)
  timer.unref()
  return {
    read(){
      lastRead = Date.now()
      if(!samples.length) sample()
      return {cpuName,ram,samples}
    },
    close(){clearInterval(timer);processGPU?.kill()}
  }
}

