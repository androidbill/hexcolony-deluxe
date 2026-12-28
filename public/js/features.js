// The reasons to come back: daily island, campaign, rewards, talk, big moments, the story
// told at the end of a game, and the running score between friends.

import * as R from '../rules.js';
import { $, $$, el, esc, sleep, play, sheet, flourish, confetti, toast, profile, level } from './ui.js';
import { LocalSession } from './session.js';
import { CHAPTERS, REWARDS, SAYINGS, look, equip, applyLook, rivalById } from './content.js';
import { maskText } from '../clean.js';
import { UI } from './icons.js';

let app = null;               // handles into main.js: session(), view(), start(), name(), color(), restyle(), colorHex(), nameOf()
export function initFeatures(handles) {
  app = handles;
  applyLook(level(profile().xp).n);
  $('#btn-daily').addEventListener('click', openDaily);
  $('#btn-campaign').addEventListener('click', openCampaign);
  $('#btn-locker').addEventListener('click', openLocker);
  $('#btn-chat').addEventListener('click', openChat);
}

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

/** The settings screen, filled in with a mode's usual values. */
function choose({ title, note, usual, start }) {
  const values = { ...usual };
  app.setup({
    id: 'setup', title, note, values,
    go: (settings) => app.start(start({
      settings, bots: values.bots, level: values.level,
      changed: Object.keys(usual).some((k) => usual[k] !== values[k]),
    })),
  });
}

// ---------------------------------------------------------------- daily island
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };
const daily = () => read('hexdeluxe_daily', { days: {}, streak: 0, best: 0, last: '' });
const streakNow = () => { const d = daily(); return d.last === dayKey() || d.last === yesterday() ? d.streak : 0; };

export function renderBadges() {
  const d = daily(), today = d.days[dayKey()];
  $('#daily-sub').textContent = today ? `Done today: ${today.score}` : streakNow() ? `${streakNow()} day streak 🔥` : 'A new one every day';
  const stars = Object.values(read('hexdeluxe_campaign', {})).reduce((a, b) => a + b, 0);
  $('#campaign-sub').textContent = `${stars} of ${CHAPTERS.length * 3} stars`;
}

function openDaily() {
  const d = daily(), key = dayKey(), done = d.days[key];
  const s = sheet('daily', {
    title: `Daily island · ${key}`,
    html: `<p class="muted">The same island, rivals and dice for everyone today. Your first finish is the one that counts.</p>
      <div class="stats3"><div><b>${streakNow()}</b><small>day streak</small></div><div><b>${d.best}</b><small>best score</small></div><div><b>${done ? done.score : '–'}</b><small>today</small></div></div>
      ${done ? '<button class="btn ghost big" data-share>Share today’s result</button>' : ''}
      <button class="btn primary big" data-go>${LocalSession.saved()?.options.daily === key ? 'Continue today’s island' : done ? 'Play again for practice' : 'Play today’s island'}</button>`,
  });
  $('[data-share]', s.node)?.addEventListener('click', () => share(shareText(key, done)));
  $('[data-go]', s.node).addEventListener('click', () => {
    s.close();
    const saved = LocalSession.saved();
    if (saved?.options.daily === key) { app.start(new LocalSession({ saved })); return; }
    choose({
      title: 'Today’s island', note: '<p class="muted">Set as everyone gets it. Change anything and your shared result will say so.</p>',
      usual: { bots: 3, level: 'medium', layout: 'classic', targetVP: 10, turnSeconds: 0, fog: false, events: false, goals: false, useRobber: true, quick: false },
      start: (custom) => new LocalSession({ daily: key, name: app.name(), color: app.color(), custom }),
    });
  });
}

const shareText = (key, r) => `HexColony daily island ${key}\n${r.won ? '🏆' : '🏝️'} ${r.score} points · ${r.vp} VP in ${r.turns} turns\n${'⬢'.repeat(Math.min(12, r.vp))}\n${r.custom ? '⚙️ Custom settings\n' : ''}🔥 ${daily().streak} day streak`;

async function share(text) {
  const full = `${text}\n${location.origin}${location.pathname}`;
  try {
    if (navigator.share) await navigator.share({ text: full });
    else { await navigator.clipboard.writeText(full); toast('Result copied.'); }
  } catch { /* the share sheet was closed */ }
}

