(function(global){
'use strict';

const KEYWORDS=new Set(('SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE DATABASE VIEW INDEX TRIGGER DROP ALTER ADD COLUMN RENAME TO AND OR NOT NULL IS IN LIKE GLOB BETWEEN EXISTS CASE WHEN THEN ELSE END JOIN INNER LEFT RIGHT FULL OUTER CROSS ON USING AS ORDER BY GROUP HAVING LIMIT OFFSET DISTINCT UNION ALL EXCEPT INTERSECT PRIMARY KEY FOREIGN REFERENCES UNIQUE CHECK DEFAULT CONSTRAINT AUTOINCREMENT IF BEGIN TRANSACTION COMMIT ROLLBACK SAVEPOINT RELEASE VACUUM ANALYZE PRAGMA ATTACH DETACH EXPLAIN PLAN WITH RECURSIVE RETURNING WITHOUT ROWID TEMP TEMPORARY VIRTUAL COLLATE ASC DESC ISNULL NOTNULL NATURAL ESCAPE CAST CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP OVER WINDOW PARTITION ROWS RANGE PRECEDING FOLLOWING GENERATED ALWAYS STORED FILTER FIRST LAST NOTHING DO CONFLICT ABORT FAIL IGNORE IMMEDIATE EXCLUSIVE SHARED READ WRITE').split(/\s+/));

const FUNCTIONS=new Set('COUNT SUM AVG MIN MAX TOTAL GROUP_CONCAT ROUND ABS RANDOM UPPER LOWER LENGTH SUBSTR SUBSTRING TRIM LTRIM RTRIM REPLACE INSTR COALESCE IFNULL NULLIF HEX QUOTE TYPEOF LAST_INSERT_ROWID CHANGES TOTAL_CHANGES SQLITE_VERSION DATE TIME DATETIME STRFTIME JULIANDAY UNIXEPOCH LIKELY UNLIKELY IIF CHAR FORMAT SIGN POW POWER SQRT EXP LOG LOG10 SIN COS TAN CEIL CEILING FLOOR MOD PI DEGREES RADIANS'.split(/\s+/));

const TYPES=new Set('INT INTEGER TEXT REAL BLOB NUMERIC VARCHAR CHAR BOOLEAN DATE DATETIME DECIMAL FLOAT DOUBLE BIGINT SMALLINT TINYINT MEDIUMINT NVARCHAR CLOB JSON'.split(/\s+/));

const PY_KEYWORDS=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case soft'.split(/\s+/));

const PY_FUNCTIONS=new Set('print input len range type int float str bool list tuple dict set abs sum min max round sorted reversed enumerate zip map filter any all open super isinstance issubclass hasattr getattr setattr delattr repr hex oct bin ord chr format divmod pow id vars dir exec eval globals locals hash help iter next callable frozenset bytes bytearray complex staticmethod classmethod property'.split(/\s+/));

function tokenizePython(code){
  const RE=/(#[^\n]*)|("""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$))|("(?:[^"\\\n]|\\.)*(?:"|$)|'(?:[^'\\\n]|\\.)*(?:'|$))|(@[A-Za-z_]\w*)|(\b0[xXbBoO][0-9a-fA-F_]+|\b\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?j?)|([A-Za-z_]\w*)|(\+=|-=|\*=|\/=|\/\/=|%=|\*\*=|==|!=|<=|>=|\/\/|->|\*\*|:=|[+\-*\/%=<>&|^~@:;,.(){}[\]])|(\s+)/g;
  let out='';
  let last=0;
  let m;
  while((m=RE.exec(code))!==null){
    if(m.index>last)out+=escapeHtml(code.slice(last,m.index));
    last=RE.lastIndex;
    const s=m[0];
    if(m[1]!==undefined)out+='<span class="tok-com">'+escapeHtml(s)+'</span>';
    else if(m[2]!==undefined||m[3]!==undefined)out+='<span class="tok-str">'+escapeHtml(s)+'</span>';
    else if(m[4]!==undefined)out+='<span class="tok-fn">'+escapeHtml(s)+'</span>';
    else if(m[5]!==undefined)out+='<span class="tok-num">'+escapeHtml(s)+'</span>';
    else if(m[6]!==undefined){
      const u=s.toLowerCase();
      if(PY_KEYWORDS.has(u))out+='<span class="tok-kw">'+escapeHtml(s)+'</span>';
      else if(PY_FUNCTIONS.has(u))out+='<span class="tok-fn">'+escapeHtml(s)+'</span>';
      else out+=escapeHtml(s);
    }
    else if(m[7]!==undefined)out+='<span class="tok-op">'+escapeHtml(s)+'</span>';
    else out+=escapeHtml(s);
  }
  if(last<code.length)out+=escapeHtml(code.slice(last));
  return out;
}

function uid(){
  try{return crypto.randomUUID();}
  catch(e){return 'id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);}
}

function debounce(fn,ms){
  let t=null;
  return function(...args){
    clearTimeout(t);
    t=setTimeout(()=>fn.apply(this,args),ms);
  };
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function fmtBytes(b){
  if(b==null||isNaN(b))return '?';
  if(b<1024)return b+' B';
  if(b<1048576)return (b/1024).toFixed(1)+' KB';
  if(b<1073741824)return (b/1048576).toFixed(1)+' MB';
  return (b/1073741824).toFixed(2)+' GB';
}

function timeAgo(ts){
  if(!ts)return '';
  const s=Math.floor((Date.now()-ts)/1000);
  if(s<45)return 'just now';
  if(s<90)return '1 min ago';
  if(s<3600)return Math.round(s/60)+' min ago';
  if(s<7200)return '1 hr ago';
  if(s<86400)return Math.round(s/3600)+' hrs ago';
  if(s<172800)return 'yesterday';
  if(s<604800)return Math.round(s/86400)+' days ago';
  return new Date(ts).toLocaleDateString();
}

function splitStatements(sql){
  const out=[];
  let cur='';
  let line=1;
  let startLine=1;
  let i=0;
  const n=sql.length;
  function pushCur(){
    if(cur.trim()==='')return;
    let adj=0;
    for(let j=0;j<cur.length;j++){
      const ch=cur[j];
      if(ch==='\n')adj++;
      else if(!/\s/.test(ch))break;
    }
    out.push({sql:cur,startLine:startLine+adj});
  }
  function trimLeadingComments(s){
    let t=s;
    let changed=true;
    while(changed){
      changed=false;
      const w=t.replace(/^\s+/,'');
      if(w.startsWith('--')){t=w.slice(w.indexOf('\n')+1);changed=true;continue;}
      if(w.startsWith('#')){t=w.slice(w.indexOf('\n')+1);changed=true;continue;}
      if(w.startsWith('/*')){
        const end=w.indexOf('*/');
        if(end>=0){t=w.slice(end+2);changed=true;continue;}
      }
    }
    return t;
  }
  while(i<n){
    const c=sql[i];
    const d=i+1<n?sql[i+1]:'';
    if(c==='-'&&d==='-'){
      while(i<n&&sql[i]!=='\n'){cur+=sql[i];i++;}
      continue;
    }
    if(c==='#'){
      while(i<n&&sql[i]!=='\n'){cur+=sql[i];i++;}
      continue;
    }
    if(c==='/'&&d==='*'){
      cur+='/*';i+=2;
      while(i<n&&!(sql[i]==='*'&&i+1<n&&sql[i+1]==='/')){
        if(sql[i]==='\n')line++;
        cur+=sql[i];i++;
      }
      if(i<n){cur+='*/';i+=2;}
      continue;
    }
    if(c==="'"){
      cur+=c;i++;
      while(i<n){
        const ch=sql[i];
        cur+=ch;i++;
        if(ch==='\n')line++;
        if(ch==="'"){
          if(i<n&&sql[i]==="'"){cur+="'";i++;continue;}
          break;
        }
      }
      continue;
    }
    if(c==='"'||c==='`'||c==='['){
      const q=c;
      cur+=q;i++;
      while(i<n){
        const ch=sql[i];
        cur+=ch;i++;
        if(ch==='\n')line++;
        if(ch===q){
          if(q!=='['&&i<n&&sql[i]===q){cur+=q;i++;continue;}
          break;
        }
      }
      continue;
    }
    if(c===';'){
      cur=trimLeadingComments(cur);
      pushCur();
      cur='';
      i++;
      startLine=line;
      continue;
    }
    if(c==='\n')line++;
    cur+=c;i++;
  }
  cur=trimLeadingComments(cur);
  pushCur();
  return out;
}

const HL_RE=/(--[^\n]*)|(\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*(?:'|$))|("(?:[^"]|"")*(?:"|$))|(`(?:[^`]|``)*(?:`|$))|(\[[^\]\n]*\]?)|((?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?))|([A-Za-z_][A-Za-z0-9_$]*)|(\?[0-9]*|[:@$][A-Za-z_][A-Za-z0-9_]*)|(<=|>=|<>|!=|\|\||<<|>>|->>|->|=|<|>|\+|-|\*|\/|%|&|\||~)|([,.;:()[\]])|(\s+)/g;

function tokenizeHighlight(sql,mode){
  if(mode==='python')return tokenizePython(sql);
  let out='';
  let last=0;
  HL_RE.lastIndex=0;
  let m;
  while((m=HL_RE.exec(sql))!==null){
    if(m.index>last)out+=escapeHtml(sql.slice(last,m.index));
    last=HL_RE.lastIndex;
    const s=m[0];
    if(m[1]!==undefined||m[2]!==undefined)out+='<span class="tok-com">'+escapeHtml(s)+'</span>';
    else if(m[3]!==undefined)out+='<span class="tok-str">'+escapeHtml(s)+'</span>';
    else if(m[4]!==undefined||m[5]!==undefined||m[6]!==undefined)out+='<span class="tok-pn">'+escapeHtml(s)+'</span>';
    else if(m[7]!==undefined)out+='<span class="tok-num">'+escapeHtml(s)+'</span>';
    else if(m[8]!==undefined){
      const u=s.toUpperCase();
      if(KEYWORDS.has(u))out+='<span class="tok-kw">'+escapeHtml(s)+'</span>';
      else if(FUNCTIONS.has(u)||TYPES.has(u))out+='<span class="tok-fn">'+escapeHtml(s)+'</span>';
      else out+=escapeHtml(s);
    }
    else if(m[9]!==undefined)out+='<span class="tok-pr">'+escapeHtml(s)+'</span>';
    else if(m[10]!==undefined)out+='<span class="tok-op">'+escapeHtml(s)+'</span>';
    else if(m[11]!==undefined)out+='<span class="tok-pn">'+escapeHtml(s)+'</span>';
    else out+=escapeHtml(s);
  }
  if(last<sql.length)out+=escapeHtml(sql.slice(last));
  return out;
}

function levenshtein(a,b){
  const m=a.length,k=b.length;
  if(!m)return k;
  if(!k)return m;
  let prev=new Array(k+1);
  let curr=new Array(k+1);
  for(let j=0;j<=k;j++)prev[j]=j;
  for(let i=1;i<=m;i++){
    curr[0]=i;
    const ca=a.charCodeAt(i-1);
    for(let j=1;j<=k;j++){
      const cost=ca===b.charCodeAt(j-1)?0:1;
      curr[j]=Math.min(prev[j]+1,curr[j-1]+1,prev[j-1]+cost);
    }
    const tmp=prev;prev=curr;curr=tmp;
  }
  return prev[k];
}

function closestMatch(word,candidates){
  if(!word||!candidates||!candidates.length)return null;
  const w=word.toLowerCase();
  let best=null;
  let bestD=Infinity;
  const limit=Math.max(2,Math.floor(w.length/3));
  for(const c of candidates){
    if(!c)continue;
    const d=levenshtein(w,String(c).toLowerCase());
    if(d<bestD){bestD=d;best=c;}
  }
  return bestD<=limit?best:null;
}

function friendlyError(raw,objects){
  raw=String(raw||'Unknown error');
  const objs=objects||[];
  let m;
  if(m=raw.match(/no such table:\s*(.+)$/i)){
    const name=cleanIdent(m[1]);
    const sug=closestMatch(name,objs.map(o=>o.name));
    return {title:'Table `'+name+'` doesn\u2019t exist yet'+(sug?' \u2014 did you mean `'+sug+'`?':'.'),hint:sug?'Check the spelling, or create the table first with CREATE TABLE.':'Create it first with CREATE TABLE, or pick a name from the Database Explorer on the left.'};
  }
  if(m=raw.match(/no such column:\s*(.+)$/i)){
    const name=cleanIdent(m[1]);
    const cols=[];
    objs.forEach(o=>o.columns.forEach(c=>cols.push(o.name+'.'+c.name)));
    const sug=closestMatch(name,cols.map(fully=>fully.split('.').pop()));
    return {title:'Column `'+name+'` doesn\u2019t exist'+(sug?' \u2014 did you mean `'+sug+'`?':'.'),hint:sug?'Double-check which table that column belongs to.':'Check spelling, qualify it like table.column, or add it with ALTER TABLE \u2026 ADD COLUMN.'};
  }
  if(/RIGHT and FULL outer JOINs are not currently supported/i.test(raw))
    return {title:'RIGHT / FULL OUTER JOIN isn\u2019t supported by this SQLite build.',hint:'Rewrite a RIGHT JOIN as a LEFT JOIN with the tables swapped, or emulate FULL with a LEFT JOIN + UNION.'};
  if((m=raw.match(/near\s+"([^"]*)"\s*:\s*syntax error/i))||(m=raw.match(/near\s+(\S+)\s*:\s*syntax error/i))){
    const tok=(m[1]||'').trim();
    if(!tok)return {title:'Syntax error \u2014 the statement looks incomplete.',hint:'Common causes: a trailing comma before FROM/VALUES, an unclosed bracket, or a missing keyword.'};
    const u=tok.toUpperCase();
    if(['ORDER','GROUP','LIMIT','WHERE','FROM','VALUES','SET','JOIN','ON'].includes(u))
      return {title:'Unexpected `'+tok+'`.',hint:'Something is missing right before `'+tok+'` \u2014 often a comma between columns or a forgotten closing bracket.'};
    return {title:'Syntax error near `'+tok+'`.',hint:'Common causes: a missing comma, an unclosed quote or bracket, or a reserved word used as a column/table name (wrap it in double quotes if so).'};
  }
  if(/incomplete input/i.test(raw))
    return {title:'The statement seems unfinished.',hint:'Look for a missing closing quote (\u0027), a bracket ), ] or a final semicolon.'};
  if(m=raw.match(/UNIQUE constraint failed:\s*(.+)$/i))
    return {title:'Duplicate value not allowed \u2014 '+m[1].trim().split(',').map(p=>'`'+p.trim()+'`').join(' + ')+' must be unique.',hint:'Use a different value, or UPDATE/DELETE the existing row instead of inserting another one.'};
  if(m=raw.match(/NOT NULL constraint failed:\s*(.+)$/i))
    return {title:'Column `'+m[1].trim()+'` can\u2019t be empty.',hint:'Provide a value for it in your INSERT or UPDATE statement.'};
  if(/FOREIGN KEY constraint failed/i.test(raw))
    return {title:'That row references something that doesn\u2019t exist.',hint:'Insert the matching parent row first (e.g. a department before students pointing at it).'};
  if(/PRIMARY KEY must be unique/i.test(raw))
    return {title:'That id is already taken \u2014 primary keys must be unique.',hint:'Skip the id column and let AUTOINCREMENT assign the next number.'};
  if(/datatype mismatch/i.test(raw))
    return {title:'Value type doesn\u2019t fit this column.',hint:'e.g. numbers shouldn\u2019t be compared with text \u2014 check your VALUES and WHERE types.'};
  if(/misuse of aggregate/i.test(raw))
    return {title:'Aggregate functions like COUNT()/SUM() need care here.',hint:'Plain columns mixed with aggregates must appear in a GROUP BY clause.'};
  if((m=raw.match(/there is already (?:an index|a table|a view) named (.+)$/i))||(m=raw.match(/table\s+(.+?)\s+already exists/i)))
    return {title:'`'+m[1].trim()+'` already exists.',hint:'Pick another name, or drop the old one first (DROP TABLE/DROP INDEX).'};
  if(/such module|no such tokenizer/i.test(raw))
    return {title:'That feature isn\u2019t available in the browser build of SQLite.',hint:'Stick to core SQL features \u2014 full-text search and some extensions are unavailable.'};
  if(/readonly|read-only/i.test(raw))
    return {title:'The database was opened read-only.',hint:'Reopen the project from the Projects screen to restore write access.'};
  return {title:raw,hint:''};
}

function cleanIdent(s){
  return String(s).trim().replace(/^["'`\[]+/,'').replace(/["'`\]]+$/,'').trim();
}

function translateMysqlism(sql){
  let s=sql;
  s=s.replace(/\bAUTO_INCREMENT\b/gi,'AUTOINCREMENT');
  s=s.replace(/\b(INT|BIGINT|SMALLINT|MEDIUMINT|TINYINT)((?:\s+NOT\s+NULL|\s+UNSIGNED|\s+SIGNED)*)\s+AUTOINCREMENT\s+PRIMARY\s+KEY/gi,'INTEGER$2 PRIMARY KEY AUTOINCREMENT');
  s=s.replace(/\b(INT|BIGINT|SMALLINT|MEDIUMINT|TINYINT)((?:\s+NOT\s+NULL|\s+UNSIGNED|\s+SIGNED)*)\s+PRIMARY\s+KEY\s+AUTOINCREMENT/gi,'INTEGER$2 PRIMARY KEY AUTOINCREMENT');
  s=s.replace(/\bLIMIT\s+(\d+)\s*,\s*(\d+)\b/gi,'LIMIT $2 OFFSET $1');
  s=s.replace(/\bENGINE\s*=\s*[\w$]+/gi,'');
  s=s.replace(/\bDEFAULT\s+(?:CHARACTER\s+SET|CHARSET)\s*=\s*[\w]+/gi,'');
  s=s.replace(/\b(?:CHARACTER\s+SET|CHARSET)\s*=\s*[\w]+/gi,'');
  s=s.replace(/\bCOLLATE\s*=\s*[\w]+/gi,'');
  s=s.replace(/\bAUTO_INCREMENT\s*=\s*\d+/gi,'');
  s=s.replace(/\bROW_FORMAT\s*=\s*\w+/gi,'');
  s=s.replace(/,\s*\)/g,')');
  return s;
}

function findTopLevelEq(s){
  let q=null;
  let depth=0;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(q){
      if(c===q)q=null;
      continue;
    }
    if(c==="'"||c==='"'||c==='`'){q=c;continue;}
    if(c==='(')depth++;
    else if(c===')')depth--;
    else if(depth===0&&c==='='&&s[i-1]!=='<'&&s[i-1]!=='>'&&s[i-1]!=='!'&&(i+1>=s.length||s[i+1]!=='='))
      return i;
  }
  return -1;
}

function convertInsertSet(sql){
  const m=sql.match(/^\s*INSERT\s+(?:LOW_PRIORITY\s+|DELAYED\s+|HIGH_PRIORITY\s+|IGNORE\s+)?INTO\s+([`"[]?[\w$]+[\]""`]?)\s+SET\s+([\s\S]+)$/i);
  if(!m)return null;
  const body=m[2].trim().replace(/[; ]+$/,'');
  const pairs=[];
  let cur='';
  let q=null;
  let depth=0;
  for(let i=0;i<body.length;i++){
    const c=body[i];
    if(q){
      cur+=c;
      if(c===q){
        if(body[i+1]===q){cur+=body[++i];}
        else q=null;
      }
      continue;
    }
    if(c==="'"||c==='"'||c==='`'){q=c;cur+=c;continue;}
    if(c==='(')depth++;
    else if(c===')')depth--;
    if(c===','&&depth===0){pairs.push(cur);cur='';continue;}
    cur+=c;
  }
  if(cur.trim())pairs.push(cur);
  const cols=[];
  const vals=[];
  for(const p of pairs){
    const eq=findTopLevelEq(p);
    if(eq<0)return null;
    cols.push(p.slice(0,eq).trim());
    vals.push(p.slice(eq+1).trim());
  }
  if(!cols.length||cols.length!==vals.length)return null;
  return 'INSERT INTO '+m[1]+' ('+cols.join(', ')+') VALUES ('+vals.join(', ')+')';
}

function toBase64(buffer){
  const bytes=new Uint8Array(buffer);
  let bin='';
  const chunk=0x8000;
  for(let i=0;i<bytes.length;i+=chunk)
    bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
  return btoa(bin);
}

function fromBase64(str){
  const bin=atob(str);
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  return bytes.buffer;
}

function download(filename,content,mime){
  const blob=content instanceof Blob?content:new Blob([content],{type:mime||'application/octet-stream'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},400);
}

function csvCell(v){
  if(v===null||v===undefined)return '';
  const s=String(v);
  if(/[",\n\r]/.test(s))return '"'+s.replace(/"/g,'""')+'"';
  return s;
}

function csvFrom(columns,rows){
  const lines=[columns.map(csvCell).join(',')];
  for(const r of rows)lines.push(r.map(csvCell).join(','));
  return lines.join('\r\n');
}

function jsonFrom(columns,rows){
  const arr=rows.map(r=>{
    const o={};
    columns.forEach((c,i)=>o[c]=r[i]===undefined?null:r[i]);
    return o;
  });
  return JSON.stringify(arr,null,2);
}

const STARTER_SQL=[
"CREATE TABLE departments (",
"  id INTEGER PRIMARY KEY AUTOINCREMENT,",
"  name TEXT NOT NULL UNIQUE,",
"  head TEXT",
");",
"CREATE TABLE teachers (",
"  id INTEGER PRIMARY KEY AUTOINCREMENT,",
"  name TEXT NOT NULL,",
"  subject TEXT,",
"  department_id INTEGER REFERENCES departments(id)",
");",
"CREATE TABLE students (",
"  id INTEGER PRIMARY KEY AUTOINCREMENT,",
"  name TEXT NOT NULL,",
"  grade INTEGER CHECK (grade BETWEEN 1 AND 12),",
"  department_id INTEGER REFERENCES departments(id),",
"  enrolled_at TEXT DEFAULT (date('now'))",
");",
"INSERT INTO departments (name, head) VALUES",
" ('Science', 'Dr. Rao'),",
" ('Mathematics', 'Dr. Iyer'),",
" ('Languages', 'Ms. Fernandes');",
"INSERT INTO teachers (name, subject, department_id) VALUES",
" ('Mr. Sharma', 'Physics', 1),",
" ('Mrs. Gupta', 'Algebra', 2),",
" ('Ms. D''Souza', 'English', 3),",
" ('Mr. Patel', 'Chemistry', 1);",
"INSERT INTO students (name, grade, department_id) VALUES",
" ('Aarav', 10, 1),",
" ('Diya', 10, 2),",
" ('Kabir', 11, 1),",
" ('Meera', 11, 3),",
" ('Rohan', 9, 2),",
" ('Sara', 12, 3),",
" ('Vivaan', 9, 1),",
" ('Anaya', 12, 2);"
].join('\n');

global.RN={
  KEYWORDS,
  FUNCTIONS,
  TYPES,
  PY_KEYWORDS,
  PY_FUNCTIONS,
  STARTER_SQL,
  uid,
  debounce,
  escapeHtml,
  fmtBytes,
  timeAgo,
  splitStatements,
  tokenizeHighlight,
  tokenizePython,
  levenshtein,
  closestMatch,
  friendlyError,
  cleanIdent,
  translateMysqlism,
  convertInsertSet,
  findTopLevelEq,
  toBase64,
  fromBase64,
  download,
  csvFrom,
  jsonFrom
};

})(typeof self!=='undefined'?self:globalThis);
