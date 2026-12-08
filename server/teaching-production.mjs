import {DatabaseSync} from 'node:sqlite';
import {constants,createReadStream,createWriteStream,mkdirSync,statSync} from 'node:fs';
import {access,copyFile,link,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,rmdir,stat,statfs,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {basename,dirname,extname,join,resolve,sep} from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {homedir} from 'node:os';
import {AppError} from './store.mjs';
import {scheduledTopic} from '../shared/production-curriculum.mjs';
import {readBody,sendJson} from './routes.mjs';
import {attachFirstFrameCover,parseTimedText,probeSpeech,probeVideo,renderClip,repairOpeningBlackFrame,runTool,selectTeachingClips,transcribeWindow} from './production-media.mjs';
import {applyPhysicsFrame} from './physics-frame.mjs';
import {makeKnowledgeCards,planKnowledgeWindows,renderKnowledgeCardSlides} from './video-knowledge-cards.mjs';
import {DeepSeekLesson} from './deepseek-lesson.mjs';
import {IMAGE_LAYOUT_VERSION, PROMPT_VERSION} from './lesson-prompts.mjs';
import {classroomArchiveFolder,composeFeedback,composeParentFeedback,composeGroupFeedback,composePracticeSheet,coverCardData,createImageRenderer,createLessonReportRenderer,extractSpeechFacts,formatTitlesText,hasPrivateContent,hash,lessonLabel,momentsCardData,normalizeMeta,promoData,publishLessonFiles,safeFolder,safeName,sourceArchiveFolder,videoArchiveFolder,saveClassroomDeliverables,saveFeedbackPair,saveLearningFeedback,saveReviewImage,sheetData,text,today,validateFacts,extractTeachingFacts,extractLocalFacts,validateFeedbackEdit,verifyPng,withoutLessonNumber} from './production-feedback.mjs';

const SIZE_LIMIT=20*1024**3;
const WINDOW_SECONDS=480;
const CLIP_PLAN_VERSION='question-types-v1';
const WHOLE_VIDEO_PLAN_VERSION='whole-video-cards-v1';
const FEEDBACK_IMAGE_VERSION=IMAGE_LAYOUT_VERSION;
const RECORDING_FEEDBACK_VERSION=2;
const FEEDBACK_DOWNLOADS={
  report:['docxPath','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  review:['pngPath','image/png'],
  copy:['txtPath','text/plain; charset=utf-8'],
  moments:['momentsImagePath','image/png'],
  cover:['coverImagePath','image/png'],
  titles:['titlesPath','text/plain; charset=utf-8'],
  parent:['parentPath','text/plain; charset=utf-8'],
  group:['groupPath','text/plain; charset=utf-8'],
  quiz:['practicePath','text/plain; charset=utf-8'],
  poster:['promoPath','image/png']
};
const now=()=>new Date().toISOString();
const stamp=()=>Date.now();
const localDate=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
const dateFromRecordingName=name=>{
  const source=String(name||'');
  const match=source.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日/)||
    source.match(/(?:^|\D)(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})(?:\D|$)/);
  if(!match)return '';
  const value=`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
  const date=new Date(value+'T00:00:00.000Z');
  return Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==value?'':value;
};
const recordingDate=record=>{
  const fromName=dateFromRecordingName(record.name);
  if(fromName)return fromName;
  return record.meta?.date||localDate(record.created||record.updated||Date.now());
};
const classroomRecordingLabel=name=>{
  const stem=basename(String(name||'课堂录音')).replace(/\.[^.]+$/u,'');
  const withoutDate=stem.replace(/20\d{2}年\d{1,2}月\d{1,2}日/u,'').replace(/20\d{2}[-_.]\d{1,2}[-_.]\d{1,2}/u,'').replace(/^[-_\s]+|[-_\s]+$/gu,'');
  const named=withoutDate.match(/(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})点(\d{1,2})分/u);
  const clock=withoutDate.match(/(?:^|\D)(\d{1,2})[_:：-](\d{2})(?:[_:：-]\d{2})?(?:\D|$)/u);
  if(!named&&!clock)return withoutDate||'课堂录音';
  const hour=Number(named?.[2]||clock?.[1]||0),minute=String(named?.[3]||clock?.[2]||'00').padStart(2,'0');
  const period=named?.[1]|| (hour<5?'凌晨':hour<12?'上午':hour===12?'中午':hour<18?'下午':'晚上');
  return period+hour+'点'+minute+'分';
};
const analysisCacheKey=(record,recording=null,cues=null)=>{
  const transcriptHash=cues?hash(JSON.stringify(cues)).slice(0,16):'';
  return ['deepseek-classroom-v2',PROMPT_VERSION,IMAGE_LAYOUT_VERSION,recording?.sourceHash||record.recordingId||record.id,transcriptHash,recording?recordingDate(recording):(record.meta?.date||''),record.meta?.grade||'',record.analysisAttempt||''].join(':');
};
const gradeLabel=value=>({'初一':'七年级','初二':'八年级','初三':'九年级'})[value] || value || '';
const isId=value=>/^[0-9a-f-]{36}$/.test(value);
const errorMessage=error=>{
  const disk={EACCES:'没有写入权限',EPERM:'没有写入权限',ENOSPC:'磁盘空间不足',EROFS:'目录是只读的',ENOENT:'文件或目录已移动',ENOTDIR:'目标目录位置存在同名文件'};
  return disk[error.code] || error.message || '处理失败，请重试';
};

async function body(req) {
  const source=await readBody(req,2*1024**2);
  try {return JSON.parse(source.toString('utf8') || '{}');}
  catch {throw new AppError('请求格式无效');}
}

async function mediaResponse(req,res,file,mime,downloadName='') {
  const info=await stat(file).catch(()=>{throw new AppError('文件已移动或不再可用',404);});
  const headers={'Content-Type':mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
  if(downloadName)headers['Content-Disposition']="attachment; filename*=UTF-8''"+
    encodeURIComponent(downloadName).replace(/[!'()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
  let start=0,end=info.size-1,status=200;
  if(req.headers.range){
    const range=String(req.headers.range).match(/^bytes=(\d*)-(\d*)$/);
    if(range&&(range[1]||range[2])){
      start=range[1]?Number(range[1]):Math.max(0,info.size-Number(range[2]));
      end=range[1]&&range[2]?Math.min(end,Number(range[2])):end;
    }
    if(!range||!(range[1]||range[2])||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=info.size){
      res.writeHead(416,{'Content-Range':'bytes */'+info.size});res.end();return;
    }
    status=206;headers['Content-Range']=`bytes ${start}-${end}/${info.size}`;
  }
  headers['Content-Length']=Math.max(0,end-start+1);
  res.writeHead(status,headers);
  if(req.method==='HEAD'||!info.size)res.end();
  else await pipeline(createReadStream(file,{start,end}),res).catch(()=>{});
}

export class TeachingProduction {
  constructor(program,store,engine,env,chatcut,{lessonAI}={}) {
    this.store=store;
    this.engine=engine;
    this.chatcut=chatcut;
    this.program=program;
    this.model=env.AI_MODEL || 'gpt-5.6-luna';
    this.localEvidence=env.AI_PROVIDER==='ollama';
    this.dir=join(store.data,'teaching-production');
    this.sources=join(this.dir,'sources');
    this.outputs=join(this.dir,'clips');
    this.desktop=resolve(env.PANEL_FEEDBACK_DIR || join(homedir(),'Desktop','教育反馈'));
    this.lessonAI=lessonAI || new DeepSeekLesson({
      keyPath:env.PANEL_DEEPSEEK_KEY_FILE || join(homedir(),'Library','Application Support','Zhang Physics Workbench','deepseek-api-key'),
      envKey:env.DEEPSEEK_API_KEY
    });
    const [deliveryId,deliveryFolder]=String(env.PANEL_FEEDBACK_DESKTOP_COPY || '').split('|');
    if(isId(deliveryId)&&deliveryFolder&&safeName(deliveryFolder)===deliveryFolder){
      this.desktopDelivery={id:deliveryId,folder:deliveryFolder};
    }
    this.whisperModel=env.PANEL_WHISPER_MODEL || join(homedir(),'.cache','whisper','ggml-large-v3-turbo.bin');
    const python=env.PANEL_PRODUCTION_PYTHON || join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','bin','python3');
    this.renderImage=createImageRenderer(program,python);
    this.renderReport=createLessonReportRenderer(program,python);
    for(const dir of [this.dir,this.sources,this.outputs])mkdirSync(dir,{recursive:true,mode:0o700});
    this.db=new DatabaseSync(join(this.dir,'production.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, updated TEXT NOT NULL, body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_kind ON records(kind,updated); CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.writing=new Map();
    this.archiveFolderPromises=new Map();
    this.videoQueue=Promise.resolve();
    this.lessonQueue=Promise.resolve();
    this.stopping=false;
    if (env.PANEL_RECOVERY_READ_ONLY === '1') return;
    for(const job of this.all('recording',-1)){
      if(['queued','running'].includes(job.status))this.queueVideo(job.id);
      else if(job.status==='uploading'&&!job.sourceHash){
        if(job.uploadTemp)job.partialPaths=[...new Set([...(job.partialPaths||[]),job.uploadTemp])];
        delete job.uploadTemp;job.status=job.partialPaths?.length?'failed':'draft';
        job.stage=job.partialPaths?.length?'上传中断，已保留收到的文件片段':'等待重新选择原文件';
        if(job.partialPaths?.length)job.error='上次上传中断，记录和已收到的文件片段均已保留；重新选择同一文件可继续。';
        this.put(job);
      }
    }
    for(const draft of this.all('moments',-1)){
      if(['generating','saving'].includes(draft.status)){
        if(draft.reviewOnly){
          this.runMoments(draft,draft.failedAction || (draft.facts?'save':'generate'));
          continue;
        }
        draft.status='failed';draft.error='上次处理被中断，按「重试」继续';this.put(draft);
      }
    }
    for(const job of this.all('recording',-1))if(job.autoFeedback&&!job.feedbackId&&job.sourceHash&&job.elapsed?.transcript!=null&&this.cache(this.transcriptKey(job))?.length)this.queueSpeechReview(job);
    for(const job of this.all('recording',-1)){
      const age=Date.now()-Date.parse(job.created||'');
      if(job.sourceHash&&Number.isFinite(age)&&age>=0&&age<3*24*60*60*1000){
        this.archiveRecordingSource(job).then(async()=>{
          if(job.elapsed?.transcript!=null&&this.cache(this.transcriptKey(job))?.length&&!job.transcriptSaved)
            await this.saveTranscriptForReveal(job);
        }).catch(error=>{job.archiveError=errorMessage(error);this.put(job);});
      }
    }
  }

  close(){
    this.stopping=true;
    this.db.close();
  }

  all(kind,max=75){return this.db.prepare('SELECT body FROM records WHERE kind=? ORDER BY updated DESC LIMIT ?').all(kind,max).map(row=>JSON.parse(row.body));}
  get(id,kind){
    const row=isId(id)?this.db.prepare('SELECT kind,body FROM records WHERE id=?').get(id):null;
    if(!row||row.kind!==kind)throw new AppError('记录不存在',404);
    return JSON.parse(row.body);
  }
  put(record){
    record.updated=now();
    this.db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,body=excluded.body')
      .run(record.id,record.kind,record.updated,JSON.stringify(record));
    return record;
  }
  cache(key){const row=this.db.prepare('SELECT value FROM cache WHERE key=?').get(key);return row?JSON.parse(row.value):null;}
  remember(key,value){this.db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?)').run(key,JSON.stringify(value));}

  findCompletedVideo(inputKey,excludeId=''){
    if(!inputKey)return null;
    for(const record of this.all('recording',-1)){
      if(record.id===excludeId||record.inputKey!==inputKey||record.status!=='done')continue;
      for(const clip of record.clips||[]){
        if(clip.status!=='done'||!clip.version?.name)continue;
        try{
          const file=this.clipPath(record.reusedFrom||record.id,clip.version.name);
          if(statSync(file).isFile()&&statSync(file).size>0)return {record,clip};
        }catch{}
      }
    }
    return null;
  }

  discardAnalysisAttempt(record){
    if(record.analysisCacheKey)this.db.prepare('DELETE FROM cache WHERE key=?').run(record.analysisCacheKey);
    if(record.analysisAttempt){
      this.db.prepare('DELETE FROM cache WHERE key=?').run('deepseek-classroom-v1:'+record.id+':'+record.analysisAttempt);
      this.db.prepare('DELETE FROM cache WHERE key LIKE ?').run('%:'+record.analysisAttempt);
      delete record.analysisAttempt;
    }
    delete record.analysisCacheKey;
  }

  lessons(){
    const {state}=this.store.get();
    const plans=Object.values(state.sessions).map(s=>{
      const l=s.lesson, grade=gradeLabel(state.grades.find(g=>g.id===l.gradeId)?.name);
      const gate=state.courses[[l.gradeId,l.year,l.term].map(x=>encodeURIComponent(String(x || ''))).join('|')]?.plan;
      const specificTitle=/^\d{4}.*第\d+次课$/.test(l.title || '')?'':l.title;
      const topic=l.topic || specificTitle || (gate?.locked ? gate.lessons?.[Number(l.lessonNo)-1]?.title : '') || scheduledTopic({...l,grade});
      const base={sessionId:s.id,date:l.date || l.lessonDate || '',grade,lessonNo:String(l.lessonNo || ''),topic};
      // Material reuse is restricted to the confirmed answer snapshot rather than
      // class score, feedback, or student submissions.
      const verified=s.confirmations?.knowledge?.snapshot;
      const questions=verified && Object.entries(verified).filter(([,value])=>value && typeof value==='object').map(([number,x])=>{
        const description=[x.question,x.stem,x.topic,x.knowledge,x.answer,x.analysis,x.explanation].filter(v=>typeof v==='string' && v.trim());
        return description.length?'第'+number+'题 '+description.join('。'):'';
      }).filter(Boolean);
      return {...base,label:[grade,l.year+l.term,lessonLabel(base),topic].filter(Boolean).join(' · '),
        material:questions?.join('\n') || ''};
    });
    return plans;
  }
  meta(input){
    const selected=this.lessons().find(l=>l.sessionId===input?.sessionId);
    const source={...selected};
    for(const key of ['date','grade','lessonNo','topic'])if(input && Object.hasOwn(input,key))source[key]=input[key];
    source.sessionId=selected?.sessionId || '';
    return normalizeMeta(source);
  }
  source(record){return join(this.sources,record.sourceHash+'.media');}
  clipPath(folder,name){return join(this.outputs,folder,name);}
  classroomFolderLabel(record,meta=record.meta||{}, {preferExisting=true}={}){
    if(preferExisting){
      const dateRoot=resolve(this.desktop,'课堂反馈',recordingDate(record));
      for(const path of [record.archiveFolderOverride,record.archiveFolder]){
        if(typeof path!=='string')continue;
        const actual=resolve(path),tail=actual.startsWith(dateRoot+sep)?actual.slice(dateRoot.length+1):'';
        if(tail&&!tail.includes(sep))return tail;
      }
    }
    const topic=meta.topic|| (record.feedbackId?this.get(record.feedbackId,'moments')?.facts?.topic:'') || '';
    const base=safeName([classroomRecordingLabel(record.name),topic].filter(Boolean).join('_'),'课堂录音');
    const date=recordingDate(record);
    const conflict=this.all('recording',-1).some(item=>{
      if(item.id===record.id||item.purpose!=='transcript'||recordingDate(item)!==date||
         !item.sourceHash||!record.sourceHash||item.sourceHash===record.sourceHash)return false;
      const otherTopic=item.meta?.topic||
        (item.feedbackId?this.get(item.feedbackId,'moments')?.facts?.topic:'')||'';
      const otherBase=safeName([classroomRecordingLabel(item.name),otherTopic].filter(Boolean).join('_'),'课堂录音');
      const itemTime=Date.parse(item.created||''),recordTime=Date.parse(record.created||'');
      return otherBase===base&&(itemTime<recordTime||itemTime===recordTime&&item.id.localeCompare(record.id)<0);
    });
    return conflict?safeName(base+'_'+record.id.slice(0,6),'课堂录音'):base;
  }
  async nameClassroomArchiveFromTopic(record,topic){
    if(record.purpose==='clips'||!record.sourceHash||!topic)return await this.archiveFolder(record);
    const oldPath=await this.archiveFolder(record);
    const label=this.classroomFolderLabel(record,{...record.meta,topic},{preferExisting:false});
    const newPath=resolve(this.desktop,'课堂反馈',recordingDate(record),label);
    if(resolve(oldPath)===newPath)return oldPath;
    const current=await realpath(oldPath).catch(()=>null),root=await realpath(this.desktop).catch(()=>resolve(this.desktop));
    if(!current||!current.startsWith(resolve(root,'课堂反馈',recordingDate(record))+sep))return oldPath;
    const target=await realpath(newPath).catch(()=>null);
    if(target)return oldPath;
    const replacePath=value=>{
      if(typeof value==='string')return value===current||value.startsWith(current+sep)?newPath+value.slice(current.length):value;
      if(Array.isArray(value))return value.map(replacePath);
      if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,replacePath(item)]));
      return value;
    };
    this.db.exec('BEGIN IMMEDIATE');
    try{
      await rename(current,newPath);
      for(const kind of ['recording','moments'])for(const row of this.all(kind,-1)){
        if(JSON.stringify(row).includes(current))this.put(replacePath(row));
      }
      this.db.exec('COMMIT');
      Object.assign(record,replacePath(record));
      this.archiveFolderPromises.delete(`${recordingDate(record)}:${record.sourceHash}`);
      return newPath;
    }catch(error){
      this.db.exec('ROLLBACK');
      await rename(newPath,current).catch(()=>{});
      throw error;
    }
  }
  async archiveFolder(record){
    const date=recordingDate(record);
    if(record.purpose!=='clips')return classroomArchiveFolder(this.desktop,date,this.classroomFolderLabel(record));
    if(record.archiveFolderOverride){
      const expected=await videoArchiveFolder(this.desktop,date,record.meta?.topic||'录课素材');
      if(resolve(record.archiveFolderOverride)!==resolve(expected))throw new AppError('录课归档目录与主题不一致',409);
      return expected;
    }
    if(record.sourceHash){
      const key=`${date}:${record.sourceHash}`;
      let pending=this.archiveFolderPromises.get(key);
      if(!pending){
        pending=this.resolveArchiveFolder(record,date);
        this.archiveFolderPromises.set(key,pending);
        pending.catch(()=>{if(this.archiveFolderPromises.get(key)===pending)this.archiveFolderPromises.delete(key);});
      }
      return pending;
    }
    return this.resolveArchiveFolder(record,date);
  }
  async resolveArchiveFolder(record,date){
    const peers=record.sourceHash?this.all('recording',-1).filter(item=>item.sourceHash===record.sourceHash&&recordingDate(item)===date):[record];
    const peerIds=new Set(peers.map(item=>item.id));
    const candidates=new Set(),root=await realpath(this.desktop).catch(()=>resolve(this.desktop));
    const category=record.purpose==='clips'?'视频':'课堂反馈';
    const savedPathKeys=['archiveSourcePath','docxPath','pngPath','txtPath','parentPath','groupPath','practicePath','promoPath','momentsImagePath','coverImagePath','titlesPath'];
    const archiveCandidate=value=>{
      if(typeof value!=='string')return null;
      const actual=resolve(value);
      if(!actual.startsWith(root+sep))return null;
      const parts=actual.slice(root.length+1).split(sep);
      if(parts[0]===category&&parts[1]===date&&parts.length>=3)
        return join(root,category,date,parts[2]);
      if(parts[0]===date&&parts.length>=2){
        if(parts[1]==='课堂录音'&&parts.length>=3)return join(root,'课堂反馈',date,parts[2]);
        if(parts[1]==='视频剪辑'&&parts.length>=3)return join(root,'视频',date,parts[2]);
        if(category==='课堂反馈')return join(root,'课堂反馈',date,parts[1]);
      }
      return null;
    };
    for(const peer of peers){
      for(const path of [peer.archiveFolder,peer.archiveFolderOverride,peer.archiveSourcePath]){
        const candidate=archiveCandidate(path);if(candidate)candidates.add(candidate);
      }
      const feedback=peer.feedbackId?this.get(peer.feedbackId,'moments'):null;
      for(const version of feedback?.versions||[]){
        for(const path of [version.dir,version.deliveryDir]){
          const candidate=archiveCandidate(path);if(candidate)candidates.add(candidate);
        }
        for(const key of savedPathKeys){
          const path=version[key];
          const candidate=archiveCandidate(path);if(candidate)candidates.add(candidate);
        }
      }
    }
    const scored=[];
    for(const candidate of candidates){
      const actual=await realpath(candidate).catch(()=>null);
      if(!actual||!actual.startsWith(root+sep))continue;
      const parts=actual.slice(root.length+1).split(sep);
      if(parts.length!==3||parts[0]!==category||parts[1]!==date)continue;
      let count=0,pending=[actual];
      while(pending.length){
        const folder=pending.pop(),entries=await readdir(folder,{withFileTypes:true}).catch(()=>[]);
        for(const entry of entries){
          if(entry.isFile())count++;
          else if(entry.isDirectory())pending.push(join(folder,entry.name));
        }
      }
      scored.push({path:actual,count});
    }
    scored.sort((a,b)=>b.count-a.count||a.path.localeCompare(b.path));
    if(scored[0]?.count>0)return scored[0].path;
    const moments=this.all('moments',-1).filter(item=>peerIds.has(item.recordingId));
    const topics=[];
    for(const peer of peers){
      if(peer.meta?.topic)topics.push({value:peer.meta.topic,priority:1});
      const feedback=moments.find(item=>item.id===peer.feedbackId)||moments.find(item=>item.recordingId===peer.id);
      if(feedback?.facts?.topic)topics.push({value:feedback.facts.topic,priority:2});
    }
    const topic=topics.sort((a,b)=>b.priority-a.priority||b.value.length-a.value.length)[0]?.value||basename(record.name).replace(/\.[^.]+$/,'');
    const feedback=record.feedbackId?this.get(record.feedbackId,'moments'):null;
    return record.purpose==='clips'
      ?videoArchiveFolder(this.desktop,date,topic)
      :classroomArchiveFolder(this.desktop,date,this.classroomFolderLabel(record));
  }

  async moveRecordingArchiveToFinalFolder(recording){
    const target=await this.archiveFolder(recording);
    await this.moveRecordingFilesTo(recording,target);
  }

  async moveRecordingFilesTo(recording,target){
    if(!recording.archiveSourcePath)return;
    const source=recording.archiveSourcePath;
    if(resolve(dirname(source))===resolve(target))return;
    const sourceDir=dirname(source);
    await mkdir(target,{recursive:true});
    for(const name of await readdir(sourceDir).catch(()=>[])){
      if(name!==basename(source)&&!name.includes('_转写_'))continue;
      const from=join(sourceDir,name),to=join(target,name);
      const existing=await readFile(to).catch(()=>null),incoming=await readFile(from).catch(()=>null);
      if(existing&&incoming&&hash(existing)===hash(incoming)){await rm(from,{force:true});continue;}
      if(existing)continue;
      try{await rename(from,to);}catch(error){if(error.code!=='ENOENT')throw error;}
    }
    recording.archiveSourcePath=join(target,basename(source));
    recording.archiveFolder=target;
    this.put(recording);
    await rmdir(sourceDir).catch(()=>{});
  }

  async archiveRecordingSource(record){
    const folder=await this.archiveFolder(record);
    const originalDir=folder;
    if(record.sourceHash){
      const source=this.source(record),base=safeName(basename(record.name),'课堂素材');
      const ext=extname(base),stem=base.slice(0,base.length-ext.length);
      let archived=false;
      for(let version=1;version<=100;version++){
        const suffix=version===1?'':'_'+record.id.slice(0,8)+(version===2?'':'_v'+(version-1));
        const destination=join(originalDir,stem+suffix+ext);
        try{await copyFile(source,destination,constants.COPYFILE_EXCL);}
        catch(error){
          if(error.code!=='EEXIST')throw error;
          const existing=await readFile(destination).catch(()=>null);
          if(!existing||hash(existing)!==record.sourceHash)continue;
        }
        const copied=await readFile(destination).catch(()=>null);
        if(!copied||hash(copied)!==record.sourceHash){await rm(destination,{force:true});throw new AppError('原始素材归档校验失败；上传记录仍保留');}
        record.archiveSourcePath=destination;archived=true;break;
      }
      if(!archived)throw new AppError('无法在本课文件夹保存原始素材');
    }
    for(let i=0;i<(record.partialPaths||[]).length;i++){
      const source=record.partialPaths[i],destination=join(originalDir,safeName(basename(record.name),'课堂素材')+'.上传片段'+(i?'_'+(i+1):''));
      await copyFile(source,destination,constants.COPYFILE_EXCL).catch(async error=>{
        if(error.code!=='EEXIST')throw error;
        const [a,b]=await Promise.all([readFile(source),readFile(destination).catch(()=>null)]);
        if(!b||!b.equals(a))throw new AppError('同名上传片段已有不同内容');
      });
      record.partialArchivePaths=[...new Set([...(record.partialArchivePaths||[]),destination])];
    }
    record.archiveFolder=folder;delete record.archiveError;this.put(record);
    return folder;
  }
  async clearPartialUploads(record){
    for(const path of record.partialPaths||[])await rm(dirname(path),{recursive:true,force:true});
    for(const path of record.partialArchivePaths||[])await rm(path,{force:true});
    delete record.partialPaths;delete record.partialPath;delete record.partialArchivePaths;delete record.uploadTemp;delete record.uploadedBytes;
  }
  present(record){
    if(record.kind==='recording'){
      const {subtitles,geometry,sourceHash,windowIndex,archivedClips,partialPaths,partialPath,partialArchivePaths,uploadTemp,archiveFolder,archiveSourcePath,transcriptSaved,...rest}=record;
      const equivalent=record.status==='failed'?this.findCompletedVideo(record.inputKey,record.id):null;
      const ownerId=record.reusedFrom||record.id;
      const clips=(rest.clips || []).map(c=>{
        if(!c.version)return {...c,version:null};
        const path=this.clipPath(ownerId,c.version.name);
        let sizeBytes=c.version.sizeBytes;
        if(!sizeBytes)try{sizeBytes=statSync(path).size;}catch{}
        return {...c,outputRecordId:ownerId,version:{...c.version,path,sizeBytes,sourceSizeBytes:c.version.sourceSizeBytes||record.size,
          fileUrl:'/api/teaching-production/recordings/'+ownerId+'/clips/'+encodeURIComponent(c.id)+'/file'}};
      });
      const equivalentDone=equivalent?{
        id:equivalent.record.id,name:equivalent.record.name,clipId:equivalent.clip.id,title:equivalent.clip.title,
        version:{...equivalent.clip.version,path:this.clipPath(equivalent.record.reusedFrom||equivalent.record.id,equivalent.clip.version.name),
          fileUrl:'/api/teaching-production/recordings/'+equivalent.record.id+'/clips/'+encodeURIComponent(equivalent.clip.id)+'/file'},
        outputFolderPath:equivalent.record.archiveFolder||join(this.clipPath(equivalent.record.reusedFrom||equivalent.record.id,''))
      }:null;
      return {...rest,clips,hasSource:!!sourceHash,hasTranscriptFile:!!transcriptSaved,uploadProgress:record.uploadedBytes||0,videoDuration:geometry?.duration,
        archiveFolderPath:archiveFolder||null,workingFolderPath:this.clipPath(ownerId,''),outputFolderPath:archiveFolder||equivalentDone?.outputFolderPath||this.clipPath(ownerId,''),
        equivalentDone};
    }
    return record;
  }
  lists(kind){
    const rows=this.all(kind,-1);
    return rows.map(r=>{
      if(kind==='recording'){
        const ownerId=r.reusedFrom||r.id,outputs=[];
        if(r.status==='done')for(const clip of r.clips||[]){
          if(!clip.version)continue;
          const outputPath=this.clipPath(ownerId,clip.version.name);
          let sizeBytes=Number(clip.version.sizeBytes||0);
          try{sizeBytes=statSync(outputPath).size;}catch{continue;}
          const sourceDuration=Number(r.geometry?.duration||0);
          const sourceStart=Number(clip.version.start??clip.start);
          const sourceEnd=Number(clip.version.end??clip.end);
          const wholeVideo=sourceDuration>0&&Number.isFinite(sourceStart)&&Number.isFinite(sourceEnd)&&
            sourceStart<=0.05&&sourceEnd>=sourceDuration-0.05;
          outputs.push({
            name:wholeVideo?(clip.title||r.meta?.topic||basename(r.name).replace(/\.(mp4|mov)$/i,'')):
              (((r.clips||[]).length>1?clip.title:'')||r.meta?.topic||basename(r.name).replace(/\.(mp4|mov)$/i,'')),
            fileUrl:'/api/teaching-production/recordings/'+ownerId+'/clips/'+encodeURIComponent(clip.id)+'/file',
            recordId:ownerId,clipId:clip.id,sourceKey:r.sourceHash||r.id,wholeVideo,
            sourceDuration,duration:Number(clip.version.duration||r.geometry?.duration||0),sizeBytes
          });
        }
        return {id:r.id,name:r.name,topic:r.meta?.topic||(r.feedbackId?this.get(r.feedbackId,'moments')?.facts?.topic:'')||'',purpose:r.purpose,clipPlan:r.clipPlan,status:r.status,stage:r.stage,updated:r.updated,
          created:r.created,archiveDate:recordingDate(r),hasSource:!!r.sourceHash,hasTranscriptFile:!!r.transcriptSaved,
          hasEquivalentDone:r.status==='failed'&&!!this.findCompletedVideo(r.inputKey,r.id),error:r.error||'',archiveError:r.archiveError||'',meta:r.meta,outputs};
      }
      return {id:r.id,name:r.meta.topic||r.facts?.topic||(r.bundle?'学习反馈':r.reviewOnly?'课堂复习图':'朋友圈草稿'),
        bundle:!!r.bundle,reviewOnly:!!r.reviewOnly,status:r.status,updated:r.updated};
    });
  }

  newRecording(input){
    const name=basename(text(input.name,230));
    const classroom=input.classroom===true;
    if(classroom&&/\.(mp4|mov)$/i.test(name))throw new AppError('「本节课」只接收课堂录音；录课视频请进入「录课」模块',415);
    const purpose=classroom?'transcript':input.purpose==='transcript'?'transcript':'clips';
    const created=now();
    const fileTopic=basename(name).replace(/\.[^.]+$/u,'').replace(/[\s_]+/gu,' ').trim();
    const suppliedMeta=input.meta&&typeof input.meta==='object'?input.meta:{};
    const meta=classroom?normalizeMeta({date:dateFromRecordingName(name)||localDate(created)}):
      this.meta({...suppliedMeta,topic:suppliedMeta.topic||fileTopic});
    const allowed=purpose==='transcript'?/\.(mp4|mov|m4a|wav|mp3|webm|ogg)$/i:/\.(mp4|mov)$/i;
    if(!allowed.test(name))throw new AppError(purpose==='transcript'?'请选择 M4A、WAV、MP3、WebM 或 OGG 录音':'请选择 MP4 或 MOV 视频',415);
    if(!Number.isSafeInteger(input.size)||input.size<1||input.size>SIZE_LIMIT)throw new AppError(purpose==='transcript'?'录音需小于 20 GiB':'视频需小于 20 GiB',413);
    const subtitles=text(input.subtitles,1_500_001);
    if(subtitles.length>1_500_000)throw new AppError('字幕文件过大，请使用精简的时间码字幕',413);
    const autoFeedback=classroom||purpose==='transcript'&&input.autoFeedback===true;
    const renderer=purpose==='clips'&&input.renderer==='chatcut'?'chatcut':'ffmpeg';
    const template=renderer==='chatcut'?this.chatcut.validateChoice(input.template):null;
    return this.put({id:randomUUID(),kind:'recording',name,purpose,autoFeedback,
      ...(autoFeedback?{feedbackVersion:RECORDING_FEEDBACK_VERSION}:{}),...(classroom?{classroom:true}:{}),size:input.size,meta,status:'draft',
      ...(purpose==='clips'?{clipPlan:WHOLE_VIDEO_PLAN_VERSION}:{}),stage:'等待上传',clips:[],subtitles,renderer,template,created,elapsed:{}});
  }

  upload(req,record){
    if(record.sourceHash)return Promise.resolve(record);
    if(this.writing.has(record.id))throw new AppError('这一份视频正在上传',409);
    const op=this.receive(req,record);
    this.writing.set(record.id,op);
    return op.finally(()=>this.writing.delete(record.id));
  }
  async receive(req,record){
    req.setTimeout(60_000,()=>req.destroy());
    const disk=await statfs(this.sources,{bigint:true});
    if(disk.bavail*disk.bsize < BigInt(record.size)+1024n**3n)throw new AppError('磁盘空间不足，保留至少 1 GiB 的处理空间',507);
    if(Number(req.headers['content-length'])!==record.size)throw new AppError('视频上传大小与所选文件不一致',422);
    const temp=await mkdtemp(join(this.dir,'upload-')),file=join(temp,'uploaded');
    let preservePartial=false;
    let count=0;
    record.status='uploading';record.stage='上传到本机';record.uploadTemp=file;record.uploadedBytes=0;delete record.error;this.put(record);
    let lastCheckpoint=0;
    const digest=createHash('sha256');
    const service=this;
    const meter=new Transform({transform(chunk,encoding,cb){
      count+=chunk.length;
      if(count>record.size)cb(new AppError('上传超出声明大小',413));
      else {
        digest.update(chunk);
        if(count-lastCheckpoint>=8*1024*1024){lastCheckpoint=count;record.uploadedBytes=count;service.put(record);}
        cb(null,chunk);
      }
    }});
    try{
      await pipeline(req,meter,createWriteStream(file,{flags:'wx',mode:0o600}));
      if(count!==record.size)throw new AppError('上传中断，请重新选取同一个文件',422);
      const fingerprint=digest.digest('hex');
      const key=this.recordingInputKey(record,fingerprint);
      await link(file,join(this.sources,fingerprint+'.media')).catch(error=>{if(error.code!=='EEXIST')throw error;});
      record.sourceHash=fingerprint;record.inputKey=key;record.status='queued';record.stage='等待处理';
      delete record.uploadTemp;record.uploadedBytes=record.size;this.put(record);
      try{await this.archiveRecordingSource(record);}catch(error){record.archiveError=errorMessage(error);this.put(record);}
      const completed=this.findCompletedVideo(key,record.id);
      if(completed){
        this.db.prepare('DELETE FROM records WHERE id=? AND kind=?').run(record.id,'recording');
        return completed.record;
      }
      this.queueVideo(record.id);return record;
    }catch(error){
      const info=await stat(file).catch(()=>null);
      if(info?.size){
        preservePartial=true;record.partialPaths=[...new Set([...(record.partialPaths||[]),file])];record.partialPath=file;record.uploadedBytes=info.size;
      }
      delete record.uploadTemp;record.status='failed';record.stage=record.partialPath?'上传中断，已保留收到的文件片段':'上传失败，可重新选择原文件';record.error=errorMessage(error);this.put(record);
      if(preservePartial)this.archiveRecordingSource(record).catch(archiveError=>{record.archiveError=errorMessage(archiveError);this.put(record);});
      throw error;
    }finally{if(!preservePartial)await rm(temp,{recursive:true,force:true});}
  }

  recordingInputKey(record,fingerprint){
    const speech=record.purpose==='transcript';
    return hash(JSON.stringify({fingerprint,meta:record.meta,subtitles:record.subtitles,renderer:record.renderer,template:record.template,
      ...(speech?{purpose:'transcript'}:{clipPlan:record.clipPlan||CLIP_PLAN_VERSION}),...(record.autoFeedback?{autoFeedback:true}:{}),
      ...(record.feedbackVersion?{feedbackVersion:record.feedbackVersion}:{}),...(record.classroom?{classroom:true}:{})}));
  }

  recutByQuestionType(record){
    if(record.purpose==='transcript'||!record.sourceHash||!record.geometry)throw new AppError('这条记录没有可剪辑的原视频',422);
    if(this.writing.has('video:'+record.id))throw new AppError('请等当前导出结束后再重新分题',409);
    const inputKey=this.recordingInputKey(record,record.sourceHash);
    const existing=this.all('recording',-1).find(item=>item.inputKey===inputKey);
    if(existing)return existing;
    const nowTime=now();
    const next=this.put({id:randomUUID(),kind:'recording',purpose:'clips',name:record.name,size:record.size,meta:record.meta,
      subtitles:record.subtitles,renderer:record.renderer,template:record.template,sourceHash:record.sourceHash,inputKey,
      geometry:record.geometry,clipPlan:CLIP_PLAN_VERSION,clips:[],elapsed:{},stage:'等待处理',status:'queued',created:nowTime});
    this.queueVideo(next.id);
    return next;
  }

  rememberClipPlan(record){
    if(!record.segmentKey)return;
    this.remember(record.segmentKey,record.clips.map(({title,group,questionType,tested,start,end,intro,outro,reason})=>
      ({title,group,questionType,tested,start,end,intro,outro,reason:reason||''})));
  }

  queueVideo(id){
    if(this.writing.has('video:'+id))return;
    const promise=this.videoQueue.catch(()=>{}).then(()=>this.stopping?null:this.processVideo(id));
    this.writing.set('video:'+id,promise);
    this.videoQueue=promise.finally(()=>this.writing.delete('video:'+id));
    this.videoQueue.catch(()=>{});
  }

  transcriptKey(record){
    return 'asr-v2:'+record.sourceHash+':'+(record.subtitles?hash(record.subtitles):basename(this.whisperModel));
  }

  transcript(record){
    const rows=record.sourceHash && this.cache(this.transcriptKey(record));
    if(!rows?.length)throw new AppError('语音转写尚未完成，或没有识别到有效讲解',409);
    const chunks=[];
    let current=[];
    for(const row of rows){
      if(current.length&&row.start-current.at(-1).end>1.6){chunks.push(current);current=[];}
      current.push(row);
    }
    if(current.length)chunks.push(current);
    return {text:chunks.map(group=>group.map(r=>r.text).join('，').replace(/([。！？?!])，/g,'$1')).join('\n'),cues:rows,meta:record.meta};
  }

  async saveTranscriptForReveal(record){
    const transcript=this.transcript(record),archive=await this.archiveRecordingSource(record);
    const folder=archive;
    const stem=safeName(basename(record.name).replace(/\.[^.]+$/,'')+'_转写');
    const file=join(folder,stem+'_'+hash(transcript.text).slice(0,10)+'.txt');
    await writeFile(file,transcript.text,{flag:'wx',mode:0o600}).catch(error=>{
      if(error.code!=='EEXIST')throw error;
    });
    const saved=await readFile(file,'utf8');
    if(saved!==transcript.text||!saved.trim()||hash(saved)!==hash(transcript.text))throw new AppError('转写文本写入后校验失败；原始录音仍保留');
    record.transcriptSaved={hash:hash(saved),characters:saved.length,savedAt:now()};
    delete record.transcriptArchiveError;
    await this.clearPartialUploads(record);
    this.put(record);
    return {file,folder};
  }

  async processVideo(id){
    const record=this.get(id,'recording'),source=this.source(record);
    if(!record.sourceHash)return;
    const phase=(stage,step=0)=>{record.status='running';record.stage=stage;record.processing={step,steps:5,stage,percent:null};delete record.error;delete record.failureStage;this.put(record);};
    try{
      const speechOnly=record.purpose==='transcript';
      if(!record.geometry){
        phase(speechOnly?'读取音轨':'读取视频',0);
        const t=stamp();
        record.geometry=await (speechOnly?probeSpeech(source):probeVideo(source));
        record.elapsed.probe=stamp()-t;this.put(record);
      }
      const geometry=record.geometry;
      const asrKey=this.transcriptKey(record);
      let cues=this.cache(asrKey);
      if(!record.clips.length){
        phase('提取讲解',1);
        const t=stamp();
        const hit=!!cues;
        if(!cues&&record.subtitles){
          try {cues=parseTimedText(record.subtitles,geometry.duration);}
          catch(error){record.transcriptWarning=error.message+'，已采用本机转写';this.put(record);}
        }
        if(!cues){
          cues=[];
          const pieces=Math.ceil(geometry.duration/WINDOW_SECONDS);
          record.segmentProgress={done:0,total:pieces,completedSeconds:0,totalSeconds:geometry.duration};this.put(record);
          for(let i=0;i<pieces;i++){
            const start=i*WINDOW_SECONDS,key=asrKey+':part:'+i;
            let rows=this.cache(key);
            if(!rows){
              const overlap=i ? 2 : 0, from=start-overlap;
              rows=await transcribeWindow({source,start:from,duration:Math.min(WINDOW_SECONDS+overlap,geometry.duration-from),dir:this.dir,model:this.whisperModel});
              this.remember(key,rows);
            }
            for(let row of rows){
              const prior=cues.at(-1);
              if(prior&&row.start<prior.end-.1&&row.end<=prior.end+.4)continue;
              if(prior&&row.start<prior.end)row={...row,start:prior.end};
              if(row.end>row.start)cues.push(row);
            }
            record.segmentProgress={done:i+1,total:pieces,completedSeconds:Math.min(geometry.duration,start+Math.min(WINDOW_SECONDS,geometry.duration-start)),
              totalSeconds:geometry.duration,current:i+1};this.put(record);
          }
        }
        this.remember(asrKey,cues);
        record.elapsed.transcript=stamp()-t;record.transcriptCached=hit;
        if(cues.length)await this.saveTranscriptForReveal(record);
        if(speechOnly){
          if(!cues.length)throw new AppError('没有识别到有效语音，请检查录音音量后重试',422);
          record.status='done';record.stage='转写完成';this.put(record);
          if(record.autoFeedback)this.queueSpeechReview(record);
          return;
        }
        if(record.autoFeedback&&!record.feedbackId&&cues.length)this.queueSpeechReview(record);
        const wholeVideo=record.clipPlan===WHOLE_VIDEO_PLAN_VERSION;
        phase(wholeVideo?'整理本视频课堂图卡':'识别题型与考点',2);
        const t2=stamp();
        const planVersion=wholeVideo?WHOLE_VIDEO_PLAN_VERSION:CLIP_PLAN_VERSION;
        const segmentKey=planVersion+':'+asrKey+':'+hash(JSON.stringify(record.meta));
        record.clipPlan=planVersion;
        const prior=this.cache(segmentKey);
        const title=(record.meta.topic||basename(record.name).replace(/\.[^.]+$/u,'')).trim()||'课堂讲解';
        const ranges=prior || (wholeVideo?[{start:0,end:geometry.duration,title,intro:title,outro:'本课讲解回顾'}]:
          selectTeachingClips(cues,geometry.duration,(record.meta.topic || '').split(/[、，,；;、\s]/)));
        record.segmentKey=segmentKey;
        record.clips=ranges.map(range=>({...range,id:randomUUID(),status:range.reason?'review':'queued',internal:true,versions:[]}));
        this.rememberClipPlan(record);
        record.elapsed.segment=stamp()-t2;this.put(record);
      }
      phase('导出片段',2);
      for(const clip of record.clips){
        if(!['queued','running'].includes(clip.status))continue;
        clip.status='running';delete clip.error;this.put(record);
        try{await this.exportClip(record,clip);clip.status='done';}
        catch(error){clip.status=error.status===503&&record.renderer==='chatcut'?'waiting':'failed';clip.error=errorMessage(error);clip.failureStage=record.processing?.stage||record.stage||'视频导出';}
        this.put(record);
      }
      record.clips.sort((a,b)=>a.start-b.start);
      record.status=record.clips.some(c=>c.status==='waiting')?'waiting':record.clips.some(c=>c.status==='failed')?'failed':
        record.clips.some(c=>c.status==='review')?'review':'done';
      const clipFailure=record.clips.find(c=>c.status==='failed'&&c.error);
      if(clipFailure){record.error=clipFailure.error;record.failureStage=clipFailure.failureStage;}else{delete record.error;delete record.failureStage;}
      record.stage=record.status==='done'?'导出完成':record.status==='review'?'待确认片段':record.status==='waiting'?'等待 ChatCut 连接':'部分片段需要重试';
      if(record.status==='done')record.processing={step:5,steps:5,stage:'完成并已保存',percent:100};
      this.put(record);
    }catch(error){record.status='failed';record.failureStage=record.processing?.stage||record.stage||'视频处理';record.error=errorMessage(error);this.put(record);}
  }

  async exportClip(record,clip){
    const folder=this.clipPath(record.id,'');
    await mkdir(folder,{recursive:true,mode:0o700});
    const temporary=await mkdtemp(join(folder,'.render-'));
    const rendered=join(temporary,'rendered.mp4');
    const cardDir=join(temporary,'cards');
    const output=join(temporary,'output.mp4');
    const stem=[recordingDate(record),safeName(record.meta.grade,''),
      safeName(withoutLessonNumber(clip.title,{heading:true}),'讲题片段').slice(0,40)].filter(Boolean).join('_');
    const t=stamp();
    let lastProgressKey='';
    const setProgress=(stage,step,detail='',percent=null,fields={})=>{
      const next={stage,step,steps:5,detail,percent,...fields};
      const key=JSON.stringify(next);
      if(key===lastProgressKey)return;
      lastProgressKey=key;record.stage=stage;record.processing=next;this.put(record);
    };
    const ffmpegProgress=(stage,seconds,duration,step=3)=>{
      const percent=Math.max(0,Math.min(100,Math.floor(seconds/Math.max(1,duration)*100)));
      const currentSeconds=Math.floor(Math.min(seconds,duration));
      setProgress(stage,step,'已处理 '+currentSeconds+' / '+Math.floor(duration)+' 秒',percent,
        {currentSeconds,totalSeconds:duration});
    };
    try{
      await mkdir(cardDir,{recursive:true,mode:0o700});
      setProgress('剪辑原视频讲解段',2,'保留原题、手写与讲解画面',null);
      const args={record,source:this.source(record),geometry:record.geometry,clip,output:rendered,dir:this.dir,renderImage:this.renderImage,
        checkpoint:()=>this.put(record),onProgress:seconds=>ffmpegProgress('剪辑原视频讲解段',seconds,clip.end-clip.start,2)};
      const baseResult=record.renderer==='chatcut'?await this.chatcut.render(args):await renderClip(args);
      const cues=this.transcript(record).cues;
      const windows=planKnowledgeWindows(clip,cues);
      setProgress('按本视频整理知识图卡',3,'从本视频语音拆成 '+windows.length+' 个时间段，正在提炼图卡',null,
        {done:0,total:windows.length,unit:'时间段'});
      const knowledge=await makeKnowledgeCards({lessonAI:this.lessonAI,windows,clip,meta:record.meta,studentNames:this.studentNames()});
      setProgress('绘制知识图卡',3,'图卡内容已整理，正在绘制 '+knowledge.cards.length+' 张',null,
        {done:0,total:knowledge.cards.length,unit:'张图卡'});
      const slides=await renderKnowledgeCardSlides({cards:knowledge.cards,windows,dir:cardDir,renderImage:this.renderImage,
        onProgress:(done,total)=>setProgress('绘制知识图卡',3,'已绘制 '+done+' / '+total+' 张',Math.floor(done/Math.max(1,total)*100),{done,total,unit:'张图卡'})});
      setProgress('合成右侧图卡与物理外框',3,'正在按视频时长合成右侧图卡、外框和人声音轨',null);
      const result=await applyPhysicsFrame({source:rendered,output,dir:temporary,geometry:record.geometry,
        title:clip.tested||clip.questionType||clip.title,expectedDuration:baseResult.duration,slides,
        onStage:(stage)=>setProgress(stage,3,'最终成片合成中',null),
        onProgress:(stage,seconds,duration)=>ffmpegProgress(stage,seconds,duration,3)});
      result.mode=(baseResult.mode?baseResult.mode+' · ':'')+result.mode;
      const finalGeometry=await probeVideo(output);
      const finalShape={width:finalGeometry.width,height:finalGeometry.height,fps:finalGeometry.fps};
      setProgress('检查开场并生成封面',4,'去掉意外黑色首帧，再将亮色标题画面嵌入 MP4 封面',null);
      const opening=await repairOpeningBlackFrame({file:output,dir:temporary,expectedDuration:baseResult.duration,geometry:finalShape});
      const cover=await attachFirstFrameCover({file:output,dir:temporary,expectedDuration:baseResult.duration,geometry:finalShape});
      result.openingFrameFixed=opening.openingFrameFixed;
      result.openingFrameY=opening.repairedFirstFrameY??opening.firstFrameY;
      result.coverEmbedded=cover.coverEmbedded;result.coverFrameSeconds=cover.coverFrameSeconds;
      result.mode+=' · 清理黑帧 · 首帧封面';
      result.knowledgeCards=knowledge.cards.length;result.knowledgeCardMode=knowledge.mode;result.knowledgeCardRuleVersion=knowledge.ruleVersion;
      result.intro=baseResult.intro;result.outro=baseResult.outro;
      result.sourceDuration=record.geometry.duration;
      result.sourceSizeBytes=record.size;
      result.bodyDuration=clip.end-clip.start;
      result.sizeBytes=(await stat(output)).size;
      setProgress('校验并保存成片',4,'核对封面、时长、画面、声音与文件后保存',null);
      for(let n=1;n<=10_000;n++){
        const name=stem+(n===1?'':'_v'+n)+'.mp4';
        try{await link(output,this.clipPath(record.id,name));}
        catch(error){if(error.code==='EEXIST')continue;throw error;}
        const archive=await this.archiveFolder(record);
        const archiveClips=archive;
        const archivePath=join(archiveClips,name);
        await link(this.clipPath(record.id,name),archivePath).catch(async error=>{
          if(error.code!=='EEXIST')throw error;
          const [a,b]=await Promise.all([stat(this.clipPath(record.id,name)),stat(archivePath)]);
          if(a.dev!==b.dev||a.ino!==b.ino)throw new AppError('视频剪辑分类目录已有不同内容的同名文件');
        });
        clip.version={name,...result,elapsed:stamp()-t,at:now(),start:clip.start,end:clip.end,title:clip.title};
        clip.versions.push(clip.version);return;
      }
      throw new AppError('同名视频版本过多，请调整标题',409);
    }finally{await rm(temporary,{recursive:true,force:true});}
  }
  updateClip(record,clip,input){
    if(this.writing.has('video:'+record.id))throw new AppError('当前录课正在处理，请等这一轮结束',409);
    const start=Number(input.start),end=Number(input.end);
    const title=text(input.title,90),intro=text(input.intro,100),outro=text(input.outro,100);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<1||end>record.geometry.duration)
      throw new AppError('结束时间需在原视频范围内，并晚于开始时间至少 1 秒');
    if(!title||!intro||!outro)throw new AppError('请填写标题、片头问题和片尾方法');
    const overlap=record.clips.find(c=>c.id!==clip.id && Math.min(c.end,end)-Math.max(c.start,start)>.5);
    if(overlap)throw new AppError('与「'+overlap.title+'」交叠，请调整起止时间');
    const group='group' in input?text(input.group,28):clip.group;
    const questionType='questionType' in input?text(input.questionType,42):clip.questionType;
    const tested='tested' in input?text(input.tested,90):clip.tested;
    const same=clip.status==='done'&&start===clip.start&&end===clip.end&&title===clip.title&&intro===clip.intro&&outro===clip.outro&&questionType===clip.questionType;
    Object.assign(clip,{start,end,title,intro,outro,group,questionType,tested,reason:'',internal:input.publicApproved!==true});
    if(!same){
      clip.status='queued';record.status='queued';record.stage='导出片段';
    }
    this.rememberClipPlan(record);
    this.put(record);
    if(!same)this.queueVideo(record.id);
    return record;
  }

  updateSegments(record,input){
    if(this.writing.has('video:'+record.id)||!record.geometry)throw new AppError('请等当前录课处理结束，再调整分段',409);
    if(input?.updated!==record.updated)throw new AppError('这份录课记录已更新，请重新打开分段后再保存',409);
    if(!Array.isArray(input.clips)||!input.clips.length||input.clips.length>100)throw new AppError('请保留 1 至 100 条讲解片段');
    const prior=new Map(record.clips.map(clip=>[clip.id,clip])),used=new Set();
    const clips=input.clips.map((row,index)=>{
      const start=Number(row?.start),end=Number(row?.end);
      const title=text(row?.title,90),intro=text(row?.intro,100),outro=text(row?.outro,100);
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<1||end>record.geometry.duration+.0005)
        throw new AppError('第 '+(index+1)+' 条的起止时间无效，请检查原片时长');
      if(!title||!intro||!outro)throw new AppError('请填写第 '+(index+1)+' 条的标题、片头和片尾');
      const saved=prior.get(row.id);
      if(row.id&&(!saved||used.has(row.id)))throw new AppError('存在重复或失效的片段，请重新打开分段',409);
      if(saved)used.add(saved.id);
      const endInSource=Math.min(end,record.geometry.duration);
      const same=saved?.status==='done'&&saved.start===start&&saved.end===endInSource&&
        saved.title===title&&saved.intro===intro&&saved.outro===outro;
      if(same)return saved;
      return {id:randomUUID(),start,end:endInSource,title,intro,outro,group:saved?.group,questionType:saved?.questionType,
        tested:saved?.tested,status:'queued',internal:true,versions:[]};
    }).sort((a,b)=>a.start-b.start);
    if(clips.some((clip,index)=>index>0&&clip.start<clips[index-1].end-.001))
      throw new AppError('分段时间有交叠，请调整相邻片段的起止时间');
    const kept=new Set(clips.map(clip=>clip.id));
    record.archivedClips=[...(record.archivedClips || []),...record.clips.filter(clip=>clip.version&&!kept.has(clip.id))];
    record.clips=clips;
    const hasPending=clips.some(clip=>clip.status==='queued');
    record.status=hasPending?'queued':'done';
    record.stage=hasPending?'导出片段':'导出完成';
    delete record.error;
    this.rememberClipPlan(record);
    this.put(record);
    if(hasPending)this.queueVideo(record.id);
    return record;
  }

  async zip(req,res,record){
    const files=record.clips.filter(c=>c.version).map(c=>[this.clipPath(record.id,c.version.name),
      record.clipPlan?safeName(c.group,'待确认')+'/'+c.version.name:c.version.name]);
    if(!files.length)throw new AppError('暂无可下载片段',404);
    const dir=await mkdtemp(join(this.dir,'zip-')),file=join(dir,'clips.zip');
    try{
      // zipfile sets the UTF-8 filename flag and streams large videos to ZIP64 archives.
      const script='import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1], "w", compression=zipfile.ZIP_STORED, allowZip64=True) as out:\n for path,name in json.loads(sys.argv[2]): out.write(path, name)';
      await runTool('/usr/bin/python3',['-c',script,file,JSON.stringify(files)]);
      await mediaResponse(req,res,file,'application/zip','录课片段_'+safeName(record.meta.topic || record.name)+'.zip');
    }finally{await rm(dir,{recursive:true,force:true});}
  }

  approvePublic(input){
    if(input.confirmedPublic!==true)throw new AppError('请先确认这份课堂材料允许公开，并移除学生个人信息',422);
    const material=text(input.material,60_001);
    if(material.length<30||material.length>60_000)throw new AppError('请提交 30 至 60000 字的课堂内容，包含一道代表题的条件和方法',422);
    this.checkPrivate(material+'\n'+JSON.stringify(input.meta || {}));
    return material;
  }

  studentNames(){
    return Object.values(this.store.get().state.students).flatMap(s=>[s.name,...(s.names || [])]).filter(x=>typeof x==='string');
  }

  checkPrivate(content){
    if(hasPrivateContent(content,this.studentNames()))throw new AppError('内容疑似包含学生姓名、学号或联系方式，请脱敏后重试',422);
  }

  queueSpeechReview(record){
    this.clearClassroomLessonLink(record);
    const key='speech-review:'+record.id;
    let review=this.all('moments',-1).find(r=>r.inputKey===key);
    if(!review&&record.classroom&&record.sourceHash){
      const peers=new Set(this.all('recording',-1)
        .filter(item=>item.classroom&&item.purpose==='transcript'&&item.sourceHash===record.sourceHash&&item.id!==record.id)
        .map(item=>item.id));
      const source=this.all('moments',-1).find(item=>peers.has(item.recordingId)&&item.status==='saved'&&item.versions?.length&&item.facts&&
        item.promptVersion===PROMPT_VERSION&&item.imageLayoutVersion===IMAGE_LAYOUT_VERSION);
      if(source){
        review=this.put({id:randomUUID(),kind:'moments',inputKey:key,reviewOnly:true,bundle:true,classroom:true,
          meta:{...record.meta,topic:source.facts?.topic||source.meta?.topic||record.meta?.topic||''},
          recordingId:record.id,status:'saved',created:now(),generatedDate:source.generatedDate,
          versions:structuredClone(source.versions),facts:structuredClone(source.facts),body:source.body,
          analysis:structuredClone(source.analysis),promptVersion:source.promptVersion,imageLayoutVersion:source.imageLayoutVersion,
          factSource:source.factSource,factModel:source.factModel,preview:source.preview,
          hasPromo:source.hasPromo,hasMomentsImage:source.hasMomentsImage,reviewSuggested:source.reviewSuggested,sharedFrom:source.id});
        record.feedbackId=review.id;record.status='done';record.stage='转写完成';this.put(record);
        const target=review.versions?.at(-1)?.dir;
        if(target)this.moveRecordingFilesTo(record,target).catch(error=>{record.archiveError=errorMessage(error);this.put(record);});
        return;
      }
    }
    if(!review)review=this.put({id:randomUUID(),kind:'moments',inputKey:key,reviewOnly:true,
      ...(record.feedbackVersion?{bundle:true}:{}),...(record.classroom?{classroom:true}:{}),meta:{...record.meta},
      recordingId:record.id,status:'generating',created:now(),generatedDate:today(),versions:[]});
    record.feedbackId=review.id;
    this.put(record);
    if(review.status==='generating')this.runMoments(review,'generate');
  }

  clearClassroomLessonLink(record){
    if(!record?.classroom)return record;
    const meta=normalizeMeta({date:recordingDate(record)});
    const previous=record.meta||{};
    if(['date','grade','lessonNo','topic','sessionId'].some(key=>(previous[key]||'')!==(meta[key]||''))){
      record.metadataHistory=[...(record.metadataHistory||[]),{
        meta:previous,at:now(),reason:'本节课录音自动处理，不继承先前选择的课次信息'
      }];
      record.meta=meta;
      this.put(record);
    }
    return record;
  }

  newMoments(input){
    const material=this.approvePublic(input),meta=this.meta(input.meta);
    const recording=input.recordingId?this.get(input.recordingId,'recording'):null;
    const transcript=recording?this.transcript(recording):null;
    const useFullRecording=transcript&&material===text(transcript.text.slice(0,60_000),60_000);
    const key=hash(JSON.stringify({material,meta,recordingId:recording?.id,...(useFullRecording?{mode:'recording-analysis'}:{})}));
    const existing=this.all('moments',-1).find(r=>r.inputKey===key);
    if(existing)return existing;
    const record=this.put({id:randomUUID(),kind:'moments',inputKey:key,meta,recordingId:recording?.id,
      ...(useFullRecording?{reviewOnly:true,bundle:true}:{material}),status:'generating',created:now(),generatedDate:today(),versions:[]});
    this.runMoments(record,'generate');
    return record;
  }

  runMoments(record,action,input={}){
    const slot='moments:'+record.id;
    if(this.writing.has(slot))return;
    const original=action==='retry-ai'?structuredClone(record):null;
    const analyzing=record.reviewOnly&&record.recordingId&&
      (['rebuild','analyze'].includes(action)||action==='generate'&&!record.facts);
    if(analyzing){
      action='analyze';
      record.analysisAttempt ||= randomUUID();
      record.analysisStage='等待 DeepSeek 分析';
    }
    record.status=action==='save'?'saving':'generating';
    delete record.error;
    delete record.errorCode;
    record.failedAction=action;this.put(record);
    const work=analyzing
      ? this.lessonQueue.catch(()=>{}).then(()=>this.stopping?null:this.finishRecordingAnalysis(record,input))
      : this.finishMoments(record,action,input);
    if(analyzing)this.lessonQueue=work;
    const promise=work.catch(error=>{
      if(!this.stopping){
        if(original)this.put({...original,error:errorMessage(error)});
        else{
          record.status='failed';record.error=errorMessage(error);
          delete record.analysisStage;
          if(error.extra?.code)record.errorCode=error.extra.code;
          this.put(record);
        }
      }
    }).finally(()=>this.writing.delete(slot));
    this.writing.set(slot,promise);
  }

  validateMomentsEdit(record,input){
    if(input.baseUpdated && input.baseUpdated!==record.updated){
      throw new AppError('这份图文已在另一页面更新。请先保留你编辑的文字，再从历史中重新打开记录。',409);
    }
    const candidate={...record,meta:{...record.meta}};
    if(input.facts){
      candidate.facts=validateFacts(input.facts);
      const requestedSource=input.factSource;
      if(requestedSource && !['教师整理的课堂要点','AI根据录音整理，待教师复核'].includes(requestedSource)){
        throw new AppError('课堂要点来源标记无效',422);
      }
      candidate.factSource=requestedSource || '教师整理的课堂要点';
      if(requestedSource==='AI根据录音整理，待教师复核')candidate.reviewSuggested=true;
      delete candidate.factModel;
      delete candidate.analysisAttempt;
      delete candidate.analysisCacheKey;
      delete candidate.aiIssue;
      candidate.meta.topic=candidate.facts.topic;
      if(candidate.analysis?.lessonData){
        candidate.analysis={
          ...candidate.analysis,
          lessonData:{
            ...candidate.analysis.lessonData,
            topic:candidate.facts.topic,
            coreConflict:candidate.facts.hook||candidate.analysis.lessonData.coreConflict,
            workedExample:candidate.facts.condition&&candidate.facts.steps?.length
              ?{...(candidate.analysis.lessonData.workedExample||{}),title:'课堂例题',given:candidate.facts.condition,steps:candidate.facts.steps.slice(0,-1),conclusion:candidate.facts.steps.at(-1)||''}
              :null
          }
        };
      }
      if(!candidate.reviewOnly)candidate.body=composeFeedback(candidate.meta,candidate.facts);
      if(candidate.bundle)delete candidate.reviewRanges;
      if(hash(JSON.stringify([FEEDBACK_IMAGE_VERSION,candidate.meta,candidate.facts,candidate.analysis?.lessonData]))!==candidate.preview)delete candidate.preview;
    }
    if(typeof input.body==='string'){
      if(!candidate.facts)throw new AppError('请先生成或填写课堂要点',422);
      candidate.body=validateFeedbackEdit(input.body,candidate.meta,candidate.facts,{allowNaturalCopy:!!(candidate.bundle||candidate.classroom||candidate.analysis)});
      if(candidate.bundle||candidate.classroom)delete candidate.preview;
    }
    if(typeof input.parentText==='string'){
      if(!candidate.facts)throw new AppError('请先生成或填写课堂要点',422);
      const cleanedParent=validateFeedbackEdit(input.parentText,candidate.meta,candidate.facts,{allowNaturalCopy:true});
      candidate.analysis={...(candidate.analysis||{}),parentText:cleanedParent};
      delete candidate.preview;
    }
    this.checkPrivate(JSON.stringify(candidate.facts || {})+'\n'+(candidate.body || ''));
    return candidate;
  }

  verifiedClassroomReferences(record,recording){
    if(!record.classroom||!recording.sourceHash)return [];
    const sources=new Set(this.all('recording',-1).filter(r=>r.sourceHash===recording.sourceHash).map(r=>r.id));
    return this.all('moments',-1).filter(item=>item.id!==record.id&&item.status==='saved'&&!item.reviewSuggested&&
      item.versions.length&&item.facts&&sources.has(item.recordingId)&&
      ['已按录音核算例题','教师整理的课堂要点','沿用本课已核对的课堂要点'].includes(item.factSource));
  }

  reassignClassroomAudio(record,sessionId){
    if(!record.classroom||record.purpose!=='transcript'||record.status!=='done'||!record.feedbackId){
      throw new AppError('只可改放已转写、图文未生成的本课录音',422);
    }
    const review=this.get(record.feedbackId,'moments');
    if(review.recordingId!==record.id||this.writing.has('moments:'+review.id)){
      throw new AppError('请等待这份录音的课堂交付处理完成',409);
    }
    if(review.status!=='failed'||review.facts||review.versions.length){
      throw new AppError('这份录音已经有课堂要点或成品，不能直接改放课次',409);
    }
    const meta=this.meta({sessionId});
    if(!meta.sessionId||!meta.date||!meta.topic)throw new AppError('请为目标课次先保存日期和主题',422);
    if(meta.sessionId===record.meta.sessionId)throw new AppError('请选择另一课次',422);
    this.transcript(record);
    const inputKey=this.recordingInputKey({...record,meta},record.sourceHash);
    if(this.all('recording',-1).some(item=>item.id!==record.id&&item.inputKey===inputKey)){
      throw new AppError('目标课次已经有同一录音，请在目标课次查看',409);
    }
    const moved={...record,meta,inputKey,reassignments:[...(record.reassignments||[]),{from:record.meta,to:meta,at:now(),previousError:review.error || ''}]};
    const draft={...review,meta,status:'generating',failedAction:'generate'};
    delete draft.error;
    delete draft.errorCode;
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.discardAnalysisAttempt(draft);
      this.put(moved);
      this.put(draft);
      this.db.exec('COMMIT');
    }catch(error){
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.runMoments(draft,'generate');
    return moved;
  }

  async correctSavedClassroomAudio(record,input){
    if(!record.classroom||record.purpose!=='transcript'||record.status!=='done'||!record.feedbackId){
      throw new AppError('仅支持修正已转写的本节课录音',422);
    }
    const review=this.get(record.feedbackId,'moments');
    if(review.recordingId!==record.id||review.status!=='saved'||!review.bundle||!review.versions?.length||
       this.writing.has('moments:'+review.id))throw new AppError('请等待本课图文处理完成后再修正',409);
    const meta=normalizeMeta(input.meta);
    if(!meta.date||!meta.grade||!meta.topic)throw new AppError('请填写本课日期、年级和主题',422);
    if(meta.date!==recordingDate(record))throw new AppError('本课日期应与录音日期一致；如录音日期不准确，请先修正录音文件名日期',422);
    if(meta.sessionId){
      const lesson=this.lessons().find(item=>item.sessionId===meta.sessionId);
      if(!lesson||!['date','grade','lessonNo','topic'].every(key=>lesson[key]===meta[key]))
        throw new AppError('课次记录与录音的日期、年级、讲次或主题不一致',409);
    }
    const sameLesson=['date','grade','lessonNo','topic'].every(key=>record.meta?.[key]===meta[key]);
    const revisedCandidate={...record,meta};
    const folder=await classroomArchiveFolder(this.desktop,meta.date,this.classroomFolderLabel(revisedCandidate,meta,{preferExisting:false}));
    const previous={meta:record.meta,at:now(),reason:text(input.reason,160)||'按录音转写与授课计划修正课次'};
    const history=[...(record.metadataHistory||[]),previous];
    const revisedRecording={...record,meta,archiveFolder:folder,archiveFolderOverride:folder,metadataHistory:history};
    const revisedReview={...review,meta,metadataHistory:[...(review.metadataHistory||[]),previous]};
    if(sameLesson){
      this.db.exec('BEGIN IMMEDIATE');
      try{this.put(revisedRecording);this.put(revisedReview);this.db.exec('COMMIT');}
      catch(error){this.db.exec('ROLLBACK');throw error;}
      return this.present(revisedRecording);
    }
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.put(revisedRecording);this.put(revisedReview);this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
    this.archiveFolderPromises.delete(`${recordingDate(record)}:${record.sourceHash}`);
    await this.saveTranscriptForReveal(revisedRecording);
    this.runMoments(revisedReview,'save');
    return this.present(revisedRecording);
  }

  reclassifyFailedSpeechReview(record,input){
    if(!record.reviewOnly||!record.recordingId||record.status!=='failed'||record.versions?.length){
      throw new AppError('只能修正尚未保存成品的失败录音记录',409);
    }
    const recording=this.get(record.recordingId,'recording');
    if(recording.status!=='done'||this.writing.has('moments:'+record.id))throw new AppError('请等待录音转写完成后再修正课次',409);
    const meta=normalizeMeta({...input.meta,sessionId:''});
    if(!meta.date||!meta.grade||!meta.topic)throw new AppError('请填写上课日期、年级和本课主题；讲次可暂留空',422);
    this.transcript(recording);
    const changed=JSON.stringify(meta)!==JSON.stringify(record.meta);
    const previous={meta:record.meta,at:now(),reason:'教师修正录音课次信息'};
    const history=changed?[...(record.metadataHistory||[]),previous]:record.metadataHistory||[];
    const revised={...record,meta,status:'generating',failedAction:'generate',metadataHistory:history};
    const revisedRecording={...recording,meta,metadataHistory:changed?[...(recording.metadataHistory||[]),previous]:recording.metadataHistory||[]};
    for(const key of ['error','errorCode','facts','body','preview','factModel','factSource','reviewRanges','reviewSuggested','hasPromo','aiIssue'])delete revised[key];
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.discardAnalysisAttempt(revised);
      this.put(revisedRecording);
      this.put(revised);
      this.db.exec('COMMIT');
    }
    catch(error){this.db.exec('ROLLBACK');throw error;}
    this.runMoments(revised,'generate');
    return revised;
  }

  async finishMoments(record,action,input){
    const folder=join(this.dir,record.id);
    await mkdir(folder,{recursive:true,mode:0o700});
    if(action==='retry-ai'||(action==='generate'&&!record.facts)){
      let facts,source,review=false;
      try{
        const notes=record.recordingId&&extractLocalFacts(record.material,record.meta);
        const args={material:record.material,meta:record.meta,engine:this.engine,model:this.model,force:!!input.retry,localEvidence:this.localEvidence};
        const output=notes?{facts:notes}:await (record.recordingId?extractSpeechFacts(args):extractTeachingFacts(args));
        facts=output.facts;
        record.factModel=output.model;
        source=notes?'根据修订后的课堂记录整理':output.verified?'按原课转写与计算核验整理':'AI 根据已提供材料提取';
        review=!output.verified;
      }catch(error){
        if(action==='retry-ai')throw new AppError('本次 AI 重试未成功，已保留原有图文。'+errorMessage(error),error.status||503);
        if(Number(error.status)<500 && ![401,429].includes(error.status))throw error;
        const fallback=extractLocalFacts(record.material,record.meta);
        if(!fallback)throw new AppError(errorMessage(error)+'。也可以直接点「填写课堂要点」，在本机生成图文。',error.status || 503);
        facts=fallback;
        source='AI 暂不可用或提取未通过 · 按课堂原文在本机整理';
        review=true;
        delete record.factModel;
        record.aiIssue=errorMessage(error);
      }
      this.checkPrivate(JSON.stringify(facts));
      if(source.startsWith('AI 根据'))delete record.aiIssue;
      record.facts=facts;
      record.reviewSuggested=review;
      record.factSource=source;
      record.meta.topic ||= facts.topic;
      record.body=composeFeedback(record.meta,facts);
      if(action!=='retry-ai')this.put(record);
    }
    if(!record.facts)throw new AppError('请先生成或填写课堂要点',422);
    if(record.bundle&&!record.analysis)record.body=composeFeedback(record.meta,record.facts);
    if(record.body)record.body=withoutLessonNumber(record.body,{heading:true});
    this.checkPrivate(JSON.stringify(record.facts)+'\n'+(record.body || ''));
    const lessonData=record.analysis?.lessonData||null;
    const makePromo=record.bundle||record.classroom||!record.reviewOnly;
    const makeMoments=!!(record.classroom&&record.bundle);
    const makeCover=!!(record.classroom&&record.bundle&&lessonData?.animeCover);
    const signature=hash(JSON.stringify([FEEDBACK_IMAGE_VERSION,record.meta,record.facts,record.analysis?.poster,lessonData]));
    const previewPath=join(folder,signature+'.png');
    const promoPath=join(folder,signature+'-promo.png');
    const momentsImgPath=join(folder,signature+'-moments.png');
    const coverImgPath=join(folder,signature+'-cover.png');
    const checkPaths=[
      [previewPath,{expectedWidth:1600,minHeight:1000}],
      ...(makePromo?[[promoPath,{expectedWidth:1600,minHeight:1000}]]:[]),
      ...(makeMoments?[[momentsImgPath,{expectedWidth:1080,minHeight:900,maxHeight:1400}]]:[]),
      ...(makeCover?[[coverImgPath,{expectedWidth:1080,minHeight:1300,maxHeight:1400}]]:[])
    ];
    const hasPreview=record.preview===signature &&
      await Promise.all(checkPaths.map(([path,opts])=>verifyPng(path,opts))).then(()=>true,()=>false);
    if(!hasPreview||action==='image'){
      const temp=await mkdtemp(join(folder,'.image-'));
      try{
        const png=join(temp,'preview.png'), promo=join(temp,'promo.png'), momentsOut=join(temp,'moments.png'), coverOut=join(temp,'cover.png');
        await this.renderImage(sheetData(record.meta,record.facts,lessonData),png);
        await verifyPng(png,{expectedWidth:1600,minHeight:1000});
        if(makePromo){
          await this.renderImage(this.feedbackPoster(record.meta,record.facts,record.analysis?.poster,lessonData),promo);
          await verifyPng(promo,{expectedWidth:1600,minHeight:1000});await rename(promo,promoPath);
        }
        if(makeMoments){
          await this.renderImage(momentsCardData(record.meta,record.facts,lessonData),momentsOut);
          await verifyPng(momentsOut,{expectedWidth:1080,minHeight:900,maxHeight:1400});await rename(momentsOut,momentsImgPath);
        }
        if(makeCover){
          await this.renderImage(coverCardData(record.meta,record.facts,lessonData),coverOut);
          await verifyPng(coverOut,{expectedWidth:1080,minHeight:1300,maxHeight:1400});await rename(coverOut,coverImgPath);
        }
        await rename(png,previewPath);
        record.preview=signature;
        record.hasPromo=!!makePromo;
        record.hasMomentsImage=!!makeMoments;
        record.hasCoverImage=!!makeCover;
        if(action!=='retry-ai')this.put(record);
      }finally{await rm(temp,{recursive:true,force:true});}
    }
    if(action==='image'||action==='generate'&&record.reviewSuggested&&!record.reviewOnly){
      record.status='preview';record.failedAction='';this.put(record);return;
    }
    if(record.reviewOnly){record.status='saving';this.put(record);}
    const output={root:this.desktop,meta:record.meta,facts:record.facts,image:previewPath,generatedDate:record.generatedDate};
    const sourceRecord=record.recordingId?this.get(record.recordingId,'recording'):null;
    const source=sourceRecord?{id:sourceRecord.id,name:sourceRecord.meta?.topic||record.facts?.topic||sourceRecord.name,date:recordingDate(sourceRecord),folder:await this.archiveFolder(sourceRecord)}:
      {id:record.id,name:'课堂材料',date:record.meta.date||localDate(record.created||Date.now())};
    const saved=record.classroom&&record.bundle?await saveClassroomDeliverables({...output,body:record.body,
      parentText:record.analysis?.parentText || composeParentFeedback(record.meta,record.facts),
      promo:promoPath,momentsImage:momentsImgPath,
      ...(makeCover?{coverImage:coverImgPath}:{}),
      ...(lessonData?.trafficTitles?.length?{titlesText:formatTitlesText(lessonData.trafficTitles)}:{}),
      source}):record.bundle?await saveLearningFeedback({...output,body:record.body,renderReport:this.renderReport,
      ranges:record.reviewRanges,factSource:record.factSource,
      parentText:record.analysis?.parentText || composeParentFeedback(record.meta,record.facts),groupText:composeGroupFeedback(record.meta,record.facts),
      practiceText:composePracticeSheet(record.meta,record.facts),promo:promoPath,source}):record.reviewOnly?await saveReviewImage({...output,source}):
      await saveFeedbackPair({...output,body:record.body,promo:promoPath,source});
    record.versions.push({...saved,id:randomUUID(),at:now(),requestKey:input.requestKey || null,
      ...(record.analysis?{model:record.analysis.model,analyzedAt:record.analysis.analyzedAt}:{})});
    if(!record.reviewOnly||action==='save'&&record.factSource==='教师整理的课堂要点')record.reviewSuggested=false;
    record.status='saved';record.failedAction='';this.put(record);
  }

  feedbackPoster(meta,facts,poster,lessonData=null){
    const data=promoData(meta,facts,lessonData);
    if(!poster)return data;
    const {hook,knowledge,methods}=poster;
    return {...data,hook,knowledge,methods};
  }

  checkRecordingAssignment(record,recording){
    if(recording.purpose!=='transcript')return;
    if(!record.meta?.sessionId&&!record.meta?.grade&&!record.meta?.lessonNo)return;
    const references=this.verifiedClassroomReferences(record,recording);
    const exact=references.some(item=>['date','grade','lessonNo','topic'].every(key=>item.meta?.[key]===record.meta[key]));
    const sameDay=references.filter(item=>item.meta.date===record.meta.date&&item.meta.grade&&item.meta.lessonNo&&item.meta.topic);
    const lessons=new Map(sameDay.map(item=>[JSON.stringify([item.meta.grade,item.meta.lessonNo,item.meta.topic]),item.meta]));
    if(exact||lessons.size!==1)return;
    const known=lessons.values().next().value;
    if(known.grade!==record.meta.grade||known.lessonNo!==record.meta.lessonNo){
      throw new AppError('同一录音已按'+known.grade+' '+lessonLabel(known)+'《'+known.topic+'》核对。请在本节课改放到正确课次。',422,{code:'lesson_mismatch'});
    }
  }

  async finishRecordingAnalysis(record,input){
    const recording=this.get(record.recordingId,'recording');
    const incomingTopic=record.meta?.topic||recording.meta?.topic||'';
    const incomingMeta=record.meta?.topic?{...record.meta}:{...recording.meta};
    this.clearClassroomLessonLink(recording);
    if(record.classroom){
      record.meta={...recording.meta};
      this.put(record);
    }
    this.checkRecordingAssignment(record,recording);
    const {cues}=this.transcript(recording);
    const cacheKey=analysisCacheKey(record,recording,cues);
    const bypassCache=input?.bypassCache===true;
    record.analysisCacheKey=cacheKey;
    this.put(record);
    const stage=label=>{
      if(this.stopping)throw new AppError('服务停止，重开后可继续处理。',503);
      record.analysisStage=label;
      this.put(record);
    };
    const pending=bypassCache?{}:(this.cache(cacheKey) || {});
    const analyzeMeta={date:record.meta?.date||'',grade:record.meta?.grade||'',lessonNo:'',topic:''};
    const result=pending.result || await this.lessonAI.analyze({
      cues,meta:analyzeMeta,studentNames:this.studentNames(),onStage:stage
    });
    const {facts,lessonData,parentText:originalParent,momentsText:originalMoments,trafficTitle,trafficTitles,poster,ranges,promptVersion,imageLayoutVersion,...analysis}=result;
    const parentText=withoutLessonNumber(originalParent,{heading:true});
    const momentsText=withoutLessonNumber(originalMoments,{heading:true});
    stage('正在渲染教学图与动漫微卡并核验一致');
    record.status='saving';
    record.analysisReady=true;
    this.put(record);
    this.checkPrivate(JSON.stringify(result));
    this.remember(cacheKey,{result,...(pending.saved?{saved:pending.saved}:{})});

    const previousTopic=incomingTopic;
    const meta={date:recordingDate(recording),grade:lessonData?.grade||record.meta?.grade||'',lessonNo:'',topic:facts.topic,sessionId:''};
    const normalizeTopic=value=>String(value||'').replace(/[\s·・，,。；;：:（）()与和及的是在]/g,'');
    if(previousTopic&&normalizeTopic(previousTopic)!==normalizeTopic(facts.topic)){
      const correction={meta:incomingMeta,at:now(),reason:'按本次录音重新识别主题（不沿用旧课标题）'};
      record.metadataHistory=[...(record.metadataHistory||[]),correction];
      recording.metadataHistory=[...(recording.metadataHistory||[]),correction];
    }

    const factSource=analysis.editorialReviewedAt?'DeepSeek 已分析录音并完成教学校订':'DeepSeek 已分析录音';
    const signature=hash(JSON.stringify([FEEDBACK_IMAGE_VERSION,meta,facts,poster,lessonData]));
    const folder=join(this.dir,record.id);
    await mkdir(folder,{recursive:true,mode:0o700});
    const work=await mkdtemp(join(folder,'.analysis-'));
    const png=join(work,'review.png'), promo=join(work,'promo.png'), momentsOut=join(work,'moments.png'), coverOut=join(work,'cover.png');
    try{
      await this.renderImage(sheetData(meta,facts,lessonData),png);
      await verifyPng(png,{expectedWidth:1600,minHeight:1000});
      await this.renderImage(this.feedbackPoster(meta,facts,poster,lessonData),promo);
      await verifyPng(promo,{expectedWidth:1600,minHeight:1000});
      await this.renderImage(momentsCardData(meta,facts,lessonData),momentsOut);
      await verifyPng(momentsOut,{expectedWidth:1080,minHeight:900,maxHeight:1400});
      await this.renderImage(coverCardData(meta,facts,lessonData),coverOut);
      await verifyPng(coverOut,{expectedWidth:1080,minHeight:1300,maxHeight:1400});

      if(record.classroom){
        recording.meta={...meta};
        this.put(recording);
        await this.nameClassroomArchiveFromTopic(recording,facts.topic);
        await this.moveRecordingArchiveToFinalFolder(recording);
      }

      const saved=pending.saved || await saveClassroomDeliverables({root:this.desktop,meta,facts,body:momentsText,
        image:png,generatedDate:record.generatedDate,parentText,promo,momentsImage:momentsOut,
        coverImage:coverOut,titlesText:formatTitlesText(trafficTitles || lessonData?.trafficTitles),
        source:{id:recording.id,name:this.classroomFolderLabel(recording,meta),date:recordingDate(recording),folder:await this.archiveFolder(recording)}});
      this.remember(cacheKey,{result,saved});
      let deliveryDir;
      const deliveryFolder=this.desktopDelivery?.id===record.id?this.desktopDelivery.folder:null;
      if(deliveryFolder)deliveryDir=await publishLessonFiles(this.desktop,deliveryFolder,saved);
      await rename(png,join(folder,signature+'.png'));
      await rename(promo,join(folder,signature+'-promo.png'));
      await rename(momentsOut,join(folder,signature+'-moments.png'));
      await rename(coverOut,join(folder,signature+'-cover.png'));
      const version={...saved,id:randomUUID(),at:now(),requestKey:input.requestKey || null,
        model:analysis.model,analyzedAt:analysis.analyzedAt,promptVersion:promptVersion||PROMPT_VERSION,
        imageLayoutVersion:imageLayoutVersion||IMAGE_LAYOUT_VERSION,...(deliveryDir?{deliveryDir}:{})};
      if(this.stopping)return;
      delete record.analysisStage;
      delete record.analysisAttempt;
      delete record.analysisCacheKey;
      delete record.analysisReady;
      delete record.failureStage;
      delete record.aiIssue;
      Object.assign(record,{meta,facts,body:momentsText,trafficTitle:trafficTitle||'',trafficTitles:trafficTitles||[],
        reviewRanges:ranges,reviewSuggested:false,factSource,
        factModel:analysis.model,promptVersion:promptVersion||PROMPT_VERSION,imageLayoutVersion:imageLayoutVersion||IMAGE_LAYOUT_VERSION,
        analysis:{...analysis,parentText,poster,lessonData,promptVersion:promptVersion||PROMPT_VERSION,imageLayoutVersion:imageLayoutVersion||IMAGE_LAYOUT_VERSION},
        preview:signature,hasPromo:true,hasMomentsImage:true,hasCoverImage:true,bundle:true,
        status:'saved',failedAction:'',versions:[...record.versions,version]});
      this.put(record);
      this.db.prepare('DELETE FROM cache WHERE key=?').run(cacheKey);
    }catch(error){
      record.failureStage='图片渲染与保存';
      throw error;
    }finally{await rm(work,{recursive:true,force:true});}
  }

  async feedbackDownload(record,type,version){
    const [key,mime]=FEEDBACK_DOWNLOADS[type];
    const saved=version===null?record.versions.at(-1):record.versions.find(item=>item.id===version);
    const file=saved?.[key];
    if(!file)throw new AppError('这份成品还没有保存',404);
    const root=await realpath(this.desktop).catch(()=>null);
    const directory=await realpath(saved.dir).catch(()=>null);
    const fileDirectory=await realpath(dirname(file)).catch(()=>null);
    const inSavedFolder=fileDirectory===directory||fileDirectory?.startsWith(directory+sep)&&
      !fileDirectory.slice(directory.length+1).includes(sep);
    if(!root||!directory||!directory.startsWith(root+sep)||!inSavedFolder){
      throw new AppError('成品目录已移动或不在教育反馈目录内',404);
    }
    const info=await lstat(file).catch(()=>null);
    const actual=await realpath(file).catch(()=>null);
    if(!info?.isFile()||!info.size||actual!==join(fileDirectory,basename(file))){
      throw new AppError('成品文件已移动或不可下载',404);
    }
    return {file:actual,mime};
  }

  async run(req,res,url){
    const p=url.pathname,m=req.method,root='/api/teaching-production';
    if(!p.startsWith(root+'/'))return false;
    const ok=(result,status=200)=>{sendJson(res,status,result);return true;};
    if(p===root+'/deepseek'&&m==='GET')return ok(await this.lessonAI.status());
    if(p===root+'/deepseek'&&m==='POST'){
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw new AppError('密钥设置只接受 JSON。',415);
      const input=await body(req);
      return ok(await this.lessonAI.configure(input.apiKey));
    }
    if(p===root+'/context'&&m==='GET')return ok({lessons:this.lessons(),chatcut:this.chatcut.cachedStatus()});
    if(p===root+'/chatcut/status'&&m==='GET')return ok(await this.chatcut.status());
    if(p===root+'/chatcut/projects'&&m==='GET')return ok(await this.chatcut.projects());
    if(p===root+'/chatcut/assets'&&m==='GET')return ok(await this.chatcut.assets(url.searchParams.get('projectId')));
    if(p===root+'/recordings'){
      if(m==='GET')return ok(this.lists('recording'));
      if(m==='POST')return ok(this.present(this.newRecording(await body(req))),201);
    }
    if(p===root+'/moments'){
      if(m==='GET')return ok(this.lists('moments'));
      if(m==='POST')return ok(this.newMoments(await body(req)),202);
    }
    let match=p.match(/^\/api\/teaching-production\/recordings\/([0-9a-f-]+)(?:\/(file|retry|zip|clips|segments|transcript|recut|reassign|correct-classroom|open-folder)(?:\/([0-9a-f-]+)(?:\/(file|open-folder))?)?)?$/);
    if(match){
      const [,id,action,clipId,fileAction]=match,r=this.get(id,'recording');
      if(!action&&m==='GET')return ok(this.present(r));
      if(action==='file'&&m==='PUT')return ok(this.present(await this.upload(req,r)),202);
      if(action==='transcript'&&m==='GET'){
        const transcript=this.transcript(r);
        if(!r.transcriptSaved)await this.saveTranscriptForReveal(r);
        if(r.purpose==='transcript'&&r.status==='failed'&&r.elapsed?.transcript!=null){
          r.status='done';r.stage='转写完成';delete r.error;this.put(r);
        }
        return ok(transcript);
      }
      if(action==='reassign'&&m==='POST'&&!clipId){
        const input=await body(req);
        return ok(this.present(this.reassignClassroomAudio(this.get(id,'recording'),input.sessionId)),202);
      }
      if(action==='correct-classroom'&&m==='POST'&&!clipId){
        const input=await body(req);
        return ok(await this.correctSavedClassroomAudio(this.get(id,'recording'),input),202);
      }
      if(r.purpose==='transcript'&&['zip','segments','clips','recut'].includes(action))throw new AppError('这是语音识别记录，请在语音识别中查看',404);
      if(action==='file'&&['GET','HEAD'].includes(m)&&r.sourceHash&&/\.(mp4|mov)$/i.test(r.name)){
        await mediaResponse(req,res,this.source(r),/\.mov$/i.test(r.name)?'video/quicktime':'video/mp4',
          url.searchParams.has('download')?r.name:'');return true;
      }
      if(action==='open-folder'&&m==='POST'&&!clipId){
        const input=await body(req);
        if(input.dateFolder===true){
          const category=r.purpose==='clips'?'视频':'课堂反馈';
          const dateFolder=await safeFolder(this.desktop,category,recordingDate(r));
          const rootDir=await realpath(this.desktop),actualFolder=await realpath(dateFolder);
          if(!actualFolder.startsWith(rootDir+sep))throw new AppError('日期目录不在教育反馈目录内',403);
          await runTool('/usr/bin/open',[actualFolder],{timeout:15_000});
          return ok({opened:actualFolder});
        }
        if(input.archive===true){
          const folder=await this.archiveRecordingSource(r);
          if(r.sourceHash&&r.elapsed?.transcript!=null&&this.cache(this.transcriptKey(r))?.length&&!r.transcriptSaved)
            await this.saveTranscriptForReveal(r);
          const rootDir=await realpath(this.desktop),actualFolder=await realpath(folder);
          if(!actualFolder.startsWith(rootDir+sep))throw new AppError('素材目录不在教育反馈目录内',403);
          await runTool('/usr/bin/open',[actualFolder],{timeout:15_000});
          return ok({opened:actualFolder});
        }
        let file,allowedRoot;
        if(input.transcript===true){
          const output=await this.saveTranscriptForReveal(r);
          file=output.file;allowedRoot=this.desktop;
        }else if(input.clipId){
          const clip=[...(r.clips||[]),...(r.archivedClips||[])].find(item=>item.id===input.clipId);
          if(!clip?.version)throw new AppError('这条片段还没有导出成品',404);
          const archive=await this.archiveFolder(r),clipFolder=archive;
          file=join(clipFolder,clip.version.name);
          await link(this.clipPath(r.reusedFrom||r.id,clip.version.name),file).catch(error=>{if(error.code!=='EEXIST')throw error;});
          allowedRoot=this.desktop;
        }else if(r.purpose==='clips'){
          const clips=[...(r.clips||[]),...(r.archivedClips||[])].filter(item=>item.version);
          if(clips.length){
            const archive=await this.archiveFolder(r),clipFolder=archive;
            file=join(clipFolder,clips[0].version.name);
            await link(this.clipPath(r.reusedFrom||r.id,clips[0].version.name),file).catch(error=>{if(error.code!=='EEXIST')throw error;});
            allowedRoot=this.desktop;
          }else{
            const folder=await this.archiveRecordingSource(r),rootDir=await realpath(this.desktop),actual=await realpath(folder);
            if(!actual.startsWith(rootDir+sep))throw new AppError('素材目录不在教育反馈目录内',403);
            await runTool('/usr/bin/open',[actual],{timeout:15_000});return ok({opened:actual});
          }
        }else{
          if(!r.sourceHash)throw new AppError('原始录音还没有保存到本机',409);
          file=this.source(r);allowedRoot=this.sources;
        }
        await access(file);
        const rootDir=await realpath(allowedRoot),folder=await realpath(dirname(file));
        if(!folder.startsWith(rootDir+sep))throw new AppError('文件目录不在本机素材库内',403);
        await runTool('/usr/bin/open',['-R',file],{timeout:15_000});
        return ok({opened:folder,revealed:file});
      }
      if(action==='zip'&&m==='GET'){await this.zip(req,res,r);return true;}
      if(action==='recut'&&m==='POST'&&!clipId)return ok(this.present(this.recutByQuestionType(r)),202);
      if(action==='segments'&&!clipId&&m==='POST')return ok(this.present(this.updateSegments(r,await body(req))),202);
      if(action==='retry'&&m==='POST'&&r.sourceHash){
        let input={};
        if((req.headers['content-length']||'0')!=='0'&&/json/i.test(req.headers['content-type']||'')){
          input=await body(req).catch(()=>({}));
        }
        if(!this.writing.has('video:'+id)){
          const forceRerender=input?.forceRerender===true;
          r.clips.forEach(c=>{
            if(['failed','waiting'].includes(c.status)||(forceRerender&&c.status==='done'))c.status='queued';
          });
          r.status='queued';this.put(r);this.queueVideo(id);
        }
        return ok(this.present(r),202);
      }
      if(action==='clips'){
        const clip=r.clips.find(c=>c.id===clipId) ||
          (fileAction&&(r.archivedClips || []).find(c=>c.id===clipId));
        if(!clip)throw new AppError('片段不存在',404);
        if(!fileAction&&m==='POST')return ok(this.present(this.updateClip(r,clip,await body(req))),202);
        if(fileAction&&['GET','HEAD'].includes(m)&&clip.version){
          await mediaResponse(req,res,this.clipPath(r.reusedFrom||r.id,clip.version.name),'video/mp4',url.searchParams.has('download')?clip.version.name:'');return true;
        }
      }
    }
    match=p.match(/^\/api\/teaching-production\/moments\/([0-9a-f-]+)\/download\/(report|review|copy|moments|cover|titles|parent|group|quiz|poster)$/);
    if(match&&['GET','HEAD'].includes(m)){
      const [,id,type]=match;
      const {file,mime}=await this.feedbackDownload(this.get(id,'moments'),type,url.searchParams.get('version'));
      await mediaResponse(req,res,file,mime,basename(file));
      return true;
    }
    match=p.match(/^\/api\/teaching-production\/moments\/([0-9a-f-]+)(?:\/(retry|retry-ai|save|image|preview|promo|moments-image|cover-image|open-folder|metadata|rebuild))?$/);
    if(match){
      const [,id,action]=match,r=this.get(id,'moments');
      if(!action&&m==='GET')return ok(r);
      if(action==='preview'&&['GET','HEAD'].includes(m)&&r.preview){
        await mediaResponse(req,res,join(this.dir,r.id,r.preview+'.png'),'image/png');return true;
      }
      if(action==='promo'&&['GET','HEAD'].includes(m)&&r.preview&&r.hasPromo){
        await mediaResponse(req,res,join(this.dir,r.id,r.preview+'-promo.png'),'image/png');return true;
      }
      if(action==='moments-image'&&['GET','HEAD'].includes(m)&&r.preview&&r.hasMomentsImage){
        await mediaResponse(req,res,join(this.dir,r.id,r.preview+'-moments.png'),'image/png');return true;
      }
      if(action==='cover-image'&&['GET','HEAD'].includes(m)&&r.preview&&r.hasCoverImage){
        await mediaResponse(req,res,join(this.dir,r.id,r.preview+'-cover.png'),'image/png');return true;
      }
      if(action==='open-folder'&&m==='POST'){
        const input=await body(req);
        const saved=input.versionId?r.versions.find(version=>version.id===input.versionId):r.versions.at(-1);
        if(!saved)throw new AppError('请先保存成品',409);
        const delivered=saved.deliveryDir&&await realpath(saved.deliveryDir).catch(()=>null);
        const folder=delivered||await realpath(saved.dir);
        const allowedRoots=await Promise.all([this.desktop,this.dir].map(path=>realpath(path).catch(()=>null)));
        if(!allowedRoots.some(rootDir=>rootDir&&(folder===rootDir||folder.startsWith(rootDir+sep))))
          throw new AppError('输出目录不在本机课堂成品目录内',403);
        if(r.bundle){
          // Bundles can contain different deliverables. The current classroom
          // flow intentionally saves four files and has no Word report; validate
          // only files recorded on this exact saved version.
          const savedTypes=Object.entries(FEEDBACK_DOWNLOADS)
            .filter(([, [key]])=>Boolean(saved[key]))
            .map(([type])=>type);
          if(!savedTypes.length)throw new AppError('这份成品没有可打开的文件',404);
          for(const type of savedTypes)await this.feedbackDownload(r,type,saved.id);
        }
        if(saved.txtPath)await access(saved.txtPath);
        await access(saved.pngPath);
        if(saved.promoPath)await access(saved.promoPath);
        const reveal=[saved.momentsImagePath,saved.promoPath,saved.pngPath,saved.txtPath,saved.parentPath,saved.docxPath].find(Boolean);
        if(reveal)await access(reveal);
        await runTool('/usr/bin/open',['-R',reveal||folder],{timeout:15_000});
        return ok({opened:folder,revealed:reveal||folder});
      }
      if(['retry','retry-ai','save','image'].includes(action)&&m==='POST'){
        const input=await body(req);
        const latest=this.get(id,'moments');
        const requestKey=typeof input.requestKey==='string'?input.requestKey.slice(0,80):null;
        if(requestKey && latest.versions.some(version=>version.requestKey===requestKey))return ok(latest);
        if(this.writing.has('moments:'+id))throw new AppError('正在处理这份图文，请稍候再操作',409);
        if(action==='retry-ai'&&(!latest.versions.length||!latest.factSource?.startsWith('AI 暂不可用')))throw new AppError('当前没有需要重新生成的本机图文',409);
        if(!latest.facts&&action!=='retry'&&!(action==='image'&&input.facts))throw new AppError('请先生成课堂要点');
        const operation=action==='retry'?(latest.failedAction || (!latest.facts?'generate':'save')):action;
        const draft=this.validateMomentsEdit(latest,input);
        if(input.facts)this.discardAnalysisAttempt(latest);
        this.runMoments(draft,operation,{requestKey,retry:action==='retry'||action==='retry-ai'});
        return ok(draft,202);
      }
      if(action==='metadata'&&m==='POST')return ok(this.reclassifyFailedSpeechReview(r,await body(req)),202);
      if(action==='rebuild'&&m==='POST'){
        const input=await body(req);
        const requestKey=typeof input.requestKey==='string'?input.requestKey.slice(0,80):null;
        if(requestKey&&r.versions.some(version=>version.requestKey===requestKey))return ok(r);
        if(!r.reviewOnly||!r.recordingId||this.writing.has('moments:'+r.id))throw new AppError('当前录音记录暂不能重新整理',409);
        if(input.baseUpdated&&input.baseUpdated!==r.updated)throw new AppError('这份材料刚刚更新，请重新打开后操作。',409);
        const recording=this.get(r.recordingId,'recording');
        if(recording.status!=='done')throw new AppError('请等待转写完成后重新整理',409);
        this.discardAnalysisAttempt(r);
        const draft={...r,analysisAttempt:randomUUID()};
        this.runMoments(draft,'rebuild',{requestKey,bypassCache:input.bypassCache!==false});
        return ok(draft,202);
      }
    }
    throw new AppError('教学成品接口不存在或不支持此操作',404);
  }
}
