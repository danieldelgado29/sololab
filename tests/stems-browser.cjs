const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 try{
 const ctx=await browser.newContext({viewport:{width:1050,height:1150}});
 let page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE:',m.text().slice(0,300))});
 await page.goto('http://127.0.0.1:8328/');
 // Drop a stereo calibration signal from a standards-compliant DataTransfer.
 const dt=await page.evaluateHandle(()=>{
  const rate=22050,n=rate*10,b=new ArrayBuffer(44+n*4),v=new DataView(b);
  const t=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
  t(0,'RIFF');v.setUint32(4,b.byteLength-8,true);t(8,'WAVE');t(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);t(36,'data');v.setUint32(40,n*4,true);
  for(let i=0;i<n;i++){
   const amp=.2+.15*Math.sin(i/rate*2);
   v.setInt16(44+i*4,Math.round(amp*11000*Math.sin(2*Math.PI*440*i/rate)),true);v.setInt16(46+i*4,Math.round(amp*8000*Math.sin(2*Math.PI*330*i/rate)),true);
  }
  const dt=new DataTransfer();dt.items.add(new File([b],'Calibración estéreo.wav',{type:'audio/wav'}));return dt;
 });
 // Simulate the existing V1 library before app opens its upgraded database.
 await page.evaluate(async dtArg=>{
   const f=dtArg.files[0];
   await new Promise((resolve,reject)=>{
    const req=indexedDB.open('sololab-local-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'});
    req.onsuccess=()=>{const d=req.result,t=d.transaction('tracks','readwrite');t.objectStore('tracks').put({id:'legacy-track',blob:f,name:'Canción anterior.wav',type:'audio/wav',lastModified:1,added:1,duration:10});t.oncomplete=()=>{d.close();resolve();};t.onabort=()=>reject(t.error);};
    req.onerror=()=>reject(req.error);
   });
 },dt);
 await page.locator('body').dispatchEvent('dragenter',{dataTransfer:dt});
 assert(await page.locator('#dropOverlay').isVisible());
 await page.locator('#waveFrame').dispatchEvent('drop',{dataTransfer:dt});
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&!document.querySelector('#separateBtn').disabled);
 assert.equal(await page.locator('#filename').innerText(),'Calibración estéreo');
 assert(await page.locator('#dropOverlay').isHidden());
 assert.equal(await page.locator('#timeTotal').innerText(),'00:10.000');
 // Select exactly two seconds; the worker processes five seconds with context.
 for(const [id,val] of [['#aInput','00:03.000'],['#bInput','00:05.000']]){
  await page.locator(id).fill(val);await page.locator(id).press('Enter');
 }
 await page.locator('#speedChoice').selectOption('80');
 await page.locator('#separateBtn').click();
 let last='';
 const end=Date.now()+300000;
 while(Date.now()<end){
  if(await page.locator('#stemMessage').isVisible())throw Error(await page.locator('#stemMessage').innerText());
  if(await page.locator('#stemResults').isVisible()&&await page.locator('#play').isEnabled()&&(await page.locator('#timeTotal').innerText())==='00:02.000')break;
  const next=await page.locator('#stemStatus').innerText();if(next!==last){console.log(next);last=next;}
  await page.waitForTimeout(1000);
 }
 assert(await page.locator('#stemResults').isVisible(),'model not completed');
 assert.equal(await page.locator('#timeTotal').innerText(),'00:02.000');
 assert.equal(await page.locator('#speedValue').innerText(),'80');
 assert.equal(await page.locator('#loopToggle').getAttribute('aria-checked'),'true');
 assert.equal(await page.locator('.stem-row').count(),6);
 await page.waitForFunction(()=>document.querySelector('#stemSave').textContent.includes('Guardada'),{},{timeout:30000});
 assert.equal(await page.locator('[data-stem="guitar"] .stem-toggle:not(.mute)').first().getAttribute('aria-pressed'),'true');
 await page.locator('#stemAll').click();await page.waitForFunction(()=>!document.querySelector('#play').disabled);
 assert.equal(await page.locator('.stem-toggle[aria-pressed=true]').count(),0);
 await page.locator('#play').click();await page.waitForTimeout(350);
 await page.locator('[data-stem="vocals"] .mute').click();await page.waitForFunction(()=>!document.querySelector('#play').disabled);
 assert.equal(await page.locator('[data-stem="vocals"] .mute').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#speedValue').innerText(),'80');
 // Save a custom mix, loop, marker and speed, then close the page.
 await page.locator('[data-stem="guitar"] input').evaluate(el=>{el.value='65';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.waitForFunction(()=>!document.querySelector('#play').disabled);
 await page.locator('#speedChoice').selectOption('65');
 for(const [id,val] of [['#aInput','00:00.300'],['#bInput','00:01.300']]){
  await page.locator(id).fill(val);await page.locator(id).press('Enter');
 }
 await page.locator('#saveMarker').click();
 await page.locator('#markerName').fill('Frase guardada');await page.locator('#markerForm button[type=submit]').click();
 await page.locator('#libraryBtn').click();
 await page.waitForFunction(()=>document.querySelectorAll('#stemLibraryList .library-select').length===1);
 assert.equal(await page.locator('#stemLibraryList .library-select').count(),1);
 assert.equal(await page.locator('#libraryList .library-select').count(),2);
 await page.locator('#closeLibrary').click();
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 await page.screenshot({path:'/tmp/sololab-v104-stems.png',fullPage:true});
 await page.close();
 await ctx.setOffline(true);
 page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8328/');
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&!document.querySelector('#stemResults').hidden&&document.querySelector('#timeTotal').textContent==='00:02.000'&&document.querySelector('#stemSave').textContent.includes('Guardada'),{},{timeout:30000});
 assert.equal(await page.locator('#timeTotal').innerText(),'00:02.000');
 assert.equal(await page.locator('#speedValue').innerText(),'65');
 assert.equal(await page.locator('#aInput').inputValue(),'00:00.300');
 assert.equal(await page.locator('#bInput').inputValue(),'00:01.300');
 assert.equal(await page.locator('[data-stem="guitar"] input').inputValue(),'65');
 assert.equal(await page.locator('[data-stem="vocals"] .mute').getAttribute('aria-pressed'),'true');
 assert((await page.locator('#markers').innerText()).includes('Frase guardada'));
 await page.locator('#play').click();await page.waitForTimeout(150);
 await page.locator('#stemBack').click();await page.waitForFunction(()=>!document.querySelector('#play').disabled&&document.querySelector('#timeTotal').textContent==='00:10.000');
 assert.equal(await page.locator('#filename').innerText(),'Calibración estéreo');
 assert.equal(await page.locator('#aInput').inputValue(),'00:03.000');
 assert.equal(await page.locator('#bInput').inputValue(),'00:05.000');
 assert.equal(await page.locator('#speedValue').innerText(),'80');
 // The same original A/B interval is reused without model access, still offline.
 await page.locator('#separateBtn').click();
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&!document.querySelector('#stemResults').hidden&&document.querySelector('#timeTotal').textContent==='00:02.000'&&document.querySelector('#stemSave').textContent.includes('Guardada'),{},{timeout:30000});
 assert.equal(await page.locator('#speedValue').innerText(),'65');
 await page.locator('#stemBack').click();
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&document.querySelector('#timeTotal').textContent==='00:10.000');
 // Library recovery and referential integrity: the original cannot be deleted while stems exist.
 await page.locator('#libraryBtn').click();
 await page.locator('#stemLibraryList .library-select').first().click();
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&!document.querySelector('#stemResults').hidden&&document.querySelector('#timeTotal').textContent==='00:02.000'&&document.querySelector('#stemSave').textContent.includes('Guardada'),{},{timeout:30000});
 await page.locator('#stemBack').click();
 await page.waitForFunction(()=>!document.querySelector('#play').disabled&&document.querySelector('#timeTotal').textContent==='00:10.000');
 await page.locator('#libraryBtn').click();
 await page.waitForFunction(()=>document.querySelectorAll('#stemLibraryList .library-select').length===1);
 page.once('dialog',d=>{assert(d.message().includes('separaciones'));d.accept();});
 await page.locator('#libraryList button[aria-label="Eliminar Calibración estéreo.wav"]').click();
 assert.equal(await page.locator('#libraryList .library-select').count(),2);
 page.once('dialog',d=>d.accept());
 await page.locator('#stemLibraryList .delete-btn').click();
 await page.waitForFunction(()=>document.querySelectorAll('#stemLibraryList .library-select').length===0);
 assert.equal(await page.locator('#libraryList .library-select').count(),2);
 assert.deepEqual(errors,[]);
 console.log('PASS: migrated V1 library; automatic lossless save; close/reopen offline; gain/mute/speed/loop/marker restored; reusing same interval offline; library restore and safe deletion.');
 console.log(process.env.SOLOLAB_FIXTURE?'PASS FIXTURE: browser persistence and six simulated channels (no AI inference).':'PASS REAL MODEL: Finder-style drop, stereo waveform, six HTDemucs stems, mix controls, 80% playback, looping and original restored.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
