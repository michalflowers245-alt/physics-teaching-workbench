import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,mkdir,readFile,realpath,rm,stat,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {DeepSeekLesson} from '../server/deepseek-lesson.mjs';
import {ANIME_SCENE_KINDS, ANIME_STYLES, IMAGE_LAYOUT_VERSION, PROMPT_VERSION, buildTranscriptEvidence} from '../server/lesson-prompts.mjs';
import {alignAnimeSceneKind, checkPhysicsRules, pickAnimeStyle, validateMomentsStyle, validateTrafficTitles} from '../server/lesson-validator.mjs';
import {coverCardData, createImageRenderer, verifyPng} from '../server/production-feedback.mjs';
import {sendJson} from '../server/routes.mjs';
import {TeachingProduction} from '../server/teaching-production.mjs';

const key='sk-fixture-test-only-key';
const invalidKey='sk-fixture-rejected-key';
const sourceId='00000000-0000-4000-8000-000000000001';
const feedbackId='00000000-0000-4000-8000-000000000002';
const deliveryFolder='2026-11-19_九年级_比热容';
// Deliberately include stale conflicting meta.topic ('欧姆定律的应用') to test override!
const meta={date:'2026-11-19',grade:'九年级',lessonNo:'',topic:'欧姆定律的应用',sessionId:''};
const cues=[
  {start:12,end:18,text:'好吗，好吗，好吗，好吗，好吗，好吗，感谢观看，记得订阅'},
  {start:46,end:49,text:'课前提问，下面先点名。'},
  {start:50,end:52,text:'报一下姓名和电话：测试小甲，13800001234。'},
  {start:88,end:95,text:'用同样的加热器给等质量的水和油加热相同时间，再比较温度升高了多少。'},
  {start:619,end:632,text:'热机效率要看燃料放热中有多大比例做了有用功。'}
];
const outline={
  topic:'比热容实验与热机效率',
  gradeHint:'九年级',
  lessonType:'experiment',
  coreConflict:{text:'同样加热，为什么水和油升温快慢不同？',sources:['T001'],evidenceType:'classroom_fact'},
  knowledge:[{title:'比热容对比',text:'实验中控制质量与吸热量相同，再用温升比较比热容大小。',formula:'c = Q/(mΔT)',sources:['T001','T002'],evidenceType:'classroom_fact'}],
  methods:[{title:'控制变量顺序',text:'先核对质量是否相同，再由加热时间比较吸热量，最后比较温度变化量。',formula:'Q = cmΔT',sources:['T001'],evidenceType:'classroom_fact'}],
  formulasAndUnits:[{expr:'η = W有 / Q放',meaning:'有用机械功与燃料放热之比',unitNote:'无单位，常用百分比',sources:['T002']}],
  workedExample:null,
  mistakes:[{wrong:'只看末温高低就直接比较比热容大小',right:'必须先控制质量相等并比较温度变化量',sources:['T001']}],
  parentQuestion:{question:'等质量的水和油吸收同样多的热，谁升温更少，为什么？',checkPoint:'能说出质量与吸热量相同时，比热容越大温升越小',sources:['T001']},
  diagram:{kind:'heat_specific',caption:'等质量比热容控制变量分析',labels:['等质量m','同热源t','比温升ΔT']},
  internalNotes:'已过滤ASR重复幻觉与隐私窗口'
};
const deliverables={
  useExample:false,
  knowledge:[{text:'等质量的物质吸收等量热时，温升小的一方比热容大。',sources:['T001']}],
  methods:[
    {text:'先固定质量和加热功率，用加热时间比较吸热量，再读温差。',sources:['T001']},
    {text:'算热机效率时先找有用功，再除以燃料完全燃烧放出的热量。',sources:['T002']}
  ],
  mistakes:['读初温和末温之差，别把末温直接当成温升。'],
  parentQuestion:'等质量的水和油吸收同样多的热，谁升温更少，为什么？',
  parentText:'家长您好，今天把比热容实验和热机效率的做题抓手理清了：比较不同物质吸热本领，要先保证质量与供热条件相同，再看升高了多少度；算热机效率则要分清有用功和总放热。回家花5分钟让孩子合上笔记，说一遍为什么先控制质量。您可以直接问：等质量的水和油吸收同样多的热，谁升温更少，为什么？',
  momentsText:'同样加热，为啥水比油升温慢？📌\n\n比热容用 c=Q/(mΔT) 控质量再比温升👇\n热机用 η=W有/Q放 分清有用功与总放热💡\n\n吃透一题通解，一类题都会了✅\n\n#张老师的物理课堂 #初中物理',
  trafficTitles:[
    '九年级比热容大坑：同样加热末温一样，凭啥不是比热容相等？',
    '刷10道不如吃透这1道！初三比热容与热机通解，换题也能做',
    '公式全背了还是错？九年级热学就差这1步，转给孩子'
  ],
  animeCover:{
    badge:'九年级物理 · 1图秒懂',
    line1:'同样加热水和油升温',
    highlightLine:'末温相同就一样？',
    bubble:'咦？加热一样久，看末温不对吗？',
    wrongShort:'只看末温高低就判比热容',
    rightShort:'先控等质量，再用温升 ΔT 比较',
    formula:'c = Q / (mΔT)',
    formulaResult:'同质同吸热，温升小则 c 大',
    footer:'一次只记这 1 招 ✨ 下次比热容不丢分！',
    sceneKind:'heat_specific',
    sources:['T001']
  },
  momentsCard:{
    kicker:'比热容避坑',
    headline:'同样加热，谁升温更少？',
    highlightWord:'谁升温更少？',
    diagramKind:'heat_specific',
    subline:'比热容题别只盯末温，先锁住质量与吸热两个条件。',
    wrongMyth:'只看末温一样就猜比热容相等',
    rightRule:'先控等质量，再比较温升大小',
    steps:[
      {tag:'先控质量',text:'确认水和油的质量相等且加热器规格相同',formula:'m水 = m油'},
      {tag:'再比温升',text:'相同吸热时，温度变化量越小，比热容越大',formula:'c = Q/(mΔT)'}
    ],
    mistakeTip:'别把末温相同直接当成温度变化量相同。',
    takeaway:'做比热容题，先看条件控制再下结论。',
    sources:['T001']
  },
  feedbackCard:{
    headline:'比热容比较与热机效率抓手',
    diagramKind:'heat_specific',
    highlights:['用同一热源加热等质量水和油，由温升比较比热容','热机效率区分有用功与燃料完全燃烧总放热'],
    methodLine:'先核对质量与吸热量条件，再比较温度变化量；热机计算用有用能量除以总放热。',
    homeAction:'回家花 5 分钟合上笔记，口述一次控制变量判断过程。',
    parentAsk:'等质量的水和油吸收同样多的热，谁升温更少，为什么？',
    checkPoint:'能讲清等质量、等吸热下，比热容越大温升越小。',
    sources:['T001','T002']
  },
  reviewSheet:{
    subtitle:'先控质量与供热条件，再用温升比较比热容',
    useExample:false,
    quickCheck:'如果初温不同而末温相同，能直接说温升相同吗？',
    sources:['T001']
  }
};
const completion = data => Response.json({
  model:'deepseek-flash',choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}],
  usage:{total_tokens:123}
});

