#!/usr/bin/env node
// Repair machine-extracted decimal fragments from a source-evidence audit.
// Dry-run by default. No reviewed question or student evidence is overwritten.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineStore } from '../server/physics-exam-store.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const recordDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const compact=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
const version='decimal-fragment-repair-v1';
const clone=value=>JSON.parse(JSON.stringify(value));

export function planDecimalRepairs(engine,audit,parsedByFile,{at=new Date().toISOString()}={}) {
  if(audit.version!=='decimal-fragment-audit-v1'||audit.errors?.length)throw new Error('Audit is incomplete or unsupported');
  const questions=new Map(engine.questions.map(q=>[q.id,q]));
  const files=new Map(engine.files.map(f=>[f.id,f]));
  const changes=[],repaired=[],restored=[],skipped=[],fileIds=new Set();
  const fragments=new Set(audit.candidates.map(c=>c.fragmentId));
  const parents=new Set();
  for(const candidate of audit.candidates) {
    const old=questions.get(candidate.fragmentId),parent=questions.get(candidate.parentId),file=files.get(candidate.sourceFileId);
    if(old?.excluded&&old?.mergedIntoQuestionId===candidate.parentId){skipped.push(candidate.fragmentId);continue;}
    if(candidate.confidence!=='exact_decimal_and_preceding_heading'||!old||!parent||!file)throw new Error(`Unresolved source evidence: ${candidate.fragmentId}`);
    if(recordDigest(old)!==candidate.fragmentSha256||recordDigest(parent)!==candidate.parentSha256)throw new Error(`Question changed since audit: ${candidate.fragmentId}`);
    if(old.reviewed||parent.reviewed||(old.reviewVersions||[]).length||(parent.reviewVersions||[]).length)throw new Error(`Teacher-confirmed content needs manual repair: ${candidate.fragmentId}`);
    if(old.sourceFileId!==parent.sourceFileId||parent.sourceFileId!==file.id||file.originalAsset?.id!==candidate.originalAssetId)throw new Error('Source identity changed');
    if(engine.attempts.some(a=>[old.id,parent.id].includes(a.questionId)))throw new Error('Student evidence exists; explicit evidence migration is required');
    if((engine.questionSets||[]).some(s=>(s.questionRefs||[]).some(r=>r.questionId===old.id)))throw new Error('Fragment is selected in a question sheet; resolve that sheet first');
    if(parents.has(parent.id))throw new Error('Multiple fragments for one parent require one combined source repair');
    const parsed=parsedByFile.get(file.id)?.questions||[];
    const matches=parsed.filter(q=>q.questionNo===parent.questionNo&&Number(q.pageNo)===Number(parent.pageNo));
    if(matches.length!==1)throw new Error(`Corrected parser did not uniquely recover parent ${parent.id}`);
    const recovered=matches[0],joined=compact(recovered.stem),prefix=compact(parent.stem).slice(0,28);
    const decimal=compact(`${old.questionNo}.${old.stem.split(/\r?\n/)[0]}`).slice(0,24);
    if(!joined.includes(prefix)||!joined.includes(decimal))throw new Error(`Recovered parent lacks original fragment evidence: ${parent.id}`);
    const next=clone(parent);
    Object.assign(next,{stem:recovered.stem,options:clone(recovered.options||[]),sourceSpans:clone(recovered.sourceSpans),imageReviewRequired:Boolean(recovered.imageReviewRequired),reviewed:false,reviewedAt:'',reviewedBy:'',imageReviewed:false});
    // Read the answer by the true source question number. The fragment's
    // answer is never transferred: it may refer to an unrelated early item.
    if(recovered.answer)next.answer=recovered.answer;
    if(Number(recovered.score)>0)next.score=Number(recovered.score);
    next.imageHistory=[...(next.imageHistory||[]),...(next.imageAssets||[]).filter(a=>a.kind==='question-crop')];
    next.imageAssets=(next.imageAssets||[]).filter(a=>a.kind!=='question-crop');
    next.extractionRepairs=[...(next.extractionRepairs||[]),{version,at,fragmentId:old.id,sourceFileId:file.id,pageNo:candidate.pageNo,sourceBBox:candidate.bbox,printedLine:candidate.printedLine,previousStem:parent.stem,previousAnswer:parent.answer}];
    next.studentReadiness={version,status:'teacher_only',missing:['original_crops','teacher_review'],evaluatedAt:at};
    next.curriculumMappingStatus='suggested';
    const retired={...clone(old),excluded:true,countedInFrequency:false,mergedIntoQuestionId:parent.id,exclusionReason:'小数被误切为题号；完整内容已按原卷合回母题',excludedAt:at,reviewed:false,imageReviewed:false};
    changes.push({collection:'questions',id:next.id,value:next},{collection:'questions',id:retired.id,value:retired});
    changes.push({collection:'questionAliases',id:old.id,value:{id:old.id,targetId:parent.id,kind:'extraction_fragment',at,reason:'source_verified_decimal_fragment',sourceFileId:file.id}});
    changes.push({collection:'auditEvents',id:`repair_${recordDigest([version,old.id]).slice(0,28)}`,value:{id:`repair_${recordDigest([version,old.id]).slice(0,28)}`,entityType:'question_extraction',entityId:parent.id,status:'machine_repaired',reviewer:'local_extraction_repair',at,payload:{version,fragmentId:old.id,sourceFileId:file.id,originalAssetId:candidate.originalAssetId,pageNo:candidate.pageNo,bbox:candidate.bbox,printedLine:candidate.printedLine,teacherReviewGranted:false}}});
    repaired.push({parentId:parent.id,questionNo:parent.questionNo,fragmentId:old.id,sourceFileId:file.id});
    parents.add(parent.id);fileIds.add(file.id);
  }
  // The former importer keyed records only by question number. A decimal
  // such as 1.1m could overwrite the genuine first question. Restore that
  // original under a new stable ID while the historical fragment ID remains
  // an alias to its actual parent.
  for(const fileId of fileIds) {
    const file=files.get(fileId),parsed=parsedByFile.get(fileId).questions;
    const used=new Set(engine.questions.filter(q=>q.sourceFileId===fileId&&!q.excluded&&!fragments.has(q.id)).map(q=>q.questionNo));
    const overwritten=new Set(audit.candidates.filter(c=>c.sourceFileId===fileId&&Number(c.fragmentNo)>0).map(c=>c.fragmentNo));
    for(const number of overwritten) {
      if(used.has(number))continue;
      const matches=parsed.filter(q=>q.questionNo===number);if(!matches.length)continue;
      if(matches.length!==1)throw new Error(`Ambiguous original question ${fileId}/${number}`);
      const q=matches[0],id=`q_recovered_${recordDigest([fileId,number,version]).slice(0,24)}`;
      const prior=questions.get(id);if(prior){if(prior.recoveredBy===version)continue;throw new Error('Recovered question ID collision');}
      const knowledge=/声|音色|音调/.test(q.stem)?'音调、响度、音色辨别':/可再生/.test(q.stem)?'可再生能源与不可再生能源辨别':/干冰/.test(q.stem)?'物态变化及吸放热判断':'物理学家与物理单位';
      const value={id,canonicalExamId:file.canonicalExamId,sourceFileId:file.id,sourceLayer:file.sourceLayer,countedInFrequency:file.sourceLayer==='A',year:file.year,region:file.region,examType:file.examType,questionNo:q.questionNo,pageNo:q.pageNo,score:Number(q.score)>0?Number(q.score):null,type:q.type,stem:q.stem,options:clone(q.options||[]),dataTables:[],answer:q.answer||'',sourceExplanation:'',aiExplanation:'',teacherExplanation:'',mainPoint:knowledge,secondaryPoints:[],abilities:['概念辨析与证据推理'],physicalModel:knowledge,method:'条件辨析',confusedConcepts:[],traps:[],structuralSignals:[],estimatedDifficulty:null,imageAssets:[],sourceSpans:clone(q.sourceSpans),answerSpans:[],parts:[],imageReviewRequired:Boolean(q.imageReviewRequired),imageReviewed:false,originalExtraction:clone(q),reviewVersions:[],aiCandidates:[],reviewed:false,reviewedAt:'',reviewedBy:'',createdAt:at,batchImported:true,recoveredBy:version,studentReadiness:{version,status:'teacher_only',missing:['original_crops','teacher_review'],evaluatedAt:at}};
      changes.push({collection:'questions',id,value});restored.push({id,sourceFileId:fileId,questionNo:number,pageNo:q.pageNo});
      const eventId=`repair_${recordDigest([version,id]).slice(0,28)}`;
      changes.push({collection:'auditEvents',id:eventId,value:{id:eventId,entityType:'question_extraction',entityId:id,status:'machine_recovered',reviewer:'local_extraction_repair',at,payload:{version,sourceFileId:fileId,originalAssetId:file.originalAsset.id,questionNo:number,pageNo:q.pageNo,teacherReviewGranted:false}}});
    }
    const exam=engine.canonicalExams.find(e=>e.id===file.canonicalExamId);
    if(exam)changes.push({collection:'canonicalExams',id:exam.id,value:{...clone(exam),complete:false,completenessConfirmed:false}});
  }
  return {version,changes,repaired,restored,skipped,activeQuestionCount:engine.questions.filter(q=>!q.excluded).length-repaired.length+restored.length};
}

