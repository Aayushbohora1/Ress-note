export function initExplorer(App){
  const treeEl=document.getElementById('db-tree');
  const filesEl=document.getElementById('files-list');
  const storageFill=document.getElementById('storage-fill');
  const storageText=document.getElementById('storage-text');
  const storageBox=storageFill.closest('.storage');

  function icon(id){
    return '<svg class="ic"><use href="#i-'+id+'"/></svg>';
  }

  function row(opts){
    const d=document.createElement('div');
    d.className='trow'+(opts.cls?' '+opts.cls:'');
    d.innerHTML=(opts.twisty||'')+(opts.dot||'')+(opts.icon||'')+
      '<span class="row-name">'+RN.escapeHtml(opts.name||'')+'</span>'+
      (opts.badge||'')+(opts.actions||'');
    if(opts.title)d.title=opts.title;
    return d;
  }

  function twisty(open){
    return '<span class="twisty'+(open?' expanded':'')+'">'+icon('chev-r')+'</span>';
  }

  function kebab(actions,title){
    const wrap=document.createElement('span');
    wrap.className='menu-wrap';
    wrap.style.position='relative';
    const btn=document.createElement('button');
    btn.className='icon-btn small';
    btn.title=title||'Options';
    btn.innerHTML=icon('dots');
    const menu=document.createElement('div');
    menu.className='menu';
    menu.hidden=true;
    actions.forEach(a=>{
      const b=document.createElement('button');
      b.textContent=a.label;
      if(a.danger)b.style.color='var(--err)';
      b.addEventListener('click',ev=>{
        ev.stopPropagation();
        menu.hidden=true;
        a.fn();
      });
      menu.appendChild(b);
    });
    btn.addEventListener('click',ev=>{
      ev.stopPropagation();
      const r=btn.getBoundingClientRect();
      menu.style.top='26px';
      menu.style.right='0px';
      menu.hidden=!menu.hidden;
    });
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    return wrap;
  }

  document.addEventListener('click',()=>{
    document.querySelectorAll('.menu-wrap .menu:not([hidden])').forEach(m=>{m.hidden=true;});
  });

  function render(){
    treeEl.innerHTML='';
    const dbs=App.state.dbs;
    if(!dbs.length){
      treeEl.innerHTML='<div class="tree-empty">No databases yet.<br>Click <b>+</b> above to create one — or reset to the sample school database.</div>';
      return;
    }
    dbs.forEach(dbRec=>{
      const isActive=dbRec.id===App.state.activeDbId;
      const block=document.createElement('div');
      block.className='db-block';
      const actions=[];
      if(App.state.dbs.length>1)
        actions.push({label:'Delete database',danger:true,fn:()=>App.dropDatabase(dbRec)});
      const r=row({
        name:dbRec.name,
        cls:isActive?'active-db':'',
        title:isActive?'Active database — queries run here':'Click to switch to this database',
        dot:'<span class="db-dot"></span>',
        icon:icon('database'),
        badge:isActive?'<span class="count-badge">active</span>':'',
        actions:'<span class="row-actions">'+(actions.length?'__K__':'')+'</span>'
      });
      r.classList.add('db-row');
      if(actions.length){
        const holder=r.querySelector('.row-actions');
        holder.replaceChildren();
        holder.appendChild(kebab(actions));
      }
      r.addEventListener('click',()=>App.openDb(dbRec));
      block.appendChild(r);
      if(isActive&&App.state.schema&&App.state.schema.objects.length){
        const kidsEl=document.createElement('div');
        kidsEl.className='kids';
        App.state.schema.objects.forEach(obj=>{
          const objRow=row({
            name:obj.name,
            icon:icon(obj.type==='view'?'layers':'table'),
            badge:'<span class="count-badge">'+obj.count+'</span>',
            title:'Click to preview rows',
            actions:'<span class="row-actions"></span>'
          });
          const acts=objRow.querySelector('.row-actions');
          acts.appendChild(kebab([
            {label:'Preview rows',fn:()=>App.previewTable(obj)},
            ...(obj.type==='table'?[{label:'Edit data',fn:()=>App.editTableData(obj)}]:[]),
            {label:'Copy name',fn:()=>{navigator.clipboard.writeText(obj.name);App.toast('Copied “'+obj.name+'”','ok');}},
            {label:'Drop '+(obj.type==='view'?'view':'table'),danger:true,fn:()=>App.dropTable(obj)}
          ]));
          objRow.addEventListener('click',e=>{
            if(e.target.closest('.menu-wrap'))return;
            App.previewTable(obj);
          });
          kidsEl.appendChild(objRow);
          const colKids=document.createElement('div');
          colKids.className='kids';
          obj.columns.forEach(c=>{
            const cRow=row({
              name:c.name,
              icon:icon('minus'),
              cls:'col-row',
              title:(c.type||'?')+(c.pk?' · primary key':''),
              badge:'<span class="type-badge">'+RN.escapeHtml(c.type||'—')+'</span>'+(c.pk?'<span class="pk-badge" title="Primary key">'+icon('key')+'</span>':'')
            });
            cRow.addEventListener('click',e=>{
              e.stopPropagation();
              App.insertIntoEditor(c.name);
            });
            colKids.appendChild(cRow);
          });
          kidsEl.appendChild(colKids);
        });
        block.appendChild(kidsEl);
      }
      treeEl.appendChild(block);
    });
  }

  function renderFiles(){
    filesEl.innerHTML='';
    const files=[...App.state.files].sort((a,b)=>a.name.localeCompare(b.name));
    if(!files.length){
      filesEl.innerHTML='<div class="files-empty">No scripts yet.<br>Hit <b>+</b> to create your first .sql file.</div>';
      return;
    }
    files.forEach(f=>{
      const el=document.createElement('div');
      el.className='fitem'+(f.id===App.state.activeFileId?' active':'');
      el.innerHTML=icon('file')+
        '<span class="fmeta"><span class="fname">'+RN.escapeHtml(f.name)+'</span><br><span class="ftime">'+RN.timeAgo(f.updatedAt||f.createdAt)+'</span></span>'+
        '<span class="factions"></span>';
      const acts=el.querySelector('.factions');
      acts.appendChild(kebab([
        {label:'Rename',fn:()=>App.renameFile(f)},
        {label:'Version history',fn:()=>App.showHistory(f)},
        {label:'Download .sql',fn:()=>RN.download(f.name,f.content,'text/plain')},
        {label:'Delete file',danger:true,fn:()=>App.deleteFile(f)}
      ]));
      el.addEventListener('click',e=>{
        if(e.target.closest('.menu-wrap'))return;
        App.openFile(f.id);
      });
      filesEl.appendChild(el);
    });
  }

  function renderStorage(usage,quotaBytes){
    const pct=Math.min(100,(usage/quotaBytes)*100);
    storageFill.style.width=pct.toFixed(1)+'%';
    storageText.textContent=RN.fmtBytes(usage)+' of ~'+RN.fmtBytes(quotaBytes)+' used';
    storageBox.classList.toggle('warn',pct>80);
  }

  return {render,renderFiles,renderStorage};
}
