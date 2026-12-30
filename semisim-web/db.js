const DB='semisim-dashboard-v1';
function req(r){return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export async function open(){
 const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('samples',{keyPath:'seq'});r.result.createObjectStore('meta');};return req(r);
}
function done(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
export async function load(db){let tx=db.transaction(['meta','samples'],'readonly');const state=req(tx.objectStore('meta').get('state'));const all=req(tx.objectStore('samples').getAll());return {state:await state, history:await all};}
export async function save(db,state,sample){const tx=db.transaction(['meta','samples'],'readwrite');const finish=done(tx);tx.objectStore('meta').put(state,'state');if(sample){const st=tx.objectStore('samples');st.put(sample);if(sample.seq>1800)st.delete(IDBKeyRange.upperBound(sample.seq-1800));}await finish;}
export async function latest(db,seq){return req(db.transaction('samples').objectStore('samples').get(seq));}
export async function reset(db){const tx=db.transaction(['meta','samples'],'readwrite');const p=done(tx);tx.objectStore('meta').clear();tx.objectStore('samples').clear();await p;}
