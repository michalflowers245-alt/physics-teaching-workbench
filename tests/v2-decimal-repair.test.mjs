import test from 'node:test';
import assert from 'node:assert/strict';
import { planDecimalRepairs, recordDigest } from '../scripts/repair-physics-decimal-fragments.mjs';

const at = '2026-09-13T08:00:00.000Z';
const clone = value => structuredClone(value);

function fixture({ fragmentNo = '0', includeTrueQuestion = false } = {}) {
  const parent = {
    id: 'q_parent', sourceFileId: 'src_1', canonicalExamId: 'exam_1',
    questionNo: '24', pageNo: 7, stem: '物体放入容器前的质量为',
    answer: '旧提取答案', score: null, reviewed: false, imageReviewed: false,
    reviewVersions: [], sourceSpans: [{ pageNo: 7 }],
    originalExtraction: { text: '原始母题提取证据' },
    imageAssets: [{ id: 'crop_old', kind: 'question-crop' }, { id: 'page_7', kind: 'source-page' }],
    imageHistory: [{ id: 'crop_older', kind: 'question-crop' }],
    extractionRepairs: [{ version: 'prior-repair', previousStem: '更早的提取' }],
  };
  const fragment = {
    id: 'q_fragment', sourceFileId: 'src_1', canonicalExamId: 'exam_1',
    questionNo: fragmentNo, pageNo: 7, stem: '9kg。求液体的压强。\n三、下一章节',
    answer: '伪题号对应的错误答案', reviewed: false, reviewVersions: [],
    imageAssets: [{ id: 'fragment_crop', kind: 'question-crop' }],
  };
  const source = {
    id: 'src_1', canonicalExamId: 'exam_1', originalAsset: { id: 'pdf_original' },
    sourceLayer: 'A', year: 2023, region: '长沙', examType: '中考',
  };
  const engine = {
    questions: [parent, fragment], files: [source], attempts: [], questionSets: [],
    questionAliases: [], auditEvents: [],
    canonicalExams: [{ id: 'exam_1', complete: true, completenessConfirmed: true, sourceLayer: 'A' }],
  };
  const candidate = {
    fragmentId: fragment.id, parentId: parent.id, sourceFileId: source.id,
    originalAssetId: source.originalAsset.id, fragmentNo,
    fragmentSha256: recordDigest(fragment), parentSha256: recordDigest(parent),
    confidence: 'exact_decimal_and_preceding_heading', pageNo: 7,
    bbox: [42, 310, 502, 334], printedLine: `${fragmentNo}.9kg。求液体的压强。`,
  };
  const audit = { version: 'decimal-fragment-audit-v1', errors: [], candidates: [candidate] };
  const recovered = {
    questionNo: '24', pageNo: 7, stem: `${parent.stem}\n${fragmentNo}.9kg。求液体的压强。\n（2）计算浮力。`,
    answer: '1000Pa；9N', score: 8, options: [], type: '计算题',
    imageReviewRequired: true, sourceSpans: [{ pageNo: 7 }, { pageNo: 8 }],
  };
  const parsed = [recovered];
  if (includeTrueQuestion) parsed.unshift({
    questionNo: fragmentNo, pageNo: 1, stem: '下列有关音调和音色的说法正确的是',
    options: ['A．第一项', 'B．第二项', 'C．第三项', 'D．第四项'],
    answer: 'C', score: 3, type: '选择题', imageReviewRequired: true,
    sourceSpans: [{ pageNo: 1 }], originalExtraction: { text: '真实第一题原始证据' },
  });
  return { engine, audit, parsedByFile: new Map([[source.id, { questions: parsed }]]) };
}

function run(f) { return planDecimalRepairs(f.engine, f.audit, f.parsedByFile, { at }); }
function valueFor(plan, collection, id) {
  return plan.changes.find(change => change.collection === collection && change.id === id)?.value;
}
function rehash(f) {
  for (const c of f.audit.candidates) {
    c.fragmentSha256 = recordDigest(f.engine.questions.find(q => q.id === c.fragmentId));
    c.parentSha256 = recordDigest(f.engine.questions.find(q => q.id === c.parentId));
  }
}
function applyInMemory(engine, changes) {
  const next = clone(engine);
  for (const { collection, id, value } of changes) {
    next[collection] ||= [];
    const index = next[collection].findIndex(item => item.id === id);
    if (index < 0) next[collection].push(clone(value));
    else next[collection][index] = clone(value);
  }
  return next;
}

