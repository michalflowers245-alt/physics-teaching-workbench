import assert from 'node:assert/strict';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {DeepSeekLesson} from '../server/deepseek-lesson.mjs';
import {createImageRenderer} from '../server/production-feedback.mjs';
import {makeKnowledgeCards, planKnowledgeWindows} from '../server/video-knowledge-cards.mjs';
import {
  VIDEO_CARD_RULE_VERSION,
  VIDEO_DIAGRAM_KINDS,
  alignVideoDiagramKind,
  extractCleanSymbolicFormula,
  validateVideoKnowledgeCards
} from '../server/video-knowledge-rules.mjs';

const completion = data => Response.json({
  model: 'deepseek-flash',
  choices: [{finish_reason: 'stop', message: {content: JSON.stringify(data)}}],
  usage: {total_tokens: 88}
});

test('alignVideoDiagramKind 准确区分 12 类物理图示并保持时间窗语音优先', () => {
  const cases = [
    ['物块沉底后占据底面积，水深用剩余截面积计算', {title: '浮力综合'}, 'bottom_pressure'],
    ['液体压强只看液体密度和从自由液面到该点的深度', {title: '压强复习'}, 'liquid_pressure'],
    ['木块漂浮在水面上，浮力等于物体重力', {title: '浮力'}, 'buoyancy'],
    ['验电器A带正电，金属棒连接后自由电子从B移向A', {title: '电路'}, 'electroscope_charge'],
    ['开关一闭合就把L1局部短路了，电流全走空导线', {title: '电学'}, 'circuit_short'],
    ['这两盏灯串联在同一条路径上，电流相等互相影响', {title: '电路'}, 'circuit_series_parallel'],
    ['灯泡铭牌给出额定电压和额定功率，先求不变电阻再算实际功率', {title: '电学'}, 'circuit_power'],
    ['汽油机做功冲程中，热机效率等于有用机械功除以燃料完全燃烧放热', {title: '内能与热机'}, 'heat_engine'],
    ['用相同热源给等质量的水和油加热，比较温升判断比热容', {title: '内能与比热容'}, 'heat_specific'],
    ['作图时先画垂直于镜面的虚线法线，再让反射角等于入射角', {title: '光学'}, 'optics'],
    ['物体在水平桌面上受力平衡，摩擦力与拉力大小相等', {title: '力学'}, 'force'],
    ['这道题我们先圈出已知条件，再确定研究对象和单位', {title: '考前审题'}, 'method']
  ];
  assert.equal(VIDEO_DIAGRAM_KINDS.length, 12);
  for (const [text, clip, expected] of cases) {
    assert.equal(alignVideoDiagramKind({text, cues: [{id: 'C001', text}]}, clip), expected);
  }
  assert.equal(
    alignVideoDiagramKind({text: '热机效率要分清有用功和燃料放热', cues: []}, {title: '比热容复习'}, 'heat_specific'),
    'heat_engine'
  );
});

test('validateVideoKnowledgeCards 允许元件角标并拦截编造数值、口水公式与隐私', () => {
  const windows = [
    {
      id: 'W01',
      start: 0,
      end: 55,
      text: '开关闭合后导线直接接在L1两端，L1被局部短路不亮，L2仍接入通路正常发光',
      cues: [{id: 'C001', start: 0, end: 55, text: '开关闭合后导线直接接在L1两端，L1被局部短路不亮，L2仍接入通路正常发光'}]
    }
  ];
  const clip = {title: '局部短路判断'};

  const valid = validateVideoKnowledgeCards({
    cards: [{
      id: 'W01',
      title: '局部短路怎么一眼看穿',
      subtitle: '空导线把用电器两端直接连起来，电流走捷径',
      diagram: 'circuit_short',
      formula: '',
      knowledge: ['局部短路：导线直接并接在L1两端时，电流绕开L1。', '串联影响：L1被短接熄灭后，通路中的L2会更亮。'],
      steps: ['画电流路：从电源正极出发沿导线找闭环。', '查空导线：若L1两端被导线直连，标为不亮。', '看余下灯：确认L2仍构成完整通路并回到负极。'],
      reminder: '局部短路只短接单个用电器，切忌电源两极直接相连。',
      sources: ['C001']
    }]
  }, windows, clip, ['张三同学']);

  assert.equal(valid[0].diagram, 'circuit_short');
  assert.equal(valid[0].category, '电路短路识别');
  assert.equal(valid[0].ruleVersion, VIDEO_CARD_RULE_VERSION);

  assert.throws(
    () => validateVideoKnowledgeCards({
      cards: [{
        ...valid[0],
        steps: ['画电流路：测得此时电路电流为 2.5A 电源烧毁。', '看余下灯：确认L2仍构成完整通路并回到负极。']
      }]
    }, windows, clip),
    err => err.extra?.code === 'deepseek_numbers'
  );

  assert.throws(
    () => validateVideoKnowledgeCards({
      cards: [{...valid[0], formula: '我们大家先算一下公式等于多少'}]
    }, windows, clip),
    err => err.extra?.code === 'deepseek_formula'
  );

  assert.throws(
    () => validateVideoKnowledgeCards({
      cards: [{...valid[0], reminder: '张三同学注意看清L1有没有被导线短路。'}]
    }, windows, clip, ['张三同学']),
    /隐私/
  );
});

