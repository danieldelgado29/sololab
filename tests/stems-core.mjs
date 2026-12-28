import assert from 'node:assert/strict';
import {separateChunks,mixStems,encodeWave,STEMS,prepareLiveStems,encodeStemChannels} from '../stems-core.mjs';
const l=Float32Array.from({length:103},(_,i)=>Math.sin(i*.2)),r=Float32Array.from(l,x=>x*.6);
const test=await separateChunks(l,r,async(data,n)=>{
 const output=new Float32Array(STEMS.length*2*n);
 for(let k=0;k<STEMS.length;k++)for(let i=0;i<2*n;i++)output[k*2*n+i]=data[i]*(k+1);
 return output;
},()=>{},32);
for(let k=0;k<6;k++)for(let i=0;i<l.length;i++){
 assert(Math.abs(test[k][0][i]-l[i]*(k+1))<1e-5);
 assert(Math.abs(test[k][1][i]-r[i]*(k+1))<1e-5);
}
const settings=STEMS.map((s,i)=>({solo:s==='guitar',mute:false,gain:.5}));
const [a,b,peak]=mixStems(test,settings);
for(let i=0;i<l.length;i++)assert(Math.abs(a[i]-2.5*l[i])<1e-5);
const wav=encodeWave(a,b,peak),dv=new DataView(await wav.arrayBuffer());
assert.equal(dv.getUint32(24,true),44100);assert.equal(dv.getUint16(22,true),2);assert.equal(dv.getUint32(40,true),l.length*4);
assert.equal(peak>1,true);
settings[4].mute=true;settings[4].solo=true;assert(mixStems(test,settings)[0].every(x=>x===0));
console.log('PASS: overlap-add without seams, six-track layout, sample-aligned gain/solo/mute, clipping protection, 44.1 kHz stereo WAV.');

const live=prepareLiveStems(test),multi=new DataView(await encodeStemChannels(test,live.peak).arrayBuffer());
assert.equal(multi.getUint16(20,true),65534);assert.equal(multi.getUint16(22,true),12);assert.equal(multi.getUint16(32,true),24);assert.equal(multi.getUint32(64,true),l.length*24);
for(let i=0;i<l.length;i++)for(let k=0;k<12;k++)assert(Math.abs(multi.getInt16(68+i*24+k*2,true)/32768-test[Math.floor(k/2)][k%2][i]/live.peak)<.0001);
console.log('PASS: discrete twelve-channel PCM, six aligned stereo pairs, constant safe headroom.');
