const productionOriginal={activeView,bindView};
const productionApi='/api/teaching-production';
const productionLocation=new URLSearchParams(location.search);
const speechEntry=productionLocation.get('view')==='speech';
const requestedFeedbackId=speechEntry?(productionLocation.get('feedback')||''):'';
const linkedFeedbackId=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedFeedbackId)?requestedFeedbackId.toLowerCase():'';
const productionState={context:null,videoId:productionRememberedId('videoId'),momentsId:linkedFeedbackId||productionRememberedId('momentsId'),
  speechId:productionRememberedId('speechId'),feedbackInput:productionFeedbackDraft(),videoInput:{},poll:null,speechPoll:null,speechUpload:false,microphone:null};

function productionRememberedId(key){
  try{return sessionStorage.getItem('physics-production-'+key) || '';}catch{return '';}
}

function productionFeedbackDraft(){
  try{return JSON.parse(sessionStorage.getItem('physics-production-feedback-draft')||'{}') || {};}catch{return {};}
}

function productionSelectId(kind,id){
  const key={recordings:'videoId',moments:'momentsId',speech:'speechId'}[kind];
  productionState[key]=id;
  try{sessionStorage.setItem('physics-production-'+key,id);}catch{}
}

function activeView(){
  if(state.active==='recording')return productionRecordingView();
  if(state.active==='moments')return productionMomentsView();
  return productionOriginal.activeView();
}

function bindView(){
  clearTimeout(productionState.poll);
  clearTimeout(productionState.speechPoll);
  if(productionState.microphone&&!productionState.microphone.root.isConnected)productionState.microphone.stop();
  if(state.active==='recording')return productionBindRecording();
  if(state.active==='moments')return productionBindMoments();
  productionOriginal.bindView();
}

function productionMeta(draft={}){
  return '<div class="production-fields"><label>关联已有课次<select data-production-lesson><option value="">暂不关联</option></select></label>'+
    '<label>上课日期<input type="date" data-production-meta="date" value="'+escapeAttr(draft.date || '')+'"></label>'+
    '<label>年级<input type="text" data-production-meta="grade" maxlength="24" placeholder="如：九年级" value="'+escapeAttr(draft.grade || '')+'"></label>'+
    '<label>讲次<input type="number" data-production-meta="lessonNo" min="1" max="999" placeholder="第几讲" value="'+escapeAttr(draft.lessonNo || '')+'"></label>'+
    '<label>主题<input type="text" data-production-meta="topic" maxlength="64" placeholder="如：内能和比热容" value="'+escapeAttr(draft.topic || '')+'"></label></div>';
}

function productionReadMeta(root){
  return Object.fromEntries([['sessionId',root.querySelector('[data-production-lesson]').value],
    ...Array.from(root.querySelectorAll('[data-production-meta]'),el=>[el.dataset.productionMeta,el.value.trim()])]);
}

async function productionLoadContext(root,draft){
  const context=await Api.request(productionApi+'/context');
  if(!root.isConnected)return;
  productionState.context=context;
  const select=root.querySelector('[data-production-lesson]');
  for(const item of context.lessons)select.add(new Option(item.label,item.sessionId));
  select.value=draft.sessionId || '';
  select.onchange=()=>{
    const item=context.lessons.find(l=>l.sessionId===select.value);
    if(item)root.querySelectorAll('[data-production-meta]').forEach(el=>{el.value=item[el.dataset.productionMeta] || '';});
    const use=root.querySelector('[data-production-use-lesson]');
    if(use){use.disabled=!item?.material;use.title=item?.material?'带入已确认的题目解析':'该课次没有已确认的题目解析';}
  };
  const use=root.querySelector('[data-production-use-lesson]');
  if(use)use.disabled=!context.lessons.find(l=>l.sessionId===select.value)?.material;
  return context;
}

function productionRecordingView(){
  return '<div data-production-root="recordings">'+v2Card('录课快剪',
    '<label class="production-drop" data-production-drop><strong>拖入视频，或点击选择文件</strong><span>支持 MP4、MOV；上传后自动剪辑</span><input data-production-file aria-label="选择课堂录屏" type="file" accept=".mp4,.mov,video/mp4,video/quicktime"></label>'+
    '<p class="production-notice hint" data-production-note role="status"></p><section class="production-history-list" aria-live="polite"><div class="production-history-heading"><h3>已处理视频</h3><span data-production-history-count>加载中…</span></div><ol data-production-history-items><li class="production-history-empty">剪辑完成后，视频名称、打开链接和时长会显示在这里。</li></ol></section><details class="production-history-box"><summary>查看处理记录与进度</summary><label class="production-history">选择视频<select data-production-history><option value="">加载记录…</option></select></label></details><div data-production-result aria-live="polite"></div>')+'</div>';
}

function productionMomentsView(){
  const draft=productionState.feedbackInput;
  return '<div data-production-root="moments">'+v2Card('课堂录音与学习反馈',
    productionMeta(draft)+
    '<div class="production-speech-controls"><label class="production-drop" data-speech-drop><strong>上传录音或录课，自动生成本课资料包</strong><span>支持 MP4、MOV、M4A、WAV、MP3、WebM、OGG</span><input data-speech-file aria-label="上传 MP4 或录音" type="file" accept=".mp4,.mov,.m4a,.wav,.mp3,.webm,.ogg"></label>'+
    '<div class="production-mic"><button type="button" class="primary" data-speech-mic>开始录音</button><span class="hint">结束录音后开始识别。</span></div></div>'+
    '<label class="production-check"><input type="checkbox" data-speech-auto checked> 自动生成学习报告、知识点复习图、家长稿、朋友圈与群稿、自测题单和宣发图</label>'+
    '<p class="hint">模板根据录音实际内容选择：概念、实验、计算或综合复习。原题不完整时照常整理知识和方法，缺失的题干单独标为待核；新编自测会明确标注，不冒充课堂原题。</p>'+
    '<p class="production-notice hint" data-speech-note role="status"></p>'+
    '<details><summary>查看转写记录</summary><label class="production-history">转写记录<select data-speech-history><option value="">选择已上传的录课或录音</option></select></label></details>'+
    '<div data-speech-actions class="actions"></div>')+
    v2Card('学习反馈成品','<details><summary>查看历史成品</summary><label class="production-history">选择历史成品<select data-production-history><option value="">请选择成品</option></select></label></details><div data-production-result aria-live="polite"></div>')+
    v2Card('课堂材料与手动图文',
    '<div class="actions production-import"><button type="button" class="secondary" data-production-use-lesson disabled>带入已确认的题目解析</button></div>'+
    '<label>识别文字或课堂笔记<textarea aria-label="课堂材料" data-production-material rows="8" maxlength="60000" placeholder="上传视频或结束录音后，识别文字会自动填在这里。也可直接粘贴课堂笔记。">'+escapeHtml(draft.material || '')+'</textarea></label>'+
    '<div class="actions"><button type="button" class="secondary" data-speech-copy>复制识别文字</button><button type="button" class="ghost" data-speech-download>打开转写文件夹</button><button type="button" class="ghost" data-speech-timing>查看时间码</button></div>'+
    '<label class="production-check"><input type="checkbox" data-production-consent'+(draft.confirmedPublic?' checked':'')+'> 这份材料可公开，已经去除学生个人信息</label>'+
    '<div class="actions"><button class="primary" data-production-generate>生成文案和图片</button><button type="button" class="ghost" data-production-sample>查看材料填写示例</button></div><p class="production-notice hint" data-production-note role="status"></p>')+'</div>';
}

