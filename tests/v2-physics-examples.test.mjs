import test from 'node:test';
import assert from 'node:assert/strict';
import '../exam-engine/physics-taxonomy.js';
import {pointsFor} from '../client/physics-methods/point-guides.mjs';
import {originalExamples, groupExamples, questionText, crops} from '../client/physics-methods/type-examples.mjs';

const tax=globalThis.PhysicsTaxonomy;
const field=pointsFor(tax.getSection('9-20-1'))[1];
test('原创题和解答一一对应，未接题库也可读，磁场按具体题型示范',()=>{
  const quizzes=new Set();
  for(const p of tax.sections.flatMap(pointsFor)){
    const rows=originalExamples(p);
    assert.ok(rows.some(x=>x.quiz===p.quiz&&x.answer===p.answer));
    for(const r of rows){
      assert.ok(r.type&&r.quiz.trim()&&r.answer.trim());
      assert.ok(!quizzes.has(r.quiz),p.id);
      quizzes.add(r.quiz);
    }
  }
  assert.equal(quizzes.size,456);
  const groups=groupExamples(field,[],()=>false);
  assert.deepEqual([...groups.keys()],['单项选择题','多项选择题','填空题','作图题','实验探究题','简答题']);
  assert.match(groups.get('单项选择题')[0].answer,/选 B/);
  assert.equal(groups.get('作图题')[0].figure,'draw');
});
test('同题型保留全部候选，按解答和题面优先展示，审核与原始数据不改',()=>{
  const pool=[
    {q:{id:'a',type:'填空题',stem:'如图，磁感线方向为____'}},
    {q:{id:'b',type:'填空题',stem:'磁体外部磁感线由北极指向____极。'}},
    {q:{id:'c',type:'填空题',stem:'磁感线选择 A.甲 B.乙'}},
    {q:{id:'d',type:'填空题',stem:'已审核的磁感线题',reviewed:true}},
  ];
  const before=structuredClone(pool);
  const groups=groupExamples(field,pool,q=>!!q.reviewed,q=>({form:['c','d'].includes(q.id)?'选择题':'填空题'}));
  assert.deepEqual(groups.get('填空题').map(r=>r.q?.id),[undefined,'d','b','a']);
  assert.deepEqual(groups.get('选择题').map(r=>r.q.id),['c']);
  assert.deepEqual(pool,before);
});
test('保留选项，避免展示附带答案，题图只取站内单题裁图并按页排序',()=>{
  assert.equal(questionText({stem:'选择正确项\n【答案】A',options:[{label:'A',text:'是'},{label:'B',text:'否'}]}),'选择正确项\nA. 是\nB. 否');
  assert.equal(questionText({stem:'哪项正确？A．甲B．乙\n三、填空题'}),'哪项正确？A．甲\nB．乙');
  const asset={kind:'question-crop',url:'/api/physics-exam/assets/demo12345'};
  const imageAssets=[{...asset,pageNo:2},{...asset,url:'https://example.invalid/abc'},{...asset,kind:'answer'},{...asset,pageNo:1}];
  assert.deepEqual(crops({imageAssets}).map(a=>a.pageNo),[1,2]);
  assert.equal(imageAssets[0].pageNo,2);
});
