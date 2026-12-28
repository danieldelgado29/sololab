export const MAX_BANDS=12;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const number=(v,d,a,b)=>clamp(Number.isFinite(Number(v))?Number(v):d,a,b);
export function normalizeEq(e={}){
 const filter=(f,d)=>({on:f?.on===true,freq:number(f?.freq,d,20,20000)});
 return {bypass:e?.bypass===true,hp:filter(e?.hp,80),lp:filter(e?.lp,8000),
  bands:(Array.isArray(e?.bands)?e.bands:[]).slice(0,MAX_BANDS).map((b,i)=>({id:String(b?.id??i),freq:number(b?.freq,1000,20,20000),gain:number(b?.gain,0,-18,18),q:number(b?.q,1,.1,18)}))};
}
export function eqSpecs(eq){
 const neutral={type:'peaking',freq:1000,gain:0,q:1};
 const cut=(f,type)=>f.on&&!eq.bypass?{type,freq:f.freq,gain:0,q:-3.0103}:neutral;
 return [cut(eq.hp,'highpass'),...Array.from({length:MAX_BANDS},(_,i)=>eq.bands[i]&&!eq.bypass?{type:'peaking',...eq.bands[i]}:neutral),cut(eq.lp,'lowpass')];
}
export function createEqChain(ctx){
 const filters=Array.from({length:MAX_BANDS+2},()=>ctx.createBiquadFilter());
 filters.forEach((f,i)=>{if(i)filters[i-1].connect(f);});
 const previous=[];
 return {input:filters[0],output:filters.at(-1),filters,
  update(eq,smooth=true){eqSpecs(eq).forEach((s,i)=>{
    const f=filters[i],t=ctx.currentTime,old=previous[i],freq=Math.min(s.freq,ctx.sampleRate*.49);
    const typeChanged=!old||old.type!==s.type,force=!smooth||typeChanged;
    if(f.type!==s.type)f.type=s.type;
    for(const [param,x,prev] of [[f.frequency,freq,old?.freq],[f.gain,s.gain,old?.gain],[f.Q,s.q,old?.q]]){
      if(!force&&x===prev)continue;
      param.cancelScheduledValues(t);if(smooth)param.setTargetAtTime(x,t,.012);else param.value=x;
    }
    previous[i]={type:s.type,freq,gain:s.gain,q:s.q};
  });}};
}
// Desktop: six stereo stems in one discrete 12-channel WAV and a single media
// clock. Safari fallback: six standard stereo elements synchronized to the main.
export class PracticeAudio {
 constructor(media,partners){this.media=media;this.partners=partners;this.kind='original';this.eq=normalizeEq();this.settings=[];}
 configure(kind,eq,settings=[]){this.kind=kind;this.eq=normalizeEq(eq);this.settings=settings.map(s=>({...s}));if(this.ctx)this.route();}
 init(){
  if(this.ctx)return;
  const C=globalThis.AudioContext||globalThis.webkitAudioContext;
  this.ctx=new C();this.sources=[this.media,...this.partners].map(el=>this.ctx.createMediaElementSource(el));
  this.split=null;
  this.stereo=Array.from({length:6},()=>this.ctx.createChannelMerger(2));
  this.gains=Array.from({length:6},()=>this.ctx.createGain());
  this.chain=createEqChain(this.ctx);this.route();
 }
 route(){
  for(const node of [...this.sources,this.split,...this.stereo,...this.gains,this.chain.output])node?.disconnect();
  const dest=this.ctx.destination;
  if(this.kind==='original')this.sources[0].connect(dest);
  else{
   if(this.kind==='multi'){this.split??=this.ctx.createChannelSplitter(12);this.sources[0].connect(this.split);}
   for(let k=0;k<6;k++){
    let source=this.sources[k];
    if(this.kind==='multi'){
      this.split.connect(this.stereo[k],k*2,0);this.split.connect(this.stereo[k],k*2+1,1);source=this.stereo[k];
    }
    if(k===4){source.connect(this.chain.input);this.chain.output.connect(this.gains[k]);}
    else source.connect(this.gains[k]);
    this.gains[k].connect(dest);
   }
  }
  this.chain.update(this.eq,false);this.updateMix(this.settings,false);
 }
 updateMix(settings,smooth=true){
  this.settings=settings.map(s=>({...s}));
  if(!this.gains||this.kind==='original')return;
  const solo=settings.some(s=>s.solo),t=this.ctx.currentTime;
  this.gains.forEach((g,i)=>{
   const s=settings[i],v=s&&!s.mute&&(!solo||s.solo)?s.gain:0;
   g.gain.cancelScheduledValues(t);if(smooth)g.gain.setTargetAtTime(v,t,.008);else g.gain.value=v;
  });
 }
 update(eq){this.eq=normalizeEq(eq);if(this.chain)this.chain.update(this.eq);}
 unlock(){if(this.kind!=='original'||this.ctx){this.init();return this.ctx.resume();}return Promise.resolve();}
}
export async function renderEqualized(guitar,backing,eq,rate){
 if(eq.bypass||(!eq.hp.on&&!eq.lp.on&&!eq.bands.some(b=>b.gain)))return guitar.map((ch,c)=>ch.map((x,i)=>x+backing[c][i]));
 const C=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 const ctx=new C(2,guitar[0].length,rate),chain=createEqChain(ctx);
 chain.update(eq,false);chain.output.connect(ctx.destination);
 for(const [bus,dest] of [[guitar,chain.input],[backing,ctx.destination]]){
   const buffer=ctx.createBuffer(2,bus[0].length,rate);bus.forEach((ch,c)=>buffer.copyToChannel(ch,c));
   const src=ctx.createBufferSource();src.buffer=buffer;src.connect(dest);src.start();
 }
 const out=await ctx.startRendering();return [out.getChannelData(0),out.getChannelData(1)];
}

