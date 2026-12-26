import {guidesFor} from './section-guides.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const norm = s => s.toLowerCase().replace(/\s/g,'');
const names = {A:'长沙中考',B:'湖南其他地市',C:'学校及联考',D:'教材及练习'};
const pageSize = 5;
const typeOf = q => String(q.type || '').trim() || '题型待核';
const filters = () => ({layer:'',type:'',mode:'',page:0,open:false});
const linked = {
  ramp:['speed'],thermometer:['measure'],sublime:['phase'],opticalDevice:['lens'],mass:['weigh'],
  volume:['density'],pump:['air'],conversion:['energy'],scale:['lever'],conserve:['source'],
  ammeter:['meter'],current:['meter'],voltage:['meter'],voltageLaw:['meter'],ohmLaw:['ohm'],
  overload:['home'],protect:['home'],phone:['wave'],broadcast:['wave'],fiber:['wave'],solar:['source'],nuclear:['source']
};

// A question may occur in several sections. Count it once per section, never infer exam frequencies.
export function indexQuestions(engine, tax) {
  const merged = new Set((engine.canonicalExams||[]).filter(x=>x.mergedInto).map(x=>x.id));
  const groups = new Map(tax.sections.map(s=>[s.id,[]]));
  const seen = new Set(), pending=[];
  for(const q of engine.questions||[]) {
    if(!q.id || seen.has(q.id) || q.generated || q.excluded || q.mergedInto || q.mergedIntoQuestionId || merged.has(q.canonicalExamId)) continue;
    seen.add(q.id);
    const ids = new Set((Array.isArray(q.curriculumNodeIds)?q.curriculumNodeIds:[]).filter(id=>groups.has(id)));
    if(!ids.size) for(const match of tax.classifyQuestion(q)) if(groups.has(match.id)) ids.add(match.id);
    if(!ids.size) pending.push(q);
    for(const id of ids) groups.get(id).push(q);
  }
  return {groups,pending,total:seen.size};
}