function productionNote(root,message,error=false){
  const element=root.querySelector('[data-production-note]');
  element.textContent=message;
  element.classList.toggle('inline-error',error);
}

function productionRequest(path,data){
  return Api.request(productionApi+path,data,{timeout:15000});
}

const productionStatusLabels={queued:'排队中',running:'处理中',uploading:'上传中',generating:'生成中',saving:'保存中',saved:'已保存',done:'已导出',failed:'剪辑未完成',review:'待确认',waiting:'等待 ChatCut',preview:'待保存'};

function productionRecordingStatus(row){
  if(row.status==='failed'&&(row.hasEquivalentDone||row.equivalentDone))return '这条曾失败，同源成片已完成';
  return productionStatusLabels[row.status]||row.status;
}

async function productionList(root){
  const kind=root.dataset.productionRoot;
  const select=root.querySelector('[data-production-history]');
  const rows=await productionRequest('/'+kind);
  if(!root.isConnected)return;
  if(kind==='recordings')productionRenderHistoryLinks(root,rows);
  const selected=kind==='recordings'?productionState.videoId:productionState.momentsId;
  select.replaceChildren(new Option(kind==='recordings'?'请选择录课':'请选择成品',''));
  for(const row of rows.filter(r=>kind!=='recordings'||r.purpose!=='transcript'))select.add(new Option(row.name+(row.clipPlan==='whole-video-cards-v1'?' · 整条视频':row.clipPlan?' · 按题型':'')+' · '+(kind==='recordings'?productionRecordingStatus(row):(productionStatusLabels[row.status]||row.status))+' · '+v2Date(row.updated),row.id));
  select.value=selected;
}

function productionPoll(root,id,delay=0,failures=0){
  clearTimeout(productionState.poll);
  if(!id || !root.isConnected)return;
  productionState.poll=setTimeout(async()=>{
    if(!root.isConnected)return;
    const kind=root.dataset.productionRoot;
    const isSelected=()=>root.isConnected&&(kind==='recordings'?productionState.videoId:productionState.momentsId)===id;
    try{
      const data=await productionRequest('/'+kind+'/'+id);
      if(!isSelected())return;
      const history=root.querySelector('[data-production-history]');
      const option=history?Array.from(history.options).find(item=>item.value===id):null;
      if(option){
        const name=kind==='recordings'?data.name+(data.clipPlan==='whole-video-cards-v1'?' · 整条视频':data.clipPlan?' · 按题型':''):(data.meta.topic||data.facts?.topic||(data.bundle?'学习反馈':data.reviewOnly?'课堂复习图':'朋友圈草稿'));
        option.textContent=name+' · '+(kind==='recordings'?productionRecordingStatus(data):(productionStatusLabels[data.status]||data.status))+' · '+v2Date(data.updated);
      }
      if(failures)productionNote(root,'已重新连上本机服务。');
      if(root.dataset.lastProduction!==(id+data.updated)){
        root.dataset.lastProduction=id+data.updated;
        if(kind==='recordings')productionRenderRecording(root,data);
        else productionRenderMoments(root,data);
        if(kind==='recordings'&&['done','failed'].includes(data.status))productionList(root).catch(()=>{});
      }
      if(['queued','uploading','running','generating','saving'].includes(data.status))productionPoll(root,id,1400);
    }catch(error){
      if(!isSelected())return;
      if(error.status!==404 && failures<5){
        productionNote(root,'正在重新连接本机服务，已提交的任务仍可从历史找回。');
        productionPoll(root,id,Math.min(1000*2**failures,8000),failures+1);
      }else productionNote(root,error.message,true);
    }
  },delay);
}

function productionBindHistory(root){
  const isVideo=root.dataset.productionRoot==='recordings';
  root.querySelector('[data-production-history]').onchange=event=>{
    productionSelectId(root.dataset.productionRoot,event.target.value);
    root.dataset.lastProduction='';
    root.querySelector('[data-production-result]').replaceChildren();
    productionPoll(root,event.target.value);
  };
  productionList(root).catch(error=>productionNote(root,error.message,true));
  productionPoll(root,isVideo?productionState.videoId:productionState.momentsId);
}

function productionChatcutPicker(root){
  const target=root.querySelector('[data-production-chatcut]');
  target.innerHTML='<details><summary>用 ChatCut 剪辑（选填）</summary><div data-chatcut-controls><p class="hint">普通录课使用本机 FFmpeg。</p></div></details>';
  const detail=target.querySelector('details'),controls=target.querySelector('[data-chatcut-controls]');
  let loaded=false,loading=false;
  async function load(){
    if(loading || loaded)return;
    loading=true;
    controls.textContent='正在检查 ChatCut 本机连接…';
    try {
      const projects=await productionRequest('/chatcut/projects');
      if(!root.isConnected)return;
      productionChatcutProjects(controls,projects,root);
      loaded=true;
    }catch(error){
      controls.innerHTML='<p class="hint">'+escapeHtml(error.message)+'</p><button type="button" class="secondary" data-chatcut-recheck>重新检查连接</button>';
      controls.querySelector('[data-chatcut-recheck]').onclick=load;
    }finally{loading=false;}
  }
  detail.ontoggle=()=>{if(detail.open)load();};
}

function productionChatcutProjects(controls,projects,root){
  controls.innerHTML='<p class="hint">ChatCut Desktop 已连接。录课通过本机导入，关闭云端转写。</p><label>ChatCut 项目<select data-chatcut-project><option value="">普通录课 · FFmpeg</option><option value="new-local">新建 ChatCut 本地项目</option></select></label><div data-chatcut-assets></div>';
  const project=controls.querySelector('[data-chatcut-project]');
  const assets=controls.querySelector('[data-chatcut-assets]');
  for(const item of projects)project.add(new Option(item.name,item.id));
  project.onchange=async()=>{
    assets.replaceChildren();
    if(!project.value||project.value==='new-local')return;
    const chosen=project.value;
    assets.textContent='正在读取素材…';
    try{
      const rows=await productionRequest('/chatcut/assets?projectId='+encodeURIComponent(chosen));
      if(project.value!==chosen)return;
      assets.innerHTML='<label>片头素材<select data-chatcut-intro><option value="">使用默认片头</option></select></label><label>片尾素材<select data-chatcut-outro><option value="">使用默认片尾</option></select></label>';
      for(const menu of assets.querySelectorAll('select'))for(const row of rows)menu.add(new Option(row.name,row.id));
    }catch(error){assets.textContent='素材读取失败';productionNote(root,error.message,true);}
  };
}

function productionBindRecording(){
  const root=document.querySelector('[data-production-root]');
  if(!root)return;
  root.dataset.lastProduction='';
  productionPoll(root,productionState.videoId);
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-history-open-folder]');
    if(!button||button.disabled)return;
    button.disabled=true;
    try{
      const id=button.dataset.recordId,clipId=button.dataset.clipId;
      const opened=await productionRequest('/recordings/'+id+'/open-folder',{clipId});
      toast('已打开文件夹：'+(opened.opened||''));
    }catch(error){toast(error.message||'打开文件夹失败');}
    finally{button.disabled=false;}
  });
  const input=root.querySelector('[data-production-file]'), drop=root.querySelector('[data-production-drop]');
  const upload=async file=>{
    if(!file||input.disabled)return;
    input.disabled=true;
    drop.setAttribute('aria-busy','true');
    try{
      productionNote(root,'正在上传到本机…');
      const draft=await productionRequest('/recordings',{name:file.name,size:file.size,meta:{}});
      const result=await productionUpload(draft.id,file,percent=>{if(root.isConnected)productionNote(root,'上传到本机 '+percent+'%');});
      productionSelectId('recordings',result.id);
      if(root.isConnected){
        await productionList(root).catch(()=>{});
        productionNote(root,'视频已上传，后台开始处理。');
        productionPoll(root,result.id);
      }
    }catch(error){if(root.isConnected)productionNote(root,error.message,true);}
    finally{input.disabled=false;input.value='';drop.removeAttribute('aria-busy');}
  };
  input.onchange=()=>upload(input.files[0]);
  for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('is-dragging');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('is-dragging'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('is-dragging');upload(e.dataTransfer.files[0]);});
  productionBindHistory(root);
}

