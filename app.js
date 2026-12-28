import {getRecord,listRecords,putTrack,deleteTrack,saveSeparatedProject,deleteSeparatedProject,saveProjectPrefs} from './storage.mjs?v=1.07';
import {STEMS,LABELS,SAMPLE_RATE,LIMIT,encodeWave,splitMix,prepareLiveStems,encodeStemChannels,waveformPeaks} from './stems-core.mjs?v=1.07';
import {normalizeEq,PracticeAudio,EqEditor,renderEqualized} from './eq.mjs?v=1.07';
import {MobilePracticeAudio} from './mobile-audio.mjs?v=1.07';
import WaveSurfer from './vendor/wavesurfer.esm.js';
import RegionsPlugin from './vendor/regions.esm.js';

const $ = id => document.getElementById(id);
const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id,el]));
const controls = ['saveBtn','zoomOut','zoomIn','zoom','fitBtn','setA','setB','aInput','bInput','aMinus','aPlus','bMinus','bPlus','loopToggle','clearLoop','saveMarker','backToA','back5','play','forward5','stop','speedMinus','speedPlus','speed','speedChoice','pitchToggle'];
const nativeAudio = new Audio();let audio=nativeAudio;
audio.preload = 'metadata';
audio.preservesPitch = true;
if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;

const partners=Array.from({length:5},()=>{const el=new Audio();el.preload='auto';el.preservesPitch=true;return el;});
const nativePractice=new PracticeAudio(nativeAudio,partners);let practiceAudio=nativePractice;
let partnerURLs=[];
const ua=navigator.userAgent;
const mobileDevice=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const preferMulti=!mobileDevice&&/Chrome|Chromium|Firefox|Edg\//.test(ua);
const pausePartners=()=>partners.forEach(el=>el.pause());
function releaseBacking(){
  for(const el of partners){el.pause();el.removeAttribute('src');el.load();}
  partnerURLs.forEach(URL.revokeObjectURL);partnerURLs=[];
}
function switchTransport(nextMedia,nextEngine){
  if(audio===nextMedia)return;
  const old=practiceAudio;
  audio=nextMedia;practiceAudio=nextEngine;
  ws.setMediaElement(audio);bindAudioEvents(audio);
  if(old.kind==='worklet')old.dispose();
}
function configurePractice(mix,mode){
  releaseBacking();
  if(mix.kind==='worklet'){switchTransport(mix.engine.clock,mix.engine);return;}
  switchTransport(nativeAudio,nativePractice);
  practiceAudio.configure(mix.kind,mode.eq,mode.settings);
  if(mix.kind==='stereo')mix.files.slice(1).forEach((file,i)=>{const url=URL.createObjectURL(file);partnerURLs.push(url);partners[i].src=url;partners[i].load();});
}
function configureOriginal(){releaseBacking();switchTransport(nativeAudio,nativePractice);practiceAudio.configure('original',normalizeEq());}
function alignBacking(force=true){
  if(practiceAudio.kind!=='stereo')return;
  for(const el of partners){
    if(!force&&(el.seeking||el.paused||el.readyState<2||Math.abs(audio.currentTime-el.currentTime)<.055))continue;
    try{el.currentTime=audio.currentTime;el.playbackRate=audio.playbackRate;el.preservesPitch=audio.preservesPitch;if('webkitPreservesPitch' in el)el.webkitPreservesPitch=audio.preservesPitch;}catch{}
  }
}
function correctBacking(){if(practiceAudio.kind==='stereo'&&!audio.paused&&!audio.seeking)alignBacking(false);}
function waitMetadata(media){
  if(media.error)return Promise.reject(media.error);
  if(media.readyState>=1)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const clean=()=>{clearTimeout(timer);media.removeEventListener('loadedmetadata',ok);media.removeEventListener('error',bad);};
    const ok=()=>{clean();resolve();},bad=()=>{clean();reject(media.error||Error('Formato de audio no compatible'));};
    const timer=setTimeout(bad,8000);media.addEventListener('loadedmetadata',ok,{once:true});media.addEventListener('error',bad,{once:true});
  });
}
async function loadPracticeMix(mix){await ws.loadBlob(mix.file,mix.peaks,mix.duration);await Promise.all([waitMetadata(audio),...(mix.kind==='stereo'?partners.map(waitMetadata):[])]);}
const ws = WaveSurfer.create({
  container:'#waveform', media:audio, height: 'auto',
  waveColor:'#969ba2', progressColor:'#f6b348', cursorColor:'#fff',
  cursorWidth:1, splitChannels:[{waveColor:'#969ba2',progressColor:'#f6b348'},{waveColor:'#969ba2',progressColor:'#f6b348'}],
  normalize:true, autoScroll:true, autoCenter:true, hideScrollbar:false,
  sampleRate:22050, interact:true,
});
const regions = ws.registerPlugin(RegionsPlugin.create());

