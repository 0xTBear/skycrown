// Skycrown: card and tower data. Distances are in tiles, times in seconds.
export const W = 9, H = 16;              // arena half extents
export const RIVER = 1;                  // river half width
export const BRIDGE_X = 5.5, BRIDGE_HW = 1.25;
export const MATCH_TIME = 180, DOUBLE_AT = 60, OVERTIME = 120, TRIPLE_AT = 60;
export const ELIXIR_MAX = 10, ELIXIR_START = 5, ELIXIR_RATE = 1 / 2.8;
export const SPELL_TOWER = 0.35;

export const TOWERS = {
  guard: { name: 'Guard Tower', hp: 2400, dmg: 92, rate: 0.8, wind: 0.12, range: 7.5, r: 1.35, proj: 'arrow', pspd: 14, h: 3.6 },
  king: { name: 'King Tower', hp: 4000, dmg: 104, rate: 1.0, wind: 0.12, range: 7.2, r: 1.9, proj: 'ball', pspd: 13, h: 4.1 },
};

const SLOW = 0.8, MED = 1.12, FAST = 1.6, VFAST = 2.2;

// hits: 'ground' | 'all' | 'buildings'
export const UNITS = {
  knight: { hp: 1420, dmg: 162, rate: 1.2, wind: 0.42, range: 0.7, sight: 5.5, speed: MED, r: 0.5, mass: 6, hits: 'ground' },
  archer: { hp: 262, dmg: 88, rate: 1.05, wind: 0.42, range: 5.2, sight: 6, speed: MED, r: 0.42, mass: 3, hits: 'all', proj: 'leafarrow', pspd: 13 },
  golem: { hp: 3400, dmg: 215, rate: 1.6, wind: 0.62, range: 0.7, sight: 7.5, speed: SLOW, r: 0.95, mass: 18, hits: 'buildings', deathSplash: 130, deathR: 2.2 },
  rhino: { hp: 1360, dmg: 248, rate: 1.6, wind: 0.36, range: 0.6, sight: 8.5, speed: VFAST, r: 0.72, mass: 8, hits: 'buildings', jumper: true },
  drake: { hp: 980, dmg: 132, rate: 1.5, wind: 0.4, range: 3.6, sight: 5.6, speed: FAST, r: 0.68, mass: 5, hits: 'all', fly: true, proj: 'flame', pspd: 9, splash: 1.45 },
  imp: { hp: 170, dmg: 96, rate: 1.1, wind: 0.26, range: 0.5, sight: 5.5, speed: VFAST, r: 0.36, mass: 2, hits: 'ground' },
  bone: { hp: 68, dmg: 66, rate: 1.0, wind: 0.26, range: 0.45, sight: 5.5, speed: FAST, r: 0.32, mass: 1, hits: 'ground' },
  storm: { hp: 700, dmg: 212, rate: 1.55, wind: 0.5, range: 5.2, sight: 5.8, speed: MED, r: 0.46, mass: 4, hits: 'all', chain: 4, chainR: 2.9, chainFall: 0.82 },
  gunner: { hp: 620, dmg: 182, rate: 1.05, wind: 0.34, range: 6.1, sight: 6.5, speed: MED, r: 0.46, mass: 4, hits: 'all', proj: 'slug', pspd: 20 },
  cog: { hp: 1160, dmg: 580, rate: 1.7, wind: 0.62, range: 0.7, sight: 5.5, speed: FAST, r: 0.55, mass: 6, hits: 'ground' },
  bat: { hp: 206, dmg: 86, rate: 1.0, wind: 0.24, range: 1.9, sight: 5.5, speed: FAST, r: 0.4, mass: 2, hits: 'all', fly: true, proj: 'spit', pspd: 11 },
  whirl: { hp: 1560, dmg: 208, rate: 1.5, wind: 0.36, range: 0.7, sight: 5.5, speed: MED, r: 0.52, mass: 6, hits: 'ground', spin: 1.75 },
  cannon: { hp: 860, dmg: 128, rate: 0.95, wind: 0.1, range: 5.6, sight: 5.6, speed: 0, r: 0.85, mass: 1e6, hits: 'ground', building: true, life: 30, proj: 'ball', pspd: 14 },
};

export const SPELLS = {
  meteor: { dmg: 560, radius: 2.5, delay: 1.05, knock: 3.6 },
  arrows: { dmg: 84, radius: 3.6, delay: 0.75, waves: 3, gap: 0.2 },
  freeze: { dmg: 96, radius: 3.0, delay: 0.25, freeze: 4 },
};

const ring = (n, r, r2 = 0) => Array.from({ length: n }, (_, i) => {
  if (r2 && i < Math.floor(n / 3)) { const a = i / Math.floor(n / 3) * Math.PI * 2 + 0.4; return [Math.cos(a) * r2, Math.sin(a) * r2]; }
  const m = r2 ? Math.floor(n / 3) : 0, a = (i - m) / (n - m) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r];
});

