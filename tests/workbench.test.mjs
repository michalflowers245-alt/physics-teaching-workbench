import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
const files = await Promise.all(["app.js", "gate.js", "workbench.js", "gate-workbench.js"].map(file => readFile(new URL("../" + file, import.meta.url), "utf8")));
function harness() {
  const storage = new Map();
  const context = vm.createContext({
    crypto: webcrypto, structuredClone, AbortSignal, console, URL, Blob,
    setTimeout: () => 1, clearTimeout: () => {}, requestAnimationFrame: () => {},
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, clearTimeout() {}, setTimeout() {} },
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    CSS: { escape: String }, navigator: { sendBeacon() {} },
  });
  files.forEach(source => vm.runInContext(source, context));
  vm.runInContext('const wbTestRender = render;', context);
  vm.runInContext('render = function() {}; toast = function() {}; wbSetJobUI = function() {}; wbUpdateSaveIndicator = function() {}; wbUI(); state.lesson.gradeId = state.grades[0].id;', context);
  return { context, run: code => vm.runInContext(code, context), storage };
}
function fixture(h) {
  h.context.fixturePlan = { version:1, locked:true, sources:[{name:"讲义.pdf",content:"密度=m/V；3道计算题。"}], lessons:[
    {id:"l1",title:"密度",skipLock:false,tasks:[
      {id:"k1",type:"knowledge",label:"密度",source:"讲义.pdf",standard:"能复述公式"},
      {id:"e1",type:"exercise",source:"讲义.pdf",question:"第1题",questionType:"计算",threshold:"100%"},
      {id:"e2",type:"exercise",source:"讲义.pdf",question:"第2题",questionType:"计算",threshold:"100%"},
      {id:"e3",type:"exercise",source:"讲义.pdf",question:"第3题",questionType:"计算",threshold:"100%"}
    ]},
    {id:"l2",title:"实验",skipLock:false,tasks:[{id:"k2",type:"knowledge",label:"操作",source:"讲义.pdf",standard:"能复述步骤"}]}
  ]};
  h.run('state.gate.plan=structuredClone(fixturePlan); state.gate.sources=structuredClone(fixturePlan.sources); state.gate.studentName="测试学生"; state.gate.mode="student"; saveState=function(){};');
}
test("render is deferred while Chinese input composition is active", () => {
  const h = harness();
  h.run('workbench.composing=true; workbench.deferred=false; wbTestRender();');
  assert.equal(h.run('workbench.deferred'), true);
  assert.equal(h.run('workbench.mounted'), false);
});
test("locked edit preserves active plan and progress", () => {
  const h = harness(); fixture(h);
  h.run('state.gate.progress = {student:{l1:{e1:{status:"passed"}}}}; state.gate.mode="admin"; gateMarkPlanEdited(); gatePlan().lessons[0].tasks[0].standard="新标准";');
  assert.equal(h.run('state.gate.plan.lessons[0].tasks[0].standard'), "能复述公式");
  assert.equal(h.run('state.gate.progress.student.l1.e1.status'), "passed");
  assert.equal(h.run('state.gate.draftPlan.locked'), false);
});
test("revision invalidates only changed tasks", () => {
  const h = harness(); fixture(h);
  const result = h.run('JSON.stringify((function(){ const old=state.gate.plan, next=structuredClone(old); next.lessons[0].tasks[0].standard="能推导公式"; const p={s:{l1:{k1:{status:"passed"},e1:{status:"passed"}},l2:{k2:{status:"passed"}}}}; return gwReconcileProgress(old,next,p); })())');
  const r = JSON.parse(result);
  assert.equal(r.s.l1.k1, undefined);
  assert.equal(r.s.l1.e1.status, "passed");
  assert.equal(r.s.l2.k2.status, "passed");
});
test("changed source invalidates citing tasks", () => {
  const h = harness(); fixture(h);
  assert.equal(h.run('(function(){const next=structuredClone(state.gate.plan);next.sources[0].content="已修订正文";return Object.keys(gwReconcileProgress(state.gate.plan,next,{s:{l1:{e1:{status:"passed"}}}}).s.l1).length;})()'), 0);
});
test("one percent is not interpreted as 100 percent; malformed thresholds rejected", () => {
  const h = harness();
  assert.equal(h.run('gateNormalizeRate(1)'), 1);
  assert.equal(h.run('gateNormalizeRate(null)'), null);
  assert.equal(h.run('gateNormalizeRate("")'), null);
  assert.equal(h.run('gateThresholdNumber("100%")'), 100);
  assert.equal(h.run('gateThresholdNumber("120%")'), null);
  assert.equal(h.run('gateThresholdNumber("0%")'), null);
});
test("all items control the next lesson", () => {
  const h = harness(); fixture(h);
  h.run('state.gate.progress = {s:{l1:{e1:{status:"passed"},e2:{status:"passed"},e3:{status:"passed"}}}};');
  assert.equal(h.run('gateCurrentLesson(state.gate.progress.s).id'), "l1");
  assert.match(h.run('gateBlockedMessage(state.gate.plan.lessons[0],state.gate.progress.s)'), /无法直接进入下一课。$/);
  h.run('state.gate.progress.s.l1.k1={status:"passed"};');
  assert.equal(h.run('gateCurrentLesson(state.gate.progress.s).id'), "l2");
});
test("late disk acknowledgement does not mark newer revision saved", async () => {
  const h = harness(); let release;
  h.context.fetch = () => new Promise(resolve => release = resolve);
  h.run('workbench.revision=1;workbench.saveStatus="saving";');
  const pending = h.run('persistPanelState({},1)');
  h.run('workbench.revision=2;');
  release({ ok:true, json:async () => ({ok:true,savedAt:new Date().toISOString()}) }); await pending;
  assert.equal(h.run('workbench.saveStatus'), "saving");
  assert.equal(h.run('workbench.persistedRevision'), 1);
});
test("failed disk write reports browser-only backup", async () => {
  const h = harness();
  h.context.fetch = async () => ({ok:false,status:500});
  h.run('workbench.revision=2;workbench.browserSaved=true;');
  await h.run('persistPanelState({},2)');
  assert.equal(h.run('workbench.saveStatus'), "browser");
});
test("browser and disk failures report unsaved", async () => {
  const h = harness(); h.context.fetch = async () => { throw new Error("offline"); };
  h.run('workbench.revision=2;workbench.browserSaved=false;');
  await h.run('persistPanelState({},2)');
  assert.equal(h.run('workbench.saveStatus'), "error");
});
test("AI reply cannot cross course context", async () => {
  const h = harness(); let release;
  h.context.deferModel = () => new Promise(resolve => release = resolve);
  h.run('wbOriginal.callVisionModel=deferModel;');
  const pending = h.run('callVisionModel("test")');
  h.run('state.lesson.lessonNo="2";'); release("answer");
  await assert.rejects(pending, /课程已切换/);
});
test("duplicate jobs issue one request", async () => {
  const h = harness(); let release, calls = 0;
  h.context.job = () => { calls++; return new Promise(resolve => release = resolve); };
  const first = h.run('wbRunJob("test",job)'); await h.run('wbRunJob("test",job)');
  assert.equal(calls, 1);
  release("done"); await first; assert.equal(h.run('workbench.job'), null);
});
test("student switching keeps answer with originating student", async () => {
  const h = harness(); fixture(h); let release;
  h.context.deferModel = () => new Promise(resolve => release = resolve);
  h.run('callVisionModel=deferModel; document.querySelector=function(){return {value:"ρ=m/V=2g/cm³"}};');
  const originalKey = h.run('gateProgressKey()');
  const pending = h.run('gateVerifyTask("l1","e1")');
  h.run('state.gate.studentName="另一学生";');
  release(JSON.stringify({result:"pass",reason:"依据正确",correctRate:100})); await pending;
  const result = JSON.parse(h.run('JSON.stringify(state.gate.progress)'));
  assert.equal(result[originalKey].l1.e1.status, "passed");
  assert.equal(Object.keys(result).length, 1);
});
test("invalid model reply fails closed and keeps evidence", async () => {
  const h = harness(); fixture(h);
  h.run('callVisionModel=async function(){return "not-json"}; document.querySelector=function(){return {value:"我的答案"}};');
  await h.run('gateVerifyTask("l1","e1")');
  assert.equal(h.run('gateStudentProgress().l1.e1.status'), "pending");
  assert.equal(h.run('gateStudentProgress().l1.e1.evidence'), "我的答案");
});
test("interrupted verification becomes retryable after reload", () => {
  const h = harness(); fixture(h);
  h.run('state.gate.progress={s:{l1:{e1:{status:"checking",evidence:"草稿"}}}}; initializeWorkbench();');
  assert.equal(h.run('state.gate.progress.s.l1.e1.status'), "pending");
  assert.equal(h.run('state.gate.progress.s.l1.e1.evidence'), "草稿");
});