const state = {file:null,key:null,duration:0,a:0,b:0,loop:false,cycleDefined:false,rate:100,pitch:true,markerId:null,markers:[],region:null,saved:false,loading:false,loadId:0,raf:0};
let loopSeeking = false, lastLoopTrigger=0,loopDeferred=false;
let stemJob=null,stemMode=null,stemRestoreSeq=0;
const LAST_STEM='sololab:last-separation-v1';
let zoomLevel=0, cycleGesture=null, pinchGesture=null, desktopGesture=null, pinchFrame=0, pinchPending=null, suppressWaveClickUntil=0;
let visible={start:0,end:0,width:0,total:0}, viewportFrame=0;
const presets = [...document.querySelectorAll('[data-rate]')];
const clamp = (n,min,max)=>Math.max(min,Math.min(max,n));
const sec = n=>Math.round(n*1000)/1000;
function format(n){
  if (!Number.isFinite(n)) n=0;
  const ms = Math.round(Math.max(0,n)*1000);
  const mins = Math.floor(ms/60000);
  return String(mins).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
function parseTime(text){
  const parts = String(text).trim().replace(',','.').split(':');
  if(parts.length<1||parts.length>3||parts.some(x=>!/^[0-9]+(?:\.[0-9]+)?$/.test(x))) return NaN;
  return parts.reduce((acc,x)=>acc*60+Number(x),0);
}
function title(f){return f.name.replace(/\.[^.]+$/,'')||f.name;}
function keyFor(f){return [f.name,f.size,f.lastModified||0].join('|');}
function bytes(n){return n<1024*1024 ? (n/1024).toFixed(0)+' KB' : (n/(1024*1024)).toFixed(1)+' MB';}
function status(msg){ui.status.textContent=msg;}
function enable(on){controls.forEach(id=>ui[id].disabled=!on);presets.forEach(el=>el.disabled=!on);ui.cycleLane.setAttribute('aria-disabled',String(!on));if(stemMode)ui.saveBtn.disabled=true;updateStemUI();}
function setSwitch(el,value){el.setAttribute('aria-checked',String(!!value));}
function updatePlayUI(){const p=!audio.paused&&!audio.ended;ui.playIcon.toggleAttribute("hidden",p);ui.stopIcon.toggleAttribute("hidden",!p);ui.play.setAttribute('aria-label',p?'Detener':'Reproducir');ui.eqPlay.textContent=p?'■ Stop':'▶ Play';ui.eqPlay.setAttribute('aria-label',p?'Detener reproducción':'Reproducir fragmento');}
function updateTime(){ui.timeNow.textContent=format(audio.currentTime);ui.timeTotal.textContent=format(state.duration);renderCycleCursor();}
function readLocal(key,fallback){try {return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function saveLocal(key,v){try{localStorage.setItem(key,JSON.stringify(v));}catch{status('No hay espacio para guardar preferencias.');}}
function sessionKey(){return 'sololab:session:'+state.key;}
function remember(){
  if(stemMode){if(stemMode.active&&!state.loading)rememberStemMode();return;}
  if(!state.key)return;
  saveLocal(sessionKey(),{a:state.a,b:state.b,rate:state.rate,pitch:state.pitch,loop:state.loop,cycleDefined:state.cycleDefined,markers:state.markers});
}
function setRate(rate,rememberIt=true){
  state.rate=clamp(Math.round((Number(rate)||100)/5)*5,25,150);
  try{ws.setPlaybackRate(state.rate/100,state.pitch);audio.preservesPitch=state.pitch;if('webkitPreservesPitch' in audio)audio.webkitPreservesPitch=state.pitch;if(practiceAudio.kind==='stereo')for(const el of partners){el.playbackRate=audio.playbackRate;el.preservesPitch=state.pitch;if('webkitPreservesPitch' in el)el.webkitPreservesPitch=state.pitch;}}catch{status('Este dispositivo no admite esa velocidad.');}
  ui.speed.value=state.rate;ui.speedChoice.value=String(state.rate);
  ui.speedValue.textContent=state.rate;
  presets.forEach(b=>b.classList.toggle('active',Number(b.dataset.rate)===state.rate));
  renderLoopDuration();
  if(rememberIt)remember();
}
function setPitch(pitch){state.pitch=!!pitch;setSwitch(ui.pitchToggle,state.pitch);ui.pitchToggle.previousElementSibling?.querySelector('.pitch-indicator')?.style.setProperty('color',state.pitch?'#6fc894':'#7e8187');setRate(state.rate);}
function setBounds(a,b,{activate=false,redraw=true,persist=true}={}){
  if(!state.duration)return;
  const minLen=Math.min(.1,state.duration);
  a=clamp(Number(a)||0,0,Math.max(0,state.duration-minLen));
  b=clamp(Number(b)||0,a+minLen,state.duration);
  if(b-a<minLen-.001)a=Math.max(0,b-minLen);
  state.a=sec(a);state.b=sec(b);
  if(activate){state.loop=true;state.cycleDefined=true;}
  if(redraw){
    const opts={start:state.a,end:state.b,color:state.loop?'rgba(242,172,53,.19)':state.cycleDefined?'rgba(145,148,155,.12)':'transparent',drag:false,resize:false};
    if(state.region&&!state.region.isRemoved)state.region.setOptions(opts);
    else state.region=regions.addRegion({...opts,id:'main-loop',minLength:minLen});
    if(state.region?.element)state.region.element.style.pointerEvents='none';
    ui.waveFrame.style.setProperty('--cycle-wave-border',state.loop?'#ffbb4cb0':state.cycleDefined?'#82868d90':'transparent');
  }
  renderBounds();
  if(!cycleGesture)syncLoopPolicy();
  if(persist)remember();
}
function renderBounds(){
  if(document.activeElement!==ui.aInput)ui.aInput.value=format(state.a);
  if(document.activeElement!==ui.bInput)ui.bInput.value=format(state.b);
  renderLoopDuration();
  setSwitch(ui.loopToggle,state.loop);
  renderCycleSelection();
  updateStemUI();
}
function renderLoopDuration(){
  const length=Math.max(0,state.b-state.a);
  ui.loopLength.textContent=state.duration?'Duración '+format(length):'Duración —';
  ui.loopRealTime.hidden=!state.duration||!state.loop||state.rate===100;
  ui.loopRealTime.textContent='A '+state.rate+'%: '+format(length/(state.rate/100));
}
function changeA(value){if(!state.duration)return;const a=clamp(value,0,Math.max(0,state.duration-.1));let b=state.b;if(b<a+.1)b=Math.min(state.duration,a+Math.max(.1,state.b-state.a));state.markerId=null;setBounds(a,b,{activate:true});renderMarkers();}
function changeB(value){if(!state.duration)return;const b=clamp(value,Math.min(.1,state.duration),state.duration);let a=state.a;if(b<a+.1)a=Math.max(0,b-Math.max(.1,state.b-state.a));state.markerId=null;setBounds(a,b,{activate:true});renderMarkers();}
function toggleLoop(force){state.loop=force??!state.loop;if(state.loop)state.cycleDefined=true;setBounds(state.a,state.b);}
function syncLoopPolicy(){
  loopDeferred=state.loop&&audio.currentTime>=state.b-.003;
  if(practiceAudio.kind==='worklet')practiceAudio.setLoop(state.a,state.b,state.loop&&!cycleGesture);
}
function seek(t){if(!state.duration)return;const target=clamp(Number(t)||0,0,state.duration);loopDeferred=state.loop&&target>=state.b-.003;ws.setTime(target);updateTime();}
function preparePlay(){if(state.loop&&(audio.currentTime<state.a-.02||audio.currentTime>=state.b-.01))seek(state.a);}
async function startPlayback(){
  // Unlock and start both media elements inside the same user gesture on Safari.
  const resumed=practiceAudio.unlock();
  eqEditor.setSampleRate(practiceAudio.ctx?.sampleRate);
  if(practiceAudio.kind==='stereo'){
    alignBacking();
    const started=partners.map(el=>el.play());
    try{await Promise.all([resumed,...started,ws.play()]);}catch(e){ws.pause();pausePartners();throw e;}
  }else await Promise.all([resumed,ws.play()]);
}
async function playStop(){
  if(!state.duration||state.loading)return;
  if(!audio.paused){ws.pause();return;}
  preparePlay();
  try{await startPlayback();}catch(e){status('No se pudo reproducir. Pulsa Abrir y vuelve a cargar el archivo.');}
}
function enforceLoop(){
  if(practiceAudio.kind==='worklet'||!state.loop||audio.paused||audio.seeking||!state.duration||loopSeeking||cycleGesture||loopDeferred)return;
  if(audio.currentTime>=state.b-.003){
    const now=performance.now();
    if(now-lastLoopTrigger<50)return;
    lastLoopTrigger=now;loopSeeking=true;seek(state.a);
    setTimeout(()=>{loopSeeking=false;},130);
  }
}
let lastDisplay=0;
function tick(){state.raf=0;const now=performance.now();if(now-lastDisplay>=30){lastDisplay=now;updateTime();}enforceLoop();correctBacking();if(!audio.paused)state.raf=requestAnimationFrame(tick);}
const boundMedia=new WeakSet();
function bindAudioEvents(media){
  if(boundMedia.has(media))return;boundMedia.add(media);
  const on=(type,fn)=>media.addEventListener(type,e=>{if(audio===media)fn(e);});
on('play',()=>{updatePlayUI();if(!state.raf)tick();});
on('pause',()=>{pausePartners();updatePlayUI();if(state.raf)cancelAnimationFrame(state.raf);state.raf=0;if(stemMode?.active&&!state.loading)rememberStemMode();});
on('timeupdate',()=>{updateTime();enforceLoop();});
on('seeking',()=>{loopDeferred=state.loop&&audio.currentTime>=state.b-.003;alignBacking();});
on('seeked',()=>{loopSeeking=false;updateTime();if(practiceAudio.kind==='stereo')alignBacking(false);});
on('waiting',()=>{if(practiceAudio.kind==='stereo')pausePartners();});
on('playing',()=>{if(practiceAudio.kind==='stereo'&&partners.some(el=>el.paused)&&!audio.paused){alignBacking();Promise.all(partners.filter(el=>el.paused).map(el=>el.play())).catch(()=>{ws.pause();status('Pulsa Play para reanudar todas las pistas.');});}});
on('ended',()=>{if(state.loop&&state.duration){seek(state.a);startPlayback().catch(()=>status('Pulsa reproducir para continuar.'));}else updatePlayUI();});
on('ratechange',()=>{if(state.duration&&!state.loading){const actual=Math.round(audio.playbackRate*100);if(actual!==state.rate)status('El navegador ajustó la velocidad efectiva a '+actual+'%.');}});
}
bindAudioEvents(nativeAudio);
ws.on('error',err=>{if(!state.loading)status('Error de audio: '+(err?.message||'formato no compatible'));});
ws.on('interaction',()=>updateTime());
ws.on('scroll',scheduleViewport);
ws.on('redrawcomplete',scheduleViewport);

// The cycle ruler uses exactly the same coordinate space as the scrollable waveform.
function getViewport(){
  if(!state.duration)return {start:0,end:0,width:0,total:0};
  const wrapper=ws.getWrapper(),width=ws.getWidth()||ui.waveFrame.clientWidth;
  const total=Math.max(width,wrapper?.scrollWidth||0,wrapper?.getBoundingClientRect().width||0);
  if(!width||!total)return {start:0,end:state.duration,width:ui.waveFrame.clientWidth,total:ui.waveFrame.clientWidth};
  const start=clamp(ws.getScroll()/total*state.duration,0,state.duration);
  return {start,end:Math.min(state.duration,start+width/total*state.duration),width,total};
}
function scheduleViewport(){
  if(!viewportFrame)viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;refreshViewport();});
}
function refreshViewport(){
  visible=getViewport();
  renderRuler();
  renderCycleSelection();
  renderCycleCursor();
}
function toPosition(t){
  const span=visible.end-visible.start;
  return span>0?(t-visible.start)/span:0;
}
function timeAt(e,view=visible,rect=ui.cycleLane.getBoundingClientRect()){
  const fraction=clamp((e.clientX-rect.left)/Math.max(1,rect.width),0,1);
  return clamp(view.start+fraction*(view.end-view.start),0,state.duration);
}
function chooseStep(span,width){
  const target=span/Math.max(2,Math.floor(width/63));
  if(!Number.isFinite(target)||target<=0)return 1;
  const base=10**Math.floor(Math.log10(target));
  return ([1,2,5,10].find(x=>x*base>=target)||10)*base;
}
function rulerLabel(t,step){
  const n=Math.max(0,t),m=Math.floor(n/60),s=n-m*60;
  return m+':'+(step<1?s.toFixed(step<.1?2:1).padStart(step<.1?5:4,'0'):String(Math.round(s)).padStart(2,'0'));
}
function renderRuler(){
  ui.cycleRuler.replaceChildren();
  const span=visible.end-visible.start;
  if(!state.duration||span<=0)return;
  const step=chooseStep(span,ui.cycleRuler.clientWidth);
  for(let n=Math.ceil((visible.start-.000001)/step),i=0;i<50;i++,n++){
    const t=n*step;
    if(t>visible.end+.000001)break;
    const x=toPosition(t);
    if(x<-.001||x>.97)continue;
    const tick=document.createElement('div');tick.className='ruler-tick';tick.style.left=clamp(x*100,0,100)+'%';
    const label=document.createElement('span');label.textContent=rulerLabel(t,step);tick.append(label);ui.cycleRuler.append(tick);
  }
}
function renderCycleSelection(){
  const hasView=state.duration>0&&visible.end>visible.start;
  const a=toPosition(state.a),b=toPosition(state.b);
  const left=clamp(a,0,1),right=clamp(b,0,1);
  const shown=hasView&&state.cycleDefined&&b>0&&a<1&&right>left;
  ui.cycleSelection.hidden=!shown;
  ui.cyclePlaceholder.hidden=shown;
  ui.cyclePlaceholder.textContent=state.cycleDefined?'Loop fuera de vista · desplaza la onda':'Arrastra aquí para crear un loop';
  if(!shown)return;
  const el=ui.cycleSelection;
  el.style.left=left*100+'%';el.style.width=(right-left)*100+'%';
  el.classList.toggle('inactive',!state.loop);
  const w=(right-left)*ui.cycleLane.clientWidth;
  ui.cycleLabel.hidden=w<47;
  ui.cycleStartHandle.hidden=a<0||w<8;
  ui.cycleEndHandle.hidden=b>1||w<8;
}
function renderCycleCursor(){
  const x=toPosition(audio.currentTime);
  const show=state.duration>0&&visible.end>visible.start&&x>=0&&x<=1;
  ui.cycleCursor.hidden=!show;
  if(show)ui.cycleCursor.style.left=(x*100)+'%';
}
function setZoom(level,{anchorTime=audio.currentTime,anchorX=.5}={}){
  if(!state.duration)return;
  const lv=clamp(Number(level)||0,0,5);
  zoomLevel=lv;ui.zoom.value=lv;const x=2**lv;
  const w=ws.getWidth()||ui.waveFrame.clientWidth;
  if(lv===0){ws.zoom(0);ws.setScroll(0);}
  else{
    ws.zoom(w/state.duration*x);
    const span=state.duration/x;
    ws.setScrollTime(clamp(anchorTime-anchorX*span,0,Math.max(0,state.duration-span)));
  }
  ui.zoomLabel.textContent=(Math.round(x*10)/10)+'×';
  refreshViewport();scheduleViewport();
}
function cycleMode(e){
  if(!state.cycleDefined||ui.cycleSelection.hidden)return 'new';
  const r=ui.cycleLane.getBoundingClientRect(), x=e.clientX-r.left;
  const a=toPosition(state.a)*r.width,b=toPosition(state.b)*r.width;
  const hit=17;
  const nearA=a>=0&&a<=r.width&&Math.abs(x-a)<=hit;
  const nearB=b>=0&&b<=r.width&&Math.abs(x-b)<=hit;
  if(nearA&&nearB)return Math.abs(x-a)<=Math.abs(x-b)?'start':'end';
  if(nearA)return 'start';if(nearB)return 'end';
  if(x>a&&x<b)return 'move';
  return 'new';
}
ui.cycleLane.addEventListener('pointerdown',e=>{
  if(!state.duration||state.loading||cycleGesture||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
  e.preventDefault();const rect=ui.cycleLane.getBoundingClientRect(); const view=getViewport();visible=view;
  cycleGesture={id:e.pointerId,mode:cycleMode(e),startX:e.clientX,startT:timeAt(e,view,rect),a:state.a,b:state.b,loop:state.loop,defined:state.cycleDefined,marker:state.markerId,view,rect,moved:false};
  ui.cycleLane.setPointerCapture(e.pointerId);ui.cycleLane.classList.add('dragging');
  if(practiceAudio.kind==='worklet')practiceAudio.setLoop(state.a,state.b,false);
});
ui.cycleLane.addEventListener('pointermove',e=>{
  const g=cycleGesture;if(!g||e.pointerId!==g.id)return;
  e.preventDefault();
  if(!g.moved&&Math.abs(e.clientX-g.startX)<3)return;
  g.moved=true;state.markerId=null;
  const t=timeAt(e,g.view,g.rect),delta=t-g.startT,min=Math.min(.1,state.duration);
  let a=g.a,b=g.b;
  if(g.mode==='new'){a=Math.min(g.startT,t);b=Math.max(g.startT,t);}
  else if(g.mode==='start')a=clamp(g.a+delta,0,g.b-min);
  else if(g.mode==='end')b=clamp(g.b+delta,g.a+min,state.duration);
  else{const len=g.b-g.a;a=clamp(g.a+delta,0,Math.max(0,state.duration-len));b=a+len;}
  setBounds(a,b,{activate:true,persist:false});
});
function endCycle(e,cancel=false){
  const g=cycleGesture;if(!g||e.pointerId!==g.id)return;
  cycleGesture=null;ui.cycleLane.classList.remove('dragging');
  if(ui.cycleLane.hasPointerCapture(e.pointerId))ui.cycleLane.releasePointerCapture(e.pointerId);
  if(cancel){if(g.moved){state.loop=g.loop;state.cycleDefined=g.defined;state.markerId=g.marker;setBounds(g.a,g.b,{persist:false});}else syncLoopPolicy();return;}
  if(g.moved){syncLoopPolicy();remember();renderMarkers();lastLoopTrigger=0;loopSeeking=false;status('Loop ajustado. El cursor continúa en su posición.');}
  else if(g.mode==='new'){syncLoopPolicy();seek(timeAt(e,g.view,g.rect));}
  else{toggleLoop();status(state.loop?'Loop activado.':'Loop desactivado. La selección se conserva.');}
}
ui.cycleLane.addEventListener('pointerup',e=>endCycle(e));
ui.cycleLane.addEventListener('pointercancel',e=>endCycle(e,true));
ui.cycleLane.addEventListener('lostpointercapture',e=>endCycle(e,true));
ui.cycleRuler.addEventListener('click',e=>{if(state.duration)seek(timeAt(e,visible,ui.cycleRuler.getBoundingClientRect()));});

// Native two-finger pinch on the audio waveform. The time under the fingers remains anchored.
function touchMetrics(touches){
  const a=touches[0],b=touches[1],rect=ui.waveFrame.getBoundingClientRect();
  return {distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:clamp(((a.clientX+b.clientX)/2-rect.left)/Math.max(1,rect.width),0,1)};
}
function startPinch(e){
  if(!state.duration||e.touches.length!==2)return;
  if(e.cancelable)e.preventDefault();
  if(pinchGesture)return;
  const m=touchMetrics(e.touches),v=getViewport();
  if(m.distance<8)return;
  pinchGesture={distance:m.distance,level:zoomLevel,time:v.start+(v.end-v.start)*m.x};
  suppressWaveClickUntil=performance.now()+500;
}
function applyPinch(){
  pinchFrame=0;
  if(!pinchPending)return;
  const p=pinchPending;pinchPending=null;setZoom(p.level,{anchorTime:p.time,anchorX:p.x});
}
function movePinch(e){
  if(!pinchGesture&&e.touches.length===2)startPinch(e);
  if(!pinchGesture||e.touches.length!==2)return;
  if(e.cancelable)e.preventDefault();
  const m=touchMetrics(e.touches),g=pinchGesture;
  pinchPending={level:clamp(g.level+Math.log2(Math.max(8,m.distance)/g.distance),0,5),time:g.time,x:m.x};
  if(!pinchFrame)pinchFrame=requestAnimationFrame(applyPinch);
}
function endPinch(e){
  if(!pinchGesture||e.touches.length>=2)return;
  if(e.cancelable)e.preventDefault();pinchGesture=null;
  if(pinchFrame){cancelAnimationFrame(pinchFrame);applyPinch();}
  suppressWaveClickUntil=performance.now()+400;
}
ui.waveFrame.addEventListener('touchstart',startPinch,{capture:true,passive:false});
ui.waveFrame.addEventListener('touchmove',movePinch,{capture:true,passive:false});
ui.waveFrame.addEventListener('touchend',endPinch,{capture:true,passive:false});
ui.waveFrame.addEventListener('touchcancel',endPinch,{capture:true,passive:false});
ui.waveFrame.addEventListener('click',e=>{if(performance.now()<suppressWaveClickUntil){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
// Desktop trackpads: Chromium/Firefox expose pinch as Ctrl+wheel; Safari uses GestureEvent.
function desktopAnchor(e){
  const rect=ui.waveFrame.getBoundingClientRect(),v=getViewport();
  if(Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)&&e.clientX>=rect.left&&e.clientX<=rect.right&&e.clientY>=rect.top&&e.clientY<=rect.bottom){
    const x=clamp((e.clientX-rect.left)/Math.max(1,rect.width),0,1);
    return {x,time:v.start+(v.end-v.start)*x};
  }
  return {x:.5,time:audio.currentTime};
}
function queueDesktopZoom(level,anchor){
  pinchPending={time:anchor.time,x:anchor.x,level:clamp(level,0,5)};
  if(!pinchFrame)pinchFrame=requestAnimationFrame(applyPinch);
}
window.addEventListener('wheel',e=>{
  if(!state.duration||!e.ctrlKey)return;
  if(e.cancelable)e.preventDefault();
  if(pinchGesture||desktopGesture)return;
  const scale=e.deltaMode===1?16:e.deltaMode===2?innerHeight:1;
  const anchor=pinchPending?{time:pinchPending.time,x:pinchPending.x}:desktopAnchor(e);
  queueDesktopZoom((pinchPending?.level??zoomLevel)-e.deltaY*scale*.008,anchor);
},{capture:true,passive:false});
window.addEventListener('gesturestart',e=>{
  if(!state.duration)return;
  if(e.cancelable)e.preventDefault();
  if(pinchGesture)return;
  desktopGesture={level:zoomLevel,...desktopAnchor(e)};
},{capture:true,passive:false});
window.addEventListener('gesturechange',e=>{
  if(!state.duration)return;
  if(e.cancelable)e.preventDefault();
  if(pinchGesture||!desktopGesture||!(e.scale>0))return;
  queueDesktopZoom(desktopGesture.level+Math.log2(e.scale),desktopGesture);
},{capture:true,passive:false});
window.addEventListener('gestureend',e=>{
  if(!state.duration)return;
  if(e.cancelable)e.preventDefault();
  if(!desktopGesture)return;
  desktopGesture=null;
  if(pinchFrame){cancelAnimationFrame(pinchFrame);applyPinch();}
},{capture:true,passive:false});

// Existing IndexedDB library, upgraded without changing original tracks.
const getTracks=()=>listRecords('tracks');
const getTrack=id=>getRecord('tracks',id);
const getSeparations=()=>listRecords('separations');
function trackRecord(file,key,duration){return {id:key,blob:file,name:file.name,type:file.type,lastModified:file.lastModified||0,added:Date.now(),duration};}
function trackFile(rec){return new File([rec.blob],rec.name,{type:rec.type,lastModified:rec.lastModified});}
async function saveTrack(){
  if(!state.file)return;
  const id=state.key; const file=state.file;
  ui.saveBtn.disabled=true;
  try{
    await putTrack(trackRecord(file,id,state.duration));
    if(id===state.key){state.saved=true;ui.saveBtn.title='Guardada en el dispositivo';status('Canción guardada en este dispositivo.');}
  }catch(e){status('No se pudo guardar: almacenamiento lleno o no disponible.');}
  finally{if(id===state.key)ui.saveBtn.disabled=false;}
}
function elem(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
async function renderLibrary(){
  ui.libraryList.replaceChildren(elem('p','muted','Cargando canciones…'));
  ui.stemLibraryList.replaceChildren(elem('p','muted','Cargando separaciones…'));
  try{
    const [tracks,separations]=await Promise.all([getTracks(),getSeparations()]);
    tracks.sort((a,b)=>b.added-a.added);separations.sort((a,b)=>b.added-a.added);
    ui.libraryList.replaceChildren();ui.stemLibraryList.replaceChildren();
    if(!tracks.length)ui.libraryList.append(elem('p','muted','Todavía no has guardado canciones.'));
    tracks.forEach(track=>{
      const row=elem('div','library-row');
      const open=elem('button','library-select');open.append(elem('span','',track.name.replace(/\.[^.]+$/,'')),elem('span','',bytes(track.blob.size)+' · '+format(track.duration)));
      open.onclick=async()=>{ui.libraryDialog.close();const rec=await getTrack(track.id);if(rec)await loadFile(trackFile(rec),track.id,true);};
      const del=elem('button','delete-btn','×');del.setAttribute('aria-label','Eliminar '+track.name);
      del.onclick=async()=>{
        if(separations.some(x=>x.trackId===track.id)){alert('Esta canción tiene separaciones IA guardadas. Elimínalas primero si quieres borrar la copia original.');return;}
        if(!confirm('¿Eliminar la copia guardada en este dispositivo? Tu archivo original no cambia.'))return;
        try{await deleteTrack(track.id);if(state.key===track.id)state.saved=false;renderLibrary();}catch(e){alert(e?.message||'No se pudo eliminar la copia.');}
      };
      row.append(open,del);ui.libraryList.append(row);
    });
    if(!separations.length)ui.stemLibraryList.append(elem('p','muted','Las seis pistas aparecerán aquí después de separarlas.'));
    separations.forEach(meta=>{
      const row=elem('div','library-row');row.dataset.separationId=meta.id;
      const open=elem('button','library-select');open.append(elem('span','',meta.name),elem('span','','IA · '+format(meta.a)+' – '+format(meta.b)+' · '+bytes(meta.audioBytes)));
      open.onclick=()=>{ui.libraryDialog.close();restoreStoredSeparation(meta.id);};
      const del=elem('button','delete-btn','×');del.setAttribute('aria-label','Eliminar separación '+meta.name+' '+format(meta.a));
      del.onclick=async()=>{
        if(!confirm('¿Eliminar las seis pistas de este fragmento guardado? La canción original se conserva.'))return;
        try{
          await deleteSeparatedProject(meta.id);
          removeLocal(stemPrefsKey(meta.id));
          if(readLocal(LAST_STEM,null)===meta.id)removeLocal(LAST_STEM);
          if(stemMode?.id===meta.id){stemMode.saved=false;updateStemUI();}
          renderLibrary();
        }catch(e){alert(e?.message||'No se pudo eliminar la separación.');}
      };
      row.append(open,del);ui.stemLibraryList.append(row);
    });
  }catch(e){
    ui.libraryList.replaceChildren(elem('p','muted',e?.message||'La biblioteca no está disponible.'));
    ui.stemLibraryList.replaceChildren(elem('p','muted','No se pudo acceder a las separaciones.'));
  }
}
function renderMarkers(){
  ui.markerCount.textContent=String(state.markers.length);ui.markers.replaceChildren();
  if(!state.markers.length){ui.markers.append(elem('p','muted','Guarda las frases que quieras practicar.'));return;}
  state.markers.forEach(m=>{
    const row=elem('div','marker-row'+(state.markerId===m.id?' marker-active':''));
    const load=elem('button','marker-select');load.append(elem('span','',m.name),elem('span','',format(m.a)+' — '+format(m.b)+' · '+m.rate+'%'));
    load.onclick=()=>{state.markerId=m.id;state.pitch=m.pitch!==false;setSwitch(ui.pitchToggle,state.pitch);setRate(m.rate||100);setBounds(m.a,m.b,{activate:true});seek(state.a);renderMarkers();};
    const del=elem('button','delete-btn','×');del.setAttribute('aria-label','Eliminar loop '+m.name);del.onclick=()=>{state.markers=state.markers.filter(x=>x.id!==m.id);if(state.markerId===m.id)state.markerId=null;remember();renderMarkers();};
    row.append(load,del);ui.markers.append(row);
  });
}
function resetPlayer(){
  ws.pause();state.duration=0;state.loop=false;state.cycleDefined=false;state.a=0;state.b=0;loopDeferred=false;state.markers=[];state.markerId=null;state.region=null;state.saved=false;
  regions.clearRegions();if(pinchFrame)cancelAnimationFrame(pinchFrame);pinchFrame=0;pinchPending=null;pinchGesture=null;desktopGesture=null;zoomLevel=0;visible={start:0,end:0,width:0,total:0};renderRuler();renderCycleSelection();renderCycleCursor();renderLoopDuration();
  ui.aInput.value=ui.bInput.value='00:00.000';ui.loopLength.textContent='Duración —';ui.timeNow.textContent=ui.timeTotal.textContent='00:00.000';setSwitch(ui.loopToggle,false);renderMarkers();enable(false);ui.zoom.value=0;ui.zoomLabel.textContent='1×';updatePlayUI();
}
async function loadFile(file,key=keyFor(file),saved=false,{practice=false,mix=null}={}){
  if(!file)return;
  if(file.size>250*1024*1024){status('Archivo demasiado grande para la versión móvil (límite 250 MB). Utiliza audio comprimido.');return;}
  if(file.size===0){status('El archivo está vacío.');return false;}
  if(!practice)clearStemState();
  const id=++state.loadId;state.loading=true;resetPlayer();if(practice&&mix)configurePractice(mix,stemMode);else configureOriginal();state.file=file;state.key=key;state.saved=saved;
  ui.filename.textContent=title(file);ui.fileMeta.textContent=bytes(file.size)+' · Analizando';ui.loading.hidden=false;ui.emptyWave.hidden=true;ui.loadingText.textContent='Analizando audio…';status('Preparando la forma de onda…');
  try{
    if(mix)await loadPracticeMix(mix);else await ws.loadBlob(file);
    if(id!==state.loadId)return;
    const d=ws.getDuration();if(!Number.isFinite(d)||d<=0)throw new Error('Duración no disponible');
    state.duration=d;const old=practice?{rate:stemMode.original.rate,pitch:stemMode.original.pitch,loop:true,cycleDefined:true,a:0,b:d,...stemMode.prefs}:readLocal(sessionKey(),{});
    state.markers=Array.isArray(old.markers)?old.markers.filter(m=>m.a>=0&&m.b>m.a&&m.b<=d+.01):[];
    state.pitch=old.pitch!==false;setSwitch(ui.pitchToggle,state.pitch);
    state.rate=clamp(old.rate||100,25,150);setRate(state.rate,false);
    state.loop=old.loop===true;
    state.cycleDefined=old.cycleDefined??(state.loop||Number(old.a)>0||(old.b!=null&&Math.abs(old.b-Math.min(10,d))>.001));
    setBounds(clamp(old.a||0,0,d),clamp(old.b??Math.min(10,d),0,d),{persist:false});
    if(practice){const t=clamp(Number(old.time)||0,0,d);setZoom(clamp(Number(old.zoom)||0,0,5),{anchorTime:t});seek(t);}else{setZoom(0);seek(0);}syncLoopPolicy();enable(true);ui.fileMeta.textContent=bytes(file.size)+' · '+format(d)+(saved?' · Guardada':'');
    ui.saveBtn.title=practice?'Exporta la mezcla en Pistas IA':saved?'Guardada en el dispositivo':'Guardar canción';
    renderMarkers();remember();status(practice?'Fragmento separado. Usa Solo, Mute y velocidad para practicar.':'Arrastra en la barra superior para crear el loop. Pellizca la onda para ampliar.');return true;
  }catch(e){
    if(id!==state.loadId)return;
    resetPlayer();state.file=null;state.key=null;ui.filename.textContent='No se pudo abrir';ui.fileMeta.textContent='Prueba con MP3, WAV o M4A compatible';ui.emptyWave.hidden=false;status('El navegador no pudo decodificar este archivo.');return false;
  }finally{if(id===state.loadId){state.loading=false;ui.loading.hidden=true;updateStemUI();}}
}

ui.openBtn.onclick=()=>ui.file.click();
ui.file.onchange=()=>{const f=ui.file.files?.[0];ui.file.value='';if(f)importAudio(f);};
ui.saveBtn.onclick=saveTrack;
ui.libraryBtn.onclick=()=>{ui.libraryDialog.showModal();renderLibrary();};
ui.closeLibrary.onclick=()=>ui.libraryDialog.close();
ui.importLibrary.onclick=()=>{ui.libraryDialog.close();ui.file.click();};
ui.setA.onclick=()=>changeA(audio.currentTime);
ui.setB.onclick=()=>changeB(audio.currentTime);
for(const [id,delta,which] of [['aMinus',-.05,'a'],['aPlus',.05,'a'],['bMinus',-.05,'b'],['bPlus',.05,'b']])ui[id].onclick=()=>which==='a'?changeA(state.a+delta):changeB(state.b+delta);
for(const [el,which] of [[ui.aInput,'a'],[ui.bInput,'b']]){
  el.addEventListener('change',()=>{const n=parseTime(el.value);el.blur();if(!Number.isFinite(n)){renderBounds();status('Escribe minutos:segundos.milisegundos.');return;}which==='a'?changeA(n):changeB(n);});
  el.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();el.blur();}});
  el.addEventListener('blur',()=>{setTimeout(renderBounds,0);});
}
ui.loopToggle.onclick=()=>toggleLoop();
ui.clearLoop.onclick=()=>{state.loop=false;state.cycleDefined=false;state.markerId=null;setBounds(0,Math.min(10,state.duration));renderMarkers();};
ui.saveMarker.onclick=()=>{if(!state.duration)return;ui.markerName.value='Loop '+(state.markers.length+1);ui.markerPreview.textContent=format(state.a)+' — '+format(state.b);ui.markerDialog.showModal();ui.markerName.select();};
ui.closeMarker.onclick=()=>ui.markerDialog.close();
ui.markerForm.onsubmit=e=>{e.preventDefault();const name=ui.markerName.value.trim();if(!name)return;const m={id:crypto.randomUUID?.()||String(Date.now()),name,a:state.a,b:state.b,rate:state.rate,pitch:state.pitch};state.markers.push(m);state.markerId=m.id;remember();renderMarkers();ui.markerDialog.close();status(stemMode&&!stemMode.saved?'Loop guardado en memoria. Guarda la separación para conservarlo.':'Loop guardado.');};
ui.backToA.onclick=()=>seek(state.a);
ui.back5.onclick=()=>seek(audio.currentTime-5);
ui.forward5.onclick=()=>seek(audio.currentTime+5);
ui.play.onclick=playStop;
ui.stop.onclick=()=>{ws.pause();seek(state.loop?state.a:0);};
ui.speed.oninput=()=>setRate(ui.speed.value);
ui.speedChoice.onchange=()=>setRate(ui.speedChoice.value);
ui.speedMinus.onclick=()=>setRate(state.rate-5);
ui.speedPlus.onclick=()=>setRate(state.rate+5);
presets.forEach(p=>p.onclick=()=>setRate(p.dataset.rate));
ui.pitchToggle.onclick=()=>setPitch(!state.pitch);
ui.zoom.oninput=()=>setZoom(ui.zoom.value);
ui.zoomOut.onclick=()=>setZoom(zoomLevel-.5);
ui.zoomIn.onclick=()=>setZoom(zoomLevel+.5);
ui.fitBtn.onclick=()=>setZoom(0);
let waveformWidth=ui.waveFrame.clientWidth;
window.addEventListener('resize',()=>{
  const width=ui.waveFrame.clientWidth;
  if(width===waveformWidth)return;
  waveformWidth=width;
  if(state.duration)setZoom(zoomLevel);
});
document.addEventListener('keydown',e=>{
  if(!state.duration||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]'))return;
  const target=e.target;
  if(e.code==='Space'||e.key===' '){
    if(target.closest('textarea,select,input:not([type=range]),[contenteditable]'))return;
    e.preventDefault();e.stopPropagation();if(!e.repeat)playStop();return;
  }
  if(target.closest('input,textarea,select,button,dialog,[contenteditable]'))return;
  if(e.key.toLowerCase()==='a')changeA(audio.currentTime);
  else if(e.key.toLowerCase()==='b')changeB(audio.currentTime);
  else if(e.key.toLowerCase()==='l')toggleLoop();
  else if(e.key==='ArrowLeft'){e.preventDefault();seek(audio.currentTime-1);}
  else if(e.key==='ArrowRight'){e.preventDefault();seek(audio.currentTime+1);}
},{capture:true});
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{ui.offlineStatus.textContent='V1.07 · Offline listo';}).catch(()=>{ui.offlineStatus.textContent='V1.07 · Sin caché';});
}
// No audio upload: the optional separation worker only fetches static runtime and model files.

