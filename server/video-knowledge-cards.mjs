import {cleanTranscriptLine} from './lesson-prompts.mjs';
import {
  VIDEO_CARD_RULE_VERSION,
  VIDEO_DIAGRAM_META,
  alignVideoDiagramKind,
  extractCleanSymbolicFormula
} from './video-knowledge-rules.mjs';

const transition=/^(?:好|那么|接下来|再看|下面|第一步|第二步|第三步|这一步|现在|所以|因此|结论|换一种|回到题目|再来|继续)/u;
const useful=/公式|因为|所以|因此|先|再|根据|代入|比较|判断|求|计算|等于|大于|小于|单位|条件|结论|浮|压强|电流|电压|电阻|热量|温度|密度|质量|速度|力|功率|效率/u;
const fillers=/^(?:嗯|对吧|是不是|好不好|大家|同学们|听懂了吗|有没有问题|看一下|你看|我们来看|这一题)$/u;
const privateEvidence=/(?:[\p{Script=Han}]{2,4}同学|同学[\p{Script=Han}]{2,4}|姓名|手机号|联系电话|微信号|学号|身份证|家庭住址|家住|(?:成绩|考了|得了)\s*[\d一二三四五六七八九十]+|缺席|没来上课)/u;

const cleanSentence=value=>cleanTranscriptLine(String(value||'').replace(/\s+/gu,' '))||String(value||'').replace(/\s+/gu,' ').replace(/^[，,。；;\s]+|[，,；;\s]+$/gu,'').trim();
const asText=rows=>rows.map(row=>cleanSentence(row.text)).filter(Boolean).join('，');

function segmentBoundary(rows,target,start,end){
  const candidates=rows.filter(row=>row.start>=start+42&&row.start<=Math.min(start+76,end-18));
  if(!candidates.length)return Math.min(target,end);
  const ranked=candidates.map(row=>({row,score:Math.abs(row.start-target)-(transition.test(cleanSentence(row.text))?18:0)}))
    .sort((a,b)=>a.score-b.score);
  return ranked[0].row.start;
}

export function planKnowledgeWindows(clip,cues){
  const relevant=(cues||[]).filter(row=>row.end>clip.start&&row.start<clip.end)
    .map(row=>({...row,text:cleanTranscriptLine(row.text)})).filter(row=>row.text&&!privateEvidence.test(row.text));
  const marks=[clip.start];
  let at=clip.start;
  while(clip.end-at>75){
    const target=at+60;
    const boundary=segmentBoundary(relevant,target,at,clip.end);
    if(boundary<=at+35)break;
    marks.push(boundary);at=boundary;
  }
  marks.push(clip.end);
  const windows=[];
  for(let i=0;i<marks.length-1;i++){
    const start=marks[i],end=marks[i+1];
    let rows=relevant.filter(row=>row.start<end&&row.end>start);
    if(!rows.length&&relevant.length)rows=[relevant.reduce((best,row)=>Math.abs(row.start-(start+end)/2)<Math.abs(best.start-(start+end)/2)?row:best,relevant[0])];
    windows.push({id:'W'+String(i+1).padStart(2,'0'),start,end,text:asText(rows),cues:rows.map((row,j)=>({id:'C'+String(j+1).padStart(3,'0'),start:row.start,end:row.end,text:row.text}))});
  }
  return windows;
}

