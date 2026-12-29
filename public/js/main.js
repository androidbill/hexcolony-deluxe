// HexColony Deluxe: menus, the game screen, and everything that ties the rules to the
// board.

import * as R from '../rules.js';
import { RESOURCES, LAYOUT_INFO, TERRAIN, VERTS, HEXES, makeBoard } from '../board.js';
import { LEVELS } from '../bot.js';
import * as T from '../tutorial.js';
import { ACHIEVEMENTS } from '../profile.js';
import { APP_VERSION } from '../version.js';
import { maskText } from '../clean.js';
import { setSound, soundEnabled } from '../audio.js';
import { Board } from './scene.js';
import { LocalSession, OnlineSession, boardOf } from './session.js';
import { RES_ICON, RES_NAME, UI } from './icons.js';
import { look } from './content.js';
import {
  initFeatures, renderBadges, bubble, greet, answer, moment, matchPoint, track, storyHtml, replay, settle, rivalryWith, rivalryHtml,
} from './features.js';
import {
  $, $$, el, esc, sleep, play, sheet, closeSheet, sheetOpen, closeAllSheets, confirmSheet,
  toast, flourish, fly, confetti, prefs, syncMusic, startAudio, profile, level, recordGame,
} from './ui.js';

let view = null;             // the board on screen: standard or 3D
const views = {};
let session = null;
let lastSeq = 0;
let busy = 0;                // animations in flight
let pending = null;          // a placement waiting for its tick: { kind, id }
let mode = null;             // build filter: 'road' | 'settlement' | 'city'
let finished = false;
let queue = Promise.resolve();

const colorHex = (pid) => R.PLAYER_COLORS[session.roster[pid]?.color ?? 0]?.hex || '#ffffff';
const nameOf = (pid) => (pid === session.meId ? 'You' : maskText(session.roster[pid]?.name || 'Someone'));
const tag = (pid) => `<b style="color:${colorHex(pid)}">${esc(nameOf(pid))}</b>`;
const resChips = (bag) => Object.entries(bag || {}).filter(([, n]) => n > 0)
  .map(([r, n]) => `<span class="chip">${n}<i class="ico">${RES_ICON[r]}</i></span>`).join('');
const me = () => session?.game?.players[session.meId];
const myTurn = () => session?.game && R.isTurn(session.game, session.meId);

// ================================================================ screens
function show(screen) {
  document.body.dataset.screen = screen;
  for (const s of $$('.screen')) s.hidden = s.id !== `screen-${screen}`;
  if (screen !== 'game') {
    view.spinning = true;
    view.setInsets(screen === 'home' && innerWidth > 860 ? { left: 440 } : { top: innerHeight * 0.12 });
  } else view.spinning = false;
}

// ---------------------------------------------------------------- the two boards
/** Show the standard or the 3D board. Each keeps its own canvas and is built on first use. */
async function useView(kind) {
  if (!views[kind]) {
    try {
      const made = kind === '3d'
        ? new (await import('./scene3d.js')).Board3D($('#scene3d'))
        : new Board($('#scene'));
      made.onTap = tapBoard;
      views[kind] = made;
    } catch (e) {
      if (kind !== '3d') throw e;
      console.error(e);
      toast('The 3D game can’t run on this device.', { kind: 'warn' });
      return useView('standard');
    }
  }
  view = views[kind];
  $('#scene').hidden = kind !== 'standard';
  $('#scene3d').hidden = kind !== '3d';
  for (const [k, v] of Object.entries(views)) v.setPaused(k !== kind);
  fitted = '';
  for (const b of $$('#board-style [data-v]')) {
    b.classList.toggle('on', b.dataset.v === kind);
    b.setAttribute('aria-pressed', b.dataset.v === kind);
  }
}

async function chooseBoard(kind) {
  if (view && view === views[kind]) return;
  prefs.board = kind;
  await useView(kind);
  if (document.body.dataset.screen !== 'game') { show(document.body.dataset.screen); attract(); }
}

/** The island drifting behind the menus. */
async function attract() {
  const board = makeBoard(Math.floor(Math.random() * 1e9), 'random', 'classic');
  await view.setBoard(board, null);
  const colors = ['#ff4d4f', '#35c4ff', '#ffd52b'];
  const demo = { bldg: {}, roads: {}, robber: board.robber };
  const spots = VERTS.map((v) => v.i).sort(() => Math.random() - 0.5);
  let n = 0;
  for (const v of spots) {
    if (n >= 7) break;
    if (demo.bldg[v] || VERTS[v].adj.some((a) => demo.bldg[a])) continue;
    demo.bldg[v] = { p: n % 3, t: n > 4 ? 'c' : 's' };
    demo.roads[VERTS[v].edges[0]] = n % 3;
    n += 1;
  }
  view.sync(demo, (p) => colors[p], false);
  view.setHighlights({}, null);
}

function renderHome() {
  const p = profile(), l = level(p.xp);
  $('#level-n').textContent = l.n;
  $('#level-title').textContent = l.title;
  $('#level-sub').textContent = p.games ? `${p.wins} won of ${p.games}` : 'Win games to level up';
  $('#level-bar').style.width = `${l.pct}%`;
  $('#btn-resume').hidden = !LocalSession.saved();
  const room = localStorage.getItem('hexdeluxe_room');
  $('#btn-rejoin').hidden = !room;
  $('#rejoin-code').textContent = room || '';
  renderBadges();
}

function goHome() {
  if (session) { session.destroy(); session = null; }
  closeAllSheets();
  $('#coach').hidden = true;
  pending = null; mode = null;
  renderHome();
  show('home');
  attract();
}

// ---------------------------------------------------------------- setup forms
const setup = {
  bots: 3, level: 'medium', layout: 'classic', targetVP: 10, turnSeconds: 0,
  fog: false, events: false, goals: false, useRobber: true, quick: false,
  ...JSON.parse(localStorage.getItem('hexdeluxe_setup') || '{}'),
};
const LAYOUTS = [['classic', 'Classic', '19 tiles'], ['expansion', 'Large', '30 tiles'], ['dyn41', 'Surprise', '41, new shape'], ['newfoundland', 'Frontier', '55 tiles']];
const settingsFrom = (s) => ({
  layout: s.layout, boardMode: 'random', targetVP: s.quick ? 7 : s.targetVP, turnSeconds: s.turnSeconds, quick: s.quick,
  fog: s.fog, events: s.events, goals: s.goals, useRobber: s.useRobber, discardLimit: 7,
});

const seg = (key, options, value) => `<div class="seg" data-key="${key}">${options.map(([v, label, sub]) =>
  `<button type="button" data-v="${v}" class="${String(v) === String(value) ? 'on' : ''}"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;

const toggle = (key, label, sub, value) => `<button type="button" class="toggle${value ? ' on' : ''}" data-toggle="${key}" role="switch" aria-checked="${value}">
  <span><b>${label}</b><small>${sub}</small></span><i></i></button>`;

const gameOptions = (s) => `
  <label class="field">Island</label>${seg('layout', LAYOUTS, s.layout)}
  <label class="field">Points to win</label>${seg('targetVP', [...new Set([7, 10, 12, 15, s.targetVP])].sort((a, b) => a - b).map((n) => [n, String(n), { 7: 'quick', 10: 'classic', 12: 'long', 15: 'epic' }[n] || 'chapter']), s.targetVP)}
  <label class="field">Turn timer</label>${seg('turnSeconds', [[0, 'Off'], [30, '30s'], [45, '45s'], [60, '60s']], s.turnSeconds)}
  <div class="toggles">
    ${toggle('quick', 'Quick game', 'Head start, first to 7', s.quick)}
    ${toggle('useRobber', 'Robber', 'Sevens move the robber', s.useRobber)}
    ${toggle('fog', 'Fog of war', 'Discover tiles as you build', s.fog)}
    ${toggle('events', 'Island events', 'Surprises between turns', s.events)}
    ${toggle('goals', 'Secret goals', 'A hidden point each', s.goals)}
  </div>`;

