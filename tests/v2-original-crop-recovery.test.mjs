import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EngineStore } from "../server/physics-exam-store.mjs";
import { candidateForQuestion, questionNeedle, preCommitCropGuard, qualifyPageFooterBoundaries, recoverImageOnlyContinuations, geometryStarts, questionRegions, repairSourceSpanGaps, readSourceFileSnapshot, planFile, commitFile, writeImmutableJpeg, cropAssetIdentityValid } from "../scripts/backfill-physics-exam-page-assets.mjs";

const block = (text, y, x = 0.095) => ({ text, bbox: [x, y, 0.6, 0.016] });
const q = (id, no, pageNo, stem) => ({ id, questionNo: String(no), pageNo, stem, sourceSpans: [{ pageNo, bbox: null, kind: "question" }], reviewed: false });
const footer = block("第1页（共23页）", 0.928);

test("短题头80分不因浮点误差丢失，分值和年份不破坏匹配", () => {
  const question = q("q8", 8, 1, "（3分）下列现象中，利用了大气压作用的是（　　）\nA．用吸管吸饮料");
  const candidate = candidateForQuestion(question, [block("8．（3分）下列现象中，利用了大气压作用的是（　　）", 0.4)]);
  assert.ok(candidate.confidence >= 0.8);
  assert.equal(questionNeedle(q("q7", 7, 1, "2009年3月1日北京时间")), "2009年3月1日北京时间");
  assert.ok(candidateForQuestion(q("q21", 21, 1, "阅读短文，回答问题。\n2009年12月26日武广高速铁路"), [block("21．阅读短文，回答问题。", 0.3)]).confidence >= 0.8);
});

test("印刷小数不再被误认题头，全宽题号后年份仍可匹配", () => {
  assert.equal(candidateForQuestion(q("fake", 66, 1, "8cm、67.0cm、67.5cm"), [block("66.8cm、67.0cm、67.5cm", 0.3)]), null);
  assert.equal(candidateForQuestion(q("fake", 0, 1, "4m，则小云做功为"), [block("0.4m，则小云做功为", 0.3)]), null);
  assert.ok(candidateForQuestion(q("real", 7, 1, "2009年3月1日北京时间16时13分"), [block("7．2009年3月1日北京时间16时13分", 0.3)]).confidence >= 0.8);
});