function productionUpload(id,file,progress){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('PUT',productionApi+'/recordings/'+id+'/file');
    xhr.setRequestHeader('Content-Type','application/octet-stream');
    xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.floor(e.loaded/e.total*100));};
    xhr.onerror=xhr.onabort=()=>reject(new Error('上传中断，请重新选择文件'));
    xhr.onload=()=>{
      let body;
      try{body=JSON.parse(xhr.responseText);}catch{reject(new Error('本机服务返回了无法识别的结果'));return;}
      if(xhr.status>=200&&xhr.status<300)resolve(body);
      else reject(new Error(body.error || '上传失败，请重试'));
    };
    xhr.send(file);
  });
}

function productionSeccode(value){
  const ms=Math.round(Number(value)*1000),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;
  return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0');
}

function productionHistoryDuration(value){
  const seconds=Math.max(0,Math.round(Number(value)||0)),h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;
  return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':');
}

function productionRenderHistoryLinks(root,rows){
  const list=root.querySelector('[data-production-history-items]'),count=root.querySelector('[data-production-history-count]');
  if(!list||!count)return;
  const seenSources=new Set(),outputs=[];
  for(const row of rows)for(const video of row.outputs||[]){
    if(video.wholeVideo!==true)continue;
    const key=video.sourceKey||video.fileUrl||video.recordId+':'+video.clipId;
    if(!seenSources.has(key)){seenSources.add(key);outputs.push(video);}
  }
  count.textContent='共 '+outputs.length+' 条完整成片';
  if(!outputs.length){list.innerHTML='<li class="production-history-empty">完整成片完成后会显示在这里；旧版分段任务保留在“查看处理记录与进度”中。</li>';return;}
  list.innerHTML=outputs.map(video=>'<li class="production-history-item"><div class="production-history-main"><a href="'+escapeAttr(video.fileUrl)+'" target="_blank" rel="noopener">'+escapeHtml(video.name||'课堂成片')+'</a><span class="production-history-duration">时长 '+productionHistoryDuration(video.duration)+'</span></div><button type="button" class="ghost" data-history-open-folder data-record-id="'+escapeAttr(video.recordId)+'" data-clip-id="'+escapeAttr(video.clipId)+'">打开文件夹</button></li>').join('');
}

function productionRenderRecording(root,data){
  const result=root.querySelector('[data-production-result]');
  const route='/recordings/'+data.id, base=productionApi+route;
  const busy=['uploading','queued','running','generating','saving'].includes(data.status);
  const activePlayers=Array.from(result.querySelectorAll('video')).some(v=>!v.paused&&!v.ended);
  if(activePlayers&&busy){root.dataset.lastProduction='';return;}
  const stages={queued:'正在排队处理…',uploading:'正在接收视频…',running:'正在处理视频…',generating:'正在处理视频…',saving:'正在保存成片…'};
  if(busy){
    const names=['读取原视频','转写本视频讲解','保留并剪辑原视频画面','按时间段绘图卡并合成外框与人声','校验并保存'];
    const current=data.processing||{};
    const step=Number(current.step??(data.stage==='提取讲解'?1:data.stage==='整理本视频课堂图卡'?2:data.stage==='导出片段'?3:0));
    const p=data.segmentProgress;
    let detail=current.detail||'';
    let percent=current.percent!==null&&current.percent!==undefined&&Number.isFinite(Number(current.percent))?Math.max(0,Math.min(100,Number(current.percent))):null;
    if(data.stage==='提取讲解'&&p){
      const doneSeconds=Number(p.completedSeconds||0),totalSeconds=Number(p.totalSeconds||data.videoDuration||0);
      detail='语音转写：已完成 '+p.done+' / '+p.total+' 段'+(p.done<p.total?'，正在识别第 '+Math.min(p.done+1,p.total)+' 段':'')+
        (totalSeconds?' · 已覆盖 '+productionSeccode(doneSeconds)+' / '+productionSeccode(totalSeconds):'');
      percent=null;
    }else if(current.total>0&&Number.isFinite(Number(current.done))){
      detail=current.detail||('已完成 '+current.done+' / '+current.total+' '+(current.unit||'项'));
      if(percent===null)percent=Math.floor(Number(current.done)/Number(current.total)*100);
    }
    const progress=percent===null?'':'<div class="production-progress"><progress max="100" value="'+percent+'" aria-label="'+percent+'%"></progress><span>'+percent+'%</span></div>';
    const list=names.map((name,index)=>'<li class="'+(index<step?'is-done':index===step?'is-current':'')+'"><span>'+(index<step?'✓':index+1)+'</span>'+name+'</li>').join('');
    result.innerHTML='<section class="production-progress-card"><div class="production-status"><strong>'+escapeHtml(current.stage||stages[data.status]||'正在处理视频…')+'</strong><span>'+(step+1)+' / 5</span></div>'+progress+
      '<p class="production-progress-detail">'+escapeHtml(detail||'任务已提交，后台仍在处理；可从“查看已处理视频”继续看进度。')+'</p><ol class="production-step-list">'+list+'</ol>'+productionRenderProcessGuide(data)+'</section>';
    return;
  }
  const clip=data.clips.find(item=>item.version);
  if(data.status==='done'&&clip){
    const v=clip.version;
    const folder=data.outputFolderPath||data.archiveFolderPath||data.workingFolderPath||'';
    result.innerHTML='<section class="production-finished"><h3>成片已完成，可直接播放</h3><video class="production-player" controls playsinline preload="metadata" src="'+escapeAttr(v.fileUrl||base+'/clips/'+encodeURIComponent(clip.id)+'/file')+'"></video>'+productionRenderVideoSummary(data,v)+
      '<details class="production-process-details"><summary>查看处理步骤与参数</summary>'+productionRenderProcessGuide(data,true)+'</details>'+productionFolderAddress(folder)+
      '<button type="button" class="secondary" data-clip-open-folder="'+escapeAttr(clip.id)+'" data-clip-record-id="'+escapeAttr(clip.outputRecordId||data.id)+'">打开本机成片文件夹</button><p class="hint">WPS 云文档不会自动同步；如需云端预览，请在「我的云文档 → 视频剪辑 → 剪辑后」查看已上传的成片。</p></section>';
  }else if(['failed','waiting'].includes(data.status)&&data.equivalentDone){
    const recovered=data.equivalentDone,version=recovered.version;
    const failed=data.error||data.clips.find(item=>item.status==='failed'&&item.error)?.error||'最终成片校验未通过';
    const failureStage=data.failureStage||data.clips.find(item=>item.status==='failed'&&item.error)?.failureStage||(/校验|时长|比例|音视频流/.test(failed)?'成片完整性校验':data.stage||'视频导出');
    const folder=recovered.outputFolderPath||data.outputFolderPath||'';
    result.innerHTML='<section class="production-finished"><h3>这次尝试失败，但同一视频已有成功成片</h3><p class="hint">失败环节：'+escapeHtml(failureStage)+'。原因：'+escapeHtml(failed)+'。这是较早的一次处理记录；同一原视频的后续任务已成功完成，可以直接播放。</p><video class="production-player" controls playsinline preload="metadata" src="'+escapeAttr(version.fileUrl)+'"></video>'+productionRenderVideoSummary({...data,size:data.size},version)+productionFolderAddress(folder)+'<button type="button" class="secondary" data-clip-open-folder="'+escapeAttr(recovered.clipId)+'" data-clip-record-id="'+escapeAttr(recovered.id)+'">打开成功成片文件夹</button></section>';
  }else if(['failed','waiting'].includes(data.status)){
    const failed=data.error||data.clips.find(item=>item.status==='failed'&&item.error)?.error||'最终成片校验未通过';
    const failureStage=data.failureStage||data.clips.find(item=>item.status==='failed'&&item.error)?.failureStage||(/校验|时长|比例|音视频流/.test(failed)?'成片完整性校验':data.stage||'视频导出');
    const folder=data.archiveFolderPath||data.outputFolderPath||data.workingFolderPath||'';
    result.innerHTML='<section class="production-failed"><h3>本次成片未通过检查</h3><p class="inline-error">失败环节：'+escapeHtml(failureStage)+'；原因：'+escapeHtml(failed)+'</p><p class="hint">任务尚未生成可用成片；原视频仍保留在本机。可查看文件夹地址、打开文件夹或重试剪辑。</p>'+productionFolderAddress(folder)+productionRenderProcessGuide(data)+'<button type="button" class="primary" data-production-retry>重试剪辑</button>'+(data.hasSource?'<button type="button" class="secondary" data-clip-open-folder data-clip-record-id="'+escapeAttr(data.id)+'">打开原片与处理文件夹</button>':'')+'</section>';
  }else{
    result.innerHTML='<p class="inline-error">本次没有找到成片，请重新上传视频。</p>';
  }
  v2Action('[data-clip-open-folder]',async el=>{
    const recordId=el.dataset.clipRecordId||data.id;
    const opened=await productionRequest('/recordings/'+recordId+'/open-folder',{clipId:el.dataset.clipOpenFolder||''});
    toast('已打开文件夹：'+(opened.opened||data.outputFolderPath||''));
  },result);
  v2Action('[data-clip-copy-folder]',async el=>{
    await navigator.clipboard.writeText(el.dataset.clipCopyFolder);
    toast('文件夹地址已复制');
  },result);
  v2Action('[data-production-retry]',async()=>{await productionRequest(route+'/retry',{});productionPoll(root,data.id);},result);
}