function wireOptions(root, s, changed) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.seg button'), t = e.target.closest('[data-toggle]');
    if (b) {
      const key = b.parentElement.dataset.key;
      s[key] = ['level', 'layout'].includes(key) ? b.dataset.v : Number(b.dataset.v);
      for (const x of b.parentElement.children) x.classList.toggle('on', x === b);
      changed?.();
    } else if (t) {
      const key = t.dataset.toggle;
      s[key] = !s[key];
      t.classList.toggle('on', s[key]);
      t.setAttribute('aria-checked', s[key]);
      changed?.();
    }
  });
}

const swatches = (selected, taken = new Set()) => `<div class="swatches">${R.PLAYER_COLORS.slice(0, 8).map((c, i) =>
  `<button type="button" class="swatch${i === selected ? ' on' : ''}" data-color="${i}" style="--c:${c.hex}" aria-label="${c.name}" ${taken.has(i) ? 'disabled' : ''}></button>`).join('')}</div>`;

const playerName = () => $('#name').value.trim() || 'Captain';

/**
 * The settings screen for a game against the computer. `values` is edited in place;
 * `go` gets the finished engine settings.
 */
function openSetup({ id, title, note = '', values, go }) {
  const s = sheet(id, {
    title, wide: true,
    html: `${note}<label class="field">Your colour</label>${swatches(prefs.color)}
      <label class="field">Opponents</label>${seg('bots', [1, 2, 3, 4, 5].map((n) => [n, String(n)]), values.bots)}
      <label class="field">Difficulty</label>${seg('level', Object.entries(LEVELS).map(([k, v]) => [k, v.label]), values.level)}
      <p class="muted small" id="level-blurb">${esc(LEVELS[values.level].blurb)}</p>
      ${gameOptions(values)}
      <button class="btn primary big sticky" data-go>Set sail</button>`,
  });
  wireOptions(s.body, values, () => { $('#level-blurb', s.body).textContent = LEVELS[values.level].blurb; });
  s.body.addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch');
    if (sw) { prefs.color = Number(sw.dataset.color); for (const x of $$('.swatch', s.body)) x.classList.toggle('on', x === sw); }
    if (e.target.closest('[data-go]')) {
      const settings = settingsFrom(values);
      if (values.bots > 3 && settings.layout === 'classic') { settings.layout = 'expansion'; toast('Using the large island for 5 or more players.'); }
      s.close();
      go(settings);
    }
  });
}

function openSolo() {
  openSetup({
    id: 'solo', title: 'Play against the computer', values: setup,
    go: (settings) => {
      localStorage.setItem('hexdeluxe_setup', JSON.stringify(setup));
      startSession(new LocalSession({ name: playerName(), color: prefs.color, bots: setup.bots, level: setup.level, settings }));
    },
  });
}

// ---------------------------------------------------------------- online
function openFriends() {
  const s = sheet('friends', {
    title: 'Play with friends',
    html: `<p class="muted">One of you hosts and reads out the code. Everyone else joins on their own phone. No accounts.</p>
      <button class="btn primary big" data-host>Host a game</button>
      <div class="split">or join one</div>
      <form class="join"><input id="join-code" maxlength="5" placeholder="WORD" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Room code"><button class="btn primary">Join</button></form>`,
  });
  $('[data-host]', s.node).addEventListener('click', (e) => online(e.target, () => OnlineSession.create(playerName(), prefs.color, settingsFrom(setup)), s));
  $('form', s.node).addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#join-code', s.node).value.trim().toUpperCase();
    if (code.length !== 5) { toast('Room codes are five-letter words.', { kind: 'warn' }); return; }
    online($('form button', s.node), () => OnlineSession.join(code, playerName(), prefs.color), s);
  });
}

async function online(button, make, sheetApi) {
  button.disabled = true;
  button.classList.add('loading');
  try {
    const next = await make();
    sheetApi?.close();
    startSession(next);
  } catch (e) {
    const offline = /import|fetch|network|offline/i.test(e.message);
    toast(esc(offline ? 'Could not reach the game server. Check your connection.' : e.message), { kind: 'warn' });
  } finally {
    button.disabled = false;
    button.classList.remove('loading');
  }
}

function renderLobby(room) {
  show('lobby');
  closeSheet('over');
  finished = false;
  lastSeq = 0;
  const mine = room.players[session.meId];
  const ids = Object.keys(room.players).sort((a, b) => room.players[a].joined - room.players[b].joined);
  const host = session.isHost;
  $('#lobby-code').textContent = session.code;
  const taken = new Set(ids.filter((id) => id !== session.meId).map((id) => room.players[id].color));
  $('#lobby-players').innerHTML = ids.map((id) => {
    const p = room.players[id];
    return `<div class="seat" style="--c:${R.PLAYER_COLORS[p.color]?.hex}"><i></i><span>${esc(maskText(p.name))}${id === session.meId ? ' (you)' : ''}</span>
      <small>${id === room.host ? 'Host' : p.bot ? LEVELS[p.level].label + ' bot' : rivalryWith(id) || 'Ready'}</small>
      ${host && id !== session.meId ? `<button class="icon-btn" data-remove="${id}" aria-label="Remove">${UI.close}</button>` : ''}</div>`;
  }).join('');
  $('#lobby-colors').innerHTML = swatches(mine.color, taken);
  const s = { ...setup, ...room.settings };
  $('#lobby-options').innerHTML = host ? gameOptions(s)
    : `<p class="muted">${LAYOUT_INFO[s.layout]?.label} island, first to ${s.targetVP}. The host chooses the settings.</p>`;
  $('#lobby-add').hidden = !host || ids.length >= R.MAX_PLAYERS;
  $('#lobby-start').hidden = !host;
  $('#lobby-start').disabled = ids.length < 2;
  $('#lobby-wait').textContent = host ? (ids.length < 2 ? 'Waiting for at least one more player.' : `${ids.length} at the table.`) : 'Waiting for the host to start.';
}

