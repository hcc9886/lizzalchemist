export const EFFECT_RULES = {
  temperature_color: {
    id: 'temperature_color',
    kind: 'temperature_color',
    title: '温度变色',
    description: '用冷色到暖色的渐变提示体系温度升高；颜色是教学叠加层，不代表物质真实颜色。',
    input: 'temperature',
    range: { min: 25, max: 80, cold: '#82b6e8', hot: '#e8703a' },
    affects: ['liquid.color'],
    safety: '温度颜色只作虚拟反馈，不能替代温度计或真实危险预警。'
  },
  gas_bubbles: {
    id: 'gas_bubbles',
    kind: 'gas_bubbles',
    title: '气泡生成',
    description: '反应产生气体时，在液体内生成上浮气泡；气泡数量与运动为教学示意。',
    trigger: 'effects.gas',
    visual: { spawnScale: 1, riseSpeed: 1, maxParticles: 180 },
    affects: ['particles.bubble'],
    safety: '虚拟气泡不表示真实产气速率；可燃气体的真实实验必须由教师指导。'
  },
  precipitate_settle: {
    id: 'precipitate_settle',
    kind: 'precipitate_settle',
    title: '沉淀生成与沉降',
    description: '难溶产物以微粒形式出现并缓慢下沉，形成容器底部的虚拟沉积层。',
    trigger: 'effects.precip',
    visual: { settleSpeed: 1, defaultColor: '#d8cfae', maxParticles: 160 },
    affects: ['particles.precipitate', 'vessel.powder'],
    safety: '沉淀颜色和沉降速度仅作定性演示，不用于真实物性测量。'
  }
};

export function collectEffectRules(reactions = []) {
  const ids = new Set();
  for (const reaction of reactions) {
    for (const id of reaction.effect_rule_ids || []) {
      if (EFFECT_RULES[id]) ids.add(id);
    }
  }
  return [...ids];
}

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function mixColor(a, b, amount) {
  const parse = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const left = parse(a), right = parse(b);
  return '#' + left.map((value, i) => Math.round(value + (right[i] - value) * amount).toString(16).padStart(2, '0')).join('');
}

export function resolveEffectRules(ids = [], context = {}) {
  const resolved = { ids: [], rules: [], liquidColor: null, bubbles: null, precipitate: null, notes: [] };
  for (const id of new Set(ids)) {
    const rule = EFFECT_RULES[id];
    if (!rule) continue;
    resolved.ids.push(id);
    resolved.rules.push(rule);
    if (rule.kind === 'temperature_color') {
      const temperature = Number(context.temperature);
      if (!Number.isFinite(temperature)) continue;
      const amount = clamp((temperature - rule.range.min) / (rule.range.max - rule.range.min));
      resolved.liquidColor = mixColor(rule.range.cold, rule.range.hot, amount);
      resolved.notes.push(`${rule.title}：${Math.round(temperature)} ℃`);
    } else if (rule.kind === 'gas_bubbles' && context.gas) {
      resolved.bubbles = { ...rule.visual, gas: String(context.gas) };
      resolved.notes.push(`${rule.title}：${context.gas}`);
    } else if (rule.kind === 'precipitate_settle' && context.precipitate) {
      resolved.precipitate = { ...rule.visual, color: String(context.precipitate) };
      resolved.notes.push(`${rule.title}：${context.precipitate}`);
    }
  }
  return resolved;
}
