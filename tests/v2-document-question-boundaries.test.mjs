import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const helper = fileURLToPath(new URL("../scripts/extract-physics-document.py", import.meta.url));
function parse(pages, answers = "") {
  const script = `import importlib.util,json,sys
spec=importlib.util.spec_from_file_location("physics_extract",sys.argv[1])
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
payload=json.load(sys.stdin)
print(json.dumps(module.parse_questions(payload["pages"],payload["answers"]),ensure_ascii=False))`;
  const result = spawnSync("python3", ["-c", script, helper], { input: JSON.stringify({ pages, answers }), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("12种真实PDF的小数续行仍归母题，不创建0题或覆盖前面同号题", () => {
  // Short excerpts from the imported files' audited decimal-fragments.json.
  const cases = [
    [16, "0.4m，则每次所做的功为____J"],
    [14, "1.1m，携带有红外成像光谱仪"],
    [17, "1.0×103kg/m3，取g＝10N/kg）"],
    [24, "1.8V，电流表示数为0.6A；"],
    [20, "0.92×103J/（kg•℃） 】"],
    [32, "3.2m，使用功率恒定的电动机"],
    [33, "0.1%）"],
    [11, "3.6N，在斜面上移动的距离s＝1.2m"],
    [31, "0.02A时，两个磁性弹片的前端为____磁极"],
    [26, "0.9kg。将它放入底面积为4×102m2的容器"],
    [23, "0.2500"],
    [10, "66.8cm、67.0cm、67.5cm。"],
  ];
  for (const [questionNo, decimal] of cases) {
    const next = questionNo + 1;
    const questions = parse([[1, `1．（2分）这是前面的真实题目，请保留。\n${questionNo}．（4分）此题中已知物理量为\n${decimal}\n（2）求上述过程的计算结果。\n${next}．（3分）这是后面的真实题目，请作答。`]]);
    assert.deepEqual(questions.map(question => question.questionNo), ["1", String(questionNo), String(next)], decimal);
    assert.ok(questions[1].stem.includes(decimal), decimal);
    assert.ok(questions[1].stem.includes("（2）"), decimal);
    assert.equal(questions[1].score, 4);
  }
});

test("小数夹空格与带分值真实题头可区分，全宽题号后可直接接年份", () => {
  const questions = parse([[1, "1.（2分）这是一道真实的选择题。\n2. （2.5分）电压的测量结果为\n1. 8 V，电流的测量结果为\n1. 0×103 A，计算相关物理量。\n7．2009年某地开展科学实验，回答问题。\n8. 2024年某地开展实验研究，回答问题。"]]);
  assert.deepEqual(questions.map(question => question.questionNo), ["1", "2", "7", "8"]);
  assert.equal(questions[1].score, 2.5);
  assert.ok(questions[1].stem.includes("1. 8 V"));
  assert.ok(questions[1].stem.includes("1. 0×103 A"));
  assert.ok(questions[2].stem.startsWith("2009年"));
});

test("章节标题与总分不串入上一题，原始排除证据保留，实验步骤不误删", () => {
  const title = "三、实验探究题（21、22、23题各6分，24题8分，共26分）";
  const questions = parse([
    [1, "二、填空题（每题4分）\n20．沙子与海水的比热容不同，请说明原因。"],
    [2, `${title}\n请完成以下实验题。\n21．（6分）完成以下实验操作。\n一、把待测物体放在水平桌面上。\n二、测量对应的物理量并记录。`],
  ]);
  assert.equal(questions[0].type, "填空题");
  assert.equal(questions[0].score, null);
  assert.ok(!questions[0].stem.includes(title));
  assert.deepEqual(questions[0].sourceSpans.map(span => span.pageNo), [1]);
  assert.deepEqual(questions[0].originalExtraction.excludedSectionHeadings, [{ pageNo: 2, text: title }]);
  assert.equal(questions[1].type, "实验探究题");
  assert.ok(questions[1].stem.includes("一、把待测物体"));
  assert.ok(questions[1].stem.includes("二、测量"));
});

test("题目跨页保留续文，答案前置标题页不增加虚假来源页", () => {
  const questions = parse([
    [8, "24．（8分）黑盒子中有几个电阻，请分析。"],
    [9, "1.8V，电流表示数为0.6A。\n（1）求对应的电阻。"],
    [10, "2019年湖南省长沙市中考物理试卷"],
  ], "24．（8分）黑盒子题的解析。\n1.8V，不应建立1号答案记录。\n答：3Ω。");
  assert.equal(questions.length, 1);
  assert.deepEqual(questions[0].sourceSpans.map(span => span.pageNo), [8, 9]);
  assert.ok(!questions[0].stem.includes("2019年湖南省长沙市"));
  assert.equal(questions[0].answer, "3Ω");
});

test("小问分值不冒充整道题总分", () => {
  const [question] = parse([[1, "20．实验过程中需要测量以下物理量。\n（1）（2分）测量电压。\n（2）（3分）计算电阻。"]]);
  assert.equal(question.score, null);
});

test("没有OCR文字的中间图页仍保留为待视觉核验的题目来源", () => {
  const [question] = parse([
    [7, "23．（8分）如图完成实验，请分析图中电路。"],
    [8, "第 8 页（共 10 页）"],
    [9, "（2）根据上一页图示计算相关物理量。"],
  ]);
  assert.deepEqual(question.sourceSpans.map(span => span.pageNo), [7, 8, 9]);
  assert.equal(question.sourceSpans[1].requiresVisualReview, true);
});
