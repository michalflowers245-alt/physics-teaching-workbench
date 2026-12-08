const classroomOriginal={initializeWorkbench,activeView,bindView};
const classroomLeadStages=['咨询','已约试听','已到课','已报名','已结束'];
const classroomApi='/api/classroom';
const classroomFileLabels={copy:'朋友圈文案',moments:'朋友圈配图',parent:'家长反馈',poster:'家长反馈图',review:'课堂复习图',report:'历史学习报告'};

function initializeWorkbench(){
  if(!wbPages.some(page=>page[0]==='classroom')){
    wbPages.unshift(['classroom','本节课','课堂录音、课后反馈图和复习资料','file']);
  }
  if(!wbPages.some(page=>page[0]==='promo'))wbPages.push(['promo','宣发','本课已完成内容与优秀学生文案模板','msg']);
  classroomOriginal.initializeWorkbench();
}

function activeView(){
  if(state.active==='classroom')return classroomView();
  if(state.active==='promo')return classroomPromoView();
  if(state.active==='outreach')return '<div data-outreach-root><p role="status">正在读取宣发和咨询记录…</p></div>';
  return classroomOriginal.activeView();
}

function bindView(){
  if(state.active==='classroom'){classroomBind();return;}
  if(state.active==='promo'){classroomBindPromo();return;}
  if(state.active==='outreach'){classroomBindOutreach();return;}
  classroomOriginal.bindView();
}

function classroomLessonLabel(session){
  const lesson=session.lesson;
  const grade=state.grades.find(item=>item.id===lesson.gradeId)?.name||'班级待确认';
  return [grade,'第'+lesson.lessonNo+'讲',lesson.topic,[lesson.year,lesson.term].filter(Boolean).join(''),lesson.date].filter(Boolean).join(' · ');
}

function classroomView(){
    return '<div data-classroom-root>'+
    v2Card('上传课堂录音','<div id="classroom-upload" tabindex="-1" aria-label="上传课堂录音"></div><p class="hint">不用选课次或填写日期、年级、主题。日期从录音文件名读取；文件名没有日期时按上传当天归档，主题由转写内容自动整理。</p><label class="production-drop" data-classroom-drop><strong>选择或拖入课堂录音</strong><span>上传后自动整理本课要点，并生成「朋友圈文案、朋友圈配图、家长反馈、家长反馈图、课堂复习图」。</span>'+
      '<input type="file" data-classroom-file aria-label="上传本节课录音" accept=".m4a,.wav,.mp3,.webm,.ogg"></label>'+
      '<p class="hint" data-classroom-upload-status role="status"></p>')+
    v2Card('录音与课后成品','<div id="classroom-delivery" tabindex="-1" aria-label="录音与课后成品"></div><div data-classroom-results aria-live="polite"></div>')+
    '</div>';
}

function classroomPromoView(){
  const lesson=state.lesson;
  let draft='🎉【学生称呼】在【具体题型或学习任务】上的表现值得记录：本次从【有依据的起点】做到【可核实的成果】。这背后是持续练习和认真订正。接下来继续巩固【下一步目标】。';
  try{draft=localStorage.getItem('classroom-excellent-promo-template-v1')||draft;}catch{}
  return '<div data-classroom-promo-root><section class="section classroom-context"><div><strong>当前课次</strong><p>'+escapeHtml(classroomLessonLabel({lesson}))+'</p></div></section>'+
    v2Card('本课已完成内容','<div data-classroom-promo-results aria-live="polite"><p role="status">正在读取本课成品…</p></div>')+
    v2Card('优秀学生宣传模板','<p class="hint">仅填写能核实的学习事实；公开姓名、成绩或照片前先确认授权。</p><label>可编辑文案<textarea data-excellent-template rows="6" maxlength="1200">'+escapeHtml(draft)+'</textarea></label>'+
      '<div class="actions"><button type="button" class="primary" data-copy-excellent-template>复制模板</button><span class="hint" data-template-saved role="status">已保存在本机浏览器</span></div>')+
    '</div>';
}