function wireLobby() {
  const lobby = $('#screen-lobby');
  wireLobbyOptions(lobby);
  lobby.addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch'), rm = e.target.closest('[data-remove]');
    if (sw) { prefs.color = Number(sw.dataset.color); session.setColor(prefs.color); }
    if (rm) session.remove(rm.dataset.remove);
  });
  $('#lobby-add').addEventListener('click', () => session.addBot(setup.level));
  $('#lobby-start').addEventListener('click', () => session.begin());
  $('#lobby-leave').addEventListener('click', () => leaveGame());
  $('#lobby-code').addEventListener('click', async () => {
    const text = `Join my HexColony island. Room code: ${session.code}\n${location.origin}${location.pathname}?room=${session.code}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Invite copied.'); }
    } catch { /* the person closed the share sheet */ }
  });
}
function wireLobbyOptions(lobby) {
  const root = $('#lobby-options', lobby);
  root.addEventListener('click', (e) => {
    if (!session?.isHost || !e.target.closest('.seg button, [data-toggle]')) return;
    const s = { ...setup, ...session.room.settings };
    const b = e.target.closest('.seg button'), t = e.target.closest('[data-toggle]');
    if (b) s[b.parentElement.dataset.key] = b.parentElement.dataset.key === 'layout' ? b.dataset.v : Number(b.dataset.v);
    else s[t.dataset.toggle] = !s[t.dataset.toggle];
    Object.assign(setup, s);
    localStorage.setItem('hexdeluxe_setup', JSON.stringify(setup));
    session.setSettings(settingsFrom(s));
  });
}

async function leaveGame() {
  const s = session;
  if (!s) { goHome(); return; }
  if (s.kind === 'online') { session = null; await s.leave(); s.destroy(); }
  goHome();
}

// ================================================================ the game
function startSession(next) {
  if (session) session.destroy();
  session = next;
  lastSeq = -1;
  finished = false;
  pending = null; mode = null;
  queue = Promise.resolve();
  busy = 0;
  next.busy = () => busy > 0;
  next.onUpdate = (game) => { queue = queue.then(() => present(next, game)).catch((e) => console.error(e)); };
  next.onError = (m) => toast(esc(m), { kind: 'warn' });
  next.onLobby = renderLobby;
  next.onChat = (pid, text) => { bubble(pid, text); if (next.kind === 'local' && pid === next.meId) answer(); };
  next.onGone = (m) => { toast(esc(m), { kind: 'warn' }); localStorage.removeItem('hexdeluxe_room'); goHome(); };
  next.start();
}

/** Bring the screen up to date with a new state, playing whatever happened on the way. */
async function present(s, game) {
  if (s !== session || !game) return;
  if (game !== s.game && s.game) return;          // a newer state is queued behind this one
  const first = lastSeq < 0 || document.body.dataset.screen !== 'game';
  const board = boardOf(game);
  if (first) {
    show('game');
    closeAllSheets();
    lastSeq = game.seq;
  }
  const events = game.log.filter((e) => e.i > lastSeq);
  lastSeq = game.seq;

  busy += 1;
  try {
    if (await view.setBoard(board, game)) view.recenter();
    track(game, events);
    const roll = events.find((e) => e.t === 'roll');
    if (roll && !document.hidden) {
      view.setHighlights({}, null);
      play('dice');
      await view.rollDice(roll.dice);
      showDice(roll.dice);
      if (roll.roll === 7) flourish('Seven!', game.useRobber === false ? 'Time to raid a rival' : 'The robber stirs', { color: '#ff5a4a', ms: 1300 });
    } else if (roll) showDice(roll.dice);
    view.sync(game, colorHex, !first);
    render();
    for (const e of events) { animate(e, game, board); moment(e, game); }
    matchPoint(game);
    if (roll) { await sleep(document.hidden ? 0 : 650); view.dismissDice(); }
  } finally { busy -= 1; }

  if (first && game.phase === 'setup' && myTurn()) flourish('Claim your land', 'Place a settlement on a glowing corner');
  if (first && game.turn.num === 0) greet();
  if (game.phase === 'over' && !finished) { finished = true; await sleep(900); if (s === session) gameOver(); }
}

function showDice(d) {
  const n = $('#dice-readout');
  n.hidden = false;
  n.innerHTML = `${d[0]} + ${d[1]} = <b>${d[0] + d[1]}</b>`;
}

function animate(e, game, board) {
  const mine = e.p === session.meId;
  const chip = (pid) => {
    if (pid === session.meId) return center($('#hand'));
    return center($(`[data-player="${pid}"]`));
  };
  switch (e.t) {
    case 'turn':
      $('#dice-readout').hidden = true;
      pending = null; mode = null;
      if (mine) { play('yourTurn'); flourish('Your turn', 'Roll the dice', { color: colorHex(e.p) }); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(30); }
      break;
    case 'produce': {
      const hexes = e.roll ? (board.byNumber[e.roll] || []).filter((i) => i !== game.burnt && (i !== game.robber || game.useRobber === false)) : [];
      const paying = hexes.filter((i) => HEXES[i].corners.some((v) => game.bldg[v]));
      if (paying.length) view.pulseHexes(paying);
      let delay = 150;
      for (const [pid, bag] of Object.entries(e.gains)) {
        for (const [res, n] of Object.entries(bag)) {
          const src = paying.find((i) => board.tiles[i].res === res && HEXES[i].corners.some((v) => game.bldg[v]?.p === pid));
          const from = src !== undefined ? view.hexScreen(src) : { x: innerWidth / 2, y: innerHeight / 2 };
          const to = pid === session.meId ? center($(`[data-res="${res}"]`)) : chip(pid);
          for (let k = 0; k < Math.min(n, 4); k++) { fly(RES_ICON[res], from, to, delay); delay += 90; }
        }
      }
      if (e.gains[session.meId]) setTimeout(() => play('gain'), 500);
      break;
    }
    case 'build':
      play(e.what === 'road' ? 'road' : e.what === 'city' ? 'city' : 'build');
      break;
    case 'buyDev':
      play('card');
      if (!mine) toast(`${tag(e.p)} bought a development card`);
      break;
    case 'playDev':
      play('card');
      flourish(R.DEV_INFO[e.card].name, `${nameOf(e.p)} played a card`, { img: `art/dev-${e.card}.webp`, color: colorHex(e.p) });
      break;
    case 'robber':
      play('robber');
      break;
    case 'steal': {
      play('card');
      const seen = mine || e.from === session.meId;
      fly(seen ? RES_ICON[e.res] : UI.cards, chip(e.from), chip(e.p));
      toast(`${tag(e.p)} took ${seen ? `<i class="ico">${RES_ICON[e.res]}</i>` : 'a card'} from ${tag(e.from)}`);
      break;
    }
    case 'mono': toast(`${tag(e.p)} took all the ${RES_NAME[e.res].toLowerCase()} (${e.count})`); break;
    case 'plenty': toast(`${tag(e.p)} took ${resChips(e.res)} from the bank`); break;
    case 'trade':
      play('trade');
      toast(`${tag(e.p)} gave ${resChips(e.give)} to ${tag(e.with)} for ${resChips(e.want)}`, { ms: 3600 });
      break;
    case 'bankTrade':
      play('trade');
      toast(`${tag(e.p)} traded ${resChips(e.give)} to the bank for ${resChips(e.want)}`);
      break;
    case 'declined': if (mine) toast('Nobody took your offer.'); break;
    case 'discard': toast(`${tag(e.p)} discarded ${e.count}`); break;
    case 'longest':
      play('win');
      flourish('Longest Road', `${nameOf(e.p)}: ${e.len} segments, 2 points`, { img: 'art/longest-road.png', color: colorHex(e.p), ms: 2200 });
      break;
    case 'army':
      play('win');
      flourish('Largest Army', `${nameOf(e.p)}: ${e.size} knights, 2 points`, { img: 'art/largest-army.png', color: colorHex(e.p), ms: 2200 });
      break;
    case 'event': flourish(R.EVENT_INFO[e.kind].name, R.EVENT_INFO[e.kind].blurb, { ms: 2200 }); break;
    case 'goal': toast(`${tag(e.p)} completed a secret goal`); break;
    case 'shortfall': toast(`The bank has run short of ${RES_NAME[e.res].toLowerCase()}`); break;
    case 'left': toast('A player left the game'); break;
    default: break;
  }
}

function center(node) {
  if (!node) return null;
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// ---------------------------------------------------------------- drawing the HUD
function highlights() {
  const g = session.game;
  let h = R.highlightsFor(g, session.meId);
  if (session.coach) h = T.trimHighlights(session.coach, h, g, session.meId);
  if (mode && g.phase === 'build' && !g.turn.freeRoads) {
    h = { hexes: [], edges: mode === 'road' ? h.edges : [], verts: mode === 'settlement' ? h.verts : [], cities: mode === 'city' ? h.cities : [] };
  }
  return h;
}

function render() {
  const g = session.game;
  if (!g) return;
  const p = me();
  renderPlayers();
  renderHand();
  renderActions();
  renderOffers();
  renderCoach();

  const h = highlights();
  if (pending && !h[{ vert: 'verts', edge: 'edges', city: 'cities', hex: 'hexes' }[pending.kind]]?.includes(pending.id)) pending = null;
  view.setHighlights(h, colorHex(session.meId), pending ? { ...pending, color: colorHex(session.meId) } : null);
  $('#confirm').hidden = !pending;
  if (pending) $('#confirm-label').textContent = { vert: 'Build a settlement here?', edge: 'Lay a road here?', city: 'Upgrade to a city?', hex: 'Send the robber here?' }[pending.kind];

  $('#prompt').innerHTML = promptText(g);
  $('#prompt').classList.toggle('mine', R.waitingOn(g, session.meId));

  // Things the game is waiting on you to choose.
  if (p && g.phase === 'discard' && g.pending.discard[session.meId]) { if (!sheetOpen('discard')) openDiscard(); } else closeSheet('discard');
  const choosing = myTurn() && (g.phase === 'steal' || g.phase === 'take');
  if (choosing) { if (!sheetOpen('steal')) openSteal(); } else closeSheet('steal');
  if (!myTurn() || g.phase !== 'build') closeSheet('trade');
  fitBoard();
}

function promptText(g) {
  const up = R.currentPid(g), mine = up === session.meId;
  const who = mine ? '' : `${esc(nameOf(up))} `;
  switch (g.phase) {
    case 'setup': {
      const what = g.setup.need === 's' ? 'a settlement' : 'a road';
      return mine ? `Place ${what}` : `${who}is placing ${what}`;
    }
    case 'roll': return mine ? 'Your turn: roll the dice' : `${who}is rolling`;
    case 'discard': return g.pending.discard[session.meId] ? 'Discard half your cards' : 'Waiting for discards';
    case 'robber': return mine ? 'Move the robber' : `${who}is moving the robber`;
    case 'steal': case 'take': return mine ? 'Choose who to rob' : `${who}is choosing a victim`;
    case 'build':
      if (g.turn.freeRoads) return mine ? `Place ${g.turn.freeRoads} free road${g.turn.freeRoads > 1 ? 's' : ''}` : `${who}is laying roads`;
      if (!mine) return `${who}is building`;
      return mode ? `Tap a glowing spot for your ${mode}` : 'Build, trade, or end your turn';
    case 'over': return `${mine ? 'You win' : `${esc(nameOf(up))} wins`}!`;
    default: return '';
  }
}

function renderPlayers() {
  const g = session.game, up = R.currentPid(g);
  $('#players').innerHTML = g.seats.map((pid) => {
    const p = g.players[pid];
    const vp = pid === session.meId ? R.totalVP(g, pid) : R.publicVP(g, pid);
    return `<button class="player${pid === up ? ' up' : ''}${pid === session.meId ? ' me' : ''}" data-player="${pid}" style="--c:${colorHex(pid)}">
      <span class="vp">${vp}</span>
      <span class="who">${session.roster[pid]?.face || ''} ${esc(nameOf(pid))}</span>
      <span class="stats">
        <span title="Resource cards">${UI.cards}${R.handSize(p)}</span>
        <span title="Development cards">${UI.dev}${R.devCount(p)}</span>
        <span title="Road length" class="${g.award.road === pid ? 'award' : ''}">${UI.road}${p.roadLen}</span>
        <span title="Knights" class="${g.award.army === pid ? 'award' : ''}">${UI.army}${p.knights}</span>
      </span></button>`;
  }).join('');
  $('#goal').textContent = `First to ${g.target}`;
}

function renderHand() {
  const g = session.game, p = me();
  if (!p) { $('#hand').innerHTML = '<p class="muted">You are watching this game.</p>'; return; }
  const cards = RESOURCES.map((r) => `<div class="card res${p.res[r] ? '' : ' none'}" data-res="${r}" title="${RES_NAME[r]}">
    <img src="art/${r}.jpg" alt=""><i class="ico">${RES_ICON[r]}</i><b>${p.res[r]}</b><small>${RES_NAME[r]}</small></div>`).join('');
  const dev = Object.keys(R.DEV_INFO).map((k) => {
    const n = (p.dev[k] || 0) + (p.devNew[k] || 0);
    if (!n) return '';
    const ready = myTurn() && !g.turn.playedDev && p.dev[k] > 0 && k !== 'vp' && (g.phase === 'build' || (g.phase === 'roll' && k === 'knight'));
    return `<button class="card dev${ready ? ' ready' : ''}" data-dev="${k}" title="${R.DEV_INFO[k].name}"><img src="art/dev-${k}.webp" alt="${R.DEV_INFO[k].name}">${n > 1 ? `<b>${n}</b>` : ''}</button>`;
  }).join('');
  $('#hand').innerHTML = `<div class="res-row">${cards}</div>${dev ? `<div class="dev-row">${dev}</div>` : ''}`;
}

const BUILDS = [['road', 'Road', UI.road], ['settlement', 'Village', UI.settlement], ['city', 'City', UI.city], ['dev', 'Card', UI.dev]];

function renderActions() {
  const g = session.game, p = me();
  const can = R.whatCanIBuild(g, session.meId);
  const building = myTurn() && g.phase === 'build';
  $('#builds').innerHTML = BUILDS.map(([key, label, icon]) => {
    const cost = Object.entries(R.COSTS[key]).flatMap(([r, n]) =>
      Array.from({ length: n }, (_, i) => `<i class="pip ${r}${(p?.res[r] || 0) > i ? ' have' : ''}"></i>`)).join('');
    return `<button class="build${mode === key ? ' on' : ''}${building && can[key] ? ' can' : ''}" data-build="${key}">
      ${icon}<span>${label}</span><span class="cost">${cost}</span></button>`;
  }).join('');

  const main = $('#main-action');
  let label = myTurn() || g.pending?.discard?.[session.meId] ? 'Your move' : 'Waiting', icon = '', act = '';
  if (myTurn() && g.phase === 'roll') { label = 'Roll'; icon = UI.dice; act = 'roll'; }
  else if (building && !g.turn.freeRoads) { label = 'End turn'; icon = UI.check; act = 'end'; }
  main.innerHTML = `${icon}<span>${label}</span>`;
  main.dataset.act = act;
  main.disabled = !act;
  $('#btn-trade').disabled = !(building && !g.turn.freeRoads);
  const target = session.coach && T.current(session.coach)?.target;
  main.classList.toggle('pulse', !!act && (act === 'roll' || target === act || (building && !can.road && !can.settlement && !can.city && !can.dev)));
}

function renderOffers() {
  const g = session.game;
  const box = $('#offers');
  const html = g.trades.map((t) => {
    const secs = Math.ceil(session.offerLeft(t.id) / 1000);
    if (t.from === session.meId) {
      const replies = g.seats.filter((s) => s !== t.from).map((s) => {
        const a = t.replies[s];
        return a === 'yes'
          ? `<button class="btn small primary" data-accept="${t.id}" data-with="${s}">Trade with ${esc(nameOf(s))}</button>`
          : `<span class="reply ${a || ''}" style="--c:${colorHex(s)}">${esc(nameOf(s))} ${a === 'no' ? '✗' : '…'}</span>`;
      }).join('');
      return `<div class="offer"><div class="deal">You give ${resChips(t.give)} for ${resChips(t.want)}<em data-left="${t.id}">${secs}s</em></div>
        <div class="row">${replies}<button class="btn small ghost" data-cancel="${t.id}">Withdraw</button></div></div>`;
    }
    if (t.replies[session.meId] || !me()) return '';
    // An offer you cannot pay for leaves you nothing to decide, so it is answered for you.
    if (!Object.entries(t.want).every(([r, n]) => me().res[r] >= n)) { declineForMe(t); return ''; }
    return `<div class="offer incoming"><div class="deal">${tag(t.from)} offers ${resChips(t.give)} for your ${resChips(t.want)}<em data-left="${t.id}">${secs}s</em></div>
      <div class="row"><button class="btn small ghost" data-reply="${t.id}" data-yes="">Decline</button>
      <button class="btn small primary" data-reply="${t.id}" data-yes="1">Accept</button></div></div>`;
  }).join('');
  if (box.dataset.html !== html.replace(/<em[^>]*>\d+s<\/em>/g, '')) {
    box.dataset.html = html.replace(/<em[^>]*>\d+s<\/em>/g, '');
    box.innerHTML = html;
  }
}

/** Say no on the player's behalf, once, and tell them what was on offer. */
function declineForMe(t) {
  const s = session;
  const key = `${s.game.seed}:${t.id}`;
  s.declined ||= new Set();
  if (s.declined.has(key)) return;
  s.declined.add(key);
  toast(`${esc(nameOf(t.from))} offered ${resChips(t.give)} for ${resChips(t.want)}. You can’t cover it.`, { ms: 3000 });
  // Not from inside the draw that found it.
  queueMicrotask(() => s.send({ type: 'replyTrade', id: t.id, yes: false }));
}

function renderCoach() {
  const box = $('#coach');
  const step = session.coach && T.current(session.coach);
  box.hidden = !step;
  if (!step) return;
  $('#coach-step').textContent = `Step ${session.coach.i + 1} of ${T.STEPS.length}`;
  $('#coach-title').textContent = step.title;
  $('#coach-text').textContent = T.stepText(step, session.game);
  $('#coach-next').hidden = !(step.kind === 'info' || step.kind === 'finish');
  $('#coach-next').textContent = step.kind === 'finish' ? 'Keep playing' : 'Next';
  $('#coach-skip').hidden = !step.stuck;
}

let fitted = '';
/** Tell the camera how much of the screen the panels cover, so the island sits clear. */
function fitBoard() {
  let insets;
  if (matchMedia('(orientation: landscape) and (max-height: 500px)').matches) {
    // A phone on its side: players down the left, controls down the right, island between.
    insets = { left: $('#hud-top').getBoundingClientRect().right + 6, right: innerWidth - $('#tray').getBoundingClientRect().left + 6, top: 18, bottom: 6 };
  } else {
    const wide = innerWidth > 1100;
    insets = {
      top: $('#hud-top').getBoundingClientRect().bottom + 34,
      bottom: innerHeight - $('#tray').getBoundingClientRect().top + (wide ? 0 : 44),
    };
  }
  const key = Object.entries(insets).map(([k, v]) => k + Math.round(v / 24)).join('|') + (innerWidth > 1100);
  if (key === fitted) return;
  fitted = key;
  view.setInsets(insets);
}

// ---------------------------------------------------------------- moves
async function send(move) {
  if (!session) return false;
  const res = await session.send(move);
  if (!res.ok) { toast(esc(res.error), { kind: 'warn' }); play('error'); }
  return res.ok;
}

function commit(choice) {
  const g = session.game;
  pending = null;
  const { kind, id } = choice;
  if (kind === 'hex') return send({ type: 'moveRobber', hex: id });
  if (g.phase === 'setup') return send(kind === 'vert' ? { type: 'setupSettlement', v: id } : { type: 'setupRoad', e: id });
  mode = null;
  if (kind === 'edge') return send({ type: 'build', what: 'road', e: id });
  return send({ type: 'build', what: kind === 'city' ? 'city' : 'settlement', v: id });
}

function tapBoard(hit) {
  if (document.body.dataset.screen !== 'game' || !session?.game) return;
  if (!hit) { if (pending) { pending = null; render(); } return; }
  if (!prefs.confirm || (pending && pending.kind === hit.kind && pending.id === hit.id)) { commit(hit); return; }
  pending = hit;
  play('tap');
  render();
}

function wireGame() {
  $('#confirm-yes').addEventListener('click', () => pending && commit(pending));
  $('#confirm-no').addEventListener('click', () => { pending = null; render(); });
  $('#main-action').addEventListener('click', (e) => {
    const act = e.currentTarget.dataset.act;
    if (act === 'roll') send({ type: 'roll' });
    if (act === 'end') { pending = null; mode = null; send({ type: 'endTurn' }); }
  });
  $('#builds').addEventListener('click', (e) => {
    const b = e.target.closest('[data-build]');
    if (!b || !session.game) return;
    const key = b.dataset.build, g = session.game;
    if (!myTurn() || g.phase !== 'build') { openHelp(); return; }
    if (!R.whatCanIBuild(g, session.meId)[key]) {
      const cost = Object.entries(R.COSTS[key]).map(([r, n]) => `${n} ${RES_NAME[r].toLowerCase()}`).join(', ');
      toast(R.canAfford(me(), R.COSTS[key]) ? 'There is nowhere to put that right now.' : `Needs ${cost}.`, { kind: 'warn' });
      return;
    }
    if (key === 'dev') { confirmSheet('Buy a development card?', 'Costs 1 sheep, 1 wheat and 1 ore.', 'Buy', () => send({ type: 'buyDev' })); return; }
    mode = mode === key ? null : key;
    pending = null;
    render();
  });
  $('#btn-trade').addEventListener('click', openTrade);
  $('#hand').addEventListener('click', (e) => {
    const d = e.target.closest('[data-dev]');
    if (!d) return;
    // Fanned cards leave only a sliver of each to touch, so show them all at full size.
    const [a, b] = $$('#hand [data-dev]');
    if (b && b.getBoundingClientRect().left < a.getBoundingClientRect().right - 4) openDevCards();
    else openDev(d.dataset.dev);
  });
  $('#offers').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.accept) send({ type: 'acceptTrade', id: Number(b.dataset.accept), with: b.dataset.with });
    if (b.dataset.cancel) send({ type: 'cancelTrade', id: Number(b.dataset.cancel) });
    if (b.dataset.reply) send({ type: 'replyTrade', id: Number(b.dataset.reply), yes: !!b.dataset.yes });
  });
  $('#coach-next').addEventListener('click', () => (T.current(session.coach).kind === 'finish' ? session.endCoach() : session.coachNext()));
  $('#coach-skip').addEventListener('click', () => session.coachNext());
  $('#coach-exit').addEventListener('click', goHome);
  $('#btn-menu').addEventListener('click', openMenu);
  $('#btn-log').addEventListener('click', openLog);
  $('#btn-help').addEventListener('click', openHelp);
  $('#btn-center').addEventListener('click', () => view.recenter());

  setInterval(() => {
    const t = $('#timer');
    const g = session?.game;
    const left = g && g.phase !== 'over' && session.deadline ? Math.max(0, Math.ceil((session.deadline - Date.now()) / 1000)) : null;
    t.hidden = left === null;
    if (left !== null) { t.textContent = left; t.classList.toggle('low', left <= 5); }
    for (const em of $$('[data-left]')) em.textContent = `${Math.ceil(session.offerLeft(Number(em.dataset.left)) / 1000)}s`;
  }, 250);
}

// ---------------------------------------------------------------- choosing cards
/** A row of five counters. `max(r)` limits each; calls `changed()` after a tap. */
function counters(node, bag, max, changed, note) {
  const draw = () => {
    node.innerHTML = RESOURCES.map((r) => `<div class="counter${bag[r] ? ' on' : ''}">
      <button type="button" data-add="${r}" ${(bag[r] || 0) >= max(r) ? 'disabled' : ''} aria-label="Add ${RES_NAME[r]}"><i class="ico">${RES_ICON[r]}</i><b>${bag[r] || 0}</b></button>
      <small>${note ? note(r) : RES_NAME[r]}</small>
      <button type="button" class="minus" data-sub="${r}" ${bag[r] ? '' : 'disabled'} aria-label="Remove ${RES_NAME[r]}">−</button></div>`).join('');
  };
  node.onclick = (e) => {
    const a = e.target.closest('[data-add]'), s = e.target.closest('[data-sub]');
    if (a) bag[a.dataset.add] = (bag[a.dataset.add] || 0) + 1;
    else if (s) bag[s.dataset.sub] -= 1;
    else return;
    changed();
  };
  draw();
  return draw;
}
const sum = (bag) => Object.values(bag).reduce((a, b) => a + b, 0);
const clean = (bag) => Object.fromEntries(Object.entries(bag).filter(([, n]) => n > 0));

function openTrade() {
  const give = {}, want = {};
  const g0 = session.game;
  const rate = (r) => R.tradeRate(session.game, boardOf(session.game), session.meId, r);
  const s = sheet('trade', {
    title: 'Trade',
    html: `<label class="field">You give</label><div class="counters" id="t-give"></div>
      <label class="field">You get</label><div class="counters" id="t-want"></div>
      <p class="muted small" id="t-note"></p>
      <div class="row"><button class="btn ghost grow" id="t-bank">Trade with bank</button><button class="btn primary grow" id="t-offer">Offer to players</button></div>`,
  });
  const note = $('#t-note', s.node), bank = $('#t-bank', s.node), offer = $('#t-offer', s.node);
  let drawGive, drawWant;
  const update = () => {
    drawGive?.(); drawWant?.();
    const g = clean(give), w = clean(want);
    const whole = Object.entries(g).every(([r, n]) => n % rate(r) === 0);
    const credits = Object.entries(g).reduce((n, [r, c]) => n + Math.floor(c / rate(r)), 0);
    const clash = Object.keys(w).some((r) => g[r]);
    bank.disabled = !(sum(g) && sum(w) && whole && !clash && credits === sum(w) && Object.entries(w).every(([r, n]) => session.game.bank[r] >= n));
    offer.disabled = !(sum(g) && sum(w) && !clash);
    note.textContent = !sum(g) && !sum(w) ? 'Tap cards to add them. The number under yours is the bank’s rate.'
      : clash ? 'You cannot give and get the same card.'
        : !bank.disabled ? 'The bank will take this.'
          : sum(g) && whole && credits !== sum(w) ? `The bank would give ${credits} card${credits === 1 ? '' : 's'} for that.` : 'Offer it to the table, or adjust for the bank.';
  };
  drawGive = counters($('#t-give', s.node), give, (r) => g0.players[session.meId].res[r], update, (r) => `${rate(r)}:1`);
  drawWant = counters($('#t-want', s.node), want, () => 9, update);
  update();
  bank.addEventListener('click', async () => { if (await send({ type: 'bankTrade', give: clean(give), want: clean(want) })) s.close(); });
  offer.addEventListener('click', async () => { if (await send({ type: 'offerTrade', give: clean(give), want: clean(want) })) s.close(); });
}

function openDiscard() {
  const owed = session.game.pending.discard[session.meId];
  const bag = {};
  const s = sheet('discard', {
    title: `Discard ${owed} cards`, dismiss: false,
    html: `<p class="muted">A seven was rolled and you are holding too many.</p><div class="counters" id="d-bag"></div><button class="btn primary big" id="d-go" disabled></button>`,
  });
  const go = $('#d-go', s.node);
  let draw;
  const update = () => { draw?.(); go.disabled = sum(bag) !== owed; go.textContent = `Discard ${sum(bag)} of ${owed}`; };
  draw = counters($('#d-bag', s.node), bag, (r) => (sum(bag) >= owed ? bag[r] || 0 : session.game.players[session.meId].res[r]), update, (r) => `have ${session.game.players[session.meId].res[r]}`);
  update();
  go.addEventListener('click', () => send({ type: 'discard', res: clean(bag) }));
}

function openSteal() {
  const g = session.game;
  const s = sheet('steal', {
    title: 'Who do you rob?', dismiss: false,
    html: g.pending.stealFrom.map((pid) => `<button class="btn ghost big" data-from="${pid}" style="border-color:${colorHex(pid)}">${tag(pid)} · ${R.handSize(g.players[pid])} cards</button>`).join(''),
  });
  s.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-from]');
    if (b) send({ type: session.game.phase === 'take' ? 'takeCard' : 'steal', from: b.dataset.from });
  });
}

function openDevCards() {
  const s = sheet('devcards', {
    title: 'Your development cards',
    html: `<div class="devpick">${$$('#hand [data-dev]').map((c) => `<button data-kind="${c.dataset.dev}">${c.outerHTML.replace(/^<button/, '<span').replace(/<\/button>$/, '</span>').replace('data-dev', 'data-shown')}<small>${R.DEV_INFO[c.dataset.dev].name}</small></button>`).join('')}</div>`,
  });
  s.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    s.close();
    openDev(b.dataset.kind);
  });
}

function openDev(kind) {
  const g = session.game, p = me(), info = R.DEV_INFO[kind];
  let why = '';
  if (kind === 'vp') why = 'Counts for you automatically. It stays secret until someone wins.';
  else if (!myTurn()) why = 'Wait for your turn.';
  else if (g.turn.playedDev) why = 'One development card per turn.';
  else if (!p.dev[kind]) why = 'Bought this turn. You can play it from your next turn.';
  else if (kind !== 'knight' && g.phase !== 'build') why = 'Roll the dice first.';
  else if (g.phase !== 'build' && g.phase !== 'roll') why = 'Finish the current step first.';
  const s = sheet('dev', {
    title: info.name,
    html: `<img class="dev-art" src="art/dev-${kind}.webp" alt=""><p>${esc(info.blurb)}</p>
      ${kind === 'vp' && p.vpCards.length ? `<p class="muted">Yours: ${p.vpCards.map(esc).join(', ')}</p>` : ''}
      <div id="dev-pick"></div>
      ${why ? `<p class="muted">${why}</p>` : '<button class="btn primary big" id="dev-go">Play card</button>'}`,
  });
  if (why) return;
  const go = $('#dev-go', s.node), pick = $('#dev-pick', s.node);
  const bag = {};
  let res = null;
  if (kind === 'plenty') {
    pick.className = 'counters';
    let draw;
    const update = () => { draw?.(); go.disabled = sum(bag) !== 2; };
    draw = counters(pick, bag, (r) => (sum(bag) >= 2 ? bag[r] || 0 : session.game.bank[r]), update);
    update();
  }
  if (kind === 'mono') {
    go.disabled = true;
    pick.className = 'counters';
    pick.innerHTML = RESOURCES.map((r) => `<div class="counter"><button type="button" data-r="${r}"><i class="ico">${RES_ICON[r]}</i></button><small>${RES_NAME[r]}</small></div>`).join('');
    pick.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      res = b.dataset.r;
      go.disabled = false;
      for (const c of pick.children) c.classList.toggle('on', c.contains(b));
    });
  }
  go.addEventListener('click', async () => {
    const move = { type: 'playDev', card: kind };
    if (kind === 'plenty') move.res = clean(bag);
    if (kind === 'mono') move.res = res;
    s.close();
    await send(move);
  });
}

// ---------------------------------------------------------------- panels
function openHelp() {
  const row = (name, key, text) => `<div class="cost-row"><div><b>${name}</b><small>${text}</small></div><div>${resChips(R.COSTS[key])}</div></div>`;
  sheet('help', {
    title: 'How to play',
    html: `<p>Roll the dice each turn. Every tile with that number pays the settlements and cities around it. Spend cards to build, and be first to the target score.</p>
      ${row('Road', 'road', 'Reach new places. 5 or more in a line can take Longest Road (2 points).')}
      ${row('Village', 'settlement', '1 point. Two corners apart from any other.')}
      ${row('City', 'city', 'Upgrade a village. 2 points and double cards.')}
      ${row('Development card', 'dev', 'Knights, bonuses and hidden points. 3 knights can take Largest Army (2 points).')}
      <p><b>Rolling 7:</b> anyone holding more than 7 cards discards half, then you move the robber and steal a card.</p>
      <p><b>Trading:</b> give the bank 4 of a kind for 1 of another, or 3 and 2 if you have built on a harbour. You can also offer deals to other players.</p>
      <p class="muted small">Drag to move the island and pinch or scroll to zoom.${view === views['3d'] ? ' Twist with two fingers, or right-drag, to turn it.' : ''}</p>`,
  });
}

function openLog() {
  const g = session.game;
  const line = (e) => {
    const w = e.p ? tag(e.p) : '';
    switch (e.t) {
      case 'roll': return `${w} rolled <b>${e.roll}</b>`;
      case 'produce': return Object.entries(e.gains).map(([pid, b]) => `${tag(pid)} +${resChips(b)}`).join(' &nbsp; ');
      case 'build': return `${w} built a ${e.what === 'settlement' ? 'village' : e.what}`;
      case 'buyDev': return `${w} bought a card`;
      case 'playDev': return `${w} played ${R.DEV_INFO[e.card].name}`;
      case 'steal': return `${w} robbed ${tag(e.from)}`;
      case 'trade': return `${w} traded ${resChips(e.give)} to ${tag(e.with)} for ${resChips(e.want)}`;
      case 'bankTrade': return `${w} traded ${resChips(e.give)} with the bank for ${resChips(e.want)}`;
      case 'discard': return `${w} discarded ${e.count}`;
      case 'longest': return `${w} took Longest Road`;
      case 'army': return `${w} took Largest Army`;
      case 'win': return `${w} won with ${e.vp} points`;
      case 'erupt': return 'The volcano erupted';
      case 'pirates': return 'Pirates raided the hoarders';
      default: return '';
    }
  };
  sheet('log', { title: 'What happened', html: `<div class="log">${g.log.map(line).filter(Boolean).reverse().map((l) => `<div>${l}</div>`).join('') || '<p class="muted">Nothing yet.</p>'}</div>` });
}

const settingsHtml = () => `<div class="toggles one">
  ${toggle('sound', 'Sound effects', 'Dice, building, cards', soundEnabled())}
  ${toggle('music', 'Music', 'The island theme', prefs.music)}
  ${toggle('confirm', 'Confirm placements', 'Tap a spot, then tick', prefs.confirm)}</div>`;

function wireSettings(root) {
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (!t || !['sound', 'music', 'confirm'].includes(t.dataset.toggle)) return;
    const key = t.dataset.toggle;
    const on = !(key === 'sound' ? soundEnabled() : prefs[key]);
    if (key === 'sound') setSound(on); else prefs[key] = on;
    t.classList.toggle('on', on);
    t.setAttribute('aria-checked', on);
    syncMusic();
  });
}

function openSettings() {
  const s = sheet('settings', { title: 'Settings', html: `${settingsHtml()}<p class="muted small">Version ${APP_VERSION}</p>` });
  wireSettings(s.body);
}

function openAppMenu() {
  const s = sheet('appmenu', {
    title: 'Menu',
    html: `<button class="btn ghost big" data-do="refresh">Refresh</button>
      <button class="btn ghost big" data-do="share">Share</button>
      <button class="btn ghost big" data-do="about">About</button>`,
  });
  s.node.addEventListener('click', (e) => {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (!act) return;
    if (act === 'refresh') { refreshApp(); return; }
    s.close();
    if (act === 'share') shareApp();
    else openAbout();
  });
}

/** Ask the server for every file this page is using, then start again. */
async function refreshApp(message = 'Refreshing…') {
  toast(message);
  const mine = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin));
  await Promise.allSettled([location.href, ...mine].map((u) => fetch(u, { cache: 'reload' })));
  location.reload();
}

async function shareApp() {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: 'HexColony Deluxe', text: 'Come and play HexColony with me.', url });
    else { await navigator.clipboard.writeText(url); toast('Link copied.'); }
  } catch { /* the share menu was closed */ }
}

function openAbout() {
  sheet('about', {
    title: 'About',
    html: `<div class="about"><img src="icons/deluxe-192.png" alt=""><b>HexColony Deluxe</b>
      <p class="muted">Version ${APP_VERSION}</p><p>Created by Bill Parsons</p></div>`,
  });
}

function openMenu() {
  const local = session.kind === 'local';
  if (local) session.setPaused(true);
  const s = sheet('menu', {
    title: local ? 'Paused' : `Room ${session.code}`,
    html: `${settingsHtml()}
      <button class="btn ghost big" data-do="help">How to play</button>
      <button class="btn ghost big" data-do="leave">${local ? 'Save and quit' : 'Leave game'}</button>
      <button class="btn primary big" data-close>Back to the island</button>`,
    onClose: () => { if (session?.kind === 'local') session.setPaused(false); },
  });
  wireSettings(s.body);
  s.body.addEventListener('click', (e) => {
    const d = e.target.closest('[data-do]')?.dataset.do;
    if (d === 'help') openHelp();
    if (d === 'leave') {
      if (local) goHome();
      else confirmSheet('Leave this game?', 'Your seat is given up and the others carry on.', 'Leave', leaveGame);
    }
  });
}

function openTrophies() {
  const p = profile(), l = level(p.xp);
  sheet('trophies', {
    title: 'Trophies', wide: true,
    html: `${rivalryHtml()}<p><b>Level ${l.n} · ${l.title}</b><br><span class="muted">${l.into} of ${l.need} XP to the next level · ${p.wins} wins in ${p.games} games</span></p>
      <div class="trophies">${ACHIEVEMENTS.map((a) => `<div class="trophy${p.ach[a.key] ? ' got' : ''}">${UI.crown}<div><b>${a.name}</b><small>${a.desc}</small></div><em>${a.xp} XP</em></div>`).join('')}</div>`,
  });
}

// ---------------------------------------------------------------- the end
function gameOver() {
  const g = session.game;
  const winner = g.winner;
  const won = winner === session.meId;
  const ranked = [...g.seats].sort((a, b) => (b === winner) - (a === winner) || R.totalVP(g, b) - R.totalVP(g, a));
  const rows = ranked.map((pid, i) => {
    const p = g.players[pid];
    const mine = Object.values(g.bldg).filter((b) => b.p === pid);
    const count = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : '');
    const parts = [
      count(mine.filter((b) => b.t === 's').length, 'village', 'villages'),
      count(mine.filter((b) => b.t === 'c').length, 'city', 'cities'),
      count(p.dev.vp + p.devNew.vp, 'point card', 'point cards'),
      g.award.road === pid && 'longest road', g.award.army === pid && 'largest army', p.goalDone && 'secret goal',
    ].filter(Boolean).join(' · ');
    return `<div class="rank${pid === winner ? ' first' : ''}" style="--c:${colorHex(pid)};--i:${i}"><span class="pos">${i + 1}</span>
      <div><b>${esc(nameOf(pid))}</b><small>${parts}</small></div><span class="vp">${R.totalVP(g, pid)}</span></div>`;
  }).join('');

  const counts = Array.from({ length: 11 }, (_, i) => g.rolls?.[i + 2] || 0);
  const max = Math.max(1, ...counts);
  const chart = `<div class="histo">${counts.map((n, i) => `<div><i style="height:${(n / max) * 100}%" title="${n}"></i><small>${i + 2}</small></div>`).join('')}</div>`;

  let career = '';
  const key = `${g.seed}|${g.seq}`;
  if (me() && !session.options?.tutorial && localStorage.getItem('hexdeluxe_counted') !== key) {
    localStorage.setItem('hexdeluxe_counted', key);
    const mine = Object.values(g.bldg).filter((b) => b.p === session.meId);
    const others = g.seats.filter((s) => s !== session.meId);
    const out = recordGame({
      won, margin: R.totalVP(g, session.meId) - Math.max(...others.map((s) => R.totalVP(g, s))),
      mine: session.stats.turns || Math.ceil(g.turn.num / g.seats.length),
      tally: g.tally?.[session.meId] || {}, cities: mine.filter((b) => b.t === 'c').length,
      longRoad: g.award.road === session.meId, largestArmy: g.award.army === session.meId,
      luck: null, solo: session.kind === 'local', botLevel: session.options?.level, now: Date.now(), challenge: null,
    });
    const l = level(out.profile.xp), before = level(out.before.xp);
    career = `<div class="career"><div class="row between"><b>Level ${l.n} · ${l.title}</b><b class="gold">+${out.xp} XP</b></div>
      <div class="bar"><i style="width:${l.pct}%"></i></div>
      ${l.n > before.n ? '<p class="gold">Level up!</p>' : ''}
      ${out.newAch.map((a) => `<div class="trophy got">${UI.crown}<div><b>${a.name}</b><small>${a.desc}</small></div></div>`).join('')}</div>`;
  }

  if (won) { confetti(); play('win'); } else play('lose');
  const s = sheet('over', {
    title: won ? 'Victory!' : `${nameOf(winner)} wins`, wide: true,
    html: `<div class="ranks">${rows}</div>${settle(g)}${storyHtml(g)}${career}<label class="field">The dice this game</label>${chart}
      <div class="row"><button class="btn ghost grow" data-do="look">See the island</button><button class="btn ghost grow" data-do="home">Main menu</button></div>
      <button class="btn primary big" data-do="again">Play again</button>`,
  });
  s.body.addEventListener('click', (e) => {
    const d = e.target.closest('[data-do]')?.dataset.do;
    if (!d) return;
    if (d === 'replay') { s.close(); replay(gameOver); return; }
    if (d === 'look') { s.close(); $('#main-action').disabled = false; $('#main-action').dataset.act = 'results'; $('#main-action').innerHTML = `${UI.crown}<span>Results</span>`; return; }
    if (d === 'home') { if (session.kind === 'online') leaveGame(); else goHome(); return; }
    if (session.kind === 'online') {
      if (session.isHost) { s.close(); session.toLobby(); } else toast('Waiting for the host to start another.');
    } else {
      const o = session.options;
      s.close();
      startSession(new LocalSession({ ...o, saved: undefined }));
    }
  });
}

// ================================================================ start
async function init() {
  $('#name').value = prefs.name;
  $('#name').addEventListener('input', () => { prefs.name = $('#name').value.trim(); });
  $('#version-tag').textContent = `v${APP_VERSION}`;
  for (const n of $$('[data-ui]')) n.insertAdjacentHTML('afterbegin', UI[n.dataset.ui]);

  $('#btn-solo').addEventListener('click', openSolo);
  $('#btn-friends').addEventListener('click', openFriends);
  $('#btn-learn').addEventListener('click', () => startSession(new LocalSession({ tutorial: true, name: playerName(), color: prefs.color })));
  $('#btn-howto').addEventListener('click', openHelp);
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-appmenu').addEventListener('click', openAppMenu);
  $('#btn-trophies').addEventListener('click', openTrophies);
  $('#btn-resume').addEventListener('click', () => {
    const saved = LocalSession.saved();
    if (saved) startSession(new LocalSession({ saved }));
  });
  $('#btn-rejoin').addEventListener('click', (e) => {
    const code = localStorage.getItem('hexdeluxe_room');
    online(e.currentTarget, () => OnlineSession.join(code, playerName(), prefs.color)).then(() => {
      if (!session) { localStorage.removeItem('hexdeluxe_room'); renderHome(); }
    });
  });
  $('#main-action').addEventListener('click', (e) => { if (e.currentTarget.dataset.act === 'results') gameOver(); });

  wireGame();
  wireLobby();
  initFeatures({
    session: () => session, view: () => view, start: startSession, setup: openSetup, name: playerName, color: () => prefs.color,
    colorHex, nameOf, restyle: () => { for (const v of Object.values(views)) v.restyle(); attract(); },
  });
  await useView(prefs.board);
  $('#board-style').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (b) chooseBoard(b.dataset.v);
  });
  startAudio();
  addEventListener('resize', () => { fitted = ''; if (session?.game) fitBoard(); else show(document.body.dataset.screen); });

  goHome();
  const invite = new URLSearchParams(location.search).get('room');
  if (invite) { openFriends(); $('#join-code').value = invite.toUpperCase().slice(0, 5); }
  setTimeout(() => document.body.classList.add('ready'), 120);

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register(`sw.js?v=${APP_VERSION}`);
  // Look for a newer build now, every minute, and whenever the app comes back to the front.
  updateIfStale();
  setInterval(updateIfStale, 60_000);
  addEventListener('visibilitychange', () => { if (!document.hidden) updateIfStale(); });
  resumeAfterUpdate();
}

/** Load a newer build if there is one. A game in progress is picked up again afterwards. */
async function updateIfStale() {
  try {
    const text = await (await fetch('version.js', { cache: 'no-store' })).text();
    const live = text.match(/APP_VERSION = '([^']+)'/)?.[1];
    if (!live || live === APP_VERSION || document.hidden) return;
    // Wait for the next check rather than pull a panel away, lose what is being typed,
    // or drop the tutorial's place (it is not saved).
    if (session?.coach || $('[data-sheet]') || document.activeElement?.matches('input')) return;
    // If a build does not take (a slow mirror), try again later instead of looping.
    const last = JSON.parse(sessionStorage.getItem('hexdeluxe_updated') || 'null');
    if (last?.v === live && Date.now() - last.at < 5 * 60_000) return;
    sessionStorage.setItem('hexdeluxe_updated', JSON.stringify({ v: live, at: Date.now() }));
    if (session) sessionStorage.setItem('hexdeluxe_resume', session.kind);
    await refreshApp('Updating to the new version…');
  } catch { /* offline */ }
}

function resumeAfterUpdate() {
  const kind = sessionStorage.getItem('hexdeluxe_resume');
  if (!kind) return;
  sessionStorage.removeItem('hexdeluxe_resume');
  const button = $(kind === 'local' ? '#btn-resume' : '#btn-rejoin');
  if (!button.hidden) button.click();
}

init();