function productionFolderAddress(path){
  if(!path)return '<p class="hint">成片文件夹地址将在本机归档成功后显示。</p>';
  return '<div class="production-folder-address"><strong>文件夹地址</strong><code>'+escapeHtml(path)+'</code><button type="button" class="ghost" data-clip-copy-folder="'+escapeAttr(path)+'">复制地址</button></div>';
}

function productionFileSize(bytes){
  const size=Number(bytes||0);
  if(!Number.isFinite(size)||size<=0)return '文件大小待读取';
  return size>=1024**3?(size/1024**3).toFixed(2)+' GB':(size/1024**2).toFixed(1)+' MB';
}

function productionRenderVideoSummary(data,version){
  const duration=Number(version.duration||0),source=Number(version.sourceDuration||data.videoDuration||0),body=Number(version.bodyDuration||0);
  const sourceBytes=Number(version.sourceSizeBytes||data.size||0),outputBytes=Number(version.sizeBytes||0);
  const delta=sourceBytes>0&&outputBytes>0?Math.round((1-outputBytes/sourceBytes)*100):null;
  const sizeCompare=delta===null?'':delta>=0?' · 比原片小 '+delta+'%':' · 比原片大 '+Math.abs(delta)+'%';
  const processingSeconds=Number(version.elapsed||0)/1000;
  const elapsedLabel=processingSeconds>=60?Math.round(processingSeconds/60)+' 分钟':processingSeconds>0?'不足 1 分钟':'记录中';
  return '<dl class="production-video-summary"><div><dt>原视频时长</dt><dd>'+productionSeccode(source)+'</dd></div><div><dt>保留讲解时长</dt><dd>'+productionSeccode(body||source)+'</dd></div><div><dt>最终成片时长</dt><dd>'+productionSeccode(duration)+'</dd></div><div><dt>原片大小</dt><dd>'+productionFileSize(sourceBytes)+'</dd></div><div><dt>成片大小</dt><dd>'+productionFileSize(outputBytes)+escapeHtml(sizeCompare)+'</dd></div><div><dt>右侧图卡</dt><dd>'+Number(version.knowledgeCards||0)+' 张</dd></div><div><dt>导出耗时</dt><dd>'+elapsedLabel+'</dd></div><div><dt>输出方式</dt><dd>'+escapeHtml(version.mode||'本机 FFmpeg')+'</dd></div></dl>';
}

function productionRenderProcessGuide(data,complete=false){
  const steps=['读取原视频时长和画面规格','只转写这条视频的讲解，不查询内部题库','保留原题、手写与讲解画面，准备成片主体','按约一分钟或讲解转折绘制图卡，合成亮色物理外框并轻度处理人声','检查成片音画与时长，写入本机视频文件夹'];
  const step=complete?5:Number(data.processing?.step??0);
  return '<ol class="production-process-guide">'+steps.map((label,index)=>'<li class="'+(index<step?'is-done':index===step&&!complete?'is-current':'')+'"><span>'+(index<step?'✓':index+1)+'</span>'+label+'</li>').join('')+'</ol>';
}

function productionEditSegments(root,data){
  const dlg=v2Dialog('调整分段','<p class="hint">可删去误判的分段，也可把相邻讲解合为一条。每条保留所选时间内的原声和画面。原片共 '+productionSeccode(data.videoDuration)+'。</p>'+
    '<div class="production-segment-list" data-segment-list></div>'+
    '<p class="inline-error" role="alert" data-segment-error hidden></p>'+
    '<div class="actions"><button type="button" class="secondary" data-segment-add>添加片段</button>'+
    '<button type="button" class="primary" data-segment-save>保存分段并导出</button></div>');
  const list=dlg.querySelector('[data-segment-list]');
  const add=({id='',title='',start=0,end=data.videoDuration,intro='',outro=''}={})=>{
    const section=document.createElement('fieldset');
    section.className='production-segment-row';
    section.dataset.segmentId=id;
    section.innerHTML='<label>标题<input data-segment-field="title" maxlength="90" value="'+escapeAttr(title)+'"></label>'+
      '<div class="production-layout"><label>开始（秒）<input data-segment-field="start" type="number" step="0.001" min="0" value="'+start.toFixed(3)+'"></label>'+
      '<label>结束（秒）<input data-segment-field="end" type="number" step="0.001" min="0" value="'+end.toFixed(3)+'"></label></div>'+
      '<label>片头问题<input data-segment-field="intro" maxlength="100" value="'+escapeAttr(intro)+'"></label>'+
      '<label>片尾方法<input data-segment-field="outro" maxlength="100" value="'+escapeAttr(outro)+'"></label>'+
      '<button type="button" class="ghost" data-segment-remove>移出这条</button>';
    section.querySelector('[data-segment-remove]').onclick=()=>section.remove();
    list.append(section);
    return section;
  };
  for(const clip of data.clips)add(clip);
  if(!data.clips.length)add();
  v2Action('[data-segment-add]',()=>add().querySelector('input').focus(),dlg);
  v2Action('[data-segment-save]',async()=>{
    const clips=Array.from(list.children,row=>({id:row.dataset.segmentId,
      ...Object.fromEntries(Array.from(row.querySelectorAll('[data-segment-field]'),el=>[el.dataset.segmentField,el.value]))}));
    try{
      await productionRequest('/recordings/'+data.id+'/segments',{updated:data.updated,clips});
      dlg.close();
      productionPoll(root,data.id);
    }catch(error){
      const info=dlg.querySelector('[data-segment-error]');
      info.hidden=false;
      info.textContent=error.message;
    }
  },dlg);
}

