// The board: sea, painted tiles, pieces, camera, dice and tap handling, on a 2D canvas.
// It draws whatever game state it is given and reports taps; it knows no rules.
// World units match board.js: a hex has a circumradius of 1.

import { HEXES, VERTS, EDGES, edgeOutward, pips, isRed } from '../board.js';
import { RES_ICON, RES_COLOR } from './icons.js';
import { look } from './content.js';
import { longestTrail, runWindow, drawArmyColours, SWEEP_SECONDS, FADE_SECONDS, HOIST_SECONDS } from './awards.js';

const TAU = Math.PI * 2;
const SQ3 = Math.sqrt(3);
const SPRITE = 190;                       // pixels per world unit in cached tile art
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const backOut = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

const ART = { forest: 'wood', hills: 'brick', pasture: 'sheep', fields: 'wheat', mountains: 'ore', desert: 'desert' };
const FALLBACK = { forest: '#2f6b35', hills: '#b9603a', pasture: '#86b944', fields: '#dca93a', mountains: '#727b89', desert: '#d9b871' };

function loadImage(src) {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}

const artImages = {};
const iconImages = {};
const artReady = Promise.all([
  ...Object.entries(ART).map(async ([t, f]) => { artImages[t] = await loadImage(`art/${f}.jpg`); }),
  ...Object.entries(RES_ICON).map(async ([k, s]) => {
    iconImages[k] = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.replace('<svg ', '<svg width="128" height="128" '))}`);
  }),
]);

/** A pointy-top hexagon path, matching the corner layout in board.js. */
function hexPath(c, x, y, r) {
  c.moveTo(x, y - r);
  c.lineTo(x + (SQ3 / 2) * r, y - r / 2);
  c.lineTo(x + (SQ3 / 2) * r, y + r / 2);
  c.lineTo(x, y + r);
  c.lineTo(x - (SQ3 / 2) * r, y + r / 2);
  c.lineTo(x - (SQ3 / 2) * r, y - r / 2);
  c.closePath();
}

function sprite(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  draw(c.getContext('2d'), c.width, c.height);
  return c;
}

// ---------------------------------------------------------------- cached art
const tileCache = new Map();
function tileSprite(terrain) {
  let s = tileCache.get(terrain);
  if (s) return s;
  const R = SPRITE;
  s = sprite(SQ3 * R, 2 * R, (c, w, h) => {
    const cx = w / 2, cy = h / 2;
    c.save();
    c.beginPath(); hexPath(c, cx, cy, R * 0.965); c.clip();
    const img = artImages[terrain];
    if (img) c.drawImage(img, 0, 0, w, h);
    else if (terrain === 'unknown') {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#d5e3ee'); g.addColorStop(1, '#8fa7bd');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      for (const [dx, dy, r] of [[-0.35, -0.25, 0.3], [0.3, -0.35, 0.26], [0.05, 0, 0.42], [-0.4, 0.3, 0.28], [0.42, 0.22, 0.3], [0, 0.5, 0.26]]) {
        const x = cx + dx * R, y = cy + dy * R;
        const cloud = c.createRadialGradient(x, y - r * R * 0.4, 0, x, y, r * R);
        cloud.addColorStop(0, 'rgba(255,255,255,0.98)'); cloud.addColorStop(1, 'rgba(232,241,250,0.55)');
        c.fillStyle = cloud; c.beginPath(); c.arc(x, y, r * R, 0, TAU); c.fill();
      }
      c.fillStyle = 'rgba(70,96,122,0.75)';
      c.font = `800 ${R * 0.55}px Georgia, serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('?', cx, cy);
    } else { c.fillStyle = FALLBACK[terrain] || '#888'; c.fillRect(0, 0, w, h); }
    // Light from the top left, so each tile reads as a raised piece.
    const sheen = c.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, 'rgba(255,250,225,0.16)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(10,20,40,0.24)');
    c.fillStyle = sheen; c.fillRect(0, 0, w, h);
    if (look.theme.tint && terrain !== 'unknown') { c.fillStyle = look.theme.tint; c.fillRect(0, 0, w, h); }
    c.restore();
    c.lineJoin = 'round';
    c.beginPath(); hexPath(c, cx, cy, R * 0.95);
    c.strokeStyle = 'rgba(43,28,12,0.55)'; c.lineWidth = R * 0.03; c.stroke();
    c.beginPath(); hexPath(c, cx, cy, R * 0.97);
    c.strokeStyle = 'rgba(255,238,195,0.9)'; c.lineWidth = R * 0.022; c.stroke();
  });
  tileCache.set(terrain, s);
  return s;
}

