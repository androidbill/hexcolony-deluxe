// Everything with a personality: the rivals, what levels unlock, the island themes, the
// campaign chapters and the things people can say. Data only; no screen code.

import { LEVELS } from '../bot.js';

// ---------------------------------------------------------------- rivals
export const RIVALS = [
  { id: 'vex', name: 'Vex', face: '🦊', tag: 'Blocks whoever is ahead', knobs: { robberSmart: 1, denyLeader: true, denyMargin: 5 },
    lines: { hello: 'I know exactly where you want to build.', rob: 'Nothing personal. Well, a little.', robbed: 'You will regret that.', win: 'Too easy.', lose: 'I let you have it.', award: 'Mine now.' } },
  { id: 'marlo', name: 'Marlo', face: '🧔', tag: 'Always has a deal', knobs: { offerTrade: 0.95, acceptBias: 0.6, asksPerTurn: 2, oneForOne: true },
    lines: { hello: 'Anyone need sheep? Friendly prices!', rob: 'Call it a delivery fee.', robbed: 'I would have traded it to you!', win: 'Good business, everyone.', lose: 'Fine. No more discounts.', award: 'Profit!' } },
  { id: 'brunhild', name: 'Brunhild', face: '👩‍🚒', tag: 'Races for the longest road', knobs: { roadRace: true, roadPlan: true, spendRoad: true, spendHand: 5 },
    lines: { hello: 'My roads will reach your front door.', rob: 'For the road fund.', robbed: 'Hey! That was paving!', win: 'All roads led here.', lose: 'One more brick and I had you.', award: 'Behold the road!' } },
  { id: 'kasimir', name: 'Kasimir', face: '🤺', tag: 'Collects knights', knobs: { armyChase: true, devPlay: 1, knightRate: 1 },
    lines: { hello: 'En garde.', rob: 'A tax for my army.', robbed: 'Guards! GUARDS!', win: 'Victory, by the sword.', lose: 'A tactical retreat.', award: 'My army marches!' } },
  { id: 'pip', name: 'Pip', face: '🐸', tag: 'Cheerful and unpredictable', knobs: { noise: 4, offerTrade: 0.5 },
    lines: { hello: 'Ooh, hexagons!', rob: 'Yoink!', robbed: 'Aww.', win: 'Wait, I won?!', lose: 'Again, again!', award: 'Look what I got!' } },
  { id: 'agnes', name: 'Agnes', face: '👵', tag: 'Patient city builder', knobs: { pipMult: 1.8, lookahead: 0.5, offerTrade: 0.3, acceptBias: 0.25 },
    lines: { hello: 'Sit up straight and roll nicely.', rob: 'You were not using it, dear.', robbed: 'At my age?', win: 'Slow and steady.', lose: 'Well played. Have a biscuit.', award: 'Not bad for an old girl.' } },
  { id: 'rook', name: 'Rook', face: '🏴‍☠️', tag: 'Aims the robber like a cannon', knobs: { robberSmart: 1, devPlay: 1, noise: 1 },
    lines: { hello: 'Keep your cards close.', rob: 'Arr, mine!', robbed: 'Mutiny!', win: 'The island is mine!', lose: 'I buried the good cards anyway.', award: 'Plunder!' } },
  { id: 'nova', name: 'Nova', face: '🧑‍🚀', tag: 'Cold, careful odds', knobs: { noise: 0, pipMult: 1.8, denyLeader: true },
    lines: { hello: 'I have already run the numbers.', rob: 'Statistically necessary.', robbed: 'Unexpected. Noted.', win: 'As calculated.', lose: 'The dice were the outlier.', award: 'Objective complete.' } },
];

// Each rival is a set of knobs laid over a difficulty. They are registered where the bot
// looks levels up, but hidden from the difficulty picker.
const levelKey = (rival, difficulty) => `rival_${rival}_${difficulty}`;
for (const r of RIVALS) {
  for (const d of Object.keys(LEVELS)) {
    Object.defineProperty(LEVELS, levelKey(r.id, d), { value: { ...LEVELS[d], ...r.knobs }, enumerable: false });
  }
}

