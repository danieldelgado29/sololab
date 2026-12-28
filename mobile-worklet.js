// Single-clock playback of six local stereo PCM stems. No HTML media seeks,
// decoding or graphics run on this render thread. WSOLA uses a shared alignment
// across all channels so the separated instruments remain in phase.
class SoloLabStemProcessor extends AudioWorkletProcessor {
 constructor(){
  super();this.ch=[];this.length=0;this.pos=0;this.playing=false;this.rate=1;this.pitch=true;this.sourceRate=44100;
  this.loop=false;this.a=0;this.b=0;this.deferred=false;this.seq=0;this.count=0;
  this.hop=Math.round(sampleRate*.024);this.overlap=Math.round(sampleRate*.012);this.phase=0;this.grain=0;this.prev=null;
  this.port.onmessage=e=>this.message(e.data);
 }
 message(m){
  switch(m.type){
   case 'load':this.ch=m.channels;this.length=m.length;this.sourceRate=m.sampleRate;this.step=this.sourceRate/sampleRate;this.b=this.length;this.pos=0;this.resetGrain();break;
   case 'play':this.seq=m.seq;this.playing=true;if(this.pos>=this.length)this.pos=0;this.resetGrain();this.report();break;
   case 'pause':this.seq=m.seq;this.playing=false;this.report();break;
   case 'seek':this.seq=m.seq;this.pos=Math.max(0,Math.min(this.length,m.time*this.sourceRate));this.deferred=this.loop&&this.pos>=this.b;this.resetGrain();this.report();break;
   case 'rate':this.rate=Math.max(.25,Math.min(1.5,m.rate));this.pitch=m.pitch;this.resetGrain();break;
   case 'loop':this.loop=m.on;this.a=Math.round(m.a*this.sourceRate);this.b=Math.round(m.b*this.sourceRate);this.deferred=this.loop&&this.pos>=this.b;break;
  }
 }
 resetGrain(){this.grain=this.pos;this.prev=null;this.phase=0;}
 report(ended=false){this.port.postMessage({type:'clock',seq:this.seq,time:this.pos/this.sourceRate,playing:this.playing,ended});}
 read(ch,p){
  // Linear interpolation also handles AudioContext hardware rates != 44.1 kHz.
  if(this.loop&&!this.deferred&&p>=this.b&&this.b>this.a)p=this.a+(p-this.b)%(this.b-this.a);
  if(p<0||p>=this.length)return 0;
  const i=Math.floor(p),x=ch[i]||0;return x+((ch[i+1]??x)-x)*(p-i);
 }
 boundary(){return this.loop&&!this.deferred?Math.min(this.length,this.b):this.length;}
 align(target,previous){
  // Bounded normalized correlation of the guitar guide; all 12 channels use
  // exactly the same grain offset. Skip silent guide windows.
  const ref=this.ch[8],end=this.boundary(),radius=Math.round(this.sourceRate*.007),len=Math.round(this.overlap*this.step);
  let best=target,scoreBest=-Infinity,refPower=0;
  for(let j=0;j<len;j+=8){const x=this.read(ref,previous+j);refPower+=x*x;}
  if(refPower<1e-7)return target;
  const lo=Math.max(0,Math.floor(target-radius)),hi=Math.min(this.length-1,Math.ceil(target+radius));
  for(let p=lo;p<=hi;p+=4){
   if(p+len>=end)continue;
   let dot=0,power=0;
   for(let j=0;j<len;j+=8){const x=this.read(ref,previous+j),y=ref[p+j]||0;dot+=x*y;power+=y*y;}
   const score=dot/Math.sqrt(Math.max(1e-16,power*refPower))-.025*Math.abs(p-target)/Math.max(1,radius);
   if(score>scoreBest){scoreBest=score;best=p;}
  }
  return best;
 }
 process(inputs,outputs){
  if(!this.playing||this.ch.length!==12)return true;
  const n=outputs[0][0].length,step=this.step,advance=step*this.rate,stretch=this.pitch&&Math.abs(this.rate-1)>.00001;
  for(let i=0;i<n;i++){
   const end=this.boundary();
   if(this.pos>=end){
    if(this.loop&&this.b>this.a){this.pos=this.a;this.deferred=false;this.resetGrain();}
    else{this.pos=this.length;this.playing=false;this.report(true);break;}
   }
   let p=this.pos,q=0,blend=1;
   if(stretch){
    if(this.phase>=this.hop){this.prev=this.grain+this.hop*step;this.grain=this.align(this.pos,this.prev);this.phase=0;}
    p=this.grain+this.phase*step;
    if(this.prev!==null&&this.phase<this.overlap){q=this.prev+this.phase*step;blend=this.phase/this.overlap;}
    this.phase++;
   }
   for(let k=0;k<6;k++){
    const out=outputs[k];if(!out?.length)continue;
    for(let c=0;c<2;c++){
     const x=this.ch[k*2+c];let value=this.read(x,p);
     if(blend<1)value=blend*value+(1-blend)*this.read(x,q);
     out[c][i]=value;
    }
   }
   this.pos+=advance;
  }
  if(++this.count%8===0)this.report();
  return true;
 }
}
registerProcessor('sololab-stems',SoloLabStemProcessor);
