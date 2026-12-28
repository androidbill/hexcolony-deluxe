// A game in progress, wherever it lives. Both kinds expose the same surface to the screen:
//   game, roster, meId, send(move), destroy(), and the callbacks onUpdate / onError.
// LocalSession runs on this device against bots; OnlineSession mirrors a Firestore room.

import * as R from '../rules.js';
import { makeBoard } from '../board.js';
import { botMove, makeBots } from '../bot.js';
import * as T from '../tutorial.js';
import { makeRivals, CHAPTERS, SAYINGS } from './content.js';
import { firebaseConfig } from '../firebase-config.js';

export const SAVE_KEY = 'hexdeluxe_save';
const OFFER_MS = 20000;
const PACE = { roll: 900, endTurn: 700, build: 1000, setupSettlement: 900, setupRoad: 700, moveRobber: 1200, discard: 600, replyTrade: 1100, offerTrade: 900, playDev: 1200, buyDev: 900 };

export const boardOf = (g) => makeBoard(g.seed, g.mode, g.layout);

/** A repeatable random source from any text: the daily island uses the date. */
export function seeded(text) {
  let a = 2166136261;
  for (const ch of String(text)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const newId = () => `p${Math.random().toString(36).slice(2, 10)}`;

/** Which bot, if any, the game is waiting on. */
function botActor(g, roster) {
  const bots = g.seats.filter((s) => roster[s]?.bot);
  if (g.phase === 'over') return null;
  if (g.phase === 'discard') return bots.find((s) => g.pending.discard[s]) || null;
  for (const t of g.trades) {
    const asked = bots.find((s) => s !== t.from && !t.replies[s]);
    if (asked) return asked;
  }
  const up = R.currentPid(g);
  return roster[up]?.bot ? up : null;
}

class Session {
  constructor() {
    this.game = null;
    this.roster = {};
    this.meId = null;
    this.onUpdate = () => {};
    this.onError = () => {};
    this.onChat = () => {};
    this.busy = () => false;        // the screen is still animating: bots wait
    this.deadline = 0;              // turn clock, epoch ms; 0 = untimed
    this.clockKey = '';
    this.allow = 0;
    this.offerSeen = new Map();
    this.ticker = setInterval(() => this.tick(), 250);
    this.botTimer = null;
    this.dead = false;
  }

  /** The turn clock is measured on this device from the moment each step appeared. */
  trackClock() {
    const g = this.game;
    if (!g) return;
    const key = [g.turn.num, g.phase, g.turn.seat, g.setup?.at, g.setup?.need].join('|');
    const allow = g.turn.allowMs || 0;
    if (key !== this.clockKey) {
      this.clockKey = key;
      this.allow = allow;
      this.deadline = allow ? Date.now() + allow : 0;
    } else if (allow !== this.allow) {
      this.deadline = allow ? this.deadline + (allow - this.allow) : 0;
      this.allow = allow;
    }
    const live = new Set(g.trades.map((t) => t.id));
    for (const id of live) if (!this.offerSeen.has(id)) this.offerSeen.set(id, Date.now());
    for (const id of [...this.offerSeen.keys()]) if (!live.has(id)) this.offerSeen.delete(id);
  }

  offerLeft(id) { return Math.max(0, OFFER_MS - (Date.now() - (this.offerSeen.get(id) || Date.now()))); }

  tick() {}

  driveBots(delay) {
    clearTimeout(this.botTimer);
    if (this.dead || !this.game || !this.runsBots()) return;
    const pid = botActor(this.game, this.roster);
    if (!pid) return;
    this.botTimer = setTimeout(() => this.botStep(), delay ?? 800);
  }

  async botStep() {
    if (this.dead || this.busy() || this.paused) { this.botTimer = setTimeout(() => this.botStep(), 300); return; }
    const g = this.game;
    const pid = botActor(g, this.roster);
    if (!pid) return;
    const humans = new Set(g.seats.filter((s) => !this.roster[s]?.bot));
    let move = null;
    try { move = botMove(g, boardOf(g), pid, this.roster[pid].level, Math.random, humans); }
    catch (e) { console.error('bot failed', e); }
    // A bot waiting on a person's reply has nothing to do yet.
    if (!move) { this.botTimer = setTimeout(() => this.botStep(), 1000); return; }
    const res = await this.apply(pid, move, { bot: true });
    if (!res.ok) {
      console.warn('bot move refused', move, res.error);
      await this.apply(pid, { type: 'timeout' }, { bot: true });
    }
  }

  send(move) { return this.apply(this.meId, move); }

  destroy() {
    this.dead = true;
    clearInterval(this.ticker);
    clearTimeout(this.botTimer);
  }
}

// ---------------------------------------------------------------- on this device
export class LocalSession extends Session {
  /** options: { name, color, bots, level, settings } or { saved } or { tutorial: true, name, color } */
  constructor(options) {
    super();
    this.kind = 'local';
    this.options = options;
    this.meId = 'me';
    if (options.saved) {
      const s = options.saved;
      this.game = s.game; this.roster = s.roster; this.options = s.options; this.story = s.story;
      boardOf(this.game);
    } else {
      const color = options.color ?? 0;
      const tutorial = !!options.tutorial;
      const chapter = CHAPTERS[options.chapter];
      const rng = options.daily ? seeded(options.daily) : Math.random;
      let bots;
      if (tutorial) bots = makeBots(1, 'easy', color, [options.name]).map((b) => ({ ...b, color: b.colorIdx }));
      else if (chapter) bots = makeRivals(options.custom?.bots ?? chapter.rivals.length, options.custom?.level ?? chapter.difficulty, color, { wanted: chapter.rivals });
      else if (options.daily) bots = makeRivals(options.custom?.bots ?? 3, options.custom?.level ?? 'medium', color, { rng });
      else bots = makeRivals(options.bots, options.level, color, { rng });
      this.roster = { me: { name: options.name, color, bot: false } };
      for (const { id, ...b } of bots) this.roster[id] = b;
      const ids = ['me', ...bots.map((b) => b.id)];
      if (!tutorial) {
        // A random starting seat, keeping the table order around it.
        const k = Math.floor(rng() * ids.length);
        ids.push(...ids.splice(0, k));
      }
      const base = { layout: 'classic', boardMode: 'random', targetVP: 10, turnSeconds: 0, useRobber: true, discardLimit: 7 };
      let settings = options.settings;
      if (tutorial) settings = { ...T.TUTORIAL_SETTINGS, seed: T.TUTORIAL_SEED };
      else if (chapter) settings = { ...base, ...chapter.settings, ...options.custom?.settings };
      else if (options.daily) settings = { ...base, ...options.custom?.settings, seed: Math.floor(seeded(`island ${options.daily}`)() * 1e9) };
      // Kept, so "Play again" can repeat a campaign chapter or the daily island too.
      this.options = { ...options, settings };
      this.game = R.newGame(ids, settings, rng);
    }
    this.coach = options.tutorial && !options.saved ? T.newRun() : null;
    this.stats = options.saved?.stats || { turns: 0 };
    this.lastTurnNum = -1;
  }

  start() { this.changed(); }
  runsBots() { return true; }

  /** Against the computer there is no clock unless one was asked for, not even while placing. */
  trackClock() {
    super.trackClock();
    if (!this.game.turnSeconds) this.deadline = 0;
  }

  changed() {
    if (this.coach) {
      for (const effect of T.advance(this.coach, this.game, this.meId)) if (effect === 'grant') this.grant();
    }
    this.trackClock();
    this.save();
    this.onUpdate(this.game);
    this.driveBots(this.pace);
  }

  grant() {
    for (const [r, n] of Object.entries(T.STARTER_PACK)) {
      this.game.players.me.res[r] += n;
      this.game.bank[r] -= n;
    }
  }

  say(code) { if (SAYINGS[code]) this.onChat(this.meId, SAYINGS[code]); }

  coachNext() { T.next(this.coach); this.changed(); }
  endCoach() { this.coach = null; this.changed(); }

  async apply(pid, move, { bot = false } = {}) {
    let rng = Math.random;
    // Everyone gets the same dice on the same turn of the daily island.
    if (this.options.daily) rng = seeded(`${this.options.daily}|${this.game.turn.num}|${move.type}`);
    if (this.coach && pid === this.meId) {
      const why = T.refusal(this.coach, move);
      if (why) return { ok: false, error: why };
      if (move.type === 'roll') {
        const total = T.forcedRoll(this.coach, this.game, pid, boardOf(this.game), (await import('../board.js')).VERTS);
        if (total) rng = T.diceRng(total);
      }
    }
    const res = R.applyMove(this.game, pid, move, rng);
    if (!res.ok) return res;
    this.game = res.game;
    if (move.type === 'endTurn' && pid === this.meId) this.stats.turns += 1;
    this.pace = bot ? PACE[move.type] || 700 : 700;
    this.changed();
    return res;
  }

  tick() {
    const g = this.game;
    if (!g || g.phase === 'over' || this.paused) return;
    if (this.deadline && Date.now() > this.deadline && !this.busy()) {
      this.deadline = 0;
      this.apply(this.meId, { type: 'timeout' }, { bot: true });
      return;
    }
    for (const t of g.trades) {
      if (this.offerLeft(t.id) === 0) { this.apply(this.meId, { type: 'expireTrade', id: t.id }); return; }
    }
  }

  setPaused(p) {
    if (p && !this.paused) this.pausedAt = Date.now();
    else if (!p && this.paused) {
      const gap = Date.now() - this.pausedAt;
      if (this.deadline) this.deadline += gap;
      for (const [id, at] of this.offerSeen) this.offerSeen.set(id, at + gap);
    }
    this.paused = p;
  }

  save() {
    if (this.options.tutorial) return;
    if (this.game.phase === 'over') { localStorage.removeItem(SAVE_KEY); return; }
    localStorage.setItem(SAVE_KEY, JSON.stringify({ game: this.game, roster: this.roster, options: this.options, stats: this.stats, story: this.story }));
  }

  static saved() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      return s?.game?.seats && s.roster ? s : null;
    } catch { return null; }
  }
}