test('小数片段合回母题，保留历史、别名和机器审计，不授予教师确认', () => {
  const f = fixture(), before = clone(f.engine), auditBefore = clone(f.audit);
  const plan = run(f), parent = valueFor(plan, 'questions', 'q_parent');
  const retired = valueFor(plan, 'questions', 'q_fragment');
  assert.equal(plan.repaired.length, 1);
  assert.equal(plan.restored.length, 0);
  assert.equal(plan.activeQuestionCount, 1);
  assert.match(parent.stem, /0\.9kg/);
  assert.match(parent.stem, /（2）计算浮力/);
  assert.equal(parent.answer, '1000Pa；9N');
  assert.notEqual(parent.answer, retired.answer);
  assert.equal(parent.score, 8);
  assert.deepEqual(parent.sourceSpans, [{ pageNo: 7 }, { pageNo: 8 }]);
  assert.deepEqual(parent.originalExtraction, before.questions[0].originalExtraction);
  assert.deepEqual(parent.imageAssets, [{ id: 'page_7', kind: 'source-page' }]);
  assert.deepEqual(parent.imageHistory.map(a => a.id), ['crop_older', 'crop_old']);
  assert.equal(parent.extractionRepairs.length, 2);
  assert.equal(parent.extractionRepairs[1].previousStem, before.questions[0].stem);
  assert.equal(parent.extractionRepairs[1].previousAnswer, before.questions[0].answer);
  assert.deepEqual(parent.extractionRepairs[1].sourceBBox, f.audit.candidates[0].bbox);
  assert.equal(parent.reviewed, false);
  assert.equal(parent.imageReviewed, false);
  assert.equal(parent.reviewedAt, '');
  assert.equal(parent.reviewedBy, '');
  assert.deepEqual(parent.reviewVersions, []);
  assert.equal(parent.studentReadiness.status, 'teacher_only');
  assert.equal(parent.curriculumMappingStatus, 'suggested');
  assert.equal(retired.excluded, true);
  assert.equal(retired.countedInFrequency, false);
  assert.equal(retired.mergedIntoQuestionId, parent.id);
  assert.equal(retired.stem, before.questions[1].stem);
  assert.deepEqual(retired.imageAssets, before.questions[1].imageAssets);
  assert.equal(valueFor(plan, 'questionAliases', retired.id).targetId, parent.id);
  const events = plan.changes.filter(c => c.collection === 'auditEvents').map(c => c.value);
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'machine_repaired');
  assert.equal(events[0].reviewer, 'local_extraction_repair');
  assert.equal(events[0].payload.teacherReviewGranted, false);
  assert.equal(events[0].payload.originalAssetId, 'pdf_original');
  assert.equal(valueFor(plan, 'canonicalExams', 'exam_1').complete, false);
  assert.equal(valueFor(plan, 'canonicalExams', 'exam_1').completenessConfirmed, false);
  assert.deepEqual(f.engine, before, 'plan must not mutate its input');
  assert.deepEqual(f.audit, auditBefore, 'audit evidence must remain immutable');
});

test('被小数题号覆盖的真实题以稳定新ID恢复，不复用伪题或授权审核', () => {
  const f = fixture({ fragmentNo: '1', includeTrueQuestion: true }), plan = run(f);
  assert.equal(plan.restored.length, 1);
  assert.equal(plan.activeQuestionCount, 2);
  const restored = valueFor(plan, 'questions', plan.restored[0].id);
  assert.match(restored.id, /^q_recovered_[a-f0-9]{24}$/);
  assert.notEqual(restored.id, 'q_fragment');
  assert.equal(restored.questionNo, '1');
  assert.equal(restored.pageNo, 1);
  assert.equal(restored.sourceFileId, 'src_1');
  assert.equal(restored.canonicalExamId, 'exam_1');
  assert.equal(restored.sourceLayer, 'A');
  assert.equal(restored.answer, 'C');
  assert.equal(restored.score, 3);
  assert.equal(restored.options.length, 4);
  assert.deepEqual(restored.sourceSpans, [{ pageNo: 1 }]);
  assert.equal(restored.reviewed, false);
  assert.equal(restored.imageReviewed, false);
  assert.deepEqual(restored.reviewVersions, []);
  assert.equal(restored.studentReadiness.status, 'teacher_only');
  assert.equal(restored.sourceExplanation, '');
  assert.equal(restored.aiExplanation, '');
  assert.equal(restored.teacherExplanation, '');
  assert.equal(valueFor(plan, 'questionAliases', 'q_fragment').targetId, 'q_parent');
  const event = plan.changes.find(c => c.collection === 'auditEvents' && c.value.entityId === restored.id).value;
  assert.equal(event.status, 'machine_recovered');
  assert.equal(event.payload.teacherReviewGranted, false);
  const secondPlan = planDecimalRepairs(f.engine, f.audit, f.parsedByFile, { at: '2026-09-14T00:00:00Z' });
  assert.equal(secondPlan.restored[0].id, restored.id);
});