function classroomBind(){
  const root=document.querySelector('[data-classroom-root]');
  const note=root.querySelector('[data-classroom-upload-status]');
  const fileInput=root.querySelector('[data-classroom-file]');
  const results=root.querySelector('[data-classroom-results]');
  const current=()=>root.isConnected&&state.active==='classroom';
  let data,refreshTimer,loading=false,signature='';
  const show=(message,error=false)=>{if(current()){note.textContent=message;note.classList.toggle('inline-error',error);}};
  const refresh=async()=>{
    if(!current()||loading)return;
    loading=true;
    clearTimeout(refreshTimer);
    try{
      const next=await Api.request(classroomApi+'?inbox=1');
      if(!current())return;
      const changed=JSON.stringify(next)!==signature;
      data=next;
      if(changed){
        signature=JSON.stringify(next);
        classroomRenderDeliveries(results,data,refresh);
      }
      if([...data.recordings,...data.deliveries].some(row=>['generating','saving','queued','running','uploading'].includes(row.status))){
        refreshTimer=setTimeout(refresh,1800);
      }
    }catch(error){
      if(current()){show(error.message,true);refreshTimer=setTimeout(refresh,4500);}
    }finally{loading=false;}
  };
  const upload=async file=>{
    if(!file||fileInput.disabled)return;
    fileInput.disabled=true;
    try{
      show('正在上传到本机…');
      const draft=await productionRequest('/recordings',{classroom:true,name:file.name,size:file.size});
      await productionUpload(draft.id,file,value=>show('正在上传到本机 '+value+'%'));
      show('上传完成。识别和整理会在后台继续；你可以离开此页，稍后回来查看。');
      await refresh();
      if(current())refreshTimer=setTimeout(refresh,900);
    }catch(error){show(error.message,true);}
    finally{fileInput.disabled=false;fileInput.value='';}
  };
  fileInput.onchange=()=>upload(fileInput.files?.[0]);
  const drop=root.querySelector('[data-classroom-drop]');
  for(const name of ['dragenter','dragover'])drop.addEventListener(name,event=>{event.preventDefault();drop.classList.add('is-dragging');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('is-dragging'));
  drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('is-dragging');upload(event.dataTransfer.files?.[0]);});
  refresh();
}