test('转写预清洗折叠 Whisper 循环幻觉并脱敏隐私信息',()=>{
  const {blocks}=buildTranscriptEvidence(cues,['测试小甲']);
  assert.equal(blocks.length,2);
  const joined=blocks.map(b=>b.text).join('\n');
  assert(!joined.includes('感谢观看'));
  assert(!joined.includes('好吗'));
  assert(!joined.includes('测试小甲'));
  assert(!joined.includes('13800001234'));
});

test('课堂 API 接入、防串题、五件套保存、失败部分保留与重试恢复',async t=>{
  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-deepseek-v2-')));
  const requests=[];
  let failure='network';
  const ai=new DeepSeekLesson({keyPath:join(tmp,'private','key'),fetchImpl:async(url, options)=>{
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(options.redirect,'error');
    const {messages,thinking}=JSON.parse(options.body);
    const input=messages[1].content;
    requests.push({input,thinking:thinking.type,system:messages[0].content});
    if(input==='返回连接测试 JSON。'){
      return options.headers.Authorization==='Bearer '+invalidKey ? new Response(null,{status:401}) : completion({ok:true});
    }
    if(failure==='network')return new Response(null,{status:503});
    if(failure==='truncated'){
      return Response.json({model:'deepseek-flash',choices:[{finish_reason:'length',message:{content:'{"topic"'}}]});
    }
    const payload=JSON.parse(input);
    if(payload.transcript){
      assert(!input.includes('欧姆定律的应用'));
      assert(payload.transcript.some(block=>block.start===619));
      assert(!input.includes('测试小甲'));
      assert(!input.includes('13800001234'));
      assert.deepEqual(payload.transcript.map(block=>block.id),['T001','T002']);
      if(failure==='heat'){
        return completion({...outline,workedExample:{title:'水油对比',given:'等质量的水和油加热后末温相同。',ask:'求比热容比',
          steps:['水的加热时间为油的两倍。','由此得水的比热容是油的两倍。'],conclusion:'c水=2c油',sources:['T001']}});
      }
      return completion(failure==='bad-evidence'?{...outline,knowledge:[{...outline.knowledge[0],sources:['T777']}]}:outline);
    }
    if(failure==='heat'){
      assert.equal(payload.outline.workedExample,null);
      return completion({...deliverables,momentsText:deliverables.momentsText+'水的比热容是油的两倍。'});
    }
    if(failure==='hype'){
      return completion({...deliverables,momentsText:'家长必看！90%学生都会错的比热容题，轻松提分就靠这一招。'+deliverables.momentsText});
    }
    if(failure==='physics'){
      return completion({...deliverables,momentsCard:{...deliverables.momentsCard,subline:'记住以下简化口诀：',
        steps:[{tag:'捷径',text:'Q相同比温升，温升相同比Q',formula:'Q比ΔT'},{tag:'收束',text:'直接判断大小',formula:''}]}});
    }
    return completion(deliverables);
  }});
  const data=join(tmp,'data'), desktop=join(tmp,'desktop'),oldDir=join(desktop,'history');
  await mkdir(oldDir,{recursive:true});
  const oldFile=join(oldDir,'原复习图.png');
  await writeFile(oldFile,'historical-file');
  const store={data,get:()=>({state:{students:{test:{name:'测试小甲'}}}})};
  const production=new TeachingProduction(resolve('.'),store,{},{
    PANEL_FEEDBACK_DIR:desktop,PANEL_FEEDBACK_DESKTOP_COPY:feedbackId+'|'+deliveryFolder
  },null,{lessonAI:ai});
  const server=createServer(async(req,res)=>{
    try { if(!await production.run(req,res,new URL(req.url,'http://localhost')))sendJson(res,404,{}); }
    catch(error){ sendJson(res,error.status||500,{error:error.message,...error.extra}); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    production.close();
    await rm(tmp,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+server.address().port+'/api/teaching-production';
  const post=(path,body={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const moment='/moments/'+feedbackId;
  const idle=async id=>{
    await (production.writing.get('moments:'+id)||delay(1));
    return await fetch(base+'/moments/'+id).then(response=>response.json());
  };
  const recording=production.put({kind:'recording',id:sourceId,meta,status:'done',purpose:'transcript',sourceHash:'example-source'});
  production.remember(production.transcriptKey(recording),cues);
  production.put({kind:'moments',id:feedbackId,recordingId:sourceId,reviewOnly:true,bundle:true,classroom:true,meta,status:'saved',
    versions:[{id:'first',dir:oldDir,pngPath:oldFile}],generatedDate:meta.date,facts:{topic:'欧姆定律的应用'}});

  assert.equal((await fetch(base+'/deepseek').then(r=>r.json())).configured,false);
  assert.equal((await post(moment+'/rebuild')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_not_configured');
  assert.equal(requests.length,0);
  assert.equal((await post('/deepseek',{apiKey:invalidKey})).status,422);
  const connection=await post('/deepseek',{apiKey:key});
  assert.equal(connection.status,200);
  assert.deepEqual(await connection.json(),{configured:true,model:'deepseek-flash',managedByEnvironment:false});
  const dsStatus=await fetch(base+'/deepseek').then(r=>r.json());
  assert.equal(dsStatus.promptVersion,PROMPT_VERSION);
  assert.equal(dsStatus.imageLayoutVersion,IMAGE_LAYOUT_VERSION);
  assert.equal((await stat(join(tmp,'private','key'))).mode&0o777,0o600);

  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_upstream');
  assert.equal(await fetch(base+moment+'/download/review').then(r=>r.text()),'historical-file');

  failure='truncated';
  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_invalid');

  failure='bad-evidence';
  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_invalid');

  failure='hype';
  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_hype');

  failure='heat';
  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_example');

  failure='physics';
  const callsBeforePhysics=requests.length;
  assert.equal((await post(moment+'/retry')).status,202);
  assert.equal((await idle(feedbackId)).errorCode,'deepseek_physics');
  assert.equal(requests.length-callsBeforePhysics,3);

  failure='';
  const realRenderImage=production.renderImage;
  production.renderImage=async()=>{throw new Error('模拟渲染中断');};
  const callsBeforeRenderFail=requests.length;
  assert.equal((await post(moment+'/retry')).status,202);
  const renderFailed=await idle(feedbackId);
  assert.equal(renderFailed.status,'failed');
  assert.equal(renderFailed.failureStage,'图片渲染与保存');
  assert.equal(renderFailed.versions.length,1);
  assert.equal(requests.length-callsBeforeRenderFail,2);

  production.renderImage=realRenderImage;
  const callsBeforeRecover=requests.length;
  assert.equal((await post(moment+'/retry')).status,202);
  const done=await idle(feedbackId);
  assert.equal(done.status,'saved',done.error);
  assert.equal(requests.length-callsBeforeRecover,0);
  assert.equal(done.versions.length,2);
  assert.equal(done.factModel,'deepseek-flash');
  assert.equal(done.promptVersion,PROMPT_VERSION);
  assert.equal(done.imageLayoutVersion,IMAGE_LAYOUT_VERSION);
  assert.equal(done.facts.topic,outline.topic);
  assert.equal(done.meta.topic,outline.topic);
  assert(done.body.includes('\n\n'));
  assert(!done.body.includes('欧姆定律'));
  assert(done.metadataHistory?.some(h=>h.meta?.topic==='欧姆定律的应用'));
  assert.deepEqual(done.reviewRanges,[{start:88,end:95},{start:619,end:632}]);
  assert.equal(await fetch(base+moment+'/download/review?version=first').then(r=>r.text()),'historical-file');

  for (const [type,keyName,w,h] of [['review','pngPath',1600,0],['poster','promoPath',1600,0],['moments','momentsImagePath',1080,0],['cover','coverImagePath',1080,1350],['titles','titlesPath',0,0],['parent','parentPath',0,0],['copy','txtPath',0,0]]){
    const response=await fetch(base+moment+'/download/'+type);
    assert.equal(response.status,200);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert(bytes.equals(await readFile(done.versions.at(-1)[keyName])));
    if (w) assert.equal(bytes.readUInt32BE(16),w);
    if (h) assert.equal(bytes.readUInt32BE(20),h);
  }
  assert.equal(done.trafficTitle,deliverables.trafficTitles[0]);

  const snapshotFacts=JSON.stringify(done.facts);
  assert.equal((await post(moment+'/image',{baseUpdated:done.updated})).status,202);
  const afterImageOnly=await idle(feedbackId);
  assert.equal(JSON.stringify(afterImageOnly.facts),snapshotFacts);
  assert.equal((await post(moment+'/save',{baseUpdated:afterImageOnly.updated,body:afterImageOnly.body+'\n复习时先把质量条件写出来。'})).status,202);
  const afterEdit=await idle(feedbackId);
  assert.equal(afterEdit.status,'saved',afterEdit.error);
  assert.equal(afterEdit.versions.length,3);
  assert(afterEdit.body.endsWith('复习时先把质量条件写出来。'));
  assert.equal(JSON.stringify(afterEdit.facts),snapshotFacts);
});

test('朋友圈文案短版微信格式校验（字数、分段、emoji、单井号标签与自动纠偏）',async t=>{
  assert.throws(
    ()=>validateMomentsStyle('刷十道散题不如拆透一题✨\n\n' + '核心通解拆解'.repeat(40) + '\n\n一题通一类✅\n\n#张老师的物理课堂 #初中物理'),
    err=>err?.extra?.code==='deepseek_moments_style'
  );
  assert.throws(
    ()=>validateMomentsStyle('刷十道散题，不如把一道月考真题拆到透。\n\n今天用一道热机效率真题讲透通解框架，按目的对号入座。\n\n吃透一道题，一类题都会了。\n\n#张老师的物理课堂 #初中物理'),
    err=>err?.extra?.code==='deepseek_moments_style'
  );
  assert.throws(
    ()=>validateMomentsStyle('刷十道散题不如把一道月考真题拆到透✨今天用一道热机效率真题讲透通解框架💡吃透一道题，一类题都会了✅ #张老师的物理课堂 #初中物理'),
    err=>err?.extra?.code==='deepseek_moments_style'
  );
  const normalized=validateMomentsStyle('刷十道散题，不如把一道月考真题拆到透✨\n\n今天拿雅礼第三次月考这道题讲透通解👇\n先定总盘子，再找有用功💡\n\n吃透一道真题，一类题都会了✅\n\n#张老师的物理课堂# #初中物理#');
  assert(normalized.includes('#张老师的物理课堂 #初中物理'));
  assert(!normalized.includes('#张老师的物理课堂#'));
  const noFormula='孩子做压强题老丢分？不是不会，是换个情境就乱套📌\n\n今天讲透容器压强题👇\n先判类型再算总重力💡\n\n吃透一题通一类✅\n\n#张老师的物理课堂 #初中物理';
  assert.throws(
    ()=>validateMomentsStyle(noFormula,{requireFormula:true}),
    err=>err?.extra?.code==='deepseek_moments_style'
  );
  assert.doesNotThrow(()=>validateMomentsStyle(noFormula,{requireFormula:false}));
  assert.doesNotThrow(()=>validateMomentsStyle('孩子做压强题老丢分？不是公式没背，是换个情境就乱套📌\n\n固体压强抓 p=F/S👇\n先确定受压面再算总压力💡\n\n吃透一题通一类✅\n\n#张老师的物理课堂 #初中物理',{requireFormula:true}));
  assert.doesNotThrow(()=>checkPhysicsRules([['加热水时 W有=Q吸=cmΔT']]));
  assert.throws(()=>checkPhysicsRules([['加热水时 W有=Q放']]),err=>err?.extra?.code==='deepseek_physics');
  assert.throws(()=>checkPhysicsRules([['加热水时 W有=Q']]),err=>err?.extra?.code==='deepseek_physics');

  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-moments-v23-')));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  let deliverablesCalls=0;
  const ai=new DeepSeekLesson({
    keyPath:join(tmp,'key'),
    envKey:key,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(JSON.parse(options.body).messages[1].content);
      if(payload.transcript) return completion(outline);
      deliverablesCalls++;
      if(deliverablesCalls===1){
        return completion({
          ...deliverables,
          momentsText:'同样加热相同时间，为什么水的温度总比油升得慢？很多孩子只会死背公式却不会换场景使用。今天把一道月考真题从头到尾拆开来讲一遍，先把控制变量列出来，再看相同时间代表相同吸热，最后比温度变化量，大家以后遇到水油对比题都可以照这个思路去做，欢迎家长回家提问。'
        });
      }
      return completion(deliverables);
    }
  });
  const res=await ai.analyze({cues,meta:{grade:'九年级'}});
  assert.equal(deliverablesCalls,2);
  assert.equal(res.promptVersion,PROMPT_VERSION);
  assert(res.momentsText.length>=65 && res.momentsText.length<=210);
  assert((res.momentsText.match(/\p{Extended_Pictographic}/gu)||[]).length>=1);
});

test('网感流量标题硬校验、9类动漫场景对齐与标题自动纠偏',async t=>{
  assert.throws(
    ()=>validateTrafficTitles(['雅礼第三次月考第24题 | 热机效率','长郡填空压轴：8V和13Ω怎么来','公式全背了还是错？九年级热机就差这1步，转给孩子']),
    err=>err?.extra?.code==='deepseek_title_style'
  );
  assert.throws(
    ()=>validateTrafficTitles(['太短了','长郡月考填空压轴：开关一换就蒙？3步通解全拿下','九年级电功率大坑：100W灯接一半电压，凭啥不是50W？']),
    err=>err?.extra?.code==='deepseek_title_style'
  );
  const valid=validateTrafficTitles([
    '长郡月考填空压轴：开关一换就蒙？3步通解全拿下',
    '九年级电功率大坑：100W灯接一半电压，凭啥不是50W？',
    '刷10道不如吃透这1道！初三热机效率通解，换题也能做'
  ]);
  assert.equal(valid.length,3);
  assert.equal(alignAnimeSceneKind('','circuit_short'),'circuit_switch');
  assert.equal(alignAnimeSceneKind('','circuit_series_parallel'),'circuit_switch');
  assert.equal(alignAnimeSceneKind('','circuit_power'),'circuit_power');
  assert.equal(alignAnimeSceneKind('','electroscope_charge'),'electroscope_charge');
  assert.equal(alignAnimeSceneKind('','heat_engine'),'heat_engine');
  assert.equal(alignAnimeSceneKind('','heat_specific'),'heat_specific');
  assert.equal(alignAnimeSceneKind('','force_pressure'),'force_pressure');
  assert.equal(alignAnimeSceneKind('','buoyancy_liquid'),'buoyancy_liquid');
  assert.equal(alignAnimeSceneKind('','optics_reflect'),'optics_reflect');
  assert.equal(alignAnimeSceneKind('常规思路','steps_flow'),'general_eureka');

  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-title-repair-v24-')));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  let deliverablesCalls=0;
  const ai=new DeepSeekLesson({
    keyPath:join(tmp,'key'),
    envKey:key,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(JSON.parse(options.body).messages[1].content);
      if(payload.transcript) return completion(outline);
      deliverablesCalls++;
      if(deliverablesCalls===1){
        return completion({
          ...deliverables,
          trafficTitles:[
            '雅礼第三次月考第24题 | 热机效率',
            '长郡填空压轴：8V和13Ω怎么来',
            '九年级物理第8讲总结'
          ]
        });
      }
      return completion(deliverables);
    }
  });
  const res=await ai.analyze({cues,meta:{grade:'九年级'}});
  assert.equal(deliverablesCalls,2);
  assert.equal(res.trafficTitle,deliverables.trafficTitles[0]);
  assert.equal(res.lessonData.animeCover.sceneKind,'heat_specific');
});

test('11种封面主题均可渲染为1080x1350；无已授权角色素材时使用原创矢量示意图',async t=>{
  assert.equal(ANIME_STYLES.length,11);
  const legacyStyles=['campus_boy','pastel_girl','chibi_cat_lab','q_teacher'];
  const newStyles=ANIME_STYLES.filter(style=>!legacyStyles.includes(style));
  assert.equal(newStyles.length,7);

  let bundledAssets=0;
  for (const style of legacyStyles){
    for (const scene of ANIME_SCENE_KINDS){
      const file=resolve('assets','anime-scenes',style,scene+'.jpg');
      try { const info=await stat(file); assert(info.isFile() && info.size>50_000,`${style}/${scene}.jpg 损坏`); bundledAssets++; }
      catch(error) { if(error.code!=='ENOENT') throw error; }
    }
  }
  const domainFiles=['electric','thermal','mechanics','general'];
  for (const style of newStyles){
    for (const domain of domainFiles){
      const file=resolve('assets','anime-scenes',style,domain+'.jpg');
      try { const info=await stat(file); assert(info.isFile() && info.size>50_000,`${style}/${domain}.jpg 损坏`); bundledAssets++; }
      catch(error) { if(error.code!=='ENOENT') throw error; }
    }
  if(bundledAssets===0) t.diagnostic('未随公开源码分发第三方或未核实授权的角色素材；本测试使用代码生成的原创矢量物理示意图。');
  }
  assert.equal(pickAnimeStyle('fox_alchemist','seed'),'fox_alchemist');
  const fallbackStyle=pickAnimeStyle('unknown_style','容器对桌面压强');
  assert(ANIME_STYLES.includes(fallbackStyle));

  const rendererSrc=await readFile(resolve('scripts','render-html-png.mjs'),'utf8');
  assert(!rendererSrc.includes('brand-stamp'));

  const tmp=await realpath(await mkdtemp(join(tmpdir(),'physics-anime-styles-v250-')));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const render=createImageRenderer(resolve('.'),join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','bin','python3'));
  for (const style of ANIME_STYLES){
    const out=join(tmp,style+'.png');
    await render(coverCardData({grade:'九年级',topic:'热机效率'},outline,{
      ...deliverables,
      animeCover:{...deliverables.animeCover,style}
    }),out);
    const bytes=await verifyPng(out,{expectedWidth:1080,minHeight:1350,maxHeight:1350});
    assert.equal(bytes.readUInt32BE(16),1080);
    assert.equal(bytes.readUInt32BE(20),1350);
  }
});
