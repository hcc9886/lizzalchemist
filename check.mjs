// 数据完整性校验（Node 环境，仅导入纯数据/实验模块）
import { GLOSSARY } from './js/data/glossary.js';
import { TIMELINE } from './js/data/timeline.js';
import { SYMBOLS } from './js/data/symbols.js';
import { TRACKS, ALL_UNITS, LEVELS, unitById, unitLevel } from './js/data/curriculum.js';
import { QUIZZES } from './js/data/quizzes.js';
import { EXPERIMENTS } from './js/experiments/index.js';
import { STORIES, storyById, isStoryUnlocked, storyEvidence } from './js/data/stories.js';
import { SOUND_CATALOG } from './js/audio.js';
import { EFFECT_RULES, resolveEffectRules } from './js/data/effect_rules.js';
import { MORPH_REACTIONS, MORPH_BY_ID } from './js/data/morphs.js';
import { validateMorph } from './js/engine/morph.js';
import { REACTIONS, addReagent, analyzeMixture } from './js/engine/reactions.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const errors = [];

// 1) 单元 ID 唯一
const ids = ALL_UNITS.map(u => u.id);
if (new Set(ids).size !== ids.length) errors.push('单元 ID 有重复');

// 2) 课程中 data-g 键都必须在术语表中
for (const u of ALL_UNITS) {
  const html = [u.story, u.life, u.principle, u.formula, u.challenge, ...(u.faq || []).map(f => f.a)].join('');
  const re = /data-g="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (!GLOSSARY[m[1]]) errors.push(`${u.id} 引用了缺失术语: ${m[1]}`);
  }
}

// 3) lab.id 必须是存在的实验
for (const u of ALL_UNITS) {
  if (u.lab && u.lab.id && !EXPERIMENTS[u.lab.id]) errors.push(`${u.id} lab.id 不存在: ${u.lab.id}`);
}

// 4) 题库覆盖所有单元
for (const u of ALL_UNITS) {
  if (!QUIZZES[u.id]) errors.push(`${u.id} 缺少测验`);
  else if (QUIZZES[u.id].length !== 4) errors.push(`${u.id} 测验不是 4 题`);
  (QUIZZES[u.id] || []).forEach((q, i) => {
    if (q.a < 0 || q.a >= q.opts.length) errors.push(`${u.id} Q${i + 1} 答案索引越界`);
    if (!q.e) errors.push(`${u.id} Q${i + 1} 缺解析`);
  });
}

// 5) 时间轴与符号的 link
for (const s of TIMELINE) if (!unitById(s.link)) errors.push('时间轴 link 不存在: ' + s.link);
for (const s of SYMBOLS) if (!unitById(s.link)) errors.push('符号 link 不存在: ' + s.link);

// 6) 术语表每个条目有 t 和 d
for (const [k, v] of Object.entries(GLOSSARY)) {
  if (!v.t || !v.d) errors.push('术语表条目不完整: ' + k);
}

// 7) 成就定义
import { ACHIEVEMENTS } from './js/data/achievements.js';
const aid = ACHIEVEMENTS.map(a => a.id);
if (new Set(aid).size !== aid.length) errors.push('成就 ID 有重复');
for (const a of ACHIEVEMENTS) {
  if (!a.icon || !a.name || !a.desc) errors.push('成就条目不完整: ' + a.id);
}

// 8) 全部 14 个实验就位
const expectedExps = ['density', 'solubility', 'titration', 'chromatography', 'gaslaws', 'rate',
  'cell', 'calorimetry', 'molecule', 'ptable', 'combustion', 'distill', 'sandbox', 'o2lab'];
for (const id of expectedExps) {
  const e = EXPERIMENTS[id];
  if (!e) { errors.push('缺少实验: ' + id); continue; }
  if (!e.title || !e.oneLine || !Array.isArray(e.safety) || !e.safety.length || typeof e.render !== 'function')
    errors.push('实验字段不完整: ' + id);
  if (!Number.isInteger(e.min_level) || e.min_level < 0 || e.min_level > MAX_LEVEL)
    errors.push('实验访问层级无效: ' + id);
}

