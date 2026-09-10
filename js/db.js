const DB_NAME='ressnote';
const DB_VERSION=1;
let dbPromise=null;

function openDB(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB_NAME,DB_VERSION);
    req.onupgradeneeded=e=>{
      const db=e.target.result;
      if(!db.objectStoreNames.contains('projects')){
        db.createObjectStore('projects',{keyPath:'id'});
      }
      if(!db.objectStoreNames.contains('databases')){
        const s=db.createObjectStore('databases',{keyPath:'id'});
        s.createIndex('projectId','projectId',{unique:false});
      }
      if(!db.objectStoreNames.contains('files')){
        const s=db.createObjectStore('files',{keyPath:'id'});
        s.createIndex('projectId','projectId',{unique:false});
      }
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return dbPromise;
}

function tx(store,mode,fn){
  return openDB().then(db=>new Promise((resolve,reject)=>{
    const t=db.transaction(store,mode);
    const st=t.objectStore(store);
    let result;
    try{result=fn(st);}
    catch(err){reject(err);return;}
    t.oncomplete=()=>resolve(result&&result._value!==undefined?result._value:null);
    t.onerror=()=>reject(t.error);
    t.onabort=()=>reject(t.error||new Error('Transaction aborted'));
  }));
}

function reqVal(request){
  request._value=null;
  const orig=request.onsuccess;
  request.onsuccess=e=>{
    request._value=e.target.result;
    if(orig)orig.call(request,e);
  };
  return request;
}

const idb={
  listProjects(){return tx('projects','readonly',s=>reqVal(s.getAll()));},
  getProject(id){return tx('projects','readonly',s=>reqVal(s.get(id)));},
  putProject(p){return tx('projects','readwrite',s=>s.put(p));},
  deleteProject(id){
    return Promise.all([
      idb.listDatabases(id).then(dbs=>Promise.all(dbs.map(d=>idb.deleteDatabase(d.id)))),
      idb.listFiles(id).then(fs=>Promise.all(fs.map(f=>idb.deleteFile(f.id))))
    ]).then(()=>tx('projects','readwrite',s=>s.delete(id)));
  },
  listDatabases(projectId){return tx('databases','readonly',s=>reqVal(s.index('projectId').getAll(projectId)));},
  getDatabase(id){return tx('databases','readonly',s=>reqVal(s.get(id)));},
  putDatabase(rec){rec.updatedAt=Date.now();return tx('databases','readwrite',s=>s.put(rec));},
  deleteDatabase(id){return tx('databases','readwrite',s=>s.delete(id));},
  listFiles(projectId){return tx('files','readonly',s=>reqVal(s.index('projectId').getAll(projectId)));},
  getFile(id){return tx('files','readonly',s=>reqVal(s.get(id)));},
  putFile(f){f.updatedAt=Date.now();return tx('files','readwrite',s=>s.put(f));},
  deleteFile(id){return tx('files','readwrite',s=>s.delete(id));},
  async projectUsage(projectId){
    const [dbs,files]=await Promise.all([idb.listDatabases(projectId),idb.listFiles(projectId)]);
    let bytes=0;
    dbs.forEach(d=>{bytes+=d.data?d.data.byteLength:0;});
    files.forEach(f=>{bytes+=(f.content||'').length+(f.versions||[]).reduce((a,v)=>a+v.content.length,0);});
    return {bytes,dbs:dbs.length,files:files.length};
  }
};

export default idb;
export {openDB};
