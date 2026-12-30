// Rough resource guardrails only. Ollama determines actual placement and memory use.
export function pickModel(models,running,selected,ramGB) {
  const installed=name=>models.some(m=>m.name===name)
  if(installed(selected))return selected
  const ready=running.find(m=>installed(m.name))
  if(ready)return ready.name
  if(!models.length)return ''
  if(!ramGB)return models[0].name
  const budget=ramGB*0.65*1073741824
  return (models.find(m=>m.size<=budget)||
          models.reduce((a,b)=>a.size<b.size?a:b)).name
}
export function limit(model){
  const n=Number(model?.details?.context_length)
  return n>0?Math.min(n,524288):524288
}
export function contextDefault(model,ramGB){
  const sizeGB=(model?.size||0)/1073741824
  const n=ramGB&&ramGB<7?2048:ramGB&&(ramGB<11||sizeGB>ramGB*.5)?4096:8192
  return Math.min(limit(model),n)
}