function classroomRenderDeliveries(root,data,refresh){
  const recordings=data.recordings.filter(record=>record.purpose==='transcript').map(record=>{
    const feedback=data.deliveries.find(item=>item.recordingId===record.id);
    const phases={failed:'待补充或重试',generating:'正在整理课堂要点',saving:'正在保存成品',saved:'成品已保存',preview:'等候核对'};
    const segment=record.segmentProgress;
    const progress=record.status==='running'&&segment
      ?' · 已完成 '+segment.done+'/'+segment.total+' 段'+(record.stage==='提取讲解'&&segment.done<segment.total?'，正在识别第'+(segment.done+1)+'段':'')
      :'';
    const version=feedback?.version;
    const failed=feedback?.status==='failed';
    const stale=failed&&version;
    const moveAudio=!data.inbox&&failed&&feedback.canReassign&&record.purpose==='transcript'&&record.status==='done';
    const retryFeedback=failed&&feedback.errorCode!=='lesson_mismatch';
    const assets=version?Object.entries(classroomFileLabels).filter(([key])=>version.files[key]).map(([key,label])=>
      '<div class="classroom-output"><strong>'+escapeHtml(label)+'</strong><div class="actions">'+
      (key==='copy'?'<button type="button" class="secondary" data-classroom-copy-moments="'+escapeAttr(version.files[key])+'">复制文案</button>':'')+
      (key==='parent'?'<button type="button" class="secondary" data-classroom-copy="'+escapeAttr(version.files[key])+'">复制文案</button>':'')+
      (['moments','poster','review'].includes(key)?'<a class="production-link" target="_blank" rel="noopener" href="'+escapeAttr(version.files[key])+'">查看图片</a>':'')+
      '<button type="button" class="ghost" data-classroom-file-folder="'+escapeAttr(feedback.id)+'" data-version="'+escapeAttr(version.id)+'">打开所在文件夹</button></div></div>').join(''):'';
    const clips=(record.clips||[]).map(clip=>{
      if(!clip.version)return '<li>'+escapeHtml(clip.title)+' · '+escapeHtml(clip.reason||clip.error||'正在导出')+'</li>';
      return '<li><strong>'+escapeHtml(clip.title)+'</strong> <button type="button" class="ghost" data-classroom-clip-folder="'+escapeAttr(record.id)+'" data-clip-id="'+escapeAttr(clip.id)+'">打开 MP4 所在文件夹</button></li>';
    }).join('');
    const topic=feedback?.factSource?feedback.topic:'';
    const title=data.inbox?[record.archiveDate,topic||record.name].filter(Boolean).join(' · '):record.name;
    const duplicateHint=record.duplicateCount>1?'<p class="hint">同一录音上传了 '+record.duplicateCount+' 次，已合并显示；成品共用同一目录。</p>':'';
    const factLine=!failed&&feedback?.factSource?'<p class="hint">'+escapeHtml([feedback.factSource,feedback.factModel,feedback.promptVersion].filter(Boolean).join(' · '))+(feedback.reviewSuggested?' · 分享前请核对题意、公式和单位':'')+'</p>':'';
    const assetsBlock=assets?(stale?'<details class="classroom-stale"><summary>查看上次成功版本'+(version.at?'（'+escapeHtml(v2Date(version.at))+'）':'')+' — 不是本次分析结果</summary><div class="classroom-downloads">'+assets+'</div></details>':'<div class="classroom-downloads">'+assets+'</div>'):'';
    return '<article class="classroom-record"><div class="production-status"><strong>'+escapeHtml(title)+'</strong><span>'+
      escapeHtml(record.stage+progress+(feedback?' · '+(feedback.analysisStage||phases[feedback.status]||feedback.status):''))+'</span></div>'+
      (record.error||feedback?.error?'<p class="inline-error">'+escapeHtml((feedback?.failureStage?feedback.failureStage+'：':'')+(record.error||feedback.error))+'</p>':'')+
      duplicateHint+factLine+assetsBlock+
      (version?'<div class="actions">'+
        (feedback.recordingId&&feedback.status==='saved'?'<button type="button" class="secondary" data-classroom-rebuild="'+escapeAttr(feedback.id)+'">用 DeepSeek 重新分析</button>':'')+
        '</div>':'')+
      (failed?'<div class="actions">'+
        (moveAudio?'<button type="button" class="secondary" data-classroom-reassign="'+escapeAttr(record.id)+'">改放课次</button>':'')+
        (retryFeedback?'<button type="button" class="secondary" data-classroom-retry-feedback="'+escapeAttr(feedback.id)+'">重试生成</button>':'')+
        (feedback.errorCode==='deepseek_not_configured'?'<a class="production-link" href="/?view=ai&amp;reanalyze='+encodeURIComponent(feedback.id)+'">配置 DeepSeek API</a>':'')+
        (stale?'<span class="hint">旧成品仅保留查看，请重试生成新的本次结果。</span>':'')+'</div>': '')+
      (record.status==='failed'?'<button type="button" class="secondary" data-classroom-retry="'+escapeAttr(record.id)+'">重试处理</button>':'')+
      (clips?'<details><summary>讲题视频 · '+record.clips.length+' 段</summary><ul class="classroom-clips">'+clips+'</ul></details>':'')+
      '</article>';
  }).join('');
  root.innerHTML=recordings||v2Empty('本课还没有课堂录音');
  v2Action('[data-classroom-file-folder]',async el=>{
    await productionRequest('/moments/'+el.dataset.classroomFileFolder+'/open-folder',{versionId:el.dataset.version});
    toast('已在 Finder 中定位成品文件');
  },root);
  v2Action('[data-classroom-clip-folder]',async el=>{
    await productionRequest('/recordings/'+el.dataset.classroomClipFolder+'/open-folder',{clipId:el.dataset.clipId});
    toast('已在 Finder 中定位视频文件');
  },root);
  v2Action('[data-classroom-copy]',async el=>{
    const file=await fetch(el.dataset.classroomCopy);
    if(!file.ok)throw new Error('未能读取家长稿');
    await navigator.clipboard.writeText(await file.text());toast('家长稿已复制');
  },root);
  v2Action('[data-classroom-copy-moments]',async el=>{
    const file=await fetch(el.dataset.classroomCopyMoments);
    if(!file.ok)throw new Error('未能读取朋友圈文案');
    await wbCopyText(await file.text());toast('朋友圈文案已复制');
  },root);
  v2Action('[data-classroom-retry]',async el=>{
    await productionRequest('/recordings/'+el.dataset.classroomRetry+'/retry',{});
    await refresh();
  },root);
  v2Action('[data-classroom-retry-feedback]',async el=>{
    await productionRequest('/moments/'+el.dataset.classroomRetryFeedback+'/retry',{});
    await refresh();
  },root);
  v2Action('[data-classroom-rebuild]',async el=>{
    await productionRequest('/moments/'+el.dataset.classroomRebuild+'/rebuild',{requestKey:crypto.randomUUID()});
    await refresh();
  },root);
  v2Action('[data-classroom-reassign]',el=>classroomReassignAudio(el.dataset.classroomReassign,data.meta.sessionId),root);
  v2Action('[data-classroom-sent]',async el=>{
    await Api.request(classroomApi,{sessionId:data.meta.sessionId,revision:data.revision,action:'family',delivery:el.dataset.classroomSent,version:el.dataset.version});
    await refresh();
  },root);
}

