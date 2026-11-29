const ELEMENT_COLORS = {
  H: '#dcecf7', O: '#ef7d72', C: '#78879c', N: '#78a9e8',
  Fe: '#c58b62', Cu: '#db9560', Zn: '#9fb8d0', Mg: '#b8d4b0', Cl: '#8fe0a4', S: '#e0c96a'
};

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smooth = value => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};
const lerp = (a, b, amount) => a + (b - a) * amount;

export function formulaComposition(formula) {
  const out = {};
  const tokens = String(formula).match(/[A-Z][a-z]?|\d+/g) || [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (/^\d+$/.test(token)) continue;
    const count = /^\d+$/.test(tokens[i + 1] || '') ? Number(tokens[++i]) : 1;
    out[token] = (out[token] || 0) + count;
  }
  return out;
}

export function speciesComposition(species = []) {
  const out = {};
  for (const item of species) {
    const parts = formulaComposition(item.formula);
    const count = Number(item.count) || 1;
    for (const [element, amount] of Object.entries(parts)) out[element] = (out[element] || 0) + amount * count;
  }
  return out;
}

function sameComposition(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => (a[key] || 0) === (b[key] || 0));
}

export function validateMorph(config) {
  const errors = [];
  if (!config?.id) errors.push('缺少机制 ID');
  const reactants = speciesComposition(config?.reactants);
  const products = speciesComposition(config?.products);
  if (!sameComposition(reactants, products)) errors.push('方程式两侧元素不守恒');
  const atoms = config?.atoms || [];
  const ids = new Set();
  const counts = {};
  const starts = new Set(), ends = new Set();
  for (const item of atoms) {
    if (!item.id || ids.has(item.id)) errors.push('原子 ID 缺失或重复：' + item.id);
    ids.add(item.id);
    if (!/^[A-Z][a-z]?$/.test(item.element || '')) errors.push('元素符号无效：' + item.id);
    counts[item.element] = (counts[item.element] || 0) + 1;
    for (const point of [item.start, item.end]) {
      if (!Array.isArray(point) || point.length !== 2 || point.some(value => !Number.isFinite(value))) errors.push('坐标无效：' + item.id);
    }
    const startKey = item.start?.join(','), endKey = item.end?.join(',');
    if (starts.has(startKey)) errors.push('反应物坐标重叠：' + item.id);
    if (ends.has(endKey)) errors.push('生成物坐标重叠：' + item.id);
    starts.add(startKey); ends.add(endKey);
  }
  if (!sameComposition(counts, reactants)) errors.push('原子映射与方程式组成不一致');
  for (const item of config?.bonds || []) {
    if (item.atoms?.length !== 2 || item.atoms.some(id => !ids.has(id))) errors.push('化学键引用了不存在的原子');
    if (!Number.isInteger(item.order) || item.order < 1 || item.order > 3) errors.push('键级无效');
    if (!['keep', 'break', 'form'].includes(item.action)) errors.push('化学键动作无效');
  }
  for (const id of [...(config?.redox?.oxidized || []), ...(config?.redox?.reduced || [])]) {
    if (!ids.has(id)) errors.push('氧化还原引用了不存在的原子：' + id);
  }
  return { ok: !errors.length, errors, reactants, products, atomCounts: counts };
}

export function morphFrame(config, progress = 0) {
  const validation = validateMorph(config);
  const p = clamp(progress);
  const atoms = (config?.atoms || []).map(item => {
    const amount = smooth(p);
    return {
      ...item,
      x: lerp(item.start[0], item.end[0], amount),
      y: lerp(item.start[1], item.end[1], amount) + Math.sin(Math.PI * p) * (item.arc || 0)
    };
  });
  const bonds = (config?.bonds || []).map(item => ({
    ...item,
    opacity: item.action === 'break' ? 1 - smooth((p - .06) / .44)
      : item.action === 'form' ? smooth((p - .42) / .46) : 1
  }));
  const stage = p < .14 ? '反应物：旧键存在'
    : p < .48 ? '断键与电子转移'
      : p < .9 ? '原子重新排列' : '生成物：新键形成';
  return { ...validation, progress: p, atoms, bonds, stage };
}

function arrowHead(g, x, y, angle, size, color) {
  g.save(); g.translate(x, y); g.rotate(angle);
  g.fillStyle = color; g.beginPath(); g.moveTo(0, 0); g.lineTo(-size, -size * .55);
  g.lineTo(-size, size * .55); g.closePath(); g.fill(); g.restore();
}