const tokenCache = new Map();
function tokenSprite(num) {
  let s = tokenCache.get(num);
  if (s) return s;
  s = sprite(200, 210, (c) => {
    c.fillStyle = 'rgba(10,14,24,0.4)';
    c.beginPath(); c.arc(100, 110, 94, 0, TAU); c.fill();
    const g = c.createRadialGradient(76, 62, 10, 100, 100, 100);
    g.addColorStop(0, '#fffaec'); g.addColorStop(1, '#e8d2a0');
    c.fillStyle = g;
    c.beginPath(); c.arc(100, 100, 94, 0, TAU); c.fill();
    c.strokeStyle = '#a5803f'; c.lineWidth = 6;
    c.beginPath(); c.arc(100, 100, 87, 0, TAU); c.stroke();
    const hot = isRed(num);
    c.fillStyle = hot ? '#c22a1c' : '#2c2418';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `800 ${hot ? 106 : 98}px Georgia, "Times New Roman", serif`;
    c.fillText(String(num), 100, 88);
    const n = pips(num);
    for (let i = 0; i < n; i++) { c.beginPath(); c.arc(100 + (i - (n - 1) / 2) * 21, 152, 8, 0, TAU); c.fill(); }
  });
  tokenCache.set(num, s);
  return s;
}

// ---------------------------------------------------------------- pieces
// Each is drawn around (0, 0) in world units.
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function trace(c, pts) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}

function poly(c, pts, fill) {
  trace(c, pts);
  c.fillStyle = fill;
  c.fill();
}

/** A dark edge and a pale rim, so a piece reads against any terrain. */
function rimmed(c, pts) {
  c.lineJoin = 'round';
  trace(c, pts);
  c.strokeStyle = '#1b1408'; c.lineWidth = 0.11; c.stroke();
  c.strokeStyle = look.rim.color; c.lineWidth = 0.062; c.stroke();
}

function groundShadow(c, w, y) {
  c.fillStyle = 'rgba(8,12,22,0.42)';
  c.beginPath(); c.ellipse(0.04, y, w, w * 0.34, 0, 0, TAU); c.fill();
}

function drawSettlement(c, color) {
  const outline = [[-0.19, 0.16], [-0.19, -0.04], [0, -0.23], [0.19, -0.04], [0.19, 0.16]];
  groundShadow(c, 0.25, 0.17);
  rimmed(c, outline);
  poly(c, outline, shade(color, 1));
  poly(c, [[-0.19, -0.04], [0, -0.23], [0.19, -0.04]], shade(color, 0.68));
  c.fillStyle = 'rgba(40,22,8,0.75)'; c.fillRect(-0.035, 0.05, 0.07, 0.11);
  c.fillStyle = '#ffe9a3'; c.fillRect(-0.145, 0.015, 0.06, 0.055); c.fillRect(0.085, 0.015, 0.06, 0.055);
}

function drawCity(c, color) {
  const outline = [[-0.27, 0.19], [-0.27, -0.14], [-0.14, -0.31], [-0.01, -0.14], [-0.01, -0.04], [0.14, -0.16], [0.29, -0.04], [0.29, 0.19]];
  groundShadow(c, 0.34, 0.2);
  rimmed(c, outline);
  poly(c, outline, shade(color, 1));
  poly(c, [[-0.27, -0.14], [-0.14, -0.31], [-0.01, -0.14]], shade(color, 0.66));
  poly(c, [[-0.01, -0.04], [0.14, -0.16], [0.29, -0.04]], shade(color, 0.66));
  c.fillStyle = '#ffe9a3';
  for (const [x, y] of [[-0.17, -0.09], [-0.17, 0.02], [0.05, 0.02], [0.18, 0.02]]) c.fillRect(x, y, 0.055, 0.06);
  c.fillStyle = 'rgba(40,22,8,0.75)'; c.fillRect(-0.17, 0.11, 0.07, 0.08);
}

function drawRoad(c, color, angle) {
  c.rotate(angle);
  c.lineCap = 'round';
  const line = (style, width, dy = 0) => {
    c.strokeStyle = style; c.lineWidth = width;
    c.beginPath(); c.moveTo(-0.31, dy); c.lineTo(0.31, dy); c.stroke();
  };
  line('rgba(8,12,22,0.35)', 0.19, 0.05);
  line('#1b1408', 0.19);
  line(look.rim.color, 0.152);
  line(shade(color, 1), 0.108);
  line(shade(color, 1.35), 0.028, -0.022);
}

