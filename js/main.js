import { store, toast, openModal, closeModal, printHtml } from './progress.js';
import { achieve } from './expkit.js';
import { ACHIEVEMENTS, achById } from './data/achievements.js';
import { GLOSSARY } from './data/glossary.js';
import { TIMELINE } from './data/timeline.js';
import { STORIES, storyById, isStoryUnlocked, storyEvidence } from './data/stories.js';
import { SYMBOLS } from './data/symbols.js';
import { TRACKS, ALL_UNITS, LEVELS, unitById, trackOf, nextUnit, prevUnit, PERSONA_RECOMMEND, levelById, unitsAtLevel, unitLevel } from './data/curriculum.js';
import { QUIZZES } from './data/quizzes.js';
import { DIAGNOSTIC_QUESTIONS, scoreDiagnostic } from './data/diagnostic.js';
import { EXPERIMENTS, expById } from './experiments/index.js';
import { renderNotebook } from './notebook.js';
import { tutorReply, QUICK_TOPICS } from './tutor.js';
import { CHEMICALS, CHEM_COUNT, chemById, chemSearch, ghsHTML, rarityHTML, hazardOverrideHTML, RARITY_META } from './data/chemicals.js';
import { MORPH_BY_ID } from './data/morphs.js';
import { APPARATUS_DEFS, APPARATUS_TREE } from './data/apparatus.js';
import { MAX_LEVEL, effectiveLevel } from './data/access.js';
import { hydrateChem, bulkHydrate } from './data/pubchem.js';
import { makeQuiz5 } from './data/practice.js';
import * as sync from './sync.js';
import { play, stopAllAmbient, unlockAudio, toggleMuted, syncSoundState } from './audio.js';

const view = document.getElementById('view');
let expCleanup = null;
let lastContext = {};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

/* ---------- shared helpers ---------- */

function enhanceGlossary(container) {
  container.querySelectorAll('dfn.gloss').forEach(d => {
    const key = d.dataset.g;
    const g = GLOSSARY[key];
    if (g) {
      d.title = g.t + '：' + g.d;
      d.addEventListener('click', () => {
        openModal('<h3>' + g.t + '</h3><p>' + g.d + '</p><p style="margin-top:10px"><button class="btn small" onclick="document.getElementById(\'modal-root\').innerHTML=\'\'">关闭</button></p>');
      });
    }
  });
}

function setActiveNav(hash) {
  document.querySelectorAll('#mainnav a').forEach(a => {
    const href = a.getAttribute('href');
    a.classList.toggle('active', hash.startsWith(href) && href !== '#/home' || hash === href);
  });
}

function stats() {
  const done = Object.keys(store.state.lessonsDone).length;
  const quizScores = Object.values(store.state.quiz);
  const avg = quizScores.length ? Math.round(quizScores.reduce((s, q) => s + q.best, 0) / quizScores.length) : 0;
  return { done, total: ALL_UNITS.length, quizN: quizScores.length, avg, expN: store.state.notebook.length };
}

function scoreOf(unitId) {
  const q = store.quizOf(unitId);
  if (q) return q.best;
  if (store.isDone(unitId)) return 60;
  if (store.isVisited(unitId)) return 25;
  return 0;
}

function currentDiagnostic() {
  const d = store.state.diagnostic;
  if (!d || d.version !== 1 || !Array.isArray(d.answers) || d.answers.length !== DIAGNOSTIC_QUESTIONS.length) return null;
  try {
    return Object.assign({}, d, scoreDiagnostic(d.answers), { ts: Number.isFinite(d.ts) ? d.ts : null });
  } catch (e) {
    return null;
  }
}

function learningRecommendation() {
  const diagnostic = currentDiagnostic();
  if (diagnostic) {
    const level = levelById(diagnostic.recommendedLevel);
    const units = unitsAtLevel(level.id);
    const unit = units.find(u => !store.isDone(u.id)) || units[0];
    return { level, track: trackOf(unit), unit, diagnostic };
  }
  const track = TRACKS.find(t => t.id === PERSONA_RECOMMEND[store.state.persona]) || TRACKS[0];
  return { level: null, track, unit: track.units.find(u => !store.isDone(u.id)) || track.units[0], diagnostic: null };
}

function levelRoute(levelId) {
  return '#/learn?level=' + levelId;
}

/* ---------- onboarding ---------- */

function maybeOnboarding(force = false) {
  if (!force && (store.state.persona || currentDiagnostic())) return;
  openModal(`
    <h3>欢迎来到 LizzAlchemist</h3>
    <p class="muted">从人类与火，到原子与分子——这里是一条从零基础到精通的炼金术与化学之路。先告诉我们你是谁，好为你推荐路线（之后随时可换）：</p>
    <div class="persona-list">
      <button data-p="zero"><b>零基础探索者</b><span>没学过化学，从头开始，完全不怕听不懂</span></button>
      <button data-p="middle"><b>中学生</b><span>同步课本核心：元素、摩尔、酸碱、电化学</span></button>
      <button data-p="college"><b>大学生 / 进阶者</b><span>热力学、动力学、结构与计算的深层逻辑</span></button>
      <button data-p="adult"><b>成人爱好者</b><span>材料、环境、能源、药物 + 完整科研课题</span></button>
      <button data-p="teacher"><b>教师</b><span>布置任务、管理班级、生成作业单</span></button>
      <button data-p="zero"><b>随便看看</b><span>从时间轴和实验室开始逛起</span></button>
    </div>
    <p style="margin-top:16px"><button class="btn ghost" id="onboard-diagnostic">先做 ${DIAGNOSTIC_QUESTIONS.length} 题入门诊断，找到合适起点</button></p>`);
  document.querySelectorAll('[data-p]').forEach(btn => btn.addEventListener('click', () => {
    store.setPersona(btn.dataset.p);
    closeModal();
    toast('路线已设定：' + btn.querySelector('b').textContent);
    render();
  }));
  document.getElementById('onboard-diagnostic').addEventListener('click', () => {
    closeModal();
    location.hash = '#/diagnostic';
  });
}

/* ---------- views ---------- */

function viewHome() {
  const s = stats();
  const persona = store.state.persona;
  const recommendation = learningRecommendation();
  const { track, unit: nextLesson, level, diagnostic } = recommendation;
  const pct = Math.round(s.done / s.total * 100);
  const achN = Object.keys(store.state.achievements || {}).length;
  const daily = store.dailyOf();
  const dailyItems = [
    ['lesson', '学一课', daily.lesson >= 1, '完成任意 1 个课程单元'],
    ['exp', '做实验', daily.exp >= 1, '记录 1 条实验数据'],
    ['flash', '翻闪卡', daily.flash >= 3, '复习 3 张术语闪卡']
  ];
  view.innerHTML = `
    <div class="hero">
      <div class="eyebrow">LIZZALCHEMIST · 从火种到元素</div>
      <h1>人人都能成为炼金术士</h1>
      <p class="lead">沿着化学与炼金术的起源学习：历史时间轴、${s.total} 个详细课程单元、${Object.keys(EXPERIMENTS).length} 个带目标挑战的虚拟实验、成就徽章与实验本。炼金术作为历史文化，化学作为可验证科学——零基础也能一路学到精通。</p>
      <div class="hero-actions">
        <a class="btn primary" href="#/unit/${nextLesson.id}">继续学习：${nextLesson.title}</a>
        <a class="btn" href="${diagnostic ? levelRoute(level.id) : '#/diagnostic'}">${diagnostic ? '查看推荐层级：' + level.code : '测测我的化学起点'}</a>
        <a class="btn" href="#/timeline">从起源时间轴开始</a>
        <a class="btn ghost" href="#/lab">直接进虚拟实验室</a>
        <button class="btn ghost" id="home-search">🔍 全站搜索</button>
        ${persona ? `<button class="btn ghost" id="re-persona">身份：${({ zero: '零基础探索者', middle: '中学生', college: '大学生/进阶者', adult: '成人爱好者', teacher: '教师' }[persona])}（更换）</button>` : diagnostic ? '<button class="btn ghost" id="re-persona">选择学习身份</button>' : ''}
      </div>
    </div>
    <div class="grid g4" style="margin:26px 0">
      <div class="card ring-wrap">
        <svg viewBox="0 0 110 110" aria-hidden="true">
          <defs><linearGradient id="ringgrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#d4a542"/><stop offset="1" stop-color="#2ea882"/>
          </linearGradient></defs>
          <circle class="ring-track" cx="55" cy="55" r="46"/>
          <circle class="ring-bar" cx="55" cy="55" r="46"
            stroke-dasharray="${(2 * Math.PI * 46).toFixed(1)}" stroke-dashoffset="${(2 * Math.PI * 46 * (1 - pct / 100)).toFixed(1)}"/>
          <text class="ring-num" x="55" y="56" text-anchor="middle">${pct}%</text>
          <text class="ring-cap" x="55" y="74" text-anchor="middle">${s.done}/${s.total} 单元</text>
        </svg>
        <div><h3 style="font-size:16px">学习进度</h3><p>按四条路线推进，测验与实验都计入掌握度</p></div>
      </div>
      <div class="card"><h3>${s.quizN} 场 / 平均 ${s.avg} 分</h3><p>测验成绩（平均正确率）</p></div>
      <div class="card"><h3>${s.expN} 条</h3><p>实验记录 · ${store.expVisitedCount()}/${Object.keys(EXPERIMENTS).length} 个实验已打开</p></div>
      <div class="card"><h3>★ ${achN}/${ACHIEVEMENTS.length}</h3><p>成就徽章 · <a href="#/achievements">成就殿堂</a></p></div>
    </div>
    <h2 style="margin:10px 0">今日炼金任务</h2>
    <div class="daily-row">
      ${dailyItems.map(([k, t, done, d]) => `<div class="daily-item ${done ? 'done' : ''}"><b>${done ? '✓ ' : '○ '}${t}</b>${d}</div>`).join('')}
    </div>
    <h2 style="margin:26px 0 10px">学习路线</h2>
    ${diagnostic ? `<div class="panel gold"><h3>你的诊断起点：${level.code} · ${level.name}</h3><p>${level.desc} 诊断结果已保存，可跨设备同步；这只是起点建议，不限制你浏览任何课程。</p><p><a class="btn small primary" href="${levelRoute(level.id)}">进入 ${level.code} 层级</a> <a class="btn small" href="#/diagnostic">查看 / 重测</a></p></div>` : ''}
    <div class="grid g4">
      ${TRACKS.map(t => `<div class="card" style="${t.id === track.id ? 'border-color:var(--gold)' : ''}">
        <span class="badge ${t.id === track.id ? 'gold' : ''}">${t.units.length} 单元</span>
        <h3 style="margin-top:8px">${t.name}</h3><p>${t.desc}</p>
        <p style="margin-top:10px"><a class="btn small" href="#/learn#${t.id}">进入 ${t.name.split('·')[0].trim()}</a></p>
      </div>`).join('')}
    </div>
    <h2 style="margin:30px 0 10px">功能地图</h2>
    <div class="grid g3">
      ${[
        ['起源时间轴', '10 个历史阶段，从人类与火到计算化学', '#/timeline'],
        ['历史剧情关卡', '波义耳、拉瓦锡与燃素说：用实验记录推动三章科学革命', '#/story'],
        ['炼金图鉴', '符号解码器 + 术语库 + 实验速查，一站查阅', '#/glossary'],
        ['课程系统', `四线 ${s.total} 单元，每单元六层教学 + FAQ + 测验`, '#/learn'],
        ['虚拟实验室', `${Object.keys(EXPERIMENTS).length} 个实验：目标清单、步骤向导、拖拽操作与方程式横幅`, '#/lab'],
        ['分层工作台', '制氧气工作台：分层引擎 + 步骤红绿灯 + 粒子现象（v3 试点）', '#/exp/o2lab'],
        ['试剂库', `${CHEM_COUNT} 种化学品：GHS 危象、CAS/SMILES、储废规范（PubChem 补全）`, '#/chems'],
        ['练习场', '器材辨识 · 操作纠错 · 定量计算，配置生成 5 题一练', '#/practice'],
        ['实验本', '自动记录数据，导出 CSV、打印报告', '#/notebook'],
        ['掌握地图', '按测验成绩着色的知识掌握热力图', '#/mastery'],
        ['术语闪卡', '翻卡复习核心概念，正反面问答式', '#/flashcards'],
        ['成就殿堂', `${ACHIEVEMENTS.length} 枚徽章 + 可打印的炼金术士证书`, '#/achievements'],
        ['离线导师 & 教师端', '苏格拉底问答、班级管理与作业单打印', '#/tutor']
      ].map(([t, d, href]) => `<div class="card"><h3>${t}</h3><p>${d}</p><p style="margin-top:8px"><a href="${href}">打开 →</a></p></div>`).join('')}
    </div>
    <div class="panel gold" style="margin-top:30px">
      <h3>今日推荐</h3>
      <p>${track.name} 之 <a href="#/unit/${nextLesson.id}">${nextLesson.title}</a> —— ${nextLesson.subtitle}（约 ${nextLesson.minutes} 分钟）。学完记得做小测验，掌握地图会点亮它。</p>
    </div>`;
  enhanceGlossary(view);
  const reP = view.querySelector('#re-persona');
  if (reP) reP.addEventListener('click', () => {
    store.setPersona(null);
    maybeOnboarding(true);
  });
  view.querySelector('#home-search').addEventListener('click', openSearch);
  maybeOnboarding();
}

