// Version 2 adds small separation records and a separate store for PCM, preserving
// the original song library (tracks) and never loading every separation's audio.
const DB='sololab-local-v1';
let dbPromise;
export function db(){
  if(!('indexedDB' in window))return Promise.reject(new Error('Almacenamiento local no disponible.'));
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,2);let rejected=false;
    req.onupgradeneeded=()=>{
      const d=req.result;
      if(!d.objectStoreNames.contains('tracks'))d.createObjectStore('tracks',{keyPath:'id'});
      if(!d.objectStoreNames.contains('separations')){
        const s=d.createObjectStore('separations',{keyPath:'id'});s.createIndex('trackId','trackId',{unique:false});
      }
      if(!d.objectStoreNames.contains('stemAudio'))d.createObjectStore('stemAudio',{keyPath:'id'});
    };
    req.onsuccess=()=>{
      const d=req.result;
      if(rejected){d.close();return;}
      d.onversionchange=()=>{d.close();dbPromise=null;};
      resolve(d);
    };
    const fail=e=>{rejected=true;dbPromise=null;reject(e);};
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(new Error('Cierra las otras ventanas de SoloLab para actualizar la biblioteca.'));
  });
  return dbPromise;
}
export async function getRecord(store,id){
  const d=await db();return new Promise((resolve,reject)=>{
    const r=d.transaction(store,'readonly').objectStore(store).get(id);
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
}
export async function listRecords(store){
  const d=await db();return new Promise((resolve,reject)=>{
    const r=d.transaction(store,'readonly').objectStore(store).getAll();
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
}
export async function putTrack(record){
  const d=await db();return new Promise((resolve,reject)=>{
    const t=d.transaction('tracks','readwrite');t.objectStore('tracks').put(record);
    t.oncomplete=resolve;t.onabort=()=>reject(t.error||new Error('Escritura interrumpida.'));
  });
}
export async function deleteTrack(id){
  const d=await db();return new Promise((resolve,reject)=>{
    const t=d.transaction(['tracks','separations'],'readwrite');
    let dependent=false;
    const count=t.objectStore('separations').index('trackId').count(id);
    count.onsuccess=()=>{if(count.result){dependent=true;t.abort();}else t.objectStore('tracks').delete(id);};
    t.oncomplete=resolve;
    t.onabort=()=>reject(dependent?new Error('Esta canción tiene separaciones guardadas. Elimínalas primero.'):t.error||new Error('No se pudo eliminar la canción.'));
  });
}
export async function saveSeparatedProject(meta,stems,track){
  const d=await db();return new Promise((resolve,reject)=>{
    const t=d.transaction(['tracks','separations','stemAudio'],'readwrite');
    t.oncomplete=resolve;
    t.onabort=()=>reject(t.error||new Error('No se pudo guardar la separación.'));
    try{
      const tracks=t.objectStore('tracks'),read=tracks.get(track.id);
      read.onsuccess=()=>{if(!read.result)tracks.put(track);};
      t.objectStore('separations').put(meta);
      t.objectStore('stemAudio').put({id:meta.id,stems});
    }catch(e){try{t.abort();}catch{}reject(e);}
  });
}
export async function deleteSeparatedProject(id){
  const d=await db();return new Promise((resolve,reject)=>{
    const t=d.transaction(['separations','stemAudio'],'readwrite');
    t.objectStore('separations').delete(id);t.objectStore('stemAudio').delete(id);
    t.oncomplete=resolve;t.onabort=()=>reject(t.error||new Error('No se pudo eliminar la separación.'));
  });
}
export async function saveProjectPrefs(id,prefs){
  const d=await db();return new Promise((resolve,reject)=>{
    const t=d.transaction('separations','readwrite'),s=t.objectStore('separations'),r=s.get(id);
    r.onsuccess=()=>{if(r.result)s.put({...r.result,prefs});};
    t.oncomplete=resolve;t.onabort=()=>reject(t.error||new Error('No se pudieron guardar los ajustes.'));
  });
}