async function main() {
  const args=process.argv.slice(2),argument=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
  const dataDir=resolve(argument('--data-dir',join(root,'data/physics-exam')));
  const auditPath=resolve(argument('--audit',join(root,'tmp/physics-crop-audit/decimal-fragments.json')));
  const audit=JSON.parse(readFileSync(auditPath,'utf8'));
  const store=new EngineStore(dataDir);
  try {
    const {engine,revision}=store.getEngine(),parsedByFile=new Map();
    for(const id of new Set(audit.candidates.map(c=>c.sourceFileId))) {
      const file=engine.files.find(f=>f.id===id);if(!file)throw new Error(`Source missing ${id}`);
      const python=process.env.EXAM_IMPORT_PYTHON||'python3';
      const result=spawnSync(python,[join(root,'scripts/extract-physics-document.py'),join(dataDir,'exam-assets',`${file.originalAsset.id}.pdf`)],{encoding:'utf8',maxBuffer:24*1024*1024});
      if(result.status!==0)throw new Error(`Original parse failed ${id}: ${result.stderr}`);
      parsedByFile.set(id,JSON.parse(result.stdout));
    }
    const plan=planDecimalRepairs(engine,audit,parsedByFile);
    const {changes,...summary}=plan;
    if(args.includes('--apply')&&changes.length) {
      const requestId=`${version}:${randomUUID()}`;
      const backup=await store.backup({baseRevision:revision,requestId:`before:${requestId}`});
      summary.backupId=backup.id;
      summary.commit=store.commit({baseRevision:revision,requestId,changes,meta:{action:version,auditPath,repaired:plan.repaired.length,restored:plan.restored.length,backupId:backup.id}});
    }
    console.log(JSON.stringify({mode:args.includes('--apply')?'apply':'dry-run',baseRevision:revision,...summary},null,2));
  } finally {store.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
