// Two translucent ribbons. Each contour is traced independently at display resolution.
export function paint(canvas){
  const ctx=canvas.getContext('2d')
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const ratio=Math.min(3,window.devicePixelRatio||1)
    canvas.width=w*ratio;canvas.height=h*ratio
    ctx.scale(ratio,ratio)
    const scale=Math.min(w/700,h/210,1.25), span=Math.min(w,970)
    ctx.translate((w-span)/2,0)
    const gradient=stops=>{
      const g=ctx.createLinearGradient(0,0,span,0)
      stops.forEach(([x,c])=>g.addColorStop(x,c))
      return g
    }
    const mint=gradient([[0,'#5d98ff00'],[.16,'#50a7f1aa'],[.39,'#42f0e7'],[.56,'#83ffce'],[.77,'#43ebc9bb'],[1,'#54e4ef00']])
    const blue=gradient([[0,'#4472ff00'],[.2,'#7193ff88'],[.48,'#418dff'],[.65,'#65caff'],[.86,'#42e2ff77'],[1,'#88f5ee00']])
    ctx.globalCompositeOperation='lighter'
    let seed=724
    const rand=()=> (seed=(seed*16807)%2147483647)/2147483647
    for(let j=0;j<135;j++){
      const x=rand(),y=rand(),a=Math.sin(Math.PI*x)**2*Math.sin(Math.PI*y)
      ctx.globalAlpha=a*rand()*.85
      ctx.fillStyle=j%2?'#87fff1':'#68c6ff'
      ctx.beginPath();ctx.arc(span*x,h*y,rand()*.95+.22,0,Math.PI*2);ctx.fill()
    }
    for(const layer of [0,1]){
      const n=layer?54:44
      ctx.strokeStyle=layer?mint:blue
      for(let j=0;j<=n;j++){
        const v=j/n
        ctx.lineWidth=(j===0||j===n)?1.05:.72
        ctx.globalAlpha=(j===0||j===n)?.57:(.16+.29*Math.pow(Math.abs(v-.48)*2,1.8))
        ctx.beginPath()
        for(let i=0;i<=650;i++){
          const x=i/650, z=x-.5
          const envelope=Math.exp(-z*z*14)
          const y=layer?
            (58*Math.sin(12.5*z+2.85-2.5*v)+25*Math.sin(21*z-1.1*v-1.3)-13+30*(v-.5)):
            (65*Math.sin(12*z+.6-2.2*v)+19*Math.sin(20*z-2.6*v+2.1)+7-25*(v-.5))
          ctx.lineTo(x*span,h*.54+scale*(envelope*y+11*Math.sin(17*z+v*2+layer*3)))
        }
        ctx.stroke()
      }
    }
  }
  new ResizeObserver(draw).observe(canvas)
  draw()
}