function classroomBindPromo(){
  const root=document.querySelector('[data-classroom-promo-root]');
  const sessionId=state.sessionId,results=root.querySelector('[data-classroom-promo-results]');
  const template=root.querySelector('[data-excellent-template]');
  const current=()=>root.isConnected&&state.active==='promo'&&state.sessionId===sessionId;
  template.addEventListener('input',()=>{
    try{localStorage.setItem('classroom-excellent-promo-template-v1',template.value);
      root.querySelector('[data-template-saved]').textContent='已保存在本机浏览器';}
    catch{root.querySelector('[data-template-saved]').textContent='浏览器暂不能保存，请先复制文案';}
  });
  v2Action('[data-copy-excellent-template]',async()=>{
    await wbCopyText(template.value);toast('优秀学生模板已复制');
  },root);
  let refreshTimer,loading=false;
  const refresh=async()=>{
    if(loading||!current())return;
    loading=true;
    try{
      const data=await Api.request(classroomApi+'?session='+encodeURIComponent(sessionId));
      if(current()){
        classroomRenderPromoDeliveries(results,data);
        if(data.deliveries.some(row=>['generating','saving','preview'].includes(row.status)))
          refreshTimer=setTimeout(refresh,1800);
      }
    }catch(error){if(current()){results.innerHTML='<p class="inline-error">'+escapeHtml(error.message)+'</p>';refreshTimer=setTimeout(refresh,4500);}}
    finally{loading=false;}
  };
  refresh();
}

