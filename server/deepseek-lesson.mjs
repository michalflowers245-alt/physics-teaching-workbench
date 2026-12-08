import {constants} from 'node:fs';
import {mkdir, mkdtemp, open, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {AppError} from './store.mjs';
import {hasPrivateContent} from './production-feedback.mjs';
import {
  IMAGE_LAYOUT_VERSION,
  PROMPT_VERSION,
  buildDeliverablesMessages,
  buildExtractionMessages,
  buildTranscriptEvidence
} from './lesson-prompts.mjs';
import {formatError, validateDeliverablesV2, validateExtraction} from './lesson-validator.mjs';
import {
  VIDEO_CARD_RULE_VERSION,
  buildVideoKnowledgeMessages,
  validateVideoKnowledgeCards
} from './video-knowledge-rules.mjs';

const endpoint = 'https://api.deepseek.com/chat/completions';
const model = 'deepseek-flash';
const keyFormat = /^[\x21-\x7e]{16,256}$/;
const missingKey = () => new AppError('请先在「AI 配置」连接课堂反馈的 DeepSeek API。', 503, {code: 'deepseek_not_configured'});

function upstreamError(status) {
  if (status === 401 || status === 403) return new AppError('DeepSeek 未接受此密钥，请检查 API Key。', 422, {code: 'deepseek_key'});
  if (status === 402) return new AppError('DeepSeek 账户余额不足，请检查 API 账户。', 422, {code: 'deepseek_balance'});
  if (status === 429) return new AppError('DeepSeek 请求频率受限，请稍后重试。', 429, {code: 'deepseek_rate'});
  return new AppError('DeepSeek 暂未完成请求，请稍后重试。', 502, {code: 'deepseek_upstream'});
}

export class DeepSeekLesson {
  constructor({keyPath, envKey, fetchImpl = fetch}) {
    this.keyPath = keyPath;
    this.envKey = keyFormat.test(envKey || '') ? envKey : '';
    this.fetch = fetchImpl;
  }

  async key() {
    if (this.envKey) return this.envKey;
    const file = await open(this.keyPath, constants.O_RDONLY | constants.O_NOFOLLOW).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!file) return '';
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > 256 || (info.mode & 0o077) !== 0) {
        throw new AppError('DeepSeek 密钥文件权限不正确，请在 AI 配置重新保存。', 500);
      }
      const value = (await file.readFile('utf8')).trim();
      return keyFormat.test(value) ? value : '';
    } finally {
      await file.close();
    }
  }

  async status() {
    return {
      configured: !!(await this.key()),
      model,
      managedByEnvironment: !!this.envKey,
      promptVersion: PROMPT_VERSION,
      imageLayoutVersion: IMAGE_LAYOUT_VERSION,
      videoCardRuleVersion: VIDEO_CARD_RULE_VERSION
    };
  }

  async videoKnowledgeCards({windows, clip, meta, studentNames = []}) {
    const key = await this.key();
    if (!key) return null;
    const result = await this.validatedRequest(
      key,
      buildVideoKnowledgeMessages({windows, clip, meta}),
      {limit: 3200, timeout: 150000, thinking: false},
      data => validateVideoKnowledgeCards(data, windows, clip, studentNames)
    );
    return {
      cards: result.value,
      model: result.model,
      tokens: result.tokens,
      ruleVersion: VIDEO_CARD_RULE_VERSION
    };
  }

  async configure(value) {
    if (this.envKey) throw new AppError('当前 DeepSeek 密钥由服务环境配置。', 409);
    const key = typeof value === 'string' ? value.trim() : '';
    if (!keyFormat.test(key)) throw new AppError('请输入有效的 DeepSeek API Key。', 422);
    const probe = await this.request(key, [
      {role: 'system', content: '这是一条连接测试。请只返回 JSON：{"ok":true}。'},
      {role: 'user', content: '返回连接测试 JSON。'}
    ], {limit: 64, timeout: 12000});
    if (probe.data.ok !== true) throw formatError();
    const folder = dirname(this.keyPath);
    await mkdir(folder, {recursive: true, mode: 0o700});
    const temp = await mkdtemp(join(folder, '.key-'));
    try {
      const staged = join(temp, 'key');
      await writeFile(staged, key, {flag: 'wx', mode: 0o600});
      await rename(staged, this.keyPath);
    } finally {
      await rm(temp, {recursive: true, force: true});
    }
    return {configured: true, model: probe.model, managedByEnvironment: false};
  }

  async request(key, messages, {limit, timeout = 150000, thinking = false}) {
    let response;
    const signal = AbortSignal.timeout(timeout);
    try {
      response = await this.fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          max_tokens: limit,
          thinking: {type: thinking ? 'enabled' : 'disabled'},
          ...(thinking ? {reasoning_effort: 'high'} : {}),
          response_format: {type: 'json_object'}
        })
      });
    } catch {
      throw new AppError('DeepSeek 连接超时或中断，请重试分析。', 502, {code: 'deepseek_network'});
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw upstreamError(response.status);
    }
    try {
      const result = await response.json();
      const choice = result.choices?.[0];
      if (choice?.finish_reason !== 'stop' || typeof result.model !== 'string' ||
          !/^deepseek-[a-z0-9.-]{1,70}$/i.test(result.model)) {
        throw formatError('模型响应未正常结束');
      }
      const data = JSON.parse(choice.message.content);
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw formatError('非 JSON 对象');
      }
      const tokens = result.usage?.total_tokens;
      return {data, model: result.model, tokens: Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null};
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw formatError('JSON 解析失败');
    }
  }

  async validatedRequest(key, messages, options, validate, onRepair) {
    let knownUsage = true;
    let tokens = 0;
    const generate = async input => {
      const received = await this.request(key, input, options).catch(error => {
        knownUsage = false;
        throw error;
      });
      if (received.tokens === null) knownUsage = false;
      else tokens += received.tokens;
      return {model: received.model, tokens: knownUsage ? tokens : null, value: validate(received.data)};
    };
    try {
      return await generate(messages);
    } catch (error) {
      const fix = {
        deepseek_invalid: '上一版格式或字段限制不符。请严格按示例 JSON 返回所有必填键，遵守字数与条数要求，删除占位词和“可验证结论”字样。',
        deepseek_example: '本次省略该未核实数值例题，useExample 填 false，四组输出都不要写该题具体数字或比值。',
        deepseek_verbatim: '上一版照抄了转写原句或保留了“等作用点/等中线/金属波/做提时”等语音识别错词。请用长沙一线初中物理老师自己的话重写，改写为通顺、精炼、有逻辑的教学短句。',
        deepseek_hype: '上一版包含空泛营销词或无证据夸张（如“家长必看”“中考必考”“90%都会错”“轻松提分”）。请全部删去，只用本课真实的物理问题、错法和可操作方法开头与收束。',
        deepseek_moments_style: '上一版朋友圈文案不符合微信短版格式或基础公式要求：总字数须控制在 95-155 字（含标签严格不超过 200 字），用 \\n\\n 分成 3-4 个短段，自然点缀 2-4 个微信常用 emoji（如 ✨👇💡✅📌💪），结尾单独一行附微信单井号标签（#张老师的物理课堂 #初中物理）；本课涉及公式计算时必须保留 1-2 个核心基础公式（如 η=W有/Q放、Q放=mq、p=F/S、Q=cmΔT），同时保持无 Markdown 符号、无冗长代入算式。',
        deepseek_title_style: '上一版 trafficTitles 不符合网感流量标题规范：须返回 3 条 15-26 字标题，每条必须同时包含“人群/考卷/考点锚点”和“反常识冲突或通解方法钩子”（参考模板：长郡月考填空压轴：开关一换就蒙？3步通解全拿下 / 九年级电功率大坑：100W灯接一半电压，凭啥不是50W？），严禁档案命名（如第24题|热机效率）和孤立答案数字（如8V和13Ω怎么来）。',
        deepseek_cover_style: '上一版 animeCover 不符合 1 知识点动漫微卡规范：涉及公式计算的课次 formula 必须保留 1 个标准核心基础公式（如 P实 = U实² / R、η = W有 / Q放、p = F / S），其余字段保持短狠不超字数。',
        deepseek_physics: '上一版存在物理条件遗漏或概念偏差。请核查：金属导体中正电荷不能移动、移动的是自由电子；比热容比例判断须先有质量相同条件或用 c=Q/(mΔT)；热机区分 Q放 与 W有；额定功率与实际功率先经不变电阻 R 桥梁换算。',
        deepseek_consistency: '上一版各成品主题或数字与第一阶段核对要点不一致。请只使用本课核对的物理主题、条件、数值与单位。',
        deepseek_formula: '上一版 formula 栏包含口水话或过长算式。请只填简明物理符号公式（如 p = ρ液gh、F浮 = ρ液gV排），纯概念段请将 formula 设为空串 ""。',
        deepseek_numbers: '上一版包含了当前时间窗转写中未出现的新增具体数值。请删除编造的数字，只保留物理元件角标（如 L1、L2、R1、R2）或当前时间窗明确出现的量。'
      }[error.extra?.code];
      if (!fix) throw error;
      onRepair?.();
      const [system, ...rest] = messages;
      return generate([{...system, content: system.content + '\n\n【本次纠偏要求】\n' + fix}, ...rest]);
    }
  }

  async analyze({cues, meta, studentNames = [], onStage}) {
    const key = await this.key();
    if (!key) throw missingKey();
    const {blocks, rawPhrases} = buildTranscriptEvidence(cues, studentNames);
    if (!blocks.length) throw new AppError('这段录音没有足够清晰的课堂讲解可以分析。', 422);
    const corpus = JSON.stringify(blocks);
    if (corpus.length > 240000) throw new AppError('录音内容超出单课分析容量，请把录音拆成几节课。', 422);

    // Intentionally ignore stale meta.topic; only pass valid grade hint if provided.
    const grade = /^(?:[七八九]年级|初[一二三])$/u.test(meta?.grade || '') ? meta.grade : '';
    const evidence = new Map(blocks.map(row => [row.id, row]));

    onStage?.('正在用 DeepSeek 提炼本课物理要点');
    const first = await this.validatedRequest(
      key,
      buildExtractionMessages({grade, blocks}),
      {limit: 6400, thinking: true},
      data => validateExtraction(data, evidence, studentNames),
      () => onStage?.('正在校正课堂要点与物理依据')
    );

    const outline = first.value;
    const selected = new Map(outline.ids.map(id => [id, evidence.get(id)]));
    const effectiveGrade = grade || outline.data.gradeHint || '';

    onStage?.('正在生成朋友圈文案与三类教学图');
    const second = await this.validatedRequest(
      key,
      buildDeliverablesMessages({grade: effectiveGrade, outline: outline.data, evidence: [...selected.values()]}),
      {limit: 4800, thinking: false},
      data => validateDeliverablesV2(data, outline.data, selected, rawPhrases, studentNames),
      () => onStage?.('正在校正文案、流量标题与动漫微卡')
    );

    const deliverables = second.value;
    const tokenParts = [first.tokens, second.tokens];
    return {
      ...deliverables,
      model: second.model,
      analysisModel: first.model,
      analyzedAt: new Date().toISOString(),
      tokens: tokenParts.some(value => value === null) ? null : tokenParts.reduce((sum, value) => sum + value, 0)
    };
  }
}