// The display is pure arithmetic. Never allocate an AudioContext or change
// the live graph merely to plot a filter. RBJ digital biquad transfer functions,
// including Web Audio's dB resonance convention for HP/LP.
export function eqResponseDb(eq,frequencies,sampleRate=44100){
 const result=new Float64Array(frequencies.length);
 if(eq.bypass)return result;
 const active=eqSpecs(eq).filter(s=>s.type!=='peaking'||s.gain!==0);
 if(!active.length)return result;
 const trig=Array.from(frequencies,f=>{const w=2*Math.PI*Math.min(f,sampleRate*.49)/sampleRate;return [Math.cos(w),Math.sin(w),Math.cos(2*w),Math.sin(2*w)];});
 for(const s of active){
  const w0=2*Math.PI*Math.min(s.freq,sampleRate*.49)/sampleRate,c=Math.cos(w0);
  let a0,a1=-2*c,a2,b0,b1,b2;
  if(s.type==='peaking'){
   const A=10**(s.gain/40),alpha=Math.sin(w0)/(2*s.q);
   a0=1+alpha/A;a2=1-alpha/A;b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;
  }else{
   const alpha=Math.sin(w0)/(2*10**(s.q/20));a0=1+alpha;a2=1-alpha;
   if(s.type==='highpass'){b0=b2=(1+c)/2;b1=-(1+c);}
   else{b0=b2=(1-c)/2;b1=1-c;}
  }
  for(let i=0;i<trig.length;i++){
   const [cw,sw,c2,s2]=trig[i],nr=b0+b1*cw+b2*c2,ni=b1*sw+b2*s2,dr=a0+a1*cw+a2*c2,di=a1*sw+a2*s2;
   result[i]+=10*Math.log10(Math.max(1e-18,(nr*nr+ni*ni)/Math.max(1e-30,dr*dr+di*di)));
  }
 }
 return result;
}