function drawRobber(c) {
  if (look.robber.id !== 'hood') {
    groundShadow(c, 0.26, 0.24);
    c.save();
    c.scale(0.01, 0.01);
    c.font = '60px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = '#ffffff'; c.shadowBlur = 14;
    c.fillText(look.robber.id === 'dragon' ? '\u{1F409}' : '\u{1F3F4}\u200D\u2620\uFE0F', 0, -6);
    c.restore();
    return;
  }
  groundShadow(c, 0.22, 0.24);
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(-0.19, 0.24);
  c.quadraticCurveTo(-0.17, -0.06, -0.09, -0.12);
  c.quadraticCurveTo(-0.15, -0.34, 0, -0.38);
  c.quadraticCurveTo(0.15, -0.34, 0.09, -0.12);
  c.quadraticCurveTo(0.17, -0.06, 0.19, 0.24);
  c.closePath();
  c.strokeStyle = '#fff4dc'; c.lineWidth = 0.06; c.stroke();
  const g = c.createLinearGradient(-0.2, -0.3, 0.2, 0.25);
  g.addColorStop(0, '#4a4763'); g.addColorStop(1, '#14131f');
  c.fillStyle = g; c.fill();
  c.fillStyle = '#08070d';
  c.beginPath(); c.ellipse(0, -0.2, 0.07, 0.085, 0, 0, TAU); c.fill();
  c.fillStyle = '#ff6a45';
  for (const x of [-0.028, 0.028]) { c.beginPath(); c.arc(x, -0.21, 0.016, 0, TAU); c.fill(); }
}

