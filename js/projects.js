import idb from './db.js';

const SOFT_QUOTA=50*1024*1024;

export function initProjects(App){
  const grid=document.getElementById('projects-grid');
  const emptyEl=document.getElementById('home-empty');
  const countEl=document.getElementById('home-count');

  function initials(name){
    return name.trim().slice(0,1).toUpperCase()||'?';
  }

  async function render(){
    const projects=await idb.listProjects();
    grid.innerHTML='';
    emptyEl.hidden=projects.length>0;
    countEl.textContent=projects.length?projects.length+' saved on this computer':'';
    for(const p of projects.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))){
      let usage={bytes:0,dbs:0,files:0};
      try{usage=await idb.projectUsage(p.id);}catch(e){}
      const card=document.createElement('div');
      card.className='proj-card';
      card.innerHTML=
        '<div class="pc-top">'+
          '<span class="pc-avatar">'+RN.escapeHtml(initials(p.name))+'</span>'+
          '<div style="min-width:0"><div class="pc-name">'+RN.escapeHtml(p.name)+'</div>'+
          '<div class="pc-owner">by '+RN.escapeHtml(p.owner||'—')+'</div></div>'+
          '<span class="pc-type '+(p.type==='python'?'py':'sql')+'">'+(p.type==='python'?'Python':'SQL')+'</span>'+
          '<span class="pc-menu-wrap"></span>'+
        '</div>'+
        '<div class="pc-meta">'+
          '<span class="meta-chip">'+usage.dbs+' db'+(usage.dbs===1?'':'s')+'</span>'+
          '<span class="meta-chip">'+usage.files+' script'+(usage.files===1?'':'s')+'</span>'+
          '<span class="meta-chip">'+RN.fmtBytes(usage.bytes)+'</span>'+
        '</div>'+
        '<div class="pc-foot">opened '+RN.timeAgo(p.updatedAt||p.createdAt)+'</div>';
      card.addEventListener('click',()=>App.enterProject(p.id));
      const menuWrap=card.querySelector('.pc-menu-wrap');
      menuWrap.appendChild(buildMenu(card,p));
      grid.appendChild(card);
    }
    if(!projects.length){
      const tile=document.createElement('button');
      tile.className='proj-new';
      tile.innerHTML='<svg class="ic"><use href="#i-plus"/></svg>New Project';
      tile.addEventListener('click',openNewProjectModal);
      grid.appendChild(tile);
    }else{
      let tile=grid.querySelector('.proj-new');
      if(!tile){
        tile=document.createElement('button');
        tile.className='proj-new';
        tile.innerHTML='<svg class="ic"><use href="#i-plus"/></svg>New Project';
        tile.addEventListener('click',openNewProjectModal);
        grid.appendChild(tile);
      }
    }
  }

  function buildMenu(card,p){
    const wrap=document.createElement('span');
    wrap.style.position='relative';
    wrap.style.display='inline-block';
    const btn=document.createElement('button');
    btn.className='icon-btn small';
    btn.title='Project options';
    btn.innerHTML='<svg class="ic"><use href="#i-dots"/></svg>';
    btn.addEventListener('click',e=>{
      e.stopPropagation();
      menu.hidden=!menu.hidden;
    });
    const menu=document.createElement('div');
    menu.className='menu';
    menu.hidden=true;
    [
      {label:'Open',fn:()=>App.enterProject(p.id)},
      {label:'Rename',fn:()=>renameProject(p)},
      {label:'Duplicate',fn:()=>duplicateProject(p)},
      {label:'Export as file',fn:()=>exportProject(p)},
      {label:'Delete',danger:true,fn:()=>deleteProject(p)}
    ].forEach(a=>{
      const b=document.createElement('button');
      b.textContent=a.label;
      if(a.danger)b.style.color='var(--err)';
      b.addEventListener('click',ev=>{ev.stopPropagation();menu.hidden=true;a.fn();});
      menu.appendChild(b);
    });
    document.addEventListener('click',()=>{menu.hidden=true;});
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    return wrap;
  }

  function openNewProjectModal(){
    const body=document.createElement('div');
    body.innerHTML=
      '<div class="form-row"><label class="form-label">Notebook type</label>'+
      '<div class="np-types">'+
        '<button type="button" class="np-type active" data-type="sql"><svg class="ic"><use href="#i-database"/></svg><span class="npt-name">SQL</span><span class="npt-desc">Databases, tables &amp; queries</span></button>'+
        '<button type="button" class="np-type" data-type="python"><svg class="ic"><use href="#i-zap"/></svg><span class="npt-name">Python</span><span class="npt-desc">Real Python code + terminal</span></button>'+
      '</div></div>'+
      '<div class="form-row"><label class="form-label" for="np-name">Project name</label>'+
      '<input class="text" id="np-name" placeholder="e.g. Aayushproject" maxlength="40"></div>'+
      '<div class="form-row"><label class="form-label" for="np-owner">Your name</label>'+
      '<input class="text" id="np-owner" placeholder="Shown so others sharing this computer know whose work this is" maxlength="30"></div>'+
      '<div class="mini-print">Each project is a separate workspace with its own '+( 'databases and scripts. ' )+
      'Projects aren\u2019t password protected — anyone using this computer can open them, so don\u2019t store real personal data.</div>';
    let chosenType='sql';
    body.querySelectorAll('.np-type').forEach(btn=>{
      btn.addEventListener('click',()=>{
        chosenType=btn.dataset.type;
        body.querySelectorAll('.np-type').forEach(b=>b.classList.toggle('active',b===btn));
      });
    });
    App.modal({
      title:'New Project',
      body,
      buttons:[
        {label:'Cancel'},
        {label:'Create Project',primary:true,onClick:async()=>{
          const name=body.querySelector('#np-name').value.trim();
          const owner=body.querySelector('#np-owner').value.trim();
          if(!name){body.querySelector('#np-name').focus();return false;}
          const now=Date.now();
          const proj={
            id:RN.uid(),name,owner,
            type:chosenType==='python'?'python':'sql',
            createdAt:now,updatedAt:now,
            activeDbId:null,activeFileId:null
          };
          await idb.putProject(proj);
          await App.refreshProjects();
          await App.enterProject(proj.id,{tour:true});
        }}
      ]
    });
    setTimeout(()=>body.querySelector('#np-name').focus(),50);
  }

  async function renameProject(p){
    const body=document.createElement('div');
    body.innerHTML='<div class="form-row"><label class="form-label">Project name</label><input class="text" id="rp-name" maxlength="40"></div>';
    const input=body.querySelector('#rp-name');
    input.value=p.name;
    App.modal({title:'Rename Project',body,buttons:[
      {label:'Cancel'},
      {label:'Save',primary:true,onClick:async()=>{
        const name=input.value.trim();
        if(!name)return false;
        p.name=name;p.updatedAt=Date.now();
        await idb.putProject(p);
        await App.refreshProjects();
      }}
    ]});
    setTimeout(()=>input.focus(),50);
  }

  async function duplicateProject(p){
    const dbs=await idb.listDatabases(p.id);
    const files=await idb.listFiles(p.id);
    const now=Date.now();
    const np=Object.assign({},p,{
      id:RN.uid(),
      name:p.name+' copy',
      createdAt:now,updatedAt:now,
      activeDbId:null,activeFileId:null
    });
    await idb.putProject(np);
    for(const d of dbs)
      await idb.putDatabase(Object.assign({},d,{id:RN.uid(),projectId:np.id,createdAt:now,updatedAt:now}));
    for(const f of files)
      await idb.putFile(Object.assign({},f,{id:RN.uid(),projectId:np.id,createdAt:now,updatedAt:now}));
    await App.refreshProjects();
    App.toast('Project duplicated.','ok');
  }

  async function exportProject(p){
    const dbs=await idb.listDatabases(p.id);
    const files=await idb.listFiles(p.id);
    const out={
      app:'ressnote',version:1,
      project:{name:p.name,owner:p.owner,createdAt:p.createdAt},
      databases:dbs.map(d=>({name:d.name,data:RN.toBase64(d.data||new ArrayBuffer(0))})),
      files:files.map(f=>({name:f.name,content:f.content}))
    };
    const safe=p.name.replace(/[^a-z0-9_-]+/gi,'-').toLowerCase();
    RN.download('ressnote-'+safe+'.json',JSON.stringify(out),'application/json');
    App.toast('Project exported as a .json file.','ok');
  }

  async function deleteProject(p){
    const body=document.createElement('div');
    body.innerHTML=
      '<div class="danger-note"><svg class="ic"><use href="#i-alert"/></svg>'+
      '<span>This permanently deletes <b>'+RN.escapeHtml(p.name)+'</b> — every database, script and version in it. There is no account to recover it from.</span></div>'+
      '<div class="form-row"><label class="form-label">Type the project name to confirm</label><input class="text" id="dp-confirm" placeholder="'+RN.escapeHtml(p.name)+'"></div>';
    const input=body.querySelector('#dp-confirm');
    App.modal({title:'Delete Project?',body,buttons:[
      {label:'Keep it'},
      {label:'Delete forever',danger:true,onClick:async()=>{
        if(input.value.trim()!==p.name){input.focus();input.select();return false;}
        await idb.deleteProject(p.id);
        await App.refreshProjects();
        App.toast('Project deleted.','info');
      }}
    ]});
    setTimeout(()=>input.focus(),50);
  }

  function importFromFile(file){
    const reader=new FileReader();
    reader.onload=async()=>{
      try{
        const data=JSON.parse(reader.result);
        if(data.app!=='ressnote'||!data.project)throw new Error('bad shape');
        const now=Date.now();
        const p={
          id:RN.uid(),
          name:data.project.name||'Imported project',
          owner:data.project.owner||'',
          createdAt:data.project.createdAt||now,
          updatedAt:now,
          activeDbId:null,activeFileId:null
        };
        while((await idb.listProjects()).some(x=>x.name===p.name))p.name+=' (imported)';
        await idb.putProject(p);
        for(const d of (data.databases||[]))
          await idb.putDatabase({id:RN.uid(),projectId:p.id,name:d.name,data:RN.fromBase64(d.data),createdAt:now,updatedAt:now});
        for(const f of (data.files||[]))
          await idb.putFile({id:RN.uid(),projectId:p.id,name:f.name,content:f.content||'',createdAt:now,updatedAt:now,versions:[]});
        await App.refreshProjects();
        App.toast('Project imported.','ok');
      }catch(err){
        App.toast('That file doesn’t look like an exported RessNote project.','err');
      }
    };
    reader.readAsText(file);
  }

  document.getElementById('btn-import-project').addEventListener('click',()=>{
    document.getElementById('import-file-input').click();
  });
  document.getElementById('import-file-input').addEventListener('change',e=>{
    const f=e.target.files[0];
    if(f)importFromFile(f);
    e.target.value='';
  });

  const banner=document.getElementById('disclaimer-banner');
  try{
    if(localStorage.getItem('rn-disclaimer-hidden')==='1')banner.remove();
  }catch(e){}
  banner.querySelector('#disclaimer-close')&&banner.querySelector('#disclaimer-close').addEventListener('click',()=>{
    banner.remove();
    try{localStorage.setItem('rn-disclaimer-hidden','1');}catch(e){}
  });

  document.getElementById('btn-new-project-empty').addEventListener('click',openNewProjectModal);

  return {render};
}

export {SOFT_QUOTA};