// 9) 器材库（v3 配置驱动）
import { APPARATUS_DEFS, APPARATUS_INDEX, APPARATUS_TREE, APPARATUS_COUNT } from './js/data/apparatus.js';
import {
  MAX_LEVEL, APPARATUS_LEVEL_OVERRIDES, CONTROL_ACCESS, normalizeLevel, minLevelOf,
  apparatusMinLevel, isUnlocked, effectiveLevel
} from './js/data/access.js';
const aIds = Object.keys(APPARATUS_INDEX);
if (new Set(aIds).size !== aIds.length) errors.push('器材 SKU ID 有重复');
if (APPARATUS_COUNT < 198) errors.push('器材 SKU 数量不足 198: ' + APPARATUS_COUNT);
for (const def of APPARATUS_DEFS) {
  if (!Number.isInteger(def.min_level) || def.min_level < 0 || def.min_level > MAX_LEVEL)
    errors.push('器材定义层级无效: ' + def.id);
  if (apparatusMinLevel(def) !== def.min_level) errors.push('器材定义层级解析错误: ' + def.id);
}
for (const d of Object.values(APPARATUS_INDEX)) {
  const def = d.def;
  if (!def.name || !def.kind) errors.push('器材定义不完整: ' + d.id);
  if (!Number.isInteger(d.min_level) || d.min_level !== def.min_level) errors.push('器材 SKU 层级不一致: ' + d.id);
  for (const itf of (def.interfaces || [])) {
    if (!itf.id || !itf.type) errors.push('器材接口不完整: ' + d.id + '/' + itf.id);
  }
  for (const n of (def.allowed_neighbors || [])) {
    if (n !== '*' && !n.endsWith('*') && !APPARATUS_INDEX[n]) errors.push('器材邻接规则指向不存在的器材: ' + d.id + ' -> ' + n);
  }
}
// 分类树里引用的器材必须存在
for (const [k1, v1] of Object.entries(APPARATUS_TREE)) {
  for (const [k2, v2] of Object.entries(v1.children)) {
    const names = Array.isArray(v2.items) ? v2.items : Object.keys(v2.items || {});
    names.forEach(nm => { if (!APPARATUS_INDEX[nm]) errors.push(`分类树 ${k1}/${k2} 引用不存在器材: ${nm}`); });
  }
}
for (const [id, level] of Object.entries(APPARATUS_LEVEL_OVERRIDES)) {
  if (!APPARATUS_DEFS.some(def => def.id === id)) errors.push('器材层级覆盖指向不存在的器材: ' + id);
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) errors.push('器材层级覆盖无效: ' + id);
}
for (const [id, rule] of Object.entries(CONTROL_ACCESS)) {
  if (!rule.label || !Number.isInteger(rule.min_level) || rule.min_level < 0 || rule.min_level > MAX_LEVEL)
    errors.push('控件访问规则无效: ' + id);
}
for (const id of ['temperature_sensor', 'conductivity_meter', 'pressure_sensor']) {
  if (APPARATUS_INDEX[id]?.min_level !== 2) errors.push('定量传感器未设为 L2: ' + id);
}
if (APPARATUS_INDEX.funnel?.min_level !== 0 || APPARATUS_INDEX.gas_jar?.min_level !== 1) errors.push('基础器材层级覆盖错误');
if (normalizeLevel(9) !== MAX_LEVEL || normalizeLevel(-2) !== 0 || normalizeLevel('invalid', 3) !== 3) errors.push('层级归一化错误');
if (minLevelOf({ min_level: 1, grade_level: 4 }) !== 1 || minLevelOf({ grade_level: 2 }) !== 2) errors.push('显式层级优先级错误');
if (!isUnlocked({ min_level: 2 }, 2) || isUnlocked({ min_level: 3 }, 2)) errors.push('器材解锁判断错误');
if (effectiveLevel(0, 3) !== 3 || effectiveLevel(4, 1) !== 4) errors.push('实验有效层级计算错误');