function classroomRenderPromoDeliveries(root,data){
  const rows=data.deliveries.filter(row=>row.version).map(row=>{
    const version=row.version,record=data.recordings.find(item=>item.id===row.recordingId);
    const promoKeys=version.files.moments?['copy','moments','parent','poster','review']:['copy','parent','poster','review','report'];
    const files=promoKeys.filter(key=>version.files[key]).map(key=>
      '<div class="classroom-output"><strong>'+escapeHtml(classroomFileLabels[key]||key)+'</strong><div class="actions">'+
      (key==='copy'?'<button type="button" class="secondary" data-promo-copy="'+escapeAttr(version.files[key])+'">复制朋友圈文案</button>':'')+
      (key==='parent'?'<button type="button" class="secondary" data-promo-copy="'+escapeAttr(version.files[key])+'">复制家长反馈</button>':'')+
      (['moments','poster','review'].includes(key)?'<a class="production-link" target="_blank" rel="noopener" href="'+escapeAttr(version.files[key])+'">查看图片</a>':'')+
      '<button type="button" class="ghost" data-promo-folder="'+escapeAttr(row.id)+'" data-version="'+escapeAttr(version.id)+'">打开所在文件夹</button></div></div>').join('');
    return '<article class="classroom-record"><div class="production-status"><strong>'+escapeHtml(row.topic||record?.name||'本课成品')+'</strong><span>已保存</span></div>'+files+'</article>';
  }).join('');
  const errors=data.deliveries.filter(row=>row.status==='failed').map(row=>'<article class="classroom-record"><strong>'+escapeHtml(row.topic||'课堂成品')+'</strong><p class="inline-error">'+escapeHtml(row.error||'生成失败，可回到本节课重试')+'</p></article>').join('');
  root.innerHTML=rows+errors||v2Empty('本课还没有生成可用的宣发内容');
  v2Action('[data-promo-folder]',async el=>{
    await productionRequest('/moments/'+el.dataset.promoFolder+'/open-folder',{versionId:el.dataset.version});
    toast('已在 Finder 中打开成品所在文件夹');
  },root);
  v2Action('[data-promo-copy]',async el=>{
    const file=await fetch(el.dataset.promoCopy);
    if(!file.ok)throw new Error('读取文案失败');
    await wbCopyText(await file.text());toast('文案已复制');
  },root);
}

function classroomReassignAudio(id,currentSessionId){
  const candidates=Object.values(state.sessions).filter(s=>s.id!==currentSessionId&&s.lesson.date&&s.lesson.topic);
  const options=candidates.map(s=>'<option value="'+escapeAttr(s.id)+'">'+escapeHtml(classroomLessonLabel(s))+'</option>').join('');
  const dialog=v2Dialog('改放课次','<p class="hint">移动这条录音，并用已有转写在目标课次重新生成。</p>'+
    (options?'<form data-classroom-move class="classroom-fields"><label>目标课次<select name="sessionId" required><option value="">选择课次</option>'+options+'</select></label>'+
      '<div class="actions"><button class="primary" type="submit">移动并生成</button></div></form>':
      '<p>请先在「本节课」新增目标课次，并保存日期与主题。</p>'));
  classroomSubmit(dialog,'[data-classroom-move]',async fields=>{
    await v2Flush();
    const moved=await productionRequest('/recordings/'+id+'/reassign',{sessionId:fields.sessionId});
    dialog.close();
    v2Select(state.sessions[moved.meta.sessionId].lesson,'classroom');
    toast('已改放课次，正在用已有转写生成');
  });
}

function classroomPublications(rows){
  if(!rows.length)return '<p class="hint">暂无发布记录。</p>';
  return '<ul class="classroom-publications">'+rows.map(row=>'<li><strong>'+escapeHtml(row.title)+'</strong><span>'+escapeHtml(row.channel+' · '+row.date)+'</span>'+
    (row.url?'<a href="'+escapeAttr(row.url)+'" target="_blank" rel="noopener">查看发布</a>':'')+'</li>').join('')+'</ul>';
}

function classroomSubmit(dialog,selector,save){
  v2On(selector,'submit',async(event,form)=>{
    event.preventDefault();
    const button=form.querySelector('[type="submit"]');
    if(button.disabled)return;
    button.disabled=true;
    try{await save(Object.fromEntries(new FormData(form)));}
    finally{button.disabled=false;}
  },dialog);
}