export const CARDS = {
  knight: { name: 'Ironheart', cost: 3, kind: 'troop', unit: 'knight', form: [[0, 0]], rarity: 'common', role: 'Melee tank',
    blurb: 'Sturdy, stubborn, and slightly too proud of the moustache. Holds the line for cheap.' },
  archer: { name: 'Leafshot Twins', cost: 3, kind: 'troop', unit: 'archer', form: [[-0.7, 0], [0.7, 0]], rarity: 'common', role: 'Ranged pair',
    blurb: 'Two sharp-eyed sisters. They never miss, and never let each other forget who scored more.' },
  golem: { name: 'Grumblestone', cost: 5, kind: 'troop', unit: 'golem', form: [[0, 0]], rarity: 'epic', role: 'Tower breaker',
    blurb: 'A walking hillside that only cares about buildings. Crumbles with a bang.' },
  rhino: { name: 'Rhino Rush', cost: 4, kind: 'troop', unit: 'rhino', form: [[0, 0]], rarity: 'rare', role: 'Tower breaker',
    blurb: 'Leaps the river and rams the nearest building. Has not once looked back.' },
  drake: { name: 'Ember Drake', cost: 4, kind: 'troop', unit: 'drake', form: [[0, 0]], rarity: 'epic', role: 'Flying splash',
    blurb: 'Small dragon, big burps. Fireballs hit everything around the target.' },
  imp: { name: 'Imp Pack', cost: 2, kind: 'troop', unit: 'imp', form: [[0, -0.6], [-0.65, 0.45], [0.65, 0.45]], rarity: 'common', role: 'Fast swarm',
    blurb: 'Three quick, pointy-eared troublemakers with stolen kitchen knives.' },
  bone: { name: 'Bone Brigade', cost: 3, kind: 'troop', unit: 'bone', form: ring(13, 1.7, 0.75), rarity: 'epic', role: 'Huge swarm',
    blurb: 'Thirteen skeletons. Unlucky for whoever they surround.' },
  storm: { name: 'Stormcaller', cost: 5, kind: 'troop', unit: 'storm', form: [[0, 0]], rarity: 'legendary', role: 'Chain lightning',
    blurb: 'Her lightning jumps between up to four enemies. Hair by static.' },
  gunner: { name: 'Boomstick Bea', cost: 4, kind: 'troop', unit: 'gunner', form: [[0, 0]], rarity: 'rare', role: 'Long range',
    blurb: 'Hits hard from far away with a brass cannon she built herself.' },
  cog: { name: 'Cogbreaker', cost: 4, kind: 'troop', unit: 'cog', form: [[0, 0]], rarity: 'rare', role: 'Heavy hitter',
    blurb: 'Wind-up brute with an enormous hammer. One swing settles most arguments.' },
  bat: { name: 'Gloomwings', cost: 3, kind: 'troop', unit: 'bat', form: [[0, -0.7], [-0.75, 0.5], [0.75, 0.5]], rarity: 'common', role: 'Flying swarm',
    blurb: 'Three grumpy bats that spit shadow. Many troops cannot reach them.' },
  whirl: { name: 'Brunna Whirlaxe', cost: 4, kind: 'troop', unit: 'whirl', form: [[0, 0]], rarity: 'rare', role: 'Melee splash',
    blurb: 'Spins, laughs, and hits everyone standing near her. Swarms hate this.' },
  cannon: { name: 'Cannon Nest', cost: 3, kind: 'building', unit: 'cannon', form: [[0, 0]], rarity: 'common', role: 'Defence',
    blurb: 'Pulls tower breakers off course and shoots ground troops for 30 seconds.' },
  meteor: { name: 'Meteor', cost: 4, kind: 'spell', spell: 'meteor', rarity: 'rare', role: 'Heavy spell',
    blurb: 'A flaming rock from above. Big damage, knocks light troops back.' },
  arrows: { name: 'Arrow Storm', cost: 3, kind: 'spell', spell: 'arrows', rarity: 'common', role: 'Wide spell',
    blurb: 'Three volleys over a wide area. Clears swarms, on the ground and in the air.' },
  freeze: { name: 'Deep Freeze', cost: 4, kind: 'spell', spell: 'freeze', rarity: 'epic', role: 'Control spell',
    blurb: 'Freezes enemy troops, buildings and towers solid for 4 seconds.' },
};
export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['knight', 'archer', 'golem', 'rhino', 'drake', 'imp', 'meteor', 'cannon'];

export const DECKS = {
  'Siege Parade': ['golem', 'drake', 'gunner', 'knight', 'bat', 'arrows', 'meteor', 'imp'],
  'Stampede': ['rhino', 'knight', 'gunner', 'cannon', 'bone', 'imp', 'meteor', 'arrows'],
  'Storm Front': ['storm', 'golem', 'whirl', 'archer', 'cog', 'bat', 'arrows', 'freeze'],
  'Hammer Time': ['cog', 'whirl', 'archer', 'drake', 'rhino', 'imp', 'arrows', 'freeze'],
};