// 10) 化学品库（v3 详情页 schema）
import { CHEMICALS, CHEM_COUNT, RARITY_META } from './js/data/chemicals.js';
const cIds = Object.keys(CHEMICALS);
if (new Set(cIds).size !== cIds.length) errors.push('化学品 ID 有重复');
if (cIds.length < 50) errors.push('化学品数量不足 50 种: ' + cIds.length);
for (const [k, v] of Object.entries(CHEMICALS)) {
  if (!v.name || !v.en || !v.formula) errors.push('化学品字段不完整: ' + k);
  if (v.ghs && (!Array.isArray(v.ghs.pictos) || !Array.isArray(v.ghs.h) || !Array.isArray(v.ghs.p)))
    errors.push('化学品 GHS 结构错误: ' + k);
  for (const r of (v.reactions || [])) if (!r.eq) errors.push('化学品反应缺方程式: ' + k);
}

// 11) 练习系统（辨识/纠错/定量）
import { makeQuiz5, ERROR_BANK, identifyApparatus, identifyChem, quantQuiz } from './js/data/practice.js';
for (const [i, q] of ERROR_BANK.entries()) {
  if (!q.q || !Array.isArray(q.opts) || q.opts.length !== 4 || !q.why) errors.push(`纠错题库第 ${i + 1} 题结构不完整`);
  if (!(q.answer >= 0 && q.answer <= 3)) errors.push(`纠错题库第 ${i + 1} 题答案索引越界`);
}
for (const mode of ['mix', '识别', '纠错', '定量']) {
  const qs = makeQuiz5(mode);
  if (qs.length !== 5) errors.push(`练习模式 ${mode} 不是 5 题`);
  qs.forEach((q, i) => {
    if (!q.q || !Array.isArray(q.opts) || q.opts.length !== 4 || !q.why) errors.push(`练习 ${mode} 第 ${i + 1} 题结构不完整`);
    if (!(q.answer >= 0 && q.answer <= 3)) errors.push(`练习 ${mode} 第 ${i + 1} 题答案索引越界`);
    if (q.opts.some(o => o === undefined || o === null || o === '')) errors.push(`练习 ${mode} 第 ${i + 1} 题有空选项`);
  });
}
// 生成器抽查：正确答案文本必须出现在选项里
for (const g of [identifyApparatus, identifyChem, quantQuiz]) {
  for (let t = 0; t < 20; t++) {
    const q = g();
    if (!q.opts[q.answer].trim()) errors.push('生成器答案选项为空: ' + q.q.slice(0, 12));
  }
}

