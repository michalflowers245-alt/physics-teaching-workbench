import test from 'node:test';
import assert from 'node:assert/strict';
import '../exam-engine/physics-taxonomy.js';
import {guidesFor, routeIds} from '../client/physics-methods/section-guides.mjs';
import {lessons} from '../client/physics-methods/lessons.mjs';
import {indexQuestions} from '../client/physics-methods/chapter-tree.mjs';

const tax=globalThis.PhysicsTaxonomy;
test('所有教材小节和中考专题均有可切换的三步解法、例题及解题思路',()=>{
  assert.equal(tax.sections.length,101);
  for(const s of tax.sections){
    const routes=guidesFor(s.id,lessons);
    assert.ok(routes.length>0,s.id);
    assert.equal(routes.length,new Set(routeIds(s.id)).size,s.id);
    for(const g of routes){
      assert.equal(g.steps.length,3,s.id);
      for(const text of [g.title,...g.steps,g.quiz,g.answer]) assert.ok(text?.trim(),s.id);
    }
  }
  assert.equal(guidesFor('8d-10-2',lessons)[0].id,'arch');
  assert.match(guidesFor('9-17-2',lessons)[0].steps[1],/I=U\/R/);
  assert.equal(guidesFor('8u-5-3',lessons)[0].id,'lens');
});
test('归类支持跨节、排除撤销和合并记录、保留无标签题，浏览不改题库',()=>{
  const q={id:'example',curriculumNodeIds:['8d-10-1','8d-10-2','8d-10-2']};
  const engine={canonicalExams:[{id:'old',mergedInto:'new'}],questions:[q,q,
    {...q,id:'x',excluded:true},{...q,id:'y',generated:true},{...q,id:'z',canonicalExamId:'old'},
    {...q,id:'merged',mergedIntoQuestionId:q.id},{id:'unsure',stem:''},
    {id:'untagged',stem:'探究平面镜成像时像与物到平面镜的距离'}]};
  const before=structuredClone(engine);
  const {total,groups,pending}=indexQuestions(engine,tax);
  assert.equal(total,3);
  for(const id of q.curriculumNodeIds)assert.deepEqual(groups.get(id),[q]);
  assert.equal(groups.get('8u-4-3')[0].id,'untagged');
  assert.deepEqual(pending.map(x=>x.id),['unsure']);
  assert.deepEqual(engine,before);
});
