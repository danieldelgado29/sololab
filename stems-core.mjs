// Audio utilities for local, six-stem HTDemucs inference and synchronized practice mixing.
export const SAMPLE_RATE=44100;
export const SEGMENT=343980;
export const STEMS=['drums','bass','other','vocals','guitar','piano'];
export const LABELS={drums:'Batería',bass:'Bajo',other:'Otros',vocals:'Voz',guitar:'Guitarra',piano:'Piano'};
export const LIMIT=30;

// Fixed-length model input, padded at the end. Weighted overlap-add reconstructs
// a continuous result without hard seams or division by zero at either end.
export async function separateChunks(left,right,infer,progress=()=>{},segment=SEGMENT){
  if(!left.length||left.length!==right.length)throw Error('Audio estéreo inválido.');
  const n=left.length,overlap=Math.floor(segment/4),stride=segment-overlap;
  const count=1+Math.ceil(Math.max(0,n-segment)/stride);
  const out=STEMS.map(()=>[new Float32Array(n),new Float32Array(n)]);
  const weight=new Float32Array(n),chunk=new Float32Array(2*segment);
  for(let i=0;i<count;i++){
    const start=i*stride,len=Math.min(segment,n-start);
    chunk.fill(0);
    chunk.set(left.subarray(start,start+len),0);
    chunk.set(right.subarray(start,start+len),segment);
    progress(i,count);
    const data=await infer(chunk,segment);
    if(!(data instanceof Float32Array)||data.length!==STEMS.length*2*segment)throw Error('El modelo devolvió un formato de pistas inesperado.');
    for(let s=0;s<len;s++){
      const w=Math.min(1,i>0?(s+1)/Math.max(1,overlap):1,i<count-1?(segment-s)/Math.max(1,overlap):1);
      weight[start+s]+=w;
      for(let k=0;k<STEMS.length;k++){
        const l=data[(k*2)*segment+s],r=data[(k*2+1)*segment+s];
        if(!Number.isFinite(l)||!Number.isFinite(r))throw Error('El modelo produjo muestras no válidas.');
        out[k][0][start+s]+=l*w;out[k][1][start+s]+=r*w;
      }
    }
  }
  for(let i=0;i<n;i++){
    for(const [l,r] of out){l[i]/=weight[i];r[i]/=weight[i];}
  }
  progress(count,count);
  return out;
}
export function mixStems(stems,settings){
  const n=stems[0][0].length,l=new Float32Array(n),r=new Float32Array(n);
  const anySolo=settings.some(x=>x.solo);
  for(let k=0;k<stems.length;k++){
    const s=settings[k];if(s.mute||(anySolo&&!s.solo)||s.gain===0)continue;
    const [a,b]=stems[k];
    for(let i=0;i<n;i++){l[i]+=a[i]*s.gain;r[i]+=b[i]*s.gain;}
  }
  // Preserve relative gain; attenuate only when the sum would clip.
  let peak=1;
  for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
  return [l,r,peak];
}
export function encodeWave(left,right,peak=1){
  const n=left.length,b=new ArrayBuffer(44+n*4),v=new DataView(b);
  const ascii=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  ascii(0,'RIFF');v.setUint32(4,b.byteLength-8,true);ascii(8,'WAVE');ascii(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,SAMPLE_RATE,true);v.setUint32(28,SAMPLE_RATE*4,true);
  v.setUint16(32,4,true);v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,n*4,true);
  for(let i=0;i<n;i++){
    const x=Math.max(-1,Math.min(1,left[i]/peak)),y=Math.max(-1,Math.min(1,right[i]/peak));
    v.setInt16(44+4*i,Math.round(x*(x<0?32768:32767)),true);
    v.setInt16(46+4*i,Math.round(y*(y<0?32768:32767)),true);
  }
  return new Blob([b],{type:'audio/wav'});
}
