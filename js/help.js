const PY_SECTIONS=[
  {
    id:'py-start',title:'Python — start here',
    items:[
      {code:'print("Hello, world!")',note:'Type this in the editor and press Run (Ctrl+Enter). Output appears in the terminal below.'},
      {code:'name = "Aarav"\nage = 15\nprint(name, "is", age, "years old")',note:'Variables need no type declaration. f-strings are nicer: print(f"{name} is {age}")'},
      {code:'# This is a comment',note:'Lines starting with # are ignored by Python.'},
      {code:'x = int("42")\ny = float("3.14")\ns = str(99)',note:'Convert between types. Note: input() is not available in this notebook.'}
    ]
  },
  {
    id:'py-flow',title:'If / Loops',
    items:[
      {code:'age = 16\nif age >= 18:\n    print("adult")\nelif age >= 13:\n    print("teenager")\nelse:\n    print("kid")',note:'Indentation (4 spaces) defines the blocks — no braces needed.'},
      {code:'for i in range(1, 6):\n    print(i)',note:'range(1,6) gives 1,2,3,4,5.'},
      {code:'n = 3\nwhile n > 0:\n    print(n)\n    n -= 1',note:'While repeats as long as the condition is true.'}
    ]
  },
  {
    id:'py-coll',title:'Lists & Dicts',
    items:[
      {code:'marks = [90, 85, 77]\nmarks.append(95)\nprint(len(marks), marks[0], marks[-1])',note:'Lists are ordered; negative indexes count from the end.'},
      {code:'student = {"name": "Diya", "grade": 10}\nprint(student["name"])\nstudent["grade"] = 11',note:'Dictionaries store key → value pairs.'},
      {code:'for m in marks:\n    if m >= 90:\n        print(m, "excellent")',note:'Looping over a list directly.'},
      {code:'total = sum(marks)\navg = total / len(marks)\nprint(round(avg, 1))',note:'Handy built-ins: sum, len, max, min, sorted.'}
    ]
  },
  {
    id:'py-func',title:'Functions & Modules',
    items:[
      {code:'def greet(name):\n    return "Hello, " + name + "!"\n\nprint(greet("RessNote"))',note:'def defines a function; return sends a value back.'},
      {code:'import math, random\nprint(math.sqrt(144))\nprint(random.randint(1, 10))',note:'Standard library works: math, random, json, datetime, statistics…'},
      {code:'try:\n    x = int("abc")\nexcept ValueError:\n    print("not a number")',note:'try/except catches errors so your program keeps running.'}
    ]
  }
];