function productionEditClip(root,data,clip){
  const classes=['力学计算','电学计算','热学计算','作图与图像','实验探究','知识辨析','待确认'];
  if(clip.group&&!classes.includes(clip.group))classes.unshift(clip.group);
  const options=classes.map(group=>'<option'+(group===(clip.group||'待确认')?' selected':'')+'>'+escapeHtml(group)+'</option>').join('');
  const dlg=v2Dialog('调整这条片段','<label>标题<input data-clip-title maxlength="90" value="'+escapeAttr(clip.title)+'"></label>'+
    '<div class="production-layout"><label>原片开始（秒）<input data-clip-start type="number" step="0.001" min="0" value="'+clip.start.toFixed(3)+'"></label>'+
    '<label>原片结束（秒）<input data-clip-end type="number" step="0.001" min="0" max="'+data.videoDuration+'" value="'+clip.end.toFixed(3)+'"></label></div>'+
    '<div class="production-layout"><label>题型分组<select data-clip-group>'+options+'</select></label>'+
    '<label>具体题型<input data-clip-question-type maxlength="42" value="'+escapeAttr(clip.questionType||'')+'"></label></div>'+
    '<label>考点<input data-clip-tested maxlength="90" value="'+escapeAttr(clip.tested||'')+'"></label>'+
    '<label>片头问题<input data-clip-intro maxlength="100" value="'+escapeAttr(clip.intro)+'"></label>'+
    '<label>片尾方法<input data-clip-outro maxlength="100" value="'+escapeAttr(clip.outro)+'"></label>'+
    '<label class="production-check"><input type="checkbox" data-clip-share'+(clip.internal?'':' checked')+'> 已核查学生信息和公开许可</label>'+
    '<button type="button" class="primary" data-clip-save>保存并导出这条</button>');
  v2Action('[data-clip-save]',async()=>{
    const value=k=>dlg.querySelector('[data-clip-'+k+']').value;
    await productionRequest('/recordings/'+data.id+'/clips/'+clip.id,{title:value('title'),start:value('start'),end:value('end'),
      intro:value('intro'),outro:value('outro'),group:value('group'),questionType:value('question-type'),tested:value('tested'),publicApproved:dlg.querySelector('[data-clip-share]').checked});
    dlg.close();productionPoll(root,data.id);
  },dlg);
}