function fallbackCard(window,clip,index){
  const rows=window.cues||[];
  const candidates=rows.map(row=>cleanSentence(row.text)).filter(line=>line.length>=12&&!fillers.test(line));
  const ranked=candidates.map((line,i)=>({line,i,score:(useful.test(line)?3:0)+(transition.test(line)?2:0)+Math.min(1,line.length/50)}))
    .sort((a,b)=>b.score-a.score||a.i-b.i);
  const knowledge=ranked.slice(0,2).map(x=>x.line.slice(0,40));
  const ordered=candidates.filter(line=>transition.test(line)||/最后|最终|答案|可知|得出|说明/u.test(line));
  const steps=(ordered.length?ordered:candidates).slice(0,3).map(line=>line.slice(0,38));
  const enoughEvidence=knowledge.length>0;
  const diagram=alignVideoDiagramKind(window,clip);
  const metaInfo=VIDEO_DIAGRAM_META[diagram]||VIDEO_DIAGRAM_META.method;
  const formula=extractCleanSymbolicFormula(window.text||'');
  const reminder=cleanSentence(enoughEvidence?(clip.outro||steps.at(-1)||knowledge.at(-1)||'回到题目条件，检查每一步的依据。'):
    '对照左侧原题与板书确认条件，不凭残缺转写硬算。').slice(0,34);
  const topic=cleanSentence(clip.tested||clip.questionType||clip.title||'本段物理讲解').slice(0,16);
  return {
    id:window.id,
    title:topic,
    subtitle:enoughEvidence?'抓住这一步的核心规律与先后顺序':'语音片段较短，对照左侧板书整理',
    diagram,
    category:metaInfo.category,
    diagramTitle:metaInfo.diagramTitle,
    knowledge:enoughEvidence?knowledge:['先从左侧题目与板书确认本段涉及的物理量和条件。'],
    formula,
    steps:enoughEvidence?(steps.length>=2?steps:[...steps,'对照题目条件与单位，复查最后结论。'].slice(0,3)):
      ['定对象：确认完整题设和待求物理量。','选规律：对应课堂使用的公式或判断条件。','查单位：核对数据来源、单位和最终结论。'],
    reminder,
    index:index+1,
    sources:rows.slice(0,3).map(row=>row.id),
    mode:enoughEvidence?'转写证据提炼':'转写线索不足，保留原题核对',
    ruleVersion:VIDEO_CARD_RULE_VERSION
  };
}

export async function makeKnowledgeCards({lessonAI,windows,clip,meta,studentNames=[]}){
  const fallback=windows.map((window,index)=>fallbackCard(window,clip,index));
  if(!windows.length){
    const card=fallbackCard({id:'W01',cues:[]},clip,0);
    return {cards:[card],model:'转写证据提炼',mode:'转写证据提炼',ruleVersion:VIDEO_CARD_RULE_VERSION};
  }
  try{
    const result=await lessonAI.videoKnowledgeCards({windows,clip,meta,studentNames});
    if(!result?.cards?.length)return {cards:fallback,model:'转写证据提炼',mode:'转写证据提炼',ruleVersion:VIDEO_CARD_RULE_VERSION};
    const cards=result.cards.map((card,index)=>{
      const diagram=alignVideoDiagramKind(windows[index],clip,card.diagram);
      const metaInfo=VIDEO_DIAGRAM_META[diagram]||VIDEO_DIAGRAM_META.method;
      return {
        ...card,
        diagram,
        category:card.category||metaInfo.category,
        diagramTitle:card.diagramTitle||metaInfo.diagramTitle,
        formula:typeof card.formula==='string'?card.formula:fallback[index].formula,
        reminder:card.reminder||fallback[index].reminder,
        index:index+1,
        mode:result.model||'DeepSeek课堂内容分析',
        ruleVersion:result.ruleVersion||VIDEO_CARD_RULE_VERSION
      };
    });
    return {cards,model:result.model||'DeepSeek课堂内容分析',mode:'DeepSeek+转写证据',ruleVersion:result.ruleVersion||VIDEO_CARD_RULE_VERSION};
  }catch(error){
    return {cards:fallback,model:'转写证据提炼',mode:'转写证据提炼',ruleVersion:VIDEO_CARD_RULE_VERSION,warning:error.message};
  }
}

export async function renderKnowledgeCardSlides({cards,windows,dir,renderImage,onProgress}){
  const slides=[];
  for(let index=0;index<cards.length;index++){
    const card=cards[index],window=windows[index];
    const image=`knowledge-${String(index+1).padStart(2,'0')}.png`;
    await renderImage({kind:'video-knowledge',width:832,height:1664,...card,total:cards.length},`${dir}/${image}`);
    const duration=Math.max(.1,window.end-window.start)+(index===0?2.5:0)+(index===cards.length-1?2.5:0);
    slides.push({image:`${dir}/${image}`,duration});
    onProgress?.(index+1,cards.length);
  }
  return slides;
}
