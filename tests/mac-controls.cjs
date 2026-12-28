const {chromium}=require('playwright');
const assert=require('node:assert/strict');
function wav(){
 const rate=22050,n=rate*24,b=Buffer.alloc(44+n*2);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(2000*Math.sin(i*2*Math.PI*440/rate)),44+2*i);
 return b;
}
function parse(s){const [m,x]=s.split(':');return Number(m)*60+Number(x)}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 try{
 const context=await browser.newContext({viewport:{width:1024,height:1100}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8328/');
 await page.locator('#file').setInputFiles({name:'Prueba local.wav',mimeType:'audio/wav',buffer:wav()});
 await page.waitForFunction(()=>!document.querySelector('#play').disabled);
 const lane=await page.locator('#cycleLane').boundingBox();
 await page.mouse.move(lane.x+lane.width*.25,lane.y+lane.height/2);await page.mouse.down();
 await page.mouse.move(lane.x+lane.width*.50,lane.y+lane.height/2,{steps:12});await page.mouse.up();
 const bounds=async()=>[await page.locator('#aInput').inputValue(),await page.locator('#bInput').inputValue()];
 const ab=await bounds();
 await page.locator('#cycleSelection').click();
 assert(await page.locator('#cycleSelection').isVisible());
 assert((await page.locator('#cycleSelection').getAttribute('class')).includes('inactive'));
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'false');
 assert.deepEqual(await bounds(),ab);
 // Re-enable with same selection, then disable while playing.
 await page.locator('#cycleSelection').click();
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'true');
 assert(!(await page.locator('#cycleSelection').getAttribute('class')).includes('inactive'));
 assert.deepEqual(await bounds(),ab);
 for(const expected of [95,90,85,80]){await page.locator('#speedMinus').click();assert.equal(await page.locator('#speedValue').innerText(),String(expected));}
 await page.locator('#speedChoice').selectOption('95');assert.equal(await page.locator('#speedValue').innerText(),'95');
 assert.equal(await page.locator('#speed').getAttribute('step'),'5');
 await page.locator('#speedPlus').click();assert.equal(await page.locator('#speedValue').innerText(),'100');
 await page.locator('#play').click();await page.waitForFunction(()=>!document.querySelector('#stopIcon').hasAttribute('hidden'));
 assert(await page.locator('#playIcon').isHidden());
 await page.locator('#speedMinus').focus();await page.keyboard.press('Space');
 await page.waitForFunction(()=>!document.querySelector('#playIcon').hasAttribute('hidden'));
 assert.equal(await page.locator('#speedValue').innerText(),'100');
 const stopped=await page.locator('#timeNow').innerText();
 await page.waitForTimeout(200);assert.equal(await page.locator('#timeNow').innerText(),stopped);
 await page.keyboard.press('Space');await page.waitForFunction(()=>!document.querySelector('#stopIcon').hasAttribute('hidden'));
 await page.locator('#cycleSelection').click();
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'false');
 // Playback should cross B without looping.
 await page.locator('#waveFrame').click({position:{x:(await page.locator('#waveFrame').boundingBox()).width*.49,y:45}});
 await page.waitForFunction(b=>{const [m,s]=document.querySelector('#timeNow').textContent.split(':');return +m*60+ +s>b+.15;},parse(ab[1]),{timeout:4000});
 await page.keyboard.press('Space');await page.waitForFunction(()=>!document.querySelector('#playIcon').hasAttribute('hidden'));
 // Ctrl-wheel from actual Chromium input: waveform zoom, no document zoom.
 const cdp=await context.newCDPSession(page),box=await page.locator('#waveFrame').boundingBox();
 const pageScale=await page.evaluate(()=>({scale:visualViewport.scale,width:innerWidth}));
 await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:box.x+box.width*.5,y:box.y+box.height*.5,deltaX:0,deltaY:-125,modifiers:2});
 await page.waitForFunction(()=>document.querySelector('#zoomLabel').textContent==='2×');
 assert.deepEqual(await page.evaluate(()=>({scale:visualViewport.scale,width:innerWidth})),pageScale);
 assert.deepEqual(await bounds(),ab);
 await page.locator('#fitBtn').click();
 // Safari's GestureEvent path (simulated independently of actual Safari hardware).
 const prevented=await page.evaluate(()=>{
  const rect=document.querySelector('#waveFrame').getBoundingClientRect();
  return ['gesturestart','gesturechange','gestureend'].map((type,i)=>{
   const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(e,{scale:{value:i===0?1:2},clientX:{value:rect.left+rect.width/2},clientY:{value:rect.top+rect.height/2}});
   return !document.querySelector('#waveFrame').dispatchEvent(e);
  });
 });
 assert.deepEqual(prevented,[true,true,true]);assert.equal(await page.locator('#zoomLabel').innerText(),'2×');
 await page.locator('#fitBtn').click();assert.equal(await page.locator('#zoomLabel').innerText(),'1×');
 await page.locator('#cycleSelection').click();assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'true');
 await page.locator('#saveMarker').click();await page.locator('#markerName').fill('Test');await page.keyboard.press('Space');await page.keyboard.type('loop');
 assert.equal(await page.locator('#markerName').inputValue(),'Test loop');
 await page.locator('#closeMarker').click();
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'/tmp/sololab-v102-desktop.png',fullPage:true});
 console.log('PASS: ciclo gris reversible, límites A/B, reproducción más allá de B, velocidad 5%, Space después de controles, iconos, zoom Ctrl+wheel y GestureEvent, campo de texto.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