test('修复后重跑为幂等空计划，不再恢复真题或追加别名审计', () => {
  const f = fixture({ fragmentNo: '1', includeTrueQuestion: true });
  f.engine = applyInMemory(f.engine, run(f).changes);
  const second = run(f);
  assert.deepEqual(second.changes, []);
  assert.deepEqual(second.repaired, []);
  assert.deepEqual(second.restored, []);
  assert.deepEqual(second.skipped, ['q_fragment']);
  assert.equal(second.activeQuestionCount, 2);
});

test('已存在真实同号题不重复恢复，缺分不擅自变为1分', () => {
  const f = fixture({ fragmentNo: '1', includeTrueQuestion: true });
  f.engine.questions.push({ id: 'q_real_1', sourceFileId: 'src_1', questionNo: '1', stem: '已收录的真实第一题' });
  f.parsedByFile.get('src_1').questions.find(q => q.questionNo === '24').score = null;
  const plan = run(f);
  assert.equal(plan.restored.length, 0);
  assert.equal(plan.activeQuestionCount, 2);
  assert.equal(valueFor(plan, 'questions', 'q_parent').score, null);
});

for (const id of ['q_fragment', 'q_parent']) {
  test(`${id} 审计后变更哈希即拒绝修复`, () => {
    const f = fixture();
    f.engine.questions.find(q => q.id === id).stem += '教师或其他任务的新修改';
    assert.throws(() => run(f), /Question changed since audit/);
  });
  test(`${id} 已审核或保有审核版本即拒绝覆盖`, () => {
    for (const change of [{ reviewed: true }, { reviewVersions: [{ id: 'review_1' }] }]) {
      const f = fixture();
      Object.assign(f.engine.questions.find(q => q.id === id), change);
      rehash(f);
      assert.throws(() => run(f), /Teacher-confirmed content needs manual repair/);
    }
  });
  test(`${id} 存在作答证据即拒绝隐式迁移`, () => {
    const f = fixture();
    f.engine.attempts.push({ id: 'attempt_1', questionId: id, status: 'pending' });
    assert.throws(() => run(f), /Student evidence exists/);
  });
}

test('原文件资产或片段与母题来源身份不一致时拒绝', () => {
  const asset = fixture();
  asset.engine.files[0].originalAsset.id = 'a_different_pdf';
  assert.throws(() => run(asset), /Source identity changed/);
  const fragment = fixture();
  fragment.engine.questions[1].sourceFileId = 'another_source';
  rehash(fragment);
  assert.throws(() => run(fragment), /Source identity changed/);
});

test('片段与母题即使彼此同源，也必须绑定审计候选所指向的原文件', () => {
  const f = fixture();
  for (const q of f.engine.questions) q.sourceFileId = 'another_source';
  f.engine.files.push({ id: 'another_source', originalAsset: { id: 'other_pdf' } });
  rehash(f);
  // The audit still identifies src_1/pdf_original. Matching the two question
  // source IDs to each other alone must not permit evidence from another PDF.
  assert.throws(() => run(f), /Source identity changed/);
});

test('伪题已进入任何题单时拒绝，不能默默改变学生题单', () => {
  for (const status of ['draft', 'ready']) {
    const f = fixture();
    f.engine.questionSets.push({ id: 'sheet_1', status, questionRefs: [{ questionId: 'q_fragment' }] });
    assert.throws(() => run(f), /Fragment is selected in a question sheet/);
  }
});

test('审计未完成、来源置信不足或重建缺少原始小数证据时拒绝', () => {
  const incomplete = fixture();
  incomplete.audit.errors.push('PDF geometry extraction failed');
  assert.throws(() => run(incomplete), /Audit is incomplete or unsupported/);
  const unsupported = fixture();
  unsupported.audit.version = 'unknown-audit';
  assert.throws(() => run(unsupported), /Audit is incomplete or unsupported/);
  const uncertain = fixture();
  uncertain.audit.candidates[0].confidence = 'text_similarity_only';
  assert.throws(() => run(uncertain), /Unresolved source evidence/);
  const missing = fixture();
  missing.parsedByFile.get('src_1').questions[0].stem = '物体放入容器前的质量为0.8kg。';
  assert.throws(() => run(missing), /lacks original fragment evidence/);
});

test('母题重建不唯一或恢复真题ID碰撞时拒绝', () => {
  const ambiguous = fixture();
  ambiguous.parsedByFile.get('src_1').questions.push(clone(ambiguous.parsedByFile.get('src_1').questions[0]));
  assert.throws(() => run(ambiguous), /did not uniquely recover parent/);
  const collision = fixture({ fragmentNo: '1', includeTrueQuestion: true });
  const recoveredId = run(collision).restored[0].id;
  collision.engine.questions.push({ id: recoveredId, sourceFileId: 'other_source', questionNo: '5' });
  assert.throws(() => run(collision), /Recovered question ID collision/);
});
