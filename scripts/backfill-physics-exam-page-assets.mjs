#!/usr/bin/env node
/*
 * Backfill rendered exam pages and conservative question crops for the
 * already-imported physics-exam EngineStore records.
 *
 * This is intentionally a server-side, resumable repair utility.  It does
 * not parse new source material, does not change question text/answers/tags,
 * does not touch attempts, and never overwrites an immutable asset.  The
 * default is dry-run; --apply is required to write assets or commit changes.
 *
 * Examples:
 *   node scripts/backfill-physics-exam-page-assets.mjs --dry-run --max-files 2
 *   node scripts/backfill-physics-exam-page-assets.mjs --apply --max-files 1 --max-pages 40
 *   node scripts/backfill-physics-exam-page-assets.mjs --apply --all --max-pages 1600 --max-crops 1200
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { EngineStore } from "../server/physics-exam-store.mjs";

// v3 preserves v2's hard boundary guard and adds decimal-safe headings,
// precise score matching, image-only continuation evidence and span repairs.
// Previously generated assets remain immutable audit evidence.
const toolVersion = "page-assets-backfill-v3";
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const geometryHelper = join(projectRoot, "scripts", "extract-physics-page-geometry.py");
const defaultDataDir = join(projectRoot, "data", "physics-exam");
const now = () => new Date().toISOString();
const sha256 = value => createHash("sha256").update(value).digest("hex");
const clone = value => JSON.parse(JSON.stringify(value));

function usage(exitCode = 0) {
  const text = `
用法：node scripts/backfill-physics-exam-page-assets.mjs [选项]

默认只预演，不写入任何文件或数据库。
  --dry-run                 明确预演（默认）
  --apply                   写入不可变页图/题区图，并以 EngineStore 增量提交
  --all                     取消文件数上限；仍受 --max-pages/--max-crops 约束
  --max-files N             每次最多处理 N 个来源文件（默认 1）
  --max-pages N             每次最多新渲染 N 个题目所在原卷页（默认 50）
  --max-crops N             每次最多新建 N 个高置信度题区图（默认 100）
  --file-id ID              只处理一个已有 source file id
  --layer A|B|C|D           只处理一个资料层级
  --dpi N                   页图渲染 DPI，96–240（默认 150）
  --data-dir PATH           physics-exam 数据目录
  --python PATH             含 pypdf/Pillow 的 Python
  --pdftoppm PATH           Poppler pdftoppm 可执行文件
  --no-crops                只生成原卷页图和来源坐标，不生成题区图
  --verbose                 输出逐文件详情
  --help                    显示此说明

恢复机制：已生成且校验一致的不可变资产会复用；已回填的 pageAssets、sourceSpans
和 question-crop 会跳过。中途停止后，直接重复相同命令即可继续。
`;
  process.stdout.write(text);
  process.exitCode = exitCode;
}

function positiveInteger(value, label, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${label} 必须是 ${min}–${max} 的整数`);
  return number;
}

function parseArgs(argv) {
  const options = {
    apply: false,
    all: false,
    maxFiles: 1,
    maxPages: 50,
    maxCrops: 100,
    dpi: 150,
    dataDir: resolve(process.env.PHYSICS_EXAM_DATA_DIR || defaultDataDir),
    python: process.env.EXAM_IMPORT_PYTHON || "python3",
    renderer: process.env.PDFTOPPM || "pdftoppm",
    fileId: "",
    layer: "",
    crops: true,
    verbose: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    const next = () => {
      const value = argv[++index];
      if (value == null || value.startsWith("--")) throw new Error(`${argument} 需要一个值`);
      return value;
    };
    if (argument === "--help" || argument === "-h") { usage(); return null; }
    if (argument === "--apply") options.apply = true;
    else if (argument === "--dry-run") options.apply = false;
    else if (argument === "--all") options.all = true;
    else if (argument === "--max-files") options.maxFiles = positiveInteger(next(), "--max-files", { max: 10000 });
    else if (argument === "--max-pages") options.maxPages = positiveInteger(next(), "--max-pages", { max: 200000 });
    else if (argument === "--max-crops") options.maxCrops = positiveInteger(next(), "--max-crops", { min: 0, max: 200000 });
    else if (argument === "--dpi") options.dpi = positiveInteger(next(), "--dpi", { min: 96, max: 240 });
    else if (argument === "--file-id") options.fileId = next();
    else if (argument === "--layer") {
      options.layer = next().toUpperCase();
      if (!new Set(["A", "B", "C", "D"]).has(options.layer)) throw new Error("--layer 只能是 A、B、C 或 D");
    } else if (argument === "--data-dir") options.dataDir = resolve(next());
    else if (argument === "--python") options.python = next();
    else if (argument === "--pdftoppm") options.renderer = next();
    else if (argument === "--no-crops") options.crops = false;
    else if (argument === "--verbose") options.verbose = true;
    else throw new Error(`未知选项：${argument}`);
  }
  if (options.all) options.maxFiles = Number.MAX_SAFE_INTEGER;
  return options;
}

function run(command, args, { timeout = 300000, maxBytes = 24 * 1024 * 1024 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const stdout = [], stderr = [];
    let received = 0;
    const timer = setTimeout(() => child.kill("SIGTERM"), timeout);
    child.stdout.on("data", chunk => {
      received += chunk.length;
      if (received > maxBytes) child.kill("SIGTERM");
      else stdout.push(chunk);
    });
    child.stderr.on("data", chunk => stderr.push(chunk));
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      const errorText = Buffer.concat(stderr).toString("utf8").trim();
      if (received > maxBytes) { reject(new Error(`${command} 输出超过安全上限`)); return; }
      if (code !== 0) { reject(new Error(`${command} 退出码 ${code}${errorText ? `：${errorText.slice(0, 1000)}` : ""}`)); return; }
      resolvePromise({ stdout: Buffer.concat(stdout), stderr: errorText });
    });
  });
}

async function geometryFor(pdfPath, options) {
  const result = await run(options.python, [geometryHelper, pdfPath], { timeout: 300000 });
  let data;
  try { data = JSON.parse(result.stdout.toString("utf8")); }
  catch { throw new Error(`页面坐标提取返回的 JSON 无法解析：${pdfPath}`); }
  if (!Number.isInteger(Number(data.pageCount)) || !Array.isArray(data.pages)) throw new Error(`页面坐标提取不完整：${pdfPath}`);
  return data;
}

function normalize(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/[\s\u00a0]/g, "")
    .replace(/[，,。．\.；;：:、“”‘’'（）()【】\[\]{}<>《》·—\-_=+]/g, "");
}

function questionNeedle(question) {
  // Remove only printed metadata before normalization. Removing arbitrary
  // leading digits changes years/data; removing the score's digits first
  // leaves a spurious “分” and prevents the actual heading from matching.
  return normalize(String(question.stem || "")
    .replace(/^\s*(?:第\s*)?\d{1,3}\s*(?:[、．]|[.](?!\d))\s*/, "")
    .replace(/^\s*[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]\s*/, ""))
    .replace(/^(?:多选|选择|填空|实验|计算)/, "")
    .slice(0, 48);
}

function escapeRegex(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function candidateForQuestion(question, blocks) {
  const no = String(question.questionNo || "").trim();
  if (!positiveQuestionNumber(no)) return null;
  const marker = new RegExp(`^\\s*(?:[（(][^\\n）)]{0,12}[）)]\\s*)?(?:第\\s*)?${escapeRegex(no)}\\s*(?:[、．]|[.](?!\\d))`);
  const needle = questionNeedle(question);
  const candidates = [];
  for (const block of blocks || []) {
    const raw = String(block.text || "");
    if (!marker.test(raw)) continue;
    const text = normalize(raw);
    // Use integer points: 0.58 + 0.22 is 0.7999999999999999 in JS and
    // erroneously rejected an otherwise valid 80%-confidence match.
    let score = 58;
    if (needle.length >= 8 && text.includes(needle.slice(0, Math.min(18, needle.length)))) score += 36;
    else if (needle.length >= 6 && text.includes(needle.slice(0, Math.min(8, needle.length)))) score += 22;
    if (/^\(?多选\)?/.test(normalize(raw)) || new RegExp(`^第?${escapeRegex(no)}[、.．]`).test(raw.normalize("NFKC"))) score += 4;
    candidates.push({ block, confidence: Math.min(98, score) / 100 });
  }
  candidates.sort((left, right) => right.confidence - left.confidence || left.block.bbox[1] - right.block.bbox[1]);
  return candidates[0] || null;
}

function bboxValid(bbox) {
  return Array.isArray(bbox) && bbox.length === 4 && bbox.every(Number.isFinite) && bbox[0] >= 0 && bbox[1] >= 0 && bbox[2] > 0 && bbox[3] > 0 && bbox[0] + bbox[2] <= 1.002 && bbox[1] + bbox[3] <= 1.002;
}

function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

function positiveQuestionNumber(value) {
  const match = String(value ?? "").trim().match(/^\d{1,3}$/);
  const number = match ? Number(match[0]) : NaN;
  return Number.isInteger(number) && number > 0 ? number : null;
}

function visibleQuestionHeadingNumber(block) {
  const text = String(block?.text || "").trim();
  // Allow common labels such as “（多选）12．”, but not decimal data such as
  // “1.2”.  This is intentionally used as a safety boundary, never as a new
  // question import signal.
  const match = text.match(/(?:^|\n)\s*(?:[（(][^\n）)]{0,12}[）)]\s*)?(?:第\s*)?(\d{1,3})\s*(?:[、．]|[.](?!\d))/);
  return match ? positiveQuestionNumber(match[1]) : null;
}

