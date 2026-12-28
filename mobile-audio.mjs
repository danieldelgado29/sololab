import {createEqChain,normalizeEq} from './eq.mjs?v=1.07';
// Media-like clock for WaveSurfer. The actual audio lives in one AudioWorklet.
class StemClock extends EventTarget{
 constructor(engine,duration){super();this.engine=engine;this.duration=duration;this.readyState=4;this.paused=true;this.ended=false;this.seeking=false;this._time=0;this._rate=1;this._pitch=true;this.seq=0;this.src='';this.volume=1;this.muted=false;this.error=null;}
 emit(type){this.dispatchEvent(new Event(type));}
 get currentSrc(){return this.src;}
 canPlayType(){return 'probably';}
 removeAttribute(n){if(n==='src')this.src='';}
 load(){}
 get currentTime(){return this._time;}
 set currentTime(t){this._time=Math.max(0,Math.min(this.duration,t||0));this.ended=false;this.seeking=true;this.emit('seeking');this.engine.send({type:'seek',time:this._time,seq:++this.seq});this.seeking=false;this.emit('seeked');this.emit('timeupdate');}
 get playbackRate(){return this._rate;}
 set playbackRate(v){this._rate=v;this.engine.send({type:'rate',rate:v,pitch:this._pitch});this.emit('ratechange');}
 get preservesPitch(){return this._pitch;}
 set preservesPitch(p){this._pitch=!!p;this.engine.send({type:'rate',rate:this._rate,pitch:this._pitch});}
 async play(){
  await this.engine.unlock();
  if(!this.paused)return;
  this.paused=false;this.ended=false;this.engine.send({type:'play',seq:++this.seq});this.emit('play');this.emit('playing');
 }
 pause(){if(this.paused)return;this.paused=true;this.engine.send({type:'pause',seq:++this.seq});this.emit('pause');}
 onClock(m){if(m.seq!==this.seq)return;this._time=m.time;this.emit('timeupdate');if(m.ended){this.ended=true;this.paused=true;this.emit('ended');}}
}
export class MobilePracticeAudio{
 constructor(){this.kind='worklet';this.eq=normalizeEq();this.loopState={a:0,b:0,on:false};}
 init(stems,peak,rate,eq,settings){
  const C=globalThis.AudioContext||globalThis.webkitAudioContext;
  this.ctx=new C({latencyHint:'playback'});
  if(!this.ctx.audioWorklet||!globalThis.AudioWorkletNode){this.dispose();throw Error('AudioWorklet no disponible');}
  this.clock=new StemClock(this,stems[0][0].length/rate);this.rate=rate;
  this.eq=normalizeEq(eq);this.settings=settings.map(s=>({...s}));
  // Copy the persisted PCM before Play; transfer only the copies, never the library.
  this.channels=stems.flat().map(ch=>{const copy=new Float32Array(ch.length);for(let i=0;i<ch.length;i++)copy[i]=ch[i]/peak;return copy;});
  return this;
 }
 async createGraph(){
  // Safari may not start the AudioWorkletGlobalScope while the context is
  // suspended. Call resume synchronously in the Play gesture BEFORE addModule.
  await this.ctx.audioWorklet.addModule('./mobile-worklet.js?v=1.07');
  if(this.disposed)throw Error('Reproductor cerrado');
  this.node=new AudioWorkletNode(this.ctx,'sololab-stems',{numberOfInputs:0,numberOfOutputs:6,outputChannelCount:[2,2,2,2,2,2]});
  this.gains=Array.from({length:6},()=>this.ctx.createGain());
  this.chain=createEqChain(this.ctx);
  for(let k=0;k<6;k++){
   if(k===4){this.node.connect(this.chain.input,k,0);this.chain.output.connect(this.gains[k]);}
   else this.node.connect(this.gains[k],k,0);
   this.gains[k].connect(this.ctx.destination);
  }
  this.node.port.onmessage=e=>{if(e.data.type==='clock')this.clock?.onClock(e.data);};
  this.node.addEventListener('processorerror',()=>{
   this.clock.error=Error('El motor de audio móvil se interrumpió.');this.clock.paused=true;this.clock.emit('pause');this.clock.emit('error');
  });
  const ch=this.channels;
  this.node.port.postMessage({type:'load',channels:ch,length:ch[0].length,sampleRate:this.rate},ch.map(x=>x.buffer));this.channels=null;
  this.chain.update(this.eq,false);this.updateMix(this.settings,false);
  this.send({type:'rate',rate:this.clock.playbackRate,pitch:this.clock.preservesPitch});
  this.send({type:'loop',...this.loopState});
  this.send({type:'seek',time:this.clock.currentTime,seq:this.clock.seq});
 }
 send(m){this.node?.port.postMessage(m);}
 unlock(){
  if(this.disposed)return Promise.reject(Error('Reproductor cerrado'));
  if(this.clock?.error)return Promise.reject(this.clock.error);
  if(this.startPromise)return this.startPromise.then(()=>this.ctx.state==='running'?undefined:this.ctx.resume());
  const resumed=this.ctx.state==='running'?Promise.resolve():this.ctx.resume();
  this.startPromise=resumed.then(()=>this.createGraph());
  return this.startPromise;
 }
 setLoop(a,b,on){this.loopState={a,b,on};this.send({type:'loop',a,b,on});}
 update(eq){this.eq=normalizeEq(eq);this.chain?.update(this.eq);}
 updateMix(settings,smooth=true){
  this.settings=settings.map(s=>({...s}));if(!this.gains)return;
  const solo=settings.some(s=>s.solo),t=this.ctx.currentTime;
  this.gains.forEach((g,i)=>{const s=settings[i],v=s&&!s.mute&&(!solo||s.solo)?s.gain:0;g.gain.cancelScheduledValues(t);if(smooth)g.gain.setTargetAtTime(v,t,.008);else g.gain.value=v;});
 }
 dispose(){this.disposed=true;this.clock?.pause();this.node?.disconnect();this.node?.port.close();this.channels=null;if(this.ctx&&this.ctx.state!=='closed')this.ctx.close().catch(()=>{});}
}
