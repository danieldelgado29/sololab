const { chromium }=require('playwright');
const assert=require('node:assert/strict');
function wav(seconds=24){
 const rate=22050,n=rate*seconds,b=Buffer.alloc(44+2*n);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*440*i/rate)*(0.5+0.4*Math.sin(i/rate*3))),44+i*2);
 return b;
}
function parse(s){const [m,x]=s.split(':');return Number(m)*60+Number(x);}
const approx=(v,exp,tolerance=.15)=>assert(Math.abs(v-exp)<tolerance,`${v} != ${exp} (±${tolerance})`);
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const context=await browser.newContext({viewport:{width:430,height:932},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8328/');
 await page.locator('#file').setInputFiles({name:'Calibración local.wav',mimeType:'audio/wav',buffer:wav()});
 await page.waitForFunction(()=>!document.getElementById('play').disabled);
 const lane=await page.locator('#cycleLane').boundingBox();
 const box=await page.locator('#waveFrame').boundingBox();
 const times=async()=>[parse(await page.locator('#aInput').inputValue()),parse(await page.locator('#bInput').inputValue())];
 const drag=async(x1,x2)=>{
  await page.mouse.move(lane.x+lane.width*x1,lane.y+lane.height/2);await page.mouse.down();await page.mouse.move(lane.x+lane.width*x2,lane.y+lane.height/2,{steps:12});await page.mouse.up();
 };
 // Create 6–12 seconds from the upper strip; the waveform is no longer the selection surface.
 await drag(.25,.5); let [a,b]=await times();approx(a,6);approx(b,12);
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'true');
 let rect=await page.locator('#cycleSelection').boundingBox();approx(rect.x,lane.x+lane.width*.25,3);approx(rect.width,lane.width*.25,3);
 // Move the complete fragment and resize the right handle.
 await drag(.375,.5);[a,b]=await times();approx(a,9);approx(b,15);
 await drag(.622,.75);[a,b]=await times();approx(a,9);approx(b,18);
 // Speed changes wall-time without changing A/B.
 await page.locator('[data-rate="50"]').click();assert.equal(await page.locator('#speedValue').innerText(),'50');
 const [a0,b0]=await times();const durationText=await page.locator('#loopRealTime').innerText();approx(parse(durationText.split('%: ')[1]),(b0-a0)*2,.01);
 // Seeking inside the wave does not accidentally change the cycle:
 await page.locator('#waveFrame').click({position:{x:box.width*.5,y:box.height/2}});assert.deepEqual(await times(),[a0,b0]);approx(parse(await page.locator('#timeNow').innerText()),12,.2);
 await page.locator('#play').click();await page.waitForTimeout(1000);
 assert(parse(await page.locator('#timeNow').innerText())<13);
 await page.locator('#play').click();
 // Real two-finger input from mobile CDP: double the distance about the center.
 const cdp=await context.newCDPSession(page);
 const x=box.x+box.width*.5,y=box.y+box.height*.5;
 const fingers=(gap)=>[{x:x-gap/2,y,id:0},{x:x+gap/2,y,id:1}];
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(80)});
 for(const gap of [90,110,130,150,160]){
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(gap)});
  await page.waitForTimeout(45);
 }
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(250);
 assert.equal(await page.locator('#zoomLabel').innerText(),'2×');
 assert.deepEqual(await times(),[a0,b0]);
 // Midpoint still anchored and cycle projected into the zoomed view.
 let r=await page.locator('#cycleSelection').boundingBox();const vLeft=lane.x+lane.width*(a0-6)/12;approx(r.x,vLeft,4);
 assert(r.width>rect.width,'cycle should expand visually when zooming');
 // Pinch back to fit.
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(160)});
 for(const gap of [140,120,100,80]){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(gap)});await page.waitForTimeout(45);}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(250);
 assert.equal(await page.locator('#zoomLabel').innerText(),'1×');
 // Cancel and set a new cycle, now use touch gestures rather than mouse.
 await page.locator('#clearLoop').click();await page.waitForTimeout(80);
 const lx=lane.x+lane.width*.1,ex=lane.x+lane.width*.3,ly=lane.y+lane.height*.5;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:lx,y:ly,id:0}]});
 for(let j=1;j<=8;j++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:lx+(ex-lx)*j/8,y:ly,id:0}]});}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(150);
 [a,b]=await times();approx(a,2.4);approx(b,7.2);
 await page.screenshot({path:'/tmp/sololab-v101-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await browser.close();console.log('PASS: barra superior, arrastre de loop, mover selección, ajustar borde, velocidad, onda independiente, pinch real de 2 dedos 1×→2×→1×, selección táctil, alineación y sin errores.');
})().catch(e=>{console.error(e);process.exit(1)});
