import {spawn} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ANIME_SCENE_DIR = resolve(SCRIPT_DIR, '../assets/anime-scenes');
const CHROME_PATH = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ALLOWED_ANIME_SCENES = new Set([
  'circuit_power', 'circuit_switch', 'electroscope_charge',
  'heat_engine', 'heat_specific', 'force_pressure',
  'buoyancy_liquid', 'optics_reflect', 'general_eureka'
]);
const ALLOWED_ANIME_STYLES = new Set([
  'campus_boy',
  'pastel_girl',
  'chibi_cat_lab',
  'q_teacher',
  'shiba_detective',
  'panda_kungfu',
  'astro_bunny',
  'pixel_robot',
  'glasses_boy',
  'sporty_girl',
  'fox_alchemist'
]);

const SCENE_TO_DOMAIN = {
  circuit_power: 'electric',
  circuit_switch: 'electric',
  electroscope_charge: 'electric',
  heat_engine: 'thermal',
  heat_specific: 'thermal',
  force_pressure: 'mechanics',
  buoyancy_liquid: 'mechanics',
  optics_reflect: 'general',
  general_eureka: 'general'
};

async function loadAnimeSceneDataUri(sceneKind, style = 'campus_boy') {
  const safeScene = ALLOWED_ANIME_SCENES.has(sceneKind) ? sceneKind : 'general_eureka';
  const safeStyle = ALLOWED_ANIME_STYLES.has(style) ? style : 'campus_boy';
  const domain = SCENE_TO_DOMAIN[safeScene] || 'general';
  const styledPath = join(ANIME_SCENE_DIR, safeStyle, safeScene + '.jpg');
  const domainPath = join(ANIME_SCENE_DIR, safeStyle, domain + '.jpg');
  const styleGeneralPath = join(ANIME_SCENE_DIR, safeStyle, 'general.jpg');
  const legacyPath = join(ANIME_SCENE_DIR, safeScene + '.jpg');
  const fallbackPath = join(ANIME_SCENE_DIR, 'campus_boy', 'general_eureka.jpg');
  const buf = await readFile(styledPath)
    .catch(() => readFile(domainPath))
    .catch(() => readFile(styleGeneralPath))
    .catch(() => readFile(legacyPath))
    .catch(() => readFile(fallbackPath).catch(() => null));
  if (buf) return `data:image/jpeg;base64,${buf.toString('base64')}`;

  // Public source releases do not bundle unverified character art. Draw an
  // original, self-contained physics illustration so covers still render.
  const theme = ANIME_THEMES[safeStyle] || ANIME_THEMES.campus_boy;
  const ink = theme.border || '#16324F';
  const accent = theme.tagBg || '#0F766E';
  const paper = theme.panelBg || '#E0F2FE';
  const motif = ['circuit_power', 'circuit_switch', 'electroscope_charge'].includes(safeScene)
    ? `<path d="M100 178H188V130H270V178H356V104H458V178H540"/><circle cx="270" cy="178" r="32"/><path d="M256 178c0-18 28-18 28 0m-28 0c0 18 28 18 28 0"/><path d="M162 150v56m-15-43h30m-22 16h14m-8 13h2"/><path d="M468 92v24m-13-24h26"/>`
    : ['heat_engine', 'heat_specific'].includes(safeScene)
      ? `<path d="M145 210h350l-42 84H187z"/><path d="M185 210c20-22 40 22 60 0s40 22 60 0 40 22 60 0 40 22 60 0"/><path d="M220 178c-16-20 16-25 0-48m74 48c-16-20 16-25 0-48m74 48c-16-20 16-25 0-48"/><path d="M485 112v92a24 24 0 1 1-30 0v-92a15 15 0 0 1 30 0z"/><path d="M470 140v100"/>`
      : ['force_pressure', 'buoyancy_liquid'].includes(safeScene)
        ? `<path d="M112 250h430"/><path d="M182 234l110-116 110 116z"/><rect x="246" y="144" width="90" height="72" rx="10"/><path d="M290 138V88m-9 16 9-16 9 16m-9 118v-38m-9 12 9-12 9 12"/><circle cx="470" cy="143" r="32"/><path d="M438 143h64m-32-32v64"/>`
        : `<path d="M130 220h388"/><path d="M175 220l125-108 125 108"/><path d="M192 205l108-84 108 84"/><path d="M176 219l124 52 124-52"/><path d="M199 208l101 43 102-43"/><path d="M300 112V70m-12 12 12-12 12 12"/><circle cx="300" cy="166" r="11"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${paper}"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient></defs>
    <rect width="640" height="360" rx="26" fill="url(#bg)"/>
    <circle cx="72" cy="65" r="27" fill="#FFFFFF" opacity=".7"/><circle cx="570" cy="300" r="42" fill="#FFFFFF" opacity=".6"/>
    <g fill="none" stroke="${ink}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round">${motif}</g>
    <path d="M82 292h476" stroke="${accent}" stroke-width="10" stroke-linecap="round"/>
    <circle cx="104" cy="292" r="9" fill="${accent}"/><circle cx="536" cy="292" r="9" fill="${accent}"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatPhysicsHtml(value) {
  let s = esc(value);
  const subPatterns = [
    /(?<![A-Za-z])([PUI])(额|实)(?![际验])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(Q)(放|吸)(?![引取入在置])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(W)(有|总)(?![效害限关])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(F)(浮|压|拉|支|摩|合)(?![力缩])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(G)(物|总|人|车|桶|液)(?![体])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(V)(排|物|液|水|油|容)(?![积])(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(R)(定|滑|灯|总|丝)(²|³|\^[23])?/gu,
    /(?<![A-Za-z])(ρ|m|c)(液|物|水|油|冰)(²|³|\^[23])?/gu,
    /(?<![A-Za-z])([Sh])(有效|容|物|水|液|底|柱)(²|³|\^[23])?/gu
  ];
  for (const pat of subPatterns) {
    s = s.replace(pat, (_, sym, sub, sup) => {
      const supTag = sup ? `<sup>${sup === '²' || sup === '^2' ? '2' : '3'}</sup>` : '';
      return `${sym}<sub>${sub}</sub>${supTag}`;
    });
  }
  s = s.replace(/([A-Za-z])_([A-Za-z0-9\u4e00-\u9fa5]+)/gu, '$1<sub>$2</sub>');
  s = s.replace(/(10|cm|mm|km|dm|m)(²|³|\^[23])/gu, (_, base, sup) => `${base}<sup>${sup === '²' || sup === '^2' ? '2' : '3'}</sup>`);
  s = s.replace(/²/g, '<sup>2</sup>').replace(/³/g, '<sup>3</sup>');
  s = s.replace(/e⁻/g, 'e<sup>−</sup>');
  s = s.replace(/Δ([Tt])/g, 'Δ<i>$1</i>');
  return s;
}

function formatHeadlineWithHighlight(headline, highlightWord) {
  const h = String(headline || '');
  const hw = String(highlightWord || '').trim();
  if (!hw || !h.includes(hw)) return formatPhysicsHtml(h);
  const idx = h.indexOf(hw);
  const before = h.slice(0, idx);
  const after = h.slice(idx + hw.length);
  return `${formatPhysicsHtml(before)}<span class="hl">${formatPhysicsHtml(hw)}</span>${formatPhysicsHtml(after)}`;
}

function svgDefs(uid) {
  return `<defs>
    <pattern id="grid-${uid}" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="0.9" fill="#E3DACB" opacity="0.65"/>
    </pattern>
    <radialGradient id="goldBall-${uid}" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#FFF2CC"/>
      <stop offset="55%" stop-color="#F6B94E"/>
      <stop offset="100%" stop-color="#C8740B"/>
    </radialGradient>
    <radialGradient id="blueBall-${uid}" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#E8F3FF"/>
      <stop offset="55%" stop-color="#6FAEF6"/>
      <stop offset="100%" stop-color="#1D5FB5"/>
    </radialGradient>
    <radialGradient id="bulbLit-${uid}" cx="45%" cy="40%" r="65%">
      <stop offset="0%" stop-color="#FFFDE0"/>
      <stop offset="65%" stop-color="#FDE047"/>
      <stop offset="100%" stop-color="#EAB308"/>
    </radialGradient>
    <linearGradient id="metalBar-${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F1F5F9"/>
      <stop offset="50%" stop-color="#CBD5E1"/>
      <stop offset="100%" stop-color="#94A3B8"/>
    </linearGradient>
    <linearGradient id="glassTint-${uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="#E2E8F0" stop-opacity="0.35"/>
    </linearGradient>
    <filter id="softShadow-${uid}" x="-8%" y="-8%" width="116%" height="122%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#1E293B" flood-opacity="0.09"/>
    </filter>
  </defs>`;
}

function renderSvgDiagram(diagram = {}, variant = 'sheet') {
  const kind = diagram.kind || 'steps_flow';
  const labels = Array.isArray(diagram.labels) ? diagram.labels.filter(Boolean).slice(0, 5) : [];
  const uid = variant + '_' + kind.replace(/[^a-z0-9]/gi, '');
  const isMoments = variant === 'moments';
  const accent = isMoments ? '#D97706' : '#7A1C2E';
  const accentSoft = isMoments ? '#FEF3C7' : '#F9ECEF';
  const red = '#DC2626';
  const teal = '#0F766E';
  const blue = '#2563EB';
  const ink = '#1E293B';
  const muted = '#64748B';
  const line = '#D8CFC2';
  const bg = '#FFFFFF';

  if (kind === 'electroscope_charge') {
    return `<svg viewBox="0 0 640 228" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="验电器接触起电与电流方向示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="224" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="212" rx="10" fill="url(#grid-${uid})"/>

      <!-- Left Electroscope A (+) -->
      <rect x="102" y="100" width="96" height="88" rx="14" fill="url(#glassTint-${uid})" stroke="#CBD5E1" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <line x1="150" y1="68" x2="150" y2="132" stroke="#475569" stroke-width="4" stroke-linecap="round"/>
      <circle cx="150" cy="60" r="24" fill="url(#goldBall-${uid})" stroke="#92400E" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="150" y="66" text-anchor="middle" font-size="16" font-weight="800" fill="#451A03">A (+)</text>
      <line x1="150" y1="132" x2="124" y2="170" stroke="#D97706" stroke-width="3.8" stroke-linecap="round"/>
      <line x1="150" y1="132" x2="176" y2="170" stroke="#D97706" stroke-width="3.8" stroke-linecap="round"/>
      <circle cx="150" cy="132" r="3.5" fill="#92400E"/>
      <rect x="74" y="194" width="152" height="24" rx="12" fill="#FEF3C7" stroke="#F59E0B" stroke-width="1.2"/>
      <text x="150" y="210" text-anchor="middle" font-size="12.5" font-weight="700" fill="#92400E">A张角减小（正电荷不走）</text>

      <!-- Metal rod bridge -->
      <rect x="174" y="54" width="292" height="12" rx="6" fill="url(#metalBar-${uid})" stroke="#475569" stroke-width="1.6" filter="url(#softShadow-${uid})"/>
      <rect x="218" y="16" width="204" height="24" rx="12" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1.2"/>
      <text x="320" y="32.5" text-anchor="middle" font-size="13" font-weight="700" fill="${ink}">金属棒连接 · 原子核不移动</text>

      <!-- Electron Flow B -> A -->
      <line x1="422" y1="98" x2="232" y2="98" stroke="${blue}" stroke-width="3.2" stroke-linecap="round"/>
      <polygon points="216,98 234,90 234,106" fill="${blue}"/>
      <rect x="234" y="72" width="174" height="21" rx="10" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1"/>
      <text x="321" y="86.5" text-anchor="middle" font-size="12.5" font-weight="800" fill="${blue}">自由电子 e⁻ 移动方向 (B → A)</text>

      <!-- Instantaneous Current A -> B -->
      <line x1="216" y1="136" x2="408" y2="136" stroke="${red}" stroke-width="3" stroke-dasharray="7 5" stroke-linecap="round"/>
      <polygon points="424,136 406,128 406,144" fill="${red}"/>
      <rect x="228" y="144" width="184" height="21" rx="10" fill="#FEF2F2" stroke="#FCA5A5" stroke-width="1"/>
      <text x="320" y="158.5" text-anchor="middle" font-size="12.5" font-weight="800" fill="${red}">瞬时电流方向 (A → B，反方向)</text>

      <!-- Right Electroscope B (0 -> +) -->
      <rect x="442" y="100" width="96" height="88" rx="14" fill="url(#glassTint-${uid})" stroke="#CBD5E1" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <line x1="490" y1="68" x2="490" y2="132" stroke="#475569" stroke-width="4" stroke-linecap="round"/>
      <circle cx="490" cy="60" r="24" fill="url(#blueBall-${uid})" stroke="#1E40AF" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="490" y="66" text-anchor="middle" font-size="17" font-weight="800" fill="#FFFFFF">B</text>
      <line x1="490" y1="132" x2="470" y2="168" stroke="${blue}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="490" y1="132" x2="510" y2="168" stroke="${blue}" stroke-width="3.6" stroke-linecap="round"/>
      <circle cx="490" cy="132" r="3.5" fill="#1E40AF"/>
      <rect x="412" y="194" width="156" height="24" rx="12" fill="#EFF6FF" stroke="#60A5FA" stroke-width="1.2"/>
      <text x="490" y="210" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1E40AF">B失电子带正电，张角变大</text>
    </svg>`;
  }

  if (kind === 'circuit_short') {
    return `<svg viewBox="0 0 640 232" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="局部短路电流路径示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="228" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="216" rx="10" fill="url(#grid-${uid})"/>

      <!-- Main Loop -->
      <rect x="86" y="50" width="468" height="126" rx="8" fill="none" stroke="${ink}" stroke-width="3"/>
      <!-- Inactive segment through L1 -->
      <line x1="148" y1="50" x2="272" y2="50" stroke="#94A3B8" stroke-width="3" stroke-dasharray="5 4"/>

      <!-- Battery bottom center -->
      <rect x="288" y="160" width="64" height="32" fill="${bg}"/>
      <line x1="306" y1="158" x2="306" y2="194" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      <line x1="334" y1="166" x2="334" y2="186" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="290" cy="154" r="9" fill="#FEF2F2" stroke="${red}" stroke-width="1.2"/>
      <text x="290" y="158.5" text-anchor="middle" font-size="13" font-weight="800" fill="${red}">+</text>
      <circle cx="350" cy="154" r="9" fill="#EFF6FF" stroke="${blue}" stroke-width="1.2"/>
      <text x="350" y="158" text-anchor="middle" font-size="14" font-weight="800" fill="${blue}">−</text>
      <rect x="190" y="198" width="260" height="22" rx="11" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
      <text x="320" y="213.5" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">电源（电流从正极出发 → 回到负极）</text>

      <!-- L1 shorted out -->
      <circle cx="210" cy="50" r="20" fill="#F1F5F9" stroke="#94A3B8" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M196 36 L224 64 M224 36 L196 64" stroke="#94A3B8" stroke-width="2"/>
      <rect x="148" y="12" width="124" height="22" rx="11" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
      <text x="210" y="27" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">L1（被短路 · 不亮）</text>

      <!-- Shorting wire bypass (highlighted) -->
      <path d="M148 50 L148 98 L272 98 L272 50" fill="none" stroke="${accent}" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="148" cy="50" r="5" fill="${accent}"/>
      <circle cx="272" cy="50" r="5" fill="${accent}"/>
      <rect x="122" y="109" width="176" height="23" rx="11" fill="${accentSoft}" stroke="${accent}" stroke-width="1.2"/>
      <text x="210" y="124.5" text-anchor="middle" font-size="12.5" font-weight="800" fill="${accent}">短路导线（电流全走这里）</text>

      <!-- L2 lit up -->
      <circle cx="430" cy="50" r="24" fill="#FEF08A" opacity="0.45"/>
      <circle cx="430" cy="50" r="20" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2.5" filter="url(#softShadow-${uid})"/>
      <path d="M416 36 L444 64 M444 36 L416 64" stroke="#0F766E" stroke-width="2.2"/>
      <rect x="358" y="12" width="144" height="22" rx="11" fill="#ECFDF5" stroke="#6EE7B7" stroke-width="1"/>
      <text x="430" y="27" text-anchor="middle" font-size="12.5" font-weight="800" fill="${teal}">L2（通路 · 正常发光）</text>

      <!-- Current flow arrows -->
      <polygon points="86,102 79,117 93,117" fill="${accent}"/>
      <polygon points="222,98 207,91 207,105" fill="${accent}"/>
      <polygon points="354,50 339,43 339,57" fill="${teal}"/>
      <polygon points="554,122 547,107 561,107" fill="${teal}"/>
      <polygon points="416,176 431,169 431,183" fill="${ink}"/>
      <polygon points="196,176 211,169 211,183" fill="${accent}"/>
    </svg>`;
  }

  if (kind === 'circuit_series_parallel') {
    return `<svg viewBox="0 0 640 218" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="串联与并联电路对比图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="214" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="202" rx="10" fill="url(#grid-${uid})"/>

      <!-- Left: Series -->
      <rect x="18" y="16" width="292" height="186" rx="12" fill="#FFFDF9" stroke="#E5DDD0" stroke-width="1.2"/>
      <rect x="52" y="26" width="224" height="24" rx="12" fill="#F9ECEF"/>
      <text x="164" y="42.5" text-anchor="middle" font-size="13.5" font-weight="800" fill="#7A1C2E">串联 · 首尾相连（1 条路）</text>
      <rect x="54" y="64" width="220" height="100" rx="8" fill="none" stroke="${ink}" stroke-width="2.6"/>
      <circle cx="124" cy="64" r="18" fill="url(#bulbLit-${uid})" stroke="#7A1C2E" stroke-width="2.4"/>
      <text x="124" y="69" text-anchor="middle" font-size="13" font-weight="800" fill="#7A1C2E">L1</text>
      <circle cx="204" cy="64" r="18" fill="url(#bulbLit-${uid})" stroke="#7A1C2E" stroke-width="2.4"/>
      <text x="204" y="69" text-anchor="middle" font-size="13" font-weight="800" fill="#7A1C2E">L2</text>
      <rect x="148" y="152" width="32" height="24" fill="#FFFDF9"/>
      <line x1="156" y1="152" x2="156" y2="176" stroke="${ink}" stroke-width="3.6"/>
      <line x1="172" y1="158" x2="172" y2="170" stroke="${ink}" stroke-width="2.4"/>
      <text x="164" y="190" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">I = I1 = I2 · 互相影响</text>

      <!-- Right: Parallel -->
      <rect x="330" y="16" width="292" height="186" rx="12" fill="#F8FCFB" stroke="#CFE5DF" stroke-width="1.2"/>
      <rect x="364" y="26" width="224" height="24" rx="12" fill="#ECFDF5"/>
      <text x="476" y="42.5" text-anchor="middle" font-size="13.5" font-weight="800" fill="${teal}">并联 · 分流汇合（多条路）</text>
      <rect x="366" y="64" width="220" height="100" rx="8" fill="none" stroke="${ink}" stroke-width="2.6"/>
      <line x1="366" y1="112" x2="586" y2="112" stroke="${teal}" stroke-width="2.6"/>
      <circle cx="366" cy="112" r="4.5" fill="${teal}"/>
      <circle cx="586" cy="112" r="4.5" fill="${teal}"/>
      <circle cx="476" cy="64" r="18" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2.4"/>
      <text x="476" y="69" text-anchor="middle" font-size="13" font-weight="800" fill="${teal}">L1</text>
      <circle cx="476" cy="112" r="18" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2.4"/>
      <text x="476" y="117" text-anchor="middle" font-size="13" font-weight="800" fill="${teal}">L2</text>
      <rect x="460" y="152" width="32" height="24" fill="#F8FCFB"/>
      <line x1="468" y1="152" x2="468" y2="176" stroke="${ink}" stroke-width="3.6"/>
      <line x1="484" y1="158" x2="484" y2="170" stroke="${ink}" stroke-width="2.4"/>
      <text x="476" y="190" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">I = I1 + I2 · 互不影响</text>
    </svg>`;
  }

  if (kind === 'circuit_power') {
    return `<svg viewBox="0 0 640 166" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="额定功率与实际功率换算桥梁">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="162" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="150" rx="10" fill="url(#grid-${uid})"/>
      <rect x="24" y="34" width="166" height="94" rx="12" fill="#FFFDF9" stroke="${accent}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <rect x="24" y="34" width="166" height="30" rx="12" fill="${accentSoft}"/>
      <text x="107" y="54" text-anchor="middle" font-size="14" font-weight="800" fill="${accent}">铭牌额定值</text>
      <text x="107" y="96" text-anchor="middle" font-size="17" font-weight="700" fill="${ink}">U额 , P额</text>

      <line x1="196" y1="81" x2="230" y2="81" stroke="${ink}" stroke-width="2.5"/>
      <polygon points="240,81 226,74 226,88" fill="${ink}"/>

      <rect x="244" y="24" width="152" height="114" rx="12" fill="#ECFDF5" stroke="${teal}" stroke-width="2.4" filter="url(#softShadow-${uid})"/>
      <text x="320" y="54" text-anchor="middle" font-size="14.5" font-weight="800" fill="${teal}">不变桥梁 R</text>
      <text x="320" y="88" text-anchor="middle" font-size="17" font-weight="800" fill="${ink}">R = U额² / P额</text>
      <text x="320" y="118" text-anchor="middle" font-size="12" font-weight="600" fill="${muted}">电阻随电压不变</text>

      <line x1="402" y1="81" x2="436" y2="81" stroke="${ink}" stroke-width="2.5"/>
      <polygon points="446,81 432,74 432,88" fill="${ink}"/>

      <rect x="450" y="34" width="166" height="94" rx="12" fill="#FFFBEB" stroke="#D97706" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <rect x="450" y="34" width="166" height="30" rx="12" fill="#FEF3C7"/>
      <text x="533" y="54" text-anchor="middle" font-size="14" font-weight="800" fill="#B45309">实际工作状态</text>
      <text x="533" y="96" text-anchor="middle" font-size="17" font-weight="700" fill="${ink}">P实 = U实² / R</text>
    </svg>`;
  }

  if (kind === 'heat_engine') {
    return `<svg viewBox="0 0 640 174" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="热机能量分配与效率关系图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="170" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="158" rx="10" fill="url(#grid-${uid})"/>
      <rect x="26" y="42" width="184" height="90" rx="12" fill="#FFF5F5" stroke="${accent}" stroke-width="2.2" filter="url(#softShadow-${uid})"/>
      <text x="118" y="75" text-anchor="middle" font-size="15" font-weight="800" fill="${accent}">燃料完全燃烧放热</text>
      <text x="118" y="106" text-anchor="middle" font-size="16" font-weight="700" fill="${ink}">Q放 = mq (或 ρVq)</text>

      <path d="M214 74 L290 48" stroke="${teal}" stroke-width="3" stroke-linecap="round"/>
      <polygon points="300,45 284,42 289,55" fill="${teal}"/>
      <path d="M214 100 L290 124" stroke="#94A3B8" stroke-width="2.4" stroke-dasharray="5 4"/>
      <polygon points="300,127 289,117 284,130" fill="#94A3B8"/>

      <rect x="304" y="20" width="310" height="58" rx="10" fill="#ECFDF5" stroke="${teal}" stroke-width="2.2" filter="url(#softShadow-${uid})"/>
      <text x="459" y="44" text-anchor="middle" font-size="14.5" font-weight="800" fill="${teal}">有用能量 W有（机械功 / 有效吸热）</text>
      <text x="459" y="66" text-anchor="middle" font-size="14.5" font-weight="700" fill="${ink}">η = W有 / Q放   →   W有 = η Q放</text>

      <rect x="304" y="100" width="310" height="50" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.6"/>
      <text x="459" y="130" text-anchor="middle" font-size="13.5" font-weight="600" fill="${muted}">废气带走与机件散热损失（不计入 W有）</text>
    </svg>`;
  }

  if (kind === 'heat_specific') {
    return `<svg viewBox="0 0 640 166" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="比热容控制变量比较图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="162" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="150" rx="10" fill="url(#grid-${uid})"/>
      <rect x="26" y="28" width="178" height="110" rx="12" fill="#EFF6FF" stroke="${blue}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="115" y="58" text-anchor="middle" font-size="14.5" font-weight="800" fill="${blue}">前提：控制等质量 m</text>
      <text x="115" y="88" text-anchor="middle" font-size="14" font-weight="600" fill="${ink}">同热源 → 加热时间 t</text>
      <text x="115" y="114" text-anchor="middle" font-size="13" fill="${muted}">代表吸热量 Q 相等</text>

      <line x1="210" y1="83" x2="246" y2="83" stroke="${ink}" stroke-width="2.4"/>
      <polygon points="256,83 242,76 242,90" fill="${ink}"/>

      <rect x="260" y="28" width="170" height="110" rx="12" fill="#FFFDF9" stroke="${accent}" stroke-width="2.2" filter="url(#softShadow-${uid})"/>
      <text x="345" y="62" text-anchor="middle" font-size="17" font-weight="800" fill="${accent}">c = Q / (mΔT)</text>
      <text x="345" y="92" text-anchor="middle" font-size="14" font-weight="600" fill="${ink}">只比温升 ΔT = t末−t初</text>
      <text x="345" y="116" text-anchor="middle" font-size="12.5" fill="${muted}">末温相同 ≠ 温升相同</text>

      <line x1="436" y1="83" x2="472" y2="83" stroke="${ink}" stroke-width="2.4"/>
      <polygon points="482,83 468,76 468,90" fill="${ink}"/>

      <rect x="486" y="28" width="128" height="110" rx="12" fill="#ECFDF5" stroke="${teal}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="550" y="62" text-anchor="middle" font-size="14.5" font-weight="800" fill="${teal}">结论判断</text>
      <text x="550" y="92" text-anchor="middle" font-size="13.5" font-weight="600" fill="${ink}">同 Q 时 ΔT 小</text>
      <text x="550" y="116" text-anchor="middle" font-size="14" font-weight="800" fill="${teal}">比热容 c 更大</text>
    </svg>`;
  }

  if (kind === 'force_pressure' || kind === 'buoyancy_liquid') {
    const isBuoy = kind === 'buoyancy_liquid';
    return `<svg viewBox="0 0 640 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="力学压强与浮力分析示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="176" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="164" rx="10" fill="url(#grid-${uid})"/>
      <path d="M84 36 L84 142 L248 142 L248 36" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>
      ${isBuoy
        ? `<rect x="87" y="66" width="158" height="73" fill="#DBEAFE"/>
           <line x1="87" y1="66" x2="245" y2="66" stroke="${blue}" stroke-width="2.5"/>
           <rect x="130" y="54" width="72" height="54" rx="8" fill="#FEF3C7" stroke="#D97706" stroke-width="2" filter="url(#softShadow-${uid})"/>
           <text x="166" y="86" text-anchor="middle" font-size="14" font-weight="800" fill="${ink}">物体</text>
           <line x1="224" y1="66" x2="224" y2="140" stroke="${teal}" stroke-width="2.2"/>
           <text x="234" y="108" font-size="13.5" font-weight="800" fill="${teal}">h</text>`
        : `<rect x="118" y="68" width="96" height="58" rx="8" fill="#FEF3C7" stroke="#D97706" stroke-width="2" filter="url(#softShadow-${uid})"/>
           <text x="166" y="101" text-anchor="middle" font-size="14" font-weight="800" fill="${ink}">总重 G总</text>
           <line x1="66" y1="145" x2="266" y2="145" stroke="${accent}" stroke-width="4.5" stroke-linecap="round"/>
           <text x="166" y="165" text-anchor="middle" font-size="13" font-weight="700" fill="${accent}">受力面积 S（统一为 m²）</text>`}
      <rect x="286" y="28" width="328" height="122" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.6" filter="url(#softShadow-${uid})"/>
      <text x="306" y="58" font-size="15.5" font-weight="800" fill="${accent}">${isBuoy ? '浮力与液体压强分清对象' : '固体压强先找受压面'}</text>
      <text x="306" y="90" font-size="14" font-weight="600" fill="${ink}">1. ${isBuoy ? '先液体 p = ρ液gh，再压力 F = pS' : '压力 F压 = 传到受压面的总重力'}</text>
      <text x="306" y="118" font-size="14" font-weight="600" fill="${ink}">2. ${isBuoy ? '浮力用 F浮 = ρ液gV排 或平衡条件' : '压强 p = F/S，面积换算 1m²=10⁴cm²'}</text>
    </svg>`;
  }

  if (kind === 'optics_reflect') {
    return `<svg viewBox="0 0 640 174" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="光的反射光路示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="636" height="170" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
      <rect x="8" y="8" width="624" height="158" rx="10" fill="url(#grid-${uid})"/>
      <line x1="88" y1="132" x2="362" y2="132" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>
      <line x1="225" y1="32" x2="225" y2="132" stroke="${muted}" stroke-width="2" stroke-dasharray="5 4"/>
      <line x1="118" y1="45" x2="225" y2="132" stroke="${accent}" stroke-width="3"/>
      <polygon points="175,90 162,88 170,78" fill="${accent}"/>
      <line x1="225" y1="132" x2="332" y2="45" stroke="${teal}" stroke-width="3"/>
      <polygon points="282,84 269,86 277,96" fill="${teal}"/>
      <text x="225" y="23" text-anchor="middle" font-size="13" font-weight="700" fill="${muted}">法线</text>
      <text x="120" y="38" font-size="13" font-weight="800" fill="${accent}">入射光线</text>
      <text x="312" y="38" font-size="13" font-weight="800" fill="${teal}">反射光线</text>
      <rect x="394" y="44" width="220" height="82" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>
      <text x="504" y="76" text-anchor="middle" font-size="14.5" font-weight="800" fill="${ink}">三线共面 · 反射角 = 入射角</text>
      <text x="504" y="102" text-anchor="middle" font-size="13" font-weight="600" fill="${muted}">作图：先画法线，再标直角</text>
    </svg>`;
  }

  const items = [
    labels[0] || '先判断物理情境与对象',
    labels[1] || '套用对应规律与条件',
    labels[2] || '核对数值、单位与结论'
  ].slice(0, 3);
  return `<svg viewBox="0 0 640 124" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="物理推理步骤卡">
    ${svgDefs(uid)}
    <rect x="2" y="2" width="636" height="120" rx="14" fill="${bg}" stroke="${line}" stroke-width="1.5"/>
    <rect x="8" y="8" width="624" height="108" rx="10" fill="url(#grid-${uid})"/>
    ${items.map((text, idx) => {
      const x = 20 + idx * 204;
      const boxFill = idx === 1 ? '#ECFDF5' : idx === 2 ? '#FFFBEB' : '#FEF2F2';
      const boxStroke = idx === 1 ? teal : idx === 2 ? '#D97706' : accent;
      return `
        <rect x="${x}" y="22" width="184" height="80" rx="12" fill="${boxFill}" stroke="${boxStroke}" stroke-width="2" filter="url(#softShadow-${uid})"/>
        <text x="${x + 92}" y="49" text-anchor="middle" font-size="12" font-weight="800" fill="${boxStroke}">STEP 0${idx + 1}</text>
        <text x="${x + 92}" y="78" text-anchor="middle" font-size="14.5" font-weight="700" fill="${ink}">${esc(text.slice(0, 12))}</text>
        ${idx < items.length - 1 ? `<line x1="${x + 187}" y1="62" x2="${x + 198}" y2="62" stroke="${ink}" stroke-width="2.2"/><polygon points="${x + 203},62 ${x + 194},56 ${x + 194},68" fill="${ink}"/>` : ''}
      `;
    }).join('')}
  </svg>`;
}

const SHARED_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: transparent; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
  h1, h2 { text-wrap: balance; }
  p, li, div { text-wrap: pretty; }
  sub, sup { font-size: 0.72em; line-height: 0; position: relative; vertical-align: baseline; font-weight: 700; }
  sup { top: -0.42em; }
  sub { bottom: -0.22em; }
`;

function buildSheetHtml(data) {
  const sections = data.sections || [];
  const lessonData = data.lessonData || {};
  const diagram = lessonData.diagram || null;
  const formulas = Array.isArray(lessonData.formulasAndUnits) ? lessonData.formulasAndUnits : [];
  const workedExample = lessonData.workedExample && lessonData.reviewSheet?.useExample !== false ? lessonData.workedExample : null;
  const mistakesDetailed = Array.isArray(lessonData.mistakesDetailed) ? lessonData.mistakesDetailed : [];
  const subtitle = lessonData.reviewSheet?.subtitle || lessonData.coreConflict || '';
  const quickCheck = lessonData.reviewSheet?.quickCheck || '';

  let idx = 1;
  const secNum = () => String(idx++).padStart(2, '0');

  const sectionHtml = [];
  const knowledgeSec = sections.find(s => s.label === '核心知识');
  if (knowledgeSec?.items?.length) {
    sectionHtml.push(`
      <section class="sec">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>核心知识</h2></div>
        <div class="knowledge-card">
          <ul class="bullet-list">
            ${knowledgeSec.items.map(t => `<li>${formatPhysicsHtml(t)}</li>`).join('')}
          </ul>
        </div>
        ${diagram ? `<div class="diagram-frame"><div class="diagram-tag">物理原理图解</div>${renderSvgDiagram(diagram, 'sheet')}${diagram.caption ? `<p class="svg-caption">${esc(diagram.caption)}</p>` : ''}</div>` : ''}
      </section>
    `);
  }

  const methodSec = sections.find(s => s.label === '做题方法');
  if (methodSec?.items?.length) {
    sectionHtml.push(`
      <section class="sec">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>做题方法与步骤</h2></div>
        <ol class="step-cards">
          ${methodSec.items.map((t, i) => `<li><span class="step-idx">${String(i + 1).padStart(2, '0')}</span><div class="step-copy">${formatPhysicsHtml(t)}</div></li>`).join('')}
        </ol>
        ${formulas.length ? `<div class="formula-row">${formulas.map(f => `<div class="f-box"><div class="f-expr">${formatPhysicsHtml(f.expr)}</div><div class="f-note">${esc([f.meaning, f.unitNote].filter(Boolean).join(' · '))}</div></div>`).join('')}</div>` : ''}
      </section>
    `);
  }

  const legacyExampleSec = sections.find(s => s.label === '课堂例题' || s.label === '录音例题');
  if (workedExample) {
    sectionHtml.push(`
      <section class="sec example-card">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>课堂例题 · ${esc(workedExample.title || '代表题精讲')}</h2></div>
        <div class="given-box"><strong>已知条件：</strong>${formatPhysicsHtml(workedExample.given)}${workedExample.ask ? `<div class="ask-line"><strong>所求：</strong>${formatPhysicsHtml(workedExample.ask)}</div>` : ''}</div>
        <ol class="step-cards">
          ${workedExample.steps.map((s, i) => `<li><span class="step-idx">${String(i + 1).padStart(2, '0')}</span><div class="step-copy">${formatPhysicsHtml(s)}</div></li>`).join('')}
        </ol>
        <div class="conclusion-box"><strong>结论：</strong>${formatPhysicsHtml(workedExample.conclusion)}</div>
      </section>
    `);
  } else if (legacyExampleSec?.intro && legacyExampleSec?.items?.length) {
    sectionHtml.push(`
      <section class="sec example-card">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>课堂例题</h2></div>
        <div class="given-box"><strong>题设：</strong>${formatPhysicsHtml(legacyExampleSec.intro)}</div>
        <ol class="step-cards">
          ${legacyExampleSec.items.map((s, i) => `<li><span class="step-idx">${String(i + 1).padStart(2, '0')}</span><div class="step-copy">${formatPhysicsHtml(s)}</div></li>`).join('')}
        </ol>
      </section>
    `);
  }

  const mistakeSec = sections.find(s => s.label === '易错提醒');
  if (mistakesDetailed.length) {
    sectionHtml.push(`
      <section class="sec">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>易错对照清单</h2></div>
        <div class="mistake-grid">
          ${mistakesDetailed.map(m => `
            <div class="mistake-pair">
              <div class="m-wrong"><span class="m-badge bad">✕ 常见错法</span><p>${formatPhysicsHtml(m.wrong)}</p></div>
              <div class="m-right"><span class="m-badge good">✓ 正确判断</span><p>${formatPhysicsHtml(m.right)}</p></div>
            </div>
          `).join('')}
        </div>
      </section>
    `);
  } else if (mistakeSec?.items?.length) {
    sectionHtml.push(`
      <section class="sec">
        <div class="sec-head"><span class="num">${secNum()}</span><h2>易错对照清单</h2></div>
        <div class="knowledge-card">
          <ul class="bullet-list">
            ${mistakeSec.items.map(t => `<li>${formatPhysicsHtml(t)}</li>`).join('')}
          </ul>
        </div>
      </section>
    `);
  }

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    #card {
      width: 800px;
      background: #F8F4EC;
      color: #241F1C;
      font-family: "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif;
    }
    .top-stripe { height: 7px; background: linear-gradient(90deg, #7A1C2E 0%, #9E2A3F 65%, #C97D2E 100%); }
    .inner { padding: 34px 48px 40px; }
    .masthead { display: flex; justify-content: space-between; align-items: center; padding-bottom: 14px; border-bottom: 2px solid #7A1C2E; }
    .brand { font-size: 17px; font-weight: 700; color: #241F1C; letter-spacing: .04em; }
    .grade { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #7A1C2E; color: #FFFDF9; font-size: 13.5px; font-weight: 700; }
    .title-area { padding: 24px 0 22px; }
    h1 { font-family: "Songti SC", "STSong", serif; font-size: 42px; line-height: 1.22; font-weight: 800; color: #1E1916; letter-spacing: -0.01em; }
    .subtitle { margin-top: 10px; font-size: 18px; line-height: 1.5; color: #5E524A; border-left: 3.5px solid #7A1C2E; padding-left: 12px; }
    .sec { border-top: 1.5px solid #DFD5C5; padding: 22px 0 20px; }
    .sec:first-of-type { border-top: 2px solid #7A1C2E; }
    .sec-head { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
    .sec-head .num { display: inline-grid; place-items: center; width: 34px; height: 28px; border-radius: 6px; background: #7A1C2E; color: #FFFDF9; font-family: "Baskerville", Georgia, serif; font-size: 17px; font-weight: 700; }
    .sec-head h2 { font-family: "Songti SC", "STSong", serif; font-size: 25px; font-weight: 800; color: #1E1916; }
    .knowledge-card { background: #FFFFFF; border: 1px solid #E3DACB; border-radius: 12px; padding: 16px 20px; box-shadow: 0 2px 10px rgba(36,31,28,0.03); }
    .bullet-list { list-style: none; display: grid; gap: 11px; }
    .bullet-list li { position: relative; padding-left: 20px; font-size: 18.5px; line-height: 1.54; color: #241F1C; }
    .bullet-list li::before { content: ""; position: absolute; left: 0; top: 10px; width: 8px; height: 8px; border-radius: 50%; background: #7A1C2E; }
    .diagram-frame { margin-top: 14px; background: #FFFFFF; border: 1.5px solid #E2D8C8; border-radius: 12px; padding: 12px 14px 10px; box-shadow: 0 4px 14px rgba(36,31,28,0.04); }
    .diagram-tag { font-size: 12px; font-weight: 700; color: #7A1C2E; letter-spacing: .04em; margin-bottom: 6px; }
    .svg-caption { font-size: 13.5px; color: #645950; margin-top: 6px; text-align: center; font-weight: 600; }
    .step-cards { list-style: none; display: grid; gap: 10px; }
    .step-cards li { display: flex; gap: 14px; align-items: flex-start; background: #FFFFFF; border: 1px solid #E3DACB; border-radius: 10px; padding: 13px 16px; font-size: 18.5px; line-height: 1.52; }
    .step-idx { flex: 0 0 32px; height: 28px; border-radius: 7px; background: #F7EAEB; color: #7A1C2E; font-family: "Baskerville", Georgia, serif; font-weight: 700; font-size: 15.5px; display: grid; place-items: center; margin-top: 1px; }
    .formula-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-top: 12px; }
    .f-box { background: #FFFFFF; border: 1px solid #DCD2C3; border-left: 4px solid #7A1C2E; border-radius: 8px; padding: 11px 14px; }
    .f-expr { font-family: "Baskerville", "PingFang SC", serif; font-size: 20px; font-weight: 700; color: #7A1C2E; }
    .f-note { font-size: 14px; color: #5E524A; margin-top: 4px; }
    .example-card { background: #FFFDFA; border: 1.5px solid #D9CCB8 !important; border-radius: 12px; padding: 20px 22px !important; margin: 10px 0 16px; }
    .given-box { background: #F6F0E6; border-radius: 8px; padding: 12px 15px; font-size: 18px; line-height: 1.5; color: #241F1C; margin-bottom: 12px; }
    .ask-line { margin-top: 4px; }
    .conclusion-box { margin-top: 12px; background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 8px; padding: 11px 15px; font-size: 18px; color: #065F46; font-weight: 600; }
    .mistake-grid { display: grid; gap: 11px; }
    .mistake-pair { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #E3DACB; border-radius: 10px; overflow: hidden; font-size: 17px; line-height: 1.5; }
    .m-wrong { background: #FEF4F4; color: #7F1D1D; padding: 12px 15px; border-right: 1px solid #EFE0E0; }
    .m-right { background: #F0FAF5; color: #065F46; padding: 12px 15px; }
    .m-badge { display: inline-block; font-size: 12px; font-weight: 800; padding: 2px 8px; border-radius: 999px; margin-bottom: 6px; }
    .m-badge.bad { background: #FEE2E2; color: #991B1B; }
    .m-badge.good { background: #D1FAE5; color: #065F46; }
    .footer-check { margin-top: 10px; background: #F3E9E5; border: 1.5px solid #7A1C2E; border-radius: 10px; padding: 14px 18px; font-size: 17px; line-height: 1.5; color: #241F1C; }
    .footer-check strong { color: #7A1C2E; }
  </style></head><body><main id="card">
    <div class="top-stripe"></div>
    <div class="inner">
      <header class="masthead">
        <div class="brand">张老师物理 · 课堂复习讲义</div>
        ${data.lesson ? `<div class="grade">${esc(data.lesson)}</div>` : ''}
      </header>
      <div class="title-area">
        <h1>${esc(data.title || '课堂复习')}</h1>
        ${subtitle ? `<p class="subtitle">${formatPhysicsHtml(subtitle)}</p>` : ''}
      </div>
      ${sectionHtml.join('')}
      <footer class="footer-check">
        <div>${quickCheck ? `<strong>合上笔记自查：</strong>${formatPhysicsHtml(quickCheck)}` : '对照做题步骤，自己把每一步用到的物理条件完整说出来。'}</div>
      </footer>
    </div>
  </main></body></html>`;
}

function buildPromoHtml(data) {
  const lessonData = data.lessonData || {};
  const fc = lessonData.feedbackCard || {};
  const diagram = fc.diagramKind
    ? {...(lessonData.diagram || {}), kind: fc.diagramKind}
    : (lessonData.diagram || null);
  const headline = fc.headline || data.hook || data.title;
  const highlights = Array.isArray(fc.highlights) && fc.highlights.length ? fc.highlights : (data.knowledge || []);
  const methodLine = fc.methodLine || (data.methods || []).join('；');
  const homeAction = fc.homeAction || '花 5–10 分钟让孩子合上笔记，口述本课一道题的判断顺序。';
  const parentAsk = fc.parentAsk || data.parent || '今天讲的题，第一步先看哪个物理条件？';
  const checkPoint = fc.checkPoint || '';

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    #card {
      width: 800px;
      background: #F8F4EC;
      color: #241F1C;
      font-family: "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif;
    }
    .top-stripe { height: 7px; background: linear-gradient(90deg, #7A1C2E 0%, #9E2A3F 65%, #C97D2E 100%); }
    .inner { padding: 32px 48px 36px; }
    .masthead { display: flex; justify-content: space-between; align-items: center; padding-bottom: 14px; border-bottom: 2px solid #7A1C2E; }
    .brand { font-size: 17px; font-weight: 700; letter-spacing: .04em; }
    .grade { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #7A1C2E; color: #FFFDF9; font-size: 13.5px; font-weight: 700; }
    .topic-pill { display: inline-block; margin-top: 20px; padding: 4px 12px; border-radius: 6px; background: #F5E6E8; color: #7A1C2E; font-size: 15px; font-weight: 700; }
    h1 { margin-top: 10px; font-family: "Songti SC", "STSong", serif; font-size: 38px; line-height: 1.25; font-weight: 800; color: #1E1916; margin-bottom: 22px; }
    .sec { border-top: 1.5px solid #DFD5C5; padding: 20px 0 18px; }
    .sec:first-of-type { border-top: 2px solid #7A1C2E; }
    .sec-head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .sec-head .num { display: inline-grid; place-items: center; width: 34px; height: 28px; border-radius: 6px; background: #7A1C2E; color: #FFFDF9; font-family: "Baskerville", Georgia, serif; font-size: 17px; font-weight: 700; }
    .sec-head h2 { font-family: "Songti SC", serif; font-size: 25px; font-weight: 800; color: #1E1916; }
    .highlights-box { background: #FFFFFF; border: 1px solid #E3DACB; border-radius: 12px; padding: 15px 18px; }
    .highlights { list-style: none; display: grid; gap: 10px; }
    .highlights li { position: relative; padding-left: 20px; font-size: 18.5px; line-height: 1.52; }
    .highlights li::before { content: ""; position: absolute; left: 0; top: 10px; width: 8px; height: 8px; border-radius: 50%; background: #7A1C2E; }
    .method-box { background: #FFFFFF; border: 1px solid #DCD2C3; border-left: 5px solid #7A1C2E; border-radius: 10px; padding: 14px 18px; font-size: 19px; line-height: 1.52; font-weight: 600; color: #1E1916; }
    .diagram-frame { margin-top: 12px; background: #FFFFFF; border: 1.5px solid #E2D8C8; border-radius: 12px; padding: 12px 14px; }
    .diagram-tag { font-size: 12px; font-weight: 700; color: #7A1C2E; letter-spacing: .04em; margin-bottom: 6px; }
    .home-text { font-size: 18.5px; line-height: 1.52; color: #241F1C; margin-bottom: 12px; }
    .ask-card { background: #FFFFFF; border: 1.5px solid #D9C9B8; border-left: 5px solid #7A1C2E; border-radius: 12px; padding: 16px 20px; box-shadow: 0 4px 14px rgba(36,31,28,0.04); }
    .ask-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    .ask-label { font-size: 14px; font-weight: 800; color: #7A1C2E; letter-spacing: .03em; }
    .ask-pill { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: #FEF3C7; color: #92400E; }
    .ask-q { font-size: 20px; font-weight: 700; color: #1E1916; line-height: 1.48; }
    .ask-check { margin-top: 10px; font-size: 16.5px; font-weight: 600; color: #065F46; background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 8px; padding: 9px 13px; }
    .footer-line { margin-top: 10px; border-top: 2px solid #7A1C2E; padding-top: 10px; font-size: 14px; color: #645950; display: flex; justify-content: space-between; }
  </style></head><body><main id="card">
    <div class="top-stripe"></div>
    <div class="inner">
      <header class="masthead">
        <div class="brand">张老师物理 · 家长课堂反馈</div>
        ${data.lesson ? `<div class="grade">${esc(data.lesson)}</div>` : ''}
      </header>
      <div class="topic-pill">${esc(data.title || '')}</div>
      <h1>${formatPhysicsHtml(headline)}</h1>
      <section class="sec">
        <div class="sec-head"><span class="num">01</span><h2>这节课打通了什么</h2></div>
        <div class="highlights-box">
          <ul class="highlights">
            ${highlights.map(item => `<li>${formatPhysicsHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </section>
      <section class="sec">
        <div class="sec-head"><span class="num">02</span><h2>核心做题抓手</h2></div>
        <div class="method-box">${formatPhysicsHtml(methodLine)}</div>
        ${diagram ? `<div class="diagram-frame"><div class="diagram-tag">本课图解对照</div>${renderSvgDiagram(diagram, 'promo')}</div>` : ''}
      </section>
      <section class="sec">
        <div class="sec-head"><span class="num">03</span><h2>回家 5–10 分钟这样查</h2></div>
        <p class="home-text">${formatPhysicsHtml(homeAction)}</p>
        <div class="ask-card">
          <div class="ask-top">
            <span class="ask-label">您可以直接问孩子</span>
            <span class="ask-pill">不用懂物理也能查</span>
          </div>
          <div class="ask-q">“${formatPhysicsHtml(parentAsk)}”</div>
          ${checkPoint ? `<div class="ask-check">✓ 过关标准：${formatPhysicsHtml(checkPoint)}</div>` : ''}
        </div>
      </section>
      <div class="footer-line"><span>以上为本课通用学习回顾，具体作业问题可随时私信沟通</span><span>张老师物理</span></div>
    </div>
  </main></body></html>`;
}

const ANIME_THEMES = {
  campus_boy: {
    bg: '#FFFBF0',
    bgImage: 'radial-gradient(circle at 12% 8%, rgba(255, 225, 77, 0.28) 0%, transparent 42%), radial-gradient(circle at 90% 92%, rgba(56, 189, 248, 0.16) 0%, transparent 45%), radial-gradient(rgba(22, 27, 38, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(22, 27, 38, 0.12)',
    tagBg: '#FF6B35',
    tagColor: '#FFFFFF',
    stampBg: '#FFFFFF',
    stampColor: '#161B26',
    border: '#161B26',
    panelBorder: '#161B26',
    shadow: '#161B26',
    hlShadow: '#161B26',
    line1Color: '#161B26',
    hlBg: '#FFE14D',
    hlColor: '#D91B3A',
    panelBg: '#E0F2FE',
    mythBg: '#FFE4E6',
    mythPill: '#FB7185',
    truthBg: '#DCFCE7',
    truthPill: '#10B981',
    formulaBg: '#161B26',
    formulaShadow: '#FF6B35',
    formulaTagBg: '#FFE14D',
    formulaTagColor: '#161B26',
    formulaText: '#FFE14D',
    formulaResult: '#5EEAD4',
    footerColor: '#475569',
    panelRadius: '13px',
    cardRadius: '10px'
  },
  pastel_girl: {
    bg: '#F4FBF8',
    bgImage: 'radial-gradient(circle at 16% 10%, rgba(251, 113, 133, 0.16) 0%, transparent 44%), radial-gradient(circle at 86% 88%, rgba(167, 243, 208, 0.35) 0%, transparent 48%), radial-gradient(rgba(15, 118, 110, 0.07) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(15, 118, 110, 0.18)',
    tagBg: '#FB7185',
    tagColor: '#FFFFFF',
    stampBg: '#FAF5FF',
    stampColor: '#6D28D9',
    border: '#2D3748',
    panelBorder: '#2D3748',
    shadow: '#5EEAD4',
    hlShadow: '#FB7185',
    line1Color: '#1E293B',
    hlBg: '#FEF08A',
    hlColor: '#BE123C',
    panelBg: '#ECFDF5',
    mythBg: '#FFF1F2',
    mythPill: '#F43F5E',
    truthBg: '#ECFDF5',
    truthPill: '#14B8A6',
    formulaBg: '#134E4A',
    formulaShadow: '#FB7185',
    formulaTagBg: '#FEF08A',
    formulaTagColor: '#134E4A',
    formulaText: '#FEF08A',
    formulaResult: '#FECDD3',
    footerColor: '#475569',
    panelRadius: '18px',
    cardRadius: '14px'
  },
  chibi_cat_lab: {
    bg: '#EFF8FF',
    bgImage: 'radial-gradient(circle at 14% 12%, rgba(56, 189, 248, 0.24) 0%, transparent 44%), radial-gradient(circle at 88% 88%, rgba(253, 224, 71, 0.24) 0%, transparent 45%), radial-gradient(rgba(29, 78, 216, 0.085) 0.9px, transparent 0.9px)',
    outerBorder: 'rgba(29, 78, 216, 0.18)',
    tagBg: '#F97316',
    tagColor: '#FFFFFF',
    stampBg: '#FEF08A',
    stampColor: '#1E3A8A',
    border: '#0F172A',
    panelBorder: '#0F172A',
    shadow: '#1D4ED8',
    hlShadow: '#0F172A',
    line1Color: '#0F172A',
    hlBg: '#FDE047',
    hlColor: '#1D4ED8',
    panelBg: '#BAE6FD',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#059669',
    formulaBg: '#0F172A',
    formulaShadow: '#38BDF8',
    formulaTagBg: '#38BDF8',
    formulaTagColor: '#0F172A',
    formulaText: '#FDE047',
    formulaResult: '#7DD3FC',
    footerColor: '#1E3A8A',
    panelRadius: '14px',
    cardRadius: '11px'
  },
  q_teacher: {
    bg: '#122B24',
    bgImage: 'radial-gradient(circle at 50% 42%, rgba(255, 255, 255, 0.065) 0%, transparent 62%), radial-gradient(rgba(255, 255, 255, 0.06) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(253, 224, 71, 0.28)',
    tagBg: '#F59E0B',
    tagColor: '#122B24',
    stampBg: '#1E3F35',
    stampColor: '#FDE68A',
    border: '#0F172A',
    panelBorder: '#FEF3C7',
    shadow: '#091814',
    hlShadow: '#F59E0B',
    line1Color: '#FFFFFF',
    hlBg: '#FFE14D',
    hlColor: '#B91C1C',
    panelBg: '#1A3A31',
    mythBg: '#FFF1F2',
    mythPill: '#E11D48',
    truthBg: '#ECFDF5',
    truthPill: '#059669',
    formulaBg: '#0B1D18',
    formulaShadow: '#F59E0B',
    formulaTagBg: '#F59E0B',
    formulaTagColor: '#0B1D18',
    formulaText: '#FFE14D',
    formulaResult: '#6EE7B7',
    footerColor: '#D1FAE5',
    panelRadius: '13px',
    cardRadius: '10px'
  },
  shiba_detective: {
    bg: '#FDF6EC',
    bgImage: 'radial-gradient(circle at 14% 10%, rgba(251, 146, 60, 0.20) 0%, transparent 44%), radial-gradient(circle at 86% 90%, rgba(180, 83, 9, 0.14) 0%, transparent 45%), radial-gradient(rgba(69, 26, 3, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(180, 83, 9, 0.22)',
    tagBg: '#C2410C',
    tagColor: '#FFFFFF',
    border: '#451A03',
    panelBorder: '#451A03',
    shadow: '#9A3412',
    hlShadow: '#451A03',
    line1Color: '#451A03',
    hlBg: '#FDE68A',
    hlColor: '#9A3412',
    panelBg: '#FFEDD5',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#059669',
    formulaBg: '#451A03',
    formulaShadow: '#F59E0B',
    formulaTagBg: '#FDE68A',
    formulaTagColor: '#451A03',
    formulaText: '#FDE68A',
    formulaResult: '#FED7AA',
    footerColor: '#78350F',
    panelRadius: '14px',
    cardRadius: '10px'
  },
  panda_kungfu: {
    bg: '#FAF6EE',
    bgImage: 'radial-gradient(circle at 15% 10%, rgba(220, 38, 38, 0.14) 0%, transparent 42%), radial-gradient(circle at 88% 88%, rgba(15, 118, 110, 0.18) 0%, transparent 45%), radial-gradient(rgba(28, 25, 23, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(15, 118, 110, 0.22)',
    tagBg: '#DC2626',
    tagColor: '#FFFFFF',
    border: '#1C1917',
    panelBorder: '#1C1917',
    shadow: '#0F766E',
    hlShadow: '#1C1917',
    line1Color: '#1C1917',
    hlBg: '#FEF08A',
    hlColor: '#B91C1C',
    panelBg: '#CCFBF1',
    mythBg: '#FFE4E6',
    mythPill: '#DC2626',
    truthBg: '#D1FAE5',
    truthPill: '#0F766E',
    formulaBg: '#1C1917',
    formulaShadow: '#0F766E',
    formulaTagBg: '#FDE047',
    formulaTagColor: '#1C1917',
    formulaText: '#FEF08A',
    formulaResult: '#5EEAD4',
    footerColor: '#0F766E',
    panelRadius: '14px',
    cardRadius: '10px'
  },
  astro_bunny: {
    bg: '#131836',
    bgImage: 'radial-gradient(circle at 22% 16%, rgba(168, 85, 247, 0.26) 0%, transparent 46%), radial-gradient(circle at 84% 82%, rgba(56, 189, 248, 0.22) 0%, transparent 48%), radial-gradient(rgba(255, 255, 255, 0.14) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(192, 132, 252, 0.36)',
    tagBg: '#A855F7',
    tagColor: '#FFFFFF',
    border: '#0B1026',
    panelBorder: '#E2E8F0',
    shadow: '#090D1F',
    hlShadow: '#A855F7',
    line1Color: '#FFFFFF',
    hlBg: '#FDE047',
    hlColor: '#581C87',
    panelBg: '#1E2552',
    mythBg: '#FFF1F2',
    mythPill: '#E11D48',
    truthBg: '#ECFDF5',
    truthPill: '#10B981',
    formulaBg: '#090D22',
    formulaShadow: '#A855F7',
    formulaTagBg: '#FDE047',
    formulaTagColor: '#090D22',
    formulaText: '#FDE047',
    formulaResult: '#7DD3FC',
    footerColor: '#E2E8F0',
    panelRadius: '16px',
    cardRadius: '12px'
  },
  pixel_robot: {
    bg: '#ECFDF5',
    bgImage: 'radial-gradient(circle at 14% 12%, rgba(79, 70, 229, 0.14) 0%, transparent 42%), radial-gradient(circle at 86% 88%, rgba(16, 185, 129, 0.20) 0%, transparent 46%), radial-gradient(rgba(15, 23, 42, 0.08) 0.85px, transparent 0.85px)',
    outerBorder: 'rgba(79, 70, 229, 0.22)',
    tagBg: '#4F46E5',
    tagColor: '#FFFFFF',
    border: '#0F172A',
    panelBorder: '#0F172A',
    shadow: '#10B981',
    hlShadow: '#0F172A',
    line1Color: '#0F172A',
    hlBg: '#BEF264',
    hlColor: '#312E81',
    panelBg: '#E0E7FF',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#059669',
    formulaBg: '#0F172A',
    formulaShadow: '#4F46E5',
    formulaTagBg: '#BEF264',
    formulaTagColor: '#0F172A',
    formulaText: '#BEF264',
    formulaResult: '#67E8F9',
    footerColor: '#312E81',
    panelRadius: '12px',
    cardRadius: '8px'
  },
  glasses_boy: {
    bg: '#F8FAFC',
    bgImage: 'radial-gradient(circle at 14% 10%, rgba(244, 63, 94, 0.14) 0%, transparent 42%), radial-gradient(circle at 88% 88%, rgba(59, 130, 246, 0.16) 0%, transparent 46%), radial-gradient(rgba(15, 23, 42, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(15, 23, 42, 0.16)',
    tagBg: '#F43F5E',
    tagColor: '#FFFFFF',
    border: '#0F172A',
    panelBorder: '#0F172A',
    shadow: '#0F172A',
    hlShadow: '#F43F5E',
    line1Color: '#0F172A',
    hlBg: '#FEF08A',
    hlColor: '#BE123C',
    panelBg: '#DBEAFE',
    mythBg: '#FFE4E6',
    mythPill: '#F43F5E',
    truthBg: '#DCFCE7',
    truthPill: '#059669',
    formulaBg: '#0F172A',
    formulaShadow: '#F43F5E',
    formulaTagBg: '#FEF08A',
    formulaTagColor: '#0F172A',
    formulaText: '#FEF08A',
    formulaResult: '#93C5FD',
    footerColor: '#334155',
    panelRadius: '13px',
    cardRadius: '10px'
  },
  sporty_girl: {
    bg: '#FEFCE8',
    bgImage: 'radial-gradient(circle at 12% 10%, rgba(225, 29, 72, 0.16) 0%, transparent 42%), radial-gradient(circle at 88% 90%, rgba(250, 204, 21, 0.28) 0%, transparent 46%), radial-gradient(rgba(24, 24, 27, 0.07) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(225, 29, 72, 0.20)',
    tagBg: '#E11D48',
    tagColor: '#FFFFFF',
    border: '#18181B',
    panelBorder: '#18181B',
    shadow: '#18181B',
    hlShadow: '#E11D48',
    line1Color: '#18181B',
    hlBg: '#FDE047',
    hlColor: '#9F1239',
    panelBg: '#FEF3C7',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#16A34A',
    formulaBg: '#18181B',
    formulaShadow: '#E11D48',
    formulaTagBg: '#FDE047',
    formulaTagColor: '#18181B',
    formulaText: '#FDE047',
    formulaResult: '#FDA4AF',
    footerColor: '#3F3F46',
    panelRadius: '13px',
    cardRadius: '10px'
  },
  fox_alchemist: {
    bg: '#F5F3FF',
    bgImage: 'radial-gradient(circle at 15% 10%, rgba(124, 58, 237, 0.16) 0%, transparent 44%), radial-gradient(circle at 86% 88%, rgba(245, 158, 11, 0.22) 0%, transparent 46%), radial-gradient(rgba(76, 29, 149, 0.07) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(124, 58, 237, 0.22)',
    tagBg: '#7C3AED',
    tagColor: '#FFFFFF',
    border: '#2E1065',
    panelBorder: '#2E1065',
    shadow: '#D97706',
    hlShadow: '#2E1065',
    line1Color: '#2E1065',
    hlBg: '#FDE68A',
    hlColor: '#6D28D9',
    panelBg: '#EDE9FE',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#059669',
    formulaBg: '#2E1065',
    formulaShadow: '#F59E0B',
    formulaTagBg: '#FDE68A',
    formulaTagColor: '#2E1065',
    formulaText: '#FDE68A',
    formulaResult: '#C4B5FD',
    footerColor: '#4C1D95',
    panelRadius: '16px',
    cardRadius: '12px'
  },
  chibi_bear: {
    bg: '#FAF5EE',
    bgImage: 'radial-gradient(circle at 15% 10%, rgba(21, 128, 61, 0.14) 0%, transparent 44%), radial-gradient(circle at 86% 90%, rgba(217, 119, 6, 0.18) 0%, transparent 46%), radial-gradient(rgba(67, 20, 7, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(21, 128, 61, 0.20)',
    tagBg: '#15803D',
    tagColor: '#FFFFFF',
    border: '#431407',
    panelBorder: '#431407',
    shadow: '#B45309',
    hlShadow: '#431407',
    line1Color: '#431407',
    hlBg: '#FDE68A',
    hlColor: '#166534',
    panelBg: '#FEF3C7',
    mythBg: '#FFE4E6',
    mythPill: '#E11D48',
    truthBg: '#DCFCE7',
    truthPill: '#15803D',
    formulaBg: '#431407',
    formulaShadow: '#15803D',
    formulaTagBg: '#FDE68A',
    formulaTagColor: '#431407',
    formulaText: '#FDE68A',
    formulaResult: '#86EFAC',
    footerColor: '#7C2D12',
    panelRadius: '18px',
    cardRadius: '14px'
  },
  mecha_kid: {
    bg: '#0B172A',
    bgImage: 'radial-gradient(circle at 20% 14%, rgba(6, 182, 212, 0.24) 0%, transparent 46%), radial-gradient(circle at 86% 86%, rgba(59, 130, 246, 0.22) 0%, transparent 46%), radial-gradient(rgba(165, 243, 252, 0.12) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(34, 211, 238, 0.34)',
    tagBg: '#06B6D4',
    tagColor: '#082F49',
    border: '#020617',
    panelBorder: '#CBD5E1',
    shadow: '#020617',
    hlShadow: '#06B6D4',
    line1Color: '#FFFFFF',
    hlBg: '#67E8F9',
    hlColor: '#0C4A6E',
    panelBg: '#132642',
    mythBg: '#FFF1F2',
    mythPill: '#E11D48',
    truthBg: '#ECFDF5',
    truthPill: '#10B981',
    formulaBg: '#020617',
    formulaShadow: '#06B6D4',
    formulaTagBg: '#67E8F9',
    formulaTagColor: '#020617',
    formulaText: '#67E8F9',
    formulaResult: '#FDE047',
    footerColor: '#A5F3FC',
    panelRadius: '11px',
    cardRadius: '8px'
  },
  female_teacher: {
    bg: '#FBF7F2',
    bgImage: 'radial-gradient(circle at 14% 10%, rgba(159, 18, 57, 0.12) 0%, transparent 44%), radial-gradient(circle at 86% 88%, rgba(20, 83, 45, 0.14) 0%, transparent 46%), radial-gradient(rgba(20, 83, 45, 0.065) 0.75px, transparent 0.75px)',
    outerBorder: 'rgba(159, 18, 57, 0.20)',
    tagBg: '#9F1239',
    tagColor: '#FFFFFF',
    border: '#14532D',
    panelBorder: '#14532D',
    shadow: '#14532D',
    hlShadow: '#9F1239',
    line1Color: '#14532D',
    hlBg: '#FEF08A',
    hlColor: '#881337',
    panelBg: '#DCFCE7',
    mythBg: '#FFE4E6',
    mythPill: '#BE123C',
    truthBg: '#DCFCE7',
    truthPill: '#15803D',
    formulaBg: '#14532D',
    formulaShadow: '#9F1239',
    formulaTagBg: '#FEF08A',
    formulaTagColor: '#14532D',
    formulaText: '#FEF08A',
    formulaResult: '#FDE68A',
    footerColor: '#166534',
    panelRadius: '14px',
    cardRadius: '10px'
  }
};

function buildAnimeCoverHtml(data, sceneDataUri, styleName = 'campus_boy') {
  const lessonData = data.lessonData || {};
  const ac = lessonData.animeCover || {};
  const mc = lessonData.momentsCard || {};
  const theme = ANIME_THEMES[ALLOWED_ANIME_STYLES.has(styleName) ? styleName : 'campus_boy'];
  const badge = ac.badge || `${data.lesson || '初中'}物理 · 1图秒懂`;
  const line1 = ac.line1 || data.title || '这道典型物理题';
  const highlightLine = ac.highlightLine || mc.highlightWord || mc.headline || '到底错在哪里？';
  const bubble = ac.bubble || '咦？换个问法，咋就不会算了？';
  const wrongShort = ac.wrongShort || mc.wrongMyth || (data.mistakes?.[0] || '直接凭直觉套公式');
  const rightShort = ac.rightShort || mc.rightRule || (data.methods?.[0] || '先找准条件再列公式');
  const firstFormula = ac.formula || lessonData.formulasAndUnits?.[0]?.expr || mc.steps?.[0]?.formula || '先判条件再列式';
  const formulaResult = ac.formulaResult || mc.takeaway || '用对这一招，一类题都会！';
  const footer = ac.footer || '一次只记这 1 招 ✨ 下次考到直接秒！';

  const l1Size = line1.length > 13 ? 25 : line1.length > 11 ? 28 : 31;
  const hlSize = highlightLine.length > 11 ? 30 : highlightLine.length > 9 ? 34 : 38;
  const formulaLong = firstFormula.length > 16 || formulaResult.length > 16;

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 540px;
      height: 675px;
      overflow: hidden;
      font-family: "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif;
      background: ${theme.bg};
      color: #161B26;
    }
    #card.cover-canvas {
      position: relative;
      width: 540px;
      height: 675px;
      padding: 43px 25px 19px;
      background-color: ${theme.bg};
      background-image: ${theme.bgImage};
      background-size: 100% 100%, 100% 100%, 9px 9px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    #card.cover-canvas::before {
      content: "";
      position: absolute;
      inset: 8px;
      border: 1.5px solid ${theme.outerBorder};
      border-radius: 14px;
      pointer-events: none;
    }
    .top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      position: relative;
      z-index: 2;
    }
    .tag-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: ${theme.tagBg};
      color: ${theme.tagColor};
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.25px;
      padding: 4.5px 11px;
      border-radius: 999px;
      border: 1.5px solid ${theme.border};
      box-shadow: 2px 2px 0 ${theme.shadow};
    }
    .headline-box {
      margin-top: 9px;
      position: relative;
      z-index: 2;
    }
    .headline-line1 {
      font-size: ${l1Size}px;
      font-weight: 900;
      line-height: 1.15;
      color: ${theme.line1Color};
      letter-spacing: -0.25px;
    }
    .headline-line2 {
      margin-top: 5px;
      font-size: ${hlSize}px;
      font-weight: 900;
      line-height: 1.12;
      color: ${theme.hlColor};
      display: flex;
      align-items: center;
    }
    .hl-mark {
      position: relative;
      display: inline-block;
      padding: 1px 9px 2px;
      background: ${theme.hlBg};
      border: 2px solid ${theme.border};
      border-radius: 9px;
      box-shadow: 3px 3px 0 ${theme.hlShadow};
      color: ${theme.hlColor};
    }
    .comic-panel {
      position: relative;
      margin-top: 11px;
      height: 278px;
      border-radius: ${theme.panelRadius};
      border: 2px solid ${theme.panelBorder};
      box-shadow: 4px 4px 0 ${theme.shadow};
      overflow: hidden;
      background: ${theme.panelBg};
    }
    .comic-panel img.hero {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 22%;
      display: block;
    }
    .speech-bubble {
      position: absolute;
      top: 12px;
      left: 13px;
      background: #FFFFFF;
      border: 2px solid #161B26;
      border-radius: 12px;
      padding: 8px 12px;
      box-shadow: 2.5px 2.5px 0 #161B26;
      font-size: 13px;
      font-weight: 900;
      line-height: 1.38;
      color: #161B26;
      max-width: 196px;
    }
    .bubble-tail {
      position: absolute;
      bottom: -12px;
      right: 23px;
      width: 17px;
      height: 13px;
    }
    .bottom-knowledge {
      margin-top: 10px;
      display: flex;
      flex-direction: column;
      gap: 9px;
      position: relative;
      z-index: 2;
    }
    .compare-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 9px;
    }
    .mini-card {
      border-radius: ${theme.cardRadius};
      border: 2px solid ${theme.border};
      padding: 8.5px 11px;
      box-shadow: 2.5px 2.5px 0 ${theme.shadow};
      display: flex;
      flex-direction: column;
      gap: 4.5px;
    }
    .mini-card.myth { background: ${theme.mythBg}; }
    .mini-card.truth { background: ${theme.truthBg}; }
    .mini-pill {
      display: inline-flex;
      align-items: center;
      align-self: flex-start;
      font-size: 10.5px;
      font-weight: 900;
      padding: 2px 7px;
      border-radius: 5px;
      border: 1.5px solid #161B26;
      color: #FFFFFF;
    }
    .mini-card.myth .mini-pill { background: ${theme.mythPill}; }
    .mini-card.truth .mini-pill { background: ${theme.truthPill}; }
    .mini-body {
      font-size: 12.8px;
      font-weight: 800;
      line-height: 1.32;
      color: #161B26;
    }
    .mini-body sub, .mini-body sup { font-size: 8.8px; }
    .formula-banner {
      background: ${theme.formulaBg};
      color: #FFFFFF;
      border-radius: ${theme.cardRadius};
      border: 2px solid ${theme.panelBorder};
      box-shadow: 3px 3px 0 ${theme.formulaShadow};
      padding: 9.5px 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .formula-left {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: ${formulaLong ? 14.5 : 17}px;
      font-weight: 900;
      color: ${theme.formulaText};
      white-space: nowrap;
    }
    .formula-left sub, .formula-left sup { font-size: 9.5px; }
    .formula-tag {
      background: ${theme.formulaTagBg};
      color: ${theme.formulaTagColor};
      font-size: 10px;
      font-weight: 900;
      padding: 2.5px 6px;
      border-radius: 5px;
    }
    .formula-right {
      font-size: ${formulaLong ? 12.5 : 14}px;
      font-weight: 800;
      color: ${theme.formulaResult};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .formula-right sub, .formula-right sup { font-size: 9px; }
    .footer-hint {
      text-align: center;
      font-size: 11.5px;
      font-weight: 800;
      color: ${theme.footerColor};
      padding-top: 2px;
      letter-spacing: 0.15px;
    }
  </style></head><body>
    <div id="card" class="cover-canvas">
      <div>
        <div class="top-row">
          <div class="tag-pill">⚡ ${formatPhysicsHtml(badge)}</div>
        </div>
        <div class="headline-box">
          <div class="headline-line1">${formatPhysicsHtml(line1)}</div>
          <div class="headline-line2"><span class="hl-mark">${formatPhysicsHtml(highlightLine)}</span></div>
        </div>
        <div class="comic-panel">
          <img class="hero" src="${sceneDataUri}" alt="原创矢量物理示意图" />
          <div class="speech-bubble">
            ${formatPhysicsHtml(bubble)}
            <svg class="bubble-tail" viewBox="0 0 34 26" fill="none">
              <path d="M4 0 L30 23 L19 0 Z" fill="#FFFFFF" stroke="#161B26" stroke-width="3.5" stroke-linejoin="round"/>
              <line x1="2" y1="0" x2="22" y2="0" stroke="#FFFFFF" stroke-width="5"/>
            </svg>
          </div>
        </div>
      </div>
      <div class="bottom-knowledge">
        <div class="compare-grid">
          <div class="mini-card myth">
            <div class="mini-pill">✕ 直觉踩坑</div>
            <div class="mini-body">${formatPhysicsHtml(wrongShort)}</div>
          </div>
          <div class="mini-card truth">
            <div class="mini-pill">✓ 关键真相</div>
            <div class="mini-body">${formatPhysicsHtml(rightShort)}</div>
          </div>
        </div>
        <div class="formula-banner">
          <div class="formula-left">
            <span class="formula-tag">1个公式</span>
            <span>${formatPhysicsHtml(firstFormula)}</span>
          </div>
          <div class="formula-right">${formatPhysicsHtml(formulaResult)}</div>
        </div>
        <div class="footer-hint">${formatPhysicsHtml(footer)}</div>
      </div>
    </div>
  </body></html>`;
}

function buildMomentsHtml(data, mode = 'normal') {
  const compact = mode === 'compact' || mode === 'tight';
  const tight = mode === 'tight';
  const lessonData = data.lessonData || {};
  const mc = lessonData.momentsCard || {};
  const diagram = mc.diagramKind
    ? {...(lessonData.diagram || {}), kind: mc.diagramKind}
    : (lessonData.diagram || null);
  const kicker = mc.kicker || data.title || '课堂一问';
  const headline = mc.headline || data.hook || data.title;
  const highlightWord = mc.highlightWord || '';
  const subline = mc.subline || lessonData.coreConflict || '';
  const wrongMyth = mc.wrongMyth || mc.mistakeTip || '';
  const rightRule = mc.rightRule || mc.takeaway || '';
  const steps = (Array.isArray(mc.steps) && mc.steps.length
    ? mc.steps
    : (data.methods || []).slice(0, 3).map((t, i) => ({tag: '第' + (i + 1) + '步', text: t, formula: ''}))).slice(0, 3);
  const takeaway = mc.takeaway || mc.mistakeTip || '';
  const stepCols = steps.length === 2 ? '1fr 1fr' : '1fr';

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    #card {
      width: 540px;
      background: #F6F3EB;
      color: #1E293B;
      font-family: "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif;
    }
    .hero {
      background: linear-gradient(135deg, #131E29 0%, #1C2D3E 100%);
      color: #FAF8F5;
      padding: ${tight ? '14px 20px 14px' : compact ? '16px 22px 16px' : '20px 24px 20px'};
      border-top: 5px solid #F59E0B;
      position: relative;
      overflow: hidden;
    }
    .hero::after {
      content: "";
      position: absolute;
      right: -30px;
      top: -30px;
      width: 150px;
      height: 150px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(245,158,11,0.16) 0%, rgba(245,158,11,0) 70%);
      pointer-events: none;
    }
    .top-bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: ${tight ? '8px' : '10px'}; }
    .brand-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: rgba(245,158,11,0.18); border: 1px solid rgba(251,191,36,0.45); color: #FCD34D; font-size: 11.5px; font-weight: 700; letter-spacing: .03em; }
    .kicker { display: inline-block; padding: 3px 10px; border-radius: 6px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.22); color: #F1F5F9; font-size: 11.5px; font-weight: 700; }
    h1 { font-family: "Songti SC", "PingFang SC", serif; font-size: ${tight ? '24px' : compact ? '27px' : '30px'}; line-height: 1.24; font-weight: 800; color: #FFFFFF; letter-spacing: -0.01em; }
    h1 .hl { color: #FBBF24; text-decoration: underline; text-decoration-color: rgba(251,191,36,0.45); text-underline-offset: 4px; text-decoration-thickness: 3px; }
    .subline { margin-top: ${tight ? '5px' : '7px'}; font-size: ${tight ? '12.5px' : '13.5px'}; line-height: 1.42; color: #CBD5E1; padding-left: 10px; border-left: 3px solid #F59E0B; }

    .body-area { padding: ${tight ? '10px 16px 12px' : compact ? '12px 18px 14px' : '14px 20px 16px'}; }
    .diagram-stage {
      background: #FFFFFF;
      border-radius: 14px;
      border: 1px solid #DFD5C3;
      padding: ${tight ? '7px 8px' : '9px 10px'};
      box-shadow: 0 6px 18px rgba(19,30,41,0.06);
    }
    .stage-label { display: flex; justify-content: space-between; font-size: 11px; font-weight: 800; color: #64748B; letter-spacing: .04em; margin-bottom: 4px; padding: 0 4px; }
    .compare-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${tight ? '8px' : '10px'};
      margin-top: ${tight ? '8px' : '10px'};
    }
    .cmp-box { border-radius: 10px; padding: ${tight ? '7px 9px' : '9px 11px'}; font-size: ${tight ? '12px' : '12.8px'}; line-height: 1.38; }
    .cmp-bad { background: #FEF2F2; border: 1px solid #FECACA; color: #7F1D1D; }
    .cmp-good { background: #ECFDF5; border: 1px solid #A7F3D0; color: #065F46; }
    .cmp-head { font-size: 11px; font-weight: 800; margin-bottom: 3px; letter-spacing: .03em; }

    .steps-grid {
      display: grid;
      grid-template-columns: ${stepCols};
      gap: ${tight ? '6px' : '8px'};
      margin-top: ${tight ? '8px' : '10px'};
    }
    .step-card {
      background: #FFFFFF;
      border: 1px solid #E2D9C8;
      border-radius: 10px;
      padding: ${tight ? '7px 10px' : '9px 12px'};
      display: flex;
      gap: 9px;
      align-items: flex-start;
      box-shadow: 0 2px 8px rgba(19,30,41,0.03);
    }
    .step-num {
      flex: 0 0 22px;
      height: 22px;
      border-radius: 6px;
      background: #FEF3C7;
      color: #B45309;
      font-family: "Baskerville", Georgia, serif;
      font-size: 13px;
      font-weight: 800;
      display: grid;
      place-items: center;
      margin-top: 1px;
    }
    .step-tag { font-size: 11.5px; font-weight: 800; color: #B45309; margin-bottom: 1px; }
    .step-text { font-size: ${tight ? '12.2px' : '13px'}; line-height: 1.38; color: #1E293B; }
    .step-formula { display: inline-block; margin-top: 3px; padding: 1px 7px; border-radius: 4px; background: #FFFBEB; border: 1px solid #FDE68A; color: #92400E; font-family: "Baskerville", "PingFang SC", serif; font-weight: 700; font-size: 12px; }

    .bottom-bar {
      background: #1B2735;
      color: #F8FAFC;
      padding: ${tight ? '8px 18px' : '10px 22px'};
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border-top: 2px solid #F59E0B;
    }
    .takeaway-text { font-size: ${tight ? '12px' : '12.5px'}; line-height: 1.38; color: #FDE68A; font-weight: 600; }
    .sig { font-size: 11px; color: #94A3B8; white-space: nowrap; font-weight: 600; }
  </style></head><body><main id="card">
    <header class="hero">
      <div class="top-bar">
        <span class="brand-pill">张老师物理${data.lesson ? ' · ' + esc(data.lesson) : ''}</span>
        <span class="kicker">${esc(kicker)}</span>
      </div>
      <h1>${formatHeadlineWithHighlight(headline, highlightWord)}</h1>
      ${subline ? `<p class="subline">${formatPhysicsHtml(subline)}</p>` : ''}
    </header>
    <section class="body-area">
      ${diagram ? `<div class="diagram-stage"><div class="stage-label"><span>课堂关键图解</span><span>一看就懂</span></div>${renderSvgDiagram(diagram, 'moments')}</div>` : ''}
      ${(wrongMyth || rightRule) ? `
        <div class="compare-row">
          <div class="cmp-box cmp-bad"><div class="cmp-head">✕ 直觉最易踩坑</div><div>${formatPhysicsHtml(wrongMyth || mc.mistakeTip || '')}</div></div>
          <div class="cmp-box cmp-good"><div class="cmp-head">✓ 一招稳拿判断</div><div>${formatPhysicsHtml(rightRule || mc.takeaway || '')}</div></div>
        </div>
      ` : ''}
      <div class="steps-grid">
        ${steps.map((s, i) => `
          <div class="step-card">
            <div class="step-num">0${i + 1}</div>
            <div>
              <div class="step-tag">${esc(s.tag || '步骤' + (i + 1))}</div>
              <div class="step-text">${formatPhysicsHtml(s.text)}</div>
              ${s.formula ? `<div class="step-formula">${formatPhysicsHtml(s.formula)}</div>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    </section>
    <footer class="bottom-bar">
      <div class="takeaway-text">${formatPhysicsHtml(takeaway || '收藏这张卡，做题前先定方向再动笔。')}</div>
      <div class="sig">初中物理课堂</div>
    </footer>
  </main></body></html>`;
}

function formatStudyItemHtml(value) {
  const raw = String(value ?? '').trim();
  const match = raw.match(/^([\p{Script=Han}A-Za-z0-9]{2,9}[：:])\s*(.+)$/u);
  if (!match) return formatPhysicsHtml(raw);
  return `<strong class="lead">${formatPhysicsHtml(match[1])}</strong>${formatPhysicsHtml(match[2])}`;
}

function renderVideoDiagramSvg(kind = 'method') {
  const normalized = ({
    heat: 'heat_specific',
    buoyancy_liquid: 'buoyancy',
    force_pressure: 'force',
    optics_reflect: 'optics',
    steps_flow: 'method'
  })[kind] || kind || 'method';
  const uid = 'vk_' + normalized.replace(/[^a-z0-9]/gi, '');
  const ink = '#0F2937';
  const muted = '#476475';
  const blue = '#0284C7';
  const teal = '#0F766E';
  const amber = '#D97706';
  const red = '#DC2626';
  const bg = '#FFFFFF';
  const border = '#CBE7F1';
  const subTight = (t) => `<tspan dy="3" font-size="9.5" font-weight="700">${t}</tspan><tspan dy="-3"></tspan>`;

  if (normalized === 'bottom_pressure') {
    return `<svg viewBox="0 0 380 156" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="沉底物块与有效截面积示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="152" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="144" rx="9" fill="url(#grid-${uid})"/>
      <!-- Sunken Object (fully submerged on bottom below water line y=46) -->
      <rect x="22" y="46" width="126" height="78" fill="#E0F2FE"/>
      <path d="M22 20 L22 124 L148 124 L148 20" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="22" y1="46" x2="148" y2="46" stroke="${blue}" stroke-width="2.4"/>
      <rect x="96" y="64" width="40" height="58" rx="5" fill="#FEF3C7" stroke="${amber}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="116" y="97" text-anchor="middle" font-size="13.5" font-weight="800" fill="${ink}">物块</text>
      <line x1="44" y1="47" x2="44" y2="123" stroke="${teal}" stroke-width="2.2"/>
      <polygon points="44,47 40,55 48,55" fill="${teal}"/>
      <polygon points="44,123 40,115 48,115" fill="${teal}"/>
      <text x="52" y="89" font-size="12.5" font-weight="800" fill="${teal}">水深 h</text>
      <text x="85" y="142" text-anchor="middle" font-size="12" font-weight="700" fill="${blue}">S${subTight('有效')} = S${subTight('容')} − S${subTight('物')}</text>
      <rect x="164" y="16" width="202" height="124" rx="10" fill="#F0F9FF" stroke="#7DD3FC" stroke-width="1.3"/>
      <text x="176" y="41" font-size="13.5" font-weight="800" fill="${blue}">沉底先算剩余面积</text>
      <text x="176" y="68" font-size="12.5" font-weight="700" fill="${ink}">1. h = V${subTight('水')} ÷ S${subTight('有效')}</text>
      <text x="176" y="95" font-size="12.5" font-weight="700" fill="${ink}">2. p = ρ${subTight('液')} g h</text>
      <text x="176" y="122" font-size="12" font-weight="600" fill="${muted}">物块占底，水走剩余面</text>
    </svg>`;
  }

  if (normalized === 'liquid_pressure') {
    return `<svg viewBox="0 0 380 156" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="液体压强只看密度与深度示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="152" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="144" rx="9" fill="url(#grid-${uid})"/>
      <rect x="24" y="44" width="124" height="84" fill="#E0F2FE"/>
      <path d="M24 22 L24 128 L148 128 L148 22" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="24" y1="44" x2="148" y2="44" stroke="${blue}" stroke-width="2.4"/>
      <text x="86" y="34" text-anchor="middle" font-size="12.5" font-weight="700" fill="${blue}">自由液面</text>
      <circle cx="86" cy="100" r="5" fill="${red}"/>
      <line x1="86" y1="44" x2="86" y2="100" stroke="${teal}" stroke-width="2.2" stroke-dasharray="4 3"/>
      <text x="95" y="77" font-size="13" font-weight="800" fill="${teal}">深度 h</text>
      <rect x="164" y="18" width="202" height="120" rx="10" fill="#ECFDF5" stroke="#6EE7B7" stroke-width="1.3"/>
      <text x="176" y="43" font-size="13.5" font-weight="800" fill="${teal}">只看密度 ρ${subTight('液')} 与深度 h</text>
      <text x="176" y="72" font-size="14.5" font-weight="800" fill="${ink}">p = ρ${subTight('液')} g h</text>
      <text x="176" y="99" font-size="12.5" font-weight="600" fill="${muted}">• h 从液面竖直向下量</text>
      <text x="176" y="122" font-size="12.5" font-weight="600" fill="${muted}">• 与容器形状、底面积无关</text>
    </svg>`;
  }

  if (normalized === 'buoyancy') {
    return `<svg viewBox="0 0 380 156" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="浮力受力与阿基米德原理示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="152" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="144" rx="9" fill="url(#grid-${uid})"/>
      <rect x="22" y="54" width="126" height="74" fill="#E0F2FE"/>
      <path d="M22 22 L22 128 L148 128 L148 22" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="22" y1="54" x2="148" y2="54" stroke="${blue}" stroke-width="2.2"/>
      <rect x="58" y="40" width="54" height="44" rx="6" fill="#FEF3C7" stroke="${amber}" stroke-width="2"/>
      <line x1="85" y1="62" x2="85" y2="20" stroke="${teal}" stroke-width="2.8"/>
      <polygon points="85,14 80,24 90,24" fill="${teal}"/>
      <text x="95" y="27" font-size="13" font-weight="800" fill="${teal}">F${subTight('浮')}</text>
      <line x1="85" y1="62" x2="85" y2="108" stroke="${red}" stroke-width="2.8"/>
      <polygon points="85,114 80,104 90,104" fill="${red}"/>
      <text x="95" y="110" font-size="13" font-weight="800" fill="${red}">G${subTight('物')}</text>
      <rect x="164" y="18" width="202" height="120" rx="10" fill="#F0F9FF" stroke="#7DD3FC" stroke-width="1.3"/>
      <text x="176" y="43" font-size="13.5" font-weight="800" fill="${blue}">浮力两条主力思路</text>
      <text x="176" y="71" font-size="12.5" font-weight="700" fill="${ink}">• 漂浮/悬浮：F${subTight('浮')} = G${subTight('物')}</text>
      <text x="176" y="97" font-size="12.5" font-weight="700" fill="${ink}">• 公式法：F${subTight('浮')} = ρ${subTight('液')}gV${subTight('排')}</text>
      <text x="176" y="122" font-size="12" font-weight="600" fill="${muted}">V${subTight('排')} 只算浸在液体里部分</text>
    </svg>`;
  }

  if (normalized === 'electroscope_charge') {
    return `<svg viewBox="0 0 380 168" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="验电器接触起电与电流方向示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="164" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="156" rx="9" fill="url(#grid-${uid})"/>
      <rect x="114" y="12" width="152" height="22" rx="11" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
      <text x="190" y="27" text-anchor="middle" font-size="12.5" font-weight="700" fill="${ink}">金属棒相连 · 原子核不动</text>

      <rect x="24" y="72" width="68" height="58" rx="10" fill="url(#glassTint-${uid})" stroke="#CBD5E1" stroke-width="1.8"/>
      <line x1="58" y1="52" x2="58" y2="96" stroke="#475569" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="58" cy="46" r="17" fill="url(#goldBall-${uid})" stroke="#92400E" stroke-width="1.8"/>
      <text x="58" y="51" text-anchor="middle" font-size="13" font-weight="800" fill="#451A03">A(+)</text>
      <line x1="58" y1="96" x2="40" y2="120" stroke="#D97706" stroke-width="3" stroke-linecap="round"/>
      <line x1="58" y1="96" x2="76" y2="120" stroke="#D97706" stroke-width="3" stroke-linecap="round"/>
      <rect x="14" y="136" width="94" height="22" rx="11" fill="#FEF3C7" stroke="#F59E0B" stroke-width="1"/>
      <text x="61" y="151" text-anchor="middle" font-size="12" font-weight="700" fill="#92400E">A张角变小</text>

      <rect x="75" y="42" width="230" height="8" rx="4" fill="url(#metalBar-${uid})" stroke="#475569" stroke-width="1.4"/>

      <line x1="274" y1="78" x2="116" y2="78" stroke="${blue}" stroke-width="2.6" stroke-linecap="round"/>
      <polygon points="104,78 118,72 118,84" fill="${blue}"/>
      <rect x="114" y="56" width="152" height="19" rx="9" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1"/>
      <text x="190" y="69.5" text-anchor="middle" font-size="12" font-weight="800" fill="${blue}">自由电子 e⁻ (B → A)</text>

      <line x1="106" y1="106" x2="264" y2="106" stroke="${red}" stroke-width="2.6" stroke-dasharray="6 4" stroke-linecap="round"/>
      <polygon points="276,106 262,100 262,112" fill="${red}"/>
      <rect x="114" y="113" width="152" height="19" rx="9" fill="#FEF2F2" stroke="#FCA5A5" stroke-width="1"/>
      <text x="190" y="126.5" text-anchor="middle" font-size="12" font-weight="800" fill="${red}">瞬时电流 (A → B)</text>

      <rect x="288" y="72" width="68" height="58" rx="10" fill="url(#glassTint-${uid})" stroke="#CBD5E1" stroke-width="1.8"/>
      <line x1="322" y1="52" x2="322" y2="96" stroke="#475569" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="322" cy="46" r="17" fill="url(#blueBall-${uid})" stroke="#1E40AF" stroke-width="1.8"/>
      <text x="322" y="51" text-anchor="middle" font-size="14" font-weight="800" fill="#FFFFFF">B</text>
      <line x1="322" y1="96" x2="306" y2="120" stroke="${blue}" stroke-width="3" stroke-linecap="round"/>
      <line x1="322" y1="96" x2="338" y2="120" stroke="${blue}" stroke-width="3" stroke-linecap="round"/>
      <rect x="266" y="136" width="102" height="22" rx="11" fill="#EFF6FF" stroke="#60A5FA" stroke-width="1"/>
      <text x="317" y="151" text-anchor="middle" font-size="12" font-weight="700" fill="#1E40AF">B失电子张开</text>
    </svg>`;
  }

  if (normalized === 'circuit_short') {
    return `<svg viewBox="0 0 380 166" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="局部短路电流路径示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="162" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="154" rx="9" fill="url(#grid-${uid})"/>
      <rect x="34" y="42" width="312" height="88" rx="7" fill="none" stroke="${ink}" stroke-width="2.6"/>
      <line x1="72" y1="42" x2="158" y2="42" stroke="#94A3B8" stroke-width="2.6" stroke-dasharray="4 3"/>

      <rect x="166" y="120" width="48" height="20" fill="${bg}"/>
      <line x1="181" y1="117" x2="181" y2="141" stroke="${ink}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="199" y1="122" x2="199" y2="136" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>
      <text x="168" y="122" font-size="13" font-weight="800" fill="${red}">+</text>
      <text x="206" y="122" font-size="13" font-weight="800" fill="${blue}">−</text>
      <text x="190" y="154" text-anchor="middle" font-size="12" font-weight="700" fill="${muted}">电源：电流由正极出发回负极</text>

      <circle cx="115" cy="42" r="15" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.8" stroke-dasharray="3 2"/>
      <path d="M105 32 L125 52 M125 32 L105 52" stroke="#94A3B8" stroke-width="1.8"/>
      <rect x="52" y="11" width="126" height="20" rx="10" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
      <text x="115" y="25" text-anchor="middle" font-size="12" font-weight="700" fill="${muted}">L${subTight('1')} 被短路 · 不亮</text>

      <path d="M72 42 L72 78 L158 78 L158 42" fill="none" stroke="${amber}" stroke-width="3.4" stroke-linejoin="round"/>
      <circle cx="72" cy="42" r="4" fill="${amber}"/>
      <circle cx="158" cy="42" r="4" fill="${amber}"/>
      <rect x="44" y="88" width="142" height="22" rx="11" fill="#FEF3C7" stroke="${amber}" stroke-width="1.1"/>
      <text x="115" y="103" text-anchor="middle" font-size="12" font-weight="800" fill="#92400E">短路导线（全走这里）</text>

      <circle cx="268" cy="42" r="18" fill="#FEF08A" opacity="0.5"/>
      <circle cx="268" cy="42" r="15" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2.2"/>
      <path d="M258 32 L278 52 M278 32 L258 52" stroke="${teal}" stroke-width="2"/>
      <rect x="200" y="11" width="136" height="20" rx="10" fill="#ECFDF5" stroke="#6EE7B7" stroke-width="1"/>
      <text x="268" y="25" text-anchor="middle" font-size="12" font-weight="800" fill="${teal}">L${subTight('2')} 通路 · 正常亮</text>

      <polygon points="34,76 28,88 40,88" fill="${amber}"/>
      <polygon points="122,78 110,72 110,84" fill="${amber}"/>
      <polygon points="222,42 210,36 210,48" fill="${teal}"/>
      <polygon points="346,92 340,80 352,80" fill="${teal}"/>
    </svg>`;
  }

  if (normalized === 'circuit_series_parallel') {
    return `<svg viewBox="0 0 380 162" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="串联与并联电路对比示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="158" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="148" rx="9" fill="url(#grid-${uid})"/>

      <rect x="12" y="14" width="172" height="134" rx="10" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="1.2"/>
      <rect x="24" y="22" width="148" height="22" rx="11" fill="#E0F2FE"/>
      <text x="98" y="37" text-anchor="middle" font-size="12.5" font-weight="800" fill="${blue}">串联 · 1条路</text>
      <rect x="32" y="54" width="132" height="62" rx="6" fill="none" stroke="${ink}" stroke-width="2.2"/>
      <circle cx="72" cy="54" r="13" fill="url(#bulbLit-${uid})" stroke="${blue}" stroke-width="2"/>
      <text x="72" y="58" text-anchor="middle" font-size="11.5" font-weight="800" fill="${ink}">L1</text>
      <circle cx="124" cy="54" r="13" fill="url(#bulbLit-${uid})" stroke="${blue}" stroke-width="2"/>
      <text x="124" y="58" text-anchor="middle" font-size="11.5" font-weight="800" fill="${ink}">L2</text>
      <rect x="86" y="108" width="24" height="16" fill="#F0F9FF"/>
      <line x1="93" y1="106" x2="93" y2="124" stroke="${ink}" stroke-width="3"/>
      <line x1="104" y1="110" x2="104" y2="120" stroke="${ink}" stroke-width="2"/>
      <text x="98" y="139" text-anchor="middle" font-size="12" font-weight="700" fill="${ink}">I = I${subTight('1')} = I${subTight('2')} · 互影响</text>

      <rect x="196" y="14" width="172" height="134" rx="10" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1.2"/>
      <rect x="208" y="22" width="148" height="22" rx="11" fill="#D1FAE5"/>
      <text x="282" y="37" text-anchor="middle" font-size="12.5" font-weight="800" fill="${teal}">并联 · 多条支路</text>
      <rect x="216" y="54" width="132" height="62" rx="6" fill="none" stroke="${ink}" stroke-width="2.2"/>
      <line x1="216" y1="85" x2="348" y2="85" stroke="${teal}" stroke-width="2.2"/>
      <circle cx="216" cy="85" r="3.8" fill="${teal}"/>
      <circle cx="348" cy="85" r="3.8" fill="${teal}"/>
      <circle cx="282" cy="54" r="13" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2"/>
      <text x="282" y="58" text-anchor="middle" font-size="11.5" font-weight="800" fill="${ink}">L1</text>
      <circle cx="282" cy="85" r="13" fill="url(#bulbLit-${uid})" stroke="${teal}" stroke-width="2"/>
      <text x="282" y="89" text-anchor="middle" font-size="11.5" font-weight="800" fill="${ink}">L2</text>
      <rect x="270" y="108" width="24" height="16" fill="#ECFDF5"/>
      <line x1="277" y1="106" x2="277" y2="124" stroke="${ink}" stroke-width="3"/>
      <line x1="288" y1="110" x2="288" y2="120" stroke="${ink}" stroke-width="2"/>
      <text x="282" y="139" text-anchor="middle" font-size="12" font-weight="700" fill="${ink}">I = I${subTight('1')} + I${subTight('2')} · 独立</text>
    </svg>`;
  }

  if (normalized === 'circuit_power') {
    return `<svg viewBox="0 0 380 140" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="额定功率与实际功率换算桥梁图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="136" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="128" rx="9" fill="url(#grid-${uid})"/>

      <rect x="12" y="24" width="102" height="92" rx="10" fill="#F0F9FF" stroke="${blue}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="63" y="49" text-anchor="middle" font-size="13" font-weight="800" fill="${blue}">铭牌额定值</text>
      <text x="63" y="82" text-anchor="middle" font-size="14.5" font-weight="800" fill="${ink}">U${subTight('额')} , P${subTight('额')}</text>
      <text x="63" y="103" text-anchor="middle" font-size="11.5" font-weight="600" fill="${muted}">正常工作</text>

      <line x1="116" y1="70" x2="126" y2="70" stroke="${ink}" stroke-width="2.2"/>
      <polygon points="131,70 123,65 123,75" fill="${ink}"/>

      <rect x="133" y="16" width="114" height="108" rx="10" fill="#ECFDF5" stroke="${teal}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="190" y="42" text-anchor="middle" font-size="13" font-weight="800" fill="${teal}">不变桥梁 R</text>
      <text x="190" y="75" text-anchor="middle" font-size="14.5" font-weight="800" fill="${ink}">R = U${subTight('额')}² / P${subTight('额')}</text>
      <text x="190" y="103" text-anchor="middle" font-size="11.5" font-weight="600" fill="${muted}">电阻不随电压变</text>

      <line x1="249" y1="70" x2="259" y2="70" stroke="${ink}" stroke-width="2.2"/>
      <polygon points="264,70 256,65 256,75" fill="${ink}"/>

      <rect x="266" y="24" width="102" height="92" rx="10" fill="#FFFBEB" stroke="${amber}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="317" y="49" text-anchor="middle" font-size="13" font-weight="800" fill="${amber}">实际状态</text>
      <text x="317" y="82" text-anchor="middle" font-size="14.5" font-weight="800" fill="${ink}">P${subTight('实')} = U${subTight('实')}² / R</text>
      <text x="317" y="103" text-anchor="middle" font-size="11.5" font-weight="600" fill="${muted}">决定亮度</text>
    </svg>`;
  }

  if (normalized === 'heat_engine') {
    return `<svg viewBox="0 0 380 148" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="热机能量流向与效率关系图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="144" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="136" rx="9" fill="url(#grid-${uid})"/>

      <rect x="14" y="34" width="124" height="80" rx="10" fill="#FEF2F2" stroke="${red}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="76" y="61" text-anchor="middle" font-size="13" font-weight="800" fill="${red}">燃料完全放热</text>
      <text x="76" y="88" text-anchor="middle" font-size="14" font-weight="800" fill="${ink}">Q${subTight('放')} = mq</text>
      <text x="76" y="106" text-anchor="middle" font-size="11.5" font-weight="600" fill="${muted}">总输入能量</text>

      <path d="M140 62 L176 44" stroke="${teal}" stroke-width="2.6" stroke-linecap="round"/>
      <polygon points="184,40 172,39 176,49" fill="${teal}"/>
      <path d="M140 86 L176 106" stroke="#94A3B8" stroke-width="2.2" stroke-dasharray="4 3"/>
      <polygon points="184,110 176,101 172,111" fill="#94A3B8"/>

      <rect x="186" y="16" width="180" height="54" rx="9" fill="#ECFDF5" stroke="${teal}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="276" y="38" text-anchor="middle" font-size="13" font-weight="800" fill="${teal}">有用功 W${subTight('有')}（输出）</text>
      <text x="276" y="59" text-anchor="middle" font-size="13.5" font-weight="800" fill="${ink}">η = W${subTight('有')} / Q${subTight('放')}</text>

      <rect x="186" y="84" width="180" height="46" rx="9" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.4"/>
      <text x="276" y="104" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">废气带走与机件散热</text>
      <text x="276" y="122" text-anchor="middle" font-size="11.5" font-weight="600" fill="${muted}">能量损失，不计入 W${subTight('有')}</text>
    </svg>`;
  }

  if (normalized === 'heat_specific') {
    return `<svg viewBox="0 0 380 140" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="比热容控制变量比较图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="136" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="128" rx="9" fill="url(#grid-${uid})"/>

      <rect x="12" y="20" width="108" height="100" rx="10" fill="#EFF6FF" stroke="${blue}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="66" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="${blue}">控等质量 m</text>
      <text x="66" y="73" text-anchor="middle" font-size="12.5" font-weight="700" fill="${ink}">同热源看时间</text>
      <text x="66" y="99" text-anchor="middle" font-size="12" font-weight="600" fill="${muted}">即吸热 Q 相同</text>

      <line x1="122" y1="70" x2="132" y2="70" stroke="${ink}" stroke-width="2.2"/>
      <polygon points="136,70 129,65 129,75" fill="${ink}"/>

      <rect x="138" y="20" width="106" height="100" rx="10" fill="#FFFBEB" stroke="${amber}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="191" y="46" text-anchor="middle" font-size="13.5" font-weight="800" fill="${amber}">c = Q / (mΔT)</text>
      <text x="191" y="74" text-anchor="middle" font-size="12.5" font-weight="700" fill="${ink}">只比温升 ΔT</text>
      <text x="191" y="99" text-anchor="middle" font-size="12" font-weight="600" fill="${muted}">末温 ≠ 温升</text>

      <line x1="246" y1="70" x2="256" y2="70" stroke="${ink}" stroke-width="2.2"/>
      <polygon points="260,70 253,65 253,75" fill="${ink}"/>

      <rect x="262" y="20" width="106" height="100" rx="10" fill="#ECFDF5" stroke="${teal}" stroke-width="1.8" filter="url(#softShadow-${uid})"/>
      <text x="315" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="${teal}">得出结论</text>
      <text x="315" y="73" text-anchor="middle" font-size="12.5" font-weight="700" fill="${ink}">同 Q 下 ΔT 小</text>
      <text x="315" y="99" text-anchor="middle" font-size="12.5" font-weight="800" fill="${teal}">比热容 c 更大</text>
    </svg>`;
  }

  if (normalized === 'optics') {
    return `<svg viewBox="0 0 380 148" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="光的反射光路与法线作图示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="144" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="136" rx="9" fill="url(#grid-${uid})"/>

      <line x1="26" y1="118" x2="196" y2="118" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="111" y1="28" x2="111" y2="118" stroke="${muted}" stroke-width="1.8" stroke-dasharray="5 3"/>
      <line x1="38" y1="42" x2="111" y2="118" stroke="${blue}" stroke-width="2.8"/>
      <polygon points="79,85 68,82 76,74" fill="${blue}"/>
      <line x1="111" y1="118" x2="184" y2="42" stroke="${teal}" stroke-width="2.8"/>
      <polygon points="152,75 141,78 149,86" fill="${teal}"/>
      <text x="111" y="22" text-anchor="middle" font-size="12.5" font-weight="700" fill="${muted}">法线 ⊥ 镜面</text>
      <text x="48" y="35" font-size="12.5" font-weight="800" fill="${blue}">入射</text>
      <text x="164" y="35" font-size="12.5" font-weight="800" fill="${teal}">反射</text>
      <text x="111" y="136" text-anchor="middle" font-size="12" font-weight="600" fill="${muted}">反射面</text>

      <rect x="210" y="20" width="156" height="108" rx="10" fill="#F0F9FF" stroke="#7DD3FC" stroke-width="1.3"/>
      <text x="222" y="44" font-size="13.5" font-weight="800" fill="${blue}">光路作图口诀</text>
      <text x="222" y="70" font-size="12.5" font-weight="700" fill="${ink}">1. 三线共面分两旁</text>
      <text x="222" y="93" font-size="12.5" font-weight="700" fill="${ink}">2. 反射角 = 入射角</text>
      <text x="222" y="116" font-size="12" font-weight="600" fill="${muted}">先画虚线法线再定角</text>
    </svg>`;
  }

  if (normalized === 'force') {
    return `<svg viewBox="0 0 380 154" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="力学受力分析与固体压强示意图">
      ${svgDefs(uid)}
      <rect x="2" y="2" width="376" height="150" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
      <rect x="6" y="6" width="368" height="142" rx="9" fill="url(#grid-${uid})"/>

      <line x1="22" y1="116" x2="178" y2="116" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>
      <rect x="66" y="62" width="66" height="52" rx="7" fill="#FEF3C7" stroke="${amber}" stroke-width="2" filter="url(#softShadow-${uid})"/>
      <text x="99" y="93" text-anchor="middle" font-size="13" font-weight="800" fill="${ink}">对象</text>

      <line x1="99" y1="62" x2="99" y2="24" stroke="${teal}" stroke-width="2.6"/>
      <polygon points="99,17 94,27 104,27" fill="${teal}"/>
      <text x="108" y="30" font-size="12.5" font-weight="800" fill="${teal}">F${subTight('支')}</text>

      <line x1="99" y1="88" x2="99" y2="136" stroke="${red}" stroke-width="2.6"/>
      <polygon points="99,143 94,133 104,133" fill="${red}"/>
      <text x="108" y="138" font-size="12.5" font-weight="800" fill="${red}">G${subTight('物')}</text>

      <line x1="132" y1="88" x2="168" y2="88" stroke="${blue}" stroke-width="2.4"/>
      <polygon points="175,88 165,83 165,93" fill="${blue}"/>
      <text x="155" y="78" text-anchor="middle" font-size="12" font-weight="800" fill="${blue}">F${subTight('拉')}</text>

      <line x1="66" y1="88" x2="30" y2="88" stroke="${amber}" stroke-width="2.4"/>
      <polygon points="23,88 33,83 33,93" fill="${amber}"/>
      <text x="42" y="78" text-anchor="middle" font-size="12" font-weight="800" fill="${amber}">f${subTight('摩')}</text>

      <rect x="190" y="20" width="176" height="114" rx="10" fill="#ECFDF5" stroke="#6EE7B7" stroke-width="1.3"/>
      <text x="202" y="45" font-size="13.5" font-weight="800" fill="${teal}">受力分析三步走</text>
      <text x="202" y="72" font-size="12.5" font-weight="700" fill="${ink}">1. 一重二弹三摩擦</text>
      <text x="202" y="97" font-size="12.5" font-weight="700" fill="${ink}">2. 静止/匀速合力为 0</text>
      <text x="202" y="121" font-size="12" font-weight="600" fill="${muted}">压强 p = F/S 查受压面</text>
    </svg>`;
  }

  return `<svg viewBox="0 0 380 112" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="课堂解题思维三步图">
    ${svgDefs(uid)}
    <rect x="2" y="2" width="376" height="108" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.4"/>
    <rect x="6" y="6" width="368" height="100" rx="9" fill="url(#grid-${uid})"/>
    ${[
      {n: '01', t: '定对象找条件', c: blue, bg: '#F0F9FF'},
      {n: '02', t: '选规律列关系', c: teal, bg: '#ECFDF5'},
      {n: '03', t: '查单位定结论', c: amber, bg: '#FFFBEB'}
    ].map((item, idx) => {
      const x = 14 + idx * 120;
      return `
        <rect x="${x}" y="18" width="112" height="76" rx="10" fill="${item.bg}" stroke="${item.c}" stroke-width="1.6"/>
        <text x="${x + 56}" y="44" text-anchor="middle" font-size="12" font-weight="800" fill="${item.c}">STEP ${item.n}</text>
        <text x="${x + 56}" y="72" text-anchor="middle" font-size="13" font-weight="700" fill="${ink}">${item.t}</text>
        ${idx < 2 ? `<polygon points="${x + 119},56 ${x + 113},51 ${x + 113},61" fill="${muted}"/>` : ''}
      `;
    }).join('')}
  </svg>`;
}

function buildVideoKnowledgeHtml(data, mode = 'normal') {
  const spacious = mode === 'spacious';
  const compact = mode === 'compact' || mode === 'tight';
  const tight = mode === 'tight';
  const title = data.title || '本段物理讲解';
  const subtitle = data.subtitle || '先抓物理条件，再按规律列式判断';
  const category = data.category || '物理课堂笔记卡';
  const diagramTitle = data.diagramTitle || '核心原理图示';
  const idx = data.index || 1;
  const total = data.total || 1;
  const counter = `${String(idx).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  const pct = Math.max(8, Math.min(100, Math.round((idx / Math.max(1, total)) * 100)));
  const knowledge = Array.isArray(data.knowledge) ? data.knowledge.slice(0, 2) : [];
  const steps = Array.isArray(data.steps) ? data.steps.slice(0, 3) : [];
  const formula = String(data.formula || '').trim();
  const reminder = String(data.reminder || '').trim() || '先定研究对象与条件，再套公式和单位。';

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    #card {
      width: 416px;
      min-height: 832px;
      background: linear-gradient(180deg, #F3FAFD 0%, #F7FCFA 60%, #FCFDF9 100%);
      color: #0F2937;
      font-family: "PingFang SC", "Hiragino Sans GB", -apple-system, sans-serif;
      display: flex;
      flex-direction: column;
      border-left: 2px solid #CBE7F1;
    }
    .top-stripe {
      height: 5px;
      flex: 0 0 auto;
      background: linear-gradient(90deg, #0EA5E9 0%, #14B8A6 55%, #F59E0B 100%);
    }
    .hero {
      flex: 0 0 auto;
      background: linear-gradient(180deg, #FFFFFF 0%, #EEF9FC 100%);
      padding: ${tight ? '11px 16px 10px' : compact ? '13px 17px 11px' : spacious ? '16px 18px 14px' : '14px 18px 12px'};
      border-bottom: 1.5px solid #D1EAF3;
    }
    .meta-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: ${tight ? '6px' : '8px'}; }
    .badge-note {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 999px;
      background: #E0F4FA;
      border: 1px solid #9BD9EC;
      color: #0B5D7A;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: .02em;
    }
    .counter-wrap { display: flex; align-items: center; gap: 7px; }
    .counter { font-family: "Baskerville", Georgia, serif; font-size: 13.5px; font-weight: 700; color: #0B5D7A; }
    .pbar { width: 46px; height: 6px; border-radius: 999px; background: #D6EDF5; overflow: hidden; }
    .pbar > span { display: block; height: 100%; width: ${pct}%; background: linear-gradient(90deg, #0EA5E9, #14B8A6); border-radius: 999px; }
    h1 {
      font-family: "Songti SC", "PingFang SC", serif;
      font-size: ${tight ? '21px' : compact ? '23px' : spacious ? '26px' : '24.5px'};
      line-height: 1.24;
      font-weight: 800;
      color: #0F2937;
    }
    .subtitle {
      margin-top: ${tight ? '4px' : '6px'};
      font-size: ${tight ? '12.5px' : spacious ? '14px' : '13.4px'};
      line-height: 1.4;
      color: #335C70;
      padding-left: 9px;
      border-left: 3px solid #14B8A6;
      font-weight: 500;
    }

    .body {
      flex: 1;
      padding: ${tight ? '8px 14px 10px' : compact ? '10px 15px 11px' : spacious ? '13px 16px 14px' : '11px 16px 12px'};
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: ${tight ? '6px' : compact ? '8px' : spacious ? '12px' : '10px'};
    }
    .svg-box {
      background: #FFFFFF;
      border-radius: 13px;
      border: 1px solid #CBE7F1;
      padding: ${tight ? '6px 7px' : '7px 8px 8px'};
      box-shadow: 0 3px 12px rgba(14,116,144,0.06);
    }
    .svg-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
      padding: 0 4px;
      font-size: 11px;
      font-weight: 700;
      color: #476475;
    }
    .svg-tag { color: #0284C7; font-weight: 800; }
    .formula-bar {
      background: #ECFDF5;
      border: 1px solid #86EFAC;
      border-left: 4px solid #059669;
      border-radius: 10px;
      padding: ${tight ? '6px 10px' : spacious ? '9px 12px' : '8px 11px'};
      display: flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 2px 6px rgba(5,150,105,0.05);
    }
    .f-tag { flex: 0 0 auto; font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 5px; background: #059669; color: #FFFFFF; }
    .f-val { font-family: "Baskerville", "PingFang SC", serif; font-size: ${tight ? '14px' : spacious ? '16px' : '15px'}; font-weight: 800; color: #064E3B; line-height: 1.32; }

    .sec-card {
      background: #FFFFFF;
      border: 1px solid #D6ECF5;
      border-radius: 12px;
      padding: ${tight ? '8px 11px' : compact ? '9px 12px' : spacious ? '12px 14px' : '10px 13px'};
      box-shadow: 0 2px 8px rgba(15,41,55,0.035);
      ${tight ? '' : 'flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center;'}
    }
    .sec-know { border-left: 4px solid #0284C7; }
    .sec-step { border-left: 4px solid #0D9488; border-color: #CCFBF1; border-left-color: #0D9488; }
    .sec-title { display: flex; align-items: center; gap: 6px; margin-bottom: ${tight ? '5px' : '7px'}; font-size: ${tight ? '12px' : '12.5px'}; font-weight: 800; letter-spacing: .02em; }
    .sec-know .sec-title { color: #0369A1; }
    .sec-step .sec-title { color: #0F766E; }
    .dot-list { list-style: none; display: grid; gap: ${tight ? '5px' : spacious ? '8px' : '6px'}; }
    .dot-list li { position: relative; padding-left: 14px; font-size: ${tight ? '12.5px' : compact ? '13.2px' : spacious ? '14.8px' : '14px'}; line-height: 1.44; color: #1E293B; }
    .dot-list li::before { content: ""; position: absolute; left: 0; top: 8px; width: 6px; height: 6px; border-radius: 50%; background: #0284C7; }
    .num-list { list-style: none; display: grid; gap: ${tight ? '5px' : spacious ? '8px' : '6px'}; }
    .num-list li { display: flex; gap: 8px; align-items: flex-start; font-size: ${tight ? '12.5px' : compact ? '13.2px' : spacious ? '14.8px' : '14px'}; line-height: 1.44; color: #1E293B; }
    .n-badge { flex: 0 0 20px; height: 20px; border-radius: 6px; background: #CCFBF1; color: #0F766E; font-family: "Baskerville", Georgia, serif; font-size: 12px; font-weight: 800; display: grid; place-items: center; margin-top: 1px; }
    .lead { color: #0F2937; font-weight: 800; }

    .memo-card {
      background: #FFFBEB;
      border: 1.4px solid #FCD34D;
      border-left: 4.5px solid #F59E0B;
      border-radius: 11px;
      padding: ${tight ? '8px 11px' : spacious ? '11px 13px' : '9px 12px'};
      box-shadow: 0 2px 8px rgba(245,158,11,0.08);
    }
    .memo-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px; }
    .memo-tag { font-size: 12px; font-weight: 800; color: #B45309; }
    .memo-hint { font-size: 11px; color: #92400E; opacity: 0.82; font-weight: 600; }
    .memo-text { font-size: ${tight ? '12.4px' : spacious ? '14px' : '13.2px'}; line-height: 1.44; color: #451A03; font-weight: 600; }
  </style></head><body><main id="card">
    <div class="top-stripe"></div>
    <header class="hero">
      <div class="meta-row">
        <span class="badge-note">${esc(category)}</span>
        <div class="counter-wrap">
          <div class="pbar"><span></span></div>
          <span class="counter">${esc(counter)}</span>
        </div>
      </div>
      <h1>${formatPhysicsHtml(title)}</h1>
      ${subtitle ? `<p class="subtitle">${formatPhysicsHtml(subtitle)}</p>` : ''}
    </header>
    <div class="body">
      <div class="svg-box">
        <div class="svg-head"><span class="svg-tag">${esc(diagramTitle)}</span><span>看图对照</span></div>
        ${renderVideoDiagramSvg(data.diagram || 'method')}
      </div>
      ${formula ? `<div class="formula-bar"><span class="f-tag">核心公式</span><div class="f-val">${formatPhysicsHtml(formula)}</div></div>` : ''}
      ${knowledge.length ? `
        <section class="sec-card sec-know">
          <div class="sec-title">● 本段核心规律</div>
          <ul class="dot-list">
            ${knowledge.map(item => `<li>${formatStudyItemHtml(item)}</li>`).join('')}
          </ul>
        </section>
      ` : ''}
      ${steps.length ? `
        <section class="sec-card sec-step">
          <div class="sec-title">▶ 跟着这样做题</div>
          <ol class="num-list">
            ${steps.map((item, i) => `<li><span class="n-badge">${i + 1}</span><div>${formatStudyItemHtml(item)}</div></li>`).join('')}
          </ol>
        </section>
      ` : ''}
      <aside class="memo-card">
        <div class="memo-head">
          <span class="memo-tag">★ 避坑记住这一句</span>
          <span class="memo-hint">暂停可抄笔记</span>
        </div>
        <div class="memo-text">${formatStudyItemHtml(reminder)}</div>
      </aside>
    </div>
  </main></body></html>`;
}

async function launchChrome(userDataDir) {
  const child = spawn(CHROME_PATH, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--hide-scrollbars',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], {stdio: ['ignore', 'ignore', 'pipe']});

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error('Chrome headless 启动超时: ' + stderr));
    }, 30000);
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('Chrome exited early: ' + code + ' ' + stderr)); });
  });

  return {child, wsUrl};
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    ws.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const {resolve, reject} = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject});
      this.ws.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
    });
  }
}

async function renderHtmlToPng(html, cssWidth, outputPath, {minCssHeight = 0, maxCssHeight = 7000} = {}) {
  const userDataDir = await mkdtemp(join(tmpdir(), 'physics-chrome-'));
  let chrome;
  let ws;
  try {
    chrome = await launchChrome(userDataDir);
    const listRes = await fetch(chrome.wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const targets = await listRes.json();
    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('未找到 Chrome 页面目标');
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, {once: true});
      ws.addEventListener('error', reject, {once: true});
    });
    const cdp = new CdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: cssWidth,
      height: Math.max(800, minCssHeight),
      deviceScaleFactor: 2,
      mobile: false
    });
    const htmlFile = join(userDataDir, 'card.html');
    await writeFile(htmlFile, html, 'utf8');
    await cdp.send('Page.navigate', {url: 'file://' + htmlFile});
    await new Promise(resolve => setTimeout(resolve, 180));

    const measured = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map(img => img.complete ? null : new Promise(r => {
          img.addEventListener('load', r, {once: true});
          img.addEventListener('error', r, {once: true});
        })));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const el = document.getElementById('card');
        const rect = el.getBoundingClientRect();
        const prevMin = el.style.minHeight;
        el.style.minHeight = '0px';
        const contentHeight = Math.ceil(el.getBoundingClientRect().height);
        el.style.minHeight = prevMin;
        return {
          width: Math.ceil(rect.width),
          height: Math.ceil(rect.height),
          contentHeight,
          overflowX: el.scrollWidth > el.clientWidth + 2
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    const dims = measured?.result?.value;
    if (!dims || !dims.height) throw new Error('无法测量教学图高度');
    const finalHeight = Math.min(maxCssHeight, Math.max(minCssHeight, dims.height));
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: cssWidth,
      height: finalHeight,
      deviceScaleFactor: 2,
      mobile: false
    });
    await new Promise(resolve => setTimeout(resolve, 60));
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: {x: 0, y: 0, width: cssWidth, height: finalHeight, scale: 1}
    });
    await mkdir(dirname(outputPath), {recursive: true});
    await writeFile(outputPath, Buffer.from(shot.data, 'base64'));
    return {
      cssWidth,
      cssHeight: finalHeight,
      naturalCssHeight: dims.height,
      contentCssHeight: dims.contentHeight,
      overflowX: dims.overflowX,
      pngWidth: cssWidth * 2,
      pngHeight: finalHeight * 2
    };
  } finally {
    try { ws?.close(); } catch {}
    try { chrome?.child?.kill('SIGKILL'); } catch {}
    await rm(userDataDir, {recursive: true, force: true}).catch(() => {});
  }
}

async function main() {
  const outputPath = process.argv[2];
  if (!outputPath) throw new Error('缺少输出路径');
  const raw = await new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
  const payload = JSON.parse(raw);
  const kind = payload.kind;

  let stats;
  if (kind === 'video-knowledge') {
    let html = buildVideoKnowledgeHtml(payload, 'normal');
    stats = await renderHtmlToPng(html, 416, outputPath, {minCssHeight: 832, maxCssHeight: 832});
    if (stats.naturalCssHeight > 832) {
      html = buildVideoKnowledgeHtml(payload, 'compact');
      stats = await renderHtmlToPng(html, 416, outputPath, {minCssHeight: 832, maxCssHeight: 832});
      if (stats.naturalCssHeight > 832) {
        html = buildVideoKnowledgeHtml(payload, 'tight');
        stats = await renderHtmlToPng(html, 416, outputPath, {minCssHeight: 832, maxCssHeight: 832});
      }
    } else if (stats.contentCssHeight < 735) {
      const spaciousHtml = buildVideoKnowledgeHtml(payload, 'spacious');
      const spaciousStats = await renderHtmlToPng(spaciousHtml, 416, outputPath, {minCssHeight: 832, maxCssHeight: 832});
      if (spaciousStats.naturalCssHeight > 832) {
        stats = await renderHtmlToPng(html, 416, outputPath, {minCssHeight: 832, maxCssHeight: 832});
      } else {
        stats = spaciousStats;
      }
    }
  } else if (kind === 'cover') {
    const styleName = payload.lessonData?.animeCover?.style || 'campus_boy';
    const sceneDataUri = await loadAnimeSceneDataUri(payload.lessonData?.animeCover?.sceneKind, styleName);
    const html = buildAnimeCoverHtml(payload, sceneDataUri, styleName);
    stats = await renderHtmlToPng(html, 540, outputPath, {minCssHeight: 675, maxCssHeight: 675});
  } else if (kind === 'moments') {
    let html = buildMomentsHtml(payload, 'normal');
    stats = await renderHtmlToPng(html, 540, outputPath, {minCssHeight: 540, maxCssHeight: 675});
    if (stats.naturalCssHeight > 675) {
      html = buildMomentsHtml(payload, 'compact');
      stats = await renderHtmlToPng(html, 540, outputPath, {minCssHeight: 540, maxCssHeight: 675});
    }
    if (stats.naturalCssHeight > 675) {
      html = buildMomentsHtml(payload, 'tight');
      stats = await renderHtmlToPng(html, 540, outputPath, {minCssHeight: 540, maxCssHeight: 675});
    }
  } else if (kind === 'promo') {
    const html = buildPromoHtml(payload);
    stats = await renderHtmlToPng(html, 800, outputPath, {minCssHeight: 520, maxCssHeight: 5000});
  } else {
    const html = buildSheetHtml(payload);
    stats = await renderHtmlToPng(html, 800, outputPath, {minCssHeight: 560, maxCssHeight: 6800});
  }

  const bytes = await readFile(outputPath);
  if (bytes.length < 40 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('PNG 文件头校验失败');
  }
  console.log(JSON.stringify(stats));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error(err?.stack || err?.message || String(err));
    process.exit(1);
  });
}
