'use strict';

let bootError=null;
try{
  importScripts('../shared/utils.js','../../vendor/sql-wasm.js');
}catch(e){
  bootError='importScripts failed: '+String(e&&(e.message||e));
}
if(bootError){
  self.onmessage=function(){
    self.postMessage({type:'bootError',text:bootError});
  };
}else{
(function(){

let SQL=null;
let db=null;
let currentId=null;
let currentName='';
let schemaCache={name:'',objects:[]};
let initPromise=null;

function initEngine(){
  if(initPromise)return initPromise;
  initPromise=self.initSqlJs({
    locateFile:f=>'../../vendor/'+f
  }).then(Engine=>{SQL=Engine;return Engine;});
  return initPromise;
}

function post(msg,transfer){
  self.postMessage(msg,transfer||[]);
}

function respond(requestId,payload,transfer){
  post(Object.assign({type:'resp',requestId},payload),transfer);
}

function fail(requestId,error){
  const friendly=error&&error.friendly?error.friendly:null;
  respond(requestId,{error:String(error&&(error.message||error)),friendly});
}

function readSchema(){
  const objects=[];
  const master=db.exec("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name COLLATE NOCASE");
  if(master.length){
    for(const row of master[0].values){
      const name=row[0];
      const type=row[1];
      const cols=[];
      try{
        const info=db.exec('PRAGMA table_info('+quoteIdent(name)+')');
        if(info.length){
          const ci={};
          info[0].columns.forEach((c,i)=>ci[c]=i);
          for(const r of info[0].values)
            cols.push({name:r[ci.name],type:r[ci.type]||'',pk:!!r[ci.pk],notnull:!!r[ci.notnull],dflt:r[ci.dflt_value]});
        }
      }catch(e){}
      let count=0;
      try{
        const c=db.exec('SELECT COUNT(*) FROM '+quoteIdent(name));
        count=c.length?c[0].values[0][0]:0;
      }catch(e){}
      objects.push({name,type,columns:cols,count});
    }
  }
  schemaCache={name:currentName,objects};
  return schemaCache;
}

function quoteIdent(name){
  return '"'+String(name).replace(/"/g,'""')+'"';
}

let regDiag='';
function registerCompatFns(){
  regDiag='';
  try{
    if(!db||typeof db.create_function!=='function'){regDiag='no-fn:'+(db?typeof db.create_function:'nodb');return;}
    const pad=x=>String(x).padStart(2,'0');
    const dateStr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
    const timeStr=d=>pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
    const part=(v,idx)=>{
      if(v===null||v===undefined)return null;
      const m=String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m?Number(m[idx]):null;
    };
    const NOW=()=>{const d=new Date();return dateStr(d)+' '+timeStr(d);};
    const CURDATE=()=>dateStr(new Date());
    const CURTIME=()=>timeStr(new Date());
    const defs={
      'NOW':NOW,
      'SYSDATE':NOW,
      'LOCALTIME':NOW,
      'LOCALTIMESTAMP':NOW,
      'CURDATE':CURDATE,
      'CURRENT_DATE_MYSQL':CURDATE,
      'CURTIME':CURTIME,
      'GETDATE':NOW,
      'RAND':(...a)=>a.length&&a[0]!=null?Math.floor(Math.random()*a[0]):Math.random(),
      'DATABASE':()=>currentName||null,
      'SCHEMA_NAME':()=>currentName||null,
      'IF':(cond,a,b)=>((cond!==0&&cond!==null&&cond!==undefined&&cond!==false)?a:b),
      'YEAR':(v)=>part(v,1),
      'MONTH':(v)=>part(v,2),
      'DAY':(v)=>part(v,3),
      'DAYOFMONTH':(v)=>part(v,3)
    };
    const failed=[];
    let okc=0;
    for(const name of Object.keys(defs)){
      try{db.create_function(name,defs[name]);okc++;}
      catch(e){failed.push(name+':'+(e&&e.message));}
    }
    regDiag='ok='+okc+(failed.length?' failed=['+failed.join('|')+']':'');
  }catch(e){regDiag='threw:'+String(e&&e.message);}
}

function classify(sqlText,res){
  if(res&&res.length&&res[0].columns&&res[0].columns.length)return 'select';
  const head=(sqlText.replace(/^\s*(--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)+/,'')||'').toUpperCase();
  if(/^(INSERT|UPDATE|DELETE|REPLACE)\b/.test(head))return 'dml';
  if(/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/.test(head))return 'txn';
  return 'ddl';
}

function sqlStr(s){
  return "'"+String(s).replace(/'/g,"''")+"'";
}

function doExec(sqlText){
  const statements=RN.splitStatements(sqlText);
  const results=[];
  let stoppedAt=-1;
  for(let i=0;i<statements.length;i++){
    const st=statements[i];
    const t0=performance.now();
    try{
      const res=db.exec(st.sql);
      const affected=db.getRowsModified();
      const kind=classify(st.sql,res);
      const item={
        ok:true,
        kind,
        index:i,
        line:st.startLine,
        sql:st.sql.trim(),
        durationMs:Math.max(0,Math.round((performance.now()-t0)*100)/100),
        rowsAffected:kind==='dml'?affected:(kind==='select'?0:db.getRowsModified())
      };
      if(kind==='select'){
        item.columns=res[0].columns;
        item.rows=res[0].values;
        item.rowCount=res[0].values.length;
      }
      results.push(item);
    }catch(err){
      const raw=err&&err.message?err.message:String(err);
      const friendly=RN.friendlyError(raw,schemaCache.objects);
      results.push({
        ok:false,
        index:i,
        line:st.startLine,
        sql:st.sql.trim(),
        durationMs:Math.max(0,Math.round((performance.now()-t0)*100)/100),
        rawError:raw,
        friendly
      });
      stoppedAt=i;
      break;
    }
  }
  readSchema();
  return {results,stoppedAt,total:statements.length,schema:schemaCache};
}

self.onmessage=e=>{
  const m=e.data;
  const rid=m.requestId;
  Promise.resolve().then(async()=>{
    switch(m.type){
      case 'init':{
        await initEngine();
        respond(rid,{ok:true});
        break;
      }
      case 'open':{
        await initEngine();
        if(db){try{db.close();}catch(x){}db=null;}
        currentId=m.id||null;
        currentName=m.name||'';
        if(m.bytes&&m.bytes.byteLength){
          db=new SQL.Database(new Uint8Array(m.bytes));
        }else{
          db=new SQL.Database();
        }
        registerCompatFns();
        const schema=readSchema();
        respond(rid,{schema,reg:regDiag});
        break;
      }
      case 'build':{
        await initEngine();
        const fresh=new SQL.Database();
        if(m.starter)fresh.exec(RN.STARTER_SQL);
        const bytes=fresh.export();
        fresh.close();
        respond(rid,{bytes},[bytes.buffer]);
        break;
      }
      case 'exec':{
        if(!db)throw new Error('No database is open');
        const out=doExec(m.sql);
        respond(rid,out);
        break;
      }
      case 'explain':{
        if(!db)throw new Error('No database is open');
        const sts=RN.splitStatements(m.sql);
        if(!sts.length){respond(rid,{empty:true});break;}
        const target=sts[sts.length-1];
        try{
          const res=db.exec('EXPLAIN QUERY PLAN '+target.sql);
          respond(rid,{
            columns:res.length?res[0].columns:['id','parent','detail'],
            rows:res.length?res[0].values:[],
            sql:target.sql.trim(),
            line:target.startLine
          });
        }catch(err){
          const raw=err&&err.message?err.message:String(err);
          respond(rid,{error:raw,friendly:RN.friendlyError(raw,schemaCache.objects)});
        }
        break;
      }
      case 'schema':{
        if(!db){respond(rid,{schema:schemaCache});break;}
        respond(rid,{schema:readSchema()});
        break;
      }
      case 'dump':{
        if(!db)throw new Error('No database is open');
        const bytes=db.export();
        registerCompatFns();
        respond(rid,{bytes},[bytes.buffer]);
        break;
      }
      case 'close':{
        if(db){try{db.close();}catch(x){}}
        db=null;currentId=null;currentName='';
        schemaCache={name:'',objects:[]};
        respond(rid,{ok:true});
        break;
      }
      case 'resetStarter':{
        if(!db)throw new Error('No database is open');
        db.close();
        db=new SQL.Database();
        db.exec(RN.STARTER_SQL);
        registerCompatFns();
        const schema=readSchema();
        respond(rid,{schema});
        break;
      }
      case 'describe':{
        if(!db)throw new Error('No database is open');
        const ex=db.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND lower(name)=lower("+sqlStr(m.table)+")");
        if(!ex.length||!ex[0].values.length){
          const f=RN.friendlyError('no such table: '+m.table,schemaCache.objects);
          respond(rid,{error:f.title,friendly:f});
          break;
        }
        const info=db.exec('PRAGMA table_info('+quoteIdent(ex[0].values[0][0])+')');
        const rows=(info.length?info[0].values:[]).map(r=>[r[1],r[2]||'',r[3]?'NO':'YES',r[5]?'PRI':'',r[4]]);
        respond(rid,{columns:['field','type','null','key','default'],rows,table:ex[0].values[0][0]});
        break;
      }
      default:
        throw new Error('Unknown message type: '+m.type);
    }
  }).catch(err=>fail(rid,err));
};

})();
}