const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
function drawDie(c, size, value) {
  const h = size / 2;
  c.fillStyle = 'rgba(5,12,24,0.35)';
  c.beginPath(); c.roundRect(-h + 3, -h + 8, size, size, size * 0.2); c.fill();
  const g = c.createLinearGradient(-h, -h, h, h);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#e6d9b8');
  c.fillStyle = look.dice.id === 'ivory' ? g : look.dice.face;
  c.beginPath(); c.roundRect(-h, -h, size, size, size * 0.2); c.fill();
  c.strokeStyle = look.dice.edge; c.lineWidth = 2.5; c.stroke();
  c.fillStyle = value === 1 ? look.dice.ace : look.dice.pip;
  for (const [x, y] of PIPS[value]) {
    c.beginPath(); c.arc((x - 1) * size * 0.27, (y - 1) * size * 0.27, size * (value === 1 ? 0.13 : 0.092), 0, TAU); c.fill();
  }
}

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = { x: 0, y: 0, zoom: 1 };
    this.fitScale = 40;
    this.insets = { top: 0, bottom: 0, left: 0, right: 0 };
    this.tweens = [];
    this.tiles = [];
    this.ports = [];
    this.pieces = new Map();
    this.puffs = [];
    this.flashes = [];
    this.targets = [];
    this.ghost = null;
    this.robber = null;
    this.dice = null;
    this.bounds = null;
    this.boardKey = '';
    this.onTap = null;
    this.spinning = false;                // behind the menus the island drifts gently
    this.time = 0;
    this.last = performance.now();
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.paused = false;                  // set while the other board is showing
    const loop = (now) => { if (!this.paused) this.frame(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  setPaused(on) { this.paused = on; }

  /** Redraw with the equipped rewards. */
  restyle() { tileCache.clear(); this.boardKey = ''; }

  /** A quick push in and back, for big moments. */
  punch() {
    const z = this.view.zoom;
    this.tween(0.6, (k) => { this.view.zoom = z * (1 + Math.sin(k * Math.PI) * 0.1); });
  }

  // ------------------------------------------------------------ the island
  async setBoard(board, game) {
    await artReady;
    const fogKey = game?.fog ? game.discovered.join('.') : '';
    const key = `${board.seed}|${board.mode}|${board.layout}|${fogKey}`;
    if (key === this.boardKey) return false;
    const fresh = this.boardKey.split('|').slice(0, 3).join('|') !== key.split('|').slice(0, 3).join('|');
    this.boardKey = key;
    const seen = game?.fog ? new Set(game.discovered) : null;

    this.tiles = board.tiles.map((t) => {
      const h = HEXES[t.i];
      const terrain = seen && !seen.has(t.i) ? 'unknown' : t.terrain;
      return { i: t.i, x: h.x, y: h.y, terrain, num: terrain === 'unknown' ? null : t.num, appear: 1, pop: 0 };
    });
    this.ports = board.ports.map((p) => {
      const e = EDGES[p.edge], out = edgeOutward(p.edge);
      return { kind: p.kind, x: e.x + out.x * 0.78, y: e.y + out.y * 0.78, a: VERTS[p.a], b: VERTS[p.b] };
    });

    const xs = VERTS.map((v) => v.x), ys = VERTS.map((v) => v.y);
    this.bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };

    if (fresh) {
      this.pieces.clear();
      this.robber = null;
      this.targets = [];
      this.ghost = null;
      this.recenter(true);
      for (const t of this.tiles) {
        t.appear = 0;
        this.tween(0.55, (k) => { t.appear = k; }, null, Math.hypot(t.x, t.y) * 0.08);
      }
    }
    return true;
  }

  // ------------------------------------------------------------ game state
  /** colorOf(pid) -> hex string. `animate` drops new pieces in. */
  sync(game, colorOf, animate = true) {
    this.burnt = game.burnt;
    const army = game.award?.army || null;
    const hoisted = this.armyFlags || new Map();
    this.armyFlags = new Map();
    for (const [v, b] of Object.entries(game.bldg)) {
      if (b.p !== army) continue;
      this.armyFlags.set(v, { city: b.t === 'c', color: colorOf(army), born: hoisted.get(v)?.born ?? (animate ? this.time : -100) });
    }
    const pid = game.award?.road || null;
    const verts = pid ? longestTrail(game, pid) : null;
    const taken = animate && pid && pid !== this.roadLight?.pid;
    this.roadLight = verts ? { pid, color: colorOf(pid), verts, sweptAt: taken ? this.time : this.roadLight?.sweptAt ?? -100 } : null;
    const want = new Map();
    for (const [v, b] of Object.entries(game.bldg)) want.set(`v${v}`, { kind: b.t === 'c' ? 'city' : 'house', color: colorOf(b.p) });
    for (const [e, p] of Object.entries(game.roads)) want.set(`e${e}`, { kind: 'road', color: colorOf(p) });

    for (const [k, piece] of this.pieces) {
      const next = want.get(k);
      if (!next || next.kind !== piece.kind || next.color !== piece.color) this.pieces.delete(k);
    }
    for (const [k, p] of want) {
      if (this.pieces.has(k)) continue;
      const i = Number(k.slice(1));
      const piece = { ...p, lift: 0, squash: 0, ...this.place(p.kind, i) };
      this.pieces.set(k, piece);
      if (animate) {
        piece.lift = 1;
        this.tween(0.45, (t) => { piece.lift = 1 - t * t; }, () => {
          this.puff(piece.x, piece.y + 0.12);
          this.tween(0.25, (t) => { piece.squash = Math.sin(t * Math.PI) * 0.2; });
        });
      }
    }

    if (game.robber >= 0 && HEXES[game.robber]) {
      const h = HEXES[game.robber];
      const to = { x: h.x, y: h.y - 0.22 };
      if (!this.robber) this.robber = { ...to, hex: game.robber, lift: 0 };
      else if (this.robber.hex !== game.robber) {
        const from = { x: this.robber.x, y: this.robber.y };
        const r = this.robber;
        r.hex = game.robber;
        this.tween(0.75, (k) => {
          r.x = from.x + (to.x - from.x) * ease(k);
          r.y = from.y + (to.y - from.y) * ease(k);
          r.lift = Math.sin(k * Math.PI);
        }, () => this.puff(to.x, to.y + 0.22));
      }
    } else this.robber = null;
  }

  place(kind, id) {
    if (kind === 'road') {
      const e = EDGES[id], a = VERTS[e.a], b = VERTS[e.b];
      return { x: e.x, y: e.y, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    return { x: VERTS[id].x, y: VERTS[id].y };
  }

  puff(x, y) { this.puffs.push({ x, y, t: 0 }); }

  /** Flash and lift the tiles that just paid out. */
  pulseHexes(list) {
    for (const i of list) {
      const t = this.tiles[i];
      if (!t) continue;
      const flash = { t, k: 0 };
      this.flashes.push(flash);
      this.tween(1.5, (k) => {
        flash.k = k;
        t.pop = Math.sin(Math.min(1, k * 2) * Math.PI);
      }, () => { this.flashes.splice(this.flashes.indexOf(flash), 1); });
    }
  }

  /** h = { verts, edges, hexes, cities }; `ghost` = { kind, id, color } previews a choice. */
  setHighlights(h, color, ghost = null) {
    const picked = (kind, id) => ghost && ghost.kind === kind && ghost.id === id;
    this.targets = [];
    const add = (kind, id, x, y, extra) => this.targets.push({ kind, id, x, y, hidden: picked(kind, id), ...extra });
    for (const id of h.edges || []) add('edge', id, EDGES[id].x, EDGES[id].y, { angle: this.place('road', id).angle });
    for (const id of h.verts || []) add('vert', id, VERTS[id].x, VERTS[id].y);
    for (const id of h.cities || []) add('city', id, VERTS[id].x, VERTS[id].y);
    for (const id of h.hexes || []) add('hex', id, HEXES[id].x, HEXES[id].y);

    this.ghost = null;
    if (!ghost) return;
    if (ghost.kind === 'hex') this.ghost = { kind: 'robber', x: HEXES[ghost.id].x, y: HEXES[ghost.id].y - 0.22 };
    else {
      const kind = ghost.kind === 'edge' ? 'road' : ghost.kind === 'city' ? 'city' : 'house';
      this.ghost = { kind, color: ghost.color, ...this.place(kind, ghost.id) };
    }
  }

  // ------------------------------------------------------------ dice
  async rollDice(values) {
    const dice = this.dice = values.map((v, i) => ({ v, i, face: v, k: 0, fade: 1, spin: (i ? -1 : 1) * (1 + Math.random() * 0.5) }));
    let tick = 0;
    this.tween(0.85, (k) => {
      tick += 1;
      for (const d of dice) {
        d.k = k;
        if (k >= 0.78) d.face = d.v;
        else if (tick % 4 === 0) d.face = 1 + Math.floor(Math.random() * 6);
      }
    });
    await this.wait(0.95);
  }

  async dismissDice() {
    const dice = this.dice;
    if (!dice) return;
    this.tween(0.25, (k) => { for (const d of dice) d.fade = 1 - k; });
    await this.wait(0.27);
    if (this.dice === dice) this.dice = null;
  }

  // ------------------------------------------------------------ camera
  setInsets(insets) {
    this.insets = { top: 0, bottom: 0, left: 0, right: 0, ...insets };
    this.fit();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.fit();
  }

  /** Pixels per world unit at which the island and its harbours fill the free area. */
  fit() {
    if (!this.bounds) return;
    const { top, bottom, left, right } = this.insets;
    const freeW = Math.max(120, this.w - left - right);
    const freeH = Math.max(120, this.h - top - bottom);
    const b = this.bounds;
    this.fitScale = Math.min(freeW / (b.maxX - b.minX + 1.7), freeH / (b.maxY - b.minY + 1.7));
  }

  get scale() { return this.fitScale * this.view.zoom; }
  get origin() {
    const { top, bottom, left, right } = this.insets;
    return { x: (left + this.w - right) / 2, y: (top + this.h - bottom) / 2 };
  }

  recenter(intro = false) {
    this.fit();
    const b = this.bounds;
    if (!b) return;
    const to = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, zoom: 1 };
    if (intro) Object.assign(this.view, to, { zoom: 0.85 });
    const from = { ...this.view };
    this.tween(intro ? 0.9 : 0.4, (k) => {
      for (const key of ['x', 'y', 'zoom']) this.view[key] = from[key] + (to[key] - from[key]) * easeOut(k);
    });
  }

  screenOf(x, y) {
    const o = this.origin, s = this.scale;
    return { x: o.x + (x - this.view.x) * s, y: o.y + (y - this.view.y) * s };
  }
  worldAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect(), o = this.origin, s = this.scale;
    return { x: this.view.x + (clientX - r.left - o.x) / s, y: this.view.y + (clientY - r.top - o.y) / s };
  }
  hexScreen(i) {
    const p = this.screenOf(HEXES[i].x, HEXES[i].y);
    const r = this.canvas.getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }

  pick(clientX, clientY) {
    const p = this.worldAt(clientX, clientY);
    let best = null, bestD = Infinity;
    for (const t of this.targets) {
      const reach = t.kind === 'hex' ? 0.95 : 0.46;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < reach && d < bestD) { best = t; bestD = d; }
    }
    return best ? { kind: best.kind, id: best.id } : null;
  }

  bindInput() {
    const el = this.canvas;
    const pts = new Map();
    let moved = 0, gesture = null;
    const pan = (dx, dy) => {
      const b = this.bounds;
      if (!b) return;
      this.view.x = Math.min(b.maxX, Math.max(b.minX, this.view.x - dx / this.scale));
      this.view.y = Math.min(b.maxY, Math.max(b.minY, this.view.y - dy / this.scale));
    };
    const zoom = (f) => { this.view.zoom = Math.min(3, Math.max(0.8, this.view.zoom * f)); };
    const two = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) moved = 0; else { gesture = two(); moved = 99; }
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 8) pan(dx, dy);
      } else if (pts.size === 2 && gesture) {
        const g = two();
        zoom(g.d / Math.max(1, gesture.d));
        pan(g.x - gesture.x, g.y - gesture.y);
        gesture = g;
      }
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && pts.size === 0 && moved <= 8 && e.button === 0) this.onTap?.(this.pick(e.clientX, e.clientY));
      gesture = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.001)); }, { passive: false });
  }

  // ------------------------------------------------------------ loop
  tween(dur, fn, done, delay = 0) {
    this.tweens.push({ t: -delay, dur, fn, done });
    if (delay <= 0) fn(0);
  }
  wait(seconds) { return new Promise((res) => setTimeout(res, seconds * 1000)); }

  frame(now) {
    const dt = Math.min(Math.max(0, now - this.last) / 1000, 0.1);
    this.last = now;
    this.time += dt;
    for (let i = 0; i < this.tweens.length; i++) {
      const w = this.tweens[i];
      w.t += dt;
      if (w.t < 0) continue;
      const k = Math.min(1, w.t / w.dur);
      w.fn(k);
      if (k >= 1) { this.tweens.splice(i--, 1); w.done?.(); }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) if ((this.puffs[i].t += dt / 0.55) >= 1) this.puffs.splice(i, 1);
    this.draw();
  }

  // ------------------------------------------------------------ drawing
  draw() {
    const c = this.ctx, t = this.time;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSea(c, t);
    if (!this.tiles.length) return;

    const o = this.origin, s = this.scale;
    const bob = this.spinning ? Math.sin(t * 0.5) * 0.08 : 0;
    c.translate(o.x, o.y);
    c.scale(s, s);
    c.translate(-this.view.x, -this.view.y + bob);

    this.drawShore(c, t);
    this.drawPorts(c);
    this.drawTiles(c);
    this.drawFlashes(c);
    this.drawPieces(c);
    this.drawRoadLight(c, t);
    this.drawArmyFlags(c, t);
    this.drawTargets(c, t);
    this.drawGhost(c, t);
    this.drawPuffs(c);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawDice(c);
  }

  drawSea(c, t) {
    const o = this.origin;
    const g = c.createRadialGradient(o.x, o.y, 0, o.x, o.y, Math.max(this.w, this.h) * 0.75);
    const sea = look.theme.sea || ['#1b6b8f', '#10486c', '#08243f'];
    g.addColorStop(0, sea[0]); g.addColorStop(0.55, sea[1]); g.addColorStop(1, sea[2]);
    c.fillStyle = g;
    c.fillRect(0, 0, this.w, this.h);
    // Slow swells: short arcs that drift and breathe.
    c.strokeStyle = '#a8e4f0';
    c.lineCap = 'round';
    c.lineWidth = 1.5;
    const stepX = 92, stepY = 58;
    for (let row = 0; row * stepY < this.h + stepY; row++) {
      for (let col = -1; col * stepX < this.w + stepX; col++) {
        const seed = Math.sin(row * 91.7 + col * 47.3) * 43758.5;
        const r = seed - Math.floor(seed);
        const x = col * stepX + (row % 2) * 46 + r * 40 + Math.sin(t * 0.25 + r * 9) * 14;
        const y = row * stepY + r * 24;
        c.globalAlpha = 0.04 + 0.1 * Math.max(0, Math.sin(t * 0.8 + r * 20));
        c.beginPath(); c.moveTo(x - 11, y); c.quadraticCurveTo(x, y - 6, x + 11, y); c.stroke();
      }
    }
    c.globalAlpha = 1;
  }

  /** Opaque passes, so neighbouring hexes merge into one coastline. */
  drawShore(c, t) {
    const pass = (radius, color) => {
      c.beginPath();
      for (const h of this.tiles) if (h.appear > 0) hexPath(c, h.x, h.y, radius * Math.min(1, h.appear * 1.3));
      c.fillStyle = color;
      c.fill();
    };
    const tide = Math.sin(t * 1.1) * 0.025;
    pass(1.52 + tide, 'rgba(70,170,190,0.28)');
    pass(1.34 + tide, '#2a8ba6');
    pass(1.21 - tide, '#d9f4f2');
    pass(1.15, '#cfae72');
    pass(1.11, '#ecd8a6');
  }

  drawPorts(c) {
    for (const p of this.ports) {
      c.lineCap = 'round';
      for (const v of [p.a, p.b]) {
        for (const [style, width] of [['rgba(8,20,40,0.6)', 0.12], ['#ffffff', 0.08]]) {
          c.strokeStyle = style; c.lineWidth = width;
          c.beginPath(); c.moveTo(v.x, v.y); c.lineTo(p.x, p.y); c.stroke();
        }
      }
      c.fillStyle = 'rgba(8,12,22,0.4)';
      c.beginPath(); c.arc(p.x + 0.03, p.y + 0.06, 0.34, 0, TAU); c.fill();
      c.fillStyle = '#10304d';
      c.beginPath(); c.arc(p.x, p.y, 0.34, 0, TAU); c.fill();
      c.strokeStyle = RES_COLOR[p.kind]; c.lineWidth = 0.07; c.stroke();
      const img = iconImages[p.kind];
      if (p.kind !== 'any' && img) c.drawImage(img, p.x - 0.2, p.y - 0.29, 0.4, 0.4);
      // Canvas fonts below about 1px are unreliable, so the label is drawn scaled.
      c.save();
      c.translate(p.x, p.y + (p.kind === 'any' ? 0.01 : 0.18));
      c.scale(0.01, 0.01);
      c.fillStyle = '#fff';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `800 ${p.kind === 'any' ? 27 : 18}px system-ui, sans-serif`;
      c.fillText(p.kind === 'any' ? '3:1' : '2:1', 0, 0);
      c.restore();
    }
  }

  drawTiles(c) {
    for (const h of this.tiles) {
      if (h.appear <= 0) continue;
      const k = Math.max(0, backOut(h.appear));
      c.globalAlpha = Math.min(1, h.appear * 2);
      c.drawImage(tileSprite(h.terrain), h.x - (SQ3 / 2) * k, h.y - k + (1 - h.appear) * 0.5, SQ3 * k, 2 * k);
      c.globalAlpha = 1;
      if (this.burnt === h.i) {
        c.beginPath(); hexPath(c, h.x, h.y, 0.93);
        c.fillStyle = 'rgba(70,10,0,0.66)'; c.fill();
        c.strokeStyle = '#ff6a00'; c.lineWidth = 0.09; c.stroke();
        c.save(); c.translate(h.x, h.y - 0.25); c.scale(0.01, 0.01);
        c.font = '54px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
        c.fillText('\u{1F30B}', 0, 0);
        c.restore();
      }
      if (!h.num || h.appear < 1) continue;
      const blocked = this.robber?.hex === h.i;
      const size = 0.3 * (1 + h.pop * 0.35);
      c.globalAlpha = blocked ? 0.55 : 1;
      c.drawImage(tokenSprite(h.num), h.x - size, h.y + 0.38 - size, size * 2, size * 2.1);
      c.globalAlpha = 1;
    }
  }

  drawFlashes(c) {
    for (const { t, k } of this.flashes) {
      c.beginPath(); hexPath(c, t.x, t.y, 0.93);
      c.strokeStyle = '#ffe27a';
      c.lineWidth = 0.11;
      c.globalAlpha = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k * 0.5);
      c.stroke();
      c.fillStyle = '#fff1a8';
      c.globalAlpha *= 0.25;
      c.fill();
      c.globalAlpha = 1;
    }
  }

  drawPiece(c, p, extra = 0) {
    c.save();
    c.translate(p.x, p.y - (p.lift || 0) * 1.1 - extra);
    const sq = p.squash || 0, big = 1 + (p.lift || 0) * 0.5;
    c.scale(big * (1 + sq), big * (1 - sq));
    if (p.kind === 'road') drawRoad(c, p.color, p.angle);
    else if (p.kind === 'house') drawSettlement(c, p.color);
    else if (p.kind === 'city') drawCity(c, p.color);
    else drawRobber(c);
    c.restore();
  }

  /** The running light on the Longest Road, and a wash down it when it changes hands. */
  drawRoadLight(c, t) {
    const light = this.roadLight;
    if (!light) return;
    const pts = light.verts.map((v) => VERTS[v]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const total = cum[cum.length - 1];
    const point = (d) => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const k = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k];
    };
    const stroke = (from, to, width, style, alpha) => {
      from = Math.max(0, from); to = Math.min(total, to);
      if (to <= from || alpha <= 0) return;
      c.beginPath();
      c.moveTo(...point(from));
      for (let i = 1; i < cum.length - 1; i++) if (cum[i] > from && cum[i] < to) c.lineTo(pts[i].x, pts[i].y);
      c.lineTo(...point(to));
      c.globalAlpha = alpha;
      c.strokeStyle = style;
      c.lineWidth = width;
      c.stroke();
    };
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const since = t - light.sweptAt;
    const fade = Math.max(0, Math.min(1, 1 - (since - SWEEP_SECONDS) / FADE_SECONDS));
    const head = (1 - (1 - Math.min(1, since / SWEEP_SECONDS)) ** 3) * total;
    stroke(0, head, 0.3, light.color, 0.45 * fade);
    stroke(0, head, 0.13, '#ffffff', 0.95 * fade);
    const [from, to] = runWindow(t, total);
    stroke(from, to, 0.22, light.color, 0.4);
    stroke(from, to, 0.085, '#ffffff', 0.85);
    c.restore();
  }

  /** Flags over every building of whoever holds the Largest Army. */
  drawArmyFlags(c, t) {
    for (const [v, f] of this.armyFlags || []) {
      const x = VERTS[v].x + 0.15, foot = VERTS[v].y - 0.04, top = foot - (f.city ? 0.58 : 0.5);
      const up = 1 - (1 - Math.min(1, Math.max(0, t - f.born) / HOIST_SECONDS)) ** 3;
      const w = 0.27, h = 0.18, y = foot - h - (foot - h - top) * up;
      c.save();
      c.lineCap = 'round';
      c.strokeStyle = '#14161c'; c.lineWidth = 0.05;
      c.beginPath(); c.moveTo(x, foot); c.lineTo(x, top); c.stroke();
      c.strokeStyle = '#f4f1e6'; c.lineWidth = 0.022; c.stroke();
      c.fillStyle = '#ffc531';
      c.beginPath(); c.arc(x, top, 0.035, 0, Math.PI * 2); c.fill();
      // Drawn on a 27 by 18 cloth, then rippled by shearing it.
      c.translate(x, y);
      c.transform(1, Math.sin(t * 3.4 + Number(v)) * 0.09, 0, 1, 0, 0);
      c.scale(w / 27, h / 18);
      drawArmyColours(c, 27, 18, f.color);
      c.restore();
    }
  }

  drawPieces(c) {
    const list = [...this.pieces.values()];
    if (this.robber) list.push({ kind: 'robber', ...this.robber });
    // Roads underneath, then whatever stands up, back to front.
    list.sort((a, b) => (a.kind !== 'road') - (b.kind !== 'road') || a.y - b.y);
    for (const p of list) this.drawPiece(c, p);
  }

  /** Every legal spot gets a pulsing bright-green marker: no tile art or frame is that colour. */
  drawTargets(c, t) {
    const beat = 1 + Math.sin(t * 4.5) * 0.13;
    const DARK = '#07260f', LIT = '#4dff88';
    for (const m of this.targets) {
      if (m.hidden) continue;
      c.save();
      c.translate(m.x, m.y + (m.kind === 'hex' ? 0.38 : 0));
      c.lineCap = 'round';
      const stroke = (width) => {
        c.strokeStyle = DARK; c.lineWidth = width + 0.07; c.stroke();
        c.strokeStyle = LIT; c.lineWidth = width; c.stroke();
      };
      if (m.kind === 'edge') {
        c.rotate(m.angle);
        c.beginPath(); c.moveTo(-0.22 * beat, 0); c.lineTo(0.22 * beat, 0);
        stroke(0.12 * beat);
      } else {
        const radius = m.kind === 'vert' ? 0.15 : m.kind === 'city' ? 0.37 : 0.4;
        c.scale(beat, beat);
        c.beginPath(); c.arc(0, 0, radius, 0, TAU);
        if (m.kind !== 'city') { c.fillStyle = `rgba(77,255,136,${m.kind === 'vert' ? 0.6 : 0.22})`; c.fill(); }
        stroke(0.065);
      }
      c.restore();
    }
  }

  drawGhost(c, t) {
    if (!this.ghost) return;
    c.globalAlpha = 0.85;
    this.drawPiece(c, this.ghost, 0.1 + Math.sin(t * 5) * 0.05);
    c.globalAlpha = 1;
  }

  drawPuffs(c) {
    for (const p of this.puffs) {
      c.fillStyle = '#fbeecb';
      c.globalAlpha = 1 - p.t;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        const d = 0.15 + easeOut(p.t) * 0.4;
        c.beginPath(); c.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.55, 0.07 * (1 - p.t * 0.6), 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
    }
  }

  drawDice(c) {
    if (!this.dice) return;
    const o = this.origin;
    const size = Math.max(52, Math.min(78, this.w * 0.13));
    for (const d of this.dice) {
      const k = easeOut(d.k);
      const side = d.i ? 1 : -1;
      const x = o.x + side * size * 0.68 + side * (1 - k) * this.w * 0.35;
      const y = o.y - Math.abs(Math.sin(d.k * Math.PI * 2.5)) * (1 - d.k) * 110 - (1 - k) * 60;
      c.save();
      c.globalAlpha = d.fade;
      c.translate(x, y);
      c.rotate((1 - k) * d.spin * TAU + side * 0.09);
      drawDie(c, size, d.face);
      c.restore();
    }
  }
}