// Finder drag-and-drop. Intercept file drops throughout the window, not text or links.
function importAudio(file){
  if(!file||(!/^(audio|video)\//i.test(file.type)&&! /\.(mp3|wav|wave|m4a|aac|flac|ogg|oga|opus|aif|aiff|caf|mp4|mov|webm)$/i.test(file.name))){
    status('Arrastra un archivo de audio o video compatible.');return;
  }
  loadFile(file);
}
const carryingFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
let dragDepth=0,dropTimer=0;
function hideDrop(){dragDepth=0;clearTimeout(dropTimer);ui.dropOverlay.hidden=true;}
function revealDrop(){ui.dropOverlay.hidden=false;clearTimeout(dropTimer);dropTimer=setTimeout(hideDrop,1800);}
window.addEventListener('dragenter',e=>{if(!carryingFiles(e))return;e.preventDefault();dragDepth++;revealDrop();},{capture:true});
window.addEventListener('dragover',e=>{if(!carryingFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';revealDrop();},{capture:true});
window.addEventListener('dragleave',e=>{if(!carryingFiles(e))return;if(--dragDepth<=0)hideDrop();},{capture:true});
window.addEventListener('dragend',hideDrop);
window.addEventListener('drop',e=>{
  if(!carryingFiles(e)&&!e.dataTransfer?.files?.length)return;
  e.preventDefault();hideDrop();
  const files=e.dataTransfer.files;
  if(files.length!==1){status('Arrastra un solo archivo a la vez.');return;}
  if(ui.libraryDialog.open)ui.libraryDialog.close();
  if(ui.markerDialog.open)ui.markerDialog.close();
  importAudio(files[0]);
},{capture:true});

// Stem separation: a local Worker runs a fixed 6-stem model on an A–B fragment.
// Desktop playback keeps all stems sample-aligned in one discrete PCM stream.
// Safari uses synchronized stereo media elements.
function updateStemUI(){
  const ready=!!state.duration&&!state.loading&&!stemJob&&!stemMode;
  ui.separateBtn.disabled=!ready;
  ui.separateBtn.textContent=state.cycleDefined?'Separar loop':'Separar fragmento';
  ui.stemScope.textContent=state.cycleDefined?'Selección '+format(state.a)+' – '+format(state.b)+(state.b-state.a>LIMIT?' · máximo 30 s':''):'Hasta 20 s desde el cursor.';
  ui.stemIntro.hidden=!!stemMode;
  ui.stemProgress.hidden=!stemJob;
  ui.stemResults.hidden=!stemMode;
  ui.cancelStem.disabled=!stemJob;
  if(stemMode){
    ui.stemRange.textContent='Original: '+format(stemMode.a)+' – '+format(stemMode.b);
    ui.stemResults.querySelectorAll('button,input').forEach(el=>el.disabled=state.loading);
    ui.guitarEq.dataset.loading=String(state.loading);
    eqEditor.draw();
    ui.stemSave.disabled=state.loading||stemMode.saving||stemMode.saved||!stemMode.active;
    ui.stemSave.textContent=stemMode.saved?'Guardada ✓':stemMode.saving?'Guardando…':'Guardar separación';
    ui.stemSaveStatus.textContent=stemMode.saved?'6 pistas guardadas en este dispositivo · '+bytes(stemMode.audioBytes):stemMode.saving?'Guardando audio localmente…':'Guarda las seis pistas para abrirlas otra vez sin IA.';
  }
}
function progressStem(text,value=null){
  ui.stemStatus.textContent=text;
  if(Number.isFinite(value))ui.stemProgressBar.value=clamp(value,0,1);
  else ui.stemProgressBar.removeAttribute('value');
}
const STEM_MODEL='htdemucs_6s@49df9b6';
const defaultStemSettings=()=>STEMS.map(name=>({gain:1,mute:false,solo:name==='guitar'}));
const separationId=(key,a,b)=>JSON.stringify([STEM_MODEL,key,Math.round(a*SAMPLE_RATE),Math.round(b*SAMPLE_RATE)]);
const stemPrefsKey=id=>'sololab:stem-prefs:'+id;
const stemBytes=stems=>stems.flat().reduce((total,ch)=>total+ch.byteLength,0);
function removeLocal(key){try{localStorage.removeItem(key);}catch{}}
function normalizedSettings(settings){
  if(!Array.isArray(settings)||settings.length!==STEMS.length)return defaultStemSettings();
  return settings.map(s=>({gain:clamp(Number.isFinite(s?.gain)?s.gain:1,0,1),solo:s?.solo===true,mute:s?.mute===true}));
}
function rememberStemMode(){
  const mode=stemMode;if(!mode?.active||!state.duration||state.loading)return;
  mode.prefs={a:state.a,b:state.b,rate:state.rate,pitch:state.pitch,loop:state.loop,cycleDefined:state.cycleDefined,markers:state.markers,zoom:zoomLevel,time:audio.currentTime,settings:mode.settings.map(s=>({...s})),eq:normalizeEq(mode.eq),updated:Date.now()};
  saveLocal(stemPrefsKey(mode.id),mode.prefs);
  if(mode.saved){
    saveLocal(LAST_STEM,mode.id);
    clearTimeout(mode.prefTimer);
    // Small metadata only; PCM is written once. LocalStorage is the immediate
    // copy in case the app closes before the IndexedDB transaction commits.
    mode.prefTimer=setTimeout(()=>{saveProjectPrefs(mode.id,mode.prefs).catch(()=>{});},180);
  }
}
async function readStoredMode(id){
  const meta=await getRecord('separations',id);if(!meta)return null;
  const [raw,track]=await Promise.all([getRecord('stemAudio',id),getTrack(meta.trackId)]);
  const stems=raw?.stems;
  if(meta.model!==STEM_MODEL||meta.sampleRate!==SAMPLE_RATE||!track||
    !Number.isSafeInteger(meta.length)||meta.length<1||
    !Array.isArray(stems)||stems.length!==STEMS.length||
    stems.some(pair=>!Array.isArray(pair)||pair.length!==2||pair.some(ch=>!(ch instanceof Float32Array)||ch.length!==meta.length))){
    throw Error('La separación guardada está incompleta.');
  }
  const local=readLocal(stemPrefsKey(id),null);
  const prefs=local&&(local.updated||0)>=(meta.prefs?.updated||0)?local:(meta.prefs||{});
  return {id,original:{file:trackFile(track),key:track.id,saved:true,duration:track.duration,...meta.original},
    a:meta.a,b:meta.b,stems,settings:normalizedSettings(prefs.settings),prefs,saved:true,saving:false,active:false,audioBytes:meta.audioBytes};
}
async function saveStoredMode(mode=stemMode){
  if(!mode||mode.saved||mode.saving||!mode.active)return;
  rememberStemMode();mode.saving=true;updateStemUI();
  try{
    const o=mode.original;
    if(!o.key||!o.file)throw Error('No se encontró el archivo original.');
    const meta={id:mode.id,model:STEM_MODEL,sampleRate:SAMPLE_RATE,trackId:o.key,name:title(o.file),a:mode.a,b:mode.b,length:mode.stems[0][0].length,audioBytes:mode.audioBytes,added:Date.now(),
      original:{time:o.time,zoom:o.zoom,rate:o.rate,pitch:o.pitch},prefs:mode.prefs};
    await saveSeparatedProject(meta,mode.stems,trackRecord(o.file,o.key,o.duration));
    mode.saved=true;o.saved=true;
    if(state.key===o.key){state.saved=true;ui.saveBtn.title='Guardada en el dispositivo';}
    if(stemMode===mode){saveLocal(LAST_STEM,mode.id);rememberStemMode();ui.stemMessage.hidden=true;status('Separación guardada: puedes cerrar SoloLab y volver a abrirla.');}
  }catch(e){
    if(stemMode===mode){
      ui.stemMessage.textContent='No se pudo guardar la separación. Revisa el espacio disponible y pulsa Guardar separación para reintentar.';
      ui.stemMessage.hidden=false;status('La separación sigue en memoria; todavía no está guardada.');
    }
  }finally{mode.saving=false;if(stemMode===mode)updateStemUI();}
}
async function openStemMode(mode){
  ws.pause();stemMode=mode;mode.active=false;mode.eq=normalizeEq(mode.prefs?.eq);eqEditor.set(mode.eq);ui.stemMessage.hidden=true;
  renderStemRows();updateStemUI();
  try{
    if(preferMulti&&/Firefox/.test(ua)){
      // Some decoders accept multichannel metadata but downmix or refuse >8 channels.
      try{
        const probe=Array.from({length:6},()=>[new Float32Array(128),new Float32Array(128)]);
        const C=window.OfflineAudioContext||window.webkitOfflineAudioContext;
        const decoded=await new C(1,1,SAMPLE_RATE).decodeAudioData(await encodeStemChannels(probe,1).arrayBuffer());
        if(decoded.numberOfChannels!==12)mode.forceStereo=true;
      }catch{mode.forceStereo=true;}
      if(stemMode!==mode)return false;
    }
    let mix=await buildPracticeMix(mode);if(stemMode!==mode){mix.engine?.dispose();return false;}
    let ok=await loadFile(mix.file,null,false,{practice:true,mix});
    if(!ok&&mix.kind!=='stereo'&&stemMode===mode){
      mode.forceStereo=true;mix=await buildPracticeMix(mode);
      ok=await loadFile(mix.file,null,false,{practice:true,mix});
    }
    if(stemMode!==mode)return false;
    if(!ok)throw Error('No se pudo cargar la mezcla.');
    mode.active=true;ui.filename.textContent=title(mode.original.file)+' · Pistas IA';
    ui.fileMeta.textContent=format(state.duration)+' · Onda de referencia';
    updateStemUI();rememberStemMode();
    if(mode.saved)status('Separación recuperada del dispositivo. No se volvió a ejecutar la IA.');
    else await saveStoredMode(mode);
    return true;
  }catch(e){
    if(stemMode!==mode)return false;
    ui.stemMessage.textContent='No se pudo cargar la mezcla. Vuelve al original para intentarlo nuevamente.';ui.stemMessage.hidden=false;
    return false;
  }
}
async function restoreStoredSeparation(id,{startup=false}={}){
  if(!startup&&stemJob){stemJob.worker?.terminate();stemJob=null;updateStemUI();}
  const seq=++stemRestoreSeq,loadId=state.loadId;
  status('Recuperando separación guardada…');
  try{
    const mode=await readStoredMode(id);
    if(seq!==stemRestoreSeq||loadId!==state.loadId||stemJob)return;
    if(!mode)throw Error('No se encontró la separación guardada.');
    clearStemState();
    await openStemMode(mode);
  }catch(e){
    if(seq!==stemRestoreSeq||loadId!==state.loadId)return;
    if(startup)removeLocal(LAST_STEM);
    status(e?.message||'No se pudo recuperar la separación.');
  }
}
ui.stemSave.onclick=()=>saveStoredMode();
function clearStemState(){
  stemRestoreSeq++;
  if(stemMode?.active&&!state.loading)rememberStemMode();
  if(practiceAudio.kind==='worklet'){ws.pause();configureOriginal();}
  clearTimeout(eqSaveTimer);eqSaveTimer=0;
  removeLocal(LAST_STEM);
  if(stemJob){stemJob.worker?.terminate();stemJob=null;}
  stemMode=null;
  ui.guitarEq.hidden=true;
  ui.stemRows.replaceChildren();
  ui.stemMessage.hidden=true;
  updateStemUI();
}
ui.cancelStem.onclick=()=>{
  if(!stemJob)return;
  stemJob.worker?.terminate();stemJob=null;updateStemUI();
  ui.stemMessage.textContent='Separación cancelada. Tu canción no cambió.';ui.stemMessage.hidden=false;
};
async function startSeparation(){
  if(stemJob||stemMode||state.loading||!state.file||!state.duration)return;
  const a=state.cycleDefined?state.a:clamp(audio.currentTime,0,Math.max(0,state.duration-.1));
  const b=state.cycleDefined?state.b:Math.min(a+20,state.duration);
  if(b-a>LIMIT+.001){ui.stemMessage.textContent='Selecciona un loop de hasta 30 segundos.';ui.stemMessage.hidden=false;return;}
  if(b-a<.1){ui.stemMessage.textContent='Selecciona al menos 0,1 segundos.';ui.stemMessage.hidden=false;return;}
  ws.pause();remember();
  const original={file:state.file,key:state.key,saved:state.saved,time:audio.currentTime,zoom:zoomLevel,rate:state.rate,pitch:state.pitch,duration:state.duration};
  const id=separationId(original.key,a,b);
  const job={original,a,b,worker:null,loadId:state.loadId};
  stemJob=job;ui.stemMessage.hidden=true;updateStemUI();progressStem('Preparando audio a 44.1 kHz…');
  const current=()=>stemJob===job&&state.loadId===job.loadId;
  const fail=msg=>{if(!current())return;job.worker?.terminate();stemJob=null;updateStemUI();ui.stemMessage.textContent='No se pudo separar: '+msg;ui.stemMessage.hidden=false;};
  try{
    progressStem('Buscando una separación guardada…');
    const cached=await readStoredMode(id).catch(()=>null);
    if(!current())return;
    if(cached){
      stemJob=null;cached.original={...original,saved:true};
      await openStemMode(cached);return;
    }
    if(!window.Worker||!window.OfflineAudioContext||!window.WebAssembly){fail('Este navegador no admite la separación local.');return;}
    progressStem('Preparando audio a 44.1 kHz…');
    // Decode at the model's native sample rate, preserve stereo and include context at both edges.
    const decoder=new OfflineAudioContext(2,1,SAMPLE_RATE);
    const decoded=await decoder.decodeAudioData(await original.file.arrayBuffer());
    if(!current())return;
    const start=clamp(Math.round(a*SAMPLE_RATE),0,decoded.length-1);
    const end=clamp(Math.round(b*SAMPLE_RATE),start+1,decoded.length);
    const pad=Math.round(1.5*SAMPLE_RATE),p0=Math.max(0,start-pad),p1=Math.min(decoded.length,end+pad);
    const left=decoded.getChannelData(0).slice(p0,p1);
    const right=decoded.getChannelData(decoded.numberOfChannels>1?1:0).slice(p0,p1);
    const worker=new Worker('./stems-worker.mjs?v=1.07',{type:'module'});
    job.worker=worker;
    worker.onerror=e=>{e.preventDefault();fail(e.message||'El motor no pudo iniciarse. Revisa la conexión y la memoria disponible.');};
    worker.onmessageerror=()=>fail('No se pudo recibir el resultado.');
    worker.onmessage=async event=>{
      if(!current())return;
      const data=event.data;
      if(data.type==='progress'){progressStem(data.text,data.value);return;}
      if(data.type==='error'){fail(data.text);return;}
      if(data.type!=='complete')return;
      const stems=data.stems;
      if(!Array.isArray(stems)||stems.length!==STEMS.length||stems.some(pair=>!Array.isArray(pair)||pair.length!==2||pair.some(ch=>!(ch instanceof Float32Array)||ch.length!==end-start))){fail('El resultado no tiene las seis pistas esperadas.');return;}
      worker.terminate();stemJob=null;
      const mode={id,original,a,b,stems,settings:defaultStemSettings(),prefs:{},saved:false,saving:false,active:false,audioBytes:stemBytes(stems)};
      await openStemMode(mode);
    };
    worker.postMessage({left,right,trimStart:start-p0,trimLength:end-start},[left.buffer,right.buffer]);
    progressStem('Iniciando separación…');
  }catch(e){fail(e?.message||'No se pudo decodificar el audio.');}
}
ui.separateBtn.onclick=startSeparation;

function practiceName(mode){return title(mode.original.file)+' - SoloLab '+Math.round(mode.a*1000)+'ms.wav';}
async function buildPracticeMix(mode){
  const {mix,peak}=prepareLiveStems(mode.stems);mode.livePeak=peak;
  const peaks=waveformPeaks(mix,peak),duration=mode.stems[0][0].length/SAMPLE_RATE;
  if(mobileDevice&&!mode.forceStereo&&globalThis.AudioWorkletNode){
    try{
      const engine=await new MobilePracticeAudio().init(mode.stems,peak,SAMPLE_RATE,mode.eq,mode.settings);
      // WaveSurfer uses the supplied peaks and clock. This tiny placeholder is
      // never decoded or played; the real PCM remains in the audio worklet.
      const file=new File([new Uint8Array([0])],practiceName(mode),{type:'audio/wav'});
      return {kind:'worklet',engine,file,peaks,duration};
    }catch(e){console.warn('Motor móvil no disponible; usando compatibilidad estéreo.',e);mode.forceStereo=true;}
  }
  const kind=preferMulti&&!mode.forceStereo?'multi':'stereo';
  const files=kind==='multi'?[encodeStemChannels(mode.stems,peak)]:mode.stems.map(pair=>encodeWave(...pair,peak));
  const file=new File([files[0]],practiceName(mode),{type:'audio/wav'});
  return {kind,file,files,peaks,duration};
}
let eqSaveTimer=0;
function flushEqPrefs(){
  if(!eqSaveTimer)return;
  clearTimeout(eqSaveTimer);eqSaveTimer=0;
  if(stemMode?.active&&!state.loading)rememberStemMode();
}
const eqEditor=new EqEditor(ui.guitarEq,eq=>{
  if(!stemMode||state.loading)return;
  stemMode.eq=eq;practiceAudio.update(eq);
  clearTimeout(eqSaveTimer);eqSaveTimer=setTimeout(flushEqPrefs,160);
});
function showGuitarEq(open){
  ui.guitarEq.hidden=!open;
  ui.stemRows.querySelector('.guitar-eq-btn')?.setAttribute('aria-expanded',String(open));
  if(open){eqEditor.setSampleRate(practiceAudio.ctx?.sampleRate);eqEditor.draw();}
  else flushEqPrefs();
}
ui.eqPlay.onclick=playStop;
ui.eqClose.onclick=()=>showGuitarEq(false);

function renderStemRows(){
  ui.stemRows.replaceChildren();
  if(!stemMode)return;
  const order=['guitar','vocals','bass','drums','piano','other'];
  for(const name of order){
    const index=STEMS.indexOf(name),s=stemMode.settings[index];
    const row=elem('div','stem-row');row.dataset.stem=name;
    const label=elem('span','stem-name',LABELS[name]);
    const solo=elem('button','stem-toggle','S');solo.title='Solo '+LABELS[name];solo.setAttribute('aria-label',solo.title);solo.setAttribute('aria-pressed',String(s.solo));
    const mute=elem('button','stem-toggle mute','M');mute.title='Silenciar '+LABELS[name];mute.setAttribute('aria-label',mute.title);mute.setAttribute('aria-pressed',String(s.mute));
    const gain=elem('input','stem-gain');gain.type='range';gain.min='0';gain.max='100';gain.step='5';gain.value=String(s.gain*100);gain.setAttribute('aria-label','Volumen '+LABELS[name]);
    const value=elem('span','stem-value',Math.round(s.gain*100)+'%');
    solo.onclick=()=>{s.solo=!s.solo;if(s.solo){s.mute=false;mute.setAttribute('aria-pressed','false');}solo.setAttribute('aria-pressed',String(s.solo));refreshStemMix();};
    mute.onclick=()=>{s.mute=!s.mute;if(s.mute){s.solo=false;solo.setAttribute('aria-pressed','false');}mute.setAttribute('aria-pressed',String(s.mute));refreshStemMix();};
    gain.oninput=()=>{value.textContent=gain.value+'%';s.gain=Number(gain.value)/100;refreshStemMix();};
    gain.onchange=()=>{s.gain=Number(gain.value)/100;refreshStemMix();};
    if(name==='guitar'){
      const wrap=elem('div','stem-guitar-label');const eq=elem('button','guitar-eq-btn','EQ');eq.title='Ecualizador de guitarra';eq.setAttribute('aria-label',eq.title);eq.setAttribute('aria-controls','guitarEq');eq.setAttribute('aria-expanded',String(!ui.guitarEq.hidden));eq.onclick=()=>showGuitarEq(ui.guitarEq.hidden);
      wrap.append(label,eq);row.append(wrap,solo,mute,gain,value);
    }else row.append(label,solo,mute,gain,value);
    ui.stemRows.append(row);
  }
  updateStemUI();
}
function refreshStemMix(){
  const mode=stemMode;if(!mode||state.loading||!state.duration)return;
  practiceAudio.updateMix(mode.settings);rememberStemMode();
}
ui.stemAll.onclick=()=>{if(!stemMode||state.loading)return;stemMode.settings.forEach(s=>{s.solo=false;s.mute=false;s.gain=1;});renderStemRows();refreshStemMix();};
ui.stemGuitar.onclick=()=>{if(!stemMode||state.loading)return;stemMode.settings.forEach((s,i)=>{s.solo=STEMS[i]==='guitar';s.mute=false;s.gain=1;});renderStemRows();refreshStemMix();};
ui.stemBack.onclick=async()=>{
  if(!stemMode||state.loading)return;
  rememberStemMode();
  const o=stemMode.original;
  const ok=await loadFile(o.file,o.key,o.saved);
  if(ok){setZoom(o.zoom,{anchorTime:o.time});seek(o.time);status('Canción original restaurada.');}
};
ui.stemExport.onclick=async()=>{
  if(!stemMode||state.loading)return;
  const mode=stemMode;ui.stemExport.disabled=true;
  try{
    const {guitar,backing}=splitMix(mode.stems,mode.settings);
    const [l,r]=await renderEqualized(guitar,backing,normalizeEq(mode.eq),SAMPLE_RATE);
    let peak=Math.max(1,mode.livePeak||1);for(let i=0;i<l.length;i++)peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
    const file=new File([encodeWave(l,r,peak)],practiceName(mode),{type:'audio/wav'}),url=URL.createObjectURL(file);
    const a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch{status('No se pudo exportar la mezcla.');}finally{if(stemMode===mode)ui.stemExport.disabled=false;}
};
updateStemUI();
window.addEventListener('pagehide',()=>{if(stemMode?.active&&!state.loading)rememberStemMode();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&stemMode?.active&&!state.loading)rememberStemMode();});
const previousSeparation=readLocal(LAST_STEM,null);
if(typeof previousSeparation==='string'&&previousSeparation)restoreStoredSeparation(previousSeparation,{startup:true});