// 12) L0–L4 分层与入门诊断
import { DIAGNOSTIC_QUESTIONS, scoreDiagnostic } from './js/data/diagnostic.js';
if (LEVELS.length !== MAX_LEVEL + 1 || LEVELS.some((l, i) => l.id !== i || !l.code || !l.name || !l.desc)) errors.push('课程层级定义不完整');
const levelIds = LEVELS.flatMap(l => l.unitIds);
if (new Set(levelIds).size !== levelIds.length) errors.push('课程单元被重复分配到多个层级');
if (levelIds.length !== ALL_UNITS.length || ALL_UNITS.some(u => !levelIds.includes(u.id))) errors.push('课程层级未覆盖全部单元');
for (const l of LEVELS) {
  if (!l.unitIds.length) errors.push('课程层级没有单元: ' + l.code);
  for (const id of l.unitIds) {
    if (!unitById(id)) errors.push('课程层级引用不存在单元: ' + l.code + '/' + id);
    else if (unitLevel(id).id !== l.id) errors.push('课程层级归属错误: ' + id);
  }
}
if (DIAGNOSTIC_QUESTIONS.length !== 15) errors.push('入门诊断不是 15 题');
if (new Set(DIAGNOSTIC_QUESTIONS.map(q => q.id)).size !== DIAGNOSTIC_QUESTIONS.length) errors.push('诊断题 ID 有重复');
for (const l of LEVELS) {
  const qs = DIAGNOSTIC_QUESTIONS.filter(q => q.level === l.id);
  if (qs.length !== 3) errors.push(`${l.code} 诊断题不是 3 题`);
}
for (const [i, q] of DIAGNOSTIC_QUESTIONS.entries()) {
  if (!q.q || !Array.isArray(q.opts) || q.opts.length !== 4 || !q.e || !q.skill) errors.push(`诊断第 ${i + 1} 题结构不完整`);
  if (!(q.a >= 0 && q.a < q.opts.length)) errors.push(`诊断第 ${i + 1} 题答案索引越界`);
  if (q.opts.some(o => o === undefined || o === null || o === '')) errors.push(`诊断第 ${i + 1} 题有空选项`);
  const ul = unitLevel(q.unitId);
  if (!ul || ul.id !== q.level) errors.push(`诊断第 ${i + 1} 题层级归属错误`);
  const source = QUIZZES[q.unitId] && QUIZZES[q.unitId].find(x => x.q === q.q);
  if (!source || source.a !== q.a || source.e !== q.e || JSON.stringify(source.opts) !== JSON.stringify(q.opts)) errors.push(`诊断第 ${i + 1} 题与课程题库不一致`);
}
const rightAnswers = DIAGNOSTIC_QUESTIONS.map(q => q.a);
const wrongAnswers = DIAGNOSTIC_QUESTIONS.map(q => (q.a + 1) % q.opts.length);
if (scoreDiagnostic(rightAnswers).recommendedLevel !== MAX_LEVEL) errors.push('全对诊断未推荐 L' + MAX_LEVEL);
if (scoreDiagnostic(wrongAnswers).recommendedLevel !== 0) errors.push('全错诊断未推荐 L0');
for (let target = 1; target <= MAX_LEVEL; target++) {
  const answers = wrongAnswers.slice();
  for (let level = 0; level < target; level++) {
    DIAGNOSTIC_QUESTIONS.forEach((q, i) => { if (q.level === level && answers.filter((_, j) => DIAGNOSTIC_QUESTIONS[j].level === level && answers[j] === DIAGNOSTIC_QUESTIONS[j].a).length < 2) answers[i] = q.a; });
  }
  if (scoreDiagnostic(answers).recommendedLevel !== target) errors.push(`诊断门槛推荐错误: 应为 L${target}`);
}
try { scoreDiagnostic(rightAnswers.slice(1)); errors.push('诊断接受了不完整答案'); } catch (e) { /* expected */ }
try { scoreDiagnostic(Array(DIAGNOSTIC_QUESTIONS.length).fill(null)); errors.push('诊断接受了空答案'); } catch (e) { /* expected */ }