function isQuestionHeadingBlock(block) { return visibleQuestionHeadingNumber(block) != null; }

function isSectionOrAnswerBoundaryBlock(block) {
  const text = String(block?.text || "").trim();
  if (!text) return false;
  return /(?:^|\n)\s*(?:(?:第?[一二三四五六七八九十]+[、.．]?\s*)?(?:选择(?:题)?|填空(?:题)?|实验(?:探究)?(?:题)?|作图(?:题)?|计算(?:题)?|解答(?:题)?|综合(?:题)?|非选择题|简答(?:题)?|判断(?:题)?)|(?:参考)?答案|试题解析|答案解析)/.test(text);
}

function pageQuestionHeadings(page, knownStarts = []) {
  const entries = [];
  for (const start of knownStarts || []) {
    if (!bboxValid(start?.block?.bbox)) continue;
    const number = positiveQuestionNumber(start.question?.questionNo) ?? visibleQuestionHeadingNumber(start.block);
    entries.push({ block: start.block, number, questionId: start.question?.id || "", source: "matched" });
  }
  for (const block of page?.blocks || []) {
    if (!bboxValid(block?.bbox)) continue;
    const number = visibleQuestionHeadingNumber(block);
    if (number == null) continue;
    entries.push({ block, number, questionId: "", source: "visible" });
  }
  const seen = new Set();
  return entries.filter(entry => {
    const [x, y, width, height] = entry.block.bbox;
    const key = `${entry.number ?? "?"}:${x.toFixed(4)}:${y.toFixed(4)}:${width.toFixed(4)}:${height.toFixed(4)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    entry.column = entry.block.bbox[0] >= 0.5 ? 1 : 0;
    return true;
  });
}

function pageColumnInfo(page, knownStarts = []) {
  // Do not infer two columns from arbitrary OCR/text blocks.  A diagram,
  // option list, or a wide equation on the right side of a normal one-column
  // page must not make us crop only the left half of a question.
  const headings = pageQuestionHeadings(page, knownStarts);
  const leftHeadings = headings.filter(entry => entry.block.bbox[0] < 0.32);
  const hasLeft = leftHeadings.length > 0;
  const firstLeftNumber = Math.min(...leftHeadings.map(entry => entry.number).filter(Number.isFinite));
  // Text extraction sometimes splits “R₁、R₂” or “0.8m²、质量…” into
  // right-side runs beginning “1、” / “2、”. They are not a second column.
  // A right heading must be matched to an actual question or follow the
  // left column's numbering sequence, rather than being a tiny exponent.
  const hasRight = headings.some(entry => entry.block.bbox[0] > 0.54
    && (entry.source === "matched" || (entry.number > firstLeftNumber)));
  return { twoColumns: hasLeft && hasRight, headings };
}

function sectionBoundaries(page) {
  return (page?.blocks || [])
    .filter(block => bboxValid(block?.bbox) && isSectionOrAnswerBoundaryBlock(block))
    .map(block => ({ y: block.bbox[1], kind: "section_or_answer", block }));
}

function printedPageFooter(page) {
  return (page?.blocks || []).find(block => bboxValid(block?.bbox) && block.bbox[1] >= 0.85
    && /^\s*第\s*\d+\s*页\s*[（(]\s*共\s*\d+\s*页\s*[）)]\s*$/.test(String(block.text || "")));
}

function leadingSectionEvidence(page, question, questions) {
  const first = (page?.blocks || []).filter(block => bboxValid(block?.bbox)).sort((a, b) => a.bbox[1] - b.bbox[1])[0];
  if (!first || first.bbox[1] > 0.18 || !isSectionOrAnswerBoundaryBlock(first)) return null;
  if ((page.imageBBoxes || []).some(bbox => bboxValid(bbox) && bbox[1] < first.bbox[1])) return null;
  const heading = pageQuestionHeadings(page).find(entry => entry.number === Number(question.questionNo) + 1);
  const next = questions.find(next => Number(next.questionNo) === Number(question.questionNo) + 1 && Number(next.pageNo) === Number(page.pageNo));
  if (!heading || heading.block.bbox[1] > 0.21 || !next || !(candidateForQuestion(next, [heading.block])?.confidence >= 0.8)) return null;
  return { sectionBBox: first.bbox, sectionText: first.text, nextQuestionId: next.id, nextHeadingBBox: heading.block.bbox };
}

function qualifyPageFooterBoundaries(questions, geometryPages) {
  // A page footer alone cannot establish that a question is complete: a
  // diagram may continue on the next page without any OCR text/source span.
  // Require the next sequential question to begin in the next page's normal
  // top text line, or the next page to begin the answer appendix.
  for (const question of questions) {
    const number = positiveQuestionNumber(question.questionNo);
    if (!number) continue;
    const pageNo = Math.max(...questionPages(question));
    const page = geometryPages.get(pageNo);
    let followingPageNo = pageNo + 1;
    let nextPage = geometryPages.get(followingPageNo);
    const skippedBlankPages = [];
    while (nextPage && !(nextPage.imageBBoxes || []).length && (nextPage.blocks || []).length
      && (nextPage.blocks || []).every(block => /^\s*第\s*\d+\s*页\s*[（(]\s*共\s*\d+\s*页\s*[）)]\s*$/.test(String(block.text || "")))) {
      skippedBlankPages.push(followingPageNo);
      nextPage = geometryPages.get(++followingPageNo);
    }
    const footer = printedPageFooter(page);
    if (!footer || !nextPage || pageColumnInfo(page).twoColumns || bboxValid(page.answerMarkerBBox)) continue;
    const nextHeadings = pageQuestionHeadings(nextPage).sort((a, b) => a.block.bbox[1] - b.block.bbox[1]);
    const first = nextHeadings[0];
    const nextQuestion = questions.find(candidate => Number(candidate.questionNo) === number + 1 && Number(candidate.pageNo) === followingPageNo);
    const leadingSection = leadingSectionEvidence(nextPage, question, questions);
    const matchingNext = nextQuestion && first?.number === number + 1 && (first.block.bbox[1] <= 0.13 || leadingSection)
      && candidateForQuestion(nextQuestion, [first.block])?.confidence >= 0.8;
    const answerAppendix = bboxValid(nextPage.answerMarkerBBox) && nextPage.answerMarkerBBox[1] <= 0.18
      && !questions.some(candidate => positiveQuestionNumber(candidate.questionNo) > number && Number(candidate.pageNo) <= pageNo
        && candidateForQuestion(candidate, geometryPages.get(Number(candidate.pageNo))?.blocks || [])?.confidence >= 0.8);
    if (!matchingNext && !answerAppendix) continue;
    if (!page.footerBoundaryByQuestion) page.footerBoundaryByQuestion = {};
    page.footerBoundaryByQuestion[question.id] = { y: footer.bbox[1], kind: matchingNext ? "next_page_first_question_and_footer" : "answer_appendix_and_footer", block: footer, skippedBlankPages };
  }
}

function recoverImageOnlyContinuations(questions, geometryPages) {
  const recovered = [];
  const nextQuestions = questions.map(question => {
    if (question.reviewed || !positiveQuestionNumber(question.questionNo)) return question;
    const pageNo = Math.max(...questionPages(question));
    const page = geometryPages.get(pageNo), nextPage = geometryPages.get(pageNo + 1);
    if (!page || !nextPage || pageColumnInfo(page).twoColumns || pageColumnInfo(nextPage).twoColumns || bboxValid(page.answerMarkerBBox) || bboxValid(nextPage.answerMarkerBBox)) return question;
    const nextHeadings = pageQuestionHeadings(nextPage).sort((a, b) => a.block.bbox[1] - b.block.bbox[1]);
    const nextHeading = nextHeadings[0];
    if (!nextHeading || nextHeading.number !== Number(question.questionNo) + 1 || nextHeading.block.bbox[1] <= 0.13) return question;
    const nextQuestion = questions.find(candidate => Number(candidate.questionNo) === nextHeading.number && Number(candidate.pageNo) === pageNo + 1);
    if (!nextQuestion || !(candidateForQuestion(nextQuestion, [nextHeading.block])?.confidence >= 0.8)) return question;
    const previousHeadings = pageQuestionHeadings(page).sort((a, b) => a.block.bbox[1] - b.block.bbox[1]);
    const lastHeading = previousHeadings.at(-1);
    if (lastHeading && lastHeading.number !== Number(question.questionNo)) return question;
    if (questions.some(other => other.id !== question.id && Number(other.pageNo) < pageNo + 1 && questionPages(other).includes(pageNo + 1))) return question;
    const prefixText = (nextPage.blocks || []).filter(block => bboxValid(block.bbox) && block.bbox[1] < nextHeading.block.bbox[1] - 0.006);
    // Only a truly image-only prefix is recoverable automatically. A header,
    // unknown text fragment, table or competing question needs a separate
    // ownership check and is not silently assigned to the previous question.
    if (prefixText.length) return question;
    const prefixImages = (nextPage.imageBBoxes || []).filter(bbox => bboxValid(bbox) && bbox[1] >= 0.035 && bbox[2] >= 0.025 && bbox[3] >= 0.02 && bbox[1] + bbox[3] < nextHeading.block.bbox[1] - 0.004);
    if (!prefixImages.length) return question;
    if ((nextPage.imageBBoxes || []).some(bbox => bboxValid(bbox) && bbox[1] < nextHeading.block.bbox[1] && bbox[1] + bbox[3] >= nextHeading.block.bbox[1] - 0.004)) return question;
    const evidence = { method: "pdf-image-only-continuation-v3", previousPageNo: pageNo, nextQuestionId: nextQuestion.id, nextHeadingBBox: nextHeading.block.bbox, imageBBoxes: prefixImages };
    recovered.push({ questionId: question.id, questionNo: question.questionNo, pageNo: pageNo + 1, evidence });
    return { ...clone(question), imageReviewRequired: true, imageReviewed: false, sourceSpans: [...(question.sourceSpans || [{ pageNo: question.pageNo, bbox: null, kind: "question" }]), { pageNo: pageNo + 1, bbox: null, kind: "question", recoveredEvidence: evidence }] };
  });
  return { questions: nextQuestions, recovered };
}

function repairSourceSpanGaps(questions, geometryPages) {
  const repairs = [];
  const nextQuestions = questions.map(question => {
    if (question.reviewed || !positiveQuestionNumber(question.questionNo)) return question;
    const next = clone(question);
    const spans = questionPages(question);
    for (let pageNo = Math.min(...spans) + 1; pageNo < Math.max(...spans); pageNo++) {
      if (spans.includes(pageNo)) continue;
      const page = geometryPages.get(pageNo);
      if (!page || bboxValid(page.answerMarkerBBox) || pageQuestionHeadings(page).length) continue;
      const body = (page.blocks || []).filter(block => !/^\s*第\s*\d+\s*页\s*[（(]\s*共\s*\d+\s*页\s*[）)]\s*$/.test(String(block.text || "")));
      const images = (page.imageBBoxes || []).filter(bbox => bboxValid(bbox) && bbox[2] >= 0.025 && bbox[3] >= 0.02);
      if (body.length || !images.length) continue;
      if (questions.some(other => other.id !== question.id && (Number(other.pageNo) === pageNo || (Math.min(...questionPages(other)) <= pageNo && Math.max(...questionPages(other)) >= pageNo)))) continue;
      const evidence = { version: toolVersion, kind: "unique_image_only_span_gap", pageNo, boundingDeclaredPages: [Math.min(...spans), Math.max(...spans)], imageBBoxes: images };
      next.sourceSpans = [...(next.sourceSpans || []), { pageNo, bbox: null, kind: "question", recoveredEvidence: evidence }].sort((a, b) => Number(a.pageNo) - Number(b.pageNo));
      repairs.push({ questionId: question.id, ...evidence });
    }
    // The first import attached the next page's repeated paper title to the
    // final question. Keep that mistaken provenance in repair history while
    // removing the title-only answer page from the active question spans.
    for (const span of [...(next.sourceSpans || [])]) {
      const pageNo = Number(span.pageNo), page = geometryPages.get(pageNo);
      if (pageNo <= Number(next.pageNo) || !bboxValid(page?.answerMarkerBBox) || page.answerMarkerBBox[1] > 0.18) continue;
      const prefix = (page.blocks || []).filter(block => block.bbox[1] < page.answerMarkerBBox[1] - 0.004);
      const hasQuestionImage = (page.imageBBoxes || []).some(bbox => bboxValid(bbox) && bbox[1] < page.answerMarkerBBox[1]);
      if (hasQuestionImage || !prefix.every(block => /^\s*\d{4}\s*年.{0,60}(?:中考|考试).{0,20}试卷\s*$/.test(String(block.text || "")))) continue;
      const assets = (next.imageAssets || []).filter(asset => Number(asset.pageNo) === pageNo && isReplaceableBackfillCrop(asset));
      if ((next.imageAssets || []).some(asset => Number(asset.pageNo) === pageNo && asset.kind === "question-crop" && !isReplaceableBackfillCrop(asset))) continue;
      const evidence = { version: toolVersion, kind: "answer_appendix_title_only_span", pageNo, originalSpan: span, removedAssetReferences: assets, answerMarkerBBox: page.answerMarkerBBox, prefixText: prefix.map(block => block.text) };
      next.sourceSpans = next.sourceSpans.filter(candidate => Number(candidate.pageNo) !== pageNo);
      next.imageAssets = (next.imageAssets || []).filter(asset => !assets.some(removed => removed.id === asset.id));
      next.sourceSpanRepairHistory = [...(next.sourceSpanRepairHistory || []), evidence];
      repairs.push({ questionId: question.id, ...evidence });
    }
    const lastPageNo = Math.max(...questionPages(next));
    const lastSpan = (next.sourceSpans || []).find(span => Number(span.pageNo) === lastPageNo);
    const section = lastPageNo > Number(next.pageNo) && leadingSectionEvidence(geometryPages.get(lastPageNo), next, questions);
    if (lastSpan && section) {
      const assets = (next.imageAssets || []).filter(asset => Number(asset.pageNo) === lastPageNo && isReplaceableBackfillCrop(asset));
      const protectedCrop = (next.imageAssets || []).some(asset => Number(asset.pageNo) === lastPageNo && asset.kind === "question-crop" && !isReplaceableBackfillCrop(asset));
      if (!protectedCrop) {
        const evidence = { version: toolVersion, kind: "next_section_only_terminal_span", pageNo: lastPageNo, originalSpan: clone(lastSpan), removedAssetReferences: clone(assets), ...section };
        next.sourceSpans = next.sourceSpans.filter(span => Number(span.pageNo) !== lastPageNo);
        next.imageAssets = (next.imageAssets || []).filter(asset => !assets.some(removed => removed.id === asset.id));
        next.sourceSpanRepairHistory = [...(next.sourceSpanRepairHistory || []), evidence];
        repairs.push({ questionId: question.id, ...evidence });
      }
    }
    if (JSON.stringify(next.sourceSpans) === JSON.stringify(question.sourceSpans)) return question;
    next.imageReviewRequired = true;
    next.imageReviewed = false;
    return next;
  });
  return { questions: nextQuestions, repairs };
}

function hasDeclaredLaterPage(question, pageNo) {
  return questionPages(question).some(candidate => candidate > Number(pageNo));
}

function terminalBoundary({ page, knownStarts, question, anchorBBox, column, allowDeclaredContinuationPageEnd = false }) {
  if (!bboxValid(anchorBBox)) return null;
  const currentNo = positiveQuestionNumber(question?.questionNo);
  const { twoColumns, headings } = pageColumnInfo(page, knownStarts);
  const effectiveColumn = twoColumns ? column : 0;
  const candidates = [];
  for (const heading of headings) {
    if (heading.block.bbox[1] <= anchorBBox[1] + 0.006) continue;
    if (twoColumns && heading.column !== effectiveColumn) continue;
    // A later *visible* question number is a hard boundary even if the parser
    // failed to match that question.  A matched start is also a boundary when
    // its identity differs and the current import lacks a usable numeric no.
    const laterNumber = currentNo != null && heading.number != null && heading.number > currentNo;
    const distinctMatched = currentNo == null && heading.source === "matched" && heading.questionId && heading.questionId !== question?.id;
    if (!laterNumber && !distinctMatched) continue;
    candidates.push({ y: heading.block.bbox[1], kind: "next_question_heading", heading });
  }
  for (const boundary of sectionBoundaries(page)) if (boundary.y > anchorBBox[1] + 0.006) candidates.push(boundary);
  if (bboxValid(page?.answerMarkerBBox) && page.answerMarkerBBox[1] > anchorBBox[1] + 0.006) candidates.push({ y: page.answerMarkerBBox[1], kind: "answer_marker", block: { bbox: page.answerMarkerBBox } });
  const footerBoundary = page?.footerBoundaryByQuestion?.[question?.id];
  if (footerBoundary && footerBoundary.y > anchorBBox[1] + 0.006) candidates.push(footerBoundary);
  // A declared later source span is evidence that this question owns the rest
  // of this page.  Page-end is permitted only for such a non-final span and
  // only after all visible question/section/answer boundaries were checked.
  if (allowDeclaredContinuationPageEnd) candidates.push({ y: 0.98, kind: "declared_continuation_page_end" });
  candidates.sort((left, right) => left.y - right.y || left.kind.localeCompare(right.kind));
  return candidates[0] || null;
}

// This is deliberately separate from crop geometry.  Every proposed crop is
// checked again immediately before it becomes a question asset.  A crop that
// reaches a later visible question heading, section heading, or answer marker
// is rejected rather than merely truncated or silently written.
function preCommitCropGuard({ crop, page, knownStarts, question, anchorBBox, column, allowDeclaredContinuationPageEnd = false }) {
  if (!bboxValid(crop) || !bboxValid(anchorBBox)) return { ok: false, reason: "invalid_crop_geometry" };
  if (bboxValid(page?.answerMarkerBBox) && crop[1] + crop[3] >= page.answerMarkerBBox[1] - 0.003) return { ok: false, reason: "crop_reaches_answer_region" };
  const boundary = terminalBoundary({ page, knownStarts, question, anchorBBox, column, allowDeclaredContinuationPageEnd });
  if (!boundary) return { ok: false, reason: "no_confident_terminal_boundary" };
  const cropBottom = crop[1] + crop[3];
  if (cropBottom >= boundary.y - 0.003) return { ok: false, reason: boundary.kind === "next_question_heading" ? "crop_reaches_following_question_heading" : "crop_reaches_section_or_answer_boundary", boundary };
  return { ok: true, boundary };
}

function cropForAnchor({ page, knownStarts, question, anchorBBox, column, pageNo, previousContinuationOwner = null }) {
  if (!bboxValid(anchorBBox)) return { crop: null, reason: "invalid_anchor" };
  const { twoColumns } = pageColumnInfo(page, knownStarts);
  if (twoColumns && column == null) return { crop: null, reason: "ambiguous_column" };
  const effectiveColumn = twoColumns ? column : 0;
  const allowDeclaredContinuationPageEnd = hasDeclaredLaterPage(question, pageNo);
  const boundary = terminalBoundary({ page, knownStarts, question, anchorBBox, column: effectiveColumn, allowDeclaredContinuationPageEnd });
  if (!boundary) return { crop: null, reason: "no_confident_terminal_boundary" };
  const columnLeft = twoColumns ? (effectiveColumn ? 0.51 : 0.025) : 0.025;
  const columnRight = twoColumns ? (effectiveColumn ? 0.975 : 0.49) : 0.975;
  let top = clamp(anchorBBox[1] - 0.012, 0.01, 0.96);
  let bottom = clamp(boundary.y - 0.012, top + 0.025, 0.985);
  const images = (page.imageBBoxes || []).filter(bboxValid);
  const paddingAdjustments = [];
  // The fixed 0.012 padding can cut the last few pixels of a preceding
  // figure, then duplicate that strip above this question. Only move the
  // boundary when actual image geometry and adjacent matched headings prove
  // ownership; never shrink/extend across a heading or an ambiguous image.
  const inColumn = bbox => bbox[0] < columnRight && bbox[0] + bbox[2] > columnLeft;
  const previous = (knownStarts || []).filter(start => start.question?.id !== question?.id
    && Number(start.question?.questionNo) === Number(question?.questionNo) - 1
    && bboxValid(start.block?.bbox) && start.block.bbox[1] < anchorBBox[1]
    && (!twoColumns || start.column === effectiveColumn))
    .sort((a, b) => b.block.bbox[1] - a.block.bbox[1])[0]
    || (previousContinuationOwner ? { question: previousContinuationOwner, block: { bbox: [columnLeft, 0, columnRight - columnLeft, 0.001] } } : null);
  if (previous) for (const bbox of images.filter(inColumn)) {
    const end = bbox[1] + bbox[3];
    if (bbox[1] > previous.block.bbox[1] && bbox[1] < top && end > top && end + 0.002 < anchorBBox[1] - 0.003) {
      const before = top;
      top = end + 0.002;
      paddingAdjustments.push({ kind: "exclude_previous_question_image_tail", previousQuestionId: previous.question.id, imageBBox: bbox, from: before, to: top });
    }
  }
  if (boundary.kind === "next_question_heading") for (const bbox of images.filter(inColumn)) {
    const end = bbox[1] + bbox[3];
    if (bbox[1] > anchorBBox[1] && bbox[1] < bottom && end > bottom && end + 0.002 < boundary.y - 0.003) {
      const before = bottom;
      bottom = end + 0.002;
      paddingAdjustments.push({ kind: "preserve_current_question_image_tail", imageBBox: bbox, from: before, to: bottom });
    }
  }
  const onlyFigures = images.length && (page.blocks || []).every(block => /^\s*第\s*\d+\s*页\s*[（(]\s*共\s*\d+\s*页\s*[）)]\s*$/.test(String(block.text || "")));
  if (onlyFigures) {
    // Keep all figures together but avoid inserting an almost empty A4 page
    // into the student's question solely because the PDF moved its figure.
    top = Math.max(top, Math.min(...images.map(bbox => bbox[1])) - 0.012);
    bottom = Math.min(bottom, Math.max(...images.map(bbox => bbox[1] + bbox[3])) + 0.012);
  }
  const crop = [columnLeft, top, columnRight - columnLeft, bottom - top].map(value => Number(value.toFixed(6)));
  const guard = preCommitCropGuard({ crop, page, knownStarts, question, anchorBBox, column: effectiveColumn, allowDeclaredContinuationPageEnd });
  return guard.ok ? { crop, boundary: guard.boundary, paddingAdjustments } : { crop: null, reason: guard.reason, boundary: guard.boundary };
}

function cropForStart(start, page) {
  return cropForAnchor({ page, knownStarts: start.allStarts || [], question: start.question, anchorBBox: start.block.bbox, column: start.column, pageNo: start.pageNo, previousContinuationOwner: start.previousContinuationOwner });
}

function cropForContinuation(page, starts, anchor, question, pageNo) {
  return cropForAnchor({ page, knownStarts: starts || [], question, anchorBBox: anchor.bbox, column: anchor.column, pageNo });
}

function continuationAnchor(question, page) {
  const stem = normalize(question.stem);
  if (stem.length < 12) return null;
  const tailStart = Math.max(0, stem.length - 180);
  const fragments = [];
  for (let index = tailStart; index + 12 <= stem.length; index += 5) {
    const fragment = stem.slice(index, index + 12);
    // Generic instruction phrases are too weak to justify an automatic crop.
    if (/^(?:如下|下列|有关|说法|正确|填空|请选择|如图|本题|计算)/.test(fragment)) continue;
    if ((fragment.match(/[\u4e00-\u9fff0-9]/g) || []).length < 7) continue;
    fragments.push(fragment);
  }
  let best = null;
  for (const block of page.blocks || []) {
    if (!bboxValid(block.bbox) || (bboxValid(page.answerMarkerBBox) && block.bbox[1] >= page.answerMarkerBBox[1])) continue;
    const text = normalize(block.text);
    const score = Math.max(0, ...fragments.filter(fragment => text.includes(fragment)).map(fragment => fragment.length));
    if (score >= 12 && (!best || score > best.score || (score === best.score && block.bbox[1] < best.block.bbox[1]))) best = { block, score };
  }
  if (!best) return null;
  return { block: best.block, confidence: 0.86, method: "pypdf-continuation-text-v3", column: best.block.bbox[0] >= 0.5 ? 1 : 0 };
}

function questionPages(question) {
  const pages = (question.sourceSpans || []).map(span => Number(span?.pageNo)).filter(Number.isInteger);
  if (Number.isInteger(Number(question.pageNo))) pages.push(Number(question.pageNo));
  return [...new Set(pages)].sort((a, b) => a - b);
}

function existingAssetPath(assetDir, asset) {
  if (!asset?.id) return "";
  const metaPath = join(assetDir, `${asset.id}.json`);
  if (!existsSync(metaPath)) return "";
  try {
    const meta = JSON.parse(requireFileSync(metaPath));
    const extension = /^\.(?:jpg|jpeg|png|webp)$/i.test(String(meta.extension || "")) ? String(meta.extension).toLowerCase() : "";
    const path = extension ? join(assetDir, `${asset.id}${extension}`) : "";
    return path && existsSync(path) ? path : "";
  } catch { return ""; }
}

function requireFileSync(path) {
  // This is deliberately constrained to tiny immutable JSON sidecars.
  return readFileSync(path, "utf8");
}

function jpegDimensions(bytes) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    offset += 2;
    if (marker === 0xd9 || marker === 0xda) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

async function writeImmutableJpeg(assetDir, bytes, details, { apply }) {
  const dimensions = jpegDimensions(bytes);
  if (!dimensions) throw new Error(`渲染结果不是有效 JPEG：${details.fileName}`);
  const digest = sha256(bytes);
  let id = `asset_${digest.slice(0, 32)}`;
  const firstMetaPath = join(assetDir, `${id}.json`);
  if (existsSync(firstMetaPath)) {
    const prior = JSON.parse(await readFile(firstMetaPath, "utf8"));
    if (assetSourceIdentity(prior) !== assetSourceIdentity(details)) {
      // Identical pixels are not identical provenance (e.g. empty regions
      // from different documents). Never reuse another source's sidecar.
      id = `asset_${sha256(JSON.stringify([digest, assetSourceIdentity(details)])).slice(0, 32)}`;
    }
  }
  const imagePath = join(assetDir, `${id}.jpg`);
  const metaPath = join(assetDir, `${id}.json`);
  const reusable = {
    id,
    url: `/api/physics-exam/assets/${id}`,
    fileName: details.fileName,
    mimeType: "image/jpeg",
    kind: details.kind,
    bytes: bytes.length,
    sha256: digest,
    parentAssetId: details.parentAssetId,
    sourceDocumentId: details.sourceDocumentId,
    extractionRunId: details.extractionRunId,
    pageNo: details.pageNo,
    perceptualHash: "",
    persistent: true,
    width: dimensions.width,
    height: dimensions.height,
  };
  if (existsSync(imagePath) || existsSync(metaPath)) {
    if (!existsSync(imagePath)) throw new Error(`不可变资产元数据存在但图像缺失：${id}`);
    const priorBytes = await readFile(imagePath);
    if (sha256(priorBytes) !== digest) throw new Error(`不可变资产哈希冲突：${id}`);
    if (existsSync(metaPath)) {
      const prior = JSON.parse(await readFile(metaPath, "utf8"));
      if (prior.sha256 && prior.sha256 !== digest) throw new Error(`不可变资产元数据哈希冲突：${id}`);
      if (assetSourceIdentity(prior) !== assetSourceIdentity(details)) throw new Error(`不可变资产来源元数据冲突：${id}`);
    } else if (apply) {
      await atomicJson(metaPath, assetMetadata(reusable, details));
    }
    return reusable;
  }
  if (!apply) return reusable;
  await mkdir(assetDir, { recursive: true, mode: 0o700 });
  await atomicBytes(imagePath, bytes);
  await atomicJson(metaPath, assetMetadata(reusable, details));
  return reusable;
}

function assetSourceIdentity(value) {
  let crop = value?.crop || null;
  if (typeof crop === "string") { try { crop = JSON.parse(crop); } catch { crop = null; } }
  return JSON.stringify([value?.fileName || "", value?.kind || "", value?.sourceDocumentId || "", value?.parentAssetId || "", value?.extractionRunId || "", Number(value?.pageNo) || null, crop]);
}

function cropAssetIdentityValid(assetDir, asset, { file, question, pageAsset, crop }) {
  try {
    if (!asset || !pageAsset || asset.fileName !== `${question.id}-p${asset.pageNo}.jpg` || asset.sourceDocumentId !== file.id || asset.parentAssetId !== pageAsset.id) return false;
    const meta = JSON.parse(requireFileSync(join(assetDir, `${asset.id}.json`)));
    if (assetSourceIdentity(meta) !== assetSourceIdentity(asset) || !equivalentBBox(asset.crop, crop) || meta.kind !== "question-crop" || meta.extension !== ".jpg") return false;
    const bytes = readFileSync(join(assetDir, `${asset.id}.jpg`));
    return bytes.length === meta.bytes && sha256(bytes) === meta.sha256 && (!asset.sha256 || asset.sha256 === meta.sha256);
  } catch { return false; }
}

function assetMetadata(asset, details) {
  return {
    id: asset.id,
    fileName: asset.fileName,
    mimeType: "image/jpeg",
    extension: ".jpg",
    kind: details.kind,
    bytes: asset.bytes,
    sha256: asset.sha256,
    declaredSha256: null,
    parentAssetId: details.parentAssetId || "",
    sourceDocumentId: details.sourceDocumentId || "",
    extractionRunId: details.extractionRunId || "",
    pageNo: details.pageNo || null,
    crop: details.crop ? JSON.stringify(details.crop) : "",
    perceptualHash: "",
    immutable: true,
    width: asset.width,
    height: asset.height,
    savedAt: now(),
  };
}

async function atomicBytes(path, bytes) {
  const temporary = `${path}.tmp-${process.pid}-${randomUUID()}`;
  await writeFile(temporary, bytes, { mode: 0o600 });
  await rename(temporary, path);
}

async function atomicJson(path, value) {
  const temporary = `${path}.tmp-${process.pid}-${randomUUID()}`;
  await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temporary, path);
}

async function renderPage(pdfPath, pageNo, options, tempDir) {
  const prefix = join(tempDir, `page-${pageNo}-${randomUUID()}`);
  await run(options.renderer, ["-f", String(pageNo), "-l", String(pageNo), "-r", String(options.dpi), "-jpeg", "-jpegopt", "quality=90", "-singlefile", pdfPath, prefix], { timeout: 180000 });
  const resultPath = `${prefix}.jpg`;
  if (!existsSync(resultPath)) throw new Error(`pdftoppm 未生成第 ${pageNo} 页 JPEG`);
  return resultPath;
}

async function cropJpeg(pagePath, crop, options, tempDir) {
  const info = jpegDimensions(await readFile(pagePath));
  if (!info) throw new Error(`无法读取页图尺寸：${pagePath}`);
  const x = Math.floor(crop[0] * info.width);
  const y = Math.floor(crop[1] * info.height);
  const width = Math.max(1, Math.ceil(crop[2] * info.width));
  const height = Math.max(1, Math.ceil(crop[3] * info.height));
  const output = join(tempDir, `crop-${randomUUID()}.jpg`);
  await run(options.python, [geometryHelper, "crop", pagePath, output, String(x), String(y), String(width), String(height)], { timeout: 120000 });
  if (!existsSync(output)) throw new Error("题区裁切未生成图像");
  return output;
}

function geometryStarts(questions, geometryPages) {
  const byQuestion = new Map();
  const byPage = new Map();
  for (const question of questions) {
    const pageNo = Number(question.pageNo);
    const page = geometryPages.get(pageNo);
    if (!page) continue;
    const candidate = candidateForQuestion(question, page.blocks);
    if (!candidate || candidate.confidence < 0.8 || !bboxValid(candidate.block.bbox)) continue;
    const entry = { question, pageNo, block: candidate.block, confidence: candidate.confidence, column: candidate.block.bbox[0] >= 0.5 ? 1 : 0, allStarts: null };
    byQuestion.set(question.id, entry);
    if (!byPage.has(pageNo)) byPage.set(pageNo, []);
    byPage.get(pageNo).push(entry);
  }
  for (const [pageNo, entries] of byPage) {
    entries.sort((left, right) => left.block.bbox[1] - right.block.bbox[1] || left.block.bbox[0] - right.block.bbox[0]);
    const continuations = questions.filter(question => Number(question.pageNo) < pageNo && questionPages(question).includes(pageNo));
    for (const entry of entries) {
      entry.allStarts = entries;
      // The first heading can follow the preceding question's declared
      // continuation instead of a heading on this page. Match precisely the
      // same unique-owner condition used by questionRegions for that prefix.
      if (entry === entries[0] && continuations.length === 1
        && Number(continuations[0].questionNo) + 1 === Number(entry.question.questionNo)
        && !pageColumnInfo(geometryPages.get(pageNo), entries).twoColumns) entry.previousContinuationOwner = continuations[0];
      const proposal = cropForStart(entry, geometryPages.get(pageNo));
      entry.crop = proposal.crop;
      entry.cropBoundary = proposal.boundary || null;
      entry.paddingAdjustments = proposal.paddingAdjustments || [];
      entry.cropRejection = proposal.reason || "";
      if (!bboxValid(entry.crop)) byQuestion.delete(entry.question.id);
    }
  }
  return { byQuestion, byPage };
}

function questionRegions(questions, starts, geometryPages) {
  const result = new Map();
  const rejected = new Map();
  const reject = (question, pageNo, reason) => {
    if (!rejected.has(question.id)) rejected.set(question.id, new Map());
    rejected.get(question.id).set(pageNo, reason || "unresolved");
  };
  const continuationByPage = new Map();
  for (const question of questions) {
    const startPage = Number(question.pageNo);
    for (const pageNo of questionPages(question)) {
      // A span before the question's declared start page is historical parser
      // evidence we cannot safely reinterpret.  Never manufacture a crop for
      // it: it remains explicitly teacher-only in the readiness evidence.
      if (pageNo <= startPage || !geometryPages.has(pageNo)) continue;
      if (!continuationByPage.has(pageNo)) continuationByPage.set(pageNo, []);
      continuationByPage.get(pageNo).push(question);
    }
  }
  for (const question of questions) {
    const regions = new Map();
    const start = starts.byQuestion.get(question.id);
    if (start?.crop) {
      regions.set(start.pageNo, { pageNo: start.pageNo, bbox: start.block.bbox, crop: start.crop, confidence: start.confidence, method: "pypdf-question-heading-v3", role: "start", column: start.column, paddingAdjustments: start.paddingAdjustments || [] });
    } else if (geometryPages.has(Number(question.pageNo))) {
      const candidate = (starts.byPage.get(Number(question.pageNo)) || []).find(entry => entry.question.id === question.id);
      reject(question, Number(question.pageNo), candidate?.cropRejection || "heading_not_safely_located");
    }
    for (const pageNo of questionPages(question)) {
      if (regions.has(pageNo) || pageNo <= Number(question.pageNo)) continue;
      const page = geometryPages.get(pageNo);
      if (!page) { reject(question, pageNo, "page_outside_exam_question_range"); continue; }
      const pageStarts = starts.byPage.get(pageNo) || [];
      const continuations = continuationByPage.get(pageNo) || [];
      const { twoColumns, headings } = pageColumnInfo(page, pageStarts);
      const firstNextQuestion = [...headings].sort((left, right) => left.block.bbox[1] - right.block.bbox[1])[0];
      const anchored = continuationAnchor(question, page);
      let anchor = null;
      // A continuation's diagram or first option often has no extractable
      // text.  Starting its crop at a later matched text block would silently
      // cut that content off.  Thus, when one declared continuation owns a
      // single-column page prefix, crop from the safe page start through the
      // next confirmed question (or answer boundary).  If another question
      // starts at the top, or if two continuations compete for the page, we
      // intentionally do not crop and leave the item teacher-only.
      if (continuations.length === 1 && !twoColumns && (!firstNextQuestion || firstNextQuestion.block.bbox[1] > 0.045)) {
        anchor = {
          block: { bbox: [0.025, 0.01, 0.95, 0.02] },
          confidence: anchored ? 0.87 : 0.81,
          method: anchored ? "source-span-single-column-boundary+text-v3" : "source-span-single-column-boundary-v3",
          column: 0,
        };
      }
      if (!anchor) { reject(question, pageNo, continuations.length > 1 || twoColumns ? "continuation_unresolved_or_ambiguous" : "continuation_no_safe_start"); continue; }
      const proposal = cropForContinuation(page, pageStarts, { bbox: anchor.block.bbox, column: anchor.column }, question, pageNo);
      if (!bboxValid(proposal.crop)) { reject(question, pageNo, proposal.reason || "continuation_no_confident_terminal_boundary"); continue; }
      regions.set(pageNo, { pageNo, bbox: anchor.block.bbox, crop: proposal.crop, confidence: anchor.confidence, method: anchor.method, role: "continuation", column: anchor.column, boundary: proposal.boundary?.kind || "", paddingAdjustments: proposal.paddingAdjustments || [] });
    }
    result.set(question.id, regions);
  }
  return { regionsByQuestion: result, rejectedByQuestion: rejected };
}

function sourceAssetPath(dataDir, file) {
  const id = file?.originalAsset?.id;
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(String(id || ""))) throw new Error(`来源文件缺少受信任原件资产：${file?.fileName || file?.id}`);
  const metaPath = join(dataDir, "exam-assets", `${id}.json`);
  if (!existsSync(metaPath)) throw new Error(`原件资产元数据不存在：${id}`);
  const meta = JSON.parse(requireFileSync(metaPath));
  if (String(meta.mimeType) !== "application/pdf" || String(meta.extension) !== ".pdf") throw new Error(`原件不是 PDF：${id}`);
  const pdfPath = join(dataDir, "exam-assets", `${id}.pdf`);
  if (!existsSync(pdfPath)) throw new Error(`原件 PDF 不存在：${id}`);
  return pdfPath;
}

function filePageAssets(file) {
  const byPage = new Map();
  for (const asset of file.pageAssets || []) if (Number.isInteger(Number(asset?.pageNo)) && !byPage.has(Number(asset.pageNo))) byPage.set(Number(asset.pageNo), asset);
  return byPage;
}

function equivalentBBox(a, b) {
  return bboxValid(a) && bboxValid(b) && a.every((value, index) => Math.abs(value - b[index]) < 0.0008);
}

function isReplaceableBackfillCrop(asset) {
  return asset?.kind === "question-crop"
    && /^page-assets-backfill-v\d+$/.test(String(asset.generatedBy || ""))
    && asset.exportApproved !== true;
}

function addOrReplaceCrop(question, asset, crop) {
  const existing = (question.imageAssets || []).find(item => item.kind === "question-crop" && Number(item.pageNo) === Number(asset.pageNo));
  if (existing?.id === asset.id && equivalentBBox(existing.crop, crop) && existing.generatedBy === toolVersion) return false;
  question.imageAssets = [
    { ...asset, kind: "question-crop", pageNo: asset.pageNo, crop, exportApproved: false, generatedBy: toolVersion },
    ...(question.imageAssets || []).filter(item => !(item.kind === "question-crop" && Number(item.pageNo) === Number(asset.pageNo))),
  ];
  return true;
}

function invalidateUnsafeBackfillCrops(question, rejectedRegions) {
  if (question.reviewed || !rejectedRegions?.size) return { question: clone(question), changed: false };
  const rejectedPages = new Set(rejectedRegions.keys());
  const next = clone(question);
  const beforeAssets = JSON.stringify(next.imageAssets || []);
  const removedPages = new Set((next.imageAssets || []).filter(asset => rejectedPages.has(Number(asset.pageNo)) && isReplaceableBackfillCrop(asset)).map(asset => Number(asset.pageNo)));
  next.imageAssets = (next.imageAssets || []).filter(asset => !removedPages.has(Number(asset.pageNo)) || !isReplaceableBackfillCrop(asset));
  const spans = (next.sourceSpans || []).map(span => {
    if (!rejectedPages.has(Number(span.pageNo))) return span;
    if (span.cropBBox && !removedPages.has(Number(span.pageNo))) return span;
    if (span.geometry?.status === "unresolved" && span.geometry?.unresolvedReason === rejectedRegions.get(Number(span.pageNo)) && span.geometry?.invalidatedBy === toolVersion) return span;
    return {
      ...span,
      cropBBox: null,
      geometry: {
        ...span.geometry,
        status: "unresolved",
        unresolvedReason: rejectedRegions.get(Number(span.pageNo)),
        invalidatedBy: toolVersion,
        invalidatedAt: now(),
      },
    };
  });
  next.sourceSpans = spans;
  return { question: next, changed: beforeAssets !== JSON.stringify(next.imageAssets || []) || JSON.stringify(spans) !== JSON.stringify(question.sourceSpans || []) };
}

function scoreIsPresent(question) {
  // Historical batch imports used 0 as a placeholder when a score could not
  // be located.  It is never a student-ready score; only an explicit positive
  // value may satisfy the delivery gate.
  return question.score !== null && question.score !== undefined && question.score !== "" && Number.isFinite(Number(question.score)) && Number(question.score) > 0;
}

function fillExplicitScore(question) {
  if (question.reviewed || scoreIsPresent(question)) return false;
  // Only accept a score printed in the question stem itself.  A section-level
  // score or a score inferred from neighbouring questions must remain unknown.
  const match = String(question.stem || "").match(/^[\s　]*[（(]\s*(\d+(?:\.\d+)?)\s*分\s*[）)]/);
  if (!match || !(Number(match[1]) > 0)) return false;
  question.score = Number(match[1]);
  question.scoreEvidence = { method: "explicit_question_stem", value: Number(match[1]), backfilledBy: toolVersion, at: now() };
  return true;
}

function refreshStudentReadiness(question, pageAssets) {
  const missing = [];
  if (!String(question.answer || "").trim()) missing.push("answer");
  if (!scoreIsPresent(question)) missing.push("score");
  const sourcePages = questionPages(question);
  const cropPages = new Set((question.imageAssets || []).filter(asset => asset.kind === "question-crop").map(asset => Number(asset.pageNo)));
  const missingPageImages = sourcePages.filter(pageNo => !pageAssets.has(pageNo));
  const missingCrops = sourcePages.filter(pageNo => !cropPages.has(pageNo));
  if (missingPageImages.length) missing.push("source_page_image");
  if (missingCrops.length) missing.push("question_crop");
  if (!question.reviewed) missing.push("teacher_review");
  const next = {
    version: toolVersion,
    status: missing.length ? "teacher_only" : "student_ready",
    missing,
    evidence: {
      answerPresent: !missing.includes("answer"),
      scorePresent: !missing.includes("score"),
      sourcePageImagePresent: !missing.includes("source_page_image"),
      questionCropPresent: !missing.includes("question_crop"),
      teacherReviewed: Boolean(question.reviewed),
      sourcePages,
      missingPageImages,
      missingQuestionCrops: missingCrops,
    },
  };
  const previous = question.studentReadiness;
  if (previous && previous.version === next.version && previous.status === next.status && JSON.stringify(previous.missing) === JSON.stringify(next.missing) && JSON.stringify(previous.evidence) === JSON.stringify(next.evidence)) return false;
  question.studentReadiness = { ...next, evaluatedAt: now() };
  return true;
}

function updateQuestionGeometry(question, regions) {
  if (question.reviewed) return { question: clone(question), changed: false, skipReviewed: true };
  const next = clone(question);
  const spans = (next.sourceSpans?.length ? next.sourceSpans : [{ pageNo: next.pageNo, bbox: null, kind: "question" }]).map(span => {
    const region = regions.get(Number(span.pageNo));
    if (!region) return span;
    if (equivalentBBox(span.bbox, region.bbox) && equivalentBBox(span.cropBBox, region.crop) && span.geometry?.method === region.method) return span;
    return {
      ...span,
      bbox: region.bbox,
      cropBBox: region.crop,
      geometry: { method: region.method, confidence: Number(region.confidence.toFixed(2)), backfilledAt: now(), ...(region.paddingAdjustments?.length ? { paddingAdjustments: region.paddingAdjustments } : {}) },
    };
  });
  next.sourceSpans = spans;
  return { question: next, changed: JSON.stringify(next.sourceSpans) !== JSON.stringify(question.sourceSpans), skipReviewed: false };
}

async function planFile({ file, questions, baseRevision, options, tempDir, pageBudget, cropBudget }) {
  if (!Number.isInteger(baseRevision)) throw new Error("回填计划缺少原始数据库版本，拒绝执行");
  const pdfPath = sourceAssetPath(options.dataDir, file);
  const geometry = await geometryFor(pdfPath, options);
  const examPageCount = Math.min(Number(geometry.examPageCount) || Number(geometry.pageCount), Number(geometry.pageCount));
  const geometryPages = new Map((geometry.pages || []).map(page => [Number(page.pageNo), page]));
  const sourceSpanRepair = repairSourceSpanGaps(questions, geometryPages);
  questions = sourceSpanRepair.questions;
  const imageContinuationRecovery = recoverImageOnlyContinuations(questions, geometryPages);
  questions = imageContinuationRecovery.questions;
  qualifyPageFooterBoundaries(questions, geometryPages);
  const sourcePages = [...new Set(questions.flatMap(questionPages))].filter(page => page >= 1 && page <= examPageCount).sort((a, b) => a - b);
  const currentPageAssets = filePageAssets(file);
  const missingPages = sourcePages.filter(page => !currentPageAssets.has(page));
  const pagesToRender = missingPages.slice(0, Math.max(0, pageBudget.remaining));
  const starts = geometryStarts(questions, geometryPages);
  const regionPlan = questionRegions(questions, starts, geometryPages);
  const regionsByQuestion = regionPlan.regionsByQuestion;
  const rejectedRegionsByQuestion = regionPlan.rejectedByQuestion;
  const spanReferences = questions.flatMap(question => questionPages(question).map(pageNo => ({
    question,
    questionId: question.id,
    questionNo: question.questionNo,
    startPage: Number(question.pageNo),
    pageNo,
  })));
  const examSpanReferences = spanReferences.filter(ref => ref.pageNo >= 1 && ref.pageNo <= examPageCount);
  const continuationReferences = examSpanReferences.filter(ref => ref.pageNo > ref.startPage);
  const beforeStartReferences = examSpanReferences.filter(ref => ref.pageNo < ref.startPage);
  const outsideExamReferences = spanReferences.filter(ref => ref.pageNo < 1 || ref.pageNo > examPageCount);
  const expectedSpanRegions = examSpanReferences.length;
  const safeSpanRegions = [...regionsByQuestion.values()].reduce((total, regions) => total + regions.size, 0);
  const safeContinuationRegions = [...regionsByQuestion.values()].reduce((total, regions) => total + [...regions.values()].filter(region => region.role === "continuation").length, 0);
  const crossPageQuestions = questions.filter(question => questionPages(question).length > 1);
  const crossPageQuestionsSafe = crossPageQuestions.filter(question => {
    const regions = regionsByQuestion.get(question.id) || new Map();
    return questionPages(question).every(pageNo => {
      if (pageNo < 1 || pageNo > examPageCount) return false;
      return regions.has(pageNo);
    });
  });
  const unresolvedSpanSamples = [];
  for (const ref of spanReferences) {
    const regions = regionsByQuestion.get(ref.questionId) || new Map();
    if (regions.has(ref.pageNo)) continue;
    let reason = rejectedRegionsByQuestion.get(ref.questionId)?.get(ref.pageNo) || "heading_not_safely_located";
    if (ref.pageNo < 1 || ref.pageNo > examPageCount) reason = "outside_exam_page_range";
    else if (ref.pageNo < ref.startPage) reason = "span_precedes_declared_start";
    else if (ref.pageNo > ref.startPage && reason === "heading_not_safely_located") reason = "continuation_unresolved_or_ambiguous";
    if (unresolvedSpanSamples.length < 100) unresolvedSpanSamples.push({ questionId: ref.questionId, questionNo: ref.questionNo, pageNo: ref.pageNo, startPage: ref.startPage, reason });
  }
  const summary = {
    baseRevision,
    fileId: file.id,
    fileName: file.fileName,
    sourceLayer: file.sourceLayer,
    sourceQuestions: questions.length,
    pdfPages: Number(geometry.pageCount),
    examPageCount,
    sourcePages: sourcePages.length,
    missingPages: missingPages.length,
    pagesPlanned: pagesToRender.length,
    geometryMatched: starts.byQuestion.size,
    geometryUnmatched: questions.length - starts.byQuestion.size,
    spanRegionsExpected: expectedSpanRegions,
    spanRegionsSafe: safeSpanRegions,
    spanRegionsTeacherOnly: expectedSpanRegions - safeSpanRegions,
    continuationSpanExpected: continuationReferences.length,
    continuationSpanSafe: safeContinuationRegions,
    continuationSpanTeacherOnly: continuationReferences.length - safeContinuationRegions,
    spanBeforeDeclaredStart: beforeStartReferences.length,
    spanOutsideExamPageRange: outsideExamReferences.length,
    crossPageQuestions: crossPageQuestions.length,
    crossPageQuestionsAllPagesSafe: crossPageQuestionsSafe.length,
    crossPageQuestionsTeacherOnly: crossPageQuestions.length - crossPageQuestionsSafe.length,
    unresolvedSpanSamples,
    imageOnlyContinuationsRecovered: imageContinuationRecovery.recovered,
    sourceSpanRepairs: sourceSpanRepair.repairs,
    imagePaddingAdjustments: [...regionsByQuestion].flatMap(([questionId, regions]) => [...regions.values()].filter(region => region.paddingAdjustments?.length).map(region => ({ questionId, pageNo: region.pageNo, adjustments: region.paddingAdjustments }))),
    cropsPlanned: 0,
    cropsSkippedByBudget: 0,
    preCommitGuardRejected: 0,
    cropAssetIdentityMismatches: [],
    reviewedGeometrySkipped: questions.filter(question => question.reviewed && starts.byQuestion.has(question.id)).length,
    reviewedMutationSkipped: questions.filter(question => question.reviewed).length,
    answerMissing: questions.filter(question => !String(question.answer || "").trim()).length,
    scoreMissingBefore: questions.filter(question => !scoreIsPresent(question)).length,
    explicitScoresRecovered: 0,
    studentReady: 0,
    teacherOnly: 0,
  };
  const nextFile = clone(file);
  const nextQuestions = new Map();
  const pagePaths = new Map();
  const assetDir = join(options.dataDir, "exam-assets");

  for (const pageNo of pagesToRender) {
    if (!options.apply) {
      pageBudget.remaining--;
      continue;
    }
    const temporaryPage = await renderPage(pdfPath, pageNo, options, tempDir);
    const bytes = await readFile(temporaryPage);
    const asset = await writeImmutableJpeg(assetDir, bytes, {
      fileName: `${safeBase(file.fileName)}-p${pageNo}.jpg`,
      kind: "rendered-page",
      parentAssetId: file.originalAsset.id,
      sourceDocumentId: file.id,
      extractionRunId: `${toolVersion}:${file.id}`,
      pageNo,
    }, options);
    const entry = { ...asset, kind: "page", pageNo, generatedBy: toolVersion };
    nextFile.pageAssets = [...(nextFile.pageAssets || []).filter(item => Number(item.pageNo) !== pageNo), entry].sort((a, b) => Number(a.pageNo) - Number(b.pageNo));
    currentPageAssets.set(pageNo, entry);
    pagePaths.set(pageNo, temporaryPage);
    pageBudget.remaining--;
  }

  // Existing pages may have been rendered by an earlier invocation.  Reuse
  // their immutable JPEG directly when creating an additional question crop.
  for (const [pageNo, asset] of currentPageAssets) {
    if (!pagePaths.has(pageNo)) {
      const local = existingAssetPath(assetDir, asset);
      if (local) pagePaths.set(pageNo, local);
    }
  }

  for (const question of questions) {
    const proposedRegions = regionsByQuestion.get(question.id) || new Map();
    const rejectedRegions = new Map(rejectedRegionsByQuestion.get(question.id) || []);
    const regions = new Map();
    // Defense in depth: questionRegions already invokes this guard, but repeat
    // it at the only write path so a later geometry refactor cannot cause a
    // crop that contains a following question, section, or answer to commit.
    for (const [pageNo, region] of proposedRegions) {
      const guard = preCommitCropGuard({
        crop: region.crop,
        page: geometryPages.get(pageNo),
        knownStarts: starts.byPage.get(pageNo) || [],
        question,
        anchorBBox: region.bbox,
        column: region.column,
        allowDeclaredContinuationPageEnd: hasDeclaredLaterPage(question, pageNo),
      });
      if (!guard.ok) {
        rejectedRegions.set(pageNo, guard.reason || "pre_commit_crop_guard_rejected");
        summary.preCommitGuardRejected++;
        continue;
      }
      regions.set(pageNo, region);
    }
    // A confirmed question is an immutable teacher decision for this tool.
    // Keep it in the read-only geometry diagnostics above, but do not even
    // refresh derived readiness metadata: EngineStore correctly requires a
    // new teacher review event for *any* changed confirmed question. One such
    // record must not block backfilling the other draft questions in its PDF.
    if (question.reviewed) {
      if (question.studentReadiness?.status === "student_ready") summary.studentReady++;
      else summary.teacherOnly++;
      continue;
    }
    const update = regions.size ? updateQuestionGeometry(question, regions) : { question: clone(question), changed: false, skipReviewed: Boolean(question.reviewed) };
    let nextQuestion = update.question;
    let changed = update.changed;
    const invalidation = invalidateUnsafeBackfillCrops(nextQuestion, rejectedRegions);
    nextQuestion = invalidation.question;
    changed = invalidation.changed || changed;
    if (fillExplicitScore(nextQuestion)) { changed = true; summary.explicitScoresRecovered++; }
    for (const region of [...regions.values()].sort((left, right) => left.pageNo - right.pageNo)) {
      const pageAsset = currentPageAssets.get(region.pageNo);
      const pagePath = pagePaths.get(region.pageNo);
      const pageWillBeAvailable = Boolean(pageAsset) || pagesToRender.includes(region.pageNo);
      const existingCrop = (nextQuestion.imageAssets || []).find(asset => asset.kind === "question-crop" && Number(asset.pageNo) === region.pageNo);
      // A v2 crop with the exact same geometry may be reused after passing the
      // v3 guard. Only changed/recovered regions need new raster assets.
      const identityValid = existingCrop && cropAssetIdentityValid(assetDir, existingCrop, { file, question: nextQuestion, pageAsset, crop: existingCrop.crop });
      if (existingCrop && !identityValid) summary.cropAssetIdentityMismatches.push({ questionId: question.id, pageNo: region.pageNo, assetId: existingCrop.id });
      const hasCurrentCrop = Boolean(identityValid) && equivalentBBox(existingCrop.crop, region.crop) && /^page-assets-backfill-v[23]$/.test(String(existingCrop.generatedBy || ""));
      const replaceableCrop = isReplaceableBackfillCrop(existingCrop);
      const needsCrop = !existingCrop || (replaceableCrop && !hasCurrentCrop);
      if (options.crops && !update.skipReviewed && needsCrop) {
        if (cropBudget.remaining <= 0) summary.cropsSkippedByBudget++;
        else if (pageWillBeAvailable && bboxValid(region.crop)) {
          summary.cropsPlanned++;
          cropBudget.remaining--;
          if (options.apply) {
            if (!pageAsset || !pagePath) throw new Error(`第 ${region.pageNo} 页已计划渲染但未找到可裁切页图`);
            const temporaryCrop = await cropJpeg(pagePath, region.crop, options, tempDir);
            const bytes = await readFile(temporaryCrop);
            const cropAsset = await writeImmutableJpeg(assetDir, bytes, {
              fileName: `${question.id}-p${region.pageNo}.jpg`,
              kind: "question-crop",
              parentAssetId: pageAsset.id,
              sourceDocumentId: file.id,
              extractionRunId: `${toolVersion}:${file.id}`,
              pageNo: region.pageNo,
              crop: region.crop,
            }, options);
            changed = addOrReplaceCrop(nextQuestion, cropAsset, region.crop) || changed;
          }
        }
      }
    }
    if (refreshStudentReadiness(nextQuestion, currentPageAssets)) changed = true;
    if (nextQuestion.studentReadiness?.status === "student_ready") summary.studentReady++;
    else summary.teacherOnly++;
    if (changed && options.apply) nextQuestions.set(nextQuestion.id, nextQuestion);
  }

  if (options.apply && (pagesToRender.length || nextQuestions.size)) {
    const expectedPages = sourcePages.length;
    const presentPages = new Set((nextFile.pageAssets || []).map(item => Number(item.pageNo))).size;
    nextFile.extraction = {
      ...(nextFile.extraction || {}),
      sourcePageCount: Number(geometry.pageCount),
      examPageCount,
      pageAssetBackfill: {
        version: toolVersion,
        questionPagesExpected: expectedPages,
        questionPagesRendered: sourcePages.filter(page => currentPageAssets.has(page)).length,
        geometryMatched: starts.byQuestion.size,
        spanRegionsSafe: safeSpanRegions,
        spanRegionsExpected: expectedSpanRegions,
        continuationSpanSafe: safeContinuationRegions,
        continuationSpanExpected: continuationReferences.length,
        continuationSpanTeacherOnly: continuationReferences.length - safeContinuationRegions,
        spanBeforeDeclaredStart: beforeStartReferences.length,
        spanOutsideExamPageRange: outsideExamReferences.length,
        status: missingPages.length > pagesToRender.length || summary.cropsSkippedByBudget ? "partial" : "completed",
        updatedAt: now(),
      },
    };
  }
  summary.questionChanges = nextQuestions.size;
  summary.fileChanged = Boolean(options.apply && (pagesToRender.length || nextQuestions.size));
  return { summary, nextFile, nextQuestions, pagesToRender, baseRevision };
}

function safeBase(fileName) {
  return String(fileName || "source").replace(/\.[^.]+$/, "").replace(/[^\w\u4e00-\u9fff.-]+/g, "_").slice(0, 100) || "source";
}

function commitFile(store, plan) {
  if (!plan.summary.fileChanged) return null;
  if (!Number.isInteger(plan.baseRevision)) throw new Error("回填计划缺少原始数据库版本，拒绝提交");
  const deterministic = {
    toolVersion,
    fileId: plan.nextFile.id,
    pageIds: (plan.nextFile.pageAssets || []).map(asset => [asset.pageNo, asset.id]),
    questionIds: [...plan.nextQuestions.keys()].sort(),
    questionContentDigest: sha256(JSON.stringify([...plan.nextQuestions.values()].map(question => ({ id: question.id, spans: question.sourceSpans, images: question.imageAssets, readiness: question.studentReadiness?.evidence })))),
  };
  const requestDigest = sha256(JSON.stringify(deterministic)).slice(0, 32);
  const auditId = `assetbackfill_${requestDigest}`;
  const event = {
    id: auditId,
    entityType: "page_asset_backfill",
    entityId: plan.nextFile.id,
    entityIds: [...plan.nextQuestions.keys()],
    status: "generated",
    reviewer: "system_local",
    at: now(),
    payload: {
      version: toolVersion,
      pagesRendered: plan.summary.pagesPlanned,
      questionGeometryUpdated: plan.nextQuestions.size,
      questionCropsGenerated: plan.summary.cropsPlanned,
      examPageCount: plan.summary.examPageCount,
      continuationSpanSafe: plan.summary.continuationSpanSafe,
      continuationSpanExpected: plan.summary.continuationSpanExpected,
      continuationSpanTeacherOnly: plan.summary.continuationSpanTeacherOnly,
      note: "自动生成的页图与裁图区保持待教师核验；不改变题干、答案、标签、审核或学生作答。",
    },
  };
  const changes = [
    { collection: "files", id: plan.nextFile.id, value: plan.nextFile },
    ...[...plan.nextQuestions.values()].map(question => ({ collection: "questions", id: question.id, value: question })),
    { collection: "auditEvents", id: event.id, value: event },
  ];
  return store.commit({
    // Never replace this with the current revision: the plan may have spent
    // minutes rendering while a teacher edited this file or its questions.
    // A stale plan must fail atomically; only a fresh full plan may retry.
    baseRevision: plan.baseRevision,
    requestId: `asset-backfill:${toolVersion}:${plan.nextFile.id}:${requestDigest}`,
    changes,
    meta: { action: "page_asset_backfill", toolVersion, sourceFileId: plan.nextFile.id },
  });
}

function readEngineSnapshot(store) {
  // getEngine reads entities and the revision in separate SQL statements.
  // Pin both to one SQLite read snapshot even if another process commits
  // between those statements. Release the read transaction before rendering.
  store.db.exec("BEGIN");
  try {
    const snapshot = store.getEngine();
    store.db.exec("COMMIT");
    return snapshot;
  } catch (error) {
    store.db.exec("ROLLBACK");
    throw error;
  }
}

function readSourceFileSnapshot(store, fileId) {
  const snapshot = readEngineSnapshot(store);
  return {
    baseRevision: snapshot.revision,
    file: snapshot.engine.files.find(file => file.id === fileId) || null,
    questions: snapshot.engine.questions.filter(question => question.sourceFileId === fileId && !question.generated && !question.excluded),
  };
}

async function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`参数错误：${error.message}\n`); usage(2); return; }
  if (!options) return;
  if (!existsSync(geometryHelper)) throw new Error(`缺少页面坐标辅助脚本：${geometryHelper}`);
  const store = new EngineStore(options.dataDir);
  const tempDir = await mkdtemp(join(tmpdir(), "physics-page-backfill-"));
  const report = {
    toolVersion,
    mode: options.apply ? "apply" : "dry-run",
    startedAt: now(),
    options: { ...options, dataDir: undefined, python: undefined },
    files: [],
    commits: [],
    skipped: [],
    errors: [],
  };
  try {
    const engine = readEngineSnapshot(store).engine;
    const questionsBySource = new Map();
    for (const question of engine.questions || []) {
      if (question.generated || question.excluded || !question.sourceFileId) continue;
      if (!questionsBySource.has(question.sourceFileId)) questionsBySource.set(question.sourceFileId, []);
      questionsBySource.get(question.sourceFileId).push(question);
    }
    const candidates = (engine.files || [])
      .filter(file => questionsBySource.has(file.id))
      .filter(file => !options.fileId || file.id === options.fileId)
      .filter(file => !options.layer || file.sourceLayer === options.layer)
      .filter(file => file.originalAsset?.mimeType === "application/pdf")
      .sort((left, right) => String(left.sourceLayer).localeCompare(String(right.sourceLayer)) || Number(left.year || 0) - Number(right.year || 0) || String(left.fileName).localeCompare(String(right.fileName), "zh-CN"));
    let pageBudget = { remaining: options.maxPages };
    let cropBudget = { remaining: options.maxCrops };
    for (const file of candidates) {
      if (report.files.length >= options.maxFiles || pageBudget.remaining <= 0) break;
      try {
        // The startup snapshot only enumerates work. Fetch each file and its
        // questions again immediately before planning, with their own version.
        const input = readSourceFileSnapshot(store, file.id);
        if (!input.file || !input.questions.length || input.file.originalAsset?.mimeType !== "application/pdf" || (options.layer && input.file.sourceLayer !== options.layer)) {
          report.skipped.push({ fileId: file.id, fileName: file.fileName, reason: "source_changed_or_no_longer_eligible" });
          continue;
        }
        const plan = await planFile({ ...input, options, tempDir, pageBudget, cropBudget });
        report.files.push(plan.summary);
        if (options.verbose) process.stdout.write(`${options.apply ? "回填" : "预演"} ${file.fileName}：${JSON.stringify(plan.summary)}\n`);
        if (options.apply && plan.summary.fileChanged) report.commits.push({ fileId: file.id, ...commitFile(store, plan) });
      } catch (error) {
        report.errors.push({ fileId: file.id, fileName: file.fileName, code: error.code || "backfill_failed", error: error.message });
        process.stderr.write(`跳过 ${file.fileName}：${error.message}\n`);
      }
    }
    const considered = new Set([...report.files, ...report.skipped, ...report.errors].map(item => item.fileId));
    for (const file of candidates) if (!considered.has(file.id)) report.skipped.push({ fileId: file.id, fileName: file.fileName, reason: pageBudget.remaining <= 0 ? "page_budget" : "file_budget" });
    report.finishedAt = now();
    report.remaining = { pageBudget: pageBudget.remaining, cropBudget: cropBudget.remaining, candidates: candidates.length };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.errors.length) process.exitCode = 1;
  } finally {
    store.close();
    await rm(tempDir, { recursive: true, force: true });
  }
}

export { candidateForQuestion, questionNeedle, geometryStarts, questionRegions, preCommitCropGuard, cropForAnchor, questionPages, terminalBoundary, qualifyPageFooterBoundaries, recoverImageOnlyContinuations, repairSourceSpanGaps, readSourceFileSnapshot, planFile, commitFile, writeImmutableJpeg, cropAssetIdentityValid };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { process.stderr.write(`${error.stack || error.message}\n`); process.exitCode = 1; });
}
