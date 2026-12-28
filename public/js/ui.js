// Small interface building blocks shared by the screens: DOM helpers, sheets, toasts,
// effects, settings, music and the player's career.

import { sfx, unlock } from '../audio.js';
import { judge } from '../profile.js';
import { UI } from './icons.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const play = (name) => { try { sfx[name]?.(); } catch { /* sound is never worth an error */ } };

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

// ---------------------------------------------------------------- sheets
const open = new Map();

/** A panel over the game. Returns { node, body, close, render }. One per id. */
export function sheet(id, { title, html = '', dismiss = true, wide = false, onClose } = {}) {
  closeSheet(id);
  const node = el(`<div class="scrim" data-sheet="${id}">
    <div class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="sheet-head"><h2>${esc(title)}</h2>${dismiss ? `<button class="icon-btn" data-close aria-label="Close">${UI.close}</button>` : ''}</header>
      <div class="sheet-body">${html}</div>
    </div></div>`);
  const api = {
    node,
    body: $('.sheet-body', node),
    close() {
      if (open.get(id) !== api) return;
      open.delete(id);
      node.classList.add('leaving');
      setTimeout(() => node.remove(), 220);
      onClose?.();
    },
  };
  node.addEventListener('click', (e) => {
    if (dismiss && (e.target === node || e.target.closest('[data-close]'))) api.close();
  });
  document.body.append(node);
  open.set(id, api);
  return api;
}
export const closeSheet = (id) => open.get(id)?.close();
export const sheetOpen = (id) => open.has(id);
export const closeAllSheets = () => { for (const s of [...open.values()]) s.close(); };

export function confirmSheet(title, text, yes, onYes) {
  const s = sheet('confirm', {
    title,
    html: `<p class="muted">${esc(text)}</p><div class="row end"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-yes>${esc(yes)}</button></div>`,
  });
  $('[data-yes]', s.node).addEventListener('click', () => { s.close(); onYes(); });
}

// ---------------------------------------------------------------- messages
export function toast(html, { kind = '', ms = 2600 } = {}) {
  const box = $('#toasts');
  const t = el(`<div class="toast ${kind}">${html}</div>`);
  box.append(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 300); }, ms);
}

/** A big moment in the middle of the screen: your turn, an award, a seven. */
export function flourish(title, sub = '', { img = '', color = '', ms = 1700 } = {}) {
  $('.flourish')?.remove();
  const n = el(`<div class="flourish" style="${color ? `--accent:${color}` : ''}">
    ${img ? `<img src="${img}" alt="">` : ''}<div class="flourish-title">${esc(title)}</div>
    ${sub ? `<div class="flourish-sub">${esc(sub)}</div>` : ''}</div>`);
  document.body.append(n);
  setTimeout(() => { n.classList.add('leaving'); setTimeout(() => n.remove(), 350); }, ms);
}

/** Icons flying from a point on the board to where they are kept. */
export function fly(html, from, to, delay = 0) {
  if (!from || !to || document.hidden) return;
  const n = el(`<div class="flyer">${html}</div>`);
  document.body.append(n);
  const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 70 };
  const at = (p, s) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${s})`;
  const a = n.animate([
    { transform: at(from, 0.3), opacity: 0 },
    { transform: at(from, 1.25), opacity: 1, offset: 0.18 },
    { transform: at(mid, 1.1), opacity: 1, offset: 0.55 },
    { transform: at(to, 0.55), opacity: 0.9 },
  ], { duration: 950, delay, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
  a.onfinish = a.oncancel = () => n.remove();
}

export function confetti(ms = 4200) {
  const c = el('<canvas class="confetti"></canvas>');
  document.body.append(c);
  const x = c.getContext('2d');
  const w = c.width = innerWidth, h = c.height = innerHeight;
  const colors = ['#ffd35c', '#ff6b6b', '#5ce1e6', '#8ef08a', '#c79bff', '#ffffff'];
  const bits = Array.from({ length: 220 }, () => ({
    x: Math.random() * w, y: -Math.random() * h, vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 3.5,
    r: Math.random() * 6, s: 5 + Math.random() * 6, c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  (function step(t) {
    x.clearRect(0, 0, w, h);
    for (const b of bits) {
      b.x += b.vx + Math.sin(b.y / 40); b.y += b.vy; b.r += 0.12;
      x.fillStyle = b.c;
      x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.scale(1, Math.abs(Math.cos(b.r * 1.7))); x.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); x.restore();
    }
    if (t - start < ms) requestAnimationFrame(step); else c.remove();
  })(start);
}

// ---------------------------------------------------------------- settings and sound
export const prefs = {
  get name() { return localStorage.getItem('hexdeluxe_name') || localStorage.getItem('hexcolony_name') || ''; },
  set name(v) { localStorage.setItem('hexdeluxe_name', v); },
  get color() { return Number(localStorage.getItem('hexdeluxe_color') || 0); },
  set color(v) { localStorage.setItem('hexdeluxe_color', String(v)); },
  get music() { return localStorage.getItem('hexdeluxe_music') !== 'off'; },
  set music(v) { localStorage.setItem('hexdeluxe_music', v ? 'on' : 'off'); },
  get confirm() { return localStorage.getItem('hexdeluxe_confirm') !== 'off'; },
  set confirm(v) { localStorage.setItem('hexdeluxe_confirm', v ? 'on' : 'off'); },
  get board() { return localStorage.getItem('hexdeluxe_board') === '3d' ? '3d' : 'standard'; },
  set board(v) { localStorage.setItem('hexdeluxe_board', v); },
};

let theme = null;
export function syncMusic() {
  if (prefs.music && !document.hidden) {
    theme ||= Object.assign(new Audio('audio/theme.mp3'), { loop: true, volume: 0.22 });
    theme.play().catch(() => {});
  } else theme?.pause();
}
export function startAudio() {
  addEventListener('pointerdown', () => { unlock(); syncMusic(); }, { once: true });
  document.addEventListener('visibilitychange', () => { if (theme || !document.hidden) syncMusic(); });
  addEventListener('click', (e) => { if (e.target.closest('button')) play('tap'); });
}

// ---------------------------------------------------------------- career
const EMPTY = { xp: 0, games: 0, wins: 0, ach: {}, challenges: {} };
export function profile() {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem('hexdeluxe_profile')) }; } catch { return { ...EMPTY }; }
}
const TITLES = ['Castaway', 'Settler', 'Pioneer', 'Builder', 'Merchant', 'Harbourmaster', 'Mayor', 'Governor', 'Admiral', 'Island Legend'];
export function level(xp) {
  const n = Math.floor(Math.sqrt(xp / 60)) + 1;
  const floor = 60 * (n - 1) ** 2, next = 60 * n ** 2;
  return { n, title: TITLES[Math.min(TITLES.length - 1, Math.floor((n - 1) / 2))], into: xp - floor, need: next - floor, pct: Math.round(((xp - floor) / (next - floor)) * 100) };
}
export function recordGame(ctx) {
  const before = profile();
  const out = judge(before, ctx);
  localStorage.setItem('hexdeluxe_profile', JSON.stringify(out.profile));
  return { ...out, before };
}