export const rivalById = (id) => RIVALS.find((r) => r.id === id);

/** Roster entries for `count` rivals. `wanted` names specific ones; `rng` makes it repeatable. */
export function makeRivals(count, difficulty, avoidColor, { rng = Math.random, wanted = [], avoidNames = [] } = {}) {
  const pool = RIVALS.filter((r) => !wanted.includes(r.id) && !avoidNames.includes(r.name));
  const picks = wanted.map(rivalById);
  while (picks.length < count && pool.length) picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  let color = 0;
  return picks.slice(0, count).map((r, i) => {
    if (color === avoidColor) color += 1;
    return { id: `bot${i + 1}`, name: r.name, color: color++, bot: true, level: levelKey(r.id, difficulty), face: r.face, rival: r.id };
  });
}

// ---------------------------------------------------------------- talk
export const SAYINGS = ['👍', '😂', '😮', '😡', '🎉', '🔥', 'Nice move!', 'Good luck!', 'Ouch.', 'Really?!', 'Trade with me?', 'Hurry up!', 'You got lucky.', 'Good game!'];

// ---------------------------------------------------------------- unlockables
export const REWARDS = {
  dice: {
    label: 'Dice',
    items: [
      { id: 'ivory', name: 'Ivory', level: 1, face: '#ffffff', edge: '#b99a5c', pip: '#14192a', ace: '#e60000' },
      { id: 'ruby', name: 'Ruby', level: 2, face: '#d40f2c', edge: '#7a0017', pip: '#ffffff', ace: '#ffe27a' },
      { id: 'midnight', name: 'Midnight', level: 4, face: '#141a3c', edge: '#5d74ff', pip: '#8fe9ff', ace: '#ff5ce1' },
      { id: 'gold', name: 'Solid gold', level: 7, face: '#ffc928', edge: '#9a6a00', pip: '#3a2400', ace: '#8a0000' },
    ],
  },
  rim: {
    label: 'Piece trim',
    items: [
      { id: 'pearl', name: 'Pearl', level: 1, color: '#ffffff' },
      { id: 'gilded', name: 'Gilded', level: 3, color: '#ffc400' },
      { id: 'obsidian', name: 'Obsidian', level: 5, color: '#151022' },
      { id: 'neon', name: 'Neon', level: 8, color: '#00fff0' },
    ],
  },
  theme: {
    label: 'Island',
    items: [
      { id: 'summer', name: 'Summer', level: 1 },
      { id: 'autumn', name: 'Autumn', level: 3, tint: 'rgba(255,110,0,0.30)', sea: ['#2a7a8c', '#155066', '#082536'],
        top: { forest: '#c25a00', pasture: '#b8a000', fields: '#f29a00' }, pines: ['#d24a00', '#e87a00', '#a82800', '#f0a000'] },
      { id: 'winter', name: 'Winter', level: 5, tint: 'rgba(215,238,255,0.50)', sea: ['#4f9fd0', '#2668a0', '#103358'],
        top: { forest: '#dcecff', pasture: '#eef7ff', fields: '#f5e6b8', hills: '#d8805c', desert: '#fff1cc', mountains: '#8ea8d8' }, pines: ['#1d6b5a', '#2b8068', '#bfe0ff', '#14584a'] },
      { id: 'ember', name: 'Ember', level: 8, tint: 'rgba(120,0,40,0.34)', sea: ['#8a2a50', '#4a1440', '#1a0620'],
        top: { forest: '#2f5a20', pasture: '#8a8a10', fields: '#ff8c00', hills: '#c81800', desert: '#d89060', mountains: '#4a3858' }, pines: ['#1f4a18', '#3a5a10', '#5a2a10', '#24401a'] },
    ],
  },
  robber: {
    label: 'Robber',
    items: [
      { id: 'hood', name: 'Hooded thief', level: 1 },
      { id: 'pirate', name: 'Pirate', level: 4 },
      { id: 'dragon', name: 'Dragon', level: 6 },
    ],
  },
};

