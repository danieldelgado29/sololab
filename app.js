import WaveSurfer from './vendor/wavesurfer.esm.js';
import RegionsPlugin from './vendor/regions.esm.js';

const $ = id => document.getElementById(id);
const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id,el]));
const controls = ['saveBtn','zoomOut','zoomIn','zoom','fitBtn','setA','setB','aInput','bInput','aMinus','aPlus','bMinus','bPlus','loopToggle','clearLoop','saveMarker','backToA','back5','play','forward5','stop','speedMinus','speedPlus','speed','pitchToggle'];
const audio = new Audio();
audio.preload = 'metadata';
audio.preservesPitch = true;
if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;

const ws = WaveSurfer.create({
  container:'#waveform', media:audio, height: 'auto',
  waveColor:'#777980', progressColor:'#f6b348', cursorColor:'#fff',
  cursorWidth:2, barWidth:2, barGap:1, barRadius:1,
  normalize:true, autoScroll:true, autoCenter:true, hideScrollbar:false,
  sampleRate:8000, interact:true,
});
const regions = ws.registerPlugin(RegionsPlugin.create());
regions.enableDragSelection({color:'rgba(242,172,53,.22)',minLength:.1,drag:true,resize:true},6);

const state = {file:null,key:null,duration:0,a:0,b:0,loop:false,rate:100,pitch:true,markerId:null,markers:[],region:null,saved:false,loading:false,loadId:0,raf:0};
let syncing = false, loopSeeking = false, lastLoopTrigger=0;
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
function enable(on){controls.forEach(id=>ui[id].disabled=!on);presets.forEach(el=>el.disabled=!on);}
function setSwitch(el,value){el.setAttribute('aria-checked',String(!!value));}
function updatePlayUI(){const p=!audio.paused&&!audio.ended;ui.playIcon.hidden=p;ui.pauseIcon.hidden=!p;ui.play.setAttribute('aria-label',p?'Pausar':'Reproducir');}
function updateTime(){ui.timeNow.textContent=format(audio.currentTime);ui.timeTotal.textContent=format(state.duration);}
function readLocal(key,fallback){try {return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function saveLocal(key,v){try{localStorage.setItem(key,JSON.stringify(v));}catch{status('No hay espacio para guardar preferencias.');}}
function sessionKey(){return 'sololab:session:'+state.key;}
function remember(){
  if(!state.key)return;
  saveLocal(sessionKey(),{a:state.a,b:state.b,rate:state.rate,pitch:state.pitch,loop:state.loop,markers:state.markers});
}
function setRate(rate,rememberIt=true){
  state.rate=clamp(Math.round(Number(rate)||100),25,150);
  try{ws.setPlaybackRate(state.rate/100,state.pitch);audio.preservesPitch=state.pitch;if('webkitPreservesPitch' in audio)audio.webkitPreservesPitch=state.pitch;}catch{status('Este dispositivo no admite esa velocidad.');}
  ui.speed.value=state.rate;
  ui.speedValue.textContent=state.rate;
  presets.forEach(b=>b.classList.toggle('active',Number(b.dataset.rate)===state.rate));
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
  if(activate)state.loop=true;
  if(redraw){
    syncing=true;
    const opts={start:state.a,end:state.b,color:state.loop?'rgba(242,172,53,.24)':'rgba(242,172,53,.11)'};
    if(state.region&&!state.region.isRemoved)state.region.setOptions(opts);
    else state.region=regions.addRegion({...opts,id:'main-loop',drag:true,resize:true,minLength:minLen});
    syncing=false;
  }
  renderBounds();
  if(persist)remember();
}
function renderBounds(){
  if(document.activeElement!==ui.aInput)ui.aInput.value=format(state.a);
  if(document.activeElement!==ui.bInput)ui.bInput.value=format(state.b);
  ui.loopLength.textContent='Duración '+format(Math.max(0,state.b-state.a));
  setSwitch(ui.loopToggle,state.loop);
}
function changeA(value){if(!state.duration)return;const a=clamp(value,0,Math.max(0,state.duration-.1));let b=state.b;if(b<a+.1)b=Math.min(state.duration,a+Math.max(.1,state.b-state.a));state.markerId=null;setBounds(a,b,{activate:true});renderMarkers();}
function changeB(value){if(!state.duration)return;const b=clamp(value,Math.min(.1,state.duration),state.duration);let a=state.a;if(b<a+.1)a=Math.max(0,b-Math.max(.1,state.b-state.a));state.markerId=null;setBounds(a,b,{activate:true});renderMarkers();}
function toggleLoop(force){state.loop=force??!state.loop;setBounds(state.a,state.b);}
function seek(t){if(!state.duration)return;ws.setTime(clamp(Number(t)||0,0,state.duration));updateTime();}
function preparePlay(){if(state.loop&&(audio.currentTime<state.a-.02||audio.currentTime>=state.b-.01))seek(state.a);}
async function playPause(){
  if(!state.duration)return;
  if(!audio.paused){ws.pause();return;}
  preparePlay();
  try{await ws.play();}catch(e){status('No se pudo reproducir. Pulsa Abrir y vuelve a cargar el archivo.');}
}
function enforceLoop(){
  if(!state.loop||audio.paused||audio.seeking||!state.duration||loopSeeking)return;
  if(audio.currentTime>=state.b-.003){
    const now=performance.now();
    if(now-lastLoopTrigger<50)return;
    lastLoopTrigger=now;loopSeeking=true;seek(state.a);
    setTimeout(()=>{loopSeeking=false;},130);
  }
}
function tick(){state.raf=0;updateTime();enforceLoop();if(!audio.paused)state.raf=requestAnimationFrame(tick);}
audio.addEventListener('play',()=>{updatePlayUI();if(!state.raf)tick();});
audio.addEventListener('pause',()=>{updatePlayUI();if(state.raf)cancelAnimationFrame(state.raf);state.raf=0;});
audio.addEventListener('timeupdate',()=>{updateTime();enforceLoop();});
audio.addEventListener('seeked',()=>{loopSeeking=false;updateTime();});
audio.addEventListener('ended',()=>{if(state.loop&&state.duration){seek(state.a);ws.play().catch(()=>status('Pulsa reproducir para continuar.'));}else updatePlayUI();});
audio.addEventListener('ratechange',()=>{if(state.duration&&!state.loading){const actual=Math.round(audio.playbackRate*100);if(actual!==state.rate)status('El navegador ajustó la velocidad efectiva a '+actual+'%.');}});
regions.on('region-created',region=>{
  if(syncing||!state.duration)return;
  syncing=true;if(state.region&&state.region!==region&&!state.region.isRemoved)state.region.remove();syncing=false;
  state.region=region;state.markerId=null;setBounds(region.start,region.end,{activate:true});renderMarkers();
});
regions.on('region-update',region=>{if(syncing||region!==state.region)return;state.a=sec(region.start);state.b=sec(region.end);renderBounds();});
regions.on('region-updated',region=>{if(syncing||region!==state.region)return;state.markerId=null;setBounds(region.start,region.end,{activate:true});renderMarkers();});
regions.on('region-clicked',(region,e)=>{e.stopPropagation();});
ws.on('error',err=>{if(!state.loading)status('Error de audio: '+(err?.message||'formato no compatible'));});
ws.on('interaction',()=>updateTime());

function setZoom(level){
  if(!state.duration)return;
  const lv=clamp(Number(level)||0,0,5);
  ui.zoom.value=lv;const x=Math.pow(2,lv);
  const w=ui.waveFrame.clientWidth;
  if(lv===0){ws.zoom(0);ws.setScroll(0);}else{ws.zoom(Math.max(1,(w/state.duration)*x));ws.setScrollTime(Math.max(0,audio.currentTime-state.duration/x/2));}
  ui.zoomLabel.textContent=(Math.round(x*10)/10)+'×';
}

// IndexedDB stores only files explicitly saved by the user.
const DB='sololab-local-v1'; let dbPromise;
function db(){
  if(!('indexedDB' in window))return Promise.reject(new Error('Almacenamiento local no disponible.'));
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('Base de datos bloqueada.'));});
  return dbPromise;
}
async function getTracks(){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('tracks','readonly');const r=t.objectStore('tracks').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function getTrack(id){const d=await db();return new Promise((resolve,reject)=>{const r=d.transaction('tracks','readonly').objectStore('tracks').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function dbWrite(kind,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('tracks','readwrite');const s=t.objectStore('tracks');if(kind==='delete')s.delete(value);else s.put(value);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||new Error('Escritura interrumpida.'));});}
async function saveTrack(){
  if(!state.file)return;
  const id=state.key; const file=state.file;
  ui.saveBtn.disabled=true;
  try{
    await dbWrite('put',{id,blob:file,name:file.name,type:file.type,lastModified:file.lastModified||0,added:Date.now(),duration:state.duration});
    if(id===state.key){state.saved=true;ui.saveBtn.title='Guardada en el dispositivo';status('Canción guardada en este dispositivo.');}
  }catch(e){status('No se pudo guardar: almacenamiento lleno o no disponible.');}
  finally{if(id===state.key)ui.saveBtn.disabled=false;}
}
function elem(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
async function renderLibrary(){
  ui.libraryList.replaceChildren(elem('p','muted','Cargando biblioteca…'));
  try{
    const tracks=(await getTracks()).sort((a,b)=>b.added-a.added);
    ui.libraryList.replaceChildren();
    if(!tracks.length){ui.libraryList.append(elem('p','muted','Todavía no has guardado canciones.'));return;}
    tracks.forEach(track=>{
      const row=elem('div','library-row');
      const open=elem('button','library-select');open.append(elem('span','',track.name.replace(/\.[^.]+$/,'')),elem('span','',bytes(track.blob.size)+' · '+format(track.duration)));
      open.onclick=async()=>{ui.libraryDialog.close();const rec=await getTrack(track.id);if(rec)await loadFile(new File([rec.blob],rec.name,{type:rec.type,lastModified:rec.lastModified}),track.id,true);};
      const del=elem('button','delete-btn','×');del.setAttribute('aria-label','Eliminar '+track.name);
      del.onclick=async()=>{if(!confirm('¿Eliminar la copia guardada en este dispositivo? Tu archivo original no cambia.'))return;try{await dbWrite('delete',track.id);if(state.key===track.id)state.saved=false;renderLibrary();}catch{status('No se pudo eliminar la copia.');}};
      row.append(open,del);ui.libraryList.append(row);
    });
  }catch(e){ui.libraryList.replaceChildren(elem('p','muted','La biblioteca no está disponible en este navegador.'));}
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
  ws.pause();state.duration=0;state.loop=false;state.a=0;state.b=0;state.markers=[];state.markerId=null;state.region=null;state.saved=false;
  syncing=true;regions.clearRegions();syncing=false;
  ui.aInput.value=ui.bInput.value='00:00.000';ui.loopLength.textContent='Duración —';ui.timeNow.textContent=ui.timeTotal.textContent='00:00.000';setSwitch(ui.loopToggle,false);renderMarkers();enable(false);ui.zoom.value=0;ui.zoomLabel.textContent='1×';updatePlayUI();
}
async function loadFile(file,key=keyFor(file),saved=false){
  if(!file)return;
  if(file.size>250*1024*1024){status('Archivo demasiado grande para la versión móvil (límite 250 MB). Utiliza audio comprimido.');return;}
  if(file.size===0){status('El archivo está vacío.');return;}
  const id=++state.loadId;state.loading=true;resetPlayer();state.file=file;state.key=key;state.saved=saved;
  ui.filename.textContent=title(file);ui.fileMeta.textContent=bytes(file.size)+' · Analizando';ui.loading.hidden=false;ui.emptyWave.hidden=true;ui.loadingText.textContent='Analizando audio…';status('Preparando la forma de onda…');
  try{
    await ws.loadBlob(file);
    if(id!==state.loadId)return;
    const d=ws.getDuration();if(!Number.isFinite(d)||d<=0)throw new Error('Duración no disponible');
    state.duration=d;const old=readLocal(sessionKey(),{});
    state.markers=Array.isArray(old.markers)?old.markers.filter(m=>m.a>=0&&m.b>m.a&&m.b<=d+.01):[];
    state.pitch=old.pitch!==false;setSwitch(ui.pitchToggle,state.pitch);
    state.rate=clamp(old.rate||100,25,150);setRate(state.rate,false);
    state.loop=old.loop===true;
    setBounds(clamp(old.a||0,0,d),clamp(old.b??Math.min(10,d),0,d),{persist:false});
    setZoom(0);seek(0);enable(true);ui.fileMeta.textContent=bytes(file.size)+' · '+format(d)+(saved?' · Guardada':'');
    ui.saveBtn.title=saved?'Guardada en el dispositivo':'Guardar canción';
    renderMarkers();remember();status('Arrastra en la onda para seleccionar, o pulsa A y B.');
  }catch(e){
    if(id!==state.loadId)return;
    resetPlayer();state.file=null;state.key=null;ui.filename.textContent='No se pudo abrir';ui.fileMeta.textContent='Prueba con MP3, WAV o M4A compatible';ui.emptyWave.hidden=false;status('El navegador no pudo decodificar este archivo.');
  }finally{if(id===state.loadId){state.loading=false;ui.loading.hidden=true;}}
}

ui.openBtn.onclick=()=>ui.file.click();
ui.file.onchange=()=>{const f=ui.file.files?.[0];ui.file.value='';if(f)loadFile(f);};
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
ui.clearLoop.onclick=()=>{state.loop=false;state.markerId=null;setBounds(0,Math.min(10,state.duration));renderMarkers();};
ui.saveMarker.onclick=()=>{if(!state.duration)return;ui.markerName.value='Loop '+(state.markers.length+1);ui.markerPreview.textContent=format(state.a)+' — '+format(state.b);ui.markerDialog.showModal();ui.markerName.select();};
ui.closeMarker.onclick=()=>ui.markerDialog.close();
ui.markerForm.onsubmit=e=>{e.preventDefault();const name=ui.markerName.value.trim();if(!name)return;const m={id:crypto.randomUUID?.()||String(Date.now()),name,a:state.a,b:state.b,rate:state.rate,pitch:state.pitch};state.markers.push(m);state.markerId=m.id;remember();renderMarkers();ui.markerDialog.close();status('Loop guardado.');};
ui.backToA.onclick=()=>seek(state.a);
ui.back5.onclick=()=>seek(audio.currentTime-5);
ui.forward5.onclick=()=>seek(audio.currentTime+5);
ui.play.onclick=playPause;
ui.stop.onclick=()=>{ws.pause();seek(state.loop?state.a:0);};
ui.speed.oninput=()=>setRate(ui.speed.value);
ui.speedMinus.onclick=()=>setRate(state.rate-5);
ui.speedPlus.onclick=()=>setRate(state.rate+5);
presets.forEach(p=>p.onclick=()=>setRate(p.dataset.rate));
ui.pitchToggle.onclick=()=>setPitch(!state.pitch);
ui.zoom.oninput=()=>setZoom(ui.zoom.value);
ui.zoomOut.onclick=()=>setZoom(Number(ui.zoom.value)-.5);
ui.zoomIn.onclick=()=>setZoom(Number(ui.zoom.value)+.5);
ui.fitBtn.onclick=()=>setZoom(0);
window.addEventListener('resize',()=>{if(state.duration)setZoom(ui.zoom.value);});
document.addEventListener('keydown',e=>{
  if(!state.duration||e.target.closest('input,textarea,button,dialog,[contenteditable]')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='Space'){e.preventDefault();playPause();}
  else if(e.key.toLowerCase()==='a')changeA(audio.currentTime);
  else if(e.key.toLowerCase()==='b')changeB(audio.currentTime);
  else if(e.key.toLowerCase()==='l')toggleLoop();
  else if(e.key==='ArrowLeft'){e.preventDefault();seek(audio.currentTime-1);}
  else if(e.key==='ArrowRight'){e.preventDefault();seek(audio.currentTime+1);}
});
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{ui.offlineStatus.textContent='V1.00 · Offline listo';}).catch(()=>{ui.offlineStatus.textContent='V1.00 · Sin caché';});
}
// Exposes no audio or account data. Static app, no network requests besides its own assets.