// ---------------------------------------------------------------- campaign
function openCampaign() {
  const stars = read('hexdeluxe_campaign', {});
  const s = sheet('campaign', {
    title: 'Campaign', wide: true,
    html: CHAPTERS.map((c, i) => {
      const open = i === 0 || stars[i - 1] > 0;
      return `<button class="chapter" data-chapter="${i}" ${open ? '' : 'disabled'}>
        <span class="num">${open ? i + 1 : '🔒'}</span>
        <span class="grow"><b>${c.name}</b><small>${c.story}</small>
          <small class="faces">${c.rivals.map((id) => rivalById(id).face).join(' ')} · ★★ within ${c.par} turns · ★★★ ${c.goal.label.toLowerCase()}</small></span>
        <span class="stars">${[1, 2, 3].map((n) => `<i class="${(stars[i] || 0) >= n ? 'on' : ''}">★</i>`).join('')}</span></button>`;
    }).join(''),
  });
  s.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-chapter]');
    if (!b || b.disabled) return;
    s.close();
    const i = Number(b.dataset.chapter), c = CHAPTERS[i];
    choose({
      title: `${i + 1}. ${c.name}`, note: `<p class="muted">${c.story}</p>`,
      usual: {
        bots: c.rivals.length, level: c.difficulty, layout: 'classic', targetVP: 10, turnSeconds: 0, fog: false, events: false, goals: false,
        useRobber: true, quick: false, ...Object.fromEntries(Object.entries(c.settings).filter(([k]) => k !== 'twist')),
      },
      start: (custom) => new LocalSession({ chapter: i, name: app.name(), color: app.color(), custom }),
    });
  });
}

// ---------------------------------------------------------------- rewards
function openLocker() {
  const lvl = level(profile().xp).n;
  const draw = () => Object.entries(REWARDS).map(([kind, set]) => `<label class="field">${set.label}</label><div class="locker">
    ${set.items.map((it) => {
      const locked = it.level > lvl;
      const chip = kind === 'dice' ? it.face : kind === 'rim' ? it.color : kind === 'theme' ? (it.top?.forest || '#008c14') : '#2b2a40';
      const mark = { hood: '🕵️', pirate: '🏴‍☠️', dragon: '🐉' }[it.id] || '';
      return `<button class="reward${look[kind].id === it.id ? ' on' : ''}" data-kind="${kind}" data-id="${it.id}" ${locked ? 'disabled' : ''}>
        <i style="background:${chip}">${mark}</i><b>${it.name}</b><small>${locked ? `Level ${it.level}` : look[kind].id === it.id ? 'Equipped' : 'Tap to use'}</small></button>`;
    }).join('')}</div>`).join('');
  const s = sheet('locker', { title: `Locker · level ${lvl}`, wide: true, html: `<p class="muted">Play games to level up and unlock more.</p><div id="locker-body">${draw()}</div>` });
  s.body.addEventListener('click', (e) => {
    const b = e.target.closest('.reward');
    if (!b || b.disabled) return;
    equip(b.dataset.kind, b.dataset.id, lvl);
    $('#locker-body', s.node).innerHTML = draw();
    app.restyle();
  });
}

// ---------------------------------------------------------------- talk
function openChat() {
  const s = sheet('chat', {
    title: 'Say something',
    html: `<div class="sayings">${SAYINGS.map((t, i) => `<button class="say${t.length < 4 ? ' emoji' : ''}" data-say="${i}">${t}</button>`).join('')}</div>`,
  });
  s.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-say]');
    if (!b) return;
    s.close();
    app.session()?.say(Number(b.dataset.say));
  });
}

/** A speech bubble under a player's badge. */
export function bubble(pid, text) {
  const chip = $(`[data-player="${pid}"]`);
  if (!chip || !text) return;
  $(`.bubble[data-for="${pid}"]`)?.remove();
  const n = el(`<div class="bubble" data-for="${esc(pid)}">${esc(text)}</div>`);
  document.body.append(n);
  const r = chip.getBoundingClientRect();
  n.style.left = `${Math.max(8, Math.min(innerWidth - n.offsetWidth - 8, r.left + r.width / 2 - n.offsetWidth / 2))}px`;
  n.style.top = `${r.bottom + 6}px`;
  setTimeout(() => { n.classList.add('leaving'); setTimeout(() => n.remove(), 300); }, 3200);
}

let lastLine = 0;
function speak(pid, moment, delay = 500, chance = 1) {
  const s = app.session();
  const rival = rivalById(s?.roster[pid]?.rival);
  if (!rival || Math.random() > chance || Date.now() - lastLine < 2500) return;
  lastLine = Date.now();
  setTimeout(() => { if (app.session() === s) bubble(pid, rival.lines[moment]); }, delay);
}

export function greet() {
  const s = app.session();
  const bots = s.game.seats.filter((p) => s.roster[p]?.rival);
  if (bots.length) speak(bots[Math.floor(Math.random() * bots.length)], 'hello', 2200);
}