/** What is equipped right now. The boards read this as they draw. */
export const look = {};

export function equipped() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('hexdeluxe_look')) || {}; } catch { /* start fresh */ }
  return saved;
}

export function applyLook(level) {
  const saved = equipped();
  for (const [kind, set] of Object.entries(REWARDS)) {
    look[kind] = set.items.find((i) => i.id === saved[kind] && i.level <= level) || set.items[0];
  }
}

export function equip(kind, id, level) {
  localStorage.setItem('hexdeluxe_look', JSON.stringify({ ...equipped(), [kind]: id }));
  applyLook(level);
}

applyLook(1);

// ---------------------------------------------------------------- campaign
const holds = (award) => ({ label: award === 'road' ? 'Hold Longest Road' : 'Hold Largest Army', test: (g) => g.award[award] === 'me' });
const cities = (n) => ({ label: `Finish with ${n} cities`, test: (g) => Object.values(g.bldg).filter((b) => b.p === 'me' && b.t === 'c').length >= n });
const margin = (n, vp) => ({ label: `Win by ${n} points or more`, test: (g) => g.seats.every((s) => s === 'me' || vp(g, 'me') - vp(g, s) >= n) });

export const CHAPTERS = [
  { name: 'First Landfall', story: 'A small island and one friendly rival.', difficulty: 'easy', rivals: ['pip'], par: 22, goal: cities(1), settings: { targetVP: 7 } },
  { name: "The Trader's Bay", story: 'Marlo runs the docks. Deals are everywhere.', difficulty: 'easy', rivals: ['marlo', 'pip'], par: 24, goal: cities(2), settings: { targetVP: 8 } },
  { name: 'Foggy Reach', story: 'Nobody has mapped this island yet.', difficulty: 'medium', rivals: ['agnes', 'pip'], par: 26, goal: holds('road'), settings: { targetVP: 8, fog: true } },
  { name: 'Pirate Waters', story: 'Every few turns, pirates raid anyone hoarding more than five cards.', difficulty: 'medium', rivals: ['rook', 'marlo', 'pip'], par: 28, goal: holds('army'), settings: { targetVP: 9, twist: 'pirates' } },
  { name: 'The Lean Years', story: 'Ore and wheat are scarce. The bank has only a little of each.', difficulty: 'medium', rivals: ['agnes', 'brunhild', 'kasimir'], par: 32, goal: margin(2, null), settings: { targetVP: 10, twist: 'drought' } },
  { name: 'Mount Cinder', story: 'The volcano erupts every few turns and smothers a tile until the next one.', difficulty: 'medium', rivals: ['brunhild', 'vex', 'rook'], par: 32, goal: cities(3), settings: { targetVP: 10, twist: 'volcano' } },
  { name: 'The Long Coast', story: 'A wide island where fortunes turn without warning.', difficulty: 'hard', rivals: ['vex', 'marlo', 'kasimir', 'brunhild'], par: 34, goal: holds('road'), settings: { targetVP: 10, layout: 'expansion', events: true } },
  { name: 'The Frontier', story: 'Green shores, and fog beyond them.', difficulty: 'hard', rivals: ['nova', 'agnes', 'rook'], par: 40, goal: holds('army'), settings: { targetVP: 11, layout: 'newfoundland', fog: true } },
  { name: "The Admiral's Isle", story: 'The finest rivals, a restless volcano, and one crown.', difficulty: 'harder', rivals: ['nova', 'vex', 'brunhild'], par: 42, goal: margin(2, null), settings: { targetVP: 12, twist: 'volcano' } },
];
