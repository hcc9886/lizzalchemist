const atom = (id, element, start, end, arc = 0) => ({ id, element, start, end, arc });
const bond = (atoms, order = 1, action = 'keep', style = 'solid') => ({ atoms, order, action, style });
const reaction = (id, title, equation, reactants, products, atoms, bonds, extra = {}) => ({
  id, title, equation, reactants, products, atoms, bonds,
  type: 'redox', duration: 7200, codex: [], effect_rule_ids: [],
  steps: ['反应物：旧键存在', '断键与电子转移', '原子重新排列', '生成物：新键形成'],
  safety: '所有动画均为虚拟教学模型；粒子大小、轨迹与反应速率不代表真实比例。',
  ...extra
});

export const MORPH_REACTIONS = [
  reaction(
    'combustion_hydrogen', '氢气完全燃烧', '2H₂ + O₂ → 2H₂O',
    [{ formula: 'H2', count: 2 }, { formula: 'O2', count: 1 }],
    [{ formula: 'H2O', count: 2 }],
    [
      atom('h1', 'H', [65, 95], [390, 105], 24), atom('h2', 'H', [95, 95], [420, 105], -24),
      atom('h3', 'H', [65, 175], [510, 205], 34), atom('h4', 'H', [95, 175], [540, 205], -34),
      atom('o1', 'O', [180, 135], [405, 140], -28), atom('o2', 'O', [210, 135], [525, 240], 28)
    ],
    [
      bond(['h1', 'h2'], 1, 'break'), bond(['o1', 'o2'], 2, 'break'),
      bond(['o1', 'h1'], 1, 'form'), bond(['o1', 'h2'], 1, 'form'),
      bond(['o2', 'h3'], 1, 'form'), bond(['o2', 'h4'], 1, 'form')
    ],
    {
      type: 'combustion', codex: ['h2', 'o2', 'water'], effect_rule_ids: ['temperature_color'],
      redox: { oxidized: ['h1', 'h2', 'h3', 'h4'], reduced: ['o1', 'o2'], summary: 'H：0 → +1；O：0 → −2' },
      plain: '氢分子与氧分子断开旧键，原子重新组合成两个水分子。'
    }
  ),
  reaction(
    'combustion_carbon', '碳完全燃烧', 'C + O₂ → CO₂',
    [{ formula: 'C', count: 1 }, { formula: 'O2', count: 1 }],
    [{ formula: 'CO2', count: 1 }],
    [
      atom('c1', 'C', [70, 160], [375, 160], -18),
      atom('o1', 'O', [160, 125], [430, 115], -24), atom('o2', 'O', [190, 160], [430, 205], 24)
    ],
    [bond(['o1', 'o2'], 2, 'break'), bond(['c1', 'o1'], 2, 'form'), bond(['c1', 'o2'], 2, 'form')],
    {
      type: 'combustion', codex: ['c_carbon', 'o2', 'co2'], effect_rule_ids: ['temperature_color'],
      redox: { oxidized: ['c1'], reduced: ['o1', 'o2'], summary: 'C：0 → +4；O：0 → −2' },
      plain: '一个碳原子与两个氧原子形成直线形二氧化碳分子。'
    }
  ),
  reaction(
    'combustion_methane', '甲烷完全燃烧', 'CH₄ + 2O₂ → CO₂ + 2H₂O',
    [{ formula: 'CH4', count: 1 }, { formula: 'O2', count: 2 }],
    [{ formula: 'CO2', count: 1 }, { formula: 'H2O', count: 2 }],
    [
      atom('c1', 'C', [100, 160], [390, 160], -20),
      atom('h1', 'H', [65, 110], [550, 80], 28), atom('h2', 'H', [100, 95], [550, 130], -28),
      atom('h3', 'H', [135, 110], [550, 200], 28), atom('h4', 'H', [100, 215], [550, 250], -28),
      atom('o1', 'O', [200, 120], [445, 125], -30), atom('o2', 'O', [230, 120], [445, 195], 30),
      atom('o3', 'O', [200, 200], [525, 105], -24), atom('o4', 'O', [230, 200], [525, 225], 24)
    ],
    [
      bond(['c1', 'h1'], 1, 'break'), bond(['c1', 'h2'], 1, 'break'),
      bond(['c1', 'h3'], 1, 'break'), bond(['c1', 'h4'], 1, 'break'),
      bond(['o1', 'o2'], 2, 'break'), bond(['o3', 'o4'], 2, 'break'),
      bond(['c1', 'o1'], 2, 'form'), bond(['c1', 'o2'], 2, 'form'),
      bond(['o3', 'h1'], 1, 'form'), bond(['o3', 'h2'], 1, 'form'),
      bond(['o4', 'h3'], 1, 'form'), bond(['o4', 'h4'], 1, 'form')
    ],
    {
      type: 'combustion', codex: ['ch4', 'o2', 'co2', 'water'], effect_rule_ids: ['temperature_color'],
      redox: { oxidized: ['c1'], reduced: ['o1', 'o2', 'o3', 'o4'], summary: 'C：−4 → +4；O：0 → −2' },
      plain: '甲烷中的四个氢原子最终进入两个水分子，碳原子进入二氧化碳。'
    }
  ),
  reaction(
    'combustion_magnesium', '镁燃烧', '2Mg + O₂ → 2MgO',
    [{ formula: 'Mg', count: 2 }, { formula: 'O2', count: 1 }],
    [{ formula: 'MgO', count: 2 }],
    [
      atom('mg1', 'Mg', [65, 160], [390, 115], -24), atom('mg2', 'Mg', [110, 215], [390, 210], 24),
      atom('o1', 'O', [180, 130], [440, 115], -26), atom('o2', 'O', [210, 160], [440, 210], 26)
    ],
    [
      bond(['o1', 'o2'], 2, 'break'),
      bond(['mg1', 'o1'], 1, 'form', 'dashed'), bond(['mg2', 'o2'], 1, 'form', 'dashed')
    ],
    {
      type: 'combustion', codex: ['mg', 'o2', 'mgo'], effect_rule_ids: ['temperature_color'],
      redox: { oxidized: ['mg1', 'mg2'], reduced: ['o1', 'o2'], summary: 'Mg：0 → +2；O：0 → −2' },
      plain: '镁原子把电子转移给氧原子，产物用离子间作用示意，不画成真实共价键。'
    }
  ),
  reaction(
    'redox_fe_hcl', '铁与稀盐酸', 'Fe + 2HCl → FeCl₂ + H₂↑',
    [{ formula: 'Fe', count: 1 }, { formula: 'HCl', count: 2 }],
    [{ formula: 'FeCl2', count: 1 }, { formula: 'H2', count: 1 }],
    [
      atom('fe1', 'Fe', [70, 160], [375, 160], -20),
      atom('h1', 'H', [140, 105], [525, 135], -28), atom('cl1', 'Cl', [170, 125], [440, 115], 28),
      atom('h2', 'H', [140, 220], [555, 135], 28), atom('cl2', 'Cl', [170, 200], [440, 205], -28)
    ],
    [
      bond(['h1', 'cl1'], 1, 'break'), bond(['h2', 'cl2'], 1, 'break'),
      bond(['fe1', 'cl1'], 1, 'form', 'dashed'), bond(['fe1', 'cl2'], 1, 'form', 'dashed'),
      bond(['h1', 'h2'], 1, 'form')
    ],
    {
      codex: ['fe', 'hcl', 'h2'], effect_rule_ids: ['gas_bubbles'],
      redox: { oxidized: ['fe1'], reduced: ['h1', 'h2'], summary: 'Fe：0 → +2；H：+1 → 0' },
      plain: '铁失去电子，两个氢离子得到电子并结合成氢气；氯离子仍留在溶液中。'
    }
  ),
  reaction(
    'redox_fe_cuso4', '铁置换铜', 'Fe + CuSO₄ → FeSO₄ + Cu',
    [{ formula: 'Fe', count: 1 }, { formula: 'CuSO4', count: 1 }],
    [{ formula: 'FeSO4', count: 1 }, { formula: 'Cu', count: 1 }],
    [
      atom('fe1', 'Fe', [65, 160], [385, 220], -24), atom('cu1', 'Cu', [145, 115], [385, 115], 24),
      atom('s1', 'S', [220, 160], [500, 160], -10),
      atom('o1', 'O', [195, 120], [475, 120], -18), atom('o2', 'O', [245, 120], [525, 120], 18),
      atom('o3', 'O', [195, 200], [475, 200], -18), atom('o4', 'O', [245, 200], [525, 200], 18)
    ],
    [
      bond(['s1', 'o1'], 2), bond(['s1', 'o2'], 2), bond(['s1', 'o3'], 1), bond(['s1', 'o4'], 1),
      bond(['cu1', 's1'], 1, 'break', 'dashed'), bond(['fe1', 's1'], 1, 'form', 'dashed')
    ],
    {
      codex: ['fe', 'cuso4', 'feso4', 'cu'], effect_rule_ids: [],
      redox: { oxidized: ['fe1'], reduced: ['cu1'], summary: 'Fe：0 → +2；Cu：+2 → 0' },
      plain: '硫酸根离子结构保持不变，电子从铁原子转移给铜离子。'
    }
  ),
  reaction(
    'redox_zn_cuso4', '锌置换铜', 'Zn + CuSO₄ → ZnSO₄ + Cu',
    [{ formula: 'Zn', count: 1 }, { formula: 'CuSO4', count: 1 }],
    [{ formula: 'ZnSO4', count: 1 }, { formula: 'Cu', count: 1 }],
    [
      atom('zn1', 'Zn', [65, 160], [385, 220], -24), atom('cu1', 'Cu', [145, 115], [385, 115], 24),
      atom('s1', 'S', [220, 160], [500, 160], -10),
      atom('o1', 'O', [195, 120], [475, 120], -18), atom('o2', 'O', [245, 120], [525, 120], 18),
      atom('o3', 'O', [195, 200], [475, 200], -18), atom('o4', 'O', [245, 200], [525, 200], 18)
    ],
    [
      bond(['s1', 'o1'], 2), bond(['s1', 'o2'], 2), bond(['s1', 'o3'], 1), bond(['s1', 'o4'], 1),
      bond(['cu1', 's1'], 1, 'break', 'dashed'), bond(['zn1', 's1'], 1, 'form', 'dashed')
    ],
    {
      codex: ['zn', 'cuso4', 'cu'], effect_rule_ids: [],
      redox: { oxidized: ['zn1'], reduced: ['cu1'], summary: 'Zn：0 → +2；Cu：+2 → 0' },
      plain: '锌把电子转移给铜离子；锌比铜活泼，因此反应在热力学上有利。'
    }
  )
];

export const MORPH_BY_ID = Object.fromEntries(MORPH_REACTIONS.map(item => [item.id, item]));
export function morphById(id) { return MORPH_BY_ID[id] || null; }