// 13) 历史剧情关卡与任务证据
if (STORIES.length < 3) errors.push('历史剧情少于 3 章');
if (new Set(STORIES.map(s => s.id)).size !== STORIES.length) errors.push('剧情 ID 有重复');
for (const [i, story] of STORIES.entries()) {
  if (story.order !== i + 1 || !story.title || !story.intro || !story.interpretation?.takeaway) errors.push(`剧情第 ${i + 1} 章结构不完整`);
  if (storyById(story.id) !== story) errors.push('剧情查找结果错误: ' + story.id);
  if (!EXPERIMENTS[story.mission?.experiment]) errors.push(`剧情 ${story.id} 引用了不存在实验`);
  if (!story.mission?.brief || !story.mission?.recordHint || !story.mission?.waitingText) errors.push(`剧情 ${story.id} 任务说明不完整`);
  const q = story.question;
  if (!q?.q || !Array.isArray(q.opts) || q.opts.length !== 4 || !q.why || !(q.a >= 0 && q.a < q.opts.length)) errors.push(`剧情 ${story.id} 问答题结构不完整`);
  if (q?.opts?.some(o => !o)) errors.push(`剧情 ${story.id} 问答题有空选项`);
  if (!story.dataset?.columns?.length || !story.dataset?.rows?.length || story.dataset.rows.some(row => row.length !== story.dataset.columns.length)) errors.push(`剧情 ${story.id} 数据表不完整`);
  if (!unitById(story.relatedUnit)) errors.push(`剧情 ${story.id} 关联了不存在课程`);
  const progress = Object.fromEntries(STORIES.slice(0, i).map(s => [s.id, { completed: true }]));
  if (!isStoryUnlocked(story, progress)) errors.push(`剧情 ${story.id} 顺序解锁失败`);
  if (i > 0 && isStoryUnlocked(story, {})) errors.push(`剧情 ${story.id} 未完成前一章就解锁`);
}
const boyleNotes = [
  { exp: 'gaslaws', params: { n: '1.00 mol', T: '300 K', V: '50 L' }, results: { 压强: '49.9 kPa', 'PV 乘积': '2494' } },
  { exp: 'gaslaws', params: { n: '1.00 mol', T: '300 K', V: '10 L' }, results: { 压强: '249.4 kPa', 'PV 乘积': '2494' } }
];
if (!storyEvidence(storyById('boyle'), boyleNotes).ready) errors.push('波义耳剧情未接受有效 PV 证据');
const warmNote = structuredClone(boyleNotes);
warmNote[1].params.T = '310 K';
if (storyEvidence(storyById('boyle'), warmNote).ready) errors.push('波义耳剧情接受了改变温度的记录');
const richNote = { exp: 'combustion', params: { 燃料: '甲烷 CH₄', 氧气浓度: '21 %' }, results: { 火焰状态: '蓝色（充分燃烧）', 主要产物: 'CO₂ + H₂O' } };
const orangeNote = { exp: 'combustion', params: { 燃料: '甲烷 CH₄', 氧气浓度: '15 %' }, results: { 火焰状态: '橙色（不完全）', 主要产物: 'CO₂ + CO + 碳粒（烟）' } };
const redNote = { exp: 'combustion', params: { 燃料: '甲烷 CH₄', 氧气浓度: '13 %' }, results: { 火焰状态: '红色（严重缺氧）', 主要产物: '大量 CO（剧毒！）+ 碳粒' } };
if (!storyEvidence(storyById('lavoisier'), [richNote, orangeNote]).ready) errors.push('拉瓦锡剧情未接受完全/不完全燃烧证据');
if (!storyEvidence(storyById('phlogiston'), [richNote, redNote]).ready) errors.push('燃素说剧情未接受蓝色/红色火焰证据');
const otherFuel = structuredClone(orangeNote);
otherFuel.params.燃料 = '蜡烛';
if (storyEvidence(storyById('lavoisier'), [richNote, otherFuel]).ready) errors.push('燃烧剧情接受了不同燃料的对照记录');

// 14) WebAudio 合成音效目录
const requiredSounds = ['button', 'tick', 'achievement', 'record', 'ignite', 'extinguish', 'success', 'error'];
for (const name of requiredSounds) {
  if (!SOUND_CATALOG[name]) errors.push('缺少音效: ' + name);
}
if (Object.values(SOUND_CATALOG).some(label => typeof label !== 'string' || !label.trim())) errors.push('音效名称不完整');

