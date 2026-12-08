import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,readdir,readFile,realpath,rm,stat,symlink,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseTimedText,selectTeachingClips} from '../server/production-media.mjs';
import {classroomArchiveFolder,composeFeedback,createImageRenderer,createLessonReportRenderer,extractTeachingFacts,extractLocalFacts,extractVerifiedPressureExample,hasPrivateContent,normalizeMeta,saveClassroomDeliverables,saveFeedbackPair,saveLearningFeedback,sheetData,validateFeedbackEdit} from '../server/production-feedback.mjs';
import {TeachingProduction} from '../server/teaching-production.mjs';
import {scheduledTopic} from '../shared/production-curriculum.mjs';

const material='主题：比热容。\n题目给出质量相同的水和油，并用相同的加热器加热相同时间。为什么比较升温？\n先控制质量与供热条件，再比较温度变化。\n因此升温较少的一方比热容更大。\n易错点：忽略质量相同。\n家长可以问：升温更少说明什么？';

test('口述固体压强例题按压力和面积独立复算，防止错误数字成为成品',()=>{
  const transcript='容器呢，对于水平桌面的这个压强怎么算，等于40牛，加上6牛，加上9牛，等于55牛，那么固体压强等于F比S，底面积是500平方厘米，换算一下是0.05平方米，算出来是1100%';
  const result=extractVerifiedPressureExample(transcript,{topic:'重力与固体压强'});
  assert.match(result.steps[1],/1100 Pa/);
  assert.equal(extractVerifiedPressureExample(transcript.replace('0.05','0.5'),{}),null);
  assert.equal(extractVerifiedPressureExample(transcript.replace('1100','1000'),{}),null);
  assert.equal(extractVerifiedPressureExample(transcript.replace('55牛','54牛'),{}),null);
});