function drawElectronFlow(g, frame) {
  const fromId = frame.config?.redox?.oxidized?.[0];
  const toId = frame.config?.redox?.reduced?.[0];
  const from = frame.atoms.find(item => item.id === fromId);
  const to = frame.atoms.find(item => item.id === toId);
  if (!from || !to || frame.progress < .2 || frame.progress > .82) return;
  const alpha = Math.sin(Math.PI * clamp((frame.progress - .2) / .62));
  const sx = from.x + 16, sy = from.y - 12, ex = to.x - 16, ey = to.y - 12;
  const cx = (sx + ex) / 2, cy = Math.min(sy, ey) - 48;
  g.save(); g.globalAlpha = alpha * .85; g.strokeStyle = '#f0c96a'; g.fillStyle = '#f0c96a';
  g.lineWidth = 1.4; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
  g.setLineDash([]); arrowHead(g, ex, ey, Math.atan2(ey - cy, ex - cx), 6, '#f0c96a');
  g.font = '10px ui-monospace, monospace'; g.textAlign = 'center'; g.fillText('e⁻', cx, cy - 5); g.restore();
}

function drawBond(g, bond, atoms) {
  if (bond.opacity <= .01) return;
  const a = atoms.find(item => item.id === bond.atoms[0]);
  const b = atoms.find(item => item.id === bond.atoms[1]);
  if (!a || !b) return;
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length, ny = dx / length;
  const color = bond.action === 'break' ? '#e8a45c' : bond.action === 'form' ? '#7fe0c1' : '#9fb8d0';
  g.save(); g.globalAlpha = bond.opacity * .82; g.strokeStyle = color; g.lineWidth = bond.style === 'dashed' ? 1.2 : 2;
  if (bond.style === 'dashed') g.setLineDash([3, 4]);
  for (let i = 0; i < bond.order; i++) {
    const offset = bond.order === 1 ? 0 : (i - (bond.order - 1) / 2) * 5;
    g.beginPath(); g.moveTo(a.x + nx * offset, a.y + ny * offset); g.lineTo(b.x + nx * offset, b.y + ny * offset); g.stroke();
  }
  g.restore();
}

function drawAtom(g, item) {
  const color = ELEMENT_COLORS[item.element] || '#9fb8d0';
  g.save(); g.shadowColor = color; g.shadowBlur = 10; g.fillStyle = color;
  g.beginPath(); g.arc(item.x, item.y, item.element.length > 1 ? 15 : 13, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#071321'; g.font = `700 ${item.element.length > 1 ? 8 : 9}px ui-monospace, monospace`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(item.element, item.x, item.y + .5); g.restore();
}

export function drawMorph(g, config, progress = 0) {
  const frame = morphFrame(config, progress);
  frame.config = config;
  g.save();
  g.fillStyle = 'rgba(159,184,208,.72)'; g.font = '11px sans-serif'; g.textAlign = 'center';
  g.fillText('反应物 · 原子映射', 180, 76); g.fillText('生成物 · 新键形成', 455, 76);
  g.strokeStyle = 'rgba(86,204,242,.18)'; g.setLineDash([3, 5]);
  g.beginPath(); g.moveTo(285, 160); g.lineTo(355, 160); g.stroke(); g.setLineDash([]);
  arrowHead(g, 355, 160, 0, 6, 'rgba(86,204,242,.45)');
  if (!frame.ok) {
    g.fillStyle = '#ef8d7c'; g.font = 'bold 12px sans-serif';
    g.fillText('原子守恒校验失败，动画已停止', 320, 150);
    g.font = '10px sans-serif'; g.fillText(frame.errors.join('；'), 320, 172);
  } else {
    for (const bond of frame.bonds) drawBond(g, bond, frame.atoms);
    drawElectronFlow(g, frame);
    for (const item of frame.atoms) drawAtom(g, item);
  }
  g.fillStyle = '#dcecf7'; g.font = '600 12px ui-monospace, monospace'; g.textAlign = 'center';
  g.fillText(config.equation, 320, 280);
  if (config.redox?.summary) {
    g.fillStyle = 'rgba(240,201,106,.85)'; g.font = '10px sans-serif'; g.fillText(config.redox.summary, 320, 298);
  }
  g.fillStyle = '#8fd8f4'; g.font = '10px sans-serif'; g.fillText(frame.stage, 320, 54);
  g.fillStyle = 'rgba(86,204,242,.14)'; g.fillRect(40, 309, 560, 3);
  g.fillStyle = '#56ccf2'; g.fillRect(40, 309, 560 * frame.progress, 3);
  g.restore();
  return frame;
}
