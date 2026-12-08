function assessmentEndpoint(sessionId, kind) {
  return '/api/physics-exam/assessments/'+encodeURIComponent(sessionId)+'/'+kind;
}

async function assessmentRead(sessionId, kind, body) {
  await v2Flush();
  if(state.sessionId!==sessionId)throw new Error('课次已切换，请在原课次重新操作');
  return Api.request(assessmentEndpoint(sessionId,kind),{...body,expectedRevision:v2.serverRevision});
}

async function assessmentBatchDialog(question) {
  const sid=state.sessionId, kind='review-batch', endpoint=assessmentEndpoint(sid,kind);
  const data=await assessmentRead(sid,kind,{action:'load',question});
  if(state.sessionId!==sid)return;
  function row(item) {
    const name=escapeHtml(v2Name(item.studentId,item.name)), page=item.page;
    const original=page?'<a href="/api/materials/'+escapeAttr(data.materialId)+'/file#page='+page+'" target="_blank" rel="noopener">原卷第 '+page+' 页 ↗</a>':'';
    return '<li><label><input type="checkbox" data-review-batch-student="'+escapeAttr(item.studentId)+'" data-suggested="'+escapeAttr(item.suggested)+'" '+(item.reason?'disabled':'')+'> '+name+'</label> '+original+' <small class="hint">'+escapeHtml(item.reason || (item.suggested?'识别候选 '+item.suggested:'人工核对选项'))+'</small></li>';
  }
  const eligible=data.students.filter(item=>!item.reason);
  const recent=data.batches.map(batch=>'<li><span>'+v2Date(batch.at)+' · '+escapeHtml(batch.answer)+' · '+batch.count+' 人</span> <button type="button" class="ghost" data-review-batch-undo="'+escapeAttr(batch.id)+'">撤销此批</button></li>').join('');
  const choice='<label class="field">这一批在原卷上选了<select data-review-batch-answer><option value="">选择 A–D</option>'+['A','B','C','D'].map(ch=>'<option>'+ch+'</option>').join('')+'</select></label>';
  const dlg=v2Dialog('第 '+question+' 题 · 批量校对',
    '<p class="hint">确认标准 '+escapeHtml(data.standard)+'。核对原卷后，只选实际填了同一选项的学生。应用仅修改本题错答草稿，整卷仍需确认。</p>'+
    (eligible.length?choice+'<div class="actions"><button type="button" class="secondary" data-review-batch-suggest>勾选当前选项的识别候选</button></div>':'<p class="hint">当前没有可批量校对的学生。</p>')+
    '<ul class="assessment-pick-list">'+data.students.map(row).join('')+'</ul>'+
    (eligible.length?'<div class="actions"><button type="button" class="secondary" data-review-batch-preview>预览本批</button></div><div data-review-batch-preview-result aria-live="polite"></div>':'')+
    (recent?'<details open><summary>近期批次</summary><ul class="assessment-pick-list">'+recent+'</ul></details>':''));
  const answer=dlg.querySelector('[data-review-batch-answer]'), result=dlg.querySelector('[data-review-batch-preview-result]');
  const clear=()=>{result?.replaceChildren();};
  dlg.addEventListener('change',clear);
  v2Action('[data-review-batch-suggest]',()=>{
    if(!answer.value)throw new Error('请先选择实际作答的选项');
    for(const box of dlg.querySelectorAll('[data-review-batch-student]:enabled'))box.checked=box.dataset.suggested===answer.value;
    clear();
  },dlg);
  v2Action('[data-review-batch-preview]',async()=>{
    const values={question,answer:answer.value,studentIds:[...dlg.querySelectorAll('[data-review-batch-student]:checked')].map(box=>box.dataset.reviewBatchStudent)};
    const preview=await assessmentRead(sid,kind,{action:'preview',...values});
    if(!dlg.open||state.sessionId!==sid)return;
    const list=preview.students.map(item=>v2Name(item.studentId,item.name)).join('、');
    result.innerHTML='<p class="inline-status">共 '+preview.students.length+' 人 · 选 '+escapeHtml(preview.answer)+' · '+(preview.correct?'按正确记录':'登记错答')+'</p><p>'+escapeHtml(list)+'</p><button type="button" class="primary" data-review-batch-apply>确认应用本批</button>';
    v2Action('[data-review-batch-apply]',async()=>{
      if(state.sessionId!==sid)throw new Error('课次已切换，请重新预览');
      await v2Mutation(endpoint,{action:'apply',...values,token:preview.token});
      dlg.close();
      if(state.sessionId!==sid)return;
      render();
      toast('本题批次已保存。可重新打开批量校对撤销。');
    },result);
  },dlg);
  v2Action('[data-review-batch-undo]',async button=>{
    if(state.sessionId!==sid)throw new Error('课次已切换，请重新打开批量校对');
    await v2Mutation(endpoint,{action:'undo',question,batchId:button.dataset.reviewBatchUndo});
    dlg.close();
    if(state.sessionId!==sid)return;
    render();
    toast('已撤销本批。受影响的学生行需重新校对。');
  },dlg);
}

function assessmentRetestStatus(status) {
  return {awaiting:'待独立作答',review:'待教师判定',passed:'复测通过',retry:'需再练',cancelled:'本次已结束'}[status] || '未知状态';
}