// 15) 配置驱动特效、原子重组与共享 ID
const requiredEffects = ['temperature_color', 'gas_bubbles', 'precipitate_settle'];
for (const id of requiredEffects) if (!EFFECT_RULES[id]) errors.push('缺少特效规则: ' + id);
for (const [id, rule] of Object.entries(EFFECT_RULES)) {
  if (rule.id !== id || !rule.kind || !rule.title || !rule.description || !rule.safety || !Array.isArray(rule.affects) || !rule.affects.length)
    errors.push('特效规则结构不完整: ' + id);
  if (rule.kind === 'temperature_color') {
    const range = rule.range;
    if (!range || !(range.max > range.min) || !/^#[0-9a-f]{6}$/i.test(range.cold || '') || !/^#[0-9a-f]{6}$/i.test(range.hot || ''))
      errors.push('温度变色规则范围无效: ' + id);
  } else if (!rule.visual || typeof rule.visual !== 'object') errors.push('特效规则缺少视觉参数: ' + id);
}
if (MORPH_REACTIONS.length < 5 || MORPH_REACTIONS.length > 8) errors.push('基础 morph 数量应为 5–8: ' + MORPH_REACTIONS.length);
const morphIds = MORPH_REACTIONS.map(item => item.id);
if (new Set(morphIds).size !== morphIds.length || Object.keys(MORPH_BY_ID).length !== MORPH_REACTIONS.length) errors.push('morph ID 有重复');
for (const morph of MORPH_REACTIONS) {
  const result = validateMorph(morph);
  if (!result.ok) errors.push(`morph ${morph.id} 校验失败: ${result.errors.join('；')}`);
  if (!morph.title || !morph.equation || !morph.plain || !Array.isArray(morph.steps) || !morph.steps.length || !morph.safety)
    errors.push('morph 教学字段不完整: ' + morph.id);
  for (const id of morph.codex || []) if (!CHEMICALS[id]) errors.push(`morph ${morph.id} 引用不存在试剂: ${id}`);
  for (const id of morph.effect_rule_ids || []) if (!EFFECT_RULES[id]) errors.push(`morph ${morph.id} 引用不存在特效: ${id}`);
}
const reactionList = Object.values(REACTIONS);
const reactionIds = reactionList.map(item => item.id);
if (new Set(reactionIds).size !== reactionIds.length) errors.push('沙盒反应 ID 有重复');
for (const reaction of reactionList) {
  if (!reaction.title || !reaction.equation || !reaction.macro || !reaction.micro || !reaction.plain || !reaction.effects)
    errors.push('沙盒反应字段不完整: ' + reaction.id);
  if (reaction.mechanism_id && !MORPH_BY_ID[reaction.mechanism_id]) errors.push(`反应 ${reaction.id} 引用不存在 morph: ${reaction.mechanism_id}`);
  for (const id of reaction.effect_rule_ids || []) if (!EFFECT_RULES[id]) errors.push(`反应 ${reaction.id} 引用不存在特效: ${id}`);
}
for (const chem of Object.values(CHEMICALS)) {
  for (const reaction of chem.reactions || []) {
    if (reaction.mechanism_id && !MORPH_BY_ID[reaction.mechanism_id]) errors.push(`试剂 ${chem.id} 引用不存在 morph: ${reaction.mechanism_id}`);
  }
}
const cold = resolveEffectRules(['temperature_color'], { temperature: 25 });
const hot = resolveEffectRules(['temperature_color'], { temperature: 80 });
const noGas = resolveEffectRules(['gas_bubbles'], {});
const gas = resolveEffectRules(['gas_bubbles'], { gas: 'CO₂' });
const noPrecip = resolveEffectRules(['precipitate_settle'], {});
const precip = resolveEffectRules(['precipitate_settle'], { precipitate: '#4f93c4' });
if (cold.liquidColor !== '#82b6e8' || hot.liquidColor !== '#e8703a') errors.push('温度变色规则运行时解析错误');
if (noGas.bubbles || gas.bubbles?.gas !== 'CO₂') errors.push('气泡规则触发条件错误');
if (noPrecip.precipitate || precip.precipitate?.color !== '#4f93c4') errors.push('沉淀规则触发条件错误');
if (resolveEffectRules(['missing_rule'], { temperature: 40 }).ids.length) errors.push('未知特效规则未被忽略');
const gasAnalysis = analyzeMixture(addReagent(addReagent([], 'caco3'), 'hcl'), 'hcl', { temperature: 40 });
const precipAnalysis = analyzeMixture(addReagent(addReagent([], 'cuso4'), 'naoh'), 'naoh', { temperature: 40 });
const heatAnalysis = analyzeMixture(addReagent(addReagent([], 'hcl'), 'naoh'), 'naoh', { temperature: 40 });
if (!gasAnalysis.effects.ruleEffects.bubbles) errors.push('沙盒产气反应未解析气泡规则');
if (!precipAnalysis.effects.ruleEffects.precipitate) errors.push('沙盒沉淀反应未解析沉淀规则');
if (!heatAnalysis.effects.ruleEffects.liquidColor) errors.push('沙盒放热反应未解析温度规则');
const acidSafety = analyzeMixture(addReagent(addReagent([], 'h2so4_conc'), 'water'), 'water');
if (!acidSafety.safety || acidSafety.reactions.length) errors.push('水入浓硫酸安全熔断失效');

// 16) 深度图鉴卡片与危险条目边界
const requiredDeepIds = ['ga', 'bi', 'se', 'o8', 'cyanogen', 'thiocyanogen', 'sodium_azide', 'xef2', 'xef4', 'xeo3', 'krf2', 'arh_plus', 'rnf2'];
for (const id of requiredDeepIds) if (!CHEMICALS[id]) errors.push('缺少深度图鉴条目: ' + id);
for (const chem of Object.values(CHEMICALS)) {
  if (!RARITY_META[chem.rarity]) errors.push('试剂稀有度无效: ' + chem.id);
  for (const id of chem.related_ids || []) if (!CHEMICALS[id]) errors.push(`试剂 ${chem.id} 引用不存在关联条目: ${id}`);
  if (chem.conceptual && (!chem.evidence_status || !chem.unusual_property || !chem.hazard_override)) errors.push('概念试剂缺少证据或安全边界: ' + chem.id);
  if (chem.deep_card) {
    if (!chem.historical_context || !chem.unusual_property || !chem.references?.length || !Array.isArray(chem.related_ids))
      errors.push('深度卡片字段不完整: ' + chem.id);
    if (chem.hazard_override && (!chem.hazard_override.label || !chem.hazard_override.notice || !Array.isArray(chem.hazard_override.restrictions)))
      errors.push('深度卡片安全覆盖结构错误: ' + chem.id);
  }
}

// 17) 旧品牌字面量不得留在项目文本中；迁移键在运行代码中动态拼接
const legacyBrand = ['al', 'chemia'].join('');
const textExtensions = new Set(['.js', '.mjs', '.html', '.css', '.json', '.md', '.sql', '.txt', '.yaml', '.yml']);
function scanLegacyBrand(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '.qoder'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) scanLegacyBrand(path);
    else if (entry.isFile() && textExtensions.has(extname(entry.name).toLowerCase()) && statSync(path).size < 2_000_000) {
      if (new RegExp(legacyBrand, 'i').test(readFileSync(path, 'utf8'))) errors.push('项目仍含旧品牌字面量: ' + path);
    }
  }
}
scanLegacyBrand(new URL('.', import.meta.url).pathname);

