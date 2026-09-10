'use strict';

importScripts('../shared/utils.js','../../vendor/pyodide.js');

let pyodide=null;
let loadPromise=null;
let currentProjectId=null;
let sharedBuf=null;

function post(msg,transfer){
  self.postMessage(msg,transfer||[]);
}
function respond(requestId,payload,transfer){
  post(Object.assign({type:'resp',requestId},payload),transfer);
}

const textEnc=new TextEncoder();
const textDec=new TextDecoder();

function readLineSync(){
  if(!sharedBuf)return '';
  const head=new Int32Array(sharedBuf,0,2);
  Atomics.store(head,0,-1);
  post({type:'need-input'});
  let cur=-1;
  for(;;){
    Atomics.wait(head,0,cur,250);
    cur=Atomics.load(head,0);
    if(cur>=0)break;
  }
  const len=Math.min(Atomics.load(head,1),2000);
  if(len<=0)return '';
  const tmp=new Uint8Array(len);
  tmp.set(new Uint8Array(sharedBuf,8,len));
  return textDec.decode(tmp);
}

self.rnInputSync=function(promptText){
  promptText=String(promptText==null?'':promptText);
  if(promptText.length)post({type:'stdout',text:promptText});
  return readLineSync();
};

function initEngine(){
  if(loadPromise)return loadPromise;
  loadPromise=loadPyodide({
    indexURL:'../../vendor/',
    stdout:s=>post({type:'stdout',text:String(s)}),
    stderr:s=>post({type:'stderr',text:String(s)})
  }).then(py=>{
    pyodide=py;
    try{
      pyodide.runPython(`
import sys, builtins
try:
    import js as _js
except ImportError:
    _js = None
if _js is not None and hasattr(_js, "rnInputSync"):
    _ask = _js.rnInputSync
    def _rn_input(prompt=""):
        return _ask(str(prompt))
    builtins.input = _rn_input
else:
    def _rn_input(prompt=""):
        raise RuntimeError("input() isn't available here - assign the value to a variable instead, e.g. name = 'Aarav'")
    builtins.input = _rn_input
`);
    }catch(e){}
    return py;
  });
  return loadPromise;
}

function syncFiles(files){
  if(!pyodide||!files)return;
  let dir='/home/pyodide';
  try{pyodide.FS.mkdirTree(dir);}catch(e){}
  files.forEach(f=>{
    try{
      const name=String(f.name||'').replace(/[^\w.\-]/g,'_');
      if(!/\.py$/i.test(name))return;
      pyodide.FS.writeFile(dir+'/'+name,f.content||'',{encoding:'utf8'});
    }catch(e){}
  });
}

self.onmessage=e=>{
  const m=e.data;
  const rid=m.requestId;
  Promise.resolve().then(async()=>{
    switch(m.type){
      case 'init':{
        if(m.sab)sharedBuf=m.sab;
        self.rnReadlineSync=readLineSync;
        await initEngine();
        respond(rid,{ok:true,version:pyodide.runPython('import sys;sys.version.split()[0]')});
        break;
      }
      case 'run':{
        await initEngine();
        currentProjectId=m.projectId||currentProjectId;
        syncFiles(m.files);
        post({type:'runstart'});
        let ok=true,error=null;
        const t0=performance.now();
        try{
          await pyodide.loadPackagesFromImports(m.code||'');
          pyodide.runPython(m.code||'');
        }catch(err){
          ok=false;
          error=String(err&&err.message||err);
        }
        const durationMs=Math.max(0,Math.round((performance.now()-t0)*100)/100);
        post({type:'done',ok,error,durationMs,requestId:rid});
        respond(rid,{ok,error,durationMs});
        break;
      }
      case 'repl':{
        await initEngine();
        post({type:'runstart'});
        let ok=true,error=null,result=null;
        try{
          await pyodide.loadPackagesFromImports(m.code||'');
          const res=pyodide.runPythonAsync?await pyodide.runPythonAsync(m.code||''):pyodide.runPython(m.code||'');
          result=res===undefined||res===null?null:String(res);
        }catch(err){
          ok=false;
          error=String(err&&err.message||err);
        }
        respond(rid,{ok,error,result});
        break;
      }
      case 'reset':{
        await initEngine();
        try{pyodide.globals.clear();}catch(e){}
        try{pyodide.runPython('__name__="__main__"');}catch(e){}
        respond(rid,{ok:true});
        break;
      }
      case 'fs':{
        await initEngine();
        try{
          const op=m.op;
          if(op==='list'){
            const dir=m.path||pyodide.FS.cwd();
            const names=pyodide.FS.readdir(dir).filter(n=>n!=='.'&&n!=='..');
            const entries=names.map(n=>{
              let isDir=false;
              try{isDir=pyodide.FS.isDir(pyodide.FS.stat(dir+'/'+n).mode);}catch(e){}
              return n+(isDir?'/':'');
            }).sort();
            respond(rid,{ok:true,cwd:pyodide.FS.cwd(),entries});
          }else if(op==='read'){
            respond(rid,{ok:true,text:pyodide.FS.readFile(m.path,{encoding:'utf8'})});
          }else if(op==='write'){
            pyodide.FS.writeFile(m.path,m.text||'',{encoding:'utf8'});
            respond(rid,{ok:true});
          }else if(op==='chdir'){
            pyodide.FS.chdir(m.path);
            respond(rid,{ok:true,cwd:pyodide.FS.cwd()});
          }else if(op==='cwd'){
            respond(rid,{ok:true,cwd:pyodide.FS.cwd()});
          }else if(op==='unlink'){
            pyodide.FS.unlink(m.path);
            respond(rid,{ok:true});
          }else{
            throw new Error('unknown fs op: '+op);
          }
        }catch(err){
          respond(rid,{ok:false,error:String(err&&(err.message||err))});
        }
        break;
      }
      default:
        throw new Error('Unknown message type: '+m.type);
    }
  }).catch(err=>respond(rid,{error:String(err&&err.message||err)}));
};
