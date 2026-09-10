export function initOnboard(App){
  const root=document.getElementById('tour-root');

  const STEPS_SQL=[
    {sel:'#sidebar-left',title:'Database Explorer',text:'Your databases, tables and columns live here. It updates automatically as you create tables — no refresh needed.'},
    {sel:'#editor-shell',title:'SQL Editor',text:'Type your queries here. You get syntax highlighting, line numbers and autocomplete (Ctrl+Space). Press Ctrl+Enter to run what you wrote.'},
    {sel:'#btn-run',title:'Run',text:'Runs your whole script — or just the part you have selected. Results appear below; errors are explained in plain language.'},
    {sel:'.tabs-header',title:'Output · Messages · Explain Plan',text:'See your data as a table, read a step-by-step execution log, or peek at how SQLite plans to run your query.'},
    {sel:'#terminal-panel',title:'Terminal',text:'Need to try one quick command? Fire it here without touching your script. ↑ recalls previous commands.'},
    {sel:'#sidebar-right',title:'Help is always open',text:'Stuck on syntax? The cheat sheet sits right here, one click away, with examples for every concept.'}
  ];

  const STEPS_PY=[
    {sel:'.files-panel',title:'Your Python files',text:'Every script lives here as a .py file. Click ＋ to add another — other files can import each other by name, just like real Python.'},
    {sel:'#editor-shell',title:'Python Editor',text:'Write your code here with full syntax highlighting, line numbers and autocomplete (Ctrl+Space suggests print, range…). Indentation matters — use 4 spaces.'},
    {sel:'#btn-run',title:'Run',text:'Executes your whole file with real Python. Anything you print() appears instantly in the terminal below.'},
    {sel:'.statusbar',title:'Position & status',text:'Your cursor position (Ln, Col) lives here; the dot on the right turns red if a run fails.'},
    {sel:'#terminal-panel',title:'Python Terminal',text:'This is where output appears — and input() works too! When your program asks something, type the answer right here. Try 2 + 2 any time.'},
    {sel:'#sidebar-right',title:'Help is always open',text:'A Python cheat sheet sits right here: if/else, loops, lists, dicts and functions — each with runnable examples.'}
  ];

  function steps(){
    return App.state.mode==='python'?STEPS_PY:STEPS_SQL;
  }

  let idx=0;
  let projectId=null;
  let hole=null;
  let card=null;

  function storageKey(){return 'rn-tour-done-'+projectId;}

  function place(){
    const S=steps();
    const step=S[idx];
    const target=document.querySelector(step.sel);
    if(!target){next();return;}
    const r=target.getBoundingClientRect();
    Object.assign(hole.style,{
      left:(r.left-5)+'px',
      top:(r.top-5)+'px',
      width:(r.width+10)+'px',
      height:(r.height+10)+'px'
    });
    card.querySelector('.tour-step').textContent='Step '+(idx+1)+' of '+S.length;
    card.querySelector('h4').textContent=step.title;
    card.querySelector('p').textContent=step.text;
    const back=card.querySelector('[data-act=back]');
    back.disabled=idx===0;
    card.querySelector('[data-act=next]').textContent=idx===S.length-1?'Finish':'Next';
    const cw=330;
    let top=r.bottom+14;
    if(top+190>innerHeight)top=Math.max(12,r.top-200);
    let left=Math.min(Math.max(12,r.left),innerWidth-cw-12);
    if(r.top<120&&top<r.bottom)top=r.bottom+14;
    Object.assign(card.style,{left:left+'px',top:Math.min(top,innerHeight-190)+'px'});
  }

  function next(){
    const S=steps();
    if(idx>=S.length-1){finish();return;}
    idx++;
    place();
  }

  function finish(){
    root.innerHTML='';
    try{localStorage.setItem(storageKey(),'1');}catch(e){}
    App.toast(App.state.mode==='python'?'You’re all set — happy coding!':'You’re all set — happy querying!','ok');
  }

  function start(pid){
    projectId=pid;
    try{if(localStorage.getItem(storageKey()))return;}catch(e){}
    root.innerHTML='';
    idx=0;
    hole=document.createElement('div');
    hole.className='tour-hole';
    card=document.createElement('div');
    card.className='tour-card';
    card.innerHTML='<div class="tour-step"></div><h4></h4><p></p>'+
      '<div class="tour-btns">'+
      '<button class="btn primary small" data-act="next">Next</button>'+
      '<button class="btn ghost small" data-act="back">Back</button>'+
      '<button class="tour-skip" data-act="skip">Skip tour</button>'+
      '</div>';
    card.addEventListener('click',e=>{
      const act=e.target.dataset.act;
      if(act==='next')next();
      else if(act==='back'){idx=Math.max(0,idx-1);place();}
      else if(act==='skip')finish();
    });
    root.appendChild(hole);
    root.appendChild(card);
    requestAnimationFrame(place);
    window.addEventListener('resize',place);
  }

  return {start};
}
