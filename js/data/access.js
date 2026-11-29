export const MAX_LEVEL = 4;

export const APPARATUS_LEVEL_OVERRIDES = Object.freeze({
  funnel: 0,
  filter_paper: 0,
  gas_jar: 1,
  trough: 1,
  stopwatch: 1,
  match: 1,
  splint: 1,
  splint_fire: 1,
  crucible_tongs: 1
});

export const CONTROL_ACCESS = Object.freeze({
  'density.materials': { min_level: 0, label: '物料抽屉' },
  'density.tasks': { min_level: 0, label: '任务抽屉' },
  'density.reset': { min_level: 0, label: '重置实验' },
  'density.record': { min_level: 0, label: '记录密度数据' },
  'sandbox.time': { min_level: 1, label: '时间倍率' },
  'sandbox.morph': { min_level: 2, label: '原子重组演示' },
  'sandbox.camera': { min_level: 0, label: '镜头控制' },
  'sandbox.probes': { min_level: 2, label: '定量探针' },
  'sandbox.reagents': { min_level: 0, label: '试剂架' },
  'sandbox.reset': { min_level: 0, label: '重置工作台' },
  'sandbox.record': { min_level: 1, label: '记录沙盒数据' }
});

export function normalizeLevel(value, fallback = 0) {
  const level = Number(value);
  return Number.isFinite(level) ? Math.max(0, Math.min(MAX_LEVEL, Math.trunc(level))) : fallback;
}

export function minLevelOf(item, fallback = 0) {
  if (Number.isInteger(item?.min_level)) return normalizeLevel(item.min_level, fallback);
  if (Number.isInteger(item?.grade_level)) return normalizeLevel(item.grade_level, fallback);
  return normalizeLevel(fallback);
}

export function apparatusMinLevel(def) {
  const override = APPARATUS_LEVEL_OVERRIDES[def?.id];
  return normalizeLevel(override ?? def?.min_level ?? def?.grade_level, 0);
}

export function isUnlocked(item, level) {
  return normalizeLevel(level) >= minLevelOf(item);
}

export function effectiveLevel(requested, minimum = 0) {
  return Math.max(normalizeLevel(requested), normalizeLevel(minimum));
}

export function controlAttrs(id) {
  const rule = CONTROL_ACCESS[id] || { min_level: 0 };
  return `data-access-control="${id}" data-min-level="${normalizeLevel(rule.min_level)}"`;
}

export function applyControlAccess(root, level) {
  const current = normalizeLevel(level);
  root.querySelectorAll('[data-access-control]').forEach(el => {
    const id = el.dataset.accessControl;
    const rule = CONTROL_ACCESS[id] || { min_level: 0, label: id };
    const unlocked = current >= normalizeLevel(rule.min_level);
    el.toggleAttribute('hidden', !unlocked);
    if ('disabled' in el) el.disabled = !unlocked;
    el.setAttribute('aria-hidden', String(!unlocked));
    el.title = unlocked ? '' : `L${rule.min_level} 解锁：${rule.label}`;
  });
}