if (errors.length) {
  console.error('FAIL\n' + errors.join('\n'));
  process.exit(1);
} else {
  console.log('OK: ' + ALL_UNITS.length + ' units, ' + Object.keys(QUIZZES).length + ' quiz sets (' +
    Object.values(QUIZZES).reduce((s, q) => s + q.length, 0) + ' questions), ' +
    Object.keys(EXPERIMENTS).length + ' experiments, ' +
    ACHIEVEMENTS.length + ' achievements, ' +
    APPARATUS_COUNT + ' apparatus SKUs, ' +
    CHEM_COUNT + ' chemicals (' + Object.values(CHEMICALS).filter(c => c.deep_card).length + ' deep cards), ' +
    reactionList.length + ' sandbox reactions, ' +
    MORPH_REACTIONS.length + ' morph mechanisms, ' +
    Object.keys(EFFECT_RULES).length + ' effect rules, ' +
    TIMELINE.length + ' timeline stages, ' +
    SYMBOLS.length + ' symbols, ' +
    Object.keys(GLOSSARY).length + ' glossary terms, ' +
    LEVELS.length + ' levels, ' +
    DIAGNOSTIC_QUESTIONS.length + ' diagnostic questions, ' +
    STORIES.length + ' story chapters, ' +
    Object.keys(SOUND_CATALOG).length + ' synthesized sounds');
}
