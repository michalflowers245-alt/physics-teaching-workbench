import test from 'node:test';
import assert from 'node:assert/strict';
import '../exam-engine/physics-taxonomy.js';
import {pointsFor,splitByPoint} from '../client/physics-methods/point-guides.mjs';

const tax=globalThis.PhysicsTaxonomy;
test('逐个对应本机大纲的 413 个知识点，每点有独立例题和解法',()=>{
  const ids=new Set(), quizzes=new Set();
  for(const section of tax.sections){
    const points=pointsFor(section);
    assert.deepEqual(points.map(p=>p.title),section.contents);
    for(const p of points){
      ids.add(p.id);quizzes.add(p.quiz);
      assert.equal(p.steps.length,3);
      for(const item of [...p.steps,p.quiz,p.answer])assert.ok(item.trim()&&!/undefined|待填写/.test(item));
      assert.ok(p.terms.length);
    }
  }
  assert.equal(ids.size,413);assert.equal(quizzes.size,413);
});
test('同一节不同知识点互斥，线索不够或并列时不混入',()=>{
  const pts=pointsFor(tax.getSection('8u-2-2'));
  const qs=['音调与频率的关系','声音的响度与振幅如何变化','按音色区分笛声','音色和音调','如图所示','以下属于声音特性的是（ ） A.响度 B.音色'].map((stem,id)=>({id,stem}));
  const result=splitByPoint(qs,pts);
  assert.deepEqual([...result.groups.values()].map(rows=>rows.map(r=>r.q.id)),[[0],[1],[2],[]]);
  assert.deepEqual(result.pending.map(q=>q.id),[3,4,5]);
});
test('实验器材和解析里的词不能单独作为考点',()=>{
  const pts=pointsFor(tax.getSection('8u-1-1'));
  const qs=['探究平面镜成像的器材有刻度尺和玻璃板','观察图形【解析】先找刻度尺的分度值','刻度尺的分度值是多少'].map((stem,id)=>({id,stem}));
  const result=splitByPoint(qs,pts);
  assert.deepEqual(result.pending.map(q=>q.id),[0,1]);
  assert.deepEqual(result.groups.get(pts[1].id).map(r=>r.q.id),[2]);
});