/** A rival may answer what you said. */
export function answer() {
  const s = app.session();
  const bots = s.game?.seats.filter((p) => s.roster[p]?.rival) || [];
  if (bots.length && Math.random() < 0.7) {
    const pid = bots[Math.floor(Math.random() * bots.length)];
    setTimeout(() => bubble(pid, ['😂', '👍', '🔥', 'Ha!', 'We shall see.', 'Bring it on.'][Math.floor(Math.random() * 6)]), 1100);
  }
}

// ---------------------------------------------------------------- big moments
function shake() {
  document.body.classList.remove('shake');
  void document.body.offsetWidth;                 // restart the animation
  document.body.classList.add('shake');
  setTimeout(() => document.body.classList.remove('shake'), 600);
}

export function moment(e, game) {
  const s = app.session(), me = s.meId, mine = e.p === me;
  switch (e.t) {
    case 'steal':
      if (e.from === me) { shake(); play('boom'); speak(e.p, 'rob'); } else if (mine) speak(e.from, 'robbed');
      break;
    case 'longest': case 'army':
      app.view().punch(); confetti(1800); play('firework'); speak(e.p, 'award', 1800);
      break;
    case 'build':
      if (e.what === 'city') { app.view().punch(); if (mine) { play('horn'); shake(); } }
      break;
    case 'produce': {
      const n = Object.values(e.gains[me] || {}).reduce((a, b) => a + b, 0);
      if (n >= 4) { setTimeout(() => flourish('Jackpot!', `+${n} cards in one roll`, { color: '#ffd35c', ms: 1500 }), 500); confetti(1500); app.view().punch(); }
      break;
    }
    case 'win': game.seats.filter((p) => p !== e.p).forEach((p) => speak(p, 'lose', 700, 0.5)); speak(e.p, 'win', 600); break;
    case 'erupt': app.view().punch(); shake(); play('cannon'); flourish('Eruption!', 'A tile is smothered in lava', { color: '#ff5a1e', ms: 1600 }); break;
    case 'pirates': {
      const lost = e.losses[me];
      play('cannon'); flourish('Pirate raid!', lost ? 'They took one of your cards' : 'Hoarders pay the price', { color: '#ff5a4a', ms: 1600 });
      break;
    }
    default: break;
  }
}

/** Warn the table once when anyone is within a point of winning. */
export function matchPoint(game) {
  const s = app.session();
  if (game.phase === 'over' || game.phase === 'setup') return;
  s.warned ||= new Set();
  for (const pid of game.seats) {
    if (s.warned.has(pid) || R.publicVP(game, pid) < game.target - 1) continue;
    s.warned.add(pid);
    setTimeout(() => { play('heartbeat'); flourish('Match point!', pid === s.meId ? 'You are one point from winning' : `${app.nameOf(pid)} is one point from winning`, { color: app.colorHex(pid), ms: 2000 }); }, 900);
  }
}

// ---------------------------------------------------------------- the story of a game
export function track(game, events) {
  const s = app.session();
  s.story ||= { snaps: [], robbed: {}, stole: {} };
  for (const e of events) {
    if (e.t !== 'steal') continue;
    s.story.robbed[e.from] = (s.story.robbed[e.from] || 0) + 1;
    s.story.stole[e.p] = (s.story.stole[e.p] || 0) + 1;
  }
  const snap = { bldg: game.bldg, roads: game.roads, robber: game.robber };
  const text = JSON.stringify(snap);
  if (text !== s.lastSnap) { s.lastSnap = text; s.story.snaps.push(JSON.parse(text)); if (s.story.snaps.length > 260) s.story.snaps.splice(1, 1); }
}

export function storyHtml(game) {
  const s = app.session(), story = s.story;
  if (!story) return '';
  const top = (fn) => game.seats.map((p) => [p, fn(p)]).sort((a, b) => b[1] - a[1])[0];
  const awards = [
    ['🌾', 'Richest harvest', top((p) => game.tally?.[p]?.gained || 0), 'cards gathered'],
    ['🦹', 'Master thief', top((p) => story.stole[p] || 0), 'cards stolen'],
    ['🎯', 'Most picked on', top((p) => story.robbed[p] || 0), 'times robbed'],
    ['🛣️', 'Road baron', top((p) => Object.values(game.roads).filter((o) => o === p).length), 'roads laid'],
    ['🎲', 'Seven bringer', top((p) => game.tally?.[p]?.sevens || 0), 'sevens rolled'],
  ].filter(([, , [, n]]) => n > 0);
  return `<div class="awards">${awards.map(([icon, name, [p, n], unit]) => `<div class="prize" style="--c:${app.colorHex(p)}"><i>${icon}</i><b>${name}</b><small>${esc(app.nameOf(p))} · ${n} ${unit}</small></div>`).join('')}</div>
    ${story.snaps.length > 2 ? '<button class="btn ghost big" data-do="replay">▶ Watch the island fill up</button>' : ''}`;
}