function classroomLeadDialog(sessionId,revision,publications,lead,refresh){
  const sourceOptions=publications.map(row=>'<option value="'+escapeAttr(row.id)+'" '+(lead?.publicationId===row.id?'selected':'')+'>'+
    escapeHtml(row.channel+' · '+row.title+' · '+row.date)+'</option>').join('');
  const stageOptions=classroomLeadStages.map(stage=>'<option '+(lead?.stage===stage?'selected':'')+'>'+stage+'</option>').join('');
  const dialog=v2Dialog(lead?'更新咨询进展':'登记咨询','<form data-classroom-lead-form class="classroom-fields">'+
    '<label>家长称呼或备注<input name="label" required maxlength="60" value="'+escapeAttr(lead?.label||'')+'"></label>'+
    '<label>来源内容<select name="publicationId"><option value="">线下、转介绍或其他来源</option>'+sourceOptions+'</select></label>'+
    '<label>其他来源<input name="origin" maxlength="60" value="'+escapeAttr(lead?.origin||'')+'" placeholder="未选择内容时填写"></label>'+
    '<label>进展<select name="stage">'+stageOptions+'</select></label>'+
    '<label>下次跟进或试听日期<input name="nextAt" type="date" value="'+escapeAttr(lead?.nextAt||'')+'"></label>'+
    '<label>下一步或沟通结果<textarea name="note" rows="3" maxlength="500">'+escapeHtml(lead?.note||'')+'</textarea></label>'+
    (lead?.history?.length?'<p class="hint">进展记录 '+lead.history.map(item=>escapeHtml(item.stage+' '+v2Date(item.at))).join(' → ')+'</p>':'')+
    '<div class="actions"><button type="submit" class="primary">保存进展</button></div></form>');
  classroomSubmit(dialog,'[data-classroom-lead-form]',async fields=>{
    await Api.request(classroomApi,{...fields,sessionId,revision,action:'lead',leadId:lead?.id});
    dialog.close();await refresh();toast('咨询进展已保存');
  });
}

async function classroomBindOutreach(){
  const root=document.querySelector('[data-outreach-root]');
  const load=async()=>{
    try{
      const data=await Api.request(classroomApi);
      if(!root.isConnected)return;
      const all=data.rows.flatMap(row=>row.leads.map(lead=>({row,lead})));
      const totals=classroomLeadStages.map(stage=>'<div><strong>'+all.filter(x=>x.lead.stage===stage).length+'</strong><span>'+stage+'</span></div>').join('');
      const cards=all.sort((a,b)=>(a.lead.nextAt||'9999').localeCompare(b.lead.nextAt||'9999')).map(({row,lead},index)=>{
        const source=row.publications.find(item=>item.id===lead.publicationId),overdue=lead.nextAt&&lead.nextAt<data.today&&!['已报名','已结束'].includes(lead.stage);
        return '<article class="classroom-record"><div class="section-title-row"><strong>'+escapeHtml(lead.label)+'</strong><span class="production-tag">'+escapeHtml(lead.stage)+'</span></div>'+
          '<p class="hint">'+escapeHtml(row.lesson+' · 来源 '+(source?source.channel+' / '+source.title:lead.origin))+'</p>'+
          (lead.nextAt?'<p class="'+(overdue?'inline-error':'hint')+'">'+escapeHtml((overdue?'已到期 · ':'下次跟进 · ')+lead.nextAt)+'</p>':'')+
          (lead.note?'<p>'+escapeHtml(lead.note)+'</p>':'')+
          '<button type="button" class="secondary" data-classroom-update="'+index+'">更新进展</button></article>';
      }).join('');
      const releases=data.rows.flatMap(row=>row.publications).sort((a,b)=>b.date.localeCompare(a.date));
      root.innerHTML=v2Card('咨询、试听与报名','<div class="classroom-totals">'+totals+'</div>'+(cards||v2Empty('还没有咨询记录。')),
        '<button type="button" class="secondary" data-nav="classroom">回本节课</button>')+v2Card('发布记录',classroomPublications(releases));
      v2Action('[data-classroom-update]',el=>{
        const {row,lead}=all[Number(el.dataset.classroomUpdate)];
        return classroomLeadDialog(row.sessionId,row.revision,row.publications,lead,load);
      },root);
    }catch(error){if(root.isConnected)root.innerHTML='<p class="inline-error">'+escapeHtml(error.message)+'</p>';}
  };
  await load();
}