function productionBindSpeech(root,material,consent,update){
  const input=root.querySelector('[data-speech-file]'),drop=root.querySelector('[data-speech-drop]'),
    select=root.querySelector('[data-speech-history]'),note=root.querySelector('[data-speech-note]'),
    actions=root.querySelector('[data-speech-actions]'),mic=root.querySelector('[data-speech-mic]'),
    copy=root.querySelector('[data-speech-copy]'),reveal=root.querySelector('[data-speech-download]'),
    timing=root.querySelector('[data-speech-timing]'),auto=root.querySelector('[data-speech-auto]');
  let transcript, selection=0;
  const show=(message,error=false)=>{note.textContent=message;note.classList.toggle('inline-error',error);};
  const refresh=()=>{
    copy.disabled=!material.value.trim();
    reveal.disabled=!transcript;
    reveal.title=transcript?'在 Finder 中打开这次转写所在文件夹':'选择并完成语音识别后可打开转写文件夹';
    timing.disabled=!transcript;
  };
  const openTranscriptFolder=async()=>{
    if(!transcript?.id)throw new Error('请先选择一条已完成识别的录音');
    await productionRequest('/recordings/'+transcript.id+'/open-folder',{transcript:true});
    toast('已在 Finder 中打开转写文件夹');
  };
  material.addEventListener('input',refresh);
  refresh();
  const list=async()=>{
    const rows=await productionRequest('/recordings');
    if(!root.isConnected)return;
    select.replaceChildren(new Option('选择已上传的录课或录音',''));
    for(const row of rows)select.add(new Option(row.name+' · '+(row.purpose==='transcript'?row.stage:'录课快剪'),row.id));
    select.value=productionState.speechId;
  };
  const use=()=>{
    const prior=productionState.feedbackInput.recordingId;
    if(prior!==transcript.id)consent.checked=false;
    material.value=transcript.text.slice(0,60_000);
    root.dataset.speechSource=transcript.id;
    update();refresh();
    show('语音识别完成 · '+transcript.cues.length+' 段'+(transcript.text.length>60_000?' · 已填前 60000 字，完整记录可下载':''));
  };
  const poll=async(id,initialMaterial,ticket,failures=0)=>{
    const current=()=>root.isConnected&&productionState.speechId===id&&selection===ticket;
    if(!id||!current())return;
    try{
      const data=await productionRequest('/recordings/'+id);
      if(!current())return;
      const entry=Array.from(select.options).find(option=>option.value===id);
      if(entry)entry.textContent=data.name+' · '+(data.purpose==='transcript'?data.stage:'录课快剪');
      const pending=['draft','queued','running','uploading'].includes(data.status);
      if(pending&&data.elapsed?.transcript==null){
        const p=data.segmentProgress;
        show(data.stage+(p&&data.stage==='提取讲解'?' '+p.done+'/'+p.total+' 段':'')+'…');
        productionState.speechPoll=setTimeout(()=>poll(id,initialMaterial,ticket),1200);return;
      }
      if(data.feedbackId&&!productionState.momentsId){
        productionSelectId('moments',data.feedbackId);
        root.dataset.lastProduction='';
        productionList(root).catch(()=>{});
        productionPoll(root,data.feedbackId);
      }
      try{
        const next=await productionRequest('/recordings/'+id+'/transcript');
        if(!current())return;
        transcript={...next,id,name:data.name};
      }catch(error){
        if(!current())return;
        if(error.status!==409)throw error;
        show(data.error || '这条记录没有可用转写。请选择其他录音，或重新识别。',true);
        if(data.hasSource){
          const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='重试语音识别';
          button.onclick=async()=>{button.disabled=true;try{await productionRequest('/recordings/'+id+'/retry',{});if(current()){actions.replaceChildren();poll(id,material.value,ticket);}}catch(e){if(current())show(e.message,true);button.disabled=false;}};
          actions.replaceChildren(button);
        }
        return;
      }
      actions.replaceChildren();
      refresh();
      const seconds=(Number(data.elapsed?.transcript || 0)/1000).toFixed(1);
      if(root.dataset.speechSource===id){
        show('语音识别完成 · '+transcript.cues.length+' 段 · '+(data.transcriptCached?'复用已有转写':seconds+' 秒'));
      }else if(!material.value || material.value===initialMaterial&&root.dataset.speechSource){
        use();
        show(note.textContent+' · '+(data.transcriptCached?'复用已有转写':seconds+' 秒'));
      }else{
        show('识别完成。下方已有编辑中的课堂材料。');
        const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='用这次转写替换课堂材料';
        button.onclick=()=>{use();button.remove();};actions.append(button);
        const full=document.createElement('button');full.type='button';full.className='ghost';full.textContent='打开完整转写文件夹';
        full.onclick=()=>openTranscriptFolder().catch(error=>toast(error.message||'打开文件夹失败','error'));actions.append(full);
      }
      if(data.feedbackId)show(note.textContent+' · 查看下方学习反馈成品');
      // Repetition is presented as an optional, reversible edit; the source transcript remains intact.
      const hasRepeat=/(?:([^\n，。！？,.!?]{4,35}?)(?:[\s，。！？,.!?]*\1){3,})/u.test(transcript.text);
      if(hasRepeat){
        const clean=document.createElement('button');clean.type='button';clean.className='secondary';clean.textContent='折叠疑似重复内容';
        clean.onclick=()=>{
          if(root.dataset.speechSource!==id){show('请先将这次转写载入课堂材料，再整理重复内容。',true);return;}
          const pattern=/([^\n，。！？,.!?]{4,35}?)(?:[\s，。！？,.!?]*\1){3,}/gu;
          let count=0;
          material.value=material.value.replace(pattern,(_,phrase)=>{count++;return phrase+'【重复内容已折叠，请回听核对】';});
          material.dispatchEvent(new Event('input',{bubbles:true}));
          show(count?'已折叠 '+count+' 处疑似重复，请回听核对；原始转写可下载。':'当前文字中没有可折叠的连续重复。');
        };
        const original=document.createElement('button');original.type='button';original.className='ghost';original.textContent='打开原始转写文件夹';
        original.onclick=()=>openTranscriptFolder().catch(error=>toast(error.message||'打开文件夹失败','error'));
        actions.append(clean,original);
        show(note.textContent+' · 检测到疑似重复，请核对');
      }
      if(/\.(mp4|mov)$/i.test(data.name)){
        const url=productionApi+'/recordings/'+data.id+'/file';
        const preview=document.createElement('button');preview.type='button';preview.className='ghost';preview.textContent='预览原片';
        preview.onclick=()=>{const panel=v2Dialog('原片预览','<video class="production-player" controls playsinline preload="metadata"></video>');panel.querySelector('video').src=url;};
        const sourceFolder=document.createElement('button');sourceFolder.type='button';sourceFolder.className='ghost';sourceFolder.textContent='打开原片所在文件夹';
        sourceFolder.onclick=async()=>{
          try{await productionRequest('/recordings/'+data.id+'/open-folder',{});toast('已在 Finder 中打开原片所在文件夹');}
          catch(error){toast(error.message||'打开文件夹失败','error');}
        };
        actions.append(preview,sourceFolder);
      }
    }catch(error){
      if(!current())return;
      show(error.message,true);
      if(failures<3)productionState.speechPoll=setTimeout(()=>poll(id,initialMaterial,ticket,failures+1),2500);
    }
  };
  const watch=(id)=>{
    clearTimeout(productionState.speechPoll);transcript=null;actions.replaceChildren();refresh();
    productionSelectId('speech',id);
    const ticket=++selection;
    if(id)poll(id,material.value,ticket);
    else show('');
  };
  select.onchange=()=>watch(select.value);
  list().then(()=>{if(root.isConnected&&select.value)watch(select.value);}).catch(error=>show(error.message,true));
  const upload=async(file)=>{
    if(!file)return;
    if(productionState.speechUpload){show('文件正在上传，请稍后再添加下一份。',true);return;}
    productionState.speechUpload=true;input.disabled=true;drop.setAttribute('aria-busy','true');
    try{
      clearTimeout(productionState.speechPoll);
      selection++;
      show('正在上传到本机…');
      const draft=await productionRequest('/recordings',{name:file.name,size:file.size,meta:productionReadMeta(root),purpose:'transcript',autoFeedback:auto.checked});
      const uploaded=await productionUpload(draft.id,file,percent=>show('正在上传到本机 '+percent+'%'));
      productionSelectId('speech',uploaded.id);
      const mounted=root.isConnected?root:document.querySelector('[data-production-root="moments"]');
      if(uploaded.autoFeedback){
        productionSelectId('moments','');
        if(mounted===root){
          clearTimeout(productionState.poll);
          root.dataset.lastProduction='';
          root.querySelector('[data-production-history]').value='';
          root.querySelector('[data-production-result]').textContent='语音识别完成后，将按本课内容生成资料包并标出待核项。';
        }
      }
      if(mounted===root){
        show('上传完成，正在识别语音…');
        watch(uploaded.id);list().catch(()=>{});
      }else if(mounted)render();
    }catch(error){show(error.message,true);}
    finally{productionState.speechUpload=false;input.disabled=false;input.value='';drop.removeAttribute('aria-busy');}
  };
  input.onchange=()=>upload(input.files[0]);
  for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('is-dragging');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('is-dragging'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('is-dragging');upload(e.dataTransfer.files[0]);});
  mic.onclick=async()=>{
    if(productionState.microphone){productionState.microphone.stop();return;}
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder!=='function'){
      show('这个浏览器无法录音。请在 Chrome 或 Safari 打开工作台，或直接上传录音文件。',true);return;
    }
    let stream,permissionTimer,permissionExpired=false;
    mic.disabled=true;
    show('正在等待麦克风权限，请在浏览器提示中选择允许。');
    try{
      const request=navigator.mediaDevices.getUserMedia({audio:true}).then(result=>{
        if(permissionExpired || !root.isConnected)result.getTracks().forEach(track=>track.stop());
        return result;
      });
      const timeout=new Promise((_,reject)=>{
        permissionTimer=setTimeout(()=>{
          permissionExpired=true;
          reject(new Error('等待麦克风权限超时。请检查浏览器或系统权限后重试。'));
        },45000);
      });
      stream=await Promise.race([request,timeout]);
      clearTimeout(permissionTimer);
      if(!root.isConnected){stream.getTracks().forEach(track=>track.stop());return;}
      const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(value=>MediaRecorder.isTypeSupported(value));
      const recorder=new MediaRecorder(stream,type?{mimeType:type}:undefined),parts=[];
      const started=Date.now();
      let timer,failed=false;
      const stop=()=>{if(recorder.state!=='inactive')recorder.stop();stream.getTracks().forEach(track=>track.stop());};
      productionState.microphone={root,stop};
      recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      recorder.onerror=()=>{failed=true;show('录音中断，请重新开始。',true);stop();};
      recorder.onstop=()=>{
        productionState.microphone=null;clearInterval(timer);
        stream.getTracks().forEach(track=>track.stop());
        mic.textContent='开始录音';mic.setAttribute('aria-pressed','false');
        if(failed)return;
        if(!parts.length||Date.now()-started<650){show('录音太短，请录完一句完整的话再结束。',true);return;}
        const mime=recorder.mimeType||parts[0].type;
        const ext=mime.includes('mp4')?'m4a':mime.includes('ogg')?'ogg':'webm';
        upload(new File(parts,'麦克风录音_'+new Date(started).toISOString().slice(0,19).replaceAll(':','-')+'.'+ext,{type:mime}));
      };
      recorder.start(1000);
      mic.textContent='结束录音并识别';mic.setAttribute('aria-pressed','true');show('正在录音 00:00');
      timer=setInterval(()=>{
        const n=Math.floor((Date.now()-started)/1000);
        show('正在录音 '+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'));
        if(n>=1800)stop();
      },500);
    }catch(error){
      clearTimeout(permissionTimer);
      productionState.microphone=null;stream?.getTracks().forEach(track=>track.stop());
      show(permissionExpired?error.message:error.name==='NotAllowedError'
        ?'麦克风未获允许。请在浏览器网站设置和 macOS 系统设置的「隐私与安全性 → 麦克风」中允许浏览器，再重试。'
        :'麦克风无法启动，请检查输入设备或上传文件。',true);
    }finally{mic.disabled=false;}
  };
  v2Action('[data-speech-copy]',async el=>{await navigator.clipboard.writeText(material.value);el.textContent='已复制';},root);
  v2Action('[data-speech-download]',openTranscriptFolder,root);
  v2Action('[data-speech-timing]',()=>v2Dialog('识别文字与时间码','<ol class="production-transcript">'+transcript.cues.map(c=>
    '<li><time>'+productionSeccode(c.start)+'</time> '+escapeHtml(c.text)+'</li>').join('')+'</ol>'),root);
}