test('字幕解析支持时间码并拒绝重叠或超出素材范围',()=>{
  const srt='1\n00:00:00,100 --> 00:00:01,000\n开始。\n\n2\n00:00:01,100 --> 00:00:02,000\n结束。';
  assert.equal(parseTimedText(srt,3).length,2);
  assert.equal(parseTimedText('WEBVTT\n\n00:00.100 --> 00:01.000\n正文',3)[0].start,.1);
  assert.throws(()=>parseTimedText(srt,1),/超出视频/);
  assert.throws(()=>parseTimedText(srt.replace('00:00:01,100','00:00:00,100'),3),/交叠/);
});
test('边界清晰的课题可导出，含糊讲解需复核',()=>{
  const withEvidence=[
    {start:1,end:7,text:'第一道题，扩散。如果不搅拌，红墨水为什么会扩散到整杯水？'},
    {start:7.4,end:16,text:'因为分子一直做无规则运动，所以答案是红墨水分子与水分子彼此进入。'},
    {start:17,end:23,text:'第二道题，比热容。看图，这里写的看不清。'},
    {start:23.5,end:30,text:'这一段请回看板书。'},
  ];
  const clips=selectTeachingClips(withEvidence,31);
  assert.equal(clips.length,2);
  assert.equal(clips[0].reason,'');
  assert.match(clips[1].reason,/开头|噪声|结论/);
});
test('同一题按两种情形继续讲解时保持一条',()=>{
  const cues=[
    {start:0,end:8,text:'题目要求比较取出两块物体的两种情况，我们先来判断浮力。'},
    {start:8,end:18,text:'第一种情况取出A，根据水深能算出结果。'},
    {start:18,end:29,text:'第二个我们取出B，再比较漂浮与沉底，所以结论不同。'}
  ];
  assert.equal(selectTeachingClips(cues,30).length,1);
});
test('调整分段可以合并且保留旧成片，交叠计划不写盘',()=>{
  const production=Object.create(TeachingProduction.prototype);
  production.writing=new Map();
  production.put=()=>{};
  production.queueVideo=()=>{};
  const record={id:'sample',updated:'current',geometry:{duration:40},clips:[
    {id:'first',start:0,end:20,status:'done',version:{name:'previous.mp4'}},
    {id:'second',start:20,end:40,status:'review'}
  ]};
  const row={start:0,end:35,title:'完整例题',intro:'题目怎么读？',outro:'先判断，再计算。'};
  assert.throws(()=>production.updateSegments(record,{updated:'old',clips:[row]}),/已更新/);
  assert.throws(()=>production.updateSegments(record,{updated:'current',clips:[row,{...row,start:10}]}),/交叠/);
  assert.equal(record.clips.length,2);
  production.updateSegments(record,{updated:'current',clips:[row]});
  assert.equal(record.clips.length,1);
  assert.equal(record.clips[0].status,'queued');
  assert.equal(record.archivedClips[0].version.name,'previous.mp4');
});
test('本机整理沿用明确材料，校验元数据并阻止无证据内容',()=>{
  const facts=extractLocalFacts(material,{});
  assert.equal(facts.topic,'比热容');
  assert(facts.condition.includes('质量相同'));
  assert(composeFeedback({lessonNo:'1'},facts).includes('因此升温较少'));
  assert.equal(extractLocalFacts('这节课主要讲比热容。',{}),null);
  assert.equal(hasPrivateContent('测试学生的手机号是 13800001234'),true);
  assert.equal(hasPrivateContent('学生某某甲回答了一题',['某某甲']),true);
  assert.throws(()=>normalizeMeta({date:'2026-02-30'}),/日期无效/);
  assert.equal(scheduledTopic({grade:'九年级',year:'2026',term:'秋季',lessonNo:'1'}),'内能和比热容');
});
test('课堂笔记中的计算结果需原文明确且算术正确才可作为结论',()=>{
  const notes='课堂问题：如何保持电压不变？\n本课内容：回顾欧姆定律。\n代表题条件：电流0.2 A，电阻10 Ω。\n方法：0.2 A × 10 Ω = 2 V。\n易错点：忘记保持电压不变。\n家长可以问：为什么还要调节变阻器？';
  const facts=extractLocalFacts(notes,{topic:'欧姆定律'});
  assert(facts?.steps[1].includes('0.2 A × 10 Ω = 2 V'));
  assert.equal(extractLocalFacts(notes.replace('= 2 V','= 3 V'),{topic:'欧姆定律'}),null);
  assert.equal(extractLocalFacts(notes.replace('方法：','方法：未知数 X；'),{topic:'欧姆定律'})?.steps.length,2);
});
test('AI 不得把易错点和学习方法冒充代表题解题步骤',async()=>{
  const notes=['课堂问题：如何保持电压不变？','核心知识：欧姆定律。','代表题条件：电流0.2 A，电阻10 Ω。',
    '方法：'+ '先核对所有条件和步骤'.repeat(12)+'0.2 A × 10 Ω = 2 V。',
    '易错点：没有恢复原电压。','学习方法：先看电路连接。','家长可以问：为什么要调节变阻器？'].join('\n');
  const engine={request:async()=>({choices:[{message:{content:JSON.stringify({hook:1,knowledge:2,condition:3,method:5,conclusion:6,mistake:5,parent:7})}}]})};
  await assert.rejects(extractTeachingFacts({material:notes,meta:{topic:'欧姆定律'},engine,model:'test',localEvidence:true}),/未准确匹配/);
});
test('本机整理不从另一道题借用结论和家长提问',()=>{
  const notes='第一道题，扩散。题目给出静水和红墨水。为什么不搅拌也会变红？\n先看墨水是否自己散开。\n第二道题，比热容。因此升温越少比热容越大。\n易错点：忽略质量。\n家长可以问：应该控制哪些量？';
  assert.equal(extractLocalFacts(notes,{topic:'内能和比热容'}),null);
});
test('不合格的课堂要点与旧标签页提交不改写原草稿',()=>{
  const production=Object.create(TeachingProduction.prototype);
  production.store={get:()=>({state:{students:{student:{name:'测试小甲'}}}})};
  const meta={lessonNo:'1',topic:'比热容'};
  const facts=extractLocalFacts(material,meta);
  const draft={meta,facts,body:composeFeedback(meta,facts),preview:'original',updated:'revision-one'};
  assert.throws(()=>production.validateMomentsEdit(draft,{facts:{...facts,topic:'测试小甲'}}),/学生姓名/);
  assert.throws(()=>production.validateMomentsEdit(draft,{baseUpdated:'older',body:draft.body}),/另一页面/);
  assert.doesNotMatch(draft.body,/第1讲/u);
  assert.equal(validateFeedbackEdit('第2次课｜'+draft.body,meta,facts),draft.body);
  assert.throws(()=>validateFeedbackEdit(draft.body+'\n10 V',meta,facts),/不一致/);
  assert.equal(draft.meta.topic,'比热容');
  assert.equal(draft.preview,'original');
  const valid=production.validateMomentsEdit(draft,{facts:{...facts,topic:'比热容实验'}});
  assert.equal(valid.meta.topic,'比热容实验');
  assert.equal(valid.preview,undefined);
  assert.equal(draft.preview,'original');
});
test('缺元数据、同名、写入失败后重试均保留 TXT 与 PNG',async()=>{
  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-production-')));
  try{
    const generate=createImageRenderer(process.cwd(),join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','bin','python3'));
    const meta={},facts=extractLocalFacts(material,meta),image=join(tmp,'review.png');
    await generate(sheetData(meta,facts),image);
    const root=join(tmp,'教育反馈'),date='2026-11-15';
    const args={root,meta,facts,body:composeFeedback(meta,facts),image,generatedDate:date};
    await mkdir(join(root,'课堂反馈'),{recursive:true});
    const conflict=join(root,'课堂反馈',date);
    await writeFile(conflict,'受控测试：日期目录被一个同名文件占用');
    await assert.rejects(saveFeedbackPair(args),/有效目录|ENOTDIR/);
    await rm(conflict);
    await symlink(tmp,conflict);
    await assert.rejects(saveFeedbackPair(args),/反馈文件夹内/);
    await rm(conflict);
    const first=await saveFeedbackPair(args);
    const second=await saveFeedbackPair(args);
    assert.equal(first.dateSource,'生成日期');
    assert.equal(first.dir,join(root,'课堂反馈',date,date+'_比热容'));
    assert.match(second.txtPath,/_v2_朋友圈文案\.txt$/);
    assert.match(second.pngPath,/_v2_朋友圈配图\.png$/);
    assert.equal(await readFile(first.txtPath,'utf8'),args.body);
    assert((await stat(first.pngPath)).size>10000);
  }finally{await rm(tmp,{force:true,recursive:true});}
});

test('课次学习反馈完整写入三个文件，重复保存可恢复且下载拒绝符号链接',async()=>{
  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-learning-bundle-')));
  try{
    const python=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','bin','python3');
    const generate=createImageRenderer(process.cwd(),python);
    const renderReport=createLessonReportRenderer(process.cwd(),python);
    const meta={date:'2026-11-15',grade:'九年级',lessonNo:'1',topic:'第1讲｜内能和比热容'};
    const facts=extractLocalFacts(material,meta), image=join(tmp,'review.png'), root=join(tmp,'教育反馈');
    const sheet=sheetData(meta,facts);
    assert.equal(sheet.lesson,'九年级');
    assert.equal(sheet.title,'内能和比热容');
    await generate(sheet,image);
    const dir=join(root,'课堂反馈',meta.date,'2026-11-15_内能和比热容');
    await mkdir(dir,{recursive:true});
    const copyDir=join(dir,'朋友圈文案');
    await mkdir(copyDir,{recursive:true});
    const manual=join(copyDir,'内能和比热容_朋友圈文案.txt');
    await writeFile(manual,'已交付的文案');
    const args={root,meta,facts,body:composeFeedback(meta,facts),image,renderReport,ranges:[{start:9,end:44}]};
    const save=await saveLearningFeedback(args);
    assert.equal(save.dir,dir);
    assert.equal(save.version,2);
    assert.doesNotMatch(save.docxPath,/第1讲/u);
    assert.equal(await readFile(manual,'utf8'),'已交付的文案');
    assert.equal(await readFile(save.txtPath,'utf8'),args.body);
    assert.match(args.body,/升温更少说明什么/);
    assert.deepEqual(await readFile(save.pngPath),await readFile(image));
    assert.equal((await readFile(save.docxPath)).subarray(0,4).toString('hex'),'504b0304');
    assert.deepEqual(await saveLearningFeedback(args),save);

    const production=Object.create(TeachingProduction.prototype);
    production.desktop=root;
    const record={versions:[{...save,id:'saved'}]};
    assert.deepEqual(await production.feedbackDownload(record,'copy','saved'),{file:save.txtPath,mime:'text/plain; charset=utf-8'});
    await assert.rejects(production.feedbackDownload(record,'report','missing'),/还没有保存/);
    await rm(save.docxPath);
    await symlink(manual,save.docxPath);
    await assert.rejects(production.feedbackDownload(record,'report',null),/不可下载/);
  }finally{await rm(tmp,{force:true,recursive:true});}
});

test('本节课只收录音，归档课次目录内恰好生成四项配套成品',async()=>{
  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-classroom-deliverables-')));
  try{
    const production=Object.create(TeachingProduction.prototype);
    production.meta=()=>({date:'2026-11-23',grade:'九年级',lessonNo:'8',topic:'欧姆定律应用',sessionId:'session'});
    production.put=value=>value;
    assert.throws(()=>production.newRecording({classroom:true,name:'2026-11-23 14点08分.mp4',size:1,meta:{sessionId:'session'}}),/只接收课堂录音/);
    const accepted=production.newRecording({classroom:true,name:'2026-11-23 14点08分.m4a',size:1,meta:{sessionId:'session'}});
    assert.equal(accepted.purpose,'transcript');
    assert.equal(accepted.classroom,true);

    const generate=createImageRenderer(process.cwd(),join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','bin','python3'));
    const meta={date:'2026-11-23',grade:'九年级',lessonNo:'8',topic:'欧姆定律应用'};
    const facts=extractLocalFacts(material,meta),image=join(tmp,'feedback.png'),root=join(tmp,'教育反馈');
    await generate(sheetData(meta,facts),image);
    const folder=await classroomArchiveFolder(root,meta.date,'下午14点08分_欧姆定律应用');
    assert.equal(folder,join(root,'课堂反馈',meta.date,'下午14点08分_欧姆定律应用'));
    const args={root,meta,facts,body:'第8讲｜同样加热，水和油为什么升温不同？\n先核对质量与供热条件，再比较温升。',
      parentText:'第8讲｜本课练习了按条件比较温升。回家可以问：质量和吸热量相同时，温升更小说明什么？',
      image,promo:image,generatedDate:meta.date,source:{date:meta.date,folder}};
    const first=await saveClassroomDeliverables(args);
    assert.equal(first.version,1);
    assert.equal(await readFile(first.txtPath,'utf8'),'同样加热，水和油为什么升温不同？\n先核对质量与供热条件，再比较温升。');
    assert.equal(await readFile(first.parentPath,'utf8'),'本课练习了按条件比较温升。回家可以问：质量和吸热量相同时，温升更小说明什么？');
    assert.equal(new Set([first.txtPath,first.promoPath,first.parentPath,first.pngPath]).size,4);
    assert.deepEqual((await readdir(folder)).sort(),
      ['欧姆定律应用_反馈图.png','欧姆定律应用_复习图.png','欧姆定律应用_家长反馈.txt','欧姆定律应用_朋友圈文案.txt'].sort());
    const momentsImage=join(tmp,'moments.png');
    await generate({...sheetData(meta,facts),kind:'moments',lessonData:{diagram:{kind:'heat_specific',labels:['等质量','同加热','比ΔT']},momentsCard:{kicker:'比热容',headline:'同样加热，谁升温更慢？',subline:'比热容看温升前，先看质量是否相同。',steps:[{tag:'先控制',text:'确保质量与加热条件相同',formula:'m水 = m油'},{tag:'再比较',text:'吸收相同热量时，温升小的一方比热容大',formula:'c = Q/(mΔT)'}],mistakeTip:'别把末温相同直接当成温升相同。',takeaway:'合上笔记，用公式说清控制条件。'}}},momentsImage);
    const second=await saveClassroomDeliverables({...args,momentsImage,body:args.body+' 复习时把依据说完整。'});
    assert.equal(second.version,2);
    assert.match(second.momentsImagePath,/_v2_朋友圈配图\.png$/);
    assert.equal(await readFile(first.txtPath,'utf8').then(value=>value.endsWith('完整。')),false);
  }finally{await rm(tmp,{force:true,recursive:true});}
});
