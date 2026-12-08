import {AppError} from './store.mjs';
import {hasPrivateContent, validateFacts, withoutLessonNumber} from './production-feedback.mjs';
import {ANIME_SCENE_KINDS, ANIME_STYLES, DIAGRAM_KINDS, IMAGE_LAYOUT_VERSION, LESSON_TYPES, PROMPT_VERSION} from './lesson-prompts.mjs';

const PLACEHOLDERS = /待(?:补充|核实|核对|确认|确定|复核)|未(?:核实|确认)|讲次待|年级待|可验证结论\s*[:：]?|\[姓名\]|\[联系方式\]/u;
const HYPE_HOOKS = /家长必看|中考必考|必考题|\d{1,3}%.*(?:都会错|会错|失分)|轻松提分|稳提分|保提分|迅速提分|提分秘籍|逆袭|学霸秘籍|全网都错|押中|报名优惠|限时招生/u;
const PERSONAL_LINE = /(?:同学|家长).{0,12}(?:姓名|叫作|住在|联系方式|手机号|微信号|考了|得了|没来|缺席)|(?:同学|老师|家长)(?:请|你|你好|您好|在吗)|(?:姓名|学号|学生编号|身份证|电话|微信号|家庭住址|家住|来自.{0,8}学校|班主任|考了\s*\d+|得了\s*\d+|提分|成绩排名|这次考得|作答记录|一对一反馈)/u;
const MASTERY_GUESS = /(?:学生|孩子们|全班|大部分孩子|多数学生).{0,10}(?:都已|都能|都掌握|已经掌握|掌握得|表现很好|听懂了|学会了|提分)/u;
const ASR_RESIDUALS = /等作用点|等中线|做提时|金属波|懂了没|瞎想|乱七八糟|明镜与点点|请不吝点赞/u;
const NORMALIZE = value => String(value ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');

const EQUAL_RISE = /(?:温升|温度变化(?:量)?|升高的温度)[^。\n]{0,9}(?:相同|相等|一样)|(?:相同|相等|一样)(?:的)?(?:温升|温度变化(?:量)?|升高的温度)/u;
const EQUAL_INITIAL = /(?:初温|初始温度|起始温度)[^。\n]{0,8}(?:相同|相等|一样)/u;
const EQUAL_FINAL = /(?:末温|最终温度)[^。\n]{0,8}(?:相同|相等|一样)|达到相同的?温度/u;
const SPECIFIC_HEAT_RATIO = /(?:比热容|c\s*水)[^。！？\n]{0,20}(?:两倍|二倍|2\s*(?:倍|[:：∶]|c\s*油))/iu;
const SHORTCUTS = /(?:Q|吸热量|吸收热量)\s*(?:相同|一样|相等)[^。！？\n]{0,20}(?:比|看)\s*(?:Δ\s*[Tt]|温升|温度变化)|(?:Δ\s*[Tt]|温升|温度变化)\s*(?:相同|一样|相等)[^。！？\n]{0,20}(?:比|看)\s*(?:Q|吸热量|吸收热量)/iu;
const MASS_CONDITION = /等质量|同质量|质量(?:也|要|须|必须|均|应)?(?:相同|相等|一样)|质量|c\s*=\s*Q\s*[/÷]\s*\(?m/iu;

export const formatError = (detail = '') =>
  new AppError('DeepSeek 返回的课堂分析或成品格式不完整' + (detail ? '（' + detail + '）' : '') + '，请重试分析。', 502, {code: 'deepseek_invalid'});

export function cleanTextField(value, {min = 1, max = 120, names = [], allowHype = false, field = ''} = {}) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const cleaned = withoutLessonNumber(raw).replace(/\s+/gu, ' ').trim();
  if (cleaned.length < min || cleaned.length > max) throw formatError(field || '字段长度不符');
  if (PLACEHOLDERS.test(cleaned)) throw formatError((field || '文本') + '含占位词');
  if (ASR_RESIDUALS.test(cleaned)) throw new AppError('文案或要点残留转写口误词，需要重新整理。', 502, {code: 'deepseek_verbatim'});
  if (!allowHype && HYPE_HOOKS.test(cleaned)) throw new AppError('文案含无依据营销套话，已拦截重修。', 502, {code: 'deepseek_hype'});
  const stripped = cleaned.replace(/^(?:各位)?家长(?:你们)?(?:好|您好)[，！。\s]*/u, '');
  if (hasPrivateContent(cleaned, names) || PERSONAL_LINE.test(stripped) || MASTERY_GUESS.test(cleaned)) {
    throw formatError((field || '文本') + '含隐私或无证据学情推测');
  }
  return cleaned;
}

export function cleanMultilineText(value, {min = 1, max = 440, names = [], field = ''} = {}) {
  const raw = typeof value === 'string' ? value.replace(/\r/g, '').trim() : '';
  const paragraphs = raw
    .split(/\n{2,}/)
    .map(block => block.split('\n').map(line => withoutLessonNumber(line).replace(/\s+/gu, ' ').trim()).filter(Boolean).join('\n'))
    .filter(Boolean);
  const cleaned = paragraphs.join('\n\n');
  if (cleaned.length < min || cleaned.length > max) throw formatError(field || '正文长度不符');
  if (PLACEHOLDERS.test(cleaned)) throw formatError((field || '正文') + '含占位词');
  if (ASR_RESIDUALS.test(cleaned)) throw new AppError('文案残留转写口误词，需要重新整理。', 502, {code: 'deepseek_verbatim'});
  if (HYPE_HOOKS.test(cleaned)) throw new AppError('文案含无依据营销套话，已拦截重修。', 502, {code: 'deepseek_hype'});
  const stripped = cleaned.replace(/^(?:各位)?家长(?:你们)?(?:好|您好)[，！。\s]*/u, '');
  if (hasPrivateContent(cleaned, names) || PERSONAL_LINE.test(stripped) || MASTERY_GUESS.test(cleaned)) {
    throw formatError((field || '正文') + '含隐私或无证据学情推测');
  }
  return cleaned;
}

const BASE_FORMULA_RE = /[A-Za-zηρΔΦΩ][A-Za-z0-9\p{Script=Han}²³₀-₉_]{0,4}\s*=\s*(?=[A-Za-zηρΔΦΩ(（])(?:[^\s，。！？；;\n]{2,}|[A-Za-z0-9\p{Script=Han}()（）²³₀-₉ηρΔΦΩ]+\s*[/÷×*·+-]\s*[A-Za-z0-9\p{Script=Han}()（）²³₀-₉ηρΔΦΩ]+)/u;

export function validateMomentsStyle(text, {requireFormula = false} = {}) {
  const normalized = String(text || '')
    .replace(/#([^#\s\n]{2,16})#/gu, '#$1')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  if (/\*\*|^#{1,6}\s|^\s*[-*]\s+/mu.test(normalized)) {
    throw new AppError('朋友圈文案包含 Markdown 排版符号，需要改为微信纯文本格式。', 502, {code: 'deepseek_moments_style'});
  }
  if (normalized.length < 65 || normalized.length > 210) {
    throw new AppError('朋友圈文案偏长或过短，需控制在微信短版 95-155 字。', 502, {code: 'deepseek_moments_style'});
  }
  if (normalized.split(/\n{2,}/u).filter(Boolean).length < 3) {
    throw new AppError('朋友圈文案缺少短行分段，需用空行分成 3-4 段。', 502, {code: 'deepseek_moments_style'});
  }
  const emojiCount = (normalized.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (emojiCount < 1 || emojiCount > 6) {
    throw new AppError('朋友圈文案表情数量不合适，需点缀 2-4 个自然 emoji。', 502, {code: 'deepseek_moments_style'});
  }
  if (!/#[\p{Script=Han}A-Za-z0-9_]{2,16}/u.test(normalized)) {
    throw new AppError('朋友圈文案缺少微信单井号话题标签。', 502, {code: 'deepseek_moments_style'});
  }
  if (requireFormula && !BASE_FORMULA_RE.test(normalized)) {
    throw new AppError('本课涉及公式计算，朋友圈文案须保留至少 1 个核心基础公式（如 p=F/S、η=W有/Q放）。', 502, {code: 'deepseek_moments_style'});
  }
  return normalized;
}

const TITLE_ANCHOR_RE = /(?:长沙|雅礼|长郡|麓山|南雅|附中|一中|初[一二三]|[七八九]年级|月考|期中|期末|中考|压轴|高频|物理|电功率|热机|压强|浮力|电路|欧姆|比热容|孩子|家长|公式)/u;
const TITLE_HOOK_RE = /(?:[？?！!]|通解|1\s*招|一招|[23]\s*步|两步|三步|秒懂|秒杀|全拿下|稳拿|丢分|老错|老丢分|大坑|踩坑|别再|凭啥|为啥|就差|转给孩子|吃透|搞定|看懂)/u;
const ARCHIVE_TITLE_RE = /(?:第\s*\d+\s*题\s*[|｜]|^\S{2,12}[：:]\s*\d+(?:\.\d+)?[A-Za-zΩ℃]+(?:和|与)\d+(?:\.\d+)?[A-Za-zΩ℃]+怎么来)/u;

export function alignAnimeSceneKind(text, fallbackKind = 'general_eureka') {
  const mappedDiagram = {
    circuit_power: 'circuit_power',
    circuit_short: 'circuit_switch',
    circuit_series_parallel: 'circuit_switch',
    electroscope_charge: 'electroscope_charge',
    heat_engine: 'heat_engine',
    heat_specific: 'heat_specific',
    force_pressure: 'force_pressure',
    buoyancy_liquid: 'buoyancy_liquid',
    optics_reflect: 'optics_reflect',
    steps_flow: 'general_eureka'
  }[fallbackKind];
  if (mappedDiagram && ANIME_SCENE_KINDS.includes(mappedDiagram) && mappedDiagram !== 'general_eureka') {
    return mappedDiagram;
  }
  const s = String(text || '');
  if (/(额定功率|实际功率|铭牌|灯泡亮暗|220V|100W)/iu.test(s)) return 'circuit_power';
  if (/(验电器|摩擦起电|电子转移|带什么电|玻璃棒|丝绸|毛皮)/u.test(s)) return 'electroscope_charge';
  if (/(开关|滑片|滑动变阻器|串联|并联|短路|电路)/u.test(s)) return 'circuit_switch';
  if (/(热机|四冲程|热机效率|燃料热值|Q放|W有)/u.test(s)) return 'heat_engine';
  if (/(比热容|温升|吸热|水和油|温度变化量)/u.test(s)) return 'heat_specific';
  if (/(固体压强|受力面积|水平桌面|容器对桌面|总重)/u.test(s)) return 'force_pressure';
  if (/(浮力|漂浮|沉底|排开液|阿基米德|液面|液体压强)/u.test(s)) return 'buoyancy_liquid';
  if (/(光学|反射|折射|平面镜|凸透镜)/u.test(s)) return 'optics_reflect';
  return ANIME_SCENE_KINDS.includes(fallbackKind) ? fallbackKind : 'general_eureka';
}

export function pickAnimeStyle(rawStyle, seedText = '') {
  const clean = typeof rawStyle === 'string' ? rawStyle.trim() : '';
  if (ANIME_STYLES.includes(clean)) return clean;
  let acc = 0;
  for (const ch of String(seedText || 'physics')) {
    acc = (acc * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return ANIME_STYLES[acc % ANIME_STYLES.length];
}

export function validateTrafficTitles(rawTitles, names = []) {
  if (!Array.isArray(rawTitles) || rawTitles.length < 2 || rawTitles.length > 3) {
    throw new AppError('流量标题数量不足，需要 3 条不同切角的网感标题。', 502, {code: 'deepseek_title_style'});
  }
  const results = [];
  for (const item of rawTitles) {
    const pre = cleanTextField(item, {min: 2, max: 60, names, field: 'trafficTitle'});
    if (pre.length < 14 || pre.length > 28) {
      throw new AppError('流量标题字数须控制在 15-26 字之间。', 502, {code: 'deepseek_title_style'});
    }
    if (ARCHIVE_TITLE_RE.test(pre)) {
      throw new AppError('流量标题不能写成档案编号或孤立数字题干，须改为人群痛点+通解表达。', 502, {code: 'deepseek_title_style'});
    }
    if (!TITLE_ANCHOR_RE.test(pre) || !TITLE_HOOK_RE.test(pre)) {
      throw new AppError('流量标题缺少人群/考卷锚点或冲突通解钩子。', 502, {code: 'deepseek_title_style'});
    }
    results.push(pre);
  }
  return results;
}

export function alignDiagramKind(text, fallbackKind = 'steps_flow') {
  const s = String(text || '');
  const base = DIAGRAM_KINDS.includes(fallbackKind) ? fallbackKind : 'steps_flow';
  if (/(验电器|摩擦起电|电子转移|带什么电|丝绸|玻璃棒|毛皮)/.test(s) && !/(局部短路|电源短路|用电器被短路|串并联|串联|并联)/.test(s)) {
    return 'electroscope_charge';
  }
  if (/(局部短路|电源短路|被短路|短路)/.test(s) && !/验电器/.test(s)) {
    return 'circuit_short';
  }
  if (/(串联|并联)/.test(s) && !/(短路|验电器)/.test(s)) {
    return 'circuit_series_parallel';
  }
  if (/(额定功率|实际功率|铭牌)/.test(s)) {
    return 'circuit_power';
  }
  if (/(比热容|温升|吸热|温度变化量)/.test(s) && !/(热机|冲程)/.test(s)) {
    return 'heat_specific';
  }
  if (/(固体压强|受力面积|总重)/.test(s) && !/(漂浮|沉底|浮力|阿基米德)/.test(s)) {
    return 'force_pressure';
  }
  if (/(浮力|漂浮|沉底|排开液|阿基米德|液面|水深|液体压强)/.test(s)) {
    return 'buoyancy_liquid';
  }
  if (/(热机|四冲程|热机效率|燃料热值|总放热|有用功|Q放|W有)/.test(s)) {
    return 'heat_engine';
  }
  if (/(压强)/.test(s)) {
    return 'force_pressure';
  }
  if (/(反射|折射|平面镜|凸透镜)/.test(s)) {
    return 'optics_reflect';
  }
  return base;
}

export function validSources(value, evidence, {max = 8} = {}) {
  if (!Array.isArray(value) || !value.length || value.length > max ||
      value.some(id => typeof id !== 'string' || !evidence.has(id))) {
    throw formatError('证据编号无效');
  }
  return [...new Set(value)];
}

export function checkPhysicsRules(groups) {
  for (const group of groups) {
    const value = group.filter(Boolean).join('\n');
    if (!value) continue;
    const genericIgnition = /(?:活塞方向和火花塞|做功[^。！？\n]{0,35}(?:火花塞|有火花))/u.test(value) && !/汽油机/u.test(value);
    const positiveMetalMove = /金属(?:导体|棒|箔)?中[^。\n]{0,10}正电荷(?:可以|能够|会|发生)?(?:定向)?移动/u.test(value) &&
      !/不能移动|不可移动|不移动|无法移动/u.test(value);
    if ((SHORTCUTS.test(value) && !MASS_CONDITION.test(value)) || genericIgnition || positiveMetalMove ||
        /压缩上行无火花|加热(?:水|时)[^。！？\n]{0,7}W\s*有\s*=\s*Q(?!\s*吸)/iu.test(value)) {
      throw new AppError('模型省略了物理适用条件或存在物理概念偏差。', 502, {code: 'deepseek_physics'});
    }
  }
}

function supportedWorkedExample(example, evidence) {
  if (!example) return null;
  if (!/水/u.test(example.given) || !/油/u.test(example.given) || !SPECIFIC_HEAT_RATIO.test(example.steps.join(' '))) {
    return example;
  }
  const source = example.sources.map(id => evidence.get(id).text).join('\n');
  const sufficient = val => EQUAL_RISE.test(val) || (EQUAL_INITIAL.test(val) && EQUAL_FINAL.test(val));
  return sufficient(example.given) && sufficient(source) ? example : null;
}

export function validateExtraction(raw, evidence, names = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw formatError('缺少 JSON 对象');
  const topic = cleanTextField(raw.topic, {min: 2, max: 32, names, field: 'topic'});
  const gradeHint = /^(?:[七八九]年级)?$/u.test(String(raw.gradeHint || '').trim()) ? String(raw.gradeHint || '').trim() : '';
  const lessonType = LESSON_TYPES.includes(raw.lessonType) ? raw.lessonType : 'mixedReview';

  if (!raw.coreConflict || typeof raw.coreConflict !== 'object') throw formatError('coreConflict');
  const coreConflict = {
    text: cleanTextField(raw.coreConflict.text, {min: 8, max: 85, names, field: 'coreConflict.text'}),
    sources: validSources(raw.coreConflict.sources, evidence),
    evidenceType: ['classroom_fact', 'physics_derivation', 'external_supplement'].includes(raw.coreConflict.evidenceType)
      ? raw.coreConflict.evidenceType : 'classroom_fact'
  };

  const parseCitedItems = (arr, {min, max, maxText}) => {
    if (!Array.isArray(arr) || arr.length < min || arr.length > max) throw formatError('条目数量越界');
    return arr.map(item => ({
      title: item?.title ? cleanTextField(item.title, {min: 1, max: 18, names, field: 'item.title'}) : '',
      text: cleanTextField(item?.text, {min: 6, max: maxText, names, field: 'item.text'}),
      formula: typeof item?.formula === 'string' ? item.formula.trim().slice(0, 60) : '',
      sources: validSources(item?.sources, evidence),
      evidenceType: ['classroom_fact', 'physics_derivation', 'external_supplement'].includes(item?.evidenceType)
        ? item.evidenceType : 'classroom_fact'
    }));
  };

  const knowledge = parseCitedItems(raw.knowledge, {min: 1, max: 4, maxText: 95});
  const methods = parseCitedItems(raw.methods, {min: 1, max: 4, maxText: 105});

  const rawFormulas = Array.isArray(raw.formulasAndUnits)
    ? raw.formulasAndUnits.slice(0, 4).filter(row => row?.expr).map(row => ({
      expr: cleanTextField(row.expr, {min: 2, max: 56, names, field: 'formula.expr'}),
      meaning: row.meaning ? cleanTextField(row.meaning, {min: 2, max: 60, names, field: 'formula.meaning'}) : '',
      unitNote: row.unitNote ? cleanTextField(row.unitNote, {min: 1, max: 40, names, field: 'formula.unitNote'}) : '',
      sources: validSources(row.sources, evidence)
    }))
    : [];

  const mainOutlineText = [
    topic,
    coreConflict.text,
    ...knowledge.map(k => `${k.title} ${k.text} ${k.formula}`),
    ...methods.map(m => `${m.title} ${m.text} ${m.formula}`)
  ].join('\n');
  const formulasAndUnits = rawFormulas.filter(row => {
    const combo = `${row.expr} ${row.meaning}`;
    if (/(?:ΔT|比热容|c\s*=)/iu.test(combo) && !/(?:比热容|吸热|温升|温度变化|ΔT|c\s*=)/iu.test(mainOutlineText)) return false;
    if (/(?:热机|Q放|W有|η)/iu.test(combo) && !/(?:热机|效率|燃料|有用功|η|Q放|W有)/iu.test(mainOutlineText)) return false;
    if (/(?:U额|P实|P额)/iu.test(combo) && !/(?:额定|实际功率|电功率|灯泡|P实|P额)/iu.test(mainOutlineText)) return false;
    return true;
  });

  let candidateExample = null;
  if (raw.workedExample && typeof raw.workedExample === 'object') {
    if (!Array.isArray(raw.workedExample.steps) || raw.workedExample.steps.length < 2 || raw.workedExample.steps.length > 4) {
      throw formatError('workedExample.steps');
    }
    candidateExample = {
      title: raw.workedExample.title ? cleanTextField(raw.workedExample.title, {min: 2, max: 28, names, field: 'workedExample.title'}) : '课堂例题',
      given: cleanTextField(raw.workedExample.given, {min: 6, max: 130, names, field: 'workedExample.given'}),
      ask: raw.workedExample.ask ? cleanTextField(raw.workedExample.ask, {min: 2, max: 60, names, field: 'workedExample.ask'}) : '',
      steps: raw.workedExample.steps.map(s => cleanTextField(s, {min: 4, max: 110, names, field: 'workedExample.step'})),
      conclusion: cleanTextField(raw.workedExample.conclusion, {min: 3, max: 80, names, field: 'workedExample.conclusion'}),
      sources: validSources(raw.workedExample.sources, evidence),
      evidenceType: ['classroom_fact', 'physics_derivation', 'external_supplement'].includes(raw.workedExample.evidenceType)
        ? raw.workedExample.evidenceType : 'classroom_fact'
    };
  }
  const workedExample = supportedWorkedExample(candidateExample, evidence);

  if (!Array.isArray(raw.mistakes) || raw.mistakes.length < 1 || raw.mistakes.length > 3) throw formatError('mistakes');
  const mistakes = raw.mistakes.map(item => ({
    wrong: cleanTextField(item?.wrong, {min: 4, max: 64, names, field: 'mistake.wrong'}),
    right: cleanTextField(item?.right, {min: 4, max: 72, names, field: 'mistake.right'}),
    sources: validSources(item?.sources, evidence)
  }));

  if (!raw.parentQuestion || typeof raw.parentQuestion !== 'object') throw formatError('parentQuestion');
  const parentQuestion = {
    question: cleanTextField(raw.parentQuestion.question, {min: 6, max: 80, names, field: 'parentQuestion.question'}),
    checkPoint: cleanTextField(raw.parentQuestion.checkPoint, {min: 4, max: 80, names, field: 'parentQuestion.checkPoint'}),
    sources: validSources(raw.parentQuestion.sources, evidence)
  };

  const diagramRaw = raw.diagram || {};
  const diagramKind = DIAGRAM_KINDS.includes(diagramRaw.kind) ? diagramRaw.kind : 'steps_flow';
  const diagram = {
    kind: diagramKind,
    caption: diagramRaw.caption ? cleanTextField(diagramRaw.caption, {min: 4, max: 40, names, field: 'diagram.caption'}) : topic + '核心逻辑示意',
    labels: Array.isArray(diagramRaw.labels)
      ? diagramRaw.labels.slice(0, 5).map(l => cleanTextField(l, {min: 1, max: 16, names, field: 'diagram.label'}))
      : []
  };

  const internalNotes = typeof raw.internalNotes === 'string' ? raw.internalNotes.trim().slice(0, 400) : '';

  checkPhysicsRules([
    [topic, coreConflict.text, ...knowledge.map(x => x.text), ...methods.map(x => x.text)],
    workedExample ? [workedExample.given, workedExample.ask, ...workedExample.steps, workedExample.conclusion] : []
  ]);

  const data = {
    topic, gradeHint, lessonType, coreConflict, knowledge, methods,
    formulasAndUnits, workedExample, mistakes, parentQuestion, diagram, internalNotes
  };
  const ids = [...new Set([
    ...coreConflict.sources,
    ...knowledge.flatMap(x => x.sources),
    ...methods.flatMap(x => x.sources),
    ...formulasAndUnits.flatMap(x => x.sources),
    ...(workedExample?.sources || []),
    ...mistakes.flatMap(x => x.sources),
    ...parentQuestion.sources
  ])];
  return {data, ids};
}

function extractNumbers(text) {
  return String(text || '').normalize('NFKC').match(/\d+(?:\.\d+)?/g) || [];
}

function checkConsistency({outline, deliverables, evidence}) {
  const evidenceText = [...evidence.values()].map(b => b.text).join('\n');
  const topicWords = ['欧姆定律', '比热容', '热机效率', '浮力', '固体压强', '电功率', '摩擦力', '光的反射'];
  const headlineTexts = [
    deliverables.momentsCard.headline,
    deliverables.feedbackCard.headline,
    deliverables.reviewSheet.subtitle,
    deliverables.momentsText.split('\n')[0] || '',
    deliverables.animeCover?.line1 || '',
    deliverables.animeCover?.highlightLine || '',
    ...(deliverables.trafficTitles || [])
  ].join('\n');
  const outlineCorpus = [
    outline.topic,
    outline.coreConflict?.text,
    ...(outline.knowledge || []).map(k => `${k.title || ''} ${k.text}`),
    ...(outline.methods || []).map(m => `${m.title || ''} ${m.text}`),
    evidenceText
  ].join('\n');
  for (const word of topicWords) {
    if (headlineTexts.includes(word) && !outlineCorpus.includes(word)) {
      throw new AppError('成品标题偏离本课主题（出现“' + word + '”），已拦截重试。', 502, {code: 'deepseek_consistency'});
    }
  }
  if (!outline.workedExample && deliverables.useExample) {
    throw formatError('useExample 无对应例题');
  }
  if (/水/u.test(headlineTexts + deliverables.momentsText) && /油/u.test(headlineTexts + deliverables.momentsText) &&
      SPECIFIC_HEAT_RATIO.test(deliverables.momentsText) && !outline.workedExample) {
    throw new AppError('水油例题的温升条件尚无法从录音证据核实，请重试分析。', 502, {code: 'deepseek_example'});
  }
  if (deliverables.useExample && outline.workedExample) {
    const allowedNumbers = new Set(extractNumbers([
      outline.workedExample.given,
      outline.workedExample.ask,
      ...outline.workedExample.steps,
      outline.workedExample.conclusion,
      evidenceText
    ].join(' ')));
    const usedNumbers = extractNumbers([
      ...deliverables.momentsCard.steps.map(s => s.text + ' ' + s.formula),
      deliverables.momentsCard.headline
    ].join(' '));
    const rogue = usedNumbers.filter(n => !['1', '2', '3', '5', '10'].includes(n) && !allowedNumbers.has(n));
    if (rogue.length) {
      throw new AppError('配图与例题数字不一致（出现未核实数字 ' + rogue.join('、') + '）。', 502, {code: 'deepseek_consistency'});
    }
  }
}

export function validateDeliverablesV2(raw, outline, evidence, rawPhrases, names = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw formatError('缺少成品 JSON');
  const knowledge = Array.isArray(raw.knowledge) && raw.knowledge.length >= 1 && raw.knowledge.length <= 4
    ? raw.knowledge.map(x => ({
      text: cleanTextField(x?.text, {min: 6, max: 85, names, field: 'knowledge'}),
      sources: validSources(x?.sources, evidence)
    }))
    : (() => { throw formatError('knowledge'); })();

  const methods = Array.isArray(raw.methods) && raw.methods.length >= 1 && raw.methods.length <= 4
    ? raw.methods.map(x => ({
      text: cleanTextField(x?.text, {min: 6, max: 95, names, field: 'methods'}),
      sources: validSources(x?.sources, evidence)
    }))
    : (() => { throw formatError('methods'); })();

  const mistakes = Array.isArray(raw.mistakes) && raw.mistakes.length >= 1 && raw.mistakes.length <= 3
    ? raw.mistakes.map(x => cleanTextField(x, {min: 4, max: 85, names, field: 'mistakes'}))
    : (() => { throw formatError('mistakes'); })();

  const parentQuestion = cleanTextField(raw.parentQuestion, {min: 6, max: 85, names, field: 'parentQuestion'});
  const parentText = cleanMultilineText(raw.parentText, {min: 70, max: 320, names, field: 'parentText'});
  const rawMomentsText = cleanMultilineText(raw.momentsText, {min: 65, max: 440, names, field: 'momentsText'});
  const requireFormula = (outline.formulasAndUnits?.length || 0) > 0;
  const momentsText = validateMomentsStyle(rawMomentsText, {requireFormula});
  const trafficTitles = validateTrafficTitles(raw.trafficTitles, names);
  const trafficTitle = trafficTitles[0];

  if (typeof raw.useExample !== 'boolean' || (raw.useExample && !outline.workedExample)) {
    throw formatError('useExample');
  }
  const example = raw.useExample ? outline.workedExample : null;

  const mc = raw.momentsCard || {};
  if (!Array.isArray(mc.steps) || mc.steps.length < 2 || mc.steps.length > 3) throw formatError('momentsCard.steps');
  const rawMcDiagram = typeof mc.diagramKind === 'string' && DIAGRAM_KINDS.includes(mc.diagramKind.trim())
    ? mc.diagramKind.trim()
    : (outline.diagram?.kind || 'steps_flow');
  const momentsHeadline = cleanTextField(mc.headline, {min: 6, max: 36, names, field: 'momentsCard.headline'});
  const rawHighlight = typeof mc.highlightWord === 'string' ? withoutLessonNumber(mc.highlightWord).trim() : '';
  const highlightWord = rawHighlight && momentsHeadline.includes(rawHighlight) ? rawHighlight : '';
  const momentsSubline = cleanTextField(mc.subline, {min: 6, max: 52, names, field: 'momentsCard.subline'});
  const wrongMyth = typeof mc.wrongMyth === 'string' && mc.wrongMyth.trim().length >= 4
    ? cleanTextField(mc.wrongMyth, {min: 4, max: 42, names, field: 'momentsCard.wrongMyth'})
    : '';
  const rightRule = typeof mc.rightRule === 'string' && mc.rightRule.trim().length >= 4
    ? cleanTextField(mc.rightRule, {min: 4, max: 46, names, field: 'momentsCard.rightRule'})
    : '';
  const momentsSteps = mc.steps.map(s => ({
    tag: cleanTextField(s?.tag, {min: 1, max: 12, names, field: 'momentsCard.step.tag'}),
    text: cleanTextField(s?.text, {min: 4, max: 52, names, field: 'momentsCard.step.text'}),
    formula: typeof s?.formula === 'string' ? s.formula.trim().slice(0, 48) : ''
  }));
  const momentsKicker = cleanTextField(mc.kicker || outline.topic, {min: 2, max: 16, names, field: 'momentsCard.kicker'});
  const momentsCardText = [momentsKicker, momentsHeadline, momentsSubline, wrongMyth, rightRule, ...momentsSteps.map(s => `${s.tag} ${s.text}`)].join(' ');
  const momentsDiagramKind = alignDiagramKind(momentsCardText, rawMcDiagram);
  const momentsCard = {
    kicker: momentsKicker,
    headline: momentsHeadline,
    highlightWord,
    subline: momentsSubline,
    diagramKind: momentsDiagramKind,
    wrongMyth,
    rightRule,
    steps: momentsSteps,
    mistakeTip: cleanTextField(mc.mistakeTip, {min: 6, max: 56, names, field: 'momentsCard.mistakeTip'}),
    takeaway: cleanTextField(mc.takeaway, {min: 6, max: 48, names, field: 'momentsCard.takeaway'}),
    sources: validSources(mc.sources, evidence)
  };

  const fc = raw.feedbackCard || {};
  if (!Array.isArray(fc.highlights) || fc.highlights.length < 1 || fc.highlights.length > 3) throw formatError('feedbackCard.highlights');
  const fcHeadline = cleanTextField(fc.headline, {min: 6, max: 36, names, field: 'feedbackCard.headline'});
  const fcHighlights = fc.highlights.map(h => cleanTextField(h, {min: 6, max: 60, names, field: 'feedbackCard.highlight'}));
  const fcMethodLine = cleanTextField(fc.methodLine, {min: 6, max: 68, names, field: 'feedbackCard.methodLine'});
  const rawFcDiagram = typeof fc.diagramKind === 'string' && DIAGRAM_KINDS.includes(fc.diagramKind.trim())
    ? fc.diagramKind.trim()
    : (outline.diagram?.kind || 'steps_flow');
  const fcDiagramKind = alignDiagramKind([fcHeadline, fcMethodLine, ...fcHighlights].join(' '), rawFcDiagram);
  const feedbackCard = {
    headline: fcHeadline,
    diagramKind: fcDiagramKind,
    highlights: fcHighlights,
    methodLine: fcMethodLine,
    homeAction: cleanTextField(fc.homeAction, {min: 6, max: 64, names, field: 'feedbackCard.homeAction'}),
    parentAsk: cleanTextField(fc.parentAsk || parentQuestion, {min: 6, max: 64, names, field: 'feedbackCard.parentAsk'}),
    checkPoint: cleanTextField(fc.checkPoint || outline.parentQuestion.checkPoint, {min: 4, max: 64, names, field: 'feedbackCard.checkPoint'}),
    sources: validSources(fc.sources, evidence)
  };

  const rs = raw.reviewSheet || {};
  const reviewSheet = {
    subtitle: cleanTextField(rs.subtitle || outline.coreConflict.text, {min: 6, max: 44, names, field: 'reviewSheet.subtitle'}),
    useExample: typeof rs.useExample === 'boolean' ? (rs.useExample && !!example) : !!example,
    quickCheck: cleanTextField(rs.quickCheck || parentQuestion, {min: 6, max: 64, names, field: 'reviewSheet.quickCheck'}),
    sources: validSources(rs.sources || outline.coreConflict.sources, evidence)
  };

  const ac = raw.animeCover || {};
  const animeFormulaRaw = cleanTextField(ac.formula, {min: 2, max: 28, names, field: 'animeCover.formula'});
  if (requireFormula && !BASE_FORMULA_RE.test(animeFormulaRaw)) {
    throw new AppError('本课涉及公式计算，动漫封面微卡必须保留 1 个核心基础公式。', 502, {code: 'deepseek_cover_style'});
  }
  const animeLine1 = cleanTextField(ac.line1, {min: 4, max: 16, names, field: 'animeCover.line1'});
  const animeHighlight = cleanTextField(ac.highlightLine, {min: 3, max: 14, names, field: 'animeCover.highlightLine'});
  const animeSceneRaw = typeof ac.sceneKind === 'string' && ANIME_SCENE_KINDS.includes(ac.sceneKind.trim())
    ? ac.sceneKind.trim()
    : 'general_eureka';
  const animeCover = {
    badge: cleanTextField(ac.badge, {min: 3, max: 18, names, field: 'animeCover.badge'}),
    line1: animeLine1,
    highlightLine: animeHighlight,
    bubble: cleanTextField(ac.bubble, {min: 5, max: 28, names, field: 'animeCover.bubble'}),
    wrongShort: cleanTextField(ac.wrongShort, {min: 4, max: 26, names, field: 'animeCover.wrongShort'}),
    rightShort: cleanTextField(ac.rightShort, {min: 4, max: 28, names, field: 'animeCover.rightShort'}),
    formula: animeFormulaRaw,
    formulaResult: cleanTextField(ac.formulaResult, {min: 3, max: 26, names, field: 'animeCover.formulaResult'}),
    footer: cleanTextField(ac.footer, {min: 4, max: 26, names, field: 'animeCover.footer'}),
    sceneKind: alignAnimeSceneKind([animeLine1, animeHighlight, animeFormulaRaw].join(' '), momentsDiagramKind !== 'steps_flow' ? momentsDiagramKind : animeSceneRaw),
    style: pickAnimeStyle(ac.style, outline.topic + animeLine1),
    sources: validSources(ac.sources || momentsCard.sources, evidence)
  };

  checkPhysicsRules([
    [...knowledge.map(x => x.text), ...methods.map(x => x.text), ...mistakes],
    [parentText],
    [momentsText],
    [momentsCard.headline, momentsCard.subline, ...momentsCard.steps.map(s => s.text), momentsCard.mistakeTip],
    [feedbackCard.headline, ...feedbackCard.highlights, feedbackCard.methodLine],
    [animeCover.line1, animeCover.highlightLine, animeCover.bubble, animeCover.wrongShort, animeCover.rightShort, animeCover.formula, animeCover.formulaResult]
  ]);

  const allStrings = [
    ...knowledge.map(x => x.text),
    ...methods.map(x => x.text),
    ...mistakes,
    parentQuestion,
    parentText,
    momentsText,
    momentsCard.headline,
    momentsCard.subline,
    ...momentsCard.steps.map(s => s.text),
    momentsCard.mistakeTip,
    feedbackCard.headline,
    ...feedbackCard.highlights,
    feedbackCard.methodLine
  ];

  // Check anti-verbatim copy
  const normalized = allStrings.map(NORMALIZE);
  let copied = 0;
  for (const phrase of rawPhrases) {
    if (normalized.some(item => item.includes(phrase))) copied++;
    if (copied >= 2) {
      throw new AppError('模型沿用了多条转写原句，未保存新成品，请重试分析。', 502, {code: 'deepseek_verbatim'});
    }
  }

  checkConsistency({
    outline,
    deliverables: {useExample: raw.useExample, momentsText, parentText, trafficTitles, animeCover, momentsCard, feedbackCard, reviewSheet},
    evidence
  });

  // Legacy-compatible facts object (shared single source of truth)
  const facts = validateFacts({
    topic: outline.topic,
    hook: momentsCard.headline,
    templateKind: outline.lessonType === 'circuit' ? 'mixedReview' : outline.lessonType,
    knowledge: knowledge.map(x => x.text),
    methods: methods.map(x => x.text),
    mistakes,
    condition: example ? example.given + (example.ask ? ' 求：' + example.ask : '') : '',
    steps: example ? [...example.steps, example.conclusion] : [],
    parent: parentQuestion,
    reviewQuestions: [reviewSheet.quickCheck],
    answerKey: []
  });

  // Rich structured payload for the 3 HTML/SVG cards
  const lessonData = {
    promptVersion: PROMPT_VERSION,
    imageLayoutVersion: IMAGE_LAYOUT_VERSION,
    topic: outline.topic,
    grade: outline.gradeHint || '',
    lessonType: outline.lessonType,
    coreConflict: outline.coreConflict.text,
    formulasAndUnits: outline.formulasAndUnits,
    workedExample: example,
    mistakesDetailed: outline.mistakes,
    diagram: outline.diagram,
    trafficTitle,
    trafficTitles,
    animeCover,
    momentsCard,
    feedbackCard,
    reviewSheet
  };

  // Legacy poster adapter for compatibility
  const poster = {
    hook: feedbackCard.headline,
    knowledge: feedbackCard.highlights.slice(0, 2),
    methods: [feedbackCard.methodLine, feedbackCard.homeAction].filter(Boolean).slice(0, 2),
    sources: feedbackCard.sources
  };

  const ids = [...new Set([
    ...knowledge.flatMap(x => x.sources),
    ...methods.flatMap(x => x.sources),
    ...(example?.sources || []),
    ...momentsCard.sources,
    ...feedbackCard.sources,
    ...reviewSheet.sources
  ])];
  const ranges = ids
    .map(id => evidence.get(id))
    .filter(Boolean)
    .sort((a, b) => a.start - b.start)
    .map(({start, end}) => ({start, end}));

  return {
    facts,
    lessonData,
    parentText,
    momentsText,
    trafficTitle,
    trafficTitles,
    poster,
    ranges,
    promptVersion: PROMPT_VERSION,
    imageLayoutVersion: IMAGE_LAYOUT_VERSION
  };
}