function productionBindMoments(){
  const root=document.querySelector('[data-production-root]');
  if(!root)return;
  const material=root.querySelector('[data-production-material]'),consent=root.querySelector('[data-production-consent]');
  root.dataset.speechSource=productionState.feedbackInput.recordingId||'';
  const update=()=>{
    productionState.feedbackInput={...productionReadMeta(root),material:material.value,confirmedPublic:consent.checked,recordingId:root.dataset.speechSource};
    try{sessionStorage.setItem('physics-production-feedback-draft',JSON.stringify(productionState.feedbackInput));}catch{}
  };
  root.addEventListener('input',update);root.addEventListener('change',update);
  productionLoadContext(root,productionState.feedbackInput).catch(error=>productionNote(root,error.message,true));
  productionBindHistory(root);
  productionBindSpeech(root,material,consent,update);
  v2Action('[data-production-sample]',()=>v2Dialog('课堂材料填写示例',
    '<p class="hint">这些字段可直接写进课堂材料。模型暂不可用时，系统也能按这样的笔记生成。</p>'+
    '<p>主题：比热容。<br>问题：为什么要比较水和油各自升温多少？<br>代表题条件：水和油的质量相同，用相同加热器加热相同时间。<br>第一步：先控制质量和加热条件，再比较温度变化。<br>结论：吸热量近似相同时，升温较少的一方比热容更大。<br>易错点：把末温当作升高的温度。<br>家长可以问：升温更少说明什么？</p>'),root);
  v2Action('[data-production-use-lesson]',()=>{
    const id=root.querySelector('[data-production-lesson]').value;
    const selected=productionState.context?.lessons.find(l=>l.sessionId===id);
    if(selected?.material){material.value=selected.material;delete root.dataset.speechSource;consent.checked=false;material.dispatchEvent(new Event('input',{bubbles:true}));material.focus();}
  },root);
  v2Action('[data-production-generate]',async()=>{
    update();
    if(!consent.checked){productionNote(root,'请先确认这份材料可公开，已经去除学生个人信息。',true);consent.focus();return;}
    const draft=productionState.feedbackInput;
    try{
      productionNote(root,'正在生成课堂要点和配图…');
      const result=await productionRequest('/moments',{material:draft.material,confirmedPublic:true,meta:productionReadMeta(root),recordingId:draft.recordingId});
      productionSelectId('moments',result.id);
      productionNote(root,'已提交。请在下方查看生成进度。');
      await productionList(root);productionPoll(root,result.id);
    }catch(error){productionNote(root,error.message,true);}
  },root);
}

