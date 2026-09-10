import idb,{openDB} from './db.js';
import {SOFT_QUOTA,initProjects} from './projects.js';
import {initEditor} from './editor.js';
import {initExplorer} from './explorer.js';
import {initResults} from './results.js';
import {initTerminal} from './terminal.js';
import {initHelp} from './help.js';
import {initOnboard} from './onboard.js';

class SqlClient{
  constructor(url,initPayload){
    this.worker=new Worker(url||'js/worker/sql.worker.js?v=16');
    this.seq=0;
    this.pending=new Map();
    this.ready=this.call('init',initPayload||{});
    this.worker.onmessage=e=>{
      const m=e.data;
      if(!m)return;
      if(m.type==='stdout'||m.type==='stderr'){
        if(this.onStream)this.onStream(m.type==='stderr'?'err':'out',String(m.text));
        return;
      }
      if(m.type==='bootError'){
        this.pending.forEach(p=>p.reject(new Error(m.text)));
        this.pending.clear();
        return;
      }
      if(m.type==='need-input'){
        if(this.onNeedInput)this.onNeedInput();
        return;
      }
      if(!m||m.type!=='resp')return;
      const p=this.pending.get(m.requestId);
      if(!p)return;
      this.pending.delete(m.requestId);
      if(m.error){
        const err=new Error(m.error);
        if(m.friendly)err.friendly=m.friendly;
        p.reject(err);
      }
      else p.resolve(m);
    };
    this.worker.onerror=e=>{
      this.pending.forEach(p=>p.reject(new Error(e.message||'Worker crashed')));
      this.pending.clear();
    };
  }
  call(type,payload){
    return new Promise((resolve,reject)=>{
      const requestId=++this.seq;
      this.pending.set(requestId,{resolve,reject});
      this.worker.postMessage(Object.assign({type,requestId},payload||{}));
    });
  }
}

const $=id=>document.getElementById(id);
const textEnc=new TextEncoder();

