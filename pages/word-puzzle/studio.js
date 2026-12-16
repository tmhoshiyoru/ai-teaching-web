(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const pressed = (button, value) => button.setAttribute('aria-pressed', String(value));
  const lessons = window.wordLessons;
  const template = document.documentElement.cloneNode(true);
  const saved = window.savedPuzzle;
  const boards = new Map();
  const levels = [...document.querySelectorAll('[data-level]')];
  const grid = $('grid'), answer = $('answer');
  let course = 0, mode = 'cross', level = 'zh', puzzle, cells, key = false, printing = false;
  let first = null, dragging = null, trace = [], highlighted = false;
  const lesson = () => lessons[course];
  const current = () => puzzle.entries[puzzle.selected];
  const boardId = () => course + '-' + mode;
  const isSearch = () => mode === 'search';
  const clue = item => item[level] || item.zh || item.en || item.gap ||
    (item.word[0] + ' ' + '_ '.repeat(item.word.length - 1).trim());
  const number = e => e.num + (isSearch() ? '' : e.dr ? ' ↓' : ' →');
  const path = e => Array.from(e.word, (_, i) => (e.r + e.dr*i)*puzzle.cols + e.c + e.dc*i);
  const feedback = (msg = '', error = false) => {
    $('notice').textContent = msg;
    $('notice').classList.toggle('error', error);
  };

  function options(){
    $('lesson').replaceChildren(...lessons.map((l,i) => new Option(l.level + ' · ' + l.zh, i)));
    $('lesson').value = course;
  }

  function newBoard(old){
    const items = lesson().items;
    const words = items.map(i => i.word);
    const generate = isSearch() ? PuzzleEngine.search : PuzzleEngine.crossword;
    let p = !old && saved && saved.course===course && saved.mode===mode && !saved.used
      ? (saved.used=true, saved.layout) : generate(words);
    for (let i=0; i<3 && old && String(p.grid)===String(old.grid); i++) p=generate(words);
    p.cols = p.grid[0].length;
    p.letters = p.grid.flat();
    p.numbers = new Map();
    p.entries.sort((a,b) => isSearch() ? words.indexOf(a.word)-words.indexOf(b.word)
      : a.r-b.r || a.c-b.c || a.dr-b.dr);
    p.entries.forEach((e,i) => {
      const start = e.r*p.cols+e.c;
      if (!p.numbers.has(start)) p.numbers.set(start,p.numbers.size+1);
      e.num = isSearch() ? i+1 : p.numbers.get(start);
      e.item = items.find(item => item.word===e.word);
      e.draft = '';
      e.hints = 0;
    });
    p.selected = Math.max(0,p.entries.findIndex(e => e.word==='WEATHER'));
    p.bank = isSearch() || items.every(item=>!item.zh && !item.en && !item.gap);
    boards.set(boardId(),p);
    return p;
  }

  function openBoard(replace = false){
    key=false; first=dragging=null; trace=[];
    puzzle = replace ? newBoard(puzzle) : boards.get(boardId()) || newBoard();
    const search = isSearch();
    pressed($('cross'), !search); pressed($('search'), search);
    $('game').textContent = search ? 'Word Search' : 'Crossword';
    $('how').textContent = search ? '往右、往下或往右下找單字。拖曳字母，或依序點選第一個和最後一個字母。'
      : '點選格子或線索，輸入完整單字後按 Enter 核對。再點一次交叉格可切換方向。';
    $('omitted').hidden = !puzzle.omitted.length;
    $('omitted').textContent = '這次未排入 ' + puzzle.omitted.join('、') + '。試試重新排題，或切換到字母尋寶練習全部單字。';
    grid.style.setProperty('--cols',puzzle.cols);
    grid.style.setProperty('--ratio',puzzle.cols/puzzle.grid.length);
    grid.style.setProperty('--max',Math.max(1,Math.min(50*puzzle.cols, 460*puzzle.cols/puzzle.grid.length))+'px');
    grid.classList.toggle('search',search);
    cells=puzzle.letters.map((letter,i)=>{
      if(!letter) return el('i');
      const cell=el('button');
      cell.dataset.pos=i;
      if(!search && puzzle.numbers.has(i)) cell.append(el('small',puzzle.numbers.get(i)));
      cell.append(el('span'));
      cell.addEventListener('click',ev=>{
        if(key)return;
        if(search){if(!ev.detail) chooseEnd(i);return;}
        const matches=puzzle.entries.filter(e=>path(e).includes(i));
        const e=matches[(matches.indexOf(current())+1)%matches.length];
        choose(e);
      });
      return cell;
    });
    grid.replaceChildren(...cells);
    $('list').replaceChildren(...puzzle.entries.map(e=>{
      const row=el('button');
      row.append(el('b',number(e)),el('span'),el('span'));
      row.addEventListener('click',()=>choose(e));
      return row;
    }));
    feedback();
    render();
  }

  function choose(e){
    puzzle.selected=puzzle.entries.indexOf(e);
    first=null;trace=[];
    feedback();
    render();
    if(innerWidth>750 && !isSearch() && !key && !e.done){
      answer.focus({preventScroll:true});
      answer.select();
    }
    if(innerWidth<=750 || $('current').getBoundingClientRect().bottom<0) {
      const target=isSearch() ? $('board') : $('current');
      target.scrollIntoView({block:'center',behavior:'instant'});
    }
  }

  function paint(){
    const solved=new Set(), marked=new Set(), draft=new Map();
    const search=isSearch(), active=current();
    for (const e of puzzle.entries){
      const places=path(e);
      if(key || (!printing && e.done)){
        for (const i of (key ? places : e.found || places)) solved.add(i);
      }else if(!printing && !search){
        for(const i of places.slice(0,e.hints)) marked.add(i);
        if(e===active) places.forEach((i,k)=>{
          marked.add(i);
          draft.set(i,e.draft[k] || (k<e.hints?puzzle.letters[i]:''));
        });
      }
    }
    if(search && active.hints && !active.done && !printing && !key)marked.add(path(active)[0]);
    cells.forEach((cell,i)=>{
      const correct=puzzle.letters[i];
      if(!correct)return;
      const char=search||solved.has(i) ? correct : draft.get(i) ?? (marked.has(i)?correct:'');
      cell.lastChild.textContent=char;
      cell.classList.toggle('solved',solved.has(i));
      cell.classList.toggle('active',marked.has(i));
      cell.classList.toggle('preview',!printing && trace.includes(i));
      cell.setAttribute('aria-label', '第 '+(Math.floor(i/puzzle.cols)+1)+' 列第 '+(i%puzzle.cols+1)+' 格 '+(char || '空白'));
    });
  }

  function render(){
    const active=current(), search=isSearch(), list=puzzle.entries;
    const done=list.filter(e=>e.done).length, complete=done===list.length;
    levels.forEach(b=>pressed(b,b.dataset.level===level));
    $('count').textContent=done+' / '+list.length+' 完成';
    $('bar').style.width=(100*done/list.length)+'%';
    $('number').textContent=key ? '教師解答' : complete ? '完成挑戰！' :
      (search?'第 '+active.num+' 題':active.num+(active.dr?' ↓ 直向':' → 橫向'))+'　·　'+active.word.length+' 個字母';
    $('clue').textContent=(key||active.done?active.word+'　':'')+clue(active.item);
    $('solve').hidden=search||active.done||key;
    answer.maxLength=active.word.length;
    answer.placeholder='輸入 '+active.word.length+' 個字母';
    if(answer.value!==active.draft) answer.value=active.draft;
    $('hint').hidden=key||active.done;
    $('hint').textContent=search?'提示起點':'提示一格';
    $('hint').disabled=active.hints>=(search?1:active.word.length-1);
    $('key').textContent=key?'返回作答':'查看解答';
    pressed($('key'),key);
    $('bank').textContent=puzzle.bank?'收起單字庫':'顯示單字庫';
    pressed($('bank'),puzzle.bank);
    $('wordbank').hidden=!puzzle.bank;
    $('wordbank').replaceChildren(...[...list].sort((a,b)=>a.word.localeCompare(b.word)).map(e=>{
      const tag=el('span',e.word);
      tag.classList.toggle('solved',!!e.done&&!printing);
      return tag;
    }));
    list.forEach((e,i)=>{
      const row=$('list').children[i];
      row.classList.toggle('active',active===e&&!key);
      row.classList.toggle('solved',!!e.done&&!printing);
      pressed(row,active===e);
      row.children[1].textContent=(key || (e.done&&!printing) ? e.word+' · ':'') + clue(e.item);
      row.lastChild.textContent=e.done&&!printing?'✓':'('+e.word.length+')';
    });
    paint();
  }

  function success(e,found){
    e.done=true;
    e.found=found;
    e.draft=e.word;
    const list=puzzle.entries, k=list.indexOf(e);
    const next=[...list.slice(k+1),...list.slice(0,k)].find(item=>!item.done);
    if(next)puzzle.selected=list.indexOf(next);
    render();
    feedback('✓ '+e.word+' '+e.item.zh+(next?'　答對了！':'　全部完成！換個玩法再試一次。'));
    if(!isSearch() && next){answer.focus({preventScroll:true});answer.select();}
  }

  answer.oninput=event=>{
    if(!event.isComposing){
      answer.value=answer.value.replace(/[^a-z]/gi,'').toUpperCase();
      current().draft=answer.value;
      feedback();paint();
    }
  };
  $('solve').onsubmit=ev=>{
    ev.preventDefault();
    const e=current();
    if(key||isSearch()||e.done)return;
    if(answer.value.toUpperCase()===e.word)success(e);
    else{
      feedback(answer.value.length!==e.word.length?'這個單字有 '+e.word.length+' 個字母。':'再試一次，看看交叉格和提示。',true);
      answer.focus({preventScroll:true});answer.select();
    }
  };
  $('hint').onclick=()=>{
    const e=current();
    if(isSearch()) {e.hints=1;feedback('從金色的字母開始找。');}
    else {
      const positions=path(e);
      const fixed=new Set(puzzle.entries.filter(w=>w.done).flatMap(path));
      while(e.hints<e.word.length-1 && fixed.has(positions[e.hints]))e.hints++;
      e.hints=Math.min(e.hints+1,e.word.length-1);
      e.draft=e.word.slice(0,e.hints);
      feedback('接著填完剩下的字母。');
    }
    render();
    if(!isSearch())answer.focus({preventScroll:true});
  };

  // Accept any straight occurrence, including a target within another word.
  function line(a,b){
    const n=puzzle.cols, y=Math.floor(b/n)-Math.floor(a/n), x=b%n-a%n;
    if(x&&y&&x!==y)return [];
    const step=Math.sign(y)*n+Math.sign(x);
    return Array.from({length:Math.max(Math.abs(x),Math.abs(y))+1},(_,j)=>a+j*step);
  }
  function chooseEnd(i){
    if(first===null){first=i;trace=[i];paint();feedback('再點最後一個字母。');return;}
    const picked=line(first,i);
    const word=picked.map(n=>puzzle.letters[n]).join('');
    first=null;trace=[];
    const item=puzzle.entries.find(e=>e.word===word);
    if(item&&!item.done)success(item,picked);
    else {
      paint();
      if(picked.length===1)feedback();
      else feedback(item?'這個單字已經找到了。':word?word+'　再找找看！':'請沿著橫向、直向或右下斜線選字。',!item);
    }
  }
  const position=ev=>{
    const cell=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('button[data-pos]');
    return cell ? Number(cell.dataset.pos) : null;
  };
  grid.onpointerdown=ev=>{
    if(!isSearch()||key||!ev.isPrimary||ev.button!==0)return;
    dragging=position(ev);
    if(dragging===null)return;
    grid.setPointerCapture(ev.pointerId);
    trace=line(first??dragging,dragging);paint();
  };
  grid.onpointermove=ev=>{
    if(dragging===null||!ev.isPrimary)return;
    const i=position(ev);
    if(i!==null){trace=line(first??dragging,i);paint();}
  };
  grid.onpointerup=ev=>{
    if(dragging===null||!ev.isPrimary)return;
    const i=position(ev);
    if(i!==null && i!==dragging)first=dragging;
    dragging=null;
    if(i===null){trace=[];first=null;paint();return;}
    chooseEnd(i);
  };
  grid.onpointercancel=()=>{dragging=first=null;trace=[];paint();};
  grid.onkeydown=ev=>{
    const steps={ArrowUp:-puzzle.cols,ArrowDown:puzzle.cols,ArrowLeft:-1,ArrowRight:1};
    if(ev.key==='Escape'){first=null;trace=[];paint();feedback();}
    if(!Object.hasOwn(steps,ev.key))return;
    ev.preventDefault();
    const k=Number(ev.target.dataset.pos), step=steps[ev.key];
    for(let i=k+step; i>=0 && i<cells.length; i+=step){
      if(Math.abs(step)===1 && Math.floor(i/puzzle.cols)!==Math.floor(k/puzzle.cols))break;
      if(puzzle.letters[i]){cells[i].focus();break;}
    }
  };

  function reading(){
    const l=lesson();
    $('title').textContent = l.title;
    $('text').replaceChildren();
    const words=new Set(l.items.map(i=>i.word));
    for(const part of l.text.split(/([A-Za-z]+)/)){
      if(highlighted && words.has(part.toUpperCase()))$('text').append(el('mark',part));
      else $('text').append(part);
    }
    pressed($('highlight'),highlighted);
    $('highlight').textContent=highlighted?'取消標示':'標示本課單字';
    $('read').textContent=$('reading').hidden?'讀課文':'收起課文';
    $('read').hidden=!l.text;
    $('read').setAttribute('aria-expanded',String(!$('reading').hidden));
  }
  function showBoard(){
    requestAnimationFrame(()=>{
      const frame=window.frameElement;
      if(frame){
        const top=parent.document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
        parent.scrollBy({top:frame.getBoundingClientRect().top-top,behavior:'instant'});
      }else window.scrollTo({top:0,behavior:'instant'});
    });
  }
  function changeLesson(index){
    course=index;
    $('reading').hidden=true;
    highlighted=false;
    options();reading();openBoard();
  }
  $('lesson').onchange=()=>changeLesson(Number($('lesson').value));
  $('read').onclick=()=>{$('reading').hidden=!$('reading').hidden;reading();};
  $('highlight').onclick=()=>{highlighted=!highlighted;reading();};
  for(const m of ['cross','search'])$(m).onclick=()=>{if(mode!==m){mode=m;openBoard();}};
  levels.forEach(b=>b.onclick=()=>{level=b.dataset.level;render();feedback();});
  $('bank').onclick=()=>{puzzle.bank=!puzzle.bank;render();};
  $('key').onclick=()=>{
    key=!key;first=null;trace=[];
    feedback(key?'解答不計入進度，按「返回作答」繼續。':'');
    render();
  };
  // A tall embedded game can otherwise center its dialog below the projector.
  function showDialog(dialog){
    dialog.showModal();
    if(!window.frameElement)return;
    requestAnimationFrame(()=>{
      const frame=window.frameElement.getBoundingClientRect();
      const header=parent.document.querySelector('.topbar');
      const top=header?.getBoundingClientRect().bottom || 0;
      const height=parent.innerHeight-top;
      dialog.style.maxHeight=Math.max(180,height-24)+'px';
      const center=frame.top+frame.height/2;
      parent.scrollBy({top:center-(top+height/2),behavior:'instant'});
    });
  }
  function restart(shuffle){
    const go=()=>{
      if(!shuffle)for(const e of puzzle.entries)Object.assign(e,{draft:'',hints:0,done:false,found:null});
      openBoard(shuffle);showBoard();
    };
    if(!puzzle.entries.some(e=>e.done||e.draft||e.hints)){go();return;}
    const dialog=$('confirm');
    $('ask').textContent=shuffle?'要重新排題嗎？':'要清空作答嗎？';
    dialog.returnValue='';
    dialog.onclose=()=>{if(dialog.returnValue==='go')go();};
    showDialog(dialog);
  }
  $('shuffle').onclick=()=>restart(true);
  $('reset').onclick=()=>restart(false);

  const formatItems=items=>items.map(i=>[i.word,i.zh,i.en,i.gap].join(' | ')).join('\n');
  $('edit').onclick=()=>{
    $('warning').textContent='';
    $('words').value=lessons[3]?formatItems(lessons[3].items):'';
    $('sample').textContent=course===3?'帶入第一課範例':'帶入本課範例';
    showDialog($('editor'));
  };
  $('sample').onclick=()=>{$('words').value=formatItems(lessons[course===3?0:course].items);};
  $('cancel').onclick=()=>$('editor').close();
  $('custom').onsubmit=ev=>{
    ev.preventDefault();
    const warn=text=>{$('warning').textContent=text;};
    const lines=$('words').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(lines.length<3||lines.length>12)return warn('請輸入 3～12 行，每行一個單字。');
    const items=[];
    for(const [i,row] of lines.entries()){
      const parts=row.split(/[|｜\t]/).map(x=>x.trim());
      if(parts.length===1)parts.splice(0,1,...row.split(/\s+(.+)/).filter(Boolean));
      const [raw,zh='',en='',gap='']=parts;
      if(!/^[a-z]{2,12}$/i.test(raw))return warn('第 '+(i+1)+' 行請使用 2～12 個英文字母。');
      const word=raw.toUpperCase();
      if(items.some(e=>e.word===word))return warn(word+' 重複了，請換一個單字。');
      if(parts.length>4||Math.max(zh.length,en.length,gap.length)>160)return warn('第 '+(i+1)+' 行最多三種提示，每種限 160 字。');
      items.push({word,zh,en,gap});
    }
    lessons[3]={level:'自訂',title:'My Word List',zh:'我的單字表',text:'',items};
    boards.delete('3-cross');boards.delete('3-search');
    $('editor').close();
    changeLesson(3);showBoard();
    if(!isSearch()&&puzzle.entries.length<2){
      mode='search';openBoard();
      feedback('這組單字無法交叉，已改用字母尋寶。');
    }
  };
  $('print').onclick=()=>window.print();
  function printView(value){
    printing=value;
    render();
    $('listTitle').textContent=value?lesson().title+'  /  '+(key?'Answer key':'Name: ______________'):'全部線索';
  }
  window.addEventListener('beforeprint',()=>printView(true));
  window.addEventListener('afterprint',()=>printView(false));
  // Export a fresh copy of the current layout, without any attempts or teacher answers on display.
  const save = $('save');
  save.hidden = !!saved || location.protocol==='file:';
  save.onclick=async()=>{
    const doc=template.cloneNode(true);
    const {grid,entries,omitted}=puzzle;
    const layout={grid,omitted,entries:entries.map(({word,r,c,dr,dc})=>({word,r,c,dr,dc}))};
    const snapshot={layout,course,mode,level,bank:puzzle.bank};
    const json=data=>JSON.stringify(data).replace(/</g,'\\u003c');
    const data='window.wordLessons='+json(lessons.slice(0,course===3?4:3))+';window.savedPuzzle='+json(snapshot)+';';
    const status=$('saved');
    save.disabled=true;
    try{
      const load=async name=>{
        const result=await fetch(name);
        if(!result.ok)throw Error('Resource unavailable');
        return result.text();
      };
      const [style,engine,studio]=await Promise.all(['studio.css','engine.js','studio.js'].map(load));
      doc.querySelectorAll('link,script,.qr,#save svg').forEach(n=>n.remove());
      doc.querySelector('body').className='offline';
      doc.querySelector('head').append(el('style',style));
      doc.querySelector('body').append(el('script',data),el('script',engine),el('script',studio));
      const blob=new Blob(['<!doctype html>\n',doc.outerHTML],{type:'text/html;charset=utf-8'});
      const link=el('a');
      link.href=URL.createObjectURL(blob);
      link.download='Word-Puzzle-'+(snapshot.mode==='cross'?'Crossword':'Search')+'.html';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      status.textContent='已產生離線 HTML，保留目前的題盤和線索設定，不含作答紀錄。';
    }catch{
      status.textContent='下載未完成，請確認網路連線後再試。';
    }finally{save.disabled=false;status.hidden=false;}
  };
  if(saved){level=saved.level;mode=saved.mode;}
  changeLesson(saved?.course ?? 0);
  if(saved){puzzle.bank=saved.bank;render();}
  if(window.self!==window.top){
    new ResizeObserver(()=>{
      const height=Math.ceil(document.body.getBoundingClientRect().height);
      if(height>0)window.parent.postMessage({type:'word-puzzle-size',height}, location.origin==='null'?'*':location.origin);
    }).observe(document.body);
  }
})();
