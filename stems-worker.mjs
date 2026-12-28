// HTDemucs 6-stem ONNX, MIT license. Model and runtime are loaded only on request.
// Audio is never uploaded: the only remote requests are static model/runtime assets.
import {separateChunks,STEMS} from './stems-core.mjs?v=1.03';
const MODEL='https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx';
const MODEL_BYTES=136428532;
const SHA256='7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869';
const RUNTIME='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const message=(text,value=null)=>postMessage({type:'progress',text,value});
async function valid(data){
  if(data.byteLength!==MODEL_BYTES)return false;
  const digest=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')===SHA256;
}
async function model(){
  let cache;
  try{cache=await caches.open('sololab-models-v1');const cached=await cache.match(MODEL);if(cached){message('Verificando modelo guardado…');const data=await cached.arrayBuffer();if(await valid(data))return data;await cache.delete(MODEL);}}catch{/* Private browsing or storage quota: online loading remains possible. */}
  message('Descargando modelo de 136 MB…',0);
  const response=await fetch(MODEL,{credentials:'omit'});
  if(!response.ok)throw Error('No se pudo descargar el modelo (HTTP '+response.status+').');
  let data;
  if(response.body){
    const reader=response.body.getReader(),buffer=new Uint8Array(MODEL_BYTES);let offset=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if(offset+value.length>buffer.length)throw Error('Tamaño inesperado del modelo.');
      buffer.set(value,offset);offset+=value.length;
      message('Descargando modelo · '+Math.round(offset/1e6)+' / 136 MB',offset/MODEL_BYTES);
    }
    if(offset!==MODEL_BYTES)throw Error('Descarga del modelo incompleta.');
    data=buffer.buffer;
  }else data=await response.arrayBuffer();
  message('Verificando modelo…');
  if(!(await valid(data)))throw Error('No coincide la integridad del modelo. Inténtalo de nuevo.');
  if(cache){try{await cache.put(MODEL,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}));}catch{/* Cache is optional. */}}
  return data;
}
self.onmessage=async e=>{
  let session;
  try{
    let bytes=await model();
    message('Cargando motor ONNX…');
    const ort=await import(RUNTIME+'ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths=RUNTIME;
    ort.env.wasm.numThreads=1; // GitHub Pages does not send COOP/COEP.
    ort.env.wasm.proxy=false; // Already inside a dedicated Worker.
    // Constant-folding the large fp16-weight graph can exhaust WASM memory.
    // Disabled optimizations and memory arenas passed the real six-stem browser test.
    session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm'],graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false});
    bytes=null;
    if(!session.inputNames.includes('mix')||!session.outputNames.includes('stems'))throw Error('El modelo no tiene las entradas y salidas esperadas.');
    const {left,right,trimStart,trimLength}=e.data;
    const stems=await separateChunks(left,right,async (data,n)=>{
      const input=new ort.Tensor('float32',data,[1,2,n]);
      const result=await session.run({mix:input});
      const output=result.stems;
      const arr=output.data;
      const dims=output.dims;
      if(dims.length!==4||dims[0]!==1||dims[1]!==STEMS.length||dims[2]!==2||dims[3]!==n)throw Error('Forma de salida ONNX inesperada.');
      return arr;
    },(i,n)=>message('Separando instrumentos · '+i+' / '+n,i/n));
    const trimmed=stems.map(pair=>pair.map(a=>a.slice(trimStart,trimStart+trimLength)));
    await session.release();session=null;
    postMessage({type:'complete',stems:trimmed},trimmed.flat().map(x=>x.buffer));
  }catch(err){
    if(session)try{await session.release();}catch{}
    postMessage({type:'error',text:typeof err==='number'?'El motor no pudo reservar memoria para este modelo.':err?.message||String(err)});
  }
};
