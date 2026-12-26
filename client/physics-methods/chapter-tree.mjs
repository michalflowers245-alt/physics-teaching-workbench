import {groupExamples, typeOf, needsFigure} from './type-examples.mjs';
import {pointsFor,splitByPoint} from './point-guides.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const norm = s => s.toLowerCase().replace(/\s/g,'');
const names = {A:'长沙中考',B:'湖南其他地市',C:'学校及联考',D:'教材及练习'};
const pageSize = 5;
const filters = () => ({layer:'',type:'',mode:'',page:0,open:false});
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

export function createTree({tax,reviewed,confirmed,label,classify}) {
  const sections=tax.sections;
  const points=new Map(sections.map(s=>[s.id,pointsFor(s)]));
  const key='physics-chapter-v1',pointKey='physics-point-v1';
  let last,lastPoint;
  try {last=sessionStorage.getItem(key);lastPoint=sessionStorage.getItem(pointKey)} catch {}
  const requested=new URLSearchParams(globalThis.location?.search).get('point');
  const sectionId=requested?.split(':')[0];
  if(points.get(sectionId)?.some(p=>p.id===requested)){last=sectionId;lastPoint=requested}
  let section=tax.getSection(last)||sections[0], query='', filter=filters(), index, source, revision;
  let selected=points.get(section.id).find(p=>p.id===lastPoint)||points.get(section.id)[0];
  let returnToList=false,activeRows,activeSection;
  const hits = () => {
    const term=norm(query);
    const found=[];
    for(const s of sections){
      const score=norm(s.title)===term||norm(s.code)===term?6:norm(s.title).includes(term)?4:
        norm([s.chapterTitle,s.bookTitle,s.code,...s.keywords,...s.questionTypes].join(' ')).includes(term)?1:0;
      if(score)found.push({s,score});
      for(const p of points.get(s.id)){
        const score=norm(p.title)===term?7:norm(p.title).includes(term)?5:
          p.terms.some(t=>t.includes(term))?3:p.steps.some(t=>norm(t).includes(term))?2:0;
        if(score)found.push({s,p,score});
      }
    }
    return found.sort((a,b)=>b.score-a.score);
  };
  const narrow=matchMedia('(max-width: 740px)');
  narrow.onchange=()=>{const nav=document.querySelector('[data-ct] .ct-nav');if(nav)nav.open=!narrow.matches};
  function directory() {
    const leaf=(s,p)=>`<button type="button" class="ct-point" data-ct-point="${esc(p.id)}"
        ${p.id===selected.id?'aria-current="page"':''}><span>${esc(p.title)}</span></button>`;
    const item=s=>`<div class="ct-node">
      <button type="button" data-outline-section="${esc(s.id)}" aria-expanded="${section.id===s.id}" title="${esc(s.title)}">
        <span><i>${esc(s.code)}</i>${esc(s.title)}</span><small>${points.get(s.id).length} 点</small></button>
      ${section.id===s.id?`<div class="ct-points">${points.get(s.id).map(p=>leaf(s,p)).join('')}</div>`:''}</div>`;
    if(query.trim()) {
      const found=hits();
      return found.length ? found.map(({s,p})=>`<div class="ct-hit"><small>${esc(s.bookTitle+' / '+s.code+' '+s.title)}</small>
        ${p?leaf(s,p):`<button type="button" data-outline-section="${esc(s.id)}">查看本节 ${points.get(s.id).length} 个知识点</button>`}</div>`).join('') : '<p>没有匹配的知识点，试试其他关键词。</p>';
    }
    return tax.outline.map(b=>`<details name="ct-book" ${b.id===section.bookId?'open':''}>
      <summary>${esc(b.id==='exam_topics'?'中考专题':b.title)}<small>${b.chapters.length}${b.id==='exam_topics'?'组':'章'}</small></summary>
      ${b.chapters.map(c=>`<details name="ct-chapter-${esc(b.id)}" ${c.id===section.chapterId?'open':''}>
        <summary><i>${esc(c.code)}</i>${esc(c.title)}</summary>
        <div class="ct-leaves">${c.sections.map(item).join('')}</div>
      </details>`).join('')}</details>`).join('');
  }
  function row(q, pending=false, hit="") {
    const ok=!pending && confirmed(q,section.id);
    const tag=pending?'待归类':(ok?'小节已确认':reviewed(q)?'题目已审':'题目待审')+' · 考点候选';
    return `<div class="ct-row"><button type="button" data-engine-open-question="${esc(q.id)}">
      <strong>${esc(label(q))}</strong> <small>${esc([names[q.sourceLayer]||'来源待核',q.examType,formatOf(q),formatOf(q)!==typeOf(q)?'原标'+typeOf(q):'',hit?'命中「'+hit+'」':'',tag].filter(Boolean).join(' · '))}</small>
      <span>${esc(String(q.stem||'查看原题').replace(/\s+/g,' ').slice(0,112))}</span></button>
      ${!pending&&reviewed(q)?`<button type="button" data-outline-map-${ok?'revoke':'confirm'}="${esc(q.id)}|${esc(section.id)}">${ok?'撤销小节归类':'确认小节归类'}</button>`:''}</div>`;
  }
  function bank(pool) {
    const ranked=pool.filter(({q})=>(!filter.layer||q.sourceLayer===filter.layer)&&(!filter.type||formatOf(q)===filter.type)&&(!filter.mode||reviewed(q)))
      .sort((a,b)=>Number(confirmed(b.q,section.id))-Number(confirmed(a.q,section.id))||String(a.q.sourceLayer||'Z').localeCompare(String(b.q.sourceLayer||'Z'))||b.score-a.score||Number(b.q.year||0)-Number(a.q.year||0));
    const pages=Math.max(1,Math.ceil(ranked.length/pageSize));
    filter.page=Math.min(filter.page,pages-1);
    const start=filter.page*pageSize;
    function select(k,title,items) {
      return '<select aria-label="'+title+'" data-ct-filter="'+k+'"><option value="">'+title+'</option>'+items.map(([v,t])=>'<option value="'+esc(v)+'" '+(filter[k]===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
    }
    return `<div class="ct-filters">
      ${select('layer','全部来源',Object.entries(names))}
      ${select('type','全部题型',[...new Set(pool.map(({q})=>formatOf(q)))].sort().map(v=>[v,v]))}
      ${select('mode','全部审核状态',[['reviewed','题目已审']])}
      <button type="button" data-ct-clear>重置</button></div>
      <small>共 ${ranked.length} 题 · 按题干线索匹配当前知识点，使用前请核对原卷。</small>
      ${ranked.slice(start,start+pageSize).map(r=>row(r.q,false,r.hit)).join('')||'<p>这个知识点下没有符合筛选的题目，可重置筛选。</p>'}
      ${pages>1?`<div class="ct-pages"><button type="button" data-ct-page="${filter.page-1}" ${!filter.page?'disabled':''}>上一页</button>
      <span>${filter.page+1} / ${pages}</span><button type="button" data-ct-page="${filter.page+1}" ${filter.page+1>=pages?'disabled':''}>下一页</button></div>`:''}
      `;
  }
  let examplePool, exampleGroups, exampleTypes=new Map();
  const formatOf=q=>exampleTypes.get(q) || typeOf(q);
  let exampleType='', exampleIndex=0, backToExample=false;
  function magnet(answer) {
    return `<svg class="ct-magnet" viewBox="0 0 300 117" role="img" aria-label="${answer?'磁体上方磁感线从左向右，P 点小磁针 N 极向右':'水平条形磁体左 N 右 S，P 点在中心正上方'}">
      <rect x="47" y="77" width="103" height="32" fill="#b73536"/><rect x="150" y="77" width="103" height="32" fill="#185699"/>
      <g font-size="17" fill="white" text-anchor="middle"><text x="69" y="99">N</text><text x="231" y="99">S</text></g>
      <path d="M150 33 V77" stroke="#8e9a9a" stroke-dasharray="4 3"/>
      <text x="144" y="19" fill="currentColor" font-size="16">P</text>
      ${answer?`<path d="M47 93 C-9 93 22 33 150 33 S309 93 253 93" stroke="#15654f" stroke-width="2" fill="none"/>
        <path d="M205 32 L219 39 L203 44Z" fill="#15654f"/>
        <path d="M115 33L150 27V39Z" fill="#185699"/><path d="M185 33L150 27V39Z" fill="#b73536"/>
        <g fill="currentColor" font-size="14"><text x="104" y="23">S</text><text x="185" y="23">N</text></g>`:'<circle cx="150" cy="33" r="4" fill="currentColor"/>'}
    </svg>`;
  }
  function examples(pool) {
    if(examplePool!==pool){
      exampleGroups=groupExamples(selected,pool,reviewed,classify);
      exampleTypes=new Map();
      for(const items of exampleGroups.values())for(const item of items)if(item.q)exampleTypes.set(item.q,item.type);
      examplePool=pool;
    }
    const groups=exampleGroups;
    if(!groups.has(exampleType))exampleType=groups.keys().next().value;
    const items=groups.get(exampleType);
    if(exampleIndex>=items.length)exampleIndex=0;
    const {q,quiz,answer,images,figure,example}=items[exampleIndex];
    const solution=q?(reviewed(q)?[q.answer,q.teacherExplanation].filter(Boolean).join('\n'):''):answer;
    const picture=images?.map(a=>`<a href="${esc(a.url)}" target="_blank" rel="noreferrer"><img loading="lazy" src="${esc(a.url)}" alt="第 ${esc(a.pageNo)} 页原题裁图，点击放大"></a>`).join('');
    const text=`<p class="ct-prompt">${esc(quiz)}</p>`;
    return `<h3><i>02</i>按题型看例题</h3>
      <div class="ct-methods" role="group" aria-label="选择例题题型">${[...groups].map(([type,rows])=>
        `<button type="button" data-ct-type="${esc(type)}" aria-pressed="${type===exampleType}">${esc(type)} <small>${rows.length}</small></button>`).join('')}</div>
      <div class="ct-example">
        <div class="ct-example-head"><strong>${esc(exampleType)} · 例 ${exampleIndex+1} / ${items.length}</strong>
          <small>${q?esc([names[q.sourceLayer]||'来源待核',label(q),typeOf(q)!==exampleType?'原标'+typeOf(q):'',reviewed(q)?'题目已审':'题目待审','考点候选'].filter(Boolean).join(' · ')):'原创例题'}</small>
          ${items.length>1?'<button type="button" data-ct-next>换一道同类题 →</button>':''}</div>
        ${picture?`<div class="ct-crops">${picture}</div><details><summary>查看题干文字</summary>${text}</details>`:text}
        ${figure==='bar'?magnet(false):''}
        ${q&&!picture&&needsFigure(quiz)?'<small>这道题需对照原卷中的图表。</small>':''}
        ${solution?`<details class="ct-answer"><summary>查看${q?'已审答案':'答案与解题思路'}</summary>${figure?magnet(true):''}<p>${esc(solution)}</p></details>`:''}
        ${!solution&&example?.length?`<details class="ct-answer"><summary>查看本题思路 · AI 讲解待复核</summary><p>${example.map(esc).join('<br>')}</p></details>`:''}
        ${q?`<button type="button" data-engine-open-question="${esc(q.id)}">查看原题与核验记录 →</button>`:''}
      </div>`;
  }
  function view(engine) {
    const rev=[engine.dataRevision,engine.changeCounter,engine.questions?.length].join('/');
    if(source!==engine.questions||revision!==rev||!index) {
      source=engine.questions; revision=rev; index=indexQuestions(engine,tax); activeSection=null;
    }
    const s=section, list=points.get(s.id);
    if(activeSection!==s.id){
      activeRows=splitByPoint(index.groups.get(s.id),list).groups;
      activeSection=s.id;
    }
    const pool=activeRows.get(selected.id);
    const n=list.indexOf(selected);
    const pointLink=(i,text)=>list[i]?`<button type="button" data-ct-point="${esc(list[i].id)}">${text} · ${esc(list[i].title)}</button>`:'';

    const pos=sections.findIndex(n=>n.id===s.id);
    const adjacent=(n,text)=>n?`<button type="button" data-outline-section="${esc(n.id)}" title="${esc(n.title)}">${text} ${esc(n.code)}</button>`:'';
    return `<div class="ct" data-ct>
      <details class="ct-nav" open><summary>章节目录 · 切换知识点</summary>
        <div class="ct-search"><input type="search" placeholder="搜章节、考点或解法" aria-label="搜索所有章节、考点或解法" value="${esc(query)}" data-ct-query><button type="button" data-ct-reset aria-label="清空搜索" ${query?'':'hidden'}>×</button></div>
        <nav aria-label="物理章节目录" class="ct-books">${directory()}</nav>
        ${index.pending.length?`<details class="ct-pending"><summary>待归类 · ${index.pending.length} 题</summary>${index.pending.map(q=>row(q,true)).join('')}</details>`:''}
      </details>
      <article class="ct-reader">
        <header><small>${esc([s.bookTitle,s.chapterTitle,s.code+' '+s.title].join(' / '))}</small>
          <div class="ct-switch"><label for="ct-choose">知识点 ${n+1} / ${list.length}</label>
            <select id="ct-choose" aria-label="切换本节知识点">${list.map(p=>`<option value="${esc(p.id)}" ${p===selected?'selected':''}>${esc(p.title)}</option>`).join('')}</select></div>
          <h2 tabindex="-1">${esc(selected.title)}</h2>
          <div class="ct-wide-count">本节知识点 ${n+1} / ${list.length}</div></header>
        <section><h3><i>01</i>通用解法</h3>
          <ol>${selected.steps.map(x=>'<li>'+esc(x)+'</li>').join('')}</ol>
        </section>
        <section class="ct-examples">
          ${examples(pool)}
          <div class="ct-bank">${pool.length?`<button type="button" data-ct-bank aria-expanded="${filter.open}">${filter.open?'收起':'展开'}本知识点全部原题 <small>${pool.length} 道候选</small></button>
          ${filter.open?bank(pool):''}`:'<small>暂未匹配到本知识点全部原题。</small>'}</div>
        </section>
        <footer>${n?pointLink(n-1,'← 上一点'):adjacent(sections[pos-1],'← 上一节')}${n+1<list.length?pointLink(n+1,'下一点 →'):adjacent(sections[pos+1],'下一节 →')}</footer>
      </article></div>`;
  }
  function bind(root,render) {
    const nav=root.querySelector('.ct-nav'), books=root.querySelector('.ct-books'), input=root.querySelector('[data-ct-query]');
    nav.open=!narrow.matches;
    for(const img of root.querySelectorAll('.ct-crops img')){
      const fallback=()=>{const details=img.closest('.ct-crops').nextElementSibling;if(details)details.open=true};
      img.addEventListener('error',fallback,{once:true});
      if(img.complete&&!img.naturalWidth)fallback();
    }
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
    function pick(id,pointId) {
      section=tax.getSection(id);
      const list=points.get(id);
      selected=list.find(p=>p.id===pointId)||list[0];
      try{sessionStorage.setItem(key,id);sessionStorage.setItem(pointKey,selected.id)} catch {}
      filter=filters();query='';exampleType='';exampleIndex=0;backToExample=false;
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
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&query.trim()){e.preventDefault();const hit=hits()[0];if(hit)pick(hit.s.id,hit.p?.id)}};
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const d=b.dataset;
      if('outlineSection' in d)pick(d.outlineSection);
      if('ctPoint' in d)pick(d.ctPoint.split(':')[0],d.ctPoint);
      if('ctReset' in d){input.value='';search();input.focus()}
      if('engineOpenQuestion' in d)backToExample=!!b.closest('.ct-example');
      if('ctType' in d || 'ctNext' in d){
        if('ctType' in d){exampleType=d.ctType;exampleIndex=0}
        else exampleIndex++;
        refresh('ctType' in d?'.ct-methods [aria-pressed=true]':'[data-ct-next]');
      }
      if('ctBank' in d||'ctClear' in d||'ctPage' in d){
        if('ctBank' in d)filter.open=!filter.open;
        if('ctClear' in d)filter={...filters(),open:true};
        if('ctPage' in d)filter.page=Number(d.ctPage);
        refresh('[data-ct-bank]');
        if(filter.open)document.querySelector('[data-ct-bank]')?.scrollIntoView({block:'start'});
      }
    };
    root.onchange=e=>{
      if(e.target.id==='ct-choose')return pick(section.id,e.target.value);
      const k=e.target.dataset.ctFilter;
      if(!k)return;
      filter[k]=e.target.value;filter.page=0;
      refresh('[data-ct-filter="'+k+'"]');
    };
    if(returnToList){returnToList=false;root.querySelector(backToExample?'.ct-examples':'[data-ct-bank]')?.scrollIntoView({block:'start'})}
  }
  return {view, bind, back(){returnToList=true}};
}
