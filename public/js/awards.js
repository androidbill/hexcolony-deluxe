// What the two awards look like on the board, shared by both boards: the light that runs
// along the Longest Road, and the colours hoisted by the Largest Army.
import { VERTS, EDGES } from '../board.js';

/**
 * The longest trail through one player's roads, as the vertices it passes. The same search
 * the rules score it with (an opponent's building cuts the road), but keeping the path.
 */
export function longestTrail(g, pid) {
  const mine = new Set(Object.keys(g.roads).filter((e) => g.roads[e] === pid).map(Number));
  const blocked = (v) => { const b = g.bldg[v]; return !!b && b.p !== pid; };
  const used = new Set(), walk = [];
  let best = [];
  function extend(v) {
    for (const e of VERTS[v].edges) {
      if (!mine.has(e) || used.has(e)) continue;
      used.add(e);
      const other = EDGES[e].a === v ? EDGES[e].b : EDGES[e].a;
      walk.push(other);
      if (walk.length > best.length) best = walk.slice();
      if (!blocked(other)) extend(other);
      walk.pop();
      used.delete(e);
    }
  }
  for (const v of new Set([...mine].flatMap((e) => [EDGES[e].a, EDGES[e].b]))) {
    walk.length = 0;
    walk.push(v);
    extend(v);
  }
  return best.length > 1 ? best : null;
}

export const RUN_SECONDS = 2.6;     // one trip of the running light
export const SWEEP_SECONDS = 1.2;   // the end-to-end wash when the road changes hands
export const FADE_SECONDS = 0.8;

/** Where the running light is, as distances from the start of a trail `total` long. */
export function runWindow(time, total) {
  const span = total * 0.22;
  const head = ((time / RUN_SECONDS) % 1.25) * (total + span) - span * 0.1;
  return [head - span, head];
}

export const HOIST_SECONDS = 1.1;   // how long the army's flag takes to run up its pole

/** The army's colours: the holder's own, edged in gold, with crossed swords. */
export function drawArmyColours(x, w, h, color) {
  x.fillStyle = color;
  x.fillRect(0, 0, w, h);
  x.strokeStyle = '#ffd45a';
  x.lineWidth = h * 0.09;
  x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, w - x.lineWidth, h - x.lineWidth);
  x.lineCap = 'round';
  const cx = w / 2, cy = h / 2, r = h * 0.3;
  // A dark edge under white blades, so they show on every player colour.
  for (const [style, width] of [['#14161c', h * 0.17], ['#ffffff', h * 0.085]]) {
    x.strokeStyle = style;
    x.lineWidth = width;
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(cx - r * s, cy + r); x.lineTo(cx + r * s, cy - r);             // blade
      x.moveTo(cx - r * s * 0.95, cy + r * 0.3); x.lineTo(cx - r * s * 0.3, cy + r * 0.95);   // guard
      x.stroke();
    }
  }
}