// ---------------------------------------------------------------- online rooms
let fbPromise = null;
function firebase() {
  fbPromise ||= (async () => {
    const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
    const [app, fs] = await Promise.all([import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-firestore.js`)]);
    const db = fs.initializeFirestore(app.initializeApp(firebaseConfig), { experimentalAutoDetectLongPolling: true });
    return { fs, db };
  })().catch((e) => { fbPromise = null; throw e; });
  return fbPromise;
}

// Deluxe rooms share the original game's database, so they live under ids the original
// never asks for. The security rules already allow ids that start with "D".
const roomId = (code) => `DX-${code}`;
const LETTERS = 'BCDFGHJKLMNPRSTVWXZ';
const randomCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
const RANDOM_MOVES = new Set(['roll', 'steal', 'takeCard', 'moveRobber', 'buyDev', 'playDev', 'timeout', 'discard']);

export function myOnlineId() {
  let id = localStorage.getItem('hexdeluxe_pid');
  if (!id) { id = newId(); localStorage.setItem('hexdeluxe_pid', id); }
  return id;
}

const freeColor = (players, want) => {
  const taken = new Set(Object.values(players).map((p) => p.color));
  if (want !== undefined && !taken.has(want)) return want;
  return [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !taken.has(c));
};

export class OnlineSession extends Session {
  constructor(code) {
    super();
    this.kind = 'online';
    this.code = code;
    this.meId = myOnlineId();
    this.room = null;
    this.onLobby = () => {};
    this.onGone = () => {};
    this.stats = { turns: 0 };
  }

  static async create(name, color, settings) {
    const { fs, db } = await firebase();
    const me = myOnlineId();
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomCode();
      const ref = fs.doc(db, 'rooms', roomId(code));
      const made = await fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const old = snap.data();
        if (snap.exists() && Date.now() - (old.at || 0) < 6 * 3600e3) return false;
        tx.set(ref, { code: roomId(code), state: 'lobby', host: me, at: Date.now(), settings, game: '', players: { [me]: { name, color, bot: false, joined: Date.now() } } });
        return true;
      });
      if (made) return OnlineSession.open(code);
    }
    throw new Error('Could not find a free room code. Try again.');
  }

  static async join(code, name, color) {
    const { fs, db } = await firebase();
    const me = myOnlineId();
    const ref = fs.doc(db, 'rooms', roomId(code));
    await fs.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error(`No room called ${code}.`);
      const room = snap.data();
      if (room.players[me]) return;                                  // coming back
      if (room.state !== 'lobby') throw new Error('That game has already started.');
      if (Object.keys(room.players).length >= R.MAX_PLAYERS) throw new Error('That room is full.');
      const players = { ...room.players, [me]: { name, color: freeColor(room.players, color), bot: false, joined: Date.now() } };
      tx.update(ref, { players, at: Date.now() });
    });
    return OnlineSession.open(code);
  }

  static async open(code) {
    const { fs, db } = await firebase();
    const s = new OnlineSession(code);
    s.fs = fs; s.db = db;
    s.ref = fs.doc(db, 'rooms', roomId(code));
    return s;
  }

  start() {
    localStorage.setItem('hexdeluxe_room', this.code);
    this.unsub = this.fs.onSnapshot(this.ref, (snap) => this.receive(snap), (e) => this.onError(`Connection problem: ${e.message}`));
    this.wake = () => {
      if (document.visibilityState === 'visible') this.fs.getDocFromServer(this.ref).then((s) => this.receive(s)).catch(() => {});
    };
    document.addEventListener('visibilitychange', this.wake);
  }

  get isHost() { return this.room?.host === this.meId; }
  runsBots() { return this.isHost; }

  receive(snap) {
    if (this.dead) return;
    const room = snap.data();
    if (!room || !room.players[this.meId]) { this.onGone(room ? 'You were removed from the room.' : 'The room has closed.'); return; }
    this.room = room;
    this.roster = room.players;
    this.hear(room.chat || {});
    if (room.state === 'lobby' || !room.game) {
      this.game = null;
      clearTimeout(this.botTimer);
      this.onLobby(room);
      return;
    }
    if (this.game && room.game === this.lastRaw) return;      // somebody only said something
    this.lastRaw = room.game;
    const game = JSON.parse(room.game);
    // A snapshot older than what was already drawn optimistically is skipped.
    if (this.game && this.game.seed === game.seed && game.seq < this.game.seq && this.pending) return;
    this.game = game;
    boardOf(game);
    this.changed();
  }

  changed() {
    this.trackClock();
    this.onUpdate(this.game);
    this.driveBots(900);
  }

  /** What others said arrives on the room; only new lines are passed on. */
  hear(chat) {
    const first = !this.heard;
    this.heard ||= {};
    for (const [pid, m] of Object.entries(chat)) {
      if (this.heard[pid] === m.at) continue;
      this.heard[pid] = m.at;
      if (!first && pid !== this.meId && SAYINGS[m.c]) this.onChat(pid, SAYINGS[m.c]);
    }
  }

  say(code) {
    if (!SAYINGS[code] || Date.now() - (this.saidAt || 0) < 1500) return;
    this.saidAt = Date.now();
    this.onChat(this.meId, SAYINGS[code]);
    this.edit((r) => ({ chat: { ...r.chat, [this.meId]: { c: code, at: this.saidAt } } }));
  }

  async apply(pid, move) {
    const before = this.game;
    if (!RANDOM_MOVES.has(move.type)) {
      const guess = R.applyMove(before, pid, move);
      if (!guess.ok) return guess;
      this.game = guess.game;
      this.changed();
    }
    this.pending = (this.pending || 0) + 1;
    try {
      const res = await this.fs.runTransaction(this.db, async (tx) => {
        const room = (await tx.get(this.ref)).data();
        const out = R.applyMove(JSON.parse(room.game), pid, move);
        if (out.ok) tx.update(this.ref, { game: JSON.stringify(out.game), at: Date.now() });
        return out;
      });
      this.pending -= 1;
      if (res.ok) {
        if (move.type === 'endTurn' && pid === this.meId) this.stats.turns += 1;
        if (!this.pending && res.game.seq >= (this.game?.seq || 0)) { this.game = res.game; this.changed(); }
      } else if (!RANDOM_MOVES.has(move.type)) this.resync();
      return res;
    } catch (e) {
      this.pending -= 1;
      this.resync();
      return { ok: false, error: 'That did not go through. Check your connection.' };
    }
  }

  async resync() {
    try { const s = await this.fs.getDocFromServer(this.ref); this.game = null; this.lastRaw = null; this.receive(s); } catch { /* the listener will catch up */ }
  }

  tick() {
    const g = this.game;
    if (!g || g.phase === 'over' || this.pending) return;
    // The host acts first; everyone else is the backstop for a host who is asleep.
    const grace = this.isHost ? 500 : 4000;
    if (this.deadline && Date.now() > this.deadline + grace) {
      this.deadline = 0;
      this.apply(this.meId, { type: 'timeout' });
      return;
    }
    for (const t of g.trades) {
      if (this.offerLeft(t.id) === 0 && (this.isHost || t.from === this.meId)) {
        this.offerSeen.set(t.id, Date.now());
        this.apply(this.meId, { type: 'expireTrade', id: t.id });
        return;
      }
    }
  }

  // ---- lobby
  edit(fn) {
    return this.fs.runTransaction(this.db, async (tx) => {
      const room = (await tx.get(this.ref)).data();
      const patch = fn(room);
      if (patch) tx.update(this.ref, { ...patch, at: Date.now() });
    }).catch((e) => this.onError(e.message));
  }
  setSettings(settings) { return this.edit((r) => (r.host === this.meId ? { settings } : null)); }
  setColor(color) {
    return this.edit((r) => (Object.entries(r.players).some(([id, p]) => id !== this.meId && p.color === color)
      ? null : { players: { ...r.players, [this.meId]: { ...r.players[this.meId], color } } }));
  }
  addBot(level) {
    return this.edit((r) => {
      if (Object.keys(r.players).length >= R.MAX_PLAYERS) return null;
      const color = freeColor(r.players);
      const [bot] = makeRivals(1, level, -1, { avoidNames: Object.values(r.players).map((p) => p.name) });
      if (!bot) return null;
      const { id, ...rest } = bot;
      return { players: { ...r.players, [`bot_${newId()}`]: { ...rest, color, joined: Date.now() } } };
    });
  }
  remove(pid) {
    return this.edit((r) => { const players = { ...r.players }; delete players[pid]; return { players }; });
  }
  begin() {
    return this.edit((r) => {
      const seats = Object.keys(r.players).sort((a, b) => r.players[a].joined - r.players[b].joined);
      const problem = R.seatingProblem(seats);
      if (problem) throw new Error(problem);
      const k = Math.floor(Math.random() * seats.length);
      seats.push(...seats.splice(0, k));
      const settings = { ...r.settings };
      if (seats.length > 4 && settings.layout === 'classic') settings.layout = 'expansion';
      return { state: 'playing', game: JSON.stringify(R.newGame(seats, settings)) };
    });
  }
  toLobby() { return this.edit(() => ({ state: 'lobby', game: '' })); }

  async leave() {
    localStorage.removeItem('hexdeluxe_room');
    const playing = this.game && this.game.phase !== 'over' && this.game.seats.includes(this.meId);
    this.unsub?.();
    this.unsub = null;
    try {
      if (playing) await this.apply(this.meId, { type: 'dropPlayer', who: this.meId });
      await this.fs.runTransaction(this.db, async (tx) => {
        const snap = await tx.get(this.ref);
        if (!snap.exists()) return;
        const room = snap.data();
        const players = { ...room.players };
        delete players[this.meId];
        const humans = Object.keys(players).filter((id) => !players[id].bot);
        if (!humans.length) tx.delete(this.ref);
        else tx.update(this.ref, { players, host: room.host === this.meId ? humans[0] : room.host, at: Date.now() });
      });
    } catch { /* leaving must never trap anyone in a room */ }
  }

  destroy() {
    super.destroy();
    this.unsub?.();
    if (this.wake) document.removeEventListener('visibilitychange', this.wake);
  }
}
