const {chromium}=require('playwright');
const assert=require('node:assert/strict');
function wav(){const n=44100*16,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(88200,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE(Math.round(4000*Math.sin(2*Math.PI*440*i/44100)),44+2*i);return b;}
const parse=s=>{const [m,t]=s.split(':');return +m*60+ +t;};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
try{for(const mobile of [false,true]){
 const ctx=await browser.newContext(mobile?{viewport:{width:430,height:932},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}:{viewport:{width:1040,height:1100}});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:8328/');
 await page.locator('#file').setInputFiles({name:'Loop calibration.wav',mimeType:'audio/wav',buffer:wav()});await page.waitForFunction(()=>!document.querySelector('#play').disabled);
 if(mobile){await page.locator('#separateBtn').click();await page.waitForFunction(()=>document.querySelector('#stemSave').textContent.includes('Guardada')&&!document.querySelector('#play').disabled);}
 const time=async()=>parse(await page.locator('#timeNow').innerText());
 const bounds=async()=>[parse(await page.locator('#aInput').inputValue()),parse(await page.locator('#bInput').inputValue())];
 const set=async(a,b)=>{for(const [id,v] of [['#aInput',a],['#bInput',b]]){await page.locator(id).fill('00:'+String(v).padStart(2,'0')+'.000');await page.locator(id).press('Enter');}};
 const drag=async(from,to)=>{
  await page.locator('#cycleLane').scrollIntoViewIfNeeded();const box=await page.locator('#cycleLane').boundingBox(),x=t=>box.x+box.width*t/16,y=box.y+box.height/2;
  await page.mouse.move(x(from),y);await page.mouse.down();await page.mouse.move(x(to),y,{steps:10});await page.mouse.up();await page.waitForTimeout(180);
 };
 const rulerSeek=async(t)=>{await page.locator('#cycleRuler').scrollIntoViewIfNeeded();const b=await page.locator('#cycleRuler').boundingBox();await page.locator('#cycleRuler').click({position:{x:b.width*t/16,y:b.height/2}});};
 await set(2,10);await rulerSeek(4);await page.locator('#play').click();await page.waitForTimeout(200);
 let t=await time();await drag(10,12);let next=await time();assert(next>t&&next<t+1,'expand end: no return to A');assert((await bounds())[1]>11.7);
 t=next;await drag(2,3);next=await time();assert(next>t&&next<t+1,'resize start: no return to A');
 const [a,b]=await bounds();t=next;await drag((a+b)/2,(a+b)/2+3);next=await time();const [a2,b2]=await bounds();
 assert(a2>a+2.7&&next>t&&next<t+1&&next<a2,'move loop ahead of cursor: no forward jump');
 await rulerSeek(12);await page.waitForTimeout(150);t=await time();await drag(b2,10);next=await time();
 assert(next>t&&next<t+1&&next>(await bounds())[1],'shrink B behind cursor: keep playing');
 await page.waitForFunction(()=>{const [m,s]=document.querySelector('#timeNow').textContent.split(':');return +m*60+ +s<11;},{},{timeout:8000});
 const wrapped=await time();assert(wrapped>=a2-.15&&wrapped<10.3,'end of song returns to edited loop');
 assert(!await page.locator('#stopIcon').isHidden());assert.deepEqual(errors,[]);
 console.log('PASS non-seeking loop edits, move ahead / end behind / wrap at natural end',mobile?'mobile worklet':'desktop native');await ctx.close();
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
