export function initTerminal(App){
  const panel=document.getElementById('terminal-panel');
  const out=document.getElementById('term-out');
  const input=document.getElementById('term-in');

  const history=[];
  let histIdx=-1;
  let promptText='> ';
  let awaitingInput=false;

  const live=document.createElement('div');
  live.className='term-line live';
  live.innerHTML='<span class="tp"></span><span class="tt"></span><span class="tcaret"></span>';

  function touchLive(){
    out.appendChild(live);
    out.scrollTop=out.scrollHeight;
  }
  function renderLive(){
    live.querySelector('.tp').textContent=awaitingInput?'':promptText;
    live.querySelector('.tt').textContent=input.value;
    live.classList.toggle('awaiting',awaitingInput);
    touchLive();
  }

  function print(kind,text){
    const line=document.createElement('div');
    line.className='term-line '+kind;
    line.textContent=text;
    out.appendChild(line);
    touchLive();
    return line;
  }

  let pend='';
  let pendEl=null;
  function appendLine(kind,text){
    pendEl=null;
    if(text==='')return;
    print(kind,text);
  }  function streamOut(kind,text){
    pend+=String(text);
    const parts=pend.split('\n');
    pend=parts.pop();
    parts.forEach(l=>appendLine(kind==='err'?'err':'out',l));
    if(pend!==''){
      const k=kind==='err'?'err':'out';
      if(!pendEl||pendEl.dataset.k!==k){pendEl=print(k,pend);pendEl.dataset.k=k;}
      else{pendEl.textContent=pend;touchLive();}
    }
  }
  function flushPending(){
    if(pend!==''){const k=(pendEl&&pendEl.dataset.k)||'out';appendLine(k,pend);pend='';pendEl=null;}
  }

  function beginInput(){
    flushPending();
    awaitingInput=true;
    renderLive();
    setTimeout(()=>input.focus(),30);
  }
  function endInput(){
    if(awaitingInput)flushPending();
    awaitingInput=false;
    renderLive();
  }

  function asciiTable(columns,rows){
    const cap=rows.slice(0,100);
    const widths=columns.map((c,i)=>Math.max(c.length,...cap.map(r=>String(r[i]===null?'NULL':r[i]).length)));
    const sep='+'+widths.map(w=>''.padEnd(w+2,'-')).join('+')+'+';
    const fmt=r=>('| '+r.map((v,i)=>{const s=v===null?'NULL':String(v);return s+' '.repeat(widths[i]-s.length);}).join(' | ')+' |');
    const lines=[sep,fmt(columns),sep];
    cap.forEach(r=>lines.push(fmt(r)));
    lines.push(sep);
    let txt=lines.join('\n');
    if(rows.length>100)txt+='\n… '+(rows.length-100)+' more row(s)';
    return txt;
  }

  function pyFs(op,payload){
    return App.py.call('fs',Object.assign({op},payload||{}));
  }

  async function metaCommand(cmd){
    const parts=cmd.trim().split(/\s+/);
    const k=parts[0].toLowerCase();
    const rest=parts.slice(1);
    const arg=rest.join(' ');
    switch(k){
      case 'clear':case 'cls':
        out.innerHTML='';
        touchLive();
        return true;
      case 'echo':
        print('out',rest.join(' '));
        return true;
      case 'help':
        if(App.state.mode==='python'){
          print('out','Commands:\n'+
            '  clear              clear the terminal\n'+
            '  ls / dir           list files in the current folder\n'+
            '  cd <folder>        change folder (cd .. to go up)\n'+
            '  pwd                show current folder\n'+
            '  cat <file>         print a file\u2019s contents\n'+
            '  python <file.py>   run a script file\n'+
            '  pip install <pkg>  install a pure-Python package\n'+
            '  reset              wipe variables and imports\n'+
            'Anything else runs as Python.');
        }else{
          print('out','Commands:\n'+
            '  clear              clear the terminal\n'+
            '  ls / tables        list tables in this database\n'+
            '  dbs                list databases\n'+
            '  echo <text>        print text\n'+
            '  help               this list\n'+
            'Anything else runs as SQL.');
        }
        return true;
      case 'pwd':
        if(App.state.mode!=='python')return false;
        try{
          const rp=await pyFs('cwd');
          print(rp.ok?'out':'err',String(rp.cwd||rp.error||''));
        }catch(e){print('err',String(e.message||e));}
        return true;
      case 'ls':case 'dir':
        if(App.state.mode==='python'){
          const rl=await pyFs('list',{path:arg||undefined});
          if(!rl.ok){print('err',String(rl.error));return true;}
          print('sys',String(rl.cwd));
          print('out',rl.entries.length?rl.entries.join('   '):'(empty folder)');
        }else{
          await execSqlOnly('SHOW TABLES;');
        }
        return true;
      case 'tables':
        if(App.state.mode==='sql'){await execSqlOnly('SHOW TABLES;');return true;}
        return false;
      case 'dbs':
        if(App.state.mode==='sql'){await execSqlOnly('SHOW DATABASES;');return true;}
        return false;
      case 'cat':case 'type':
        if(App.state.mode==='python'){
          if(!arg){print('err','usage: cat <file>');return true;}
          const rc=await pyFs('read',{path:arg});
          print(rc.ok?'out':'err',rc.ok?String(rc.text):String(rc.error));
          return true;
        }
        return false;
      case 'cd':
        if(App.state.mode==='python'){
          if(!arg){try{const rc0=await pyFs('cwd');print('out',String(rc0.cwd||''));}catch(e){print('err',String(e.message||e));}return true;}
          try{
            const rcd=await pyFs('chdir',{path:arg});
            if(!rcd.ok)print('err',String(rcd.error));
            else{promptText='py '+String(rcd.cwd).replace(/\/$/,'')+'>';renderLive();}
          }catch(e){print('err',String(e.message||e));}
          return true;
        }
        return false;
      case 'rm':case 'del':
        if(App.state.mode==='python'){
          if(!arg){print('err','usage: rm <file>');return true;}
          try{
            const rr=await pyFs('unlink',{path:arg});
            print(rr.ok?'sys':'err',rr.ok?('removed '+arg):String(rr.error));
          }catch(e){print('err',String(e.message||e));}
          return true;
        }
        return false;
      case 'reset':
        if(App.state.mode==='python'){
          try{await App.py.call('reset',{});print('sys','Python state cleared — all variables wiped.');}
          catch(e){print('err',String(e.message||e));}
          return true;
        }
        return false;
      case 'python':case 'py':
        if(App.state.mode==='python'){
          if(!rest[0]){print('err','usage: python <file.py>');return true;}
          let name=rest[0];
          const f=App.state.files.find(x=>x.name.toLowerCase()===name.toLowerCase()||x.name.toLowerCase()===name.toLowerCase()+'.py');
          if(!f){print('err','no file called “'+name+'” — check the Files panel.');return true;}
          print('sys','running '+f.name+'…');
          await App.runPython(f.content||'');
          return true;
        }
        return false;
      case 'pip':case 'pip3':
        if(App.state.mode==='python'){
          if(rest[0]!=='install'||!rest[1]){print('err','usage: pip install <package>');return true;}
          const pkgs=rest.slice(1).filter(a=>!a.startsWith('-'));
          print('sys','Installing '+pkgs.join(', ')+'…');
          try{
            const res=await App.py.call('repl',{code:'import micropip\nawait micropip.install('+JSON.stringify(pkgs)+')'});
            if(res.error)print('err','Install failed: '+res.error.split('\n').filter(l=>l.trim()).slice(-2).join('\n'));
            else print('ok','Installed: '+pkgs.join(', '));
          }catch(e){print('err',String(e.message||e));}
          return true;
        }
        return false;
    }
    return false;
  }

  async function runCommand(cmd){
    print('in',cmd);
    if(!cmd.trim())return;
    history.push(cmd);
    histIdx=history.length;
    try{
      if(await metaCommand(cmd))return;
    }catch(e){
      print('err',String(e.message||e));
      return;
    }
    if(App.state.mode==='python')return await runPythonLine(cmd);
    await execSqlOnly(cmd);
  }

  async function execSqlOnly(cmd){
    try{
      const payload=await App.execRaw(cmd);
      const items=payload.results||[];
      if(!items.length)print('sys','(no statements)');
      for(const it of items){
        if(!it.ok){print('err','Ln '+it.line+' · '+it.friendly.title+(it.friendly.hint?' — '+it.friendly.hint:''));}
        else if(it.kind==='select')print('out',asciiTable(it.columns,it.rows)+'\n('+it.rowCount+' row'+(it.rowCount===1?'':'s')+', '+it.durationMs+' ms)');
        else print('out','OK · '+it.kind.toUpperCase()+(it.rowsAffected?(' · '+it.rowsAffected+' affected'):'')+' ('+it.durationMs+' ms)');
      }
    }catch(err){
      print('err',String(err.message||err));
    }
  }

  function deliverStdin(text){
    awaitingInput=false;
    print('in',text);
    App.deliverStdin(text);
    renderLive();
  }

  input.addEventListener('input',renderLive);

  panel.addEventListener('mousedown',e=>{
    if(e.target.closest('button'))return;
    setTimeout(()=>input.focus({preventScroll:true}),0);
  });

  async function runPythonLine(code){
    if(!App.py){print('err','Python engine is still starting…');return;}
    try{
      const res=await App.py.call('repl',{code});
      if(res.error)print('err',pyLastLines(res.error));
      else if(res.result!==null&&res.result!==undefined)print('out',res.result);
    }catch(err){
      print('err',String(err.message||err));
    }
  }

  function pyLastLines(raw){
    const lines=raw.split('\n').filter(l=>l.trim());
    return lines.slice(-3).join('\n');
  }

  function streamOut(kind,text){
    String(text).split(/\r?\n/).forEach(line=>{
      if(kind==='err')print('err',line);
      else if(line)print('out',line);
    });
  }

  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      const cmd=input.value;
      input.value='';
      renderLive();
      if(awaitingInput)deliverStdin(cmd);
      else runCommand(cmd);
    }else if(e.key==='ArrowUp'){
      e.preventDefault();
      if(!history.length)return;
      histIdx=Math.max(0,histIdx-1);
      input.value=history[histIdx]||'';
      renderLive();
    }else if(e.key==='ArrowDown'){
      e.preventDefault();
      histIdx=Math.min(history.length,histIdx+1);
      input.value=histIdx>=history.length?'':history[histIdx];
      renderLive();
    }
  });

  document.getElementById('btn-term-clear').addEventListener('click',()=>{out.innerHTML='';print('sys','terminal cleared');});
  document.getElementById('btn-term-collapse').addEventListener('click',()=>{
    panel.classList.toggle('collapsed');
    setTimeout(()=>window.dispatchEvent(new Event('resize')),220);
  });

  return {
    print,
    runCommand,
    streamOut,
    beginInput,
    endInput,
    get awaitingInput(){return awaitingInput;},
    focus(){input.focus({preventScroll:true});},
    setPrompt(name){
      promptText=App.state.mode==='python'?'py>':((name||'db')+'>');
      renderLive();
    },
    setVisible(show){
      panel.hidden=!show;
      setTimeout(()=>window.dispatchEvent(new Event('resize')),60);
    },
    greet(dbName){
      out.innerHTML='';
      touchLive();
      if(App.state.mode==='python'){
        print('sys','RessNote Python terminal — type a line of Python and press Enter. Try: 2 + 2   or   print("hello")');
      }else{
        print('sys','RessNote terminal — connected to “'+dbName+'”. Type a command and press Enter. Try: SELECT * FROM students;');
      }
    }
  };
}