function assessmentStudentQuestion(question) {
  const images=question.imageAssets.map(a=>'<img src="/api/physics-exam/assets/'+escapeAttr(a.assetId)+'" alt="'+escapeAttr(a.alt)+'" loading="lazy">').join('');
  if(question.contentMode==='original'&&images)return '<div class="assessment-question">'+images+'</div>';
  const options=question.options.map(option=>'<li>'+escapeHtml(option.label+'．'+option.text)+'</li>').join('');
  const tables=question.tables.map(table=>'<div class="table-wrap"><table><thead><tr>'+table.headers.map(cell=>'<th>'+escapeHtml(cell)+'</th>').join('')+'</tr></thead><tbody>'+table.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escapeHtml(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>').join('');
  return '<div class="assessment-question"><p>'+escapeHtml(question.stem)+'</p>'+(options?'<ul>'+options+'</ul>':'')+tables+images+'</div>';
}

async function assessmentRetestDialog(correctionId) {
  const sid=state.sessionId, kind='retest', endpoint=assessmentEndpoint(sid,kind);
  const correction=state.corrections.find(c=>c.id===correctionId);
  const data=await assessmentRead(sid,kind,{action:'load',correctionId});
  if(state.sessionId!==sid)return;
  const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  const tomorrow=new Date(Date.now()+86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  const open=data.retests.find(r=>['awaiting','review'].includes(r.status));
  const options=data.choices.map(q=>'<option value="'+escapeAttr(q.id)+'">'+escapeHtml(q.source+' · 第 '+q.number+' 题 · '+q.stem)+'</option>').join('');
  const history=data.retests.map(r=>'<li><strong>'+assessmentRetestStatus(r.status)+'</strong> · '+escapeHtml(r.dueOn)+
    (r.firstAnswer?'<p>首答 · '+escapeHtml(r.firstAnswer)+'</p>':'')+(r.reason?'<p class="hint">'+escapeHtml(r.reason)+'</p>':'')+'</li>').join('');
  const assignment=options?'<label class="field">已核验同考法题<select data-retest-choice><option value="">请选择一道</option>'+options+'</select></label>'+
    '<label class="field">复测日期<input type="date" data-retest-date min="'+today+'" value="'+tomorrow+'"></label><button type="button" class="primary" data-retest-assign>布置独立复测</button>':
    open?'':'<p class="hint">'+escapeHtml(data.reason || '暂时没有其他已核验的同考法题。可以先到真题题库确认相应题目。')+'</p>';
  const dlg=v2Dialog('独立复测 · '+v2Name(correction.studentId),'<p class="hint">原错题第 '+escapeHtml(correction.question)+' 题'+(data.model?' · '+escapeHtml(data.model):'')+'。只保留每次复测的第一次独立作答。</p>'+
    assignment+(open?'<div class="actions">'+(!data.reason?'<button type="button" class="primary" data-retest-open '+(open.status==='awaiting'&&today<open.dueOn?'disabled':'')+'>'+(open.status==='review'?'教师核对首答':'开始独立作答')+'</button>':'')+
    '<button type="button" class="ghost" data-retest-cancel>结束本次复测</button></div>':'')+
    (open&&data.reason?'<p class="hint">'+escapeHtml(data.reason)+'</p>':'')+
    (history?'<ul class="assessment-pick-list">'+history+'</ul>':''));
  async function save(body, message, reopen=false) {
    if(state.sessionId!==sid)throw new Error('课次已切换，请回到原课次');
    await v2Mutation(endpoint,{...body,correctionId});
    dlg.close();
    if(state.sessionId!==sid)return;
    render();
    if(reopen)await assessmentRetestDialog(correctionId);
    toast(message);
  }
  v2Action('[data-retest-assign]',()=>save({action:'assign',questionId:dlg.querySelector('[data-retest-choice]').value,dueOn:dlg.querySelector('[data-retest-date]').value},'独立复测已保存。',true),dlg);
  v2Action('[data-retest-cancel]',async()=>{
    const reason=await v2Prompt('结束本次复测','填写原因。已经提交的首答仍会保留。','',true);
    if(reason!==null)await save({action:'cancel',retestId:open.id,reason},'本次复测已结束。',true);
  },dlg);
  v2Action('[data-retest-open]',async()=>{
    const payload=await assessmentRead(sid,kind,{action:'preview',correctionId,retestId:open.id});
    if(!dlg.open||state.sessionId!==sid)return;
    const body=dlg.querySelector('.dialog-body');
    if(payload.question) {
      body.innerHTML=assessmentStudentQuestion(payload.question)+
        '<label class="field">第一次作答<textarea data-retest-answer maxlength="4000" rows="4"></textarea></label>'+
        '<p><label><input type="checkbox" data-retest-independent> 本次全程独立完成，未查看答案或提示</label></p>'+
        '<div class="actions"><button type="button" class="primary" data-retest-submit>提交首答</button></div>';
      v2Action('[data-retest-submit]',()=>save({action:'submit',retestId:open.id,answer:body.querySelector('[data-retest-answer]').value,
        independent:body.querySelector('[data-retest-independent]').checked},'首答已保存。',true),body);
    }else{
      body.innerHTML='<p>学生首答 · '+escapeHtml(payload.answer)+'</p><p>核验标准 · '+escapeHtml(payload.standard)+'</p>'+
        (payload.explanation?'<p>'+escapeHtml(payload.explanation)+'</p>':'')+
        '<label class="field">教师判定依据<textarea data-retest-reason maxlength="500" rows="3"></textarea></label>'+
        '<div class="actions"><button type="button" class="secondary" data-retest-verdict="retry">需要再练</button>'+
        '<button type="button" class="primary" data-retest-verdict="passed">确认复测通过</button></div>';
      v2Action('[data-retest-verdict]',button=>save({action:'review',retestId:open.id,reason:body.querySelector('[data-retest-reason]').value,verdict:button.dataset.retestVerdict},
        '复测判定已保存。',true),body);
    }
    body.querySelector('textarea')?.focus();
  },dlg);
}