test("答案区之内的伪题裁图即使存在下一题也拒绝", () => {
  const page = { blocks: [block("参考答案与试题解析", 0.1), block("1．原题复印", 0.2), block("2．下一题", 0.8)], answerMarkerBBox: [0.1, 0.1, 0.4, 0.02] };
  const result = preCommitCropGuard({ crop: [0.025, 0.188, 0.95, 0.6], page, knownStarts: [], question: q("q1", 1, 1, "原题复印"), anchorBBox: [0.095, 0.2, 0.6, 0.016], column: 0 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "crop_reaches_answer_region");
});

test("页脚恢复必须有下一页首题证据，图片续页不可只裁前页", () => {
  const first = q("q5", 5, 1, "小明按照物理属性将六种物品分类");
  const second = q("q6", 6, 2, "关于新材料新技术及其应用下列说法正确");
  const pages = new Map([[1, { blocks: [block("5．小明按照物理属性将六种物品分类", 0.82), footer] }], [2, { blocks: [block("6．关于新材料新技术及其应用下列说法正确", 0.091)] }]]);
  qualifyPageFooterBoundaries([first, second], pages);
  const regions = questionRegions([first, second], geometryStarts([first, second], pages), pages).regionsByQuestion;
  assert.ok(regions.get(first.id).get(1));
  const unsafe = new Map([[1, { blocks: [block("5．小明按照物理属性将六种物品分类", 0.82), footer] }], [2, { blocks: [block("6．关于新材料新技术及其应用下列说法正确", 0.3)], imageBBoxes: [[0.12, 0.09, 0.2, 0.18]] }]]);
  qualifyPageFooterBoundaries([first, second], unsafe);
  assert.equal(unsafe.get(1).footerBoundaryByQuestion, undefined);
});

test("原图独占下一页前缀时补续页来源，保留待教师审核", () => {
  const first = q("q14", 14, 3, "2010年5月1日自行车邀请赛，如图所示");
  const second = q("q15", 15, 4, "小宇和小刚想利用如图所示的装置来探究");
  const pages = new Map([[3, { blocks: [block("14．2010年5月1日自行车邀请赛，如图所示", 0.758), footer] }], [4, { blocks: [block("15．小宇和小刚想利用如图所示的装置来探究", 0.203), block("16．下一题", 0.45)], imageBBoxes: [[0.118, 0.09, 0.202, 0.099]] }]]);
  const result = recoverImageOnlyContinuations([first, second], pages);
  assert.equal(result.recovered.length, 1);
  assert.deepEqual(result.questions[0].sourceSpans.map(s => s.pageNo), [3, 4]);
  assert.equal(result.questions[0].reviewed, false);
  assert.equal(result.questions[0].imageReviewed, false);
  const regions = questionRegions(result.questions, geometryStarts(result.questions, pages), pages).regionsByQuestion.get("q14");
  assert.deepEqual([...regions.keys()], [3, 4]);
  assert.ok(regions.get(4).crop[1] + regions.get(4).crop[3] < 0.203);
  assert.deepEqual(first.sourceSpans.map(s => s.pageNo), [3]);
  pages.get(4).blocks.unshift(block("来源不明的文字", 0.08));
  assert.equal(recoverImageOnlyContinuations([first, second], pages).recovered.length, 0);
});

test("拆出的电阻下标不制造双栏，跨页题保留完整宽度", () => {
  const current = { ...q("q23", 23, 7, "某实验小组用如图所示的电路探究电流与电阻的关系"), sourceSpans: [{ pageNo: 7 }, { pageNo: 8 }] };
  const next = q("q24", 24, 8, "某电热水壶有加热和保温两挡，简化电路如图所示");
  const pages = new Map([[7, { blocks: [block("23．某实验小组用如图所示的电路探究电流与电阻的关系", 0.7)] }], [8, { blocks: [block("实验过程中保持电压不变", 0.09), block("24．某电热水壶有加热和保温两挡，简化电路如图所示", 0.259), block("1、R2为电热丝", 0.260, 0.646)] }]]);
  const regions = questionRegions([current, next], geometryStarts([current, next], pages), pages).regionsByQuestion.get(current.id);
  assert.ok(regions.has(8));
  assert.equal(regions.get(8).crop[2], 0.95);
  assert.ok(regions.get(8).crop[1] + regions.get(8).crop[3] < 0.259);
});

test("闭区间内唯一纯图页补齐，答案首页的重复卷名退出有效来源并保留证据", () => {
  const current = { ...q("q24", 24, 8, "杠杆与滑轮联合计算"), sourceSpans: [{ pageNo: 8 }, { pageNo: 10 }] };
  const pages = new Map([[8, { blocks: [block("24．杠杆与滑轮联合计算", 0.7)] }], [9, { blocks: [block("第9页（共26页）", 0.928)], imageBBoxes: [[0.1, 0.1, 0.6, 0.4]] }], [10, { blocks: [block("2014年湖南省长沙市中考物理试卷", 0.09), block("参考答案与试题解析", 0.13)], answerMarkerBBox: [0.2, 0.13, 0.4, 0.016] }]]);
  const result = repairSourceSpanGaps([current], pages);
  assert.deepEqual(result.questions[0].sourceSpans.map(s => s.pageNo), [8, 9]);
  assert.equal(result.questions[0].sourceSpanRepairHistory[0].originalSpan.pageNo, 10);
  assert.equal(result.repairs.length, 2);
  pages.get(9).blocks.unshift(block("无法确认归属的文字", 0.1));
  assert.deepEqual(repairSourceSpanGaps([current], pages).questions[0].sourceSpans.map(s => s.pageNo), [8]);
});

test("回填使用计划原版本，渲染期间教师修改后拒绝覆盖且无半提交", t => {
  const dir = mkdtempSync(join(tmpdir(), "crop-concurrent-"));
  const worker = new EngineStore(dir), teacher = new EngineStore(dir);
  t.after(() => { worker.close(); teacher.close(); rmSync(dir, { recursive: true, force: true }); });
  const exam = { id: "exam-test", sourceLayer: "D", duplicateGroupId: "dup-test" };
  const file = { id: "source-test", fileName: "source.pdf", sourceLayer: "D", canonicalExamId: exam.id, duplicateGroupId: "dup-test" };
  const question = { ...q("question-test", 1, 1, "修改前的题目内容"), sourceFileId: file.id, canonicalExamId: exam.id, sourceLayer: "D", answer: "A" };
  worker.commit({ baseRevision: 0, requestId: "seed-crop-source", changes: [{ collection: "canonicalExams", id: exam.id, value: exam }, { collection: "files", id: file.id, value: file }, { collection: "questions", id: question.id, value: question }] });
  const input = readSourceFileSnapshot(worker, file.id);
  assert.equal(input.baseRevision, 1);
  const plan = { baseRevision: input.baseRevision, nextFile: input.file, nextQuestions: new Map(input.questions.map(value => [value.id, { ...value, imageReviewed: false }])), summary: { fileChanged: true, pagesPlanned: 0, cropsPlanned: 0, examPageCount: 1 } };
  teacher.commit({ baseRevision: 1, requestId: "teacher-correction-during-render", changes: [{ collection: "questions", id: question.id, value: { ...question, stem: "教师刚刚修订的题目内容", answer: "B" } }] });
  assert.throws(() => commitFile(worker, plan), error => error.code === "revision_conflict");
  assert.equal(worker.revision, 2);
  assert.equal(worker.get("questions", question.id).stem, "教师刚刚修订的题目内容");
  assert.equal(worker.get("questions", question.id).answer, "B");
  assert.equal(worker.getEngine().engine.auditEvents.length, 0);
  const fresh = readSourceFileSnapshot(worker, file.id);
  assert.equal(fresh.baseRevision, 2);
  assert.equal(fresh.questions[0].answer, "B");
  assert.throws(() => commitFile(worker, { ...plan, baseRevision: undefined }), /缺少原始数据库版本/);
});

test("下一文件重新读取最新题目与状态，排除中途撤销的记录", t => {
  const dir = mkdtempSync(join(tmpdir(), "crop-fresh-file-")), store = new EngineStore(dir);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const exam = { id: "exam-next", sourceLayer: "D", duplicateGroupId: "dup-next" };
  const file = { id: "file-next", sourceLayer: "D", canonicalExamId: exam.id, duplicateGroupId: "dup-next", fileName: "旧名.pdf" };
  const question = { ...q("question-next", 1, 1, "原题干"), sourceFileId: file.id, canonicalExamId: exam.id, sourceLayer: "D" };
  store.commit({ baseRevision: 0, requestId: "seed-next-file", changes: [{ collection: "canonicalExams", id: exam.id, value: exam }, { collection: "files", id: file.id, value: file }, { collection: "questions", id: question.id, value: question }] });
  const before = readSourceFileSnapshot(store, file.id);
  store.commit({ baseRevision: 1, requestId: "teacher-excludes-before-next-file", changes: [{ collection: "files", id: file.id, value: { ...file, fileName: "教师改名.pdf" } }, { collection: "questions", id: question.id, value: { ...question, excluded: true } }] });
  const next = readSourceFileSnapshot(store, file.id);
  assert.equal(before.questions.length, 1);
  assert.equal(next.questions.length, 0);
  assert.equal(next.file.fileName, "教师改名.pdf");
  assert.equal(next.baseRevision, 2);
});

test("已审题所有字段原样保留，同卷待审题仍能计划并真实提交", async t => {
  const python = process.env.EXAM_IMPORT_PYTHON || "python3";
  if (!existsSync(python)) { t.skip("需要本机 PDF geometry Python runtime"); return; }
  const dir = mkdtempSync(join(tmpdir(), "crop-reviewed-preservation-")), store = new EngineStore(dir);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const assets = join(dir, "exam-assets");
  mkdirSync(assets, { recursive: true });
  // A small genuine PDF keeps this integration independent of user data.
  const content = "BT /F1 12 Tf 50 650 Td (1. Teacher confirmed physics question) Tj 0 -200 Td (2. Draft physics question for backfill) Tj 0 -200 Td (3. Following question boundary) Tj ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const assetId = "asset_reviewed_fixture";
  writeFileSync(join(assets, `${assetId}.pdf`), pdf);
  writeFileSync(join(assets, `${assetId}.json`), JSON.stringify({ id: assetId, mimeType: "application/pdf", extension: ".pdf" }));
  const exam = { id: "exam-reviewed", sourceLayer: "D", duplicateGroupId: "dup-reviewed" };
  const file = { id: "file-reviewed", sourceLayer: "D", canonicalExamId: exam.id, duplicateGroupId: "dup-reviewed", fileName: "reviewed-fixture.pdf", originalAsset: { id: assetId, mimeType: "application/pdf" } };
  const source = { sourceFileId: file.id, canonicalExamId: exam.id, sourceLayer: "D", answer: "A" };
  const reviewed = { ...q("question-reviewed", 1, 1, "（3分）Teacher confirmed physics question"), ...source, reviewed: true, reviewedAt: "2026-09-13T01:00:00Z", score: null, imageReviewed: true, studentReadiness: { version: "teacher-v1", status: "teacher_only", note: "教师保留的元数据" } };
  const pending = { ...q("question-pending", 2, 1, "（4分）Draft physics question for backfill"), ...source, score: null };
  const audit = { id: "audit-reviewed-fixture", entityId: reviewed.id, entityType: "question_review", status: "confirmed", reviewer: "local_teacher", at: reviewed.reviewedAt };
  store.commit({ baseRevision: 0, requestId: "seed-mixed-review", changes: [{ collection: "canonicalExams", id: exam.id, value: exam }, { collection: "files", id: file.id, value: file }, { collection: "questions", id: reviewed.id, value: reviewed }, { collection: "questions", id: pending.id, value: pending }, { collection: "auditEvents", id: audit.id, value: audit }] });
  const originalReviewed = store.get("questions", reviewed.id);
  const plan = await planFile({ ...readSourceFileSnapshot(store, file.id), options: { apply: true, dataDir: dir, python, crops: false }, tempDir: dir, pageBudget: { remaining: 0 }, cropBudget: { remaining: 0 } });
  assert.equal(plan.summary.reviewedMutationSkipped, 1);
  assert.equal(plan.summary.reviewedGeometrySkipped, 1);
  assert.equal(plan.summary.spanRegionsSafe, 2);
  assert.equal(plan.summary.explicitScoresRecovered, 1);
  assert.deepEqual([...plan.nextQuestions.keys()], [pending.id]);
  assert.equal(plan.nextQuestions.get(pending.id).score, 4);
  assert.equal(plan.nextQuestions.get(pending.id).reviewed, false);
  assert.doesNotThrow(() => commitFile(store, plan));
  assert.equal(store.revision, 2);
  assert.deepEqual(store.get("questions", reviewed.id), originalReviewed);
  assert.equal(store.get("questions", pending.id).score, 4);
  assert.ok(store.get("questions", pending.id).sourceSpans[0].cropBBox);
  const events = store.getEngine().engine.auditEvents;
  assert.equal(events.filter(event => event.reviewer === "local_teacher").length, 1);
  assert.deepEqual(events.find(event => event.entityType === "page_asset_backfill").entityIds, [pending.id]);
});

test("题号前padding不切断上题表格，也不把上题底边带进下一题", () => {
  const first = q("q23", 23, 8, "This question owns the table shown below");
  const second = { ...q("q24", 24, 8, "This question owns a diagram on the next page"), sourceSpans: [{ pageNo: 8 }, { pageNo: 9 }] };
  const table = [0.118176, 0.521824, 0.213253, 0.092353];
  const pages = new Map([[8, { blocks: [block("23. This question owns the table shown below", 0.389957), block("24. This question owns a diagram on the next page", 0.622231)], imageBBoxes: [table] }]]);
  const regions = questionRegions([first, second], geometryStarts([first, second], pages), pages).regionsByQuestion;
  const end23 = regions.get(first.id).get(8).crop[1] + regions.get(first.id).get(8).crop[3];
  const start24 = regions.get(second.id).get(8).crop[1];
  assert.ok(end23 > table[1] + table[3]);
  assert.ok(start24 > table[1] + table[3]);
  assert.ok(start24 < 0.622231 - 0.003);
  assert.ok(Math.abs(end23 - start24) < 0.000001);
  assert.equal(regions.get(first.id).get(8).paddingAdjustments[0].kind, "preserve_current_question_image_tail");
  assert.equal(regions.get(second.id).get(8).paddingAdjustments[0].previousQuestionId, first.id);
});

test("前题为唯一跨页续题时也成对修复图尾边界，不留下重复边条", () => {
  const first = { ...q("q22", 22, 7, "This question continues onto the next page"), sourceSpans: [{ pageNo: 7 }, { pageNo: 8 }] };
  const second = { ...q("q23", 23, 8, "Next physics question with sufficient heading text"), sourceSpans: [{ pageNo: 8 }, { pageNo: 9 }] };
  const table = [0.118176, 0.29184, 0.19276, 0.089084];
  const pages = new Map([[7, { blocks: [block("22. This question continues onto the next page", 0.8)] }], [8, { blocks: [block("23. Next physics question with sufficient heading text", 0.389957)], imageBBoxes: [table] }]]);
  const regions = questionRegions([first, second], geometryStarts([first, second], pages), pages).regionsByQuestion;
  const previous = regions.get(first.id).get(8), next = regions.get(second.id).get(8);
  assert.ok(previous.crop[1] + previous.crop[3] > table[1] + table[3]);
  assert.ok(Math.abs(previous.crop[1] + previous.crop[3] - next.crop[1]) < 0.000001);
  assert.equal(next.paddingAdjustments[0].previousQuestionId, first.id);
});

test("末页只含下一章节时移出有效来源且保留历史，前页仍有安全终点", () => {
  const current = { ...q("q29", 29, 9, "电路测量小灯泡的电阻"), sourceSpans: [{ pageNo: 9 }, { pageNo: 10 }, { pageNo: 11 }], imageAssets: [{ id: "blank-crop", kind: "question-crop", pageNo: 11, generatedBy: "page-assets-backfill-v2", exportApproved: false }] };
  const next = q("q30", 30, 11, "从深井中匀速提取泥土动滑轮和筐总重力为30N");
  const pages = new Map([[9, { pageNo: 9, blocks: [block("29．电路测量小灯泡的电阻", 0.7)] }], [10, { pageNo: 10, blocks: [block("最后一个小问的未知电阻为多少", 0.85), footer] }], [11, { pageNo: 11, blocks: [block("五、综合题（本题共23分）", 0.091466), block("30．从深井中匀速提取泥土动滑轮和筐总重力为30N", 0.147054)] }]]);
  const result = repairSourceSpanGaps([current, next], pages);
  const repaired = result.questions[0];
  assert.deepEqual(repaired.sourceSpans.map(s => s.pageNo), [9, 10]);
  assert.equal(repaired.imageAssets.length, 0);
  assert.equal(repaired.sourceSpanRepairHistory[0].originalSpan.pageNo, 11);
  assert.equal(repaired.sourceSpanRepairHistory[0].removedAssetReferences[0].id, "blank-crop");
  assert.equal(repaired.reviewed, false);
  qualifyPageFooterBoundaries(result.questions, pages);
  const regions = questionRegions(result.questions, geometryStarts(result.questions, pages), pages).regionsByQuestion.get(current.id);
  assert.ok(regions.has(10));
  assert.equal(regions.has(11), false);
  assert.deepEqual(repairSourceSpanGaps([{ ...current, reviewed: true }, next], pages).questions[0].sourceSpans, current.sourceSpans);
  pages.get(11).imageBBoxes = [[0.1, 0.02, 0.2, 0.05]];
  assert.deepEqual(repairSourceSpanGaps([current, next], pages).questions[0].sourceSpans, current.sourceSpans);
});

test("相同图像字节不同来源生成稳定独立资产，旧裁图身份错误不可跳过", async t => {
  const dir = mkdtempSync(join(tmpdir(), "crop-provenance-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Minimal dimension-bearing JPEG fixture; no pixel decoding is involved.
  const bytes = Buffer.from([255,216,255,192,0,17,8,0,1,0,1,3,1,17,0,2,17,0,3,17,0,255,217]);
  const crop = [0.025, 0.01, 0.95, 0.07];
  const firstDetails = { fileName: "q-first-p1.jpg", kind: "question-crop", sourceDocumentId: "file-first", parentAssetId: "page-first", extractionRunId: "run-first", pageNo: 1, crop };
  const secondDetails = { ...firstDetails, fileName: "q-second-p1.jpg", sourceDocumentId: "file-second", parentAssetId: "page-second", extractionRunId: "run-second" };
  const first = await writeImmutableJpeg(dir, bytes, firstDetails, { apply: true });
  const firstMetaBefore = readFileSync(join(dir, `${first.id}.json`), "utf8");
  const second = await writeImmutableJpeg(dir, bytes, secondDetails, { apply: true });
  assert.notEqual(first.id, second.id);
  assert.equal(first.sha256, second.sha256);
  assert.equal((await writeImmutableJpeg(dir, bytes, secondDetails, { apply: true })).id, second.id);
  assert.equal(readFileSync(join(dir, `${first.id}.json`), "utf8"), firstMetaBefore);
  const secondMeta = JSON.parse(readFileSync(join(dir, `${second.id}.json`), "utf8"));
  assert.equal(secondMeta.sourceDocumentId, second.sourceDocumentId);
  assert.equal(secondMeta.fileName, second.fileName);
  const expected = { file: { id: "file-second" }, question: { id: "q-second" }, pageAsset: { id: "page-second" }, crop };
  assert.equal(cropAssetIdentityValid(dir, { ...second, crop }, expected), true);
  // Reproduces the legacy identical-white-image reference to another file.
  assert.equal(cropAssetIdentityValid(dir, { ...second, id: first.id, crop }, expected), false);
});
