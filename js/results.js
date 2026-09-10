export function initResults(App){
  const tabs=[...document.querySelectorAll('.tab')];
  const panes={output:document.getElementById('pane-output'),messages:document.getElementById('pane-messages'),explain:document.getElementById('pane-explain')};
  const msgBadge=document.getElementById('msg-badge');
  const resultWrap=document.getElementById('result-wrap');
  const outputEmpty=document.getElementById('output-empty');
  const summaryBar=document.getElementById('summary-bar');
  const messagesLog=document.getElementById('messages-log');
  const messagesEmpty=document.getElementById('messages-empty');
  const explainBody=document.getElementById('explain-body');
  const explainEmpty=document.getElementById('explain-empty');
  const exportBtn=document.getElementById('btn-export');
  const exportMenu=document.getElementById('export-menu');
  const viewBtns=[...document.querySelectorAll('.vt')];

  let sortCol=-1;
  let sortDir=0;
  let errCount=0;
  const DISPLAY_CAP=500;

  function activate(name){
    tabs.forEach(t=>t.classList.toggle('active',t.dataset.tab===name));
    Object.entries(panes).forEach(([k,p])=>p.classList.toggle('active',k===name));
    if(name==='messages'){errCount=0;msgBadge.hidden=true;}
    if(name==='explain')App.runExplain();
  }

  tabs.forEach(t=>t.addEventListener('click',()=>activate(t.dataset.tab)));

  viewBtns.forEach(b=>b.addEventListener('click',()=>{
    App.state.view=b.dataset.view;
    viewBtns.forEach(x=>x.classList.toggle('active',x===b));
    if(App.state.lastSelect)renderResult(App.state.lastSelect);
  }));

  exportBtn.addEventListener('click',e=>{
    e.stopPropagation();
    if(!App.state.lastSelect){App.toast('Run a query first — there are no results to export.','info');return;}
    exportMenu.hidden=!exportMenu.hidden;
  });
  document.addEventListener('click',()=>{exportMenu.hidden=true;});
  exportMenu.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{
    exportMenu.hidden=true;
    const sel=App.state.lastSelect;
    if(!sel)return;
    const stamp=new Date().toISOString().slice(0,10);
    if(b.dataset.fmt==='csv'){
      RN.download('ressnote-'+stamp+'.csv',RN.csvFrom(sel.columns,sel.rows),'text/csv');
    }else{
      RN.download('ressnote-'+stamp+'.json',RN.jsonFrom(sel.columns,sel.rows),'application/json');
    }
    App.toast('Export started — check your downloads.','ok');
  }));

  function chip(html,cls){
    return '<span class="chip'+(cls?' '+cls:'')+'">'+html+'</span>';
  }

  function setSummary(parts){
    if(!parts||!parts.length){summaryBar.hidden=true;summaryBar.innerHTML='';return;}
    summaryBar.hidden=false;
    summaryBar.innerHTML=parts.join('');
  }

  function log(kind,text){
    messagesEmpty.hidden=true;
    messagesLog.hidden=false;
    if(kind==='err'){
      errCount++;
      msgBadge.textContent=String(Math.min(errCount,99));
      msgBadge.hidden=false;
    }
    const line=document.createElement('div');
    line.className='msg '+kind;
    const t=new Date().toLocaleTimeString([],{hour12:false});
    line.innerHTML='<span class="msg-time">'+t+'</span><span>'+(kind==='cmd'?text:RN.escapeHtml(text))+'</span>';
    messagesLog.appendChild(line);
    while(messagesLog.children.length>300)messagesLog.removeChild(messagesLog.firstChild);
    messagesLog.scrollTop=messagesLog.scrollHeight;
  }

  function clearMessages(){
    messagesLog.innerHTML='';
    messagesLog.hidden=true;
    messagesEmpty.hidden=false;
    errCount=0;
    msgBadge.hidden=true;
  }

  function reset(){
    clearMessages();
    resultWrap.hidden=true;
    outputEmpty.style.display='';
    setSummary(null);
    explainBody.hidden=true;
    explainBody.innerHTML='';
    explainEmpty.style.display='';
    App.state.lastSelect=null;
    App.state.lastStmt='';
    sortCol=-1;sortDir=0;errCount=0;
    msgBadge.hidden=true;
  }

  function sortedRows(sel){
    if(!sortDir||sortCol<0)return sel.rows;
    const col=sortCol;
    const dir=sortDir;
    return [...sel.rows].sort((a,b)=>{
      const x=a[col],y=b[col];
      if(x===null)return dir>0?1:-1;
      if(y===null)return dir>0?-1:1;
      if(typeof x==='number'&&typeof y==='number')return (x-y)*dir;
      return String(x).localeCompare(String(y),undefined,{numeric:true})*dir;
    });
  }

  function renderTable(sel){
    const rows=sortedRows(sel);
    const shown=rows.slice(0,DISPLAY_CAP);
    let html='<table class="rtable"><thead><tr><th class="rownum">#</th>';
    sel.columns.forEach((c,i)=>{
      let ind='<span class="sort-ind">'+(sortCol===i?(sortDir>0?'▲':'▼'):'⇅')+'</span>';
      html+='<th data-col="'+i+'">'+RN.escapeHtml(c)+ind+'</th>';
    });
    html+='</tr></thead><tbody>';
    shown.forEach((r,ri)=>{
      html+='<tr><td class="rownum">'+(ri+1)+'</td>';
      r.forEach(v=>{
        if(v===null)html+='<td class="null">NULL</td>';
        else if(typeof v==='number')html+='<td class="num">'+RN.escapeHtml(String(v))+'</td>';
        else html+='<td>'+RN.escapeHtml(String(v))+'</td>';
      });
      html+='</tr>';
    });
    html+='</tbody></table>';
    if(rows.length>DISPLAY_CAP)
      html+='<div class="result-note">Showing first '+DISPLAY_CAP+' of '+rows.length.toLocaleString()+' rows — use Export to download everything.</div>';
    resultWrap.innerHTML=html;
    resultWrap.querySelectorAll('th[data-col]').forEach(th=>{
      th.addEventListener('click',()=>{
        const c=Number(th.dataset.col);
        if(sortCol!==c){sortCol=c;sortDir=1;}
        else if(sortDir===1)sortDir=-1;
        else{sortDir=0;sortCol=-1;}
        renderTable(sel);
      });
    });
  }

  function renderGrid(sel){
    const rows=sortedRows(sel).slice(0,200);
    let html='<div class="rgrid">';
    rows.forEach((r,ri)=>{
      html+='<div class="rcard"><div class="rcard-title"><svg class="ic"><use href="#i-table"/></svg>row '+(ri+1)+'</div>';
      r.forEach((v,i)=>{
        html+='<div class="rfield"><span class="rf-k" title="'+RN.escapeHtml(sel.columns[i])+'">'+RN.escapeHtml(sel.columns[i])+'</span><span class="rf-v'+(v===null?' nil':'')+'">'+(v===null?'NULL':RN.escapeHtml(String(v)))+'</span></div>';
      });
      html+='</div>';
    });
    html+='</div>';
    if(sel.rows.length>200)html+='<div class="result-note">Showing first 200 rows as cards.</div>';
    resultWrap.innerHTML=html;
  }

  function renderList(sel){
    const rows=sortedRows(sel).slice(0,500);
    let html='<div class="rlist">';
    rows.forEach((r,ri)=>{
      html+='<div class="lrow"><span class="lnum">'+(ri+1)+'</span>';
      r.slice(0,4).forEach((v,i)=>{
        html+='<span class="lkey">'+RN.escapeHtml(sel.columns[i])+':</span><span class="lval'+(v===null?' nil':'')+'" title="'+RN.escapeHtml(String(v))+'">'+(v===null?'NULL':RN.escapeHtml(String(v)))+'</span>';
      });
      if(r.length>4)html+='<span class="muted">+ '+ (r.length-4)+' more…</span>';
      html+='</div>';
    });
    html+='</div>';
    resultWrap.innerHTML=html;
  }

  function renderResult(sel){
    outputEmpty.style.display='none';
    resultWrap.hidden=false;
    if(App.state.view==='grid')renderGrid(sel);
    else if(App.state.view==='list')renderList(sel);
    else renderTable(sel);
  }

  function showResults(payload){
    const items=payload.results||[];
    const okItems=items.filter(i=>i.ok);
    const badItems=items.filter(i=>!i.ok);
    const chips=[];
    if(items.length){
      const totalMs=Math.round(items.reduce((a,i)=>a+i.durationMs,0)*100)/100;
      chips.push(chip('<b>'+payload.total+'</b> statement'+(payload.total===1?'':'s')+' · <b>'+totalMs+'</b> ms'));
      if(okItems.length&&badItems.length)chips.push(chip('<b>'+okItems.length+'</b> ok, <b>'+badItems.length+'</b> failed','bad'));
      else if(badItems.length)chips.push(chip('failed at statement <b>#'+(badItems[0].index+1)+'</b>','bad'));
    }
    const selectItem=[...items].reverse().find(i=>i.ok&&i.kind==='select');
    const dmlItems=okItems.filter(i=>i.kind==='dml');
    const ddlItems=okItems.filter(i=>i.kind==='ddl'||i.kind==='txn');
    const dbopItems=okItems.filter(i=>i.kind==='dbop');
    if(selectItem){
      App.state.lastSelect={columns:selectItem.columns,rows:selectItem.rows};
      chips.push(chip('<b>'+selectItem.rowCount.toLocaleString()+'</b> row'+(selectItem.rowCount===1?'':'s')+', <b>'+selectItem.columns.length+'</b> column'+(selectItem.columns.length===1?'':'s')));
      renderResult({columns:selectItem.columns,rows:selectItem.rows});
    }else if(dbopItems.length&&!dmlItems.length&&!ddlItems.length){
      const lastMsg=dbopItems[dbopItems.length-1].message;
      App.state.lastSelect=null;
      resultWrap.hidden=false;
      outputEmpty.style.display='none';
      resultWrap.innerHTML='<div class="empty-state"><svg class="ic big"><use href="#i-check"/></svg><h4>'+RN.escapeHtml(lastMsg)+'</h4><p>The database tree on the left is up to date.</p></div>';
      chips.push(chip('<b>'+dbopItems.length+'</b> database change'+(dbopItems.length===1?'':'s')));
    }else if(dmlItems.length){
      const affected=dmlItems.reduce((a,i)=>a+(i.rowsAffected||0),0);
      App.state.lastSelect=null;
      resultWrap.hidden=false;
      outputEmpty.style.display='none';
      resultWrap.innerHTML='<div class="empty-state"><svg class="ic big"><use href="#i-check"/></svg><h4>Done — no rows to show</h4><p>This was a data-change script. '+affected+' row'+(affected===1?' was':'s were')+' affected in total. Run a SELECT to see data here.</p></div>';
      chips.push(chip('<b>'+affected+'</b> row'+(affected===1?'':'s')+' changed'));
    }else if(ddlItems.length){
      App.state.lastSelect=null;
      resultWrap.hidden=false;
      outputEmpty.style.display='none';
      resultWrap.innerHTML='<div class="empty-state"><svg class="ic big"><use href="#i-check"/></svg><h4>Schema updated</h4><p>Your change is applied — the Database Explorer on the left already shows the new structure.</p></div>';
    }else{
      App.state.lastSelect=null;
    }
    setSummary(chips.length?chips:null);
  }

  function showErrorState(item){
    setSummary([chip('✗ statement <b>#'+(item.index+1)+'</b> failed','bad'),chip('Ln <b>'+item.line+'</b>')]);
  }

  function showExplainError(friendly){
    explainEmpty.style.display='none';
    explainBody.hidden=false;
    explainBody.innerHTML='<div class="xp-row"><span class="xp-id">!</span><span class="xp-detail" style="color:var(--err)">'+RN.escapeHtml(friendly.title)+'</span></div>'+(friendly.hint?'<div class="xp-row" style="--depth:18px;border-color:transparent;color:var(--tx-dim)">'+RN.escapeHtml(friendly.hint)+'</div>':'');
  }

  function renderExplain(payload){
    if(payload.empty){
      explainEmpty.style.display='';
      explainBody.hidden=true;
      return;
    }
    if(payload.error){
      showExplainError(payload.friendly||{title:payload.error,hint:''});
      return;
    }
    explainEmpty.style.display='none';
    explainBody.hidden=false;
    const cols=payload.columns.map(c=>c.toLowerCase());
    const idI=cols.indexOf('id'),pI=cols.indexOf('parent'),dI=Math.max(cols.indexOf('detail'),0);
    const depthOf=id=>{
      let d=0;
      let guard=0;
      let cur=id;
      const map={};
      payload.rows.forEach(r=>map[r[idI]]=r[pI]);
      while(cur&&guard++<50){cur=map[cur];if(cur!=null)d++;}
      return d;
    };
    let html='<div style="color:var(--tx-faint);font-size:11px;margin-bottom:8px">EXPLAIN QUERY PLAN · '+RN.escapeHtml(payload.sql.slice(0,160))+(payload.sql.length>160?'…':'')+'</div>';
    payload.rows.forEach((r,ix)=>{
      const detail=String(r[dI]||'');
      const depth=(idI>=0&&pI>=0)?depthOf(r[idI]):ix;
      let styled=RN.escapeHtml(detail);
      styled=styled.replace(/^(SCAN|SEARCH)(\s+)/,'<span class="xp-scan">$1$2</span>');
      (App.state.schema.objects||[]).forEach(o=>{
        styled=styled.replace(new RegExp('\\b('+o.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')\\b','g'),'<b>$1</b>');
      });
      html+='<div class="xp-row" style="--depth:'+(depth*22)+'px"><span class="xp-id">'+RN.escapeHtml(String(ix+1))+'</span><span class="xp-detail">'+styled+'</span></div>';
    });
    if(!payload.rows.length)html+='<div class="xp-row"><span class="xp-detail muted">SQLite returned no plan steps for this statement.</span></div>';
    explainBody.innerHTML=html;
  }

  document.getElementById('try-sql').addEventListener('click',()=>{
    App.insertIntoEditor(document.getElementById('try-sql').textContent);
    App.run();
  });
  document.getElementById('try-create').addEventListener('click',()=>{
    App.insertIntoEditor(document.getElementById('try-create').textContent);
    App.editor.focus();
  });

  return {activate,showResults,showErrorState,setSummary,log,clearMessages,reset,renderExplain,showExplainError};
}
