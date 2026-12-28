// Runs the actual WebKit (WPE Linux) audio render path, independently of
// Safari's hardware and UI. The input is generated test tones, not music.
const {webkit}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{const browser=await webkit.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:430,height:932},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message));page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text())});
 await page.goto('http://127.0.0.1:8328/');
 await page.evaluate(async()=>{
  const {MobilePracticeAudio}=await import('/mobile-audio.mjs?v=1.07');
  const n=44100*4,stems=Array.from({length:6},(_,k)=>[Float32Array.from({length:n},(_,i)=>k===4?.12*Math.sin(2*Math.PI*440*i/44100):k===1?.12*Math.sin(2*Math.PI*1320*i/44100):0),Float32Array.from({length:n},(_,i)=>k===4?.12*Math.sin(2*Math.PI*550*i/44100):k===1?.12*Math.sin(2*Math.PI*1650*i/44100):0)]);
  const engine=new MobilePracticeAudio().init(stems,1,44100,{},Array.from({length:6},()=>({gain:1,solo:false,mute:false})));
  window.testEngine=engine;
  const nativeConnect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(dest,...args){if(dest===engine.ctx.destination){
    let tap=window.testAnalyser;if(!tap){tap=engine.ctx.createAnalyser();tap.fftSize=8192;tap.smoothingTimeConstant=.05;nativeConnect.call(tap,dest);window.testAnalyser=tap;}
    return nativeConnect.call(this,tap,...args);
  }return nativeConnect.call(this,dest,...args);};
  engine.setLoop(.5,2,true);engine.clock.currentTime=.5;
  const button=document.createElement('button');button.id='testPlay';button.style='position:fixed;top:12px;left:12px;z-index:99999';button.textContent='Start test';
  button.onclick=async()=>{try{await engine.clock.play();button.textContent='RUNNING';}catch(e){button.textContent='ERROR '+e.message;}};document.body.append(button);
 });
 await page.locator('#testPlay').click();await page.waitForFunction(()=>document.querySelector('#testPlay').textContent!=='Start test',{},{timeout:15000});
 console.log('ENGINE',await page.locator('#testPlay').innerText());assert.equal(await page.locator('#testPlay').innerText(),'RUNNING');
 await page.waitForTimeout(800);
 const info=()=>page.evaluate(()=>{let e=window.testEngine,a=window.testAnalyser,f=new Float32Array(a.frequencyBinCount);a.getFloatFrequencyData(f);const band=hz=>{const i=Math.round(hz*a.fftSize/a.context.sampleRate);return Math.max(...f.slice(i-3,i+4));};return {clock:e.clock.currentTime,state:e.ctx.state,guitar:band(440),bass:band(1320),rate:e.clock.playbackRate};});
 const before=await info();console.log('WEBKIT live',before);assert(before.clock>.65&&before.guitar>-65&&before.bass>-65);
 await page.evaluate(()=>window.testEngine.update({bands:[{freq:440,gain:-18,q:4}]}));await page.waitForTimeout(400);
 const after=await info();console.log('WEBKIT EQ',after,await page.evaluate(()=>{const f=window.testEngine.chain.filters[1];return [f.type,f.frequency.value,f.gain.value,f.Q.value]}));assert(after.guitar<before.guitar-12&&Math.abs(after.bass-before.bass)<3);
 await page.evaluate(()=>window.testEngine.clock.playbackRate=.5);await page.waitForTimeout(650);
 const slow=await info();console.log('WEBKIT 50%',slow);assert(slow.rate===.5&&slow.guitar>-85&&slow.bass>-65&&slow.clock>=.5&&slow.clock<2.05);
 await page.evaluate(()=>window.testEngine.dispose());console.log('PASS WebKit single-clock live EQ and reduced speed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
