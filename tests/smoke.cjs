const { chromium } = require('playwright');
const assert = require('node:assert/strict');
function makeWav(seconds=14){
  // Audio calibration signal only, no music.
  const rate=22050,n=rate*seconds, b=Buffer.alloc(44+n*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++)b.writeInt16LE(Math.round(2000*Math.sin(2*Math.PI*440*i/rate)*(0.55+0.4*Math.sin(i/rate*3))),44+i*2);
  return b;
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE || undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const context=await browser.newContext({viewport:{width:430,height:932},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8328/');
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 assert.equal(await page.title(),'SoloLab');
 await page.locator('#file').setInputFiles({name:'Calibración.wav',mimeType:'audio/wav',buffer:makeWav()});
 await page.waitForFunction(()=>document.querySelector('#play').disabled===false);
 assert.equal(await page.locator('#filename').innerText(),'Calibración');
 assert.equal(await page.locator('#timeTotal').innerText(),'00:14.000');
 await page.locator('#aInput').fill('00:02.000');await page.locator('#aInput').press('Tab');
 await page.locator('#bInput').fill('00:04.000');await page.locator('#bInput').press('Tab');
 assert.equal(await page.locator('#aInput').inputValue(),'00:02.000');
 assert.equal(await page.locator('#bInput').inputValue(),'00:04.000');
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'true');
 await page.locator('[data-rate="50"]').click();assert.equal(await page.locator('#speedValue').innerText(),'50');
 await page.locator('#play').click();await page.waitForTimeout(1200);
 const t1=await page.locator('#timeNow').innerText();
 assert(t1.startsWith('00:02.'),t1);
 await page.waitForTimeout(3500);
 const t2=await page.locator('#timeNow').innerText();
 assert(/^00:0[23]\./.test(t2),t2);
 await page.locator('#play').click();
 await page.locator('#saveMarker').click();await page.locator('#markerName').fill('Fragmento A');await page.locator('#markerForm button[type=submit]').click();
 assert.equal(await page.locator('#markerCount').innerText(),'1');
 await page.locator('#aPlus').click();assert.equal(await page.locator('#aInput').inputValue(),'00:02.050');
 await page.locator('.marker-select').click();assert.equal(await page.locator('#aInput').inputValue(),'00:02.000');
 await page.locator('#saveBtn').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('guardada en'));
 await page.locator('#zoomIn').click();assert.notEqual(await page.locator('#zoomLabel').innerText(),'1×');
 await page.locator('#fitBtn').click();
 await page.screenshot({path:'/tmp/sololab-mobile.png',fullPage:true});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
 await context.setOffline(true);await page.reload();await page.waitForFunction(()=>document.getElementById('offlineStatus').textContent.includes('Offline listo'));
 await page.locator('#libraryBtn').click();await page.locator('.library-select').first().click();await page.waitForFunction(()=>document.querySelector('#play').disabled===false);
 assert.equal(await page.locator('#filename').innerText(),'Calibración');assert.equal(await page.locator('#markerCount').innerText(),'1');assert.equal(await page.locator('#speedValue').innerText(),'50');
 assert.deepEqual(errors,[]);
 await browser.close();console.log('PASS: importación, duración, loop, reproducción 50%, guardado de marcador, ajustes, zoom y recarga offline.');
})().catch(e=>{console.error(e);process.exit(1);});