test('DeepSeekLesson.videoKnowledgeCards 支持纠偏重修且本地回退不带口水公式', async t => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'physics-vk-ai-')));
  t.after(() => rm(tmp, {recursive: true, force: true}));

  let calls = 0;
  const ai = new DeepSeekLesson({
    keyPath: join(tmp, 'key'),
    envKey: 'sk-test-video-knowledge-key-123456',
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return completion({
          cards: [{
            id: 'W01',
            title: '沉底后算水深',
            subtitle: '先减去物块所占的底面积',
            diagram: 'bottom_pressure',
            formula: '我们代入公式算一下这个水深吧',
            knowledge: ['沉底规律：物块沉底后只能由剩余底面积承托水的体积。'],
            steps: ['算面积：容器底面积减去物块底面积。', '求压强：算出水深后代入液体压强公式。'],
            reminder: '不能直接拿假设漂浮的水深来算压强。',
            sources: ['C001']
          }]
        });
      }
      return completion({
        cards: [{
          id: 'W01',
          title: '沉底后算水深',
          subtitle: '先减去物块所占的底面积',
          diagram: 'bottom_pressure',
          formula: 'h = V水 ÷ (S容 − S物)，p = ρ液gh',
          knowledge: ['沉底规律：物块沉底后只能由剩余底面积承托水的体积。'],
          steps: ['算面积：容器底面积减去物块底面积。', '求压强：算出水深后代入液体压强公式。'],
          reminder: '不能直接拿假设漂浮的水深来算压强。',
          sources: ['C001']
        }]
      });
    }
  });

  const cues = [
    {start: 0, end: 35, text: '好吗，好吗，好吗，B沉底之后，有效截面积等于容器底面积减去物块底面积，再代入公式求液体压强。'}
  ];
  const clip = {start: 0, end: 35, title: '液面压强与沉底分析'};
  const windows = planKnowledgeWindows(clip, cues);
  const res = await makeKnowledgeCards({lessonAI: ai, windows, clip, meta: {grade: '九年级'}, studentNames: ['李四']});

  assert.equal(calls, 2);
  assert.equal(res.ruleVersion, VIDEO_CARD_RULE_VERSION);
  assert.equal(res.cards[0].formula, 'h = V水 ÷ (S容 − S物)，p = ρ液gh');

  // Offline / no-key fallback must not leak raw transcript chatter into formula.
  const offlineAi = new DeepSeekLesson({keyPath: join(tmp, 'missing-key'), fetchImpl: async () => { throw new Error('offline'); }});
  const fbCues = [{start: 0, end: 30, text: '同学们来看这个公式我们怎么代入，因为开关把灯泡局部短路了。'}];
  const fbWindows = planKnowledgeWindows({start: 0, end: 30, title: '电路短路'}, fbCues);
  const fb = await makeKnowledgeCards({lessonAI: offlineAi, windows: fbWindows, clip: {start: 0, end: 30, title: '电路短路'}, meta: {}});
  assert.equal(fb.cards[0].formula, '');
  assert.equal(extractCleanSymbolicFormula('同学们来看这个公式怎么代入'), '');
});

test('HTML/SVG 渲染器为代表性图型生成准确 832x1664 PNG 且无溢出', async t => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'physics-vk-png-')));
  t.after(() => rm(tmp, {recursive: true, force: true}));

  const python = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'bin', 'python3');
  const generate = createImageRenderer(resolve('.'), python);

  const samples = [
    {
      name: 'bottom.png',
      diagram: 'bottom_pressure',
      category: '液面与沉底压强',
      diagramTitle: '沉底有效截面积示意',
      title: 'B沉底后重算水深与压强',
      subtitle: '物块占底，水只能走剩余截面积',
      formula: 'h = V水 ÷ (S容 − S物)，p = ρ液gh',
      knowledge: ['沉底占底：物块触底后占据部分底面，水的有效截面须扣掉物块底面积。'],
      steps: ['判状态：对比所需浸入深度与水深确认沉底。', '算水深：用水的总体积除以剩余有效面积。', '求压强：水深换算为米后再代入液体压强公式。'],
      reminder: '别拿假设漂浮的浅水深算压强，沉底先扣物块底面积。'
    },
    {
      name: 'short.png',
      diagram: 'circuit_short',
      category: '电路短路识别',
      diagramTitle: '局部短路电流路径',
      title: '局部短路怎么一眼看穿',
      subtitle: '空导线直连用电器两端，电流走捷径',
      formula: '',
      knowledge: ['局部短路：导线直接并接在L1两端时，L1被短接无电流通过。', '亮度变化：电路总电阻变小，正常通路中的L2更亮。'],
      steps: ['找路径：从电源正极出发沿导线追踪闭合回路。', '查捷径：遇到分叉先看有没有无阻空导线绕过L1。'],
      reminder: '局部短路不同于电源短路，只有电源两极直连才会烧坏电源。'
    },
    {
      name: 'method.png',
      diagram: 'method',
      category: '物理拆题笔记',
      diagramTitle: '课堂解题思维三步',
      title: '综合题先理条件再动笔',
      subtitle: '拆开已知、规律与单位三步防丢分',
      formula: '',
      knowledge: ['先定对象：圈出题干中的研究对象与状态变化节点。'],
      steps: ['列已知：分清不同阶段的已知物理量。', '查单位：统一为国际单位后再做最后比较。'],
      reminder: '题干换状态后必须重看前提条件，不能沿用上一问数值。'
    }
  ];

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    const out = join(tmp, sample.name);
    await generate({
      kind: 'video-knowledge',
      width: 832,
      height: 1664,
      index: i + 1,
      total: samples.length,
      ...sample
    }, out);
    const bytes = await readFile(out);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), 832);
    assert.equal(bytes.readUInt32BE(20), 1664);
  }
});
