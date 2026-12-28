const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 try{
  for(const dual of [false,true]){
   const ctx=await browser.newContext({viewport:dual?{width:430,height:932}:{width:1040,height:1100},...(dual?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',isMobile:true,hasTouch:true}:{})});
   await ctx.addInitScript(()=>{
    // Inspect the real audible mix after Web Audio routing, not just the UI.
    const connect=AudioNode.prototype.connect,create=AudioContext.prototype.createMediaElementSource;
    window.eqProbe={media:[],taps:[],offline:0,filters:0,mobile:0};
    const Worklet=window.AudioWorkletNode;
    window.AudioWorkletNode=new Proxy(Worklet,{construct(target,args,newTarget){if(args[1]==='sololab-stems')window.eqProbe.mobile++;return Reflect.construct(target,args,newTarget);}});
    window.eqProbe.playback=()=>{
     const {media,mobile}=window.eqProbe;
     if(media[0])return {src:media[0].src,paused:media[0].paused,time:media[0].currentTime,rate:media[0].playbackRate,drift:Math.max(0,...media.slice(1).map(el=>Math.abs(media[0].currentTime-el.currentTime)))};
     const [m,s]=document.querySelector('#timeNow').textContent.split(':');
     return {src:'worklet-'+mobile,paused:!document.querySelector('#playIcon').hasAttribute('hidden'),time:+m*60+ +s,rate:+document.querySelector('#speedValue').textContent/100,drift:0};
    };
    const Offline=window.OfflineAudioContext;
    window.OfflineAudioContext=new Proxy(Offline,{construct(target,args,newTarget){window.eqProbe.offline++;return Reflect.construct(target,args,newTarget);}});
    const makeFilter=BaseAudioContext.prototype.createBiquadFilter;
    BaseAudioContext.prototype.createBiquadFilter=function(){window.eqProbe.filters++;return makeFilter.call(this);};
    window.eqProbe.startMonitor=async()=>{
      const an=window.eqProbe.taps[0],context=an.context;
      const source="class Probe extends AudioWorkletProcessor {constructor(){super();this.blocks=0;this.silent=0;this.port.onmessage=()=>this.port.postMessage({blocks:this.blocks,silent:this.silent});}process(inputs){const c=inputs[0]?.[0];if(c?.length){this.blocks++;let sum=0;for(const x of c)sum+=x*x;if(sum/c.length<1e-8)this.silent++;}return true;}} registerProcessor('sololab-continuity',Probe);";
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      await context.audioWorklet.addModule(url);URL.revokeObjectURL(url);
      const node=new AudioWorkletNode(context,'sololab-continuity');connect.call(an,node);connect.call(node,context.destination);
      window.eqProbe.monitor=node;
      window.eqProbe.readMonitor=()=>new Promise(resolve=>{node.port.onmessage=e=>resolve(e.data);node.port.postMessage(' read');});
    };
    AudioContext.prototype.createMediaElementSource=function(el){window.eqProbe.media.push(el);return create.call(this,el);};
    AudioNode.prototype.connect=function(dest,...args){
     if(dest instanceof AudioDestinationNode&&this.context instanceof AudioContext){
      let tap=window.eqProbe.taps.find(t=>t.context===this.context);
      if(!tap){tap=this.context.createAnalyser();tap.fftSize=8192;tap.smoothingTimeConstant=.05;connect.call(tap,dest);window.eqProbe.taps.push(tap);}
      return connect.call(this,tap,...args);
     }
     return connect.call(this,dest,...args);
    };
   });
   let page=await ctx.newPage();const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
   await page.goto('http://127.0.0.1:8328/');
   const dt=await page.evaluateHandle(async()=>{
    const {encodeWave}=await import('/stems-core.mjs?v=1.07'),x=Float32Array.from({length:44100*8},(_,i)=>.1*Math.sin(i*2*Math.PI*440/44100));
    const d=new DataTransfer();d.items.add(new File([encodeWave(x,x)],'EQ calibration.wav',{type:'audio/wav'}));return d;
   });
   await page.locator('#waveFrame').dispatchEvent('drop',{dataTransfer:dt});
   await page.waitForFunction(()=>!document.querySelector('#separateBtn').disabled);
   await page.locator('#separateBtn').click();
   await page.waitForFunction(()=>document.querySelector('#stemSave').textContent.includes('Guardada')&&!document.querySelector('#play').disabled,{},{timeout:30000});
   await page.locator('#stemAll').click();await page.waitForFunction(()=>!document.querySelector('#play').disabled);
   await page.locator('#speedChoice').selectOption('80');
   await page.locator('#play').click();await page.waitForTimeout(500);
   await page.evaluate(()=>window.eqProbe.startMonitor());
   await page.locator('.guitar-eq-btn').scrollIntoViewIfNeeded();
   await page.waitForTimeout(150);
   const stats=()=>page.evaluate(async()=>({offline:window.eqProbe.offline,filters:window.eqProbe.filters,mediaSrc:window.eqProbe.playback().src,paused:window.eqProbe.playback().paused,clock:window.eqProbe.playback().time,ctx:window.eqProbe.taps[0].context.state,scroll:scrollY,layout:document.documentElement.scrollHeight,...await window.eqProbe.readMonitor()}));
   const start=await stats();
   if(dual)assert.equal(await page.evaluate(()=>window.eqProbe.mobile),1,'actual mobile AudioWorklet active, not stereo fallback');
   await page.locator('.guitar-eq-btn').click();assert(await page.locator('#guitarEq').isVisible());
   await page.waitForTimeout(300);await page.locator('#eqClose').click();
   await page.waitForTimeout(100);await page.locator('.guitar-eq-btn').click();await page.waitForTimeout(300);
   const finish=await stats();console.log('LIVE OPEN/CLOSE',dual?'mobile single clock':'12-channel',{audioBlocks:finish.blocks-start.blocks,silentBlocks:finish.silent-start.silent,contexts:finish.offline-start.offline,filters:finish.filters-start.filters,clockAdvanced:finish.clock-start.clock,layoutDelta:finish.layout-start.layout});
   assert.equal(finish.offline,start.offline,'opening does not construct an audio context');
   assert.equal(finish.filters,start.filters,'opening does not construct audio filters');
   assert.equal(finish.layout,start.layout,'opening does not reflow the player');
   assert.equal(finish.mediaSrc,start.mediaSrc);assert(!finish.paused&&finish.ctx==='running');
   assert(finish.clock>start.clock+.4&&finish.blocks-start.blocks>100,'audio render clock advances during panel openings');
   assert(finish.silent-start.silent<=2,'no silent render blocks while opening/closing EQ');
   // Compare pure curve math against native digital biquad response, outside opening test.
   const responseError=await page.evaluate(async()=>{
    const {normalizeEq,createEqChain,eqResponseDb}=await import('/eq.mjs?v=1.07');
    const eq=normalizeEq({hp:{on:true,freq:80},lp:{on:true,freq:8000},bands:[{freq:500,gain:7,q:2},{freq:2500,gain:-10,q:3}]});
    const ctx=new OfflineAudioContext(1,1,48000),chain=createEqChain(ctx);chain.update(eq,false);
    const freqs=Float32Array.from({length:120},(_,i)=>20*1000**(i/119)),m=new Float32Array(120),p=new Float32Array(120),db=new Float64Array(120);
    for(const filter of chain.filters){filter.getFrequencyResponse(freqs,m,p);for(let i=0;i<db.length;i++)db[i]+=20*Math.log10(Math.max(1e-9,m[i]));}
    const model=eqResponseDb(eq,freqs,48000);return Math.max(...db.map((d,i)=>Math.abs(d-model[i])));
   });assert(responseError<.08,'mathematical response matches native filters: '+responseError);
   console.log('PASS opening/closing during audible playback and analytical response');
   const inspect=()=>page.evaluate(()=>{
    const {media,taps}=window.eqProbe,an=taps[0],f=new Float32Array(an.frequencyBinCount);an.getFloatFrequencyData(f);
    const band=hz=>{const i=Math.round(hz*an.fftSize/an.context.sampleRate);return Math.max(...f.slice(i-4,i+5));};
    return {guitar:band(440),backing:band(1320),...window.eqProbe.playback()};
   });
   const before=await inspect();console.log(dual?'Mobile worklet':'12-channel', 'before',before);assert(before.guitar>-65&&before.backing>-65,'both guitar and backing audible');
   // An actual bell node cuts only the guitar; live editing must keep the source/clock.
   await page.locator('#eqAdd').click();await page.locator('#eqFreq').fill('440');await page.locator('#eqGain').fill('-18');await page.locator('#eqQ').fill('4');
   await page.waitForTimeout(500);const after=await inspect();console.log('after',after);
   assert(after.guitar<before.guitar-12,'guitar band cut by >12dB');
   assert(Math.abs(after.backing-before.backing)<3,'backing remains unfiltered');
   assert(!after.paused&&after.src===before.src&&after.time>before.time+.15&&after.rate===.8,'continuous playback at reduced rate');
   if(dual)assert(after.drift<.12,'single mobile clock stays aligned');
   // Mute and volume while playing: no media reload, pause, or interruption.
   await page.locator('#eqClose').click();
   const bass=page.locator('[data-stem="bass"]');
   await bass.locator('input').evaluate(el=>{el.value='25';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.waitForTimeout(220);const lower=await inspect();
   assert(lower.backing<after.backing-9&&Math.abs(lower.guitar-after.guitar)<3,'live volume changes only bass');
   assert(!lower.paused&&lower.src===before.src&&lower.time>after.time,'mixer volume does not pause/reload');
   await bass.locator('.mute').click();await page.waitForTimeout(260);const muted=await inspect();
   assert(muted.backing<lower.backing-20,'live mute silences bass');
   assert(!muted.paused&&muted.src===before.src&&muted.time>lower.time,'mute does not pause/reload');
   await bass.locator('.mute').click();await bass.locator('input').evaluate(el=>{el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.waitForTimeout(240);const restored=await inspect();
   assert(Math.abs(restored.backing-before.backing)<3,'unmute and gain restore bass');
   assert(!restored.paused&&restored.src===before.src,'unmute remains continuous');
   await page.locator('#stemGuitar').click();await page.waitForTimeout(220);const solo=await inspect();
   console.log('solo spectrum',solo);assert(solo.backing<before.backing-20&&!solo.paused&&solo.src===before.src,'solo guitar is instantaneous');
   await page.locator('#stemAll').click();await page.waitForTimeout(240);
   assert(Math.abs((await inspect()).backing-before.backing)<3,'all stems restored without source reload');
   console.log('PASS volume, mute, unmute and solo live without media reload');
   await page.locator('.guitar-eq-btn').click();
   const rendered=await page.evaluate(async()=>{
    const {normalizeEq,renderEqualized}=await import('/eq.mjs?v=1.07');
    const tone=hz=>Float32Array.from({length:44100},(_,i)=>.1*Math.sin(2*Math.PI*hz*i/44100));
    const g=tone(440),o=tone(1320),eq=normalizeEq({bands:[{freq:440,gain:-18,q:4}]});
    const [l]=await renderEqualized([g,g],[o,o],eq,44100);
    const amp=hz=>{let x=0,y=0;for(let i=22050;i<l.length;i++){x+=l[i]*Math.cos(2*Math.PI*hz*i/44100);y+=l[i]*Math.sin(2*Math.PI*hz*i/44100);}return 2*Math.hypot(x,y)/22050;};
    return {guitar:amp(440),backing:amp(1320)};
   });assert(rendered.guitar<.018&&Math.abs(rendered.backing-.1)<.001,'export EQ applies only to guitar');
   await page.locator('#eqBypass').click();await page.waitForTimeout(350);
   const bypass=await inspect();assert(Math.abs(bypass.guitar-before.guitar)<3,'bypass restores guitar');await page.locator('#eqBypass').click();
   await page.locator('#eqHp').click();await page.locator('#eqFreq').fill('120');await page.locator('#eqLp').click();await page.locator('#eqFreq').fill('5000');
   // Canvas node creation and dragging.
   const graph=page.locator('.eq-graph');await graph.scrollIntoViewIfNeeded();const box=await graph.boundingBox();
   await page.mouse.click(box.x+box.width*.75,box.y+50);
   await page.mouse.move(box.x+box.width*.75,box.y+50);await page.mouse.down();await page.mouse.move(box.x+box.width*.69,box.y+80,{steps:8});await page.mouse.up();
   assert(Number(await page.locator('#eqGain').inputValue())>0);
   await page.locator('#eqRemove').click();
   await page.screenshot({path:dual?'/tmp/sololab-eq-mobile.png':'/tmp/sololab-eq-desktop.png',fullPage:true});
   await page.locator('#eqClose').click();
   if(dual){
    // 100% speed and real repeated A–B boundaries in the single audio render clock.
    await page.locator('#speedChoice').selectOption('100');
    for(const [id,val] of [['#aInput','00:00.800'],['#bInput','00:01.800']]){await page.locator(id).fill(val);await page.locator(id).press('Enter');}
    await page.locator('#backToA').click();await page.waitForTimeout(200);
    await page.locator('.guitar-eq-btn').click();await page.waitForTimeout(150);
    const a=await stats();await page.waitForTimeout(2300);const b=await stats();
    console.log('Mobile 100% short loop with EQ open',b.blocks-a.blocks,'blocks,',b.silent-a.silent,'silent');
    assert(b.blocks-a.blocks>600&&b.silent-a.silent<=2,'continuous render across repeated mobile loops');
    assert(b.clock>=.75&&b.clock<1.85&&!b.paused);
    await page.locator('#eqClose').click();
   }
   await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
   await page.close();await ctx.setOffline(true);page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:8328/');await page.waitForFunction(()=>document.querySelector('#stemSave').textContent.includes('Guardada')&&!document.querySelector('#play').disabled,{},{timeout:30000});
   await page.locator('.guitar-eq-btn').click();assert.equal(await page.locator('#eqHp').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#eqLp').getAttribute('aria-pressed'),'true');
   const prefs=await page.evaluate(()=>{const id=JSON.parse(localStorage.getItem('sololab:last-separation-v1'));return JSON.parse(localStorage.getItem('sololab:stem-prefs:'+id)).eq;});
   assert.equal(prefs.hp.freq,120);assert.equal(prefs.lp.freq,5000);assert.equal(prefs.bands.length,1);assert.equal(prefs.bands[0].gain,-18);assert.equal(prefs.bands[0].freq,440);assert.equal(prefs.bands[0].q,4);
   await page.locator('#eqReset').click();assert.equal(await page.locator('#eqHp').getAttribute('aria-pressed'),'false');
   assert.deepEqual(errors,[]);await ctx.close();
   console.log('PASS guitar-only live EQ, filters, draggable nodes, bypass, saved/offline',dual?'mobile AudioWorklet':'12-channel single-clock');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