function productionRenderMoments(root,data){
  const result=root.querySelector('[data-production-result]'),route='/moments/'+data.id;
  const busy=['generating','saving'].includes(data.status);
  const last=data.versions.at(-1);
  const bundle=data.bundle;
  const hasBundle=bundle&&last?.id&&last.docxPath&&last.pngPath&&last.txtPath;
  const downloads=hasBundle?[
    ['report','学习反馈报告（Word）',last.docxPath],['review','课堂复习图（PNG）',last.pngPath],
    ['copy','朋友圈文案（TXT）',last.txtPath],['moments','朋友圈配图（PNG）',last.momentsImagePath],['parent','家长反馈稿（TXT）',last.parentPath],
    ['group','年级群稿（TXT）',last.groupPath],['quiz','课后自测题单（TXT）',last.practicePath],['poster',data.classroom?'家长反馈图（PNG）':'朋友圈配图（PNG）',last.promoPath]
  ].filter(([, ,path])=>path):[];
  const labels=bundle
    ?{generating:'正在按本课内容整理课堂资料',saving:'正在保存本课资料包',saved:'本课资料包已保存',preview:'预览已更新，待保存',failed:'课堂资料生成失败'}
    :data.reviewOnly
    ?{generating:'正在整理知识点与例题',saving:'正在保存课堂复习图',saved:'课堂复习图已保存',preview:'复习图已更新，待保存',failed:'复习图需要补充或重试'}
    :{generating:'正在生成课堂要点和配图',saving:'正在保存文案和图片',saved:'已保存',preview:'配图已更新，待保存',failed:'需要处理后重试'};
  const reviewImage=data.preview?productionImageCard(data.classroom?'复习图':'知识点与做题步骤',productionApi+route+'/preview?v='+data.preview,last?.id||''):'';
  result.innerHTML='<div class="production-status"><strong>'+escapeHtml(data.analysisStage||labels[data.status]||data.status)+'</strong>'+
    (last?'<span>'+escapeHtml([last.dateSource,last.date,'共保存 '+data.versions.length+' 版'].filter(Boolean).join(' · '))+'</span>':'')+'</div>'+
    (hasBundle?'<div class="actions" aria-label="课堂成品所在文件夹">'+downloads.map(([file,label])=>'<button type="button" class="ghost" data-production-open-file="'+file+'" data-version="'+escapeAttr(last.id)+'">'+label+' · 打开位置</button>').join('')+'</div>':'')+
    (data.factSource?'<p class="hint">'+escapeHtml([data.factSource,data.factModel,data.promptVersion||data.analysis?.promptVersion,data.analysis?.tokens!=null?'本次 '+data.analysis.tokens+' tokens':''].filter(Boolean).join(' · '))+'</p>':'')+
    (data.reviewSuggested?'<p class="hint">'+(data.reviewOnly?'转写自动整理。使用前请核对题意、公式与单位。':'请先核对题意、公式与单位，再保存这组图文。')+'</p>':'')+
    (data.reviewRanges?.length?'<p class="hint">录音依据 '+data.reviewRanges.map(r=>productionSeccode(r.start).slice(0,8)+'–'+productionSeccode(r.end).slice(0,8)).join('、')+'</p>':'')+
    (data.aiIssue&&!data.error?'<p class="hint">'+escapeHtml(data.aiIssue)+'</p>':'')+
    (data.error?'<p class="inline-error">'+escapeHtml((data.failureStage?data.failureStage+'：':'')+data.error)+'</p>':'')+
    (data.errorCode==='deepseek_not_configured'?'<a class="production-link" href="/?view=ai&amp;reanalyze='+encodeURIComponent(data.id)+'">配置 DeepSeek API</a>':'')+
    (data.reviewOnly&&!data.body&&reviewImage?'<div class="production-preview">'+reviewImage+'</div>':'')+
    (data.body?'<div class="production-preview"><div class="production-images">'+
      (reviewImage?reviewImage+
       (data.hasPromo?productionImageCard(data.classroom?'家长反馈图':'朋友圈配图',productionApi+route+'/promo?v='+data.preview,last?.id||''):'')+
       (data.hasMomentsImage?productionImageCard('朋友圈配图',productionApi+route+'/moments-image?v='+data.preview,last?.id||''):''):'<p class="hint">图片生成后显示在这里</p>')+
      '</div><div class="production-copy"><label>朋友圈文案'+(bundle?'（可编辑）':'')+'<textarea aria-label="朋友圈文案" rows="8" data-production-copytext '+(busy||(bundle&&!data.classroom)?'readonly':'')+'>'+escapeHtml(data.body)+'</textarea></label><div class="actions"><button type="button" class="secondary" data-production-copy>复制文案</button><button type="button" class="secondary" data-production-facts '+(busy?'disabled':'')+'>编辑知识点与方法</button></div></div></div>':'')+
    '<div class="actions">'+(!busy&&data.reviewOnly&&!data.body&&data.facts?'<button type="button" class="secondary" data-production-facts>编辑知识点与方法</button>':'')+
    (!busy&&data.facts&&(!data.reviewOnly||data.status==='preview'||data.classroom)?'<button type="button" class="primary" data-production-save>'+(bundle?'保存新版本':data.reviewOnly?'保存课堂复习图':data.reviewSuggested?'核对后保存图文':'保存文案和图片')+'</button><button type="button" class="secondary" data-production-image>重新生成图片</button>':'')+
    (!busy&&last&&data.factSource?.startsWith('AI 暂不可用')?'<button type="button" class="secondary" data-production-retry-ai>用 AI 重新生成</button>':'')+
    (!busy&&data.reviewOnly&&data.recordingId&&data.status!=='failed'?'<button type="button" class="secondary" data-production-rebuild>用 DeepSeek 重新分析</button>':'')+
    (data.status==='failed'?'<button type="button" class="secondary" data-production-again>重试</button>'+
      (data.reviewOnly&&!data.versions.length?'<button type="button" class="secondary" data-production-metadata>修正课次或按新规则重新整理</button>':'')+
      (!data.facts?'<button type="button" class="secondary" data-production-facts>填写课堂要点</button>':''):'')+
    (last?'<button type="button" class="secondary" data-production-folder>打开所在文件夹</button>':'')+'</div>'+
    (last?'<details class="production-path" '+(data.status==='saved'&&!hasBundle?'open':'')+'><summary>已保存文件与历史版本</summary>'+data.versions.slice().reverse().map(v=>'<div><p>'+[v.docxPath,v.pngPath,v.txtPath,v.momentsImagePath,v.parentPath,v.groupPath,v.practicePath,v.promoPath].filter(Boolean).map(path=>escapeHtml(path)).join('<br>')+'</p><button type="button" class="ghost" data-production-open-version="'+escapeAttr(v.id)+'">打开这一版所在文件夹</button></div>').join('')+'</details>':'');
  const textarea=result.querySelector('[data-production-copytext]');
  const send=async(action,fields={})=>{
    try{
      await productionRequest(route+'/'+action,{body:(bundle&&!data.classroom)?undefined:textarea?.value,requestKey:crypto.randomUUID(),baseUpdated:data.updated,...fields});
      result.querySelector('[data-production-edit-error]')?.remove();
      productionPoll(root,data.id);
    }catch(error){
      const container=result.querySelector('[data-production-edit-error]') || document.createElement('p');
      container.dataset.productionEditError='';
      container.className='inline-error';
      container.setAttribute('role','alert');
      container.textContent=error.message;
      result.querySelector('.production-status').after(container);
      throw error;
    }
  };
  v2Action('[data-production-copy]',async el=>{
    await navigator.clipboard.writeText(textarea.value);el.textContent='已复制';toast('朋友圈文案已复制');
  },result);
  v2Action('[data-production-save]',()=>send('save'),result);
  v2Action('[data-production-image]',()=>send('image'),result);
  v2Action('[data-production-again]',()=>send('retry'),result);
  v2Action('[data-production-retry-ai]',()=>send('retry-ai',{body:null}),result);
  v2Action('[data-production-rebuild]',()=>send('rebuild'),result);
  const openFolder=async versionId=>{
    await productionRequest(route+'/open-folder',{versionId:versionId||last?.id||''});
    toast('已在 Finder 中打开成品所在文件夹');
  };
  v2Action('[data-production-open-file]',el=>openFolder(el.dataset.version),result);
  v2Action('[data-production-open-version]',el=>openFolder(el.dataset.productionOpenVersion),result);
  v2Action('[data-production-image-folder]',el=>openFolder(el.dataset.version),result);
  v2Action('[data-production-folder]',()=>openFolder(last?.id),result);
  v2Action('[data-production-facts]',()=>productionEditFacts(root,data,send),result);
  v2Action('[data-production-metadata]',()=>{
    const meta=data.meta||{};
    const dlg=v2Dialog('修正这份录音的课次信息',
      '<p class="hint">修正后会复用已保存的转写，不会重新上传或识别录音。讲次不确定时可留空。</p>'+
      '<label>上课日期<input type="date" data-meta-date value="'+escapeHtml(meta.date||'')+'"></label>'+
      '<label>年级<input type="text" data-meta-grade value="'+escapeHtml(meta.grade||'')+'"></label>'+
      '<label>讲次（选填）<input type="text" data-meta-lesson value="'+escapeHtml(meta.lessonNo||'')+'"></label>'+
      '<label>本课主题<input type="text" data-meta-topic value="'+escapeHtml(meta.topic||'')+'"></label>'+
      '<button type="button" class="primary" data-meta-submit>保存并重新生成</button>');
    v2Action('[data-meta-submit]',async()=>{
      const value=key=>dlg.querySelector('[data-meta-'+key+']').value.trim();
      await send('metadata',{meta:{date:value('date'),grade:value('grade'),lessonNo:value('lesson'),topic:value('topic')}});
      dlg.close();
    },dlg);
  },result);
}

function productionImageCard(label,url,versionId=''){
  return '<figure class="production-image"><figcaption>'+label+'</figcaption><a href="'+url+'" target="_blank" rel="noopener" aria-label="查看'+label+'"><img alt="'+label+'" loading="lazy" src="'+url+'"></a>'+
    (versionId?'<button type="button" class="ghost" data-production-image-folder data-version="'+escapeAttr(versionId)+'">打开图片所在文件夹</button>':'')+'</figure>';
}

function productionEditFacts(root,data,send){
  const labels={topic:'本讲主题',hook:'开头问题或易错点',knowledge:'知识点（每行一条）',topicTypes:'题型归类（每行一条）',methods:'做题方法（每行一步）',condition:'录音中可核对的完整题目条件（不完整可留空）',steps:'同一道题的推导与结论（每行一步）',mistake:'主要易错点',mistakes:'其他易错点（每行一条）',parent:'家长可以怎么问',reviewQuestions:'课后自测题（按课堂知识新编，每行一题）',answerKey:'教师核对要点（每行一条）',pendingReview:'待教师核对事项（每行一条）'};
  const values={topic:data.meta.topic,knowledge:[],methods:[],steps:[],...data.facts};
  const dlg=v2Dialog('编辑知识点与做题方法',Object.entries(labels).map(([k,label])=>
    '<label>'+label+'<textarea data-fact="'+k+'" rows="'+(Array.isArray(values[k])?3:2)+'">'+escapeHtml(Array.isArray(values[k])?values[k].join('\n'):values[k] || '')+'</textarea></label>'
  ).join('')+'<button type="button" class="primary" data-facts-apply>'+(data.classroom?'更新反馈图和复习图预览':data.reviewOnly&&!data.bundle?'更新复习图预览':'更新文案和配图预览')+'</button>');
  v2Action('[data-facts-apply]',async()=>{
    const facts=Object.fromEntries(Array.from(dlg.querySelectorAll('[data-fact]'),el=>{
      const k=el.dataset.fact,value=el.value.trim();return [k,['knowledge','topicTypes','methods','steps','mistakes','reviewQuestions','answerKey','pendingReview'].includes(k)?value.split(/\n+/).map(x=>x.trim()).filter(Boolean):value];
    }));
    await send('image',{facts,body:null});dlg.close();productionPoll(root,data.id);
  },dlg);
}