export async function replay(done) {
  const s = app.session(), snaps = s?.story?.snaps || [];
  const view = app.view();
  const step = Math.max(70, Math.min(260, 9000 / snaps.length));
  view.setHighlights({}, null);
  view.sync({ bldg: {}, roads: {}, robber: snaps[0]?.robber ?? -1 }, app.colorHex, false);
  await sleep(500);
  for (const snap of snaps) {
    if (app.session() !== s) return;
    view.sync(snap, app.colorHex, true);
    await sleep(step);
  }
  view.sync(s.game, app.colorHex, false);
  await sleep(1200);
  if (app.session() === s) done();
}

// ---------------------------------------------------------------- what this game counted for
/** Daily score, campaign stars or the running score with friends. Returns HTML for the results. */
export function settle(game) {
  const s = app.session(), me = s.meId, won = game.winner === me;
  const o = s.options || {};
  s.settled ||= {};
  if (s.settled[`${game.seed}|${game.seq}`] !== undefined) return s.settled[`${game.seed}|${game.seq}`];
  let html = '';

  if (o.daily) {
    const d = daily(), vp = R.totalVP(game, me), turns = s.stats.turns;
    const lead = vp - Math.max(...game.seats.filter((p) => p !== me).map((p) => R.totalVP(game, p)));
    const score = won ? 1000 + lead * 50 + Math.max(0, 50 - turns) * 10 : vp * 60;
    if (!d.days[o.daily]) {
      d.streak = d.last === yesterday() ? d.streak + 1 : d.last === o.daily ? d.streak : 1;
      d.last = o.daily;
      d.best = Math.max(d.best, score);
      d.days[o.daily] = { score, vp, turns, won, custom: !!o.custom?.changed };
      write('hexdeluxe_daily', d);
      html = `<div class="career"><div class="row between"><b>Daily island</b><b class="gold">${score} points</b></div><p>🔥 ${d.streak} day streak · best ${d.best}</p></div>`;
    } else html = `<div class="career"><p>Practice run: ${score} points. Today’s counted score is ${d.days[o.daily].score}.</p></div>`;
  }

  if (o.chapter !== undefined) {
    const c = CHAPTERS[o.chapter];
    const vp = R.totalVP;
    const bonus = won && (c.goal.label.startsWith('Win by') ? game.seats.every((p) => p === me || vp(game, me) - vp(game, p) >= 2) : c.goal.test(game));
    const stars = won ? 1 + (s.stats.turns <= c.par ? 1 : 0) + (bonus ? 1 : 0) : 0;
    const all = read('hexdeluxe_campaign', {});
    if (stars > (all[o.chapter] || 0)) { all[o.chapter] = stars; write('hexdeluxe_campaign', all); }
    html = `<div class="career center"><div class="stars big">${[1, 2, 3].map((n) => `<i class="${stars >= n ? 'on' : ''}">★</i>`).join('')}</div>
      <p>${won ? (o.chapter < CHAPTERS.length - 1 ? `${CHAPTERS[o.chapter + 1].name} is unlocked.` : 'You have conquered the campaign!') : 'Win the chapter to earn stars.'}</p></div>`;
  }

  if (s.kind === 'online') {
    const all = read('hexdeluxe_rivals', {});
    const friends = game.seats.filter((p) => p !== me && !s.roster[p]?.bot);
    for (const p of friends) {
      const r = (all[p] ||= { won: 0, lost: 0 });
      r.name = s.roster[p]?.name || 'Friend';
      if (won) r.won += 1;
      if (game.winner === p) r.lost += 1;
    }
    write('hexdeluxe_rivals', all);
    html = friends.map((p) => `<div class="career"><div class="row between"><b>You v ${esc(maskText(all[p].name))}</b><b class="gold">${all[p].won} – ${all[p].lost}</b></div></div>`).join('');
  }

  s.settled[`${game.seed}|${game.seq}`] = html;
  return html;
}

export function rivalryWith(pid) {
  const r = read('hexdeluxe_rivals', {})[pid];
  return r ? `You ${r.won} – ${r.lost} them` : '';
}

export function rivalryHtml() {
  const rows = Object.values(read('hexdeluxe_rivals', {}));
  return rows.length ? `<label class="field">Rivalries</label>${rows.map((r) => `<div class="row between"><span>${esc(maskText(r.name))}</span><b class="gold">${r.won} – ${r.lost}</b></div>`).join('')}` : '';
}