const SECTIONS=[
  {
    id:'db',title:'Database — start here',
    items:[
      {code:null,note:'Create one: click the ＋ button at the top of the Database Explorer (left panel), give it a name like school or practice, and optionally load sample data. SQLite keeps each database as a separate file, so there is deliberately no CREATE DATABASE statement.'},
      {code:'CREATE TABLE students (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL,\n  grade INTEGER DEFAULT 10\n);',note:'Your first table! Type this in the editor and press Run (Ctrl+Enter). The tree updates instantly.'},
      {code:"INSERT INTO students (name, grade)\nVALUES ('Asha', 10), ('Ravi', 11);",note:'Then add rows…'},
      {code:'SELECT * FROM students;',note:'…and read them back. * means every column.'},
      {code:"SELECT name FROM sqlite_master WHERE type='table';",note:'List every table in the current database with pure SQL.'}
    ]
  },
  {
    id:'table',title:'Table',
    items:[
      {code:'CREATE TABLE students (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  grade INTEGER DEFAULT 10\n);',note:'Create a table. Common types: INTEGER, TEXT, REAL, BLOB, NUMERIC.'},
      {code:'ALTER TABLE students ADD COLUMN email TEXT;',note:'Add a new column to an existing table.'},
      {code:'ALTER TABLE students RENAME TO pupils;',note:'Rename a table.'},
      {code:'DROP TABLE students;',note:'Delete a table and all its rows — careful, this cannot be undone.'}
    ]
  },
  {
    id:'data',title:'Data',
    items:[
      {code:"INSERT INTO students (name, grade)\nVALUES ('Asha', 10), ('Ravi', 11);",note:'Insert one or more rows. Skip the id column to auto-increment it.'},
      {code:'SELECT name, grade FROM students;',note:'Read data. Use * for all columns: SELECT * FROM students;'},
      {code:"UPDATE students SET grade = 12\nWHERE name = 'Asha';",note:'Change existing rows — always add a WHERE clause!'},
      {code:'DELETE FROM students WHERE id = 3;',note:'Remove rows that match the condition.'},
      {code:'SELECT COUNT(*) FROM students;',note:'Quick aggregates: COUNT, SUM, AVG, MIN, MAX.'}
    ]
  },
  {
    id:'clause',title:'Clause',
    items:[
      {code:"SELECT * FROM students\nWHERE grade >= 10 AND name LIKE 'A%';",note:'Filter rows. Operators: = <> < > AND OR IN BETWEEN IS NULL LIKE.'},
      {code:'SELECT DISTINCT grade FROM students;',note:'Unique values only.'},
      {code:'SELECT * FROM students ORDER BY grade DESC, name ASC;',note:'Sort results. DESC = descending.'},
      {code:'SELECT * FROM students LIMIT 5 OFFSET 0;',note:'Pagination: take 5 rows, skip 0 (then OFFSET 5, 10…).'},
      {code:'SELECT grade, COUNT(*) AS total\nFROM students\nGROUP BY grade\nHAVING COUNT(*) > 1;',note:'Group rows and filter groups with HAVING (WHERE filters rows).'}
    ]
  },
  {
    id:'join',title:'Join',
    items:[
      {code:'SELECT s.name, d.name AS department\nFROM students s\nINNER JOIN departments d\n  ON s.department_id = d.id;',note:'INNER JOIN keeps only rows present in both tables.'},
      {code:'SELECT s.name, d.name AS department\nFROM students s\nLEFT JOIN departments d\n  ON s.department_id = d.id;',note:'LEFT JOIN keeps every student, even without a department (d.* will be NULL).'},
      {code:'-- RIGHT / FULL OUTER JOIN',note:'Supported on SQLite 3.39+. If you get an error, rewrite RIGHT as LEFT with swapped tables, or FULL as LEFT JOIN + UNION.'},
      {code:'SELECT name FROM students\nWHERE department_id IN\n  (SELECT id FROM departments WHERE head IS NOT NULL);',note:'Subquery: a SELECT inside another statement.'}
    ]
  }
];

export function initHelp(App){
  const list=document.getElementById('help-list');

  function itemHtml(it){
    let html='<div class="hsi">';
    if(it.code)html+='<div class="hsi-code">'+RN.escapeHtml(it.code)+'</div>';
    html+='<div class="hsi-note">'+RN.escapeHtml(it.note)+'</div></div>';
    return html;
  }

  function render(){
    const sections=App.state.mode==='python'?PY_SECTIONS:SECTIONS;
    list.innerHTML=sections.map(s=>
      '<div class="hs" data-sec="'+s.id+'"><div class="hs-title"><svg class="ic"><use href="#i-book"/></svg>'+s.title+'</div>'+
      s.items.map(itemHtml).join('')+'</div>'
    ).join('');
    const schemaPane=document.getElementById('schema-pane');
    if(schemaPane)schemaPane.hidden=App.state.mode==='python';
  }

  document.getElementById('btn-cheatsheet-full').addEventListener('click',()=>{
    const body=document.createElement('div');
    body.innerHTML='<input class="text" id="cs-filter" placeholder="Filter the cheat sheet…" style="margin-bottom:14px">';
    const holder=document.createElement('div');
    body.appendChild(holder);
    function paint(q){
      q=(q||'').toLowerCase();
      holder.innerHTML='';
      (App.state.mode==='python'?PY_SECTIONS:SECTIONS).forEach(s=>{
        const items=s.items.filter(it=>(it.code||'').toLowerCase().includes(q)||it.note.toLowerCase().includes(q));
        if(!items.length)return;
        const sec=document.createElement('div');
        sec.className='hs';
        sec.innerHTML='<div class="hs-title">'+s.title+'</div>'+items.map(itemHtml).join('');
        holder.appendChild(sec);
      });
      if(!holder.children.length)holder.innerHTML='<p class="muted">Nothing matches “'+RN.escapeHtml(q)+'”.</p>';
    }
    paint('');
    App.modal({title:(App.state.mode==='python'?'Python':'SQL')+' Cheat Sheet',wide:true,body,onClose:null,buttons:[]});
    body.querySelector('#cs-filter').addEventListener('input',e=>paint(e.target.value));
  });

  return {render};
}

export {SECTIONS};