export function createTree({tax,lessons,classify,reviewed,confirmed,label}) {
  const sections=tax.sections;
  const guides=new Map(sections.map(s=>[s.id,guidesFor(s.id,lessons)]));
  const searchText=new Map(sections.map(s=>[s.id,norm([s.bookTitle,s.chapterTitle,s.code,s.title,...s.contents,...s.questionTypes,...s.keywords,...s.mistakes,...guides.get(s.id).map(x=>x.title)].join(' '))]));
  const key='physics-chapter-v1';
  let last;
  try { last=sessionStorage.getItem(key); } catch {}
  let section=tax.getSection(last)||sections[0], method=0, query='', filter=filters(), index, source, revision;
  let returnToList=false;
  const hits = () => {
    const term=norm(query);
    const score=s=>norm(s.title)===term||norm(s.code)===term?2:norm(s.title).includes(term)?1:0;
    return sections.filter(s=>searchText.get(s.id).includes(term)).sort((a,b)=>score(b)-score(a));
  };
  const narrow=matchMedia('(max-width: 740px)');
  narrow.onchange=()=>{const nav=document.querySelector('[data-ct] .ct-nav');if(nav)nav.open=!narrow.matches};
  function directory() {
    const item = s => '<button type="button" data-outline-section="'+esc(s.id)+'" '+(s.id===section.id?'aria-current="page"':'')+'><span><i>'+esc(s.code)+'</i>'+esc(s.title)+'</span><small>'+index.groups.get(s.id).length+'</small></button>';
    if(query.trim()) {
      const found=hits();
      return found.length ? found.map(s=>'<div class="ct-hit"><small>'+esc(s.bookTitle+' / '+s.chapterTitle)+'</small>'+item(s)+'</div>').join('') : '<p>没有匹配的小节，试试其他关键词。</p>';
    }
    return tax.outline.map(b=>`<details name="ct-book" ${b.id===section.bookId?'open':''}>
      <summary>${esc(b.id==='exam_topics'?'中考专题':b.title)}<small>${b.chapters.length}${b.id==='exam_topics'?'组':'章'}</small></summary>
      ${b.chapters.map(c=>`<details name="ct-chapter-${esc(b.id)}" ${c.id===section.chapterId?'open':''}>
        <summary><i>${esc(c.code)}</i>${esc(c.title)}</summary>
        <div class="ct-leaves">${c.sections.map(item).join('')}</div>
      </details>`).join('')}</details>`).join('');
  }
  function row(q, pending=false, rank=0) {
    const ok=!pending && confirmed(q,section.id);
    const tag=ok?'归类已确认':pending?'待归类':reviewed(q)?'题目已审 · 归类候选':'归类候选';
    return `<div class="ct-row"><button type="button" data-engine-open-question="${esc(q.id)}">
      <strong>${esc(label(q))}</strong> <small>${esc([names[q.sourceLayer]||'来源待核',q.examType,typeOf(q),rank===2?'主要考法匹配':rank?'关联考法匹配':'',tag].filter(Boolean).join(' · '))}</small>
      <span>${esc(String(q.stem||'查看原题').replace(/\s+/g,' ').slice(0,112))}</span></button>
      ${!pending&&reviewed(q)?`<button type="button" data-outline-map-${ok?'revoke':'confirm'}="${esc(q.id)}|${esc(section.id)}">${ok?'撤销归类':'确认归类'}</button>`:''}</div>`;
  }
  function bank(pool,guide) {
    const main=new Set([guide.id,...(linked[guide.id]||[])]);
    const results=pool.filter(q=>(!filter.layer||q.sourceLayer===filter.layer)&&(!filter.type||typeOf(q)===filter.type));
    const ranked=results.map(q=>{
      const m=classify(q);
      const rank=main.has(m.id)?2:m.related?.some(id=>main.has(id))?1:0;
      return {q,rank,verified:confirmed(q,section.id)};
    }).filter(r=>filter.mode==='matched'?r.rank:filter.mode==='reviewed'?reviewed(r.q):true)
      .sort((a,b)=>Number(b.verified)-Number(a.verified)||b.rank-a.rank||String(a.q.sourceLayer||'Z').localeCompare(String(b.q.sourceLayer||'Z'))||Number(b.q.year||0)-Number(a.q.year||0));
    const pages=Math.max(1,Math.ceil(ranked.length/pageSize));
    filter.page=Math.min(filter.page,pages-1);
    const start=filter.page*pageSize;
    function select(k,title,items) {
      return '<select aria-label="'+title+'" data-ct-filter="'+k+'"><option value="">'+title+'</option>'+items.map(([v,t])=>'<option value="'+esc(v)+'" '+(filter[k]===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
    }
    return `<div class="ct-filters">
      ${select('layer','全部来源',Object.entries(names))}
      ${select('type','全部题型',[...new Set(pool.map(typeOf))].sort().map(v=>[v,v]))}
      ${select('mode','全部关联题',[['matched','匹配当前解法'],['reviewed','题目已审']])}
      <button type="button" data-ct-clear>重置</button></div>
      <small>共 ${ranked.length} 题 · 优先显示已确认归类与解法匹配题。候选需核对原卷，不计作考试频次。</small>
      ${ranked.slice(start,start+pageSize).map(r=>row(r.q,false,r.rank)).join('')||'<p>没有符合条件的题目，可重置筛选或查找资料。</p>'}
      ${pages>1?`<div class="ct-pages"><button type="button" data-ct-page="${filter.page-1}" ${!filter.page?'disabled':''}>上一页</button>
      <span>${filter.page+1} / ${pages}</span><button type="button" data-ct-page="${filter.page+1}" ${filter.page+1>=pages?'disabled':''}>下一页</button></div>`:''}
      <button type="button" data-outline-search-material="${esc(section.id)}">查找本节资料</button>`;
  }
  function view(engine) {
    const rev=[engine.dataRevision,engine.changeCounter,engine.questions?.length].join('/');
    if(source!==engine.questions||revision!==rev||!index) {
      source=engine.questions; revision=rev; index=indexQuestions(engine,tax);
    }
    const s=section, list=guides.get(s.id), guide=list[method], pool=index.groups.get(s.id);
    const pos=sections.findIndex(n=>n.id===s.id);
    const adjacent=(n,text)=>n?`<button type="button" data-outline-section="${esc(n.id)}" title="${esc(n.title)}">${text} ${esc(n.code)}</button>`:'';
    return `<div class="ct" data-ct>
      <details class="ct-nav" open><summary>章节目录 · 切换小节</summary>
        <div class="ct-search"><input type="search" placeholder="搜章节、考点或解法" aria-label="搜索所有章节、考点或解法" value="${esc(query)}" data-ct-query><button type="button" data-ct-reset aria-label="清空搜索" ${query?'':'hidden'}>×</button></div>
        <nav aria-label="物理章节目录" class="ct-books">${directory()}</nav>
        ${index.pending.length?`<details class="ct-pending"><summary>待归类 · ${index.pending.length} 题</summary>${index.pending.map(q=>row(q,true)).join('')}</details>`:''}
      </details>
      <article class="ct-reader">
        <header><small>${esc([s.bookTitle,s.chapterCode,s.chapterTitle].join('　/　'))}</small>
          <h2 tabindex="-1"><i>${esc(s.code)}</i>${esc(s.title)}</h2></header>
        <section><h3><i>01</i>本节考什么</h3>
          <ul>${s.contents.slice(0,5).map(x=>'<li>'+esc(x)+'</li>').join('')}</ul>
          <p class="ct-muted">常见问法　${esc(s.questionTypes.slice(0,3).join('、'))}</p>
          ${s.contents.length>5||s.questionTypes.length>3?`<details><summary>更多考点与问法</summary><ul>${[...s.contents.slice(5),...s.questionTypes.slice(3)].map(x=>'<li>'+esc(x)+'</li>').join('')}</ul></details>`:''}
        </section>
        <section><h3><i>02</i>通用解法</h3>
          ${list.length>1?`<div class="ct-methods">${list.map((g,i)=>`<button type="button" data-ct-method="${i}" aria-pressed="${i===method}">${esc(g.title)}</button>`).join('')}</div>`:`<strong>${esc(guide.title)}</strong>`}
          <ol>${guide.steps.map(x=>'<li>'+esc(x)+'</li>').join('')}</ol>
          <details class="ct-traps"><summary>易错提醒</summary><ul>${s.mistakes.map(x=>'<li>'+esc(x)+'</li>').join('')}</ul></details>
        </section>
        <section><h3><i>03</i>例题 <small>原创练习</small></h3>
          <p>${esc(guide.quiz)}</p><details class="ct-answer"><summary>查看解题思路</summary><p>${esc(guide.answer)}</p></details>
          <div class="ct-bank"><button type="button" data-ct-bank aria-expanded="${filter.open}">${filter.open?'收起':'展开'}本节原题 <small>${pool.length} 道关联题</small></button>
          ${filter.open?bank(pool,guide):''}</div>
        </section>
        <footer>${adjacent(sections[pos-1],'← 上一节')}${adjacent(sections[pos+1],'下一节 →')}</footer>
      </article></div>`;
  }
  function bind(root,render) {
    const nav=root.querySelector('.ct-nav'), books=root.querySelector('.ct-books'), input=root.querySelector('[data-ct-query]');
    nav.open=!narrow.matches;
    const center=()=>{
      const el=books.querySelector('[aria-current]');
      if(el)books.scrollTop+=el.getBoundingClientRect().top-books.getBoundingClientRect().top-books.clientHeight/2;
    };
    center();
    nav.addEventListener('toggle',()=>{if(nav.open)center()});
    function refresh(target,top=false) {
      render();
      const el=document.querySelector('[data-ct] '+target);
      el?.focus({preventScroll:true});
      if(top) {window.scrollTo(0,0);if(window.frameElement?.getBoundingClientRect().top<0) window.frameElement.scrollIntoView({block:"start"})}
      else el?.scrollIntoView({block:'nearest'});
    }
    function pick(id) {
      section=tax.getSection(id);
      try{sessionStorage.setItem(key,id)} catch {}
      method=0; filter=filters(); query='';
      refresh('h2',true);
    }
    function search() {
      query=input.value;
      root.querySelector('[data-ct-reset]').hidden=!query;
      books.innerHTML=directory();
      books.scrollTop=0;
      if(!query)center();
    }
    input.oninput=search;
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&hits().length){e.preventDefault();pick(hits()[0].id)}};
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const d=b.dataset;
      if('outlineSection' in d)pick(d.outlineSection);
      if('ctReset' in d){input.value='';search();input.focus()}
      if('ctMethod' in d){method=Number(d.ctMethod);filter.page=0;refresh('[data-ct-method="'+method+'"]')}
      if('ctBank' in d||'ctClear' in d||'ctPage' in d){
        if('ctBank' in d)filter.open=!filter.open;
        if('ctClear' in d)filter={...filters(),open:true};
        if('ctPage' in d)filter.page=Number(d.ctPage);
        refresh('[data-ct-bank]');
        if(filter.open)document.querySelector('[data-ct-bank]')?.scrollIntoView({block:'start'});
      }
    };
    root.onchange=e=>{
      const k=e.target.dataset.ctFilter;
      if(!k)return;
      filter[k]=e.target.value;filter.page=0;
      refresh('[data-ct-filter="'+k+'"]');
    };
    if(returnToList){returnToList=false;root.querySelector('[data-ct-bank]')?.scrollIntoView({block:'start'})}
  }
  return {view, bind, back(){returnToList=true}};
}