function viewTimeline() {
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 起源时间轴</div>
    <h1>化学与炼金术起源时间轴</h1>
    <p class="muted">从人类第一次控制火，到在电脑里计算分子。点击每个阶段展开详情、关键人物与思考题。</p>
    <div class="panel gold story-entry">
      <h3>历史剧情关卡 · 气体革命三章</h3>
      <p>从波义耳的定量测量，到拉瓦锡的质量账本，再亲手审查燃素说。剧情、实验记录与史实解读会依次解锁。</p>
      <p><a class="btn small primary" href="#/story">进入剧情线</a> <span class="badge gold">${store.storyCompletedCount()}/${STORIES.length} 章已完成</span></p>
    </div>
    <div class="tl">
      ${TIMELINE.map((s, i) => `
      <div class="tl-item" data-i="${i}">
        <div class="tl-era">${s.era}</div>
        <h3>${s.title}</h3>
        <div class="tl-body">${s.summary}</div>
        <button class="btn small" data-toggle="${i}" style="margin-top:10px">展开详情</button>
        ${s.id === 'gas' ? '<a class="btn small ghost" href="#/story" style="margin-top:10px">进入历史剧情：气体革命 →</a>' : ''}
        <div class="tl-extra">
          ${s.details.map(d => `<div>${d}</div>`).join('')}
          <h4>关键人物</h4><ul>${s.people.map(p => `<li><b>${p.n}</b> — ${p.d}</li>`).join('')}</ul>
          <h4>关键事件</h4><ul>${s.events.map(e => `<li>${e}</li>`).join('')}</ul>
          <h4>与现代化学的联系</h4><div>${s.connection}</div>
          <div class="link-q">${s.question}　<a href="#/unit/${s.link}">→ 进入相关课程单元</a></div>
        </div>
      </div>`).join('')}
    </div>`;
  enhanceGlossary(view);
  view.querySelectorAll('[data-toggle]').forEach(btn => btn.addEventListener('click', () => {
    const item = view.querySelector(`.tl-item[data-i="${btn.dataset.toggle}"]`);
    item.classList.toggle('open');
    btn.textContent = item.classList.contains('open') ? '收起详情' : '展开详情';
  }));
}

function storyDataset(dataset) {
  return `<div class="story-data"><h3>${dataset.title}</h3><div class="table-wrap"><table><thead><tr>${dataset.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${dataset.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

function viewStoryIndex() {
  const completed = store.storyCompletedCount();
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 历史剧情关卡</div>
    <h1>气体革命 · 历史剧情关卡</h1>
    <p class="muted">三章连续故事：先进入历史现场，再完成时代任务，用实验本中的真实记录回答问题，最后读懂理论为什么改变。</p>
    <div class="story-progress">
      <div><b>剧情进度</b><span>${completed}/${STORIES.length} 章已完成</span></div>
      <div class="story-progress-track"><i style="width:${completed / STORIES.length * 100}%"></i></div>
      <p>关卡按顺序解锁；已完成的章节可以重访。任务证据使用你在虚拟实验中记录的数据，并随存档跨设备同步。</p>
    </div>
    <div class="story-grid">
      ${STORIES.map((story, index) => {
        const unlocked = isStoryUnlocked(story, store.state.stories);
        const done = !!store.state.stories[story.id]?.completed;
        const status = done ? '已完成 · 可重访' : unlocked ? '已解锁' : '完成上一章后解锁';
        const body = `<span class="story-number">${story.numeral}</span><span class="story-era">${story.era}</span><h2>${story.title}</h2><p>${story.subtitle}</p><span class="story-status ${done ? 'done' : unlocked ? 'open' : 'locked'}">${status}</span>${!unlocked && index > 0 ? `<span class="story-prev">上一章：${STORIES[index - 1].title}</span>` : ''}`;
        return unlocked ? `<a class="story-card ${done ? 'completed' : ''}" href="#/story/${story.id}">${body}</a>` : `<div class="story-card locked" aria-disabled="true">${body}</div>`;
      }).join('')}
    </div>
    <div class="panel gold story-entry">
      <h3>这不是“历史背景装饰”</h3>
      <p>每一关都要求可核对的证据：受控变量、定量读数或产物变化。你会看到旧理论曾经解释了什么，也会看到精确测量怎样暴露它的裂缝。</p>
      <p><a class="btn small" href="#/timeline">回到完整时间轴</a> <a class="btn small ghost" href="#/notebook">查看实验本</a></p>
    </div>`;
}

function viewStory(id) {
  const story = storyById(id);
  if (!story) { view.innerHTML = '<div class="panel">剧情关卡不存在。</div>'; return; }
  if (!isStoryUnlocked(story, store.state.stories)) {
    const index = STORIES.findIndex(item => item.id === story.id);
    view.innerHTML = `<div class="crumb"><a href="#/story">历史剧情关卡</a> / ${story.title}</div><div class="panel story-locked"><h1>这一章尚未解锁</h1><p>请先完成「${STORIES[index - 1].title}」，再用证据开启下一段历史。</p><p><a class="btn primary" href="#/story/${STORIES[index - 1].id}">返回上一章</a> <a class="btn ghost" href="#/story">查看剧情进度</a></p></div>`;
    return;
  }

  const progress = store.visitStory(id);
  let selected = null;
  let feedback = '';
  const phases = ['intro', 'mission', 'question', 'complete'];
  const phaseLabels = { intro: '剧情引入', mission: '时代任务', question: '证据问答', interpretation: '史实解读', complete: '史实解读' };

  function paint() {
    let phase = [...phases, 'interpretation'].includes(progress.phase) ? progress.phase : progress.completed ? 'complete' : 'intro';
    if ((phase === 'question' || phase === 'interpretation') && !storyEvidence(story, store.state.notebook).ready) phase = 'mission';
    const phaseIndex = phase === 'interpretation' ? 3 : phases.indexOf(phase);
    let content = '';

    if (phase === 'intro') {
      content = `<section class="story-panel"><span class="story-kicker">第 ${story.order} 章 · ${story.era}</span><h2>${story.subtitle}</h2><p class="story-lead">${story.intro}</p><div class="story-context">${story.context.map(item => `<p>${item}</p>`).join('')}</div><div class="story-actions"><button class="btn primary" id="story-accept">接受时代任务 →</button><a class="btn ghost" href="#/timeline">回到时间轴</a></div></section>`;
    } else if (phase === 'mission') {
      const evidence = storyEvidence(story, store.state.notebook);
      const exp = EXPERIMENTS[story.mission.experiment];
      content = `<section class="story-panel"><span class="story-kicker">时代任务 · ${story.era}</span><h2>${story.mission.title}</h2><p class="story-lead">${story.mission.brief}</p><div class="story-mission"><h3>实验台指令</h3><p>${story.mission.recordHint}</p><div class="story-actions"><a class="btn primary" href="#/exp/${story.mission.experiment}?return=story/${story.id}">进入「${exp.title}」</a><a class="btn ghost" href="#/notebook">查看实验本</a></div><p class="muted">完成操作后，务必点击实验中的“记录数据到实验本”，再返回本关。</p></div><div class="story-evidence ${evidence.ready ? 'ready' : ''}"><h3>${evidence.ready ? '证据已齐' : '等待实验记录'}</h3><p>${escapeHtml(evidence.detail)}</p>${evidence.rows.length ? `<div class="table-wrap"><table><thead><tr>${evidence.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${evidence.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}</div><div class="story-actions"><button class="btn primary" id="story-read" ${evidence.ready ? '' : 'disabled'}>解读证据 →</button></div></section>`;
    } else if (phase === 'question') {
      content = `<section class="story-panel"><span class="story-kicker">证据问答</span><h2>${story.question.q}</h2>${storyDataset(story.dataset)}<div class="story-options">${story.question.opts.map((option, index) => `<button class="story-choice ${selected === index ? 'selected' : ''}" data-answer="${index}"><b>${'ABCD'[index]}</b><span>${option}</span></button>`).join('')}</div>${feedback ? `<p class="story-feedback wrong" role="alert">${feedback}</p>` : ''}<div class="story-actions"><button class="btn primary" id="story-submit" ${selected === null ? 'disabled' : ''}>提交证据解释</button><a class="btn ghost" href="#/exp/${story.mission.experiment}?return=story/${story.id}">返回实验核对</a></div></section>`;
    } else if (phase === 'interpretation') {
      content = `<section class="story-panel story-reading"><span class="story-kicker">证据成立 · 历史解释更新</span><h2>${story.interpretation.title}</h2>${story.interpretation.paragraphs.map(p => `<p>${p}</p>`).join('')}<div class="story-takeaway"><b>本章结论</b><p>${story.interpretation.takeaway}</p></div><div class="story-actions"><button class="btn primary" id="story-finish">完成本关${STORIES[story.order] ? '并解锁下一章' : ''}</button><a class="btn ghost" href="#/unit/${story.relatedUnit}">进入相关课程</a></div></section>`;
    } else {
      const next = STORIES[story.order];
      content = `<section class="story-panel story-complete"><span class="story-kicker">第 ${story.order} 章 · 已完成</span><h2>你已经改写了这一章的科学账本</h2><p class="story-lead">${story.interpretation.takeaway}</p><div class="story-takeaway"><b>留下的证据</b><p>${story.mission.readyText}</p></div>${next ? `<p>新章节已解锁：<a class="btn primary" href="#/story/${next.id}">${next.numeral} · ${next.title} →</a></p>` : '<p>三章剧情全部完成。你已经走过从定量气体研究到氧化学说确立的关键历程。</p>'}<div class="story-actions"><button class="btn ghost" id="story-replay">重玩本关</button><a class="btn ghost" href="#/story">查看剧情进度</a><a class="btn ghost" href="#/unit/${story.relatedUnit}">巩固相关课程</a></div></section>`;
    }

    view.innerHTML = `<div class="crumb"><a href="#/story">历史剧情关卡</a> / 第 ${story.order} 章</div><div class="story-shell"><div class="story-chapter"><span>${story.numeral}</span><div><small>${story.era}</small><h1>${story.title}</h1></div></div><ol class="story-steps">${phases.map((item, index) => `<li class="${index < phaseIndex ? 'done' : index === phaseIndex ? 'current' : ''}"><i>${index < phaseIndex ? '✓' : index + 1}</i>${phaseLabels[item]}</li>`).join('')}</ol>${content}</div>`;
    view.querySelector('#story-accept')?.addEventListener('click', () => { store.setStoryPhase(id, 'mission'); paint(); });
    view.querySelector('#story-read')?.addEventListener('click', () => { store.setStoryPhase(id, 'question'); paint(); });
    view.querySelectorAll('[data-answer]').forEach(button => button.addEventListener('click', () => {
      selected = Number(button.dataset.answer);
      feedback = '';
      paint();
    }));
    view.querySelector('#story-submit')?.addEventListener('click', () => {
      if (selected === null) return;
      if (selected === story.question.a) {
        store.setStoryPhase(id, 'interpretation');
        feedback = '';
        paint();
      } else {
        feedback = '这份解释与证据不符。再核对读数、体系边界和物质去向，然后选择一次。';
        paint();
      }
    });
    view.querySelector('#story-finish')?.addEventListener('click', () => {
      if (store.completeStory(id)) toast('历史章节完成：' + story.title);
      paint();
    });
    view.querySelector('#story-replay')?.addEventListener('click', () => { selected = null; store.setStoryPhase(id, 'intro'); paint(); });
  }

  paint();
}

function viewSymbols() {
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 炼金符号</div>
    <h1>炼金符号解码器</h1>
    <p class="muted">炼金术士用符号记录他们的物质观。点击查看每个符号的历史含义，以及现代科学如何重新解释它。</p>
    <div class="sym-grid">
      ${SYMBOLS.map((s, i) => `<div class="sym-card" data-i="${i}">
        <div class="glyph">${s.glyph}</div>
        <div class="nm">${s.name}</div>
        <div class="muted" style="font-size:12px">${s.en}</div>
      </div>`).join('')}
    </div>`;
  view.querySelectorAll('.sym-card').forEach(card => card.addEventListener('click', () => {
    const s = SYMBOLS[+card.dataset.i];
    openModal(`
      <h3>${s.glyph.startsWith('<svg') ? '' : '<span style="font-size:34px;margin-right:10px">' + s.glyph + '</span>'}${s.name} · ${s.en}</h3>
      <p><b>含义</b>：${s.meaning}</p>
      <p><b>历史</b>：${s.history}</p>
      <p><b>现代科学</b>：${s.science}</p>
      <p style="margin-top:12px"><a class="btn small" href="#/unit/${s.link}" onclick="document.getElementById('modal-root').innerHTML=''">去相关课程单元 →</a></p>`);
  }));
}

function viewLearn() {
  const hash = location.hash;
  const trackMatch = hash.match(/^#\/learn#([^?]+)/);
  const trackPart = trackMatch ? trackMatch[1] : '';
  const queryIndex = hash.indexOf('?');
  const params = new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : '');
  const diagnostic = currentDiagnostic();
  const requestedTrack = TRACKS.find(t => t.id === trackPart);
  const activeTrack = requestedTrack || (diagnostic ? trackOf(unitsAtLevel(diagnostic.recommendedLevel)[0]) : TRACKS.find(t => t.id === PERSONA_RECOMMEND[store.state.persona])) || TRACKS[0];
  const requestedLevel = params.has('level') ? levelById(params.get('level')) : null;
  const activeLevel = params.has('level') ? (requestedLevel ? requestedLevel.id : null) : (!trackPart && diagnostic ? diagnostic.recommendedLevel : null);
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 课程</div>
    <h1>课程：从零基础到精通</h1>
    <p class="muted">四条主题路线覆盖历史、中学、大学与应用；L0–L${MAX_LEVEL} 是跨路线的能力层级。每单元六层教学：历史现场 → 生活现象 → 科学原理 → 公式推导 → 虚拟实验 → 综合挑战。</p>
    <div class="exp-actions" style="margin:16px 0">
      <a class="btn ${diagnostic ? '' : 'primary'}" href="#/diagnostic">${diagnostic ? '查看入门诊断' : '先做入门诊断'}</a>
      ${diagnostic ? `<span class="badge gold">推荐 ${levelById(diagnostic.recommendedLevel).code} · ${levelById(diagnostic.recommendedLevel).name}</span>` : ''}
    </div>
    <h2 style="margin:24px 0 10px">能力层级</h2>
    <div class="level-map">
      ${LEVELS.map(l => {
        const units = unitsAtLevel(l.id);
        const done = units.filter(u => store.isDone(u.id)).length;
        return `<button class="level-card ${activeLevel === l.id ? 'active' : ''}" data-level="${l.id}">
          <span class="level-code">${l.code}</span><b>${l.name}</b><span>${done}/${units.length} 单元</span>
          <p>${l.desc}</p>${diagnostic && diagnostic.recommendedLevel === l.id ? '<em>诊断推荐起点</em>' : ''}
        </button>`;
      }).join('')}
    </div>
    <div class="exp-actions level-filter" style="margin:16px 0">
      <button class="btn ${activeLevel === null ? 'primary' : ''}" data-level="all">全部层级</button>
      ${LEVELS.map(l => `<button class="btn ${activeLevel === l.id ? 'primary' : ''}" data-level="${l.id}">${l.code} ${l.name}</button>`).join('')}
    </div>
    <div class="exp-actions" style="margin:16px 0">
      ${TRACKS.map(t => `<button class="btn ${activeLevel === null && t.id === activeTrack.id ? 'primary' : ''}" data-track="${t.id}">${t.name}</button>`).join('')}
    </div>
    <div id="track-units"></div>`;
  const container = view.querySelector('#track-units');
  const renderUnits = () => {
    const level = activeLevel === null ? null : levelById(activeLevel);
    const units = level ? unitsAtLevel(level.id) : activeTrack.units;
    const title = level ? level.code + ' · ' + level.name : activeTrack.name;
    const desc = level ? level.desc + '（跨四条主题路线）' : activeTrack.desc;
    container.innerHTML = `<div class="panel gold"><h3>${title}</h3><p>${desc}</p></div>
      <div class="grid g2">
      ${units.map(u => {
        const sc = scoreOf(u.id);
        const done = store.isDone(u.id);
        const ul = unitLevel(u), ut = trackOf(u);
        return `<div class="card">
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap">
            <span class="badge ${done ? 'green' : sc > 0 ? 'gold' : ''}">${done ? '已完成' : sc > 0 ? '进行中' : '未开始'}</span>
            <span class="badge blue">${ul.code} ${ul.name}</span>
            ${store.quizOf(u.id) ? `<span class="badge blue">测验 ${sc} 分</span>` : ''}
            <span class="badge">${u.minutes} 分钟</span>
          </div>
          <h3><a href="#/unit/${u.id}">${u.title}</a></h3>
          <p>${u.subtitle}</p><p class="muted" style="font-size:12px">${ut.name}</p>
          <div class="bar"><i style="width:${sc}%"></i></div>
        </div>`;
      }).join('')}
      </div>`;
  };
  view.querySelectorAll('[data-track]').forEach(btn => btn.addEventListener('click', () => {
    location.hash = '#/learn#' + btn.dataset.track + '?level=all';
  }));
  view.querySelectorAll('.level-filter [data-level]').forEach(btn => btn.addEventListener('click', () => {
    location.hash = btn.dataset.level === 'all' ? '#/learn#' + activeTrack.id + '?level=all' : levelRoute(+btn.dataset.level);
  }));
  view.querySelectorAll('.level-map [data-level]').forEach(btn => btn.addEventListener('click', () => {
    location.hash = levelRoute(+btn.dataset.level);
  }));
  renderUnits();
}

function viewDiagnostic() {
  const saved = currentDiagnostic();
  let answers = Array(DIAGNOSTIC_QUESTIONS.length).fill(null);
  let index = 0;

  const renderIntro = () => {
    const level = saved ? levelById(saved.recommendedLevel) : null;
    view.innerHTML = `
      <div class="crumb"><a href="#/home">首页</a> / 入门诊断</div>
      <h1>找到你的化学起点</h1>
      <p class="muted">${DIAGNOSTIC_QUESTIONS.length} 道题，约 6 分钟。题目覆盖 L0–L${MAX_LEVEL} 五个层级，用于推荐起点，不是考试，也不限制你选课。</p>
      <div class="level-map diagnostic-levels">
        ${LEVELS.map(l => `<div class="level-card"><span class="level-code">${l.code}</span><b>${l.name}</b><span>3 道诊断题</span><p>${l.desc}</p></div>`).join('')}
      </div>
      <div class="panel gold">
        <h3>诊断如何推荐</h3>
        <p>每个层级 3 题：L0–L${MAX_LEVEL - 1} 答对至少 2 题，视为可以尝试下一层级；L${MAX_LEVEL} 答对至少 2 题，视为已展现自由研究基础。系统从 L0 逐级检查，推荐第一个尚未稳固掌握的层级。结果会保存在本机，并随账号云同步。</p>
        ${saved ? `<p><b>上次结果：${level.code} · ${level.name}</b>，答对 ${saved.correct}/${saved.total} 题${saved.ts ? ' · ' + new Date(saved.ts).toLocaleDateString('zh-CN') : ''}。</p>` : ''}
        <div class="exp-actions">
          <button class="btn primary" id="diag-start">${saved ? '重新诊断' : '开始诊断'}</button>
          ${saved ? `<button class="btn" id="diag-saved">查看上次结果</button><a class="btn ghost" href="${levelRoute(level.id)}">进入推荐层级</a>` : '<a class="btn ghost" href="#/learn">先浏览课程</a>'}
        </div>
      </div>`;
    view.querySelector('#diag-start').addEventListener('click', () => {
      answers = Array(DIAGNOSTIC_QUESTIONS.length).fill(null);
      index = 0;
      renderQuestion();
    });
    const prev = view.querySelector('#diag-saved');
    if (prev) prev.addEventListener('click', () => renderResult(saved));
  };

  const renderQuestion = () => {
    const q = DIAGNOSTIC_QUESTIONS[index];
    const level = levelById(q.level);
    const answered = answers.filter(a => a !== null).length;
    view.innerHTML = `
      <div class="crumb"><a href="#/home">首页</a> / 入门诊断</div>
      <div class="diag-status"><span>第 ${index + 1} / ${DIAGNOSTIC_QUESTIONS.length} 题</span><span>已作答 ${answered} 题</span></div>
      <div class="bar diag-progress"><i style="width:${answered / DIAGNOSTIC_QUESTIONS.length * 100}%"></i></div>
      <section class="panel diag-question" id="diag-question" tabindex="-1">
        <div class="exp-actions"><span class="badge blue">${level.code} · ${level.name}</span><span class="badge">${q.skill}</span></div>
        <h2>${q.q}</h2>
        <div class="diag-options">
          ${q.opts.map((o, oi) => `<button class="diag-option ${answers[index] === oi ? 'selected' : ''}" data-option="${oi}" aria-pressed="${answers[index] === oi}">${String.fromCharCode(65 + oi)}. ${o}</button>`).join('')}
        </div>
        <div class="exp-actions" style="margin-top:22px">
          <button class="btn ghost" id="diag-prev" ${index === 0 ? 'disabled' : ''}>上一题</button>
          <button class="btn primary" id="diag-next" ${answers[index] === null ? 'disabled' : ''}>${index === DIAGNOSTIC_QUESTIONS.length - 1 ? '完成诊断' : '下一题'}</button>
        </div>
      </section>
      <p class="muted" style="font-size:13px">答题时不显示对错，完成后统一查看解析；可以返回修改已作答的题目。</p>`;
    view.querySelectorAll('[data-option]').forEach(btn => btn.addEventListener('click', () => {
      answers[index] = +btn.dataset.option;
      view.querySelectorAll('[data-option]').forEach(b => {
        const selected = b === btn;
        b.classList.toggle('selected', selected);
        b.setAttribute('aria-pressed', String(selected));
      });
      view.querySelector('#diag-next').disabled = false;
      view.querySelector('.diag-status span:last-child').textContent = '已作答 ' + answers.filter(a => a !== null).length + ' 题';
      view.querySelector('.diag-progress i').style.width = answers.filter(a => a !== null).length / DIAGNOSTIC_QUESTIONS.length * 100 + '%';
    }));
    view.querySelector('#diag-prev').addEventListener('click', () => { if (index > 0) { index--; renderQuestion(); } });
    view.querySelector('#diag-next').addEventListener('click', () => {
      if (answers[index] === null) return;
      if (index < DIAGNOSTIC_QUESTIONS.length - 1) { index++; renderQuestion(); }
      else {
        const result = scoreDiagnostic(answers);
        store.setDiagnostic(result);
        renderResult(Object.assign({}, result, { ts: store.state.diagnostic.ts }));
      }
    });
    view.scrollTop = 0;
    window.scrollTo(0, 0);
    const heading = view.querySelector('#diag-question');
    if (heading) heading.focus({ preventScroll: true });
  };

  const renderResult = result => {
    const level = levelById(result.recommendedLevel);
    const units = unitsAtLevel(level.id);
    const first = units.find(u => !store.isDone(u.id)) || units[0];
    const wrong = DIAGNOSTIC_QUESTIONS.map((q, i) => ({ q, i, answer: result.answers[i] })).filter(x => x.answer !== x.q.a);
    view.innerHTML = `
      <div class="crumb"><a href="#/home">首页</a> / 入门诊断结果</div>
      <h1>推荐起点：${level.code} · ${level.name}</h1>
      <p class="muted">答对 ${result.correct} / ${result.total} 题。${level.id === LEVELS.length - 1 ? '你已展现研究与应用基础，建议继续用真实课题挑战自己。' : '建议先稳固当前层级，再向下一层推进。'}这不是能力标签，你可以随时自由选课。</p>
      <div class="panel gold diag-result">
        <span class="badge gold">${level.code}</span><h2 style="margin:8px 0">${level.name}</h2><p>${level.desc}</p>
        <div class="exp-actions"><a class="btn primary" href="#/unit/${first.id}">开始：${first.title}</a><a class="btn" href="${levelRoute(level.id)}">查看 ${level.code} 全部课程</a><button class="btn ghost" id="diag-again">重新诊断</button></div>
      </div>
      <h2 style="margin:24px 0 10px">各层级表现</h2>
      <div class="diag-scores">
        ${result.scores.map(score => {
          const sl = levelById(score.level);
          return `<div class="card"><div class="exp-actions"><b>${sl.code} · ${sl.name}</b><span class="badge ${score.correct >= 2 ? 'green' : 'gold'}">${score.correct}/${score.total} · ${score.pct} 分</span></div><div class="bar"><i style="width:${score.pct}%"></i></div><p>${score.correct >= 2 ? (score.level === LEVELS.length - 1 ? '已展现研究与应用基础' : '已具备尝试下一层的基础') : '建议从这一层巩固'}</p></div>`;
        }).join('')}
      </div>
      <h2 style="margin:26px 0 10px">${wrong.length ? '需要回顾的题目' : '全部答对'}</h2>
      ${wrong.length ? `<div class="diag-review">${wrong.map(({ q, i, answer }) => `
        <details class="faq-item"><summary>${i + 1}. ${q.skill} · ${q.q}</summary>
          <p><b>你的答案：</b>${q.opts[answer]}</p><p><b>正确答案：</b>${q.opts[q.a]}</p><p>${q.e}</p>
          <p><a href="#/unit/${q.unitId}">回到相关课程：${unitById(q.unitId).title} →</a></p>
        </details>`).join('')}</div>` : `<div class="panel"><p>五个层级都展现了扎实基础，建议从 L${MAX_LEVEL} 的自由研究课题继续挑战。</p></div>`}`;
    view.querySelector('#diag-again').addEventListener('click', () => {
      answers = Array(DIAGNOSTIC_QUESTIONS.length).fill(null);
      index = 0;
      renderQuestion();
    });
    view.scrollTop = 0;
    window.scrollTo(0, 0);
  };

  renderIntro();
}

function renderQuiz(container, unitId) {
  const qs = QUIZZES[unitId] || [];
  if (!qs.length) { container.innerHTML = '<p class="muted">本单元暂无测验。</p>'; return; }
  let answered = 0, correct = 0;
  container.innerHTML = `
    <p class="muted">4 道题，答完自动评分并计入掌握地图。</p>
    ${qs.map((q, qi) => `
      <div class="quiz-q" data-qi="${qi}">
        <p><b>Q${qi + 1}.</b> ${q.q}</p>
        ${q.opts.map((o, oi) => `<div class="quiz-opt" data-q="${qi}" data-o="${oi}">${'ABCD'[oi]}. ${o}</div>`).join('')}
        <div class="quiz-explain" style="display:none">${q.e}</div>
      </div>`).join('')}
    <div id="quiz-result" style="margin-top:14px"></div>`;
  container.querySelectorAll('.quiz-opt').forEach(opt => opt.addEventListener('click', () => {
    const qi = +opt.dataset.q, oi = +opt.dataset.o;
    const block = container.querySelector(`.quiz-q[data-qi="${qi}"]`);
    if (block.dataset.done) return;
    block.dataset.done = '1';
    block.querySelectorAll('.quiz-opt').forEach((o, i) => {
      if (i === qs[qi].a) o.classList.add('correct');
      else if (i === oi) o.classList.add('wrong');
    });
    block.querySelector('.quiz-explain').style.display = 'block';
    answered++;
    if (oi === qs[qi].a) correct++;
    if (answered === qs.length) {
      const pct = Math.round(correct / qs.length * 100);
      store.setQuiz(unitId, correct, qs.length);
      achieve('first_quiz');
      if (pct === 100) achieve('quiz_ace');
      if (Object.keys(store.state.quiz).length >= 5) achieve('quiz_five');
      container.querySelector('#quiz-result').innerHTML =
        `<div class="panel gold"><h3>得分：${correct}/${qs.length}（${pct} 分）</h3>
        <p>${pct >= 75 ? '掌握扎实！去下一单元吧。' : '建议回顾错题解析，再复习本单元的关键段落。'}</p>
        <p><a class="btn small" href="#/mastery">查看掌握地图</a>　<a class="btn small" href="#/learn">回到课程列表</a></p></div>`;
      toast('测验已记录：' + pct + ' 分');
    }
  }));
}

function viewUnit(id) {
  const u = unitById(id);
  if (!u) { view.innerHTML = '<div class="panel">单元不存在。</div>'; return; }
  const t = trackOf(u);
  const ul = unitLevel(u);
  store.visit(id);
  lastContext = { unit: u.title };
  const prev = prevUnit(id), next = nextUnit(id);
  const done = store.isDone(id);
  view.innerHTML = `
    <div class="crumb"><a href="#/learn">课程</a> / ${t.name} / ${u.title}</div>
    <div class="lesson-head">
      <h1>${u.title}</h1>
      <span class="badge gold">${t.name.split('·')[0].trim()}</span>
      <span class="badge blue">${ul.code} · ${ul.name}</span>
      <span class="badge">${u.minutes} 分钟</span>
      ${done ? '<span class="badge green">已完成</span>' : ''}
    </div>
    <p class="muted">${u.subtitle}</p>
    <div class="track-toggle" id="u-track" title="双轨解释：同一知识点，白话版听得懂，专业版写得全">
      <button data-t="plain" class="on">🗣 白话版</button><button data-t="pro">🔬 专业版</button>
    </div>
    <div class="section"><h3>历史现场</h3><div class="body">${u.story}</div></div>
    <div class="section"><h3>知识讲解（双轨）</h3><div class="body" id="u-dual"></div></div>
    <div class="section" id="u-formula-sec"><h3>公式与推导（专业）</h3><div class="body">${u.formula}</div></div>
    <div class="section"><h3>虚拟实验</h3><div class="body">
      ${u.lab && u.lab.id ? `<p>${u.lab.note}</p><p><a class="btn primary" href="#/exp/${u.lab.id}">进入实验：${EXPERIMENTS[u.lab.id].title} →</a></p>` : `<p>${u.lab ? u.lab.note : ''}</p>`}
    </div></div>
    <div class="section"><h3>综合挑战</h3><div class="body">${u.challenge}</div></div>
    <div class="section"><h3>常见疑问</h3>
      ${u.faq.map(f => `<details class="faq-item"><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}
    </div>
    <div class="section"><h3>单元测验</h3><div class="body" id="quiz-box"></div></div>
    <div class="exp-actions" style="margin:24px 0">
      <button class="btn ${done ? '' : 'primary'}" id="u-done">${done ? '取消完成标记' : '标记本单元已完成'}</button>
      ${prev ? `<a class="btn ghost" href="#/unit/${prev.id}">← 上一课：${prev.title}</a>` : ''}
      ${next ? `<a class="btn ghost" href="#/unit/${next.id}">下一课：${next.title} →</a>` : ''}
    </div>`;
  enhanceGlossary(view);
  // 双轨讲解：白话 = 生活现象文本，专业 = 科学原理文本；同一知识点两种讲法随时切换
  const dual = view.querySelector('#u-dual');
  const renderDual = mode => {
    dual.innerHTML = mode === 'plain'
      ? `<p class="dual-note">🗣 白话版：用身边的场景讲明白"为什么"。想看严谨表述和公式，切到 🔬 专业版。</p>${u.life}`
      : `<p class="dual-note">🔬 专业版：规范术语 + 原理推导。白话场景见 🗣 白话版。</p>${u.principle}`;
    enhanceGlossary(dual);
    const fsec = view.querySelector('#u-formula-sec');
    if (fsec) fsec.style.display = mode === 'plain' ? 'none' : '';
  };
  view.querySelectorAll('#u-track button').forEach(btn => btn.addEventListener('click', () => {
    view.querySelectorAll('#u-track button').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    renderDual(btn.dataset.t);
  }));
  renderDual('plain');
  renderQuiz(view.querySelector('#quiz-box'), id);
  view.querySelector('#u-done').addEventListener('click', () => {
    if (store.isDone(id)) { store.unmarkDone(id); }
    else {
      store.markDone(id);
      store.bumpDaily('lesson');
      toast('已完成：' + u.title);
      const n = Object.keys(store.state.lessonsDone).length;
      if (n === 1) achieve('first_lesson');
      if (n === 5) achieve('five_lessons');
      if (n === 10) achieve('ten_lessons');
      if (n === ALL_UNITS.length) achieve('all_lessons');
    }
    viewUnit(id);
  });
  view.scrollTop = 0;
}

function viewLab() {
  const CATS = {
    basic: '基础感知（零基础友好）',
    core: '中学核心',
    adv: '进阶探究'
  };
  const catOf = e => {
    const level = Number.isInteger(e.min_level) ? e.min_level : 0;
    if (level === 0) return 'basic';
    if (level <= 2) return 'core';
    return 'adv';
  };
  const grouped = { basic: [], core: [], adv: [] };
  Object.values(EXPERIMENTS).forEach(e => grouped[catOf(e)].push(e));
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 虚拟实验室</div>
    <h1>虚拟实验室</h1>
    <p class="muted">${Object.keys(EXPERIMENTS).length} 个可交互实验：目标清单自动打勾、步骤向导、拖拽操作、实时成分面板与方程式横幅——像闯关一样做实验。每次数据都可记录到实验本。</p>
    <div class="tabbar" id="lab-tabs">
      <button data-c="all" class="on">全部（${Object.keys(EXPERIMENTS).length}）</button>
      ${Object.entries(CATS).map(([k, v]) => `<button data-c="${k}">${v.split('（')[0]}（${grouped[k].length}）</button>`).join('')}
    </div>
    <div id="lab-grid"></div>
    <div class="safety"><h4>安全总则</h4><ul>
      <li>本实验室为虚拟模拟，不含真实化学操作。</li>
      <li>现实中的任何化学实验：先穿戴护目镜与实验服，保持通风。</li>
      <li>绝不混合不明物质（84消毒液+洁厕灵会产生剧毒氯气）。</li>
      <li>废液分类收集，不直接倒入下水道。</li>
    </ul></div>`;
  const grid = view.querySelector('#lab-grid');
  const renderGrid = c => {
    const list = c === 'all' ? Object.values(EXPERIMENTS) : grouped[c];
    grid.innerHTML = `<h3 style="margin:14px 0 4px">${c === 'all' ? '全部实验' : CATS[c]}</h3><div class="grid g4">
      ${list.map(e => `<div class="card">
        ${store.state.expsVisited[e.id] ? '<span class="badge green">已打开</span>' : '<span class="badge">未探索</span>'}
        <span class="badge blue">最低 L${e.min_level ?? 0}</span>
        <h3 style="margin-top:6px"><a href="#/exp/${e.id}">${e.title}</a></h3>
        <p>${e.oneLine}</p>
        <p style="margin-top:10px">${e.tags.map(t => `<span class="badge">${t}</span>`).join(' ')}</p>
      </div>`).join('')}
    </div>`;
  };
  view.querySelectorAll('#lab-tabs button').forEach(btn => btn.addEventListener('click', () => {
    view.querySelectorAll('#lab-tabs button').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    renderGrid(btn.dataset.c);
  }));
  renderGrid('all');
}

function viewExp(id) {
  const [expId, query = ''] = String(id).split('?');
  const params = new URLSearchParams(query);
  const returnMatch = String(params.get('return') || '').match(/^story\/([a-z0-9_-]+)$/);
  const returnStory = returnMatch ? storyById(returnMatch[1]) : null;
  const e = expById(expId);
  if (!e) { view.innerHTML = '<div class="panel">实验不存在。</div>'; return; }
  const levelParam = String(params.get('level') || '').trim();
  const requestedLevel = levelParam ? levelById(levelParam) : null;
  const personaLevel = { zero: 0, middle: 1, college: 2, adult: 3, teacher: 1 }[store.state.persona] ?? 0;
  const baseLevel = requestedLevel?.id ?? currentDiagnostic()?.recommendedLevel ?? personaLevel;
  const minLevel = Number.isInteger(e.min_level) ? e.min_level : 0;
  const level = effectiveLevel(baseLevel, minLevel);
  const levelMeta = levelById(level);
  lastContext = { exp: e.title, level, levelCode: levelMeta?.code || 'L' + level };
  const firstVisit = !store.state.expsVisited[expId];
  store.visitExp(expId);
  if (firstVisit && store.expVisitedCount() === Object.keys(EXPERIMENTS).length) achieve('exp_all');
  view.innerHTML = `
    <div class="crumb">${returnStory ? `<a href="#/story/${returnStory.id}">时代任务：${returnStory.title}</a> /` : '<a href="#/lab">虚拟实验室</a> /'} ${e.title}</div>
    <div class="lesson-head"><h1>${e.title}</h1><span class="badge blue" title="实验所需器材与控件按此层级开放">访问层级 ${levelMeta?.code || 'L' + level} · ${levelMeta?.name || ''}</span>${e.tags.map(t => `<span class="badge">${t}</span>`).join('')}</div>
    <p class="muted">${e.oneLine}</p>
    ${returnStory ? `<div class="panel gold story-return"><h3>当前时代任务</h3><p>${returnStory.mission.recordHint}</p></div>` : ''}
    <div class="safety"><h4>安全提示</h4><ul>${e.safety.map(s => `<li>${s}</li>`).join('')}</ul></div>
    <div id="exp-mount"></div>
    <div class="exp-actions">
      <a class="btn ghost" href="#/notebook">查看实验本 →</a>
      ${returnStory ? `<a class="btn primary" href="#/story/${returnStory.id}">返回时代任务，核验证据 →</a>` : '<a class="btn ghost" href="#/lab">返回实验室列表</a>'}
    </div>`;
  e.render(view.querySelector('#exp-mount'), {
    params,
    level,
    minLevel,
    record(params, results) {
      store.addNotebookRecord({ exp: e.id, title: e.title, params, results });
      store.bumpDaily('exp');
      play('record');
      if (store.state.notebook.length === 1) achieve('first_exp');
      if (store.state.notebook.length === 10) achieve('exp_ten');
      toast('已记录到实验本');
    }
  });
  expCleanup = () => e.destroy && e.destroy();
}

function viewMastery() {
  const s = stats();
  const weakest = [...ALL_UNITS].sort((a, b) => scoreOf(a.id) - scoreOf(b.id)).slice(0, 3).filter(u => scoreOf(u.id) < 80);
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 掌握地图</div>
    <h1>知识掌握地图</h1>
    <p class="muted">颜色代表掌握程度：<span class="badge green">≥80 扎实</span> <span class="badge gold">50~79 进行中</span> <span class="badge blue">1~49 薄弱</span> <span class="badge">0 未开始</span>。测验成绩为主，完成课程与浏览也会累积基础分。</p>
    <div class="grid g4" style="margin:16px 0">
      <div class="card"><h3>${Math.round(ALL_UNITS.reduce((sum, u) => sum + scoreOf(u.id), 0) / ALL_UNITS.length)}</h3><p>平均掌握度</p></div>
      <div class="card"><h3>${s.done}</h3><p>已完成单元</p></div>
      <div class="card"><h3>${s.avg}</h3><p>测验平均分</p></div>
      <div class="card"><h3>${s.expN}</h3><p>实验记录数</p></div>
    </div>
    ${weakest.length ? `<div class="panel gold"><h3>建议优先补强</h3><p>${weakest.map(u => `<a href="#/unit/${u.id}">${u.title}</a>`).join('　·　')}</p></div>` : ''}
    <div class="mastery-grid">
      ${ALL_UNITS.map(u => {
        const sc = scoreOf(u.id);
        const cls = sc >= 80 ? 'hot' : sc >= 50 ? 'mid' : sc > 0 ? 'low' : 'zero';
        return `<div class="m-cell ${cls}">
          <div style="display:flex;justify-content:space-between;align-items:baseline">
            <b>${u.title}</b><span class="score">${sc}</span>
          </div>
          <div class="muted" style="font-size:12.5px">${trackOf(u).name.split('·')[0].trim()}</div>
          <div class="bar"><i style="width:${sc}%"></i></div>
          <p style="margin-top:8px"><a class="btn small" href="#/unit/${u.id}">进入学习</a></p>
        </div>`;
      }).join('')}
    </div>`;
}

function viewTutor() {
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 导师</div>
    <h1>离线导师（苏格拉底式）</h1>
    <p class="muted">规则版演示导师：不直接给答案，而是给思考链与追问，引导你自己推出结论。无需联网；未来可接入大模型获得完整对话能力。</p>
    <div class="chat">
      <div class="chat-log" id="t-log">
        <div class="msg bot">你好，我是 LizzAlchemist 的规则导师。问我化学问题（如"什么是摩尔""催化剂为什么加速反应"），或直接点下面的话题按钮。${lastContext.unit ? '我看到你刚学了「' + lastContext.unit + '」。' : ''}</div>
      </div>
      <div class="chips">${QUICK_TOPICS.map(t => `<button class="chip-btn">${t}</button>`).join('')}</div>
      <div class="chat-input">
        <input id="t-in" placeholder="输入你的问题…" autocomplete="off">
        <button class="btn primary" id="t-send">提问</button>
      </div>
    </div>`;
  const log = view.querySelector('#t-log');
  const input = view.querySelector('#t-in');
  const send = q => {
    if (!q.trim()) return;
    log.insertAdjacentHTML('beforeend', `<div class="msg user"></div>`);
    const userMsg = log.lastElementChild;
    userMsg.textContent = q;
    const reply = tutorReply(q, lastContext);
    setTimeout(() => {
      log.insertAdjacentHTML('beforeend', `<div class="msg bot"></div>`);
      const botMsg = log.lastElementChild;
      botMsg.textContent = reply;
      log.scrollTop = log.scrollHeight;
    }, 250);
    input.value = '';
    log.scrollTop = log.scrollHeight;
  };
  view.querySelector('#t-send').addEventListener('click', () => send(input.value));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') send(input.value); });
  view.querySelectorAll('.chip-btn').forEach(b => b.addEventListener('click', () => send(b.textContent)));
}

function viewTeacher() {
  const st = store.state;
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 教师端</div>
    <h1>教师端</h1>
    <p class="muted">演示版（数据保存在本机）：创建班级、布置单元与实验任务、打印作业单。多人同步与真实班级数据需要后端支持，属于后续路线。</p>
    <div class="grid g2" style="margin-top:20px">
      <div class="card">
        <h3>班级管理</h3>
        <div class="exp-actions">
          <input id="cls-name" placeholder="班级名称" style="flex:1;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 12px">
          <button class="btn" id="cls-add">创建班级</button>
        </div>
        ${st.classes.length ? st.classes.map(c => `
          <div class="panel" style="margin:10px 0">
            <b>${c.name}</b>（${c.students.length} 名学生）
            <div class="exp-actions" style="margin:8px 0">
              <input class="stu-name" data-c="${c.id}" placeholder="学生姓名" style="flex:1;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:13px">
              <button class="btn small" data-addstu="${c.id}">添加</button>
            </div>
            <p class="muted" style="font-size:13px">${c.students.join('、') || '暂无学生'}</p>
          </div>`).join('') : '<p class="muted" style="margin-top:10px">还没有班级。</p>'}
      </div>
      <div class="card">
        <h3>布置任务</h3>
        <div class="ctl"><label>任务标题</label><input id="as-title" placeholder="例如：第二周 酸碱滴定" style="width:100%;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 12px"></div>
        <div class="ctl"><label>选择内容（多选）</label>
          <select id="as-item" style="width:100%;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:14px">
            ${ALL_UNITS.map(u => `<option value="unit:${u.id}">课程：${u.title}</option>`).join('')}
            ${Object.values(EXPERIMENTS).map(e => `<option value="exp:${e.id}">实验：${e.title}</option>`).join('')}
          </select></div>
        <div class="ctl"><label>要求说明</label><textarea id="as-note" rows="3" style="width:100%;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 12px;font-family:var(--sans)" placeholder="例如：完成滴定实验3次，误差<2%，记录到实验本"></textarea></div>
        <div class="ctl"><label>截止日期</label><input type="date" id="as-due" style="width:100%;background:var(--bg2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px"></div>
        <button class="btn primary" id="as-add">添加到任务列表</button>
      </div>
    </div>
    <h2 style="margin:26px 0 10px">任务列表</h2>
    ${st.assignments.length ? st.assignments.map(a => `
      <div class="panel">
        <b>${a.title}</b> <span class="badge">${a.created} 发布</span> ${a.due ? `<span class="badge red">截止 ${a.due}</span>` : ''}
        <p class="muted" style="font-size:14px;margin:6px 0">${a.items.map(i => i.startsWith('unit:') ? '课程·' + (unitById(i.slice(5)) || {}).title : '实验·' + (expById(i.slice(4)) || {}).title).join('；')}</p>
        ${a.note ? `<p style="font-size:14px">要求：${a.note}</p>` : ''}
        <div class="exp-actions">
          <button class="btn small" data-printas="${a.id}">打印作业单</button>
          <button class="btn small danger" data-delas="${a.id}">删除</button>
        </div>
      </div>`).join('') : '<p class="muted">暂无任务。用右侧表单布置第一个任务。</p>'}
    <div class="panel gold">
      <h3>教学建议</h3>
      <p><b>中学课堂</b>：建议顺序 A1→B2→B3，每单元 1 课时理论 + 1 次虚拟实验（滴定/速率最受欢迎），课后测验自动记分。</p>
      <p><b>大学课堂</b>：C1-C3 配合量热与速率实验做"数据-理论对照"作业；报告用实验本导出。</p>
      <p><b>兴趣班/社团</b>：从时间轴+符号馆开场，用 d5 综合课题收尾，颁发"炼金术士证书"。</p>
    </div>`;

  view.querySelector('#cls-add').addEventListener('click', () => {
    const name = view.querySelector('#cls-name').value.trim();
    if (!name) return toast('请输入班级名称');
    store.addClass(name); toast('班级已创建'); render();
  });
  view.querySelectorAll('[data-addstu]').forEach(btn => btn.addEventListener('click', () => {
    const input = view.querySelector(`.stu-name[data-c="${btn.dataset.addstu}"]`);
    if (!input.value.trim()) return toast('请输入学生姓名');
    store.addStudent(btn.dataset.addstu, input.value.trim());
    toast('已添加学生'); render();
  }));
  const items = [];
  view.querySelector('#as-add').addEventListener('click', () => {
    const title = view.querySelector('#as-title').value.trim();
    if (!title) return toast('请输入任务标题');
    const item = view.querySelector('#as-item').value;
    if (!items.includes(item)) items.push(item);
    store.addAssignment({ title, items: [...items], due: view.querySelector('#as-due').value, note: view.querySelector('#as-note').value.trim() });
    items.length = 0;
    toast('任务已布置'); render();
  });
  view.querySelectorAll('[data-delas]').forEach(btn => btn.addEventListener('click', () => {
    store.removeAssignment(btn.dataset.delas); render();
  }));
  view.querySelectorAll('[data-printas]').forEach(btn => btn.addEventListener('click', () => {
    const a = st.assignments.find(x => x.id === btn.dataset.printas);
    if (!a) return;
    const rows = a.items.map(i => {
      const o = i.startsWith('unit:') ? unitById(i.slice(5)) : expById(i.slice(4));
      return '<tr><td>' + (i.startsWith('unit:') ? '课程' : '实验') + '</td><td>' + o.title + '</td><td>' + (o.subtitle || o.oneLine) + '</td><td>完成 □ / 测验 ___ 分</td></tr>';
    }).join('');
    printHtml('作业单：' + a.title,
      '<p>发布：' + a.created + (a.due ? '　截止：' + a.due : '') + '</p>' +
      (a.note ? '<p>要求：' + a.note + '</p>' : '') +
      '<table><thead><tr><th>类型</th><th>标题</th><th>内容</th><th>完成情况</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p style="margin-top:14px">姓名：__________　班级：__________　日期：__________</p>');
  }));
}

/* ---------- v2: 图鉴 / 闪卡 / 成就 / 搜索 ---------- */

function viewGlossary() {
  const terms = Object.entries(GLOSSARY);
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 炼金图鉴</div>
    <h1>炼金图鉴</h1>
    <p class="muted">三类速查：历史符号、核心术语、实验速查。配合 ${terms.length} 个术语闪卡复习效果更佳。</p>
    <div class="tabbar" id="g-tabs">
      <button data-t="sym" class="on">炼金符号（${SYMBOLS.length}）</button>
      <button data-t="term">核心术语（${terms.length}）</button>
      <button data-t="exp">实验速查（${Object.keys(EXPERIMENTS).length}）</button>
      <button data-t="app">器材图鉴（${APPARATUS_DEFS.length}）</button>
      <button data-t="chem">试剂图鉴（${CHEM_COUNT}）</button>
    </div>
    <p class="muted" style="margin-top:8px">已解锁图鉴条目 <b>${store.codexCount()}</b> · 在虚拟实验里用过器材、打开过试剂详情就会点亮条目 ✦</p>
    <div id="g-body"></div>`;
  const body = view.querySelector('#g-body');
  const renderSym = () => {
    body.innerHTML = `<div class="sym-grid">
      ${SYMBOLS.map((s, i) => `<div class="sym-card" data-i="${i}">
        <div class="glyph">${s.glyph}</div><div class="nm">${s.name}</div>
        <div class="muted" style="font-size:12px">${s.en}</div>
      </div>`).join('')}</div>`;
    body.querySelectorAll('.sym-card').forEach(card => card.addEventListener('click', () => {
      const s = SYMBOLS[+card.dataset.i];
      openModal(`<h3>${s.glyph.startsWith('<svg') ? '' : '<span style="font-size:34px;margin-right:10px">' + s.glyph + '</span>'}${s.name} · ${s.en}</h3>
        <p><b>含义</b>：${s.meaning}</p><p><b>历史</b>：${s.history}</p><p><b>现代科学</b>：${s.science}</p>
        <p style="margin-top:12px"><a class="btn small" href="#/unit/${s.link}" onclick="document.getElementById('modal-root').innerHTML=''">去相关课程单元 →</a></p>`);
    }));
  };
  const renderTerm = () => {
    body.innerHTML = `<div class="grid g2">${terms.map(([k, g]) => `
      <div class="card"><h3 style="font-size:16px">${g.t}</h3><p>${g.d}</p></div>`).join('')}</div>`;
  };
  const renderExp = () => {
    body.innerHTML = `<div class="grid g2">${Object.values(EXPERIMENTS).map(e => `
      <div class="card"><h3 style="font-size:16px"><a href="#/exp/${e.id}">${e.title}</a></h3>
      <p>${e.oneLine}</p><p>${e.tags.map(t => `<span class="badge">${t}</span>`).join(' ')}</p></div>`).join('')}</div>`;
  };
  /* 器材图鉴：按分类树分组，未解锁条目暗显（点开详情即解锁） */
  const renderApp = () => {
    const seen = store.state.codexSeen;
    const grp = Object.entries(APPARATUS_TREE).map(([cat, node]) => `
      <div class="codex-cat"><h4>${node.name}</h4>
        <div class="sym-grid">${Object.entries(node.children).map(([sub, sn]) => `
          <div style="grid-column:1/-1;font-size:12px;color:var(--muted);margin-top:6px">${sn.name}</div>
          ${(Array.isArray(sn.items) ? sn.items : Object.keys(sn.items)).map(id => {
            const d = APPARATUS_DEFS.find(x => x.id === id);
            if (!d) return '';
            const on = !!seen['app:' + id];
            return `<div class="sym-card app-card ${on ? 'unlocked' : ''}" data-id="${id}">
              <div class="nm">${on ? '✦ ' : ''}${d.name}</div>
              <div class="muted" style="font-size:11px">${d.en}${on ? '' : ' · 未解锁'}</div>
            </div>`;
          }).join('')}
        `).join('')}</div>
      </div>`).join('');
    body.innerHTML = grp;
    body.querySelectorAll('.app-card').forEach(card => card.addEventListener('click', () => {
      const d = APPARATUS_DEFS.find(x => x.id === card.dataset.id);
      if (!d) return;
      store.seeCodex('app:' + d.id);
      openModal(`<h3>${d.name} · ${d.en}${d.alias && d.alias.length ? '（' + d.alias.join('/') + '）' : ''}</h3>
        <p>${(d.typical_uses || []).map(x => `<span class="badge">${x}</span>`).join(' ')}</p>
        ${d.notes ? '<p><b>规范要点</b>：' + d.notes + '</p>' : ''}
        <p class="muted">安全等级 ${d.safety_level || 1} / 3 · 工作台解锁 L${d.min_level ?? 0} · 可探索至 L${MAX_LEVEL}</p>
        <p style="margin-top:10px"><button class="btn small" onclick="document.getElementById('modal-root').innerHTML='';location.hash='#/glossary'">关闭</button></p>`);
      body.innerHTML = ''; renderApp();
    }));
  };
  /* 试剂图鉴：本地详情卡 → 试剂库详情页 */
  const renderChem = () => {
    const seen = store.state.codexSeen;
    body.innerHTML = `<div class="sym-grid">${Object.values(CHEMICALS).map(c => {
      const on = !!seen['chem:' + c.id];
      return `<div class="sym-card app-card ${on ? 'unlocked' : ''}" data-id="${c.id}">
        <div class="nm">${c.name}</div>
        <div class="muted" style="font-size:11px">${c.formula}${on ? ' ✦' : ' · 未解锁'}</div>
      </div>`;
    }).join('')}</div>`;
    body.querySelectorAll('.app-card').forEach(card => card.addEventListener('click', () => {
      document.getElementById('modal-root').innerHTML = '';
      location.hash = '#/chem/' + card.dataset.id;
    }));
  };
  const renderers = { sym: renderSym, term: renderTerm, exp: renderExp, app: renderApp, chem: renderChem };
  view.querySelectorAll('#g-tabs button').forEach(btn => btn.addEventListener('click', () => {
    view.querySelectorAll('#g-tabs button').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    renderers[btn.dataset.t]();
  }));
  renderSym();
}

/* ---------- v3: 试剂库 / 练习场 ---------- */

function viewChems() {
  let q = '', rarity = 'all';
  const draw = () => {
    const searched = q ? chemSearch(q) : Object.values(CHEMICALS);
    const list = searched.filter(c => rarity === 'all' || (rarity === 'deep' ? c.deep_card : rarity === 'conceptual' ? c.conceptual : c.rarity === rarity));
    view.querySelector('#ch-body').innerHTML = list.length ? `<div class="grid g3">${list.map(c => `
      <div class="card chem-card"><a href="#/chem/${c.id}"><h3 style="font-size:16px">${c.name} <span class="muted" style="font-size:12px">${c.formula}</span></h3></a>
        <p class="muted" style="font-size:13px">${c.en}${c.alias.length ? ' · ' + c.alias.slice(0, 2).join('/') : ''}</p>
        <p style="font-size:13px">${(c.uses && c.uses[0]) || ''}</p>
        <p>${rarityHTML(c)} ${c.ghs && c.ghs.pictos.length ? `<span class="badge red">GHS×${c.ghs.pictos.length}</span>` : c.conceptual ? '' : '<span class="badge">未列 GHS</span>'}
        ${c.tags.slice(0, 3).map(t => `<span class="badge">${t}</span>`).join(' ')}</p>
      </div>`).join('')}</div>`
      : '<p class="panel">没有匹配的试剂，换个关键词或稀有度试试。</p>';
  };
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 试剂库</div>
    <h1>试剂库</h1>
    <p class="muted">${CHEM_COUNT} 种化学品：CAS/SMILES/GHS 危象/储存与废液规范，以及稀有元素、历史化合物与概念模型的深度档案；InChIKey 由 PubChem 自动补全（需联网，离线时显示本地数据）。</p>
    <div class="chem-filters"><input id="ch-q" type="search" placeholder="搜索：名称 / 英文 / 化学式 / 别名 / 历史 / 异常性质…" autocomplete="off">
      <select id="ch-rarity" aria-label="按稀有度筛选">
        <option value="all">全部稀有度</option><option value="deep">深度档案</option>
        ${Object.entries(RARITY_META).filter(([id]) => id !== 'common').map(([id, meta]) => `<option value="${id}">${meta.label}</option>`).join('')}
      </select></div>
    <div id="ch-body"></div>`;
  view.querySelector('#ch-q').addEventListener('input', e => { q = e.target.value.trim(); draw(); });
  view.querySelector('#ch-rarity').addEventListener('change', e => { rarity = e.target.value; draw(); });
  draw();
  bulkHydrate(CHEMICALS); // 错峰后台回填，静默降级
}

function viewChemDetail(id) {
  const c = chemById(id);
  if (!c) { view.innerHTML = '<div class="panel">试剂不存在。</div>'; return; }
  store.seeCodex('chem:' + id);
  const nSeen = Object.keys(store.state.codexSeen).filter(k => k.startsWith('chem:')).length;
  if (nSeen >= 20) achieve('codex_chem');
  const evidenceLabels = { established: '已确立的化学知识', 'high-pressure': '高压相证据', 'gas-phase': '气相/天体化学证据', limited: '证据有限的概念条目' };
  const props = Object.entries({
    密度: c.props.density, 熔点: c.props.mp, 沸点: c.props.bp,
    溶解性: c.props.solubility, pH: c.props.ph,
    腐蚀性: c.props.corrosive === undefined ? '—' : c.props.corrosive ? '有' : '无',
    挥发性: c.props.volatile === undefined ? '—' : c.props.volatile ? '易挥发' : '一般'
  }).map(([k, v]) => `<tr><th>${k}</th><td>${v === undefined ? '—' : v}</td></tr>`).join('');
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / <a href="#/chems">试剂库</a> / ${c.name}</div>
    <div class="lesson-head"><h1>${c.name}</h1><span class="badge gold">${c.formula}</span>${rarityHTML(c)}<span class="badge">L${c.grade_level}+</span>
      ${c.tags.map(t => `<span class="badge">${t}</span>`).join('')}</div>
    <p class="muted">${c.en}${c.alias.length ? ' · 别名：' + c.alias.join('、') : ''}</p>
    <div class="grid g2" style="margin:14px 0">
      <div class="card"><h3>身份信息</h3>
        <table class="stab-table"><tr><th>CAS 号</th><td>${c.cas || '—'}</td></tr>
        <tr><th>分子量</th><td id="pc-mw">${c.mw || '—'}</td></tr>
        <tr><th>SMILES</th><td style="word-break:break-all" id="pc-smi">${c.smiles || '—'}</td></tr>
        <tr><th>InChIKey</th><td style="word-break:break-all" id="pc-ik">${c.inchikey || '<span id="pc-status">PubChem 补全中…（需联网）</span>'}</td></tr></table>
        ${c.inchikey ? '' : '<p class="muted" style="font-size:12px">InChIKey 由 PubChem PUG-REST 按 CAS/名称查询回填，结果本地缓存。</p>'}
      </div>
      <div class="card"><h3>外观与性质</h3>
        <p>${c.appearance}；${c.odor === '无气味' ? '无气味' : '气味：' + c.odor}</p>
        <table class="stab-table">${props}</table>
      </div>
    </div>
    <div class="card" style="margin-bottom:14px"><h3>⚠ GHS 危险性分类</h3>${ghsHTML(c)}
      <p class="muted" style="font-size:12px;margin-top:8px">教学红线：本站只讲解性质与防护，不提供任何危险操作配方。</p></div>
    ${c.deep_card ? `<section class="card deep-card" style="margin-bottom:14px">
      <div class="deep-card-head"><h3>深度档案 · ${(RARITY_META[c.rarity] || RARITY_META.common).label}</h3><span class="badge blue">${evidenceLabels[c.evidence_status] || evidenceLabels.established}</span></div>
      <div class="deep-grid"><p><b>历史背景</b>${c.historical_context || '—'}</p><p><b>异常性质</b>${c.unusual_property || '—'}</p></div>
      ${hazardOverrideHTML(c)}
      ${c.references?.length ? `<p class="muted deep-refs"><b>知识依据：</b>${c.references.join('；')}</p>` : ''}
      ${c.related_ids?.length ? `<p class="muted deep-refs"><b>关联条目：</b>${c.related_ids.filter(rid => CHEMICALS[rid]).map(rid => `<a href="#/chem/${rid}">${CHEMICALS[rid].name}</a>`).join(' · ')}</p>` : ''}
    </section>` : ''}
    <div class="grid g2" style="margin-bottom:14px">
      <div class="card"><h3>用途与用量</h3><ul>${c.uses.map(x => `<li>${x}</li>`).join('')}</ul><p><b>典型用量</b>：${c.dosage || '—'}</p></div>
      <div class="card"><h3>储存 / 溢洒 / 废液</h3>
        <p><b>储存</b>：${c.storage || '—'}</p><p><b>溢洒处理</b>：${c.spill || '—'}</p><p><b>废液处理</b>：${c.waste || '—'}</p></div>
    </div>
    ${c.reactions.length ? `<div class="card" style="margin-bottom:14px"><h3>相关反应</h3><table class="stab-table">
      <tr><th>方程式</th><th>备注</th></tr>${c.reactions.map(r => `<tr><td><code>${r.eq}</code></td><td>${r.note || ''}${MORPH_BY_ID[r.mechanism_id] ? `<br><a class="mechanism-link" href="#/exp/sandbox?morph=${encodeURIComponent(r.mechanism_id)}">查看原子重组 →</a>` : ''}</td></tr>`).join('')}</table></div>` : ''}
    ${c.teaching ? `<div class="safety"><h4>📌 教学要点</h4><p>${c.teaching}</p></div>` : ''}
    <div class="exp-actions" style="margin:24px 0"><a class="btn ghost" href="#/chems">← 返回试剂库</a></div>`;
  const onChem = e => {
    if (e.detail !== id) return;
    const ik = document.getElementById('pc-ik'), smi = document.getElementById('pc-smi'), mw = document.getElementById('pc-mw');
    if (ik && c.inchikey) { ik.textContent = c.inchikey; smi.textContent = c.smiles || smi.textContent; mw.textContent = c.mw || mw.textContent; toast('PubChem 数据已补全'); }
  };
  window.addEventListener('alchemist:chem', onChem);
  const cleanup = () => window.removeEventListener('alchemist:chem', onChem);
  view.dataset.chemCleanup = '';
  hydrateChem(c).then(src => {
    const st = document.getElementById('pc-status');
    if (src === 'offline' && st) st.textContent = '离线：未获取到 PubChem 数据（教学字段均为本地内容）';
  });
  if (!view.dataset.chemHooked) {
    window.addEventListener('hashchange', () => cleanup(), { once: true });
    view.dataset.chemHooked = '1';
  }
}

function viewPractice() {
  const MODES = ['mix', '识别', '纠错', '定量'];
  const MODE_NAMES = { mix: '混合闯关', 识别: '器材试剂辨识', 纠错: '操作纠错', 定量: '定量计算' };
  let mode = 'mix', items = [], i = 0, score = 0;
  const draw = () => {
    view.innerHTML = `
      <div class="crumb"><a href="#/home">首页</a> / 练习场</div>
      <h1>练习场</h1>
      <p class="muted">辨识 · 纠错 · 定量三路练习，全部由器材库/试剂库/安全规范配置生成。已练 <b>${store.state.practiceSessions || 0}</b> 场。</p>
      <div class="tabbar" id="p-modes">${MODES.map(m => `<button data-m="${m}" class="${m === mode ? 'on' : ''}">${MODE_NAMES[m]}</button>`).join('')}</div>
      <div class="panel" id="p-body" style="margin-top:14px">
        <p>每场 5 题：答对 1 题得 1 分。定量题答完会展示完整算式。</p>
        <p><button class="btn primary" id="p-start">开始练习</button></p>
      </div>`;
    view.querySelectorAll('#p-modes button').forEach(b => b.addEventListener('click', () => {
      mode = b.dataset.m; draw();
    }));
    view.querySelector('#p-start').addEventListener('click', start);
    view.scrollTop = 0;
  };
  const start = () => {
    items = makeQuiz5(mode); i = 0; score = 0;
    const body = view.querySelector('#p-body');
    const renderQ = () => {
      const it = items[i];
      body.innerHTML = `
        <p class="muted">第 ${i + 1} / ${items.length} 题 · ${it.kind} · 当前得分 ${score}</p>
        <h3 style="margin:8px 0">${it.q}</h3>
        <div class="p-opts">${it.opts.map((o, k) => `<button class="p-opt" data-k="${k}">${String.fromCharCode(65 + k)}. ${o}</button>`).join('')}</div>
        <div id="p-why"></div>`;
      body.querySelectorAll('.p-opt').forEach(btn => btn.addEventListener('click', () => {
        const k = +btn.dataset.k;
        body.querySelectorAll('.p-opt').forEach(b => b.disabled = true);
        const ok = k === it.answer;
        if (ok) score++;
        btn.classList.add(ok ? 'right' : 'wrong');
        if (!ok) body.querySelectorAll('.p-opt')[it.answer].classList.add('right');
        document.getElementById('p-why').innerHTML =
          `<p class="${ok ? 'p-good' : 'p-bad'}">${ok ? '✓ 正确' : '✗ 正确答案：' + it.opts[it.answer]}</p><p class="muted">${it.why}</p>
           <p style="margin-top:10px"><button class="btn primary" id="p-next">${i + 1 < items.length ? '下一题 →' : '查看成绩'}</button></p>`;
        document.getElementById('p-next').addEventListener('click', () => { i++; i < items.length ? renderQ() : finish(); });
      }));
    };
    renderQ();
  };
  const finish = () => {
    const body = view.querySelector('#p-body');
    const sessions = store.incPractice();
    store.bumpDaily('practice');
    if (sessions === 1) achieve('practice_first');
    if (sessions === 10) achieve('practice_ten');
    if (score === items.length) achieve('practice_ace');
    body.innerHTML = `
      <h3>${score === items.length ? '🎉 满分！' : score >= 3 ? '👍 不错！' : '💪 再练一场！'} 得分 ${score} / ${items.length}</h3>
      <p class="muted">累计 ${sessions} 场。错题解析已逐题展示；定量题可回看算式。</p>
      <p><button class="btn primary" id="p-again">再来一场</button> <a class="btn ghost" href="#/chems">去翻试剂库 →</a></p>`;
    body.querySelector('#p-again').addEventListener('click', draw);
  };
  draw();
}

function viewFlashcards() {
  const deck = Object.entries(GLOSSARY).map(([k, g]) => ({ k, t: g.t, d: g.d }));
  let i = 0;
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 术语闪卡</div>
    <h1>术语闪卡</h1>
    <p class="muted">点击卡片翻面自查：先回想，再看答案。共 ${deck.length} 个术语；翻过 10 张解锁"温故知新"成就。今日已翻 ${store.dailyOf().flash || 0} 张。</p>
    <div class="flash-wrap">
      <div class="flashcard" id="fc">
        <div class="flashcard-inner">
          <div class="flash-face flash-front"><div class="fw" id="fc-t"></div><div class="muted" style="font-size:13px">点击翻面看解释</div></div>
          <div class="flash-face flash-back" id="fc-d"></div>
        </div>
      </div>
      <div class="flash-nav">
        <button class="btn" id="fc-prev">← 上一张</button>
        <button class="btn" id="fc-flip">翻面</button>
        <button class="btn primary" id="fc-next">下一张 →</button>
      </div>
      <div class="flash-count">已覆盖术语 <b id="fc-seen">${store.flashCount()}</b> / ${deck.length} · 当前第 <b id="fc-i">1</b> / ${deck.length} 张</div>
    </div>`;
  const $ = s => view.querySelector(s);
  const card = $('#fc');
  const show = () => {
    card.classList.remove('flip');
    $('#fc-t').textContent = deck[i].t;
    $('#fc-d').innerHTML = '<b style="color:var(--gold2)">' + deck[i].t + '</b><p style="margin-top:10px">' + deck[i].d + '</p>';
    $('#fc-i').textContent = i + 1;
    $('#fc-seen').textContent = store.flashCount();
  };
  const flip = () => {
    card.classList.toggle('flip');
    if (card.classList.contains('flip')) {
      store.seeFlash(deck[i].k);
      store.bumpDaily('flash');
      if (store.flashCount() >= 10) achieve('flash_ten');
      $('#fc-seen').textContent = store.flashCount();
    }
  };
  card.addEventListener('click', flip);
  $('#fc-flip').addEventListener('click', flip);
  $('#fc-next').addEventListener('click', () => { i = (i + 1) % deck.length; show(); });
  $('#fc-prev').addEventListener('click', () => { i = (i - 1 + deck.length) % deck.length; show(); });
  show();
}

function viewAchievements() {
  const earned = store.state.achievements || {};
  const n = Object.keys(earned).length;
  view.innerHTML = `
    <div class="crumb"><a href="#/home">首页</a> / 成就殿堂</div>
    <h1>成就殿堂</h1>
    <p class="muted">${n} / ${ACHIEVEMENTS.length} 枚徽章已点亮。课程、测验、实验挑战、闪卡复习都会解锁徽章。</p>
    <div class="exp-actions">
      <button class="btn primary" id="ach-cert">🖨 打印炼金术士证书</button>
    </div>
    <div class="ach-grid" style="margin:18px 0">
      ${ACHIEVEMENTS.map(a => `<div class="ach-card ${earned[a.id] ? 'earned' : ''}">
        <div class="ico">${a.icon}</div>
        <div><b>${a.name}</b><span>${a.desc}</span>
        ${earned[a.id] ? `<span style="color:#8fe0c6;font-size:12px">✓ ${new Date(earned[a.id]).toLocaleDateString('zh-CN')} 解锁</span>` : ''}</div>
      </div>`).join('')}
    </div>`;
  view.querySelector('#ach-cert').addEventListener('click', () => {
    const s = stats();
    printHtml('炼金术士证书',
      `<div style="text-align:center;font-family:serif">
        <h1 style="font-size:34px;margin:30px 0 6px">炼金术士证书</h1>
        <p style="letter-spacing:6px">CERTIFICATUM ALCHIMISTAE</p>
        <p style="margin:26px 0;font-size:17px">兹证明 <b>________________</b></p>
        <p style="margin:8px 0">已在 LizzAlchemist 炼金术学堂完成修行：</p>
        <p style="margin:8px 0">课程单元 ${s.done} / ${s.total} · 测验 ${s.quizN} 场（平均 ${s.avg} 分） · 实验记录 ${s.expN} 条 · 成就徽章 ${n} / ${ACHIEVEMENTS.length} 枚</p>
        <p style="margin:26px 0">从火种到元素，愿你在虚实的边界上，以科学为炉，以好奇为火。</p>
        <p style="margin-top:40px">导师签章：____________　　日期：____________</p>
      </div>`);
  });
}

function hi(str, q) {
  if (!q) return str;
  const parts = str.toLowerCase().split(q.toLowerCase());
  let out = '', pos = 0;
  parts.forEach((p, idx) => {
    out += str.slice(pos, pos + p.length);
    pos += p.length;
    if (idx < parts.length - 1) {
      out += '<mark>' + str.slice(pos, pos + q.length) + '</mark>';
      pos += q.length;
    }
  });
  return out;
}

function openSearch() {
  const strip = s => (s || '').replace(/<[^>]+>/g, ' ');
  const index = [
    ...ALL_UNITS.map(u => ({ type: '课程', t: u.title, sub: u.subtitle, href: '#/unit/' + u.id, hay: u.title + ' ' + u.subtitle + ' ' + strip(u.principle) })),
    ...Object.entries(GLOSSARY).map(([k, g]) => ({ type: '术语', t: g.t, sub: g.d.slice(0, 80), href: '#/glossary', hay: g.t + ' ' + g.d })),
    ...Object.values(EXPERIMENTS).map(e => ({ type: '实验', t: e.title, sub: e.oneLine, href: '#/exp/' + e.id, hay: e.title + ' ' + e.oneLine + ' ' + e.tags.join(' ') })),
    ...TIMELINE.map(s => ({ type: '历史', t: s.era + ' ' + s.title, sub: strip(s.summary).slice(0, 80), href: '#/timeline', hay: s.title + ' ' + strip(s.summary) + ' ' + strip(s.connection) })),
    ...STORIES.map(s => ({ type: '剧情', t: s.title, sub: s.subtitle, href: '#/story/' + s.id, hay: s.title + ' ' + s.subtitle + ' ' + strip(s.intro) })),
    ...SYMBOLS.map(s => ({ type: '符号', t: s.name, sub: s.en, href: '#/symbols', hay: s.name + ' ' + s.en + ' ' + strip(s.meaning) }))
  ];
  openModal(`<h3>🔍 全站搜索</h3>
    <input class="search-box" id="s-in" placeholder="搜索课程、术语、实验、历史、符号…" autocomplete="off">
    <div id="s-res"><p class="muted">输入关键词，如"摩尔""滴定""波义耳"。</p></div>
    <p style="margin-top:10px"><button class="btn small" onclick="document.getElementById('modal-root').innerHTML=''">关闭</button></p>`);
  const input = document.getElementById('s-in');
  const res = document.getElementById('s-res');
  const run = () => {
    const q = input.value.trim();
    if (q.length < 1) { res.innerHTML = '<p class="muted">输入关键词开始搜索。</p>'; return; }
    const hits = index.filter(x => x.hay.toLowerCase().includes(q.toLowerCase())).slice(0, 20);
    res.innerHTML = hits.length ? hits.map(h =>
      `<a class="search-hit" href="${h.href}" onclick="document.getElementById('modal-root').innerHTML=''">
        <span class="st">${h.type}</span><br><b>${hi(h.t, q)}</b>
        ${h.sub ? `<p>${hi(h.sub, q)}</p>` : ''}
      </a>`).join('') : '<p class="muted">没有找到相关内容，换个词试试？</p>';
  };
  input.addEventListener('input', run);
  setTimeout(() => input.focus(), 60);
}

/* ---------- router ---------- */

function render() {
  stopAllAmbient();
  if (expCleanup) { expCleanup(); expCleanup = null; }
  const hash = location.hash || '#/home';
  setActiveNav(hash);
  view.scrollTop = 0;
  window.scrollTo(0, 0);
  if (hash.startsWith('#/timeline')) viewTimeline();
  else if (hash.startsWith('#/story/')) viewStory(hash.slice(8).split('?')[0]);
  else if (hash.startsWith('#/story')) viewStoryIndex();
  else if (hash.startsWith('#/symbols')) viewSymbols();
  else if (hash.startsWith('#/glossary')) viewGlossary();
  else if (hash.startsWith('#/flashcards')) viewFlashcards();
  else if (hash.startsWith('#/achievements')) viewAchievements();
  else if (hash.startsWith('#/learn')) viewLearn();
  else if (hash.startsWith('#/diagnostic')) viewDiagnostic();
  else if (hash.startsWith('#/unit/')) viewUnit(hash.slice(7).split('#')[0]);
  else if (hash.startsWith('#/lab')) viewLab();
  else if (hash.startsWith('#/chem/')) viewChemDetail(hash.slice(7).split('?')[0]);
  else if (hash.startsWith('#/chems')) viewChems();
  else if (hash.startsWith('#/practice')) viewPractice();
  else if (hash.startsWith('#/exp/')) viewExp(hash.slice(6));
  else if (hash.startsWith('#/notebook')) renderNotebook(view);
  else if (hash.startsWith('#/mastery')) viewMastery();
  else if (hash.startsWith('#/tutor')) viewTutor();
  else if (hash.startsWith('#/teacher')) viewTeacher();
  else viewHome();
}

window.addEventListener('hashchange', render);
render();

/* ---------- 音效控制 ---------- */

const soundBtn = document.getElementById('sound-btn');

function refreshSoundBtn() {
  const muted = store.state.sound?.muted !== false;
  const label = muted ? '开启音效' : '关闭音效';
  soundBtn.classList.toggle('muted', muted);
  soundBtn.setAttribute('aria-pressed', String(!muted));
  soundBtn.setAttribute('aria-label', label);
  soundBtn.title = label;
}

soundBtn.addEventListener('click', () => {
  const muted = toggleMuted();
  refreshSoundBtn();
  toast(muted ? '音效已关闭' : '音效已开启');
});
refreshSoundBtn();

document.addEventListener('click', event => {
  const button = event.target.closest?.('button');
  if (button && !button.disabled) play('button');
});
window.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
window.addEventListener('keydown', unlockAudio, { once: true, capture: true });

/* ---------- 账号与多平台云同步 ---------- */

sync.bindSync({
  snapshot: () => JSON.parse(JSON.stringify(store.state)),
  restore(data) {
    Object.assign(store.state, data);
    store.save();
    syncSoundState();
    refreshSoundBtn();
  }
});
sync.boot();

const acctBtn = document.getElementById('account-btn');

function dotCls() {
  const s = sync.statusOf();
  return s.status === 'ok' ? 'ok' : s.status === 'error' ? 'err' : s.status === 'syncing' ? 'busy' : '';
}

function refreshAcctBtn() {
  const m = sync.me();
  document.getElementById('acct-label').textContent = m ? m.email.split('@')[0] : '登录';
  document.getElementById('acct-dot').className = 'acct-dot ' + dotCls();
}
window.addEventListener('alchemist:sync', refreshAcctBtn);
refreshAcctBtn();

acctBtn.addEventListener('click', () => { sync.me() ? openAcctPanel() : openAcctAuth(); });

function syncText(s) {
  if (!s.configured) return '纯本地模式：进度保存在这台设备的浏览器里';
  if (!s.email) return '云同步已就绪，登录后即可跨设备同步';
  return s.msg || '已连接';
}

const SQL_GUIDE = `create table if not exists public.alchemist (
  id bigint generated by default as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 已建过空表 alchemist？补齐缺列，无需删表：
alter table public.alchemist
  add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.alchemist alter column user_id set not null;
alter table public.alchemist
  add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.alchemist
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists alchemist_user_id_key
  on public.alchemist(user_id);

alter table public.alchemist enable row level security;
drop policy if exists "own select" on public.alchemist;
drop policy if exists "own insert" on public.alchemist;
drop policy if exists "own update" on public.alchemist;
create policy "own select" on public.alchemist
  for select using (auth.uid() = user_id);
create policy "own insert" on public.alchemist
  for insert with check (auth.uid() = user_id);
create policy "own update" on public.alchemist
  for update using (auth.uid() = user_id);`;

const CFG_PANEL = `
  <details class="acct-panel"><summary>站长配置（Supabase URL / 密钥 / 建表 SQL）</summary>
    <p class="muted" style="font-size:12px;margin:8px 0 6px">本机覆盖配置（优先于内置 config.js）。supabase.com → 项目 → Settings → API：</p>
    <div class="acct-form">
      <input id="cfg-url" type="url" placeholder="https://xxxx.supabase.co" value="${sync.currentCfg().url}">
      <input id="cfg-key" type="text" placeholder="publishable / anon key" value="${sync.currentCfg().key}">
      <div style="display:flex;gap:8px;margin-top:2px">
        <button class="btn small primary" id="cfg-save">保存并连接</button>
        <button class="btn small" id="cfg-clear">清除本机覆盖</button>
      </div>
    </div>
    <p class="muted" style="font-size:12px;margin:12px 0 0">首次使用请在 Supabase Dashboard → SQL Editor 执行一次（表已存在也可直接运行，不会删表）：</p>
    <pre class="acct-sql">${SQL_GUIDE}</pre>
  </details>`;

function wireCfgPanel(mask, after) {
  const save = mask.querySelector('#cfg-save');
  if (!save) return;
  save.addEventListener('click', () => {
    const url = mask.querySelector('#cfg-url').value.trim();
    const key = mask.querySelector('#cfg-key').value.trim();
    if (!/^https:\/\/.+/.test(url) || key.length < 20) { toast('URL 需以 https:// 开头，key 请完整粘贴'); return; }
    sync.setCfg(url, key);
    toast('配置已保存，正在连接…');
    after();
  });
  mask.querySelector('#cfg-clear').addEventListener('click', () => {
    sync.clearCfg();
    toast('已清除本机覆盖，改用内置配置');
    after();
  });
}

function openAcctAuth() {
  const s = sync.statusOf();
  const mask = openModal(`
    <h3>账号 · 云同步</h3>
    <div class="sync-stat"><i class="acct-dot ${dotCls()}"></i><span>${syncText(s)}</span></div>
    <div class="acct-tabs">
      <button class="btn small primary" data-tab="login">登 录</button>
      <button class="btn small" data-tab="signup">注 册</button>
    </div>
    <div class="acct-form">
      <input id="ac-email" type="email" placeholder="邮箱（仅用于登录学习平台）" autocomplete="username">
      <input id="ac-pw" type="password" placeholder="密码（至少 6 位）" autocomplete="current-password">
      <div class="acct-msg" id="ac-msg"></div>
      <button class="btn primary" id="ac-go">登录并开始同步</button>
      <p class="muted" style="font-size:12px;margin:2px 0 0">注册即用，无需邮箱验证。同一账号在电脑 / 平板 / 手机浏览器登录，学习进度自动同步。</p>
    </div>
    ${CFG_PANEL}
  `);
  let mode = 'login';
  mask.querySelector('.acct-tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    mode = b.dataset.tab;
    mask.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('primary', x === b));
    mask.querySelector('#ac-go').textContent = mode === 'login' ? '登录并开始同步' : '注册并开始同步';
    msgEl.textContent = ''; msgEl.className = 'acct-msg';
  });
  const msgEl = mask.querySelector('#ac-msg');
  const msg = (t, cls) => { msgEl.textContent = t; msgEl.className = 'acct-msg ' + (cls || ''); };
  mask.querySelector('#ac-go').addEventListener('click', async () => {
    const email = mask.querySelector('#ac-email').value.trim();
    const pw = mask.querySelector('#ac-pw').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return msg('邮箱格式不对', 'err');
    if (pw.length < 6) return msg('密码至少 6 位', 'err');
    const btn = mask.querySelector('#ac-go');
    btn.disabled = true;
    msg(mode === 'login' ? '登录中…' : '注册中…');
    try {
      const r = mode === 'login' ? await sync.signIn(email, pw) : await sync.signUp(email, pw);
      if (r && r.needsConfirm) {
        msg('注册成功！请先到邮箱点确认链接，再回来登录', 'ok');
        btn.disabled = false;
        return;
      }
      toast(mode === 'login' ? '欢迎回来！' : '注册成功，开始云同步');
      await sync.boot();
      closeModal();
      openAcctPanel();
    } catch (e) {
      msg(sync.fmtErr(e), 'err');
      btn.disabled = false;
    }
  });
  wireCfgPanel(mask, () => { closeModal(); openAcctAuth(); });
}

function openAcctPanel() {
  const m = sync.me();
  const s = sync.statusOf();
  const mask = openModal(`
    <h3>账号 · 云同步</h3>
    <p><b style="color:var(--gold2)">${m.email}</b></p>
    <div class="sync-stat"><i class="acct-dot ${dotCls()}"></i><span>${syncText(s)}${s.lastSyncTs ? ' · 上次同步 ' + new Date(s.lastSyncTs).toLocaleTimeString('zh-CN') : ''}</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">
      <button class="btn primary small" id="ac-sync">立即同步</button>
      <button class="btn small" id="ac-up">上传本机进度</button>
      <button class="btn small" id="ac-down">下载云端进度</button>
      <button class="btn small" id="ac-out">退出登录</button>
    </div>
    <p class="muted" style="font-size:12px">平时全自动：改动约 5 秒后自动上传，换设备登录自动拉取；冲突按时间新者胜，覆盖本机前自动备份。</p>
    ${CFG_PANEL}
  `);
  mask.querySelector('#ac-sync').addEventListener('click', async () => {
    try { await sync.syncNow(); toast('同步完成'); } catch (e) { toast(sync.fmtErr(e)); }
  });
  mask.querySelector('#ac-up').addEventListener('click', async () => {
    if (!confirm('用本机进度覆盖云端？（云端旧版本将被替换）')) return;
    try { await sync.forcePush(); toast('已上传'); } catch (e) { toast(sync.fmtErr(e)); }
  });
  mask.querySelector('#ac-down').addEventListener('click', async () => {
    if (!confirm('用云端进度覆盖本机？（当前本机进度会先自动备份）')) return;
    try { await sync.forcePull(); toast('已恢复云端进度'); } catch (e) { toast(sync.fmtErr(e)); }
  });
  mask.querySelector('#ac-out').addEventListener('click', async () => {
    await sync.signOut();
    toast('已退出登录（本机进度保留）');
    openAcctAuth();
  });
  wireCfgPanel(mask, () => { closeModal(); openAcctPanel(); });
}
