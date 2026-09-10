export function initEditor(App){
  const shell=document.getElementById('editor-shell');
  const body=shell.querySelector('.edit-body');
  const ta=document.getElementById('sql-input');
  const hl=document.getElementById('hl');
  const gutter=document.getElementById('gutter');
  const caretLine=document.getElementById('caret-line');
  const popup=document.getElementById('ac-popup');
  const posLabel=document.getElementById('pos-label');

  let dict=[];
  let acItems=[];
  let acIndex=0;
  let acOpen=false;
  let composing=false;
  const LINE_H=20;
  const PAD_TOP=12;

  function renderHighlight(){
    const v=ta.value;
    hl.innerHTML=RN.tokenizeHighlight(v,App.state.mode)+'\n';
    const count=v?v.split('\n').length:1;
    let g='';
    for(let i=1;i<=count;i++)g+=i+'\n';
    gutter.textContent=g;
    const w=Math.max(46,18+String(count).length*8);
    gutter.style.width=w+'px';
  }

  function metrics(){
    const cs=getComputedStyle(ta);
    return {font:cs.font,ls:cs.letterSpacing,tab:cs.tabSize,padL:parseFloat(cs.paddingLeft),padR:parseFloat(cs.paddingRight)};
  }

  function caretPixel(){
    const m=metrics();
    const mirror=document.createElement('div');
    mirror.style.cssText='position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;';
    mirror.style.font=m.font;
    mirror.style.letterSpacing=m.ls;
    mirror.tabSize=m.tab;
    mirror.textContent=ta.value.slice(0,ta.selectionStart);
    const marker=document.createElement('span');
    marker.textContent='\u200b';
    mirror.appendChild(marker);
    body.appendChild(mirror);
    const x=m.padL+marker.offsetLeft;
    const y=PAD_TOP+marker.offsetTop;
    mirror.remove();
    return {x:x-ta.scrollLeft,y:y-ta.scrollTop};
  }

  function updateCaretLine(){
    const pos=ta.selectionStart;
    const upto=ta.value.slice(0,pos);
    const ln=upto.split('\n').length;
    const top=PAD_TOP+(ln-1)*LINE_H-ta.scrollTop;
    caretLine.style.transform='translateY('+top+'px)';
    const lastNl=upto.lastIndexOf('\n');
    const col=pos-lastNl;
    posLabel.textContent='Ln '+ln+', Col '+col;
  }

  function syncScroll(){
    hl.scrollTop=ta.scrollTop;
    hl.scrollLeft=ta.scrollLeft;
    gutter.scrollTop=ta.scrollTop;
    updateCaretLine();
    if(acOpen)positionPopup();
  }

  function closeAc(){
    acOpen=false;
    popup.hidden=true;
    popup.innerHTML='';
    acItems=[];
  }

  function buildDictionary(){
    const items=new Map();
    const add=(label,kind)=>{
      const k=label.toLowerCase();
      if(!items.has(k))items.set(k,{label,kind});
    };
    if(App.state.mode==='python'){
      RN.PY_KEYWORDS.forEach(k=>add(k,'keyword'));
      RN.PY_FUNCTIONS.forEach(f=>add(f+'(','function'));
    }else{
      RN.KEYWORDS.forEach(k=>add(k,'keyword'));
      RN.FUNCTIONS.forEach(f=>add(f+'(','function'));
      (App.state.schema&&App.state.schema.objects||[]).forEach(o=>{
        add(o.name,o.type==='view'?'view':'table');
        o.columns.forEach(c=>add(c.name,'column'));
      });
    }
    dict=[...items.values()];
  }

  function tokenBefore(){
    const pos=ta.selectionStart;
    const slice=ta.value.slice(Math.max(0,pos-72),pos);
    const m=/[A-Za-z_][A-Za-z0-9_]*$/.exec(slice);
    return m?{text:m[0],start:pos-m[0].length}:null;
  }

  function suggest(force){
    if(composing)return closeAc();
    const tok=tokenBefore();
    if(!force&&!tok){closeAc();return;}
    const prefix=tok?tok.text.toLowerCase():'';
    let matches=dict.filter(d=>d.label.toLowerCase().startsWith(prefix)&&d.label.toLowerCase()!==prefix);
    if(!matches.length&&!force){closeAc();return;}
    if(!matches.length)matches=dict.slice(0,10);
    matches=matches.slice(0,10);
    acItems=matches;
    acIndex=0;
    popup.innerHTML='';
    matches.forEach((d,i)=>{
      const el=document.createElement('div');
      el.className='ac-item'+(i===0?' active':'');
      el.innerHTML='<span>'+RN.escapeHtml(d.label)+'</span><span class="ac-kind">'+d.kind+'</span>';
      el.addEventListener('mousedown',ev=>{ev.preventDefault();acceptAc(i);});
      popup.appendChild(el);
    });
    popup.hidden=false;
    acOpen=true;
    positionPopup();
  }

  function positionPopup(){
    if(!acOpen)return;
    const p=caretPixel();
    const bw=body.clientWidth;
    const bh=body.clientHeight;
    let x=p.x;
    let y=p.y+LINE_H+4;
    if(x+bw*0.6>bw-270)x=Math.max(4,bw-280);
    if(x<2)x=2;
    if(y>bh-240)y=Math.max(2,p.y-236);
    popup.style.left=x+'px';
    popup.style.top=y+'px';
  }

  function highlightAc(){
    [...popup.children].forEach((el,i)=>{
      el.classList.toggle('active',i===acIndex);
      if(i===acIndex)el.scrollIntoView({block:'nearest'});
    });
  }

  function acceptAc(idx){
    const d=acItems[idx!=null?idx:acIndex];
    if(!d)return;
    const tok=tokenBefore();
    const label=d.kind==='function'?d.label.slice(0,-1)+'()':d.label;
    const insEnd=d.kind==='function'?label.length-1:label.length;
    ta.setRangeText(label,tok?tok.start:ta.selectionStart,ta.selectionStart,'end');
    ta.selectionStart=ta.selectionEnd=ta.selectionStart-(label.length-insEnd);
    closeAc();
    renderHighlight();
    emitChange();
    ta.focus();
  }

  function emitChange(){
    updateCaretLine();
    App.onEditorInput();
  }

  function toggleComment(){
    const start=ta.selectionStart;
    const end=ta.selectionEnd;
    const val=ta.value;
    const ls=val.lastIndexOf('\n',start-1)+1;
    let le=val.indexOf('\n',end);
    if(le===-1)le=val.length;
    const block=val.slice(ls,le);
    const lines=block.split('\n');
    const allCommented=lines.filter(l=>l.trim()).every(l=>/^\s*--/.test(l));
    const out=lines.map(l=>{
      if(allCommented)return l.replace(/^(\s*)-- ?/,'$1');
      return l.trim()?('-- '+l):l;
    }).join('\n');
    ta.setRangeText(out,ls,le,'preserve');
    renderHighlight();
    emitChange();
  }

  ta.addEventListener('compositionstart',()=>composing=true);
  ta.addEventListener('compositionend',()=>{composing=false;renderHighlight();emitChange();});

  ta.addEventListener('input',()=>{
    if(composing)return;
    renderHighlight();
    emitChange();
    const tok=tokenBefore();
    if(tok&&tok.text.length>=1)suggest(false);
    else closeAc();
  });

  ta.addEventListener('scroll',syncScroll);

  document.addEventListener('selectionchange',()=>{
    if(document.activeElement===ta)updateCaretLine();
  });
  ta.addEventListener('click',()=>{updateCaretLine();closeAc();});
  ta.addEventListener('focus',updateCaretLine);

  ta.addEventListener('keydown',e=>{
    const mod=e.ctrlKey||e.metaKey;
    if(acOpen){
      if(e.key==='ArrowDown'){e.preventDefault();acIndex=(acIndex+1)%acItems.length;highlightAc();return;}
      if(e.key==='ArrowUp'){e.preventDefault();acIndex=(acIndex-1+acItems.length)%acItems.length;highlightAc();return;}
      if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();acceptAc();return;}
      if(e.key==='Escape'){e.preventDefault();closeAc();return;}
    }
    if(mod&&e.key==='Enter'){e.preventDefault();App.run();return;}
    if(mod&&(e.key==='s'||e.key==='S')){e.preventDefault();App.saveVersion();return;}
    if(mod&&(e.key==='/')){e.preventDefault();toggleComment();return;}
    if(mod&&e.code==='Space'){e.preventDefault();suggest(true);return;}
    if(e.key==='Tab'&&!e.shiftKey){
      e.preventDefault();
      if(ta.selectionStart!==ta.selectionEnd){
        const s=Math.min(ta.selectionStart,ta.selectionEnd);
        const en=Math.max(ta.selectionStart,ta.selectionEnd);
        const ls=ta.value.lastIndexOf('\n',s-1)+1;
        let le=ta.value.indexOf('\n',en);if(le===-1)le=ta.value.length;
        const out=ta.value.slice(ls,le).split('\n').map(l=>'    '+l).join('\n');
        ta.setRangeText(out,ls,le,'preserve');
      }else{
        ta.setRangeText('    ',ta.selectionStart,ta.selectionEnd,'end');
      }
      renderHighlight();
      emitChange();
      return;
    }
    if(['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown','Backspace','Delete'].includes(e.key)){
      setTimeout(()=>{if(acOpen)suggest(false);else updateCaretLine();},0);
    }
  });

  window.addEventListener('resize',()=>{if(acOpen)positionPopup();});

  return {
    getValue(){return ta.value;},
    setValue(v){
      ta.value=v||'';
      ta.scrollTop=0;ta.scrollLeft=0;
      renderHighlight();
      syncScroll();
      closeAc();
      App.onEditorInput(true);
    },
    getSelection(){
      const s=Math.min(ta.selectionStart,ta.selectionEnd);
      const e=Math.max(ta.selectionStart,ta.selectionEnd);
      return ta.value.slice(s,e);
    },
    hasSelection(){return ta.selectionStart!==ta.selectionEnd;},
    insert(text){
      ta.setRangeText(text,ta.selectionStart,ta.selectionEnd,'end');
      renderHighlight();
      emitChange();
      ta.focus();
    },
    replaceRange(start,end,text){
      ta.setRangeText(text,start,end,'end');
      renderHighlight();
      emitChange();
    },
    rebuildDict(){buildDictionary();},
    focus(){ta.focus();}
  };
}
