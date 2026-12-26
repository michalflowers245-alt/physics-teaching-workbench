// Display only. Scope all presentation changes to the current heading, not form state.
import { cast } from './roster.mjs';
const tag = (node, key) => {
  const role = cast[key];
  if (!node || !role || node.dataset.cast === key) return;
  node.dataset.cast = key;
  node.dataset.panel = role.format;
  node.style.setProperty('--crew', 'url("'+new URL(role.file,import.meta.url).href+'")');
  node.style.setProperty('--name', JSON.stringify(role.name));
  node.style.setProperty('--aim', role.aim || '42%');
};
let watching;
const frames = new WeakSet();
function examPanel(){
  const frame = document.querySelector('[data-physics-exam-frame]');
  if(!frame)return 'curriculum';
  if(!frames.has(frame)){
    frames.add(frame);
    frame.addEventListener('load',queue);
  }
  const doc=frame.contentDocument;
  const bar=doc?.querySelector('.engine-tabs');
  if(doc && watching!==doc){
    examObserver.disconnect();
    examObserver.observe(doc, {subtree:true,childList:true,attributes:true,attributeFilter:['aria-selected']});
    watching=doc;
  }
  const current=bar?.querySelector('[aria-selected=true]');
  return current?.hasAttribute('data-methods-open') ? 'methods' : current?.dataset.engineTab;
}
function draw(){
  const hero=document.querySelector('.editorial-hero');
  const page=hero?.dataset.editorialPage;
  if(page!=='exam' && watching){examObserver.disconnect();watching=null}
  if(page){
    let key='main.'+page;
    const picked=s=>document.querySelector(s);
    if(page==='study' && picked('[data-sdo=history].selected'))key=picked('.st-work')?'study.work':'study.history';
    if(page==='wrongbook'){
      const tab=picked('[data-wrongbook-tab][aria-pressed=true]')?.dataset.wrongbookTab;
      if(tab && tab!=='review')key='wrongbook.'+tab;
    }
    if(page==='feedback' && picked('.family-box[data-mode=student]')) key='feedback.student';
    if(page==='mastery'){
      for(const group of ['biz','drive','learning']){
        const attr='data-'+group+'-sub';
        const sub=picked('['+attr+'][aria-selected=true]')?.getAttribute(attr);
        if(sub)key=group+'.'+sub;
      }
    }
    if(page==='exam'){
      const id=examPanel();
      if(id && id!=='curriculum')key='exam.'+id;
    }
    tag(hero,cast[key]?key:'main.'+page);
  }
  const coach=document.querySelector('#coach-root .topbar');
  if(coach)tag(coach,'coach.'+(coach.querySelector('[data-tab].active')?.dataset.tab || 'coach'));
  tag(document.querySelector('.wb-backup'),'dialog.backup');
  tag(document.querySelector('.st-project'),'dialog.project');
  for(const dialog of document.querySelectorAll('dialog.v2-dialog[open]')){
    if(dialog.querySelector('[data-global-search]'))tag(dialog,'dialog.search');
    else if(dialog.querySelector('h3')?.textContent.startsWith('任务中心'))tag(dialog,'dialog.jobs');
  }
}
let pending=false;
function queue(){
  if(pending)return;
  pending=true;
  requestAnimationFrame(()=>{pending=false;draw()});
}
const examObserver=new MutationObserver(queue);
new MutationObserver(queue).observe(document.body,{subtree:true,childList:true,attributes:true,
  attributeFilter:['data-editorial-page','aria-selected','aria-pressed','data-mode','open']});
draw();