const App={
  state:{
    project:null,
    mode:'sql',
    dbs:[],
    activeDbId:null,
    schema:{name:'',objects:[]},
    files:[],
    activeFileId:null,
    view:'table',
    lastSelect:null,
    lastStmt:'',
    running:false,
    baseline:''
  },
  toast(text,type){
    const root=$('toast-root');
    const el=document.createElement('div');
    el.className='toast '+(type||'info');
    const icon=type==='ok'?'check':type==='err'?'alert':'info';
    el.innerHTML='<svg class="ic"><use href="#i-'+icon+'"/></svg><span>'+RN.escapeHtml(text)+'</span>';
    root.appendChild(el);
    setTimeout(()=>{el.classList.add('leaving');setTimeout(()=>el.remove(),260);},3200);
  },
  modal(opts){
    const rootEl=$('modal-root');
    const overlay=document.createElement('div');
    overlay.className='modal-overlay';
    const box=document.createElement('div');
    box.className='modal'+(opts.wide?' wide':'');
    const head=document.createElement('div');
    head.className='modal-head';
    head.innerHTML='<h3>'+RN.escapeHtml(opts.title||'')+'</h3>';
    const x=document.createElement('button');
    x.className='icon-btn small';
    x.innerHTML='<svg class="ic"><use href="#i-x-circle"/></svg>';
    head.appendChild(x);
    const bodyWrap=document.createElement('div');
    bodyWrap.className='modal-body';
    bodyWrap.appendChild(opts.body);
    box.appendChild(head);
    box.appendChild(bodyWrap);
    let foot=null;
    const buttons=opts.buttons||[];
    function close(){overlay.remove();document.removeEventListener('keydown',onKey);}
    function onKey(e){if(e.key==='Escape'){close();opts.onClose&&opts.onClose();}}
    x.addEventListener('click',()=>{close();opts.onClose&&opts.onClose();});
    overlay.addEventListener('mousedown',e=>{if(e.target===overlay){close();opts.onClose&&opts.onClose();}});
    if(buttons.length){
      foot=document.createElement('div');
      foot.className='modal-foot';
      buttons.forEach(b=>{
        const btn=document.createElement('button');
        btn.className='btn '+((b.primary||b.danger)?'primary':'ghost');
        if(b.danger){btn.classList.add('danger');btn.classList.remove('primary');}
        btn.textContent=b.label;
        btn.addEventListener('click',async()=>{
          let ok=true;
          if(b.onClick)ok=await b.onClick();
          if(ok!==false)close();
        });
        foot.appendChild(btn);
      });
      box.appendChild(foot);
    }
    overlay.appendChild(box);
    rootEl.appendChild(overlay);
    document.addEventListener('keydown',onKey);
    return {close};
  },
  async enterProject(id,opts){
    opts=opts||{};
    const proj=await idb.getProject(id);
    if(!proj)return;
    App.state.project=proj;
    App.state.mode=proj.type==='python'?'python':'sql';
    document.body.classList.toggle('mode-python',App.state.mode==='python');
    App.state.dbs=App.state.mode==='python'?[]:await idb.listDatabases(id);
    App.state.files=await idb.listFiles(id);
    let dbRec=null;
    if(App.state.mode==='sql'){
      dbRec=App.state.dbs.find(d=>d.id===proj.activeDbId)||App.state.dbs[0]||null;
      if(dbRec){
        await App.openDbRecord(dbRec);
      }else{
        App.state.activeDbId=null;
        App.applySchema({name:'',objects:[]});
        await App.sql.call('close',{});
      }
    }else{
      App.state.activeDbId=null;
      App.applySchema({name:'',objects:[]});
      if(!App.py){
        const canInput=typeof SharedArrayBuffer!=='undefined'&&self.crossOriginIsolated;
        const initPayload=canInput?{sab:new SharedArrayBuffer(4096)}:{};
        App.py=new SqlClient('js/worker/py.worker.js?v=16',initPayload);
        if(canInput)App.pyStdin=initPayload.sab;
        App.py.onStream=(kind,text)=>terminal.streamOut(kind,text);
        if(canInput)App.py.onNeedInput=()=>terminal.beginInput();
        terminal.print('sys','Starting the Python engine (first time takes a few seconds)…');
        if(!canInput)terminal.print('sys','Note: input() needs the included server.py — restart RessNote with start.cmd to enable it.');
        App.py.ready.then(r=>{
          terminal.print('sys','Python '+(r.version||'')+' ready.');
        }).catch(err=>terminal.print('err','Python engine failed to load: '+err.message));
      }
    }
    const file=[...App.state.files].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).find(f=>f.id===proj.activeFileId)||App.state.files[0];
    if(file){
      App.openFile(file.id,true);
    }else{
      App.state.activeFileId=null;
      editor.setValue('');
      App.state.baseline='';
      $('file-tab-name').textContent='no script';
      $('file-dot').hidden=true;
      explorer.renderFiles();
      App.setGate(true);
    }
    $('home-screen').hidden=true;
    $('editor-screen').hidden=false;
    results.reset();
    if(App.state.mode==='python'){
      terminal.setVisible(true);
      terminal.setPrompt('py>');
    }else{
      terminal.setPrompt(dbRec?dbRec.name:'(no database yet)');
    }
    terminal.greet(dbRec?dbRec.name:'');
    proj.updatedAt=Date.now();
    idb.putProject(proj);
    onboard.start(id);
  },
  exitToHome(){
    App.flushAutosave();
    $('editor-screen').hidden=true;
    $('home-screen').hidden=false;
    App.refreshProjects();
  },
  async refreshProjects(){
    projects.render();
  },
  async openDbRecord(rec){
    App.state.activeDbId=rec.id;
    const resp=await App.sql.call('open',{id:rec.id,name:rec.name,bytes:rec.bytesForOpen||rec.data||null});
    delete rec.bytesForOpen;
    App.state.schema=resp.schema||{name:rec.name,objects:[]};
    const proj=App.state.project;
    if(proj){proj.activeDbId=rec.id;idb.putProject(proj);}
    App.applySchema(App.state.schema);
  },
  async openDb(rec){
    if(rec.id===App.state.activeDbId)return;
    await App.openDbRecord(rec);
    terminal.setPrompt(rec.name);
    terminal.print('sys','switched to database “'+rec.name+'”');
  },
  applySchema(schema){
    App.state.schema=schema||{objects:[]};
    explorer.render();
    App.renderSchemaPane();
    editor.rebuildDict();
    terminal.setPrompt((App.state.dbs.find(d=>d.id===App.state.activeDbId)||{}).name);
  },
  renderSchemaPane(){
    const list=$('schema-list');
    const empty=$('schema-empty');
    const objects=(App.state.schema&&App.state.schema.objects)||[];
    empty.hidden=objects.length>0;
    list.hidden=!objects.length;
    list.innerHTML='';
    objects.forEach(o=>{
      const g=document.createElement('div');
      g.className='sg';
      const cols=o.columns.map(c=>
        '<div class="sc-row" data-col="'+RN.escapeHtml(c.name)+'">'+
        '<span class="sc-name">'+RN.escapeHtml(c.name)+'</span>'+
        '<span class="type-badge">'+RN.escapeHtml(c.type||'—')+'</span>'+
        (c.pk?'<span class="pk-badge"><svg class="ic"><use href="#i-key"/></svg></span>':'')+
        '</div>').join('');
      g.innerHTML='<div class="sg-head"><svg class="ic"><use href="#i-'+(o.type==='view'?'layers':'table')+'"/></svg>'+RN.escapeHtml(o.name)+
        '<span class="count-badge">'+o.count+'</span>'+
        '<button class="icon-btn small sg-edit" title="Edit data"><svg class="ic"><use href="#i-pencil"/></svg></button></div><div class="sg-cols">'+cols+'</div>';
      const editBtn=g.querySelector('.sg-edit');
      if(editBtn)editBtn.addEventListener('click',e=>{e.stopPropagation();App.editTableData(o);});
      g.querySelector('.sg-head').addEventListener('click',()=>App.previewTable(o));
      g.querySelectorAll('.sc-row').forEach(r=>r.addEventListener('click',()=>App.insertIntoEditor(r.dataset.col)));
      list.appendChild(g);
    });
  },
  async updateStorage(){
    if(!App.state.project)return;
    try{
      const usage=await idb.projectUsage(App.state.project.id);
      explorer.renderStorage(usage.bytes,SOFT_QUOTA);
    }catch(e){}
  },
  isDirty(){
    return editor.getValue()!==App.state.baseline;
  },
  updateDot(){
    $('file-dot').hidden=!App.isDirty();
  },
  onEditorInput(skipSchedule){
    App.updateDot();
    if(!skipSchedule)scheduleAutosave();
  },
  flushAutosave(){
    if(!App.state.activeFileId)return;
    const f=App.state.files.find(x=>x.id===App.state.activeFileId);
    if(!f)return;
    const v=editor.getValue();
    if(v===f.content)return;
    f.content=v;
    f.updatedAt=Date.now();
    idb.putFile(f);
  },
  openFile(id,initial){
    App.flushAutosave();
    const f=App.state.files.find(x=>x.id===id);
    if(!f)return;
    App.state.activeFileId=id;
    editor.setValue(f.content||'');
    App.state.baseline=f.content||'';
    $('file-tab-name').textContent=f.name;
    App.updateDot();
    App.setGate(false);
    if(App.state.project){
      App.state.project.activeFileId=id;
      idb.putProject(App.state.project);
    }
    explorer.renderFiles();
    if(!initial)editor.focus();
  },
  setGate(show){
    const gate=$('editor-gate');
    const ta=document.getElementById('sql-input');
    if(gate)gate.hidden=!show;
    ta.readOnly=!!show;
    if(show){ta.value='';editor.rebuildDict&&editor.rebuildDict();}
  },
  uniqueFileName(base){
    let n=1;
    const names=new Set(App.state.files.map(f=>f.name.toLowerCase()));
    let candidate=base;
    while(names.has(candidate.toLowerCase())){n++;candidate=base.replace(/\.(sql|py)$/i,'')+'-'+n+'.'+(base.match(/\.(sql|py)$/i)?base.match(/\.(sql|py)$/i)[1]:'sql');}
    return candidate;
  },
  async newFile(){
    const isPy=App.state.mode==='python';
    const now=Date.now();
    const rec={
      id:RN.uid(),projectId:App.state.project.id,
      name:App.uniqueFileName(isPy?'main.py':'script.sql'),
      content:(isPy?'# ':'-- ')+new Date().toLocaleDateString()+'\n',
      createdAt:now,updatedAt:now,versions:[]
    };
    await idb.putFile(rec);
    App.state.files.push(rec);
    App.openFile(rec.id);
  },
  async deleteFile(f){
    App.modal({title:'Delete “'+f.name+'”?',body:(()=>{
      const d=document.createElement('div');
      d.innerHTML='<div class="danger-note"><svg class="ic"><use href="#i-alert"/></svg><span>The script and its saved versions will be removed from this project.</span></div>';
      return d;})(),
      buttons:[
        {label:'Cancel'},
        {label:'Delete',danger:true,onClick:async()=>{
          await idb.deleteFile(f.id);
          App.state.files=App.state.files.filter(x=>x.id!==f.id);
          if(f.id===App.state.activeFileId){
            const nextF=App.state.files[0];
            if(nextF)App.openFile(nextF.id,true);
            else{
              App.state.activeFileId=null;
              editor.setValue('');
              App.state.baseline='';
              $('file-tab-name').textContent='no script';
              $('file-dot').hidden=true;
              explorer.renderFiles();
              App.setGate(true);
            }
          }else explorer.renderFiles();
          App.toast('Script deleted.','info');
        }}
      ]});
  },
  async renameFile(f){
    const body=document.createElement('div');
    body.innerHTML='<div class="form-row"><label class="form-label">File name</label><input class="text type-mono" id="rf-name" maxlength="60"></div>';
    const input=body.querySelector('#rf-name');
    input.value=f.name;
    App.modal({title:'Rename Script',body,buttons:[
      {label:'Cancel'},
      {label:'Rename',primary:true,onClick:async()=>{
        const name=input.value.trim().replace(/[\\/:*?"<>|]/g,'-');
        if(!name)return false;
        f.name=/\.(sql|txt)$/i.test(name)?name:name+'.sql';
        f.updatedAt=Date.now();
        await idb.putFile(f);
        if(f.id===App.state.activeFileId)$('file-tab-name').textContent=f.name;
        explorer.renderFiles();
      }}
    ]});
    setTimeout(()=>input.focus(),50);
  },
  showHistory(f){
    const body=document.createElement('div');
    const paint=()=>{
      const vs=[...(f.versions||[])].reverse();
      body.innerHTML='<p class="muted" style="font-size:12.5px;margin-bottom:12px">Versions are snapshots taken when you press <b>Save</b>. Auto-typing never creates versions.</p>'+
        (vs.length?'':'<p class="muted">No versions yet — press Save to snapshot the current text.</p>');
      vs.forEach(v=>{
        const row=document.createElement('div');
        row.style.cssText='display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;margin-bottom:6px';
        row.innerHTML='<div style="min-width:0"><div style="font-size:13px">'+RN.escapeHtml(v.name)+'</div>'+
          '<div class="ftime">'+new Date(v.at).toLocaleString()+' · '+RN.fmtBytes(v.content.length)+'</div></div><span class="flex-spacer"></span>';
        const restore=document.createElement('button');
        restore.className='btn ghost small';
        restore.textContent='Restore';
        restore.addEventListener('click',()=>{
          editor.setValue(v.content);
          App.toast('Restored “'+v.name+'” into the editor.','ok');
          modalRef.close();
        });
        row.appendChild(restore);
        body.appendChild(row);
      });
    };
    const modalRef=App.modal({title:'Version history · '+f.name,body,paint:null,buttons:[{label:'Close'}]});
    paint();
  },
  async saveVersion(){
    if(!App.state.activeFileId)return;
    const f=App.state.files.find(x=>x.id===App.state.activeFileId);
    if(!f)return;
    const content=editor.getValue();
    const body=document.createElement('div');
    const defName='v'+((f.versions||[]).length+1);
    body.innerHTML='<div class="form-row"><label class="form-label">Version name (optional)</label><input class="text" id="sv-name" placeholder="'+defName+'" maxlength="40"></div>'+
      '<p class="mini-print">Snapshots let you roll back later. Your text also keeps auto-saving as you type either way.</p>';
    App.modal({title:'Save version of '+f.name,body,buttons:[
      {label:'Cancel'},
      {label:'Save version',primary:true,onClick:async()=>{
        const name=body.querySelector('#sv-name').value.trim()||defName;
        f.versions=f.versions||[];
        f.versions.push({name,content,at:Date.now()});
        while(f.versions.length>30)f.versions.shift();
        f.content=content;
        f.updatedAt=Date.now();
        await idb.putFile(f);
        App.state.baseline=content;
        App.updateDot();
        App.toast('Version “'+name+'” saved.','ok');
      }}
    ]});
    setTimeout(()=>body.querySelector('#sv-name').focus(),50);
  },
  insertIntoEditor(text){
    editor.insert(text);
  },
  setStatus(kind,text){
    const el=$('err-status');
    el.className=kind==='ok'?'ok':kind==='err'?'err':'run';
    el.innerHTML='<i class="dot-ok"></i>'+text;
  },
  showErrorStrip(item){
    const strip=$('error-strip');
    $('error-strip-text').innerHTML='<b>Ln '+item.line+':</b> '+RN.escapeHtml(item.friendly.title)+(item.friendly.hint?' — '+RN.escapeHtml(item.friendly.hint):'');
    strip.hidden=false;
  },
  hideErrorStrip(){$('error-strip').hidden=true;},
  logStatements(items){
    items.forEach(it=>{
      if(it.ok){
        if(it.kind==='dbop'){
          results.log('ok','statement #'+(it.index+1)+' · '+it.message);
        }else if(it.kind==='select'){
          results.log('ok','statement #'+(it.index+1)+' · '+it.rowCount.toLocaleString()+' row'+(it.rowCount===1?'':'s')+' · '+it.durationMs+' ms');
        }else{
          const detail=it.rowsAffected?it.rowsAffected+' affected':'OK';
          results.log('ok','statement #'+(it.index+1)+' · '+detail+' · '+it.durationMs+' ms');
        }
      }else{
        results.log('err','Ln '+it.line+' · '+it.friendly.title+(it.friendly.hint?' — '+it.friendly.hint:''));
      }
    });
  },
  async persistDb(){
    if(!App.state.activeDbId)return;
    try{
      const {bytes}=await App.sql.call('dump',{});
      const rec=App.state.dbs.find(d=>d.id===App.state.activeDbId);
      if(rec){rec.data=bytes;rec.updatedAt=Date.now();await idb.putDatabase(rec);}
      App.updateStorage();
    }catch(err){console.warn('persist failed',err);}
  },
  async execRaw(sqlText){
    const res=await App.sql.call('exec',{sql:sqlText});
    const items=res.results||[];
    App.logStatements(items);
    await App.persistDb();
    if(res.schema)App.applySchema(res.schema);
    return res;
  },
  async runSingle(st){
    if(!App.state.activeDbId)
      throw friendlyErr('No database is selected yet.','Run CREATE DATABASE mydb; right here — or click ＋ beside Database Explorer.');
    let sqlText=RN.convertInsertSet(st.sql)||st.sql;
    sqlText=RN.translateMysqlism(sqlText);
    const res=await App.sql.call('exec',{sql:sqlText});
    const one=res.results&&res.results[0];
    if(!one)throw friendlyErr('The engine returned nothing.','');
    return one;
  },
  async handleDirective(d){
    const find=name=>App.state.dbs.find(x=>x.name.toLowerCase()===name.toLowerCase());
    const namesList=()=>App.state.dbs.map(x=>'“'+x.name+'”').join(', ')||'none yet';
    const requireDb=()=>{
      if(!App.state.activeDbId)
        throw friendlyErr('No database is selected yet.','Run CREATE DATABASE mydb; first, or click ＋ beside Database Explorer.');
    };
    switch(d.kind){
      case 'createDb':{
        if(!/^[A-Za-z_][\w-]*$/.test(d.name))
          throw friendlyErr('“'+d.name+'” isn\u2019t a valid database name.','Use letters, numbers and underscores, starting with a letter.');
        const ex=find(d.name);
        if(ex&&!d.flag)
          throw friendlyErr('A database named “'+d.name+'” already exists.','Run USE '+d.name+'; to work in it, or choose a different name.');
        if(!ex){
          const built=await App.sql.call('build',{starter:false});
          const now=Date.now();
          const rec={id:RN.uid(),projectId:App.state.project.id,name:d.name,data:built.bytes,createdAt:now,updatedAt:now};
          await idb.putDatabase(rec);
          App.state.dbs.push(rec);
          await App.openDbRecord(rec);
        }
        return {ok:true,kind:'dbop',op:'createDb',message:ex?'database “'+d.name+'” already exists — using it':'created database “'+d.name+'” — new tables will live here'};
      }
      case 'dropDb':{
        const rec=find(d.name);
        if(!rec){
          if(d.flag)return {ok:true,kind:'dbop',op:'dropDb',message:'database “'+d.name+'” did not exist — skipped'};
          throw friendlyErr('There is no database named “'+d.name+'”.','Available: '+namesList()+'. Create it first with CREATE DATABASE '+d.name+';');
        }
        await idb.deleteDatabase(rec.id);
        App.state.dbs=App.state.dbs.filter(x=>x.id!==rec.id);
        if(rec.id===App.state.activeDbId){
          if(App.state.dbs.length)await App.openDbRecord(App.state.dbs[0]);
          else{
            App.state.activeDbId=null;
            await App.sql.call('close',{});
            App.applySchema({name:'',objects:[]});
            terminal.setPrompt('—');
          }
        }
        explorer.render();
        App.updateStorage();
        return {ok:true,kind:'dbop',op:'dropDb',message:'dropped database “'+rec.name+'”'};
      }
      case 'use':{
        const rec=find(d.name);
        if(!rec)
          throw friendlyErr('No database named “'+d.name+'”.','Available: '+namesList()+' — create it with CREATE DATABASE '+d.name+';');
        await App.openDbRecord(rec);
        return {ok:true,kind:'dbop',op:'use',message:'switched to database “'+rec.name+'”'};
      }
      case 'showDbs':{
        const rows=App.state.dbs.map(r=>[r.name+(r.id===App.state.activeDbId?' (current)':''),r.data?RN.fmtBytes(r.data.byteLength):'—']);
        return {ok:true,kind:'select',columns:['Database','Size'],rows,rowCount:rows.length,durationMs:0,rowsAffected:0};
      }
      case 'showTables':{
        requireDb();
        return await App.runSingle({sql:"SELECT name AS \"Tables_in_"+((App.state.dbs.find(r=>r.id===App.state.activeDbId)||{}).name||'db').replace(/"/g,'')+"\" FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"});
      }
      case 'describe':{
        requireDb();
        const r=await App.sql.call('describe',{table:d.table});
        return {ok:true,kind:'select',columns:r.columns,rows:r.rows,rowCount:r.rows.length,durationMs:0,rowsAffected:0};
      }
      case 'truncate':{
        requireDb();
        return await App.runSingle({sql:'DELETE FROM "'+d.table.replace(/"/g,'""')+'"'});
      }
      default:
        throw friendlyErr('Unknown command.','Check the Help tab for supported syntax.');
    }
  },
  async executeAndPresent(src){
    if(App.state.running)return null;
    if(App.state.mode==='python')return await App.runPython(src);
    App.state.running=true;
    $('btn-run').disabled=true;
    App.setStatus('run','Running…');
    results.setSummary([ '<span class="chip">working…</span>' ]);
    try{
      const payload=await runBatch(src);
      const items=payload.results||[];
      if(items.length)App.state.lastStmt=items[items.length-1].sql;
      App.logStatements(items);
      results.showResults(payload);
      const bad=items.find(i=>!i.ok);
      if(bad){
        App.showErrorStrip(bad);
        App.setStatus('err','Ln '+bad.line);
        results.activate('messages');
      }else{
        App.hideErrorStrip();
        App.setStatus('ok','Ready');
      }
      return payload;
    }catch(err){
      App.toast(String(err.message||err),'err');
      App.setStatus('err','failed');
      results.setSummary(null);
      return null;
    }finally{
      App.state.running=false;
      $('btn-run').disabled=false;
    }
  },
  async run(){
    if(!App.state.activeFileId){App.toast('Create a script first — click ＋ beside Files.','info');return;}
    let src='';
    if(editor.hasSelection()){
      const sel=editor.getSelection();
      if(sel.trim())src=sel;
    }
    if(!src.trim())src=editor.getValue();
    if(!src.trim()){App.toast('Nothing to run — write some SQL first (try the example in the empty panel below).','info');return;}
    results.log('cmd','run '+(src.trim().split('\n').length>1?'('+src.trim().split('\n').length+' lines)':src.trim()));
    await App.executeAndPresent(src);
  },
  friendlyRunError(err){
    return err&&err.friendly?err.friendly:{title:String(err&&err.message||err),hint:''};
  },
  deliverStdin(text){
    console.log('[main] deliverStdin len='+text.length+' hasSab='+!!App.pyStdin);
    if(!App.pyStdin)return;
    const head=new Int32Array(App.pyStdin,0,2);
    const bytes=textEnc.encode(text);
    new Uint8Array(App.pyStdin,8,bytes.length).set(bytes);
    Atomics.store(head,1,bytes.length);
    Atomics.store(head,0,Date.now()&0x7fffffff|1);
    Atomics.notify(head,0);
  },
  pyFriendlyError(raw){    const lines=String(raw||'').split('\n').filter(l=>l.trim());
    const last=lines[lines.length-1]||raw;
    let m;
    if(m=last.match(/ModuleNotFoundError: No module named '([\w.]+)'/))
      return {title:'Module “'+m[1]+'” isn\u2019t available.',hint:'Only the Python standard library works here (math, random, json, datetime…). pip installs aren\u2019t supported.'};
    if(m=last.match(/SyntaxError: (.*)/))return {title:'Python syntax error — '+m[1],hint:'Check spelling, colons at the end of if/for/def lines, and matching brackets.'};
    if(/IndentationError|TabError/.test(last))return {title:'Indentation problem.',hint:'Python cares about spacing — use 4 spaces per level and don\u2019t mix tabs with spaces.'};
    if(m=last.match(/NameError: name '(.+)' is not defined/))return {title:'“'+m[1]+'” isn\u2019t defined yet.',hint:'Create the variable/function before using it, or check for typos.'};
    if(m=last.match(/TypeError: (.*)/))return {title:'Type problem — '+m[1],hint:'e.g. adding text to a number. Convert first: int(x) or str(x).'};
    if(m=last.match(/ValueError: (.*)/))return {title:'Bad value — '+m[1],hint:'The value\u2019s content is wrong for this operation, e.g. int("abc").'};
    if(/input\(\) isn't available/i.test(raw)||/_rn_input/.test(raw))
      return {title:'input() doesn\u2019t work in this notebook.',hint:'Assign the value directly instead: name = "Aarav"'};
    return {title:last,hint:''};
  },
  async runPython(src){
    App.state.running=true;
    $('btn-run').disabled=true;
    App.setStatus('run','Running…');
    try{
      terminal.setVisible(true);
      terminal.print('cmd','Run script');
      const files=(App.state.files||[]).map(f=>({name:f.name,content:f.content}));
      const res=await App.py.call('run',{code:src,files,projectId:App.state.project.id});
      terminal.endInput();
      if(res.ok){
        App.hideErrorStrip();
        App.setStatus('ok','Ready');
      }else{
        const f=App.pyFriendlyError(res.error);
        App.showErrorStrip({line:1,friendly:f});
        App.setStatus('err','error');
        results.log('err',f.title+(f.hint?' — '+f.hint:''));
        results.activate('messages');
        const tail=res.error.split('\n').filter(l=>l.trim()).slice(-3).join('\n');
        terminal.print('err',tail);
      }
      return res;
    }catch(err){
      App.toast(String(err.message||err),'err');
      App.setStatus('err','failed');
      return null;
    }finally{
      App.state.running=false;
      $('btn-run').disabled=false;
    }
  },
  async previewTable(obj){
    await App.executeAndPresent('SELECT * FROM '+quoteName(obj.name)+' LIMIT 100;');
  },
  sqlLiteralFromInput(text){
    const t=String(text).trim();
    if(/^null$/i.test(t))return 'NULL';
    if(t==='')return "''";
    if(/^-?\d+(\.\d+)?$/.test(t))return t;
    return "'"+String(text).replace(/'/g,"''")+"'";
  },
  async editTableData(obj){
    if(!App.state.activeDbId){App.toast('Open a database first.','info');return;}
    if(obj.type!=='table'){App.toast('Views are read-only — edit the base table instead.','info');return;}
    const cols=(obj.columns||[]).map(c=>({name:c.name,type:c.type||'',pk:!!c.pk}));
    if(!cols.length){App.toast('This table has no columns?','err');return;}
    let rows=[];
    let bodyEl=null;
    let modalRef=null;

    async function runSql(sqlText){
      const res=await App.sql.call('exec',{sql:sqlText});
      await App.persistDb();
      try{const sc=await App.sql.call('schema',{});if(sc.schema)App.state.schema=sc.schema;explorer.render();}catch(e){}
      return res;
    }
    async function loadRows(){
      const res=await App.sql.call('exec',{sql:'SELECT rowid AS __rn_rid, * FROM '+quoteName(obj.name)+' ORDER BY rowid LIMIT 500'});
      const first=res.results&&res.results[0];
      rows=(first&&first.ok&&first.rows)?first.rows:[];
    }
    function cellValue(ridx,cidx){
      const v=rows[ridx][cidx+1];
      return v===null||v===undefined?'':String(v);
    }
    function isNull(ridx,cidx){const v=rows[ridx][cidx+1];return v===null||v===undefined;}
    function renderGrid(){
      if(!bodyEl)return;
      let html='<div class="eg-wrap"><table class="rtable eg-table"><thead><tr><th class="rownum">#</th>';
      cols.forEach(c=>{html+='<th>'+RN.escapeHtml(c.name)+(c.pk?' <span class="pk-badge" title="Primary key"><svg class="ic"><use href="#i-key"/></svg></span>':'')+'</th>';});
      html+='<th class="eg-acts-col"></th></tr></thead><tbody>';
      if(!rows.length)html+='<tr><td class="eg-empty" colspan="'+(cols.length+2)+'">Table is empty — click “Add row” below.</td></tr>';
      rows.forEach((r,ri)=>{
        html+='<tr data-rid="'+r[0]+'"><td class="rownum">'+(ri+1)+'</td>';
        cols.forEach((c,ci)=>{
          html+='<td><input class="eg-input'+(isNull(ri,ci)?' eg-null':'')+'" data-ci="'+ci+'" value="'+RN.escapeHtml(cellValue(ri,ci))+'" placeholder="NULL"></td>';
        });
        html+='<td class="eg-acts"><button class="icon-btn small eg-del" title="Delete this row"><svg class="ic"><use href="#i-trash"/></svg></button></td></tr>';
      });
      html+='</tbody></table></div>';
      bodyEl.innerHTML=html;
      bodyEl.querySelectorAll('.eg-input').forEach(inp=>{
        inp.addEventListener('focus',()=>inp.select());
        inp.addEventListener('change',async()=>{
          const ri=Number(inp.closest('tr').rowIndex)-1;
          const tr=inp.closest('tr');
          const rid=Number(tr.dataset.rid);
          const ci=Number(inp.dataset.ci);
          const col=cols[ci];
          const oldRaw=cellValue(ri,ci);
          const newRaw=inp.value;
          if(newRaw===oldRaw&&!/^null$/i.test(newRaw))return;
          const lit=App.sqlLiteralFromInput(newRaw);
          inp.disabled=true;
          try{
            await runSql('UPDATE '+quoteName(obj.name)+' SET '+quoteName(col.name)+'='+lit+' WHERE rowid='+rid);
            rows[ri][ci+1]=(/^null$/i.test(newRaw.trim())?null:(/^-?\d+(\.\d+)?$/.test(newRaw.trim())?Number(newRaw):newRaw));
            inp.classList.toggle('eg-null',rows[ri][ci+1]===null);
            App.toast(col.name+' updated.','ok');
            editor.rebuildDict();
          }catch(err){
            inp.value=oldRaw;
            const f=friendlyErr(String(err.message||err),'');
            App.toast(f.title,'err');
          }finally{
            inp.disabled=false;
            if(document.activeElement!==inp)inp.blur();
          }
        });
      });
      bodyEl.querySelectorAll('.eg-del').forEach(btn=>{
        btn.addEventListener('click',async()=>{
          const tr=btn.closest('tr');
          const rid=Number(tr.dataset.rid);
          btn.disabled=true;
          try{
            await runSql('DELETE FROM '+quoteName(obj.name)+' WHERE rowid='+rid);
            await loadRows();
            renderGrid();
            editor.rebuildDict();
            App.toast('Row deleted.','ok');
          }catch(err){
            btn.disabled=false;
            App.toast(String(err.message||err),'err');
          }
        });
      });
    }
    const addRowBtn=document.createElement('button');
    addRowBtn.className='btn ghost small';
    addRowBtn.innerHTML='<svg class="ic"><use href="#i-plus"/></svg>Add row';
    addRowBtn.addEventListener('click',async()=>{
      addRowBtn.disabled=true;
      try{
        await runSql('INSERT INTO '+quoteName(obj.name)+' DEFAULT VALUES');
        await loadRows();
        renderGrid();
        App.toast('Row added — fill in its values.','ok');
        editor.rebuildDict();
      }catch(err){
        const f=friendlyErr(String(err.message||err),'This table likely requires values for some columns — INSERT them from the editor instead.');
        App.toast(f.title,'err');
      }finally{addRowBtn.disabled=false;}
    });
    const refreshBtn=document.createElement('button');
    refreshBtn.className='btn ghost small';
    refreshBtn.textContent='Refresh';
    refreshBtn.addEventListener('click',async()=>{refreshBtn.disabled=true;try{await loadRows();renderGrid();}finally{refreshBtn.disabled=false;}});
    const hint=document.createElement('span');
    hint.className='muted eg-hint';
    hint.textContent='Type a value and press Enter to save · write NULL for empty · edits save instantly';

    const wrapDiv=document.createElement('div');
    const foot=document.createElement('div');
    foot.style.cssText='display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap';
    foot.appendChild(addRowBtn);foot.appendChild(refreshBtn);foot.appendChild(hint);
    bodyEl=document.createElement('div');
    wrapDiv.appendChild(bodyEl);wrapDiv.appendChild(foot);

    modalRef=App.modal({title:'Edit data · '+obj.name,wide:true,body:wrapDiv,buttons:[{label:'Close'}]});
    (async()=>{await loadRows();renderGrid();})();
  },
  async dropTable(obj){
    App.modal({title:'Drop '+obj.name+'?',body:(()=>{
      const d=document.createElement('div');
      d.innerHTML='<div class="danger-note"><svg class="ic"><use href="#i-alert"/></svg><span>Removes the '+(obj.type==='view'?'view':'table')+' <b>'+RN.escapeHtml(obj.name)+'</b> and all its data from “'+RN.escapeHtml((App.state.dbs.find(d=>d.id===App.state.activeDbId)||{}).name||'')+'”.</span></div>';
      return d;})(),
      buttons:[
        {label:'Cancel'},
        {label:'Drop it',danger:true,onClick:async()=>{
          const payload=await App.execRaw('DROP '+((obj.type==='view')?'VIEW':'TABLE')+' '+quoteName(obj.name)+';');
          const bad=(payload.results||[]).find(i=>!i.ok);
          if(bad)App.toast(bad.friendly.title,'err');
          else App.toast(obj.name+' dropped.','ok');
        }}
      ]});
  },
  async dropDatabase(rec){
    App.modal({title:'Delete database “'+rec.name+'”?',body:(()=>{
      const d=document.createElement('div');
      d.innerHTML='<div class="danger-note"><svg class="ic"><use href="#i-alert"/></svg><span>All tables and rows inside <b>'+RN.escapeHtml(rec.name)+'</b> will be gone for good.</span></div>';
      return d;})(),
      buttons:[
        {label:'Cancel'},
        {label:'Delete database',danger:true,onClick:async()=>{
          await idb.deleteDatabase(rec.id);
          App.state.dbs=App.state.dbs.filter(d=>d.id!==rec.id);
          if(rec.id===App.state.activeDbId){
            if(App.state.dbs.length){
              await App.openDbRecord(App.state.dbs[0]);
            }else{
              App.state.activeDbId=null;
              await App.sql.call('close',{});
              App.applySchema({name:'',objects:[]});
              terminal.setPrompt('—');
            }
          }
          explorer.render();
          App.updateStorage();
          const proj=App.state.project;
          if(proj){proj.activeDbId=App.state.activeDbId;idb.putProject(proj);}
          App.toast('Database deleted.','info');
        }}
      ]});
  },
  newDatabase(){
    const body=document.createElement('div');
    body.innerHTML=
      '<div class="form-row"><label class="form-label">Database name</label><input class="text type-mono" id="nd-name" placeholder="e.g. practice" maxlength="30"></div>'+
      '<div class="form-row"><label class="form-label">Start with</label><select class="text" id="nd-template"><option value="blank">Blank — no tables</option><option value="school">Sample school data</option></select></div>'+
      '<p class="mini-print">Databases live only inside this project. Switch between them any time from the tree on the left.</p>';
    App.modal({title:'New Database',body,buttons:[
      {label:'Cancel'},
      {label:'Create',primary:true,onClick:async()=>{
        const name=body.querySelector('#nd-name').value.trim();
        const tpl=body.querySelector('#nd-template').value;
        if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)){
          body.querySelector('#nd-name').focus();
          App.toast('Use letters, numbers and underscores — starting with a letter.','err');
          return false;
        }
        if(App.state.dbs.some(d=>d.name.toLowerCase()===name.toLowerCase())){
          body.querySelector('#nd-name').focus();
          App.toast('You already have a database called “'+name+'”.','err');
          return false;
        }
        const built=await App.sql.call('build',{starter:tpl==='school'});
        const now=Date.now();
        const rec={id:RN.uid(),projectId:App.state.project.id,name,data:built.bytes,createdAt:now,updatedAt:now};
        await idb.putDatabase(rec);
        App.state.dbs.push(rec);
        await App.openDbRecord(rec);
        App.updateStorage();
        terminal.print('sys','created database “'+name+'”');
        App.toast('Database “'+name+'” created.','ok');
      }}
    ]});
    setTimeout(()=>body.querySelector('#nd-name').focus(),50);
  },
  resetActiveDb(){
    const rec=App.state.dbs.find(d=>d.id===App.state.activeDbId);
    if(!rec){
      App.modal({title:'Load the sample school database?',body:(()=>{
        const d=document.createElement('div');
        d.innerHTML='<p style="font-size:13px;color:var(--tx-dim)">This project has no databases yet. Create one called <b>school</b> preloaded with students, teachers and departments?</p>';
        return d;})(),
        buttons:[{label:'Cancel'},{label:'Create school',primary:true,onClick:async()=>{
          const built=await App.sql.call('build',{starter:true});
          const now=Date.now();
          const r={id:RN.uid(),projectId:App.state.project.id,name:'school',data:built.bytes,createdAt:now,updatedAt:now};
          await idb.putDatabase(r);
          App.state.dbs.push(r);
          await App.openDbRecord(r);
          App.updateStorage();
          terminal.print('sys','created database “school” with sample data');
          App.toast('Sample school data loaded.','ok');
        }}]});
      return;
    }
    App.modal({title:'Reset “'+rec.name+'” to starter data?',body:(()=>{
      const d=document.createElement('div');
      d.innerHTML='<div class="danger-note"><svg class="ic"><use href="#i-alert"/></svg><span>This replaces everything in <b>'+RN.escapeHtml(rec.name)+'</b> with the sample school database (students, teachers, departments).</span></div>';
      return d;})(),
      buttons:[
        {label:'Cancel'},
        {label:'Reset database',danger:true,onClick:async()=>{
          const resp=await App.sql.call('resetStarter',{});
          await App.persistDb();
          App.applySchema(resp.schema);
          terminal.print('sys','database “'+rec.name+'” was reset to the starter school schema');
          App.toast('Sample school data restored.','ok');
        }}
      ]});
  },
  async runExplain(){
    if(!App.state.lastStmt){
      results.renderExplain({empty:true});
      return;
    }
    try{
      const r=await App.sql.call('explain',{sql:App.state.lastStmt});
      results.renderExplain(r);
    }catch(err){
      results.showExplainError({title:String(err.message||err),hint:''});
    }
  },
  share(){
    const text=editor.getValue();
    if(!text.trim()){App.toast('Nothing to share yet — the script is empty.','info');return;}
    const done=()=>App.toast('Script copied to your clipboard — paste it anywhere to share.','ok');
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done).catch(()=>fallbackCopy(text,done));
    }else fallbackCopy(text,done);
  }
};

function quoteName(n){return '"'+String(n).replace(/"/g,'""')+'"';}

function friendlyErr(title,hint){
  const e=new Error(title);
  e.friendly={title:String(title),hint:String(hint||'')};
  return e;
}

function parseDirective(raw){
  const s=raw.trim().replace(/;+\s*$/,'').trim();
  let m;
  if(m=s.match(/^CREATE\s+DATABASE\s+(IF\s+NOT\s+EXISTS\s+)?[`"'\[]?([A-Za-z_][\w-]*)[`"'\]]?\s*$/i))
    return {kind:'createDb',name:m[2],flag:!!m[1]};
  if(m=s.match(/^DROP\s+(?:DATABASE|SCHEMA)\s+(IF\s+EXISTS\s+)?[`"'\[]?([A-Za-z_][\w-]*)[`"'\]]?\s*$/i))
    return {kind:'dropDb',name:m[2],flag:!!m[1]};
  if(m=s.match(/^USE\s+[`"'\[]?([A-Za-z_][\w-]*)[`"'\]]?\s*$/i))
    return {kind:'use',name:m[1]};
  if(/^(?:SHOW|LIST)\s+(?:DATABASES|SCHEMAS)\s*$/i.test(s))
    return {kind:'showDbs'};
  if(/^SHOW\s+(?:FULL\s+)?TABLES(?:\s+LIKE\s+.+)?$/i.test(s))
    return {kind:'showTables'};
  if((m=s.match(/^(?:SHOW|LIST)\s+(?:COLUMNS|FIELDS)\s+(?:FROM|OF|IN)\s+[`"'\[]?([A-Za-z_][\w]*)[`"'\]]?\s*$/i)))
    return {kind:'describe',table:m[1]};
  if((m=s.match(/^(?:DESCRIBE|DESC|EXPLAIN)\s+[`"'\[]?([A-Za-z_][\w]*)[`"'\]]?\s*$/i)))
    return {kind:'describe',table:m[1]};
  if((m=s.match(/^TRUNCATE\s+(?:TABLE\s+)?[`"'\[]?([A-Za-z_][\w]*)[`"'\]]?\s*$/i)))
    return {kind:'truncate',table:m[1]};
  return null;
}

async function runBatch(src){
  const stmts=RN.splitStatements(src);
  const results=[];
  let stoppedAt=-1;
  for(let i=0;i<stmts.length;i++){
    const st={sql:stmts[i].sql,startLine:stmts[i].startLine};
    try{
      const d=parseDirective(st.sql);
      let item;
      if(d){
        item=await App.handleDirective(d);
      }else{
        if(!App.state.activeDbId)
          throw friendlyErr('No database is selected yet.','Run CREATE DATABASE mydb; right here — or click ＋ beside Database Explorer.');
        let sqlText=RN.convertInsertSet(st.sql)||st.sql;
        sqlText=RN.translateMysqlism(sqlText);
        const res=await App.sql.call('exec',{sql:sqlText});
        item=(res.results&&res.results[0])||null;
        if(!item)throw friendlyErr('No response from engine.','');
      }
      item.index=i;
      item.line=st.startLine;
      if(!item.sql)item.sql=st.sql.trim();
      results.push(item);
      if(!item.ok){stoppedAt=i;break;}
    }catch(err){
      const f=(err&&err.friendly)||{title:String(err.message||err),hint:''};
      results.push({ok:false,index:i,line:st.startLine,sql:st.sql.trim(),durationMs:0,rawError:f.title,friendly:f});
      stoppedAt=i;
      break;
    }
  }
  await App.persistDb();
  try{
    const sc=await App.sql.call('schema',{});
    if(sc.schema)App.applySchema(sc.schema);
  }catch(e){}
  return {results,stoppedAt,total:stmts.length,schema:App.state.schema};
}

function fallbackCopy(text,done){
  const ta=document.createElement('textarea');
  ta.value=text;
  ta.style.cssText='position:fixed;left:-999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  try{document.execCommand('copy');done();}
  catch(e){App.toast('Copy failed — select the text manually.','err');}
  ta.remove();
}

let projects,explorer,results,terminal,help,onboard,editor;

const scheduleAutosave=RN.debounce(()=>App.flushAutosave(),700);

function showScreen(name){
  $('home-screen').hidden=name!=='home';
  $('editor-screen').hidden=name!=='editor';
}

function applyUiPrefs(){
  const ws=document.querySelector('.workspace');
  let left=localStorage.getItem('rn-ui-left');
  let right=localStorage.getItem('rn-ui-right');
  if(left===null)left=innerWidth>940?'1':'0';
  if(right===null)right=innerWidth>1180?'1':'0';
  ws.classList.toggle('hide-left',left!=='1');
  ws.classList.toggle('hide-right',right!=='1');
  const wl=parseFloat(localStorage.getItem('rn-w-left'));
  const wr=parseFloat(localStorage.getItem('rn-w-right'));
  const ht=parseFloat(localStorage.getItem('rn-h-tabs'));
  const hterm=parseFloat(localStorage.getItem('rn-h-term'));
  const root=document.documentElement;
  if(wl&&!isNaN(wl))root.style.setProperty('--w-left',Math.min(Math.max(wl,170),innerWidth-420)+'px');
  if(wr&&!isNaN(wr))root.style.setProperty('--w-right',Math.min(Math.max(wr,200),innerWidth-470)+'px');
  if(ht&&!isNaN(ht))root.style.setProperty('--h-tabs',Math.min(Math.max(ht,120),innerHeight-330)+'px');
  if(hterm&&!isNaN(hterm))root.style.setProperty('--h-term',Math.min(Math.max(hterm,110),innerHeight-260)+'px');
}

function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  try{localStorage.setItem('rn-theme',theme);}catch(e){}
  document.querySelectorAll('.js-theme use').forEach(u=>u.setAttribute('href',theme==='light'?'#i-bulb-off':'#i-bulb'));
  const mc=document.querySelector('meta[name="theme-color"]');
  if(mc)mc.content=theme==='light'?'#ffffff':'#12101a';
}

function initDragBar(id,axis,onDrag,onReset){
  const el=document.getElementById(id);
  if(!el)return;
  let active=false;
  el.addEventListener('mousedown',e=>{
    if(e.button!==0)return;
    e.preventDefault();
    active=true;
    el.classList.add('active');
    document.body.classList.add('resizing',axis==='x'?'resizing-x':'resizing-y');
  });
  window.addEventListener('mousemove',e=>{
    if(!active)return;
    onDrag(e);
  });
  window.addEventListener('mouseup',()=>{
    if(!active)return;
    active=false;
    el.classList.remove('active');
    document.body.classList.remove('resizing','resizing-x','resizing-y');
    setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
  });
  if(onReset){
    el.addEventListener('dblclick',()=>{
      onReset();
      setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
    });
  }
}

async function init(){
  const sql=new SqlClient();
  App.sql=sql;
  await sql.ready.catch(async err=>{
    const diag=['Engine error: '+String(err.message||err),'Browser: '+navigator.userAgent.slice(0,70)];
    try{
      const r=await fetch('js/worker/sql.worker.js');
      diag.push('sql.worker.js: HTTP '+r.status+', '+(await r.text()).length+' bytes');
    }catch(e){diag.push('sql.worker.js fetch FAILED: '+e.message);}
    try{
      const r=await fetch('js/shared/utils.js');
      diag.push('utils.js: HTTP '+r.status+', '+(await r.text()).length+' bytes');
    }catch(e){diag.push('utils.js fetch FAILED: '+e.message);}
    try{
      const r=await fetch('vendor/sql-wasm.js');
      diag.push('sql-wasm.js: HTTP '+r.status+', '+(await r.text()).length+' bytes');
    }catch(e){diag.push('sql-wasm.js fetch FAILED: '+e.message);}
    try{
      const u=URL.createObjectURL(new Blob(['self.postMessage(1)']));
      await new Promise((res,rej)=>{
        const w=new Worker(u);
        w.onmessage=res;w.onerror=()=>rej(new Error('blob worker errored'));
        setTimeout(()=>rej(new Error('blob worker timeout')),2000);
      });
      diag.push('basic worker: works');
    }catch(e){diag.push('basic worker FAILED: '+e.message);}
    if(window.__rnErrors&&window.__rnErrors.length)diag.push('page errors: '+window.__rnErrors.slice(-4).join(' | '));
    document.body.innerHTML='<div style="padding:40px;font-family:sans-serif;color:#e8e4f4;background:#12101a;height:100vh;max-width:860px">'+
      '<h2>RessNote couldn\u2019t start</h2>'+
      '<p style="margin-top:10px"><button id="rn-fix" style="padding:10px 18px;font-size:14px;border-radius:8px;border:0;background:#8b5cf6;color:#fff;cursor:pointer">Repair &amp; reload</button>'+
      '<span style="opacity:.7;margin-left:12px">clears the offline cache, then reloads</span></p>'+
      '<pre style="margin-top:22px;padding:16px;background:#1c1927;border:1px solid #372f4a;border-radius:10px;font-size:12.5px;line-height:1.7;white-space:pre-wrap;color:#c9c2dd">'+diag.map(d=>RN.escapeHtml(d)).join('\n')+'</pre></div>';
    document.getElementById('rn-fix').addEventListener('click',async()=>{
      try{
        const rs=await navigator.serviceWorker.getRegistrations();
        await Promise.all(rs.map(r=>r.unregister()));
        const ks=await caches.keys();
        await Promise.all(ks.map(k=>caches.delete(k)));
      }catch(e){}
      location.reload();
    });
    throw err;
  });

  projects=initProjects(App);
  App.projects=projects;
  editor=initEditor(App);
  App.editor=editor;
  explorer=initExplorer(App);
  App.explorer=explorer;
  results=initResults(App);
  App.results=results;
  terminal=initTerminal(App);
  App.terminal=terminal;
  help=initHelp(App);
  App.help=help;
  onboard=initOnboard(App);
  App.onboard=onboard;
  help.render();

  $('btn-back-home').addEventListener('click',App.exitToHome);
  $('btn-run').addEventListener('click',App.run);
  $('btn-clear').addEventListener('click',()=>{
    if(editor.getValue().length>400){
      App.modal({title:'Clear the editor?',body:(()=>{
        const d=document.createElement('div');
        d.innerHTML='<p style="font-size:13px;color:var(--tx-dim)">This wipes the current script text (saved versions are kept). Continue?</p>';
        return d;})(),
        buttons:[{label:'Cancel'},{label:'Clear',danger:true,onClick:()=>{editor.setValue('');}}]});
    }else{
      editor.setValue('');
      editor.focus();
    }
  });
  $('btn-save').addEventListener('click',App.saveVersion);
  $('btn-share').addEventListener('click',App.share);
  $('btn-new-file').addEventListener('click',App.newFile);
  $('btn-new-db').addEventListener('click',App.newDatabase);
  $('btn-reset-db').addEventListener('click',App.resetActiveDb);
  $('file-tab').addEventListener('click',()=>{
    const ws=document.querySelector('.workspace');
    if(ws.classList.contains('hide-left')){
      ws.classList.remove('hide-left');
      localStorage.setItem('rn-ui-left','1');
    }
  });
  $('error-strip-close').addEventListener('click',App.hideErrorStrip);
  const termPanel=document.getElementById('terminal-panel');
  const applyTermPref=()=>{
    termPanel.hidden=localStorage.getItem('rn-term')!=='1';
    setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
  };
  applyTermPref();
  $('btn-toggle-term').addEventListener('click',()=>{
    localStorage.setItem('rn-term',termPanel.hidden?'1':'0');
    applyTermPref();
  });
  $('btn-clear-log').addEventListener('click',()=>{
    results.clearMessages();
    App.toast('Execution log cleared.','info');
  });

  document.querySelectorAll('.rtab').forEach(b=>b.addEventListener('click',()=>{
    document.querySelectorAll('.rtab').forEach(x=>x.classList.toggle('active',x===b));
    document.querySelectorAll('.rpane').forEach(p=>p.classList.remove('active'));
    document.getElementById(b.dataset.rtab+'-pane').classList.add('active');
  }));

  $('btn-toggle-left').addEventListener('click',()=>{
    const ws=document.querySelector('.workspace');
    const hidden=ws.classList.toggle('hide-left');
    localStorage.setItem('rn-ui-left',hidden?'0':'1');
    setTimeout(()=>window.dispatchEvent(new Event('resize')),220);
  });
  $('btn-toggle-right').addEventListener('click',()=>{
    const ws=document.querySelector('.workspace');
    const hidden=ws.classList.toggle('hide-right');
    localStorage.setItem('rn-ui-right',hidden?'0':'1');
    setTimeout(()=>window.dispatchEvent(new Event('resize')),220);
  });

  applyUiPrefs();
  applyTheme(document.documentElement.dataset.theme==='light'?'light':'dark');
  document.querySelectorAll('.js-theme').forEach(b=>b.addEventListener('click',()=>{
    applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light');
  }));
  initDragBar('drag-left','x',e=>{
    const w=Math.min(Math.max(e.clientX,170),window.innerWidth-420);
    document.documentElement.style.setProperty('--w-left',w+'px');
    localStorage.setItem('rn-w-left',String(w));
  },()=>{
    localStorage.removeItem('rn-w-left');
    document.documentElement.style.removeProperty('--w-left');
  });
  initDragBar('drag-right','x',e=>{
    const w=Math.min(Math.max(window.innerWidth-e.clientX,200),window.innerWidth-470);
    document.documentElement.style.setProperty('--w-right',w+'px');
    localStorage.setItem('rn-w-right',String(w));
  },()=>{
    localStorage.removeItem('rn-w-right');
    document.documentElement.style.removeProperty('--w-right');
  });
  initDragBar('drag-editor','y',e=>{
    const wsEl=document.querySelector('.workspace');
    if(!wsEl)return;
    const rect=wsEl.getBoundingClientRect();
    if(document.body.classList.contains('mode-python')){
      const h=Math.min(Math.max(rect.bottom-e.clientY,110),Math.max(rect.height-240,140));
      document.documentElement.style.setProperty('--h-term',h+'px');
      localStorage.setItem('rn-h-term',String(h));
    }else{
      const h=Math.min(Math.max(rect.bottom-e.clientY,120),Math.max(rect.height-330,140));
      document.documentElement.style.setProperty('--h-tabs',h+'px');
      localStorage.setItem('rn-h-tabs',String(h));
    }
  },()=>{
    const py=document.body.classList.contains('mode-python');
    localStorage.removeItem(py?'rn-h-term':'rn-h-tabs');
    document.documentElement.style.removeProperty(py?'--h-term':'--h-tabs');
  });
  const gateBtn=document.getElementById('btn-gate-newfile');
  if(gateBtn)gateBtn.addEventListener('click',()=>App.newFile());
  showScreen('home');
  await App.refreshProjects();

  if('serviceWorker' in navigator&&location.protocol.indexOf('http')===0){
    try{navigator.serviceWorker.register('sw.js');}catch(e){}
  }
}

window.addEventListener('beforeunload',()=>{try{App.flushAutosave();}catch(e){}});

init().catch(console.error);