// Accessible numerical controls plus draggable nodes on a logarithmic EQ graph.
export class EqEditor{
 constructor(root,onChange){
  this.root=root;this.onChange=onChange;this.canvas=root.querySelector('canvas');this.ctx=this.canvas.getContext('2d');
  this.by=id=>root.querySelector('#'+id);this.selected=null;this.eq=normalizeEq();this.frame=0;this.graphKey='';this.sampleRateForGraph=44100;
  this.by('eqHp').onclick=()=>this.toggle('hp');this.by('eqLp').onclick=()=>this.toggle('lp');
  this.by('eqBypass').onclick=()=>{this.eq.bypass=!this.eq.bypass;this.change();};
  this.by('eqReset').onclick=()=>{this.eq=normalizeEq();this.selected=null;this.change();};
  this.by('eqAdd').onclick=()=>{this.add(1000,0);this.change();};
  this.by('eqRemove').onclick=()=>{if(this.selected==='hp'||this.selected==='lp')this.eq[this.selected].on=false;else this.eq.bands=this.eq.bands.filter(b=>b.id!==this.selected);this.selected=null;this.change();};
  for(const [id,key] of [['eqFreq','freq'],['eqGain','gain'],['eqQ','q']]){
   this.by(id).oninput=()=>{const b=this.node();if(!b||this.by(id).value==='')return;
    const value=Number(this.by(id).value);if(!Number.isFinite(value))return;
    b[key]=clamp(value,key==='freq'?20:key==='gain'?-18:.1,key==='freq'?20000:key==='gain'?18:18);this.change(false);};
   this.by(id).onchange=()=>this.draw();
  }
  this.canvas.addEventListener('pointerdown',e=>this.down(e));
  this.canvas.addEventListener('pointermove',e=>this.move(e));
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])this.canvas.addEventListener(ev,()=>{this.drag=null;});
  new ResizeObserver(()=>this.scheduleGraph()).observe(this.canvas);
 }
 set(eq){this.eq=normalizeEq(eq);this.selected=null;this.draw();}
 setSampleRate(rate){if(Number.isFinite(rate)&&rate>=44100&&rate!==this.sampleRateForGraph){this.sampleRateForGraph=rate;this.scheduleGraph();}}
 scheduleGraph(){if(this.root.hidden||this.frame)return;this.frame=requestAnimationFrame(()=>{this.frame=0;this.drawGraph();});}
 node(){return this.selected==='hp'||this.selected==='lp'?this.eq[this.selected]:this.eq.bands.find(b=>b.id===this.selected);}
 toggle(type){this.eq[type].on=!this.eq[type].on;this.selected=this.eq[type].on?type:null;this.change();}
 add(freq,gain){if(this.eq.bands.length>=MAX_BANDS)return;const id=crypto.randomUUID?.()||('b'+Date.now()+Math.random());this.eq.bands.push({id,freq,gain,q:1});this.selected=id;}
 change(fields=true){this.onChange(normalizeEq(this.eq));this.draw(fields);}
 geometry(){const {width:w,height:h}=this.canvas.getBoundingClientRect();return {w,h,left:32,right:w-11,top:12,bottom:h-25};}
 x(f,g){return g.left+Math.log(f/20)/Math.log(1000)*(g.right-g.left);}
 y(db,g){return g.top+(18-db)/36*(g.bottom-g.top);}
 pos(e){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 points(g){return [...(this.eq.hp.on?[{id:'hp',freq:this.eq.hp.freq,gain:-3}]:[]),...this.eq.bands,...(this.eq.lp.on?[{id:'lp',freq:this.eq.lp.freq,gain:-3}]:[])].map(b=>({...b,x:this.x(b.freq,g),y:this.y(b.gain,g)}));}
 down(e){
  if(this.root.dataset.loading==='true')return;
  if(e.button!==0)return;const g=this.geometry(),p=this.pos(e);if(p.x<g.left||p.x>g.right||p.y<g.top||p.y>g.bottom)return;
  e.preventDefault();const near=this.points(g).map(b=>({...b,d:Math.hypot(b.x-p.x,b.y-p.y)})).sort((a,b)=>a.d-b.d)[0];
  if(near&&near.d<24)this.selected=near.id;
  else {if(this.eq.bands.length>=MAX_BANDS)return;this.add(Math.round(20*1000**clamp((p.x-g.left)/(g.right-g.left),0,1)),Math.round((18-36*(p.y-g.top)/(g.bottom-g.top))*10)/10);}
  this.drag=e.pointerId;this.canvas.setPointerCapture(e.pointerId);this.change();
 }
 move(e){if(this.drag!==e.pointerId)return;const g=this.geometry(),p=this.pos(e),b=this.node();if(!b)return;
  b.freq=Math.round(20*1000**clamp((p.x-g.left)/(g.right-g.left),0,1));
  if(this.selected!=='hp'&&this.selected!=='lp')b.gain=Math.round(clamp(18-36*(p.y-g.top)/(g.bottom-g.top),-18,18)*10)/10;
  this.change();
 }
 draw(fields=true){
  const eq=this.eq,b=this.node(),cut=this.selected==='hp'||this.selected==='lp';
  for(const [id,on] of [['eqHp',eq.hp.on],['eqLp',eq.lp.on],['eqBypass',eq.bypass]])this.by(id).setAttribute('aria-pressed',String(on));
  this.by('eqAdd').disabled=this.root.dataset.loading==='true'||eq.bands.length>=MAX_BANDS;
  this.by('eqRemove').disabled=this.root.dataset.loading==='true'||!b;
  if(fields){
   this.by('eqSelected').textContent=b?cut?(this.selected==='hp'?'Pasa-altos · 12 dB/oct':'Pasa-bajos · 12 dB/oct'):'Banda '+(eq.bands.indexOf(b)+1):'Selecciona o agrega un nodo';
   for(const [id,key,off] of [['eqFreq','freq',false],['eqGain','gain',cut],['eqQ','q',cut]]){
    const el=this.by(id);el.disabled=!b||off||this.root.dataset.loading==='true';el.value=b&&!off?String(Math.round(b[key]*100)/100):'';
   }
  }
  this.scheduleGraph();
 }
 drawGraph(){
  if(this.root.hidden)return;
  const eq=this.eq,g=this.geometry(),{w,h}=g;if(w<10||h<10)return;
  const dpr=Math.min(devicePixelRatio||1,2),width=Math.round(w*dpr),height=Math.round(h*dpr);
  const key=JSON.stringify([width,height,dpr,this.sampleRateForGraph,eq,this.selected]);
  if(key===this.graphKey)return;
  this.graphKey=key;
  if(this.canvas.width!==width)this.canvas.width=width;
  if(this.canvas.height!==height)this.canvas.height=height;
  const c=this.ctx;c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle='#121619';c.fillRect(0,0,w,h);
  c.font='10px system-ui';c.lineWidth=1;c.fillStyle='#91979e';c.textBaseline='middle';
  for(const db of [-18,-12,-6,0,6,12,18]){const y=this.y(db,g);c.strokeStyle=db===0?'#677079':'#2a3035';c.beginPath();c.moveTo(g.left,y);c.lineTo(g.right,y);c.stroke();c.textAlign='right';c.fillText(db>0?'+'+db:db,g.left-5,y);}
  const ticks=[20,50,100,200,500,1000,2000,5000,10000,20000];c.textBaseline='top';
  for(const f of ticks){const x=this.x(f,g);c.strokeStyle='#2a3035';c.beginPath();c.moveTo(x,g.top);c.lineTo(x,g.bottom);c.stroke();if(w>380||[20,100,500,1000,5000,20000].includes(f)){c.textAlign=f===20000?'right':f===20?'left':'center';c.fillText(f>=1000?f/1000+'k':f,x,g.bottom+7);}}
  // Sample the mathematical response once per dirty animation frame.
  const n=Math.max(2,Math.min(256,Math.floor(g.right-g.left))),f=Float64Array.from({length:n},(_,i)=>20*1000**(i/(n-1)));
  const db=eqResponseDb(eq,f,this.sampleRateForGraph);
  c.save();c.beginPath();c.rect(g.left,g.top,g.right-g.left,g.bottom-g.top);c.clip();
  c.beginPath();for(let i=0;i<n;i++){const x=g.left+(g.right-g.left)*i/(n-1),y=this.y(db[i],g);i?c.lineTo(x,y):c.moveTo(x,y);}c.strokeStyle=eq.bypass?'#9ba1a6':'#ffc260';c.lineWidth=2;c.stroke();
  for(const p of this.points(g)){c.beginPath();c.arc(p.x,p.y,this.selected===p.id?8:6,0,Math.PI*2);c.fillStyle=eq.bypass?'#6d747b':p.id==='hp'||p.id==='lp'?'#8cd7c9':'#f2ac35';c.fill();c.strokeStyle=this.selected===p.id?'#fff':'#101418';c.lineWidth=2;c.stroke();}
  c.restore();
 }
}
