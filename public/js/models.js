// Procedural low-poly models for the island. Everything is built from primitives at run
// time: there are no model files to download and the whole look can be tuned in one place.
// Units match board.js: a hex has a circumradius of 1.

import * as THREE from '../vendor/three/three.module.min.js';
import { look } from './content.js';

export const TILE_TOP = 0.3;          // height of the walkable surface of a land tile
const TAU = Math.PI * 2;

/** Seeded so an island looks the same every time it is rebuilt. */
export function rand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...opts });
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map();
function geo(key, make) {
  let g = geoCache.get(key);
  if (!g) { g = make(); g.userData.shared = true; geoCache.set(key, g); }
  return g;
}
const box = (w, h, d) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (rt, rb, h, n = 8) => geo(`c${rt},${rb},${h},${n}`, () => new THREE.CylinderGeometry(rt, rb, h, n));
const cone = (r, h, n = 7) => geo(`k${r},${h},${n}`, () => new THREE.ConeGeometry(r, h, n));
const ico = (r, d = 0) => geo(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d));

function mesh(g, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

// ---------------------------------------------------------------- terrain
export const TERRAIN_LOOK = {
  forest:    { top: '#0b7a18', side: '#6b360e' },
  hills:     { top: '#e07a3a', side: '#9c3c0c' },
  pasture:   { top: '#46d40c', side: '#7a4a10' },
  fields:    { top: '#d99a00', side: '#94600a' },
  mountains: { top: '#8592ab', side: '#3a4766' },
  desert:    { top: '#ffd45e', side: '#c4851c' },
  unknown:   { top: '#a9cbee', side: '#5d86b8' },
};

/** Painted ground for the top of a tile: mottling, plus furrows, cracks or ripples. */
const groundCache = new Map();
export function groundTexture(terrain, color) {
  const key = `${terrain}|${color}`;
  let t = groundCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const r = rand(terrain.length * 977 + 13);
  const tone = (k) => `#${new THREE.Color(color).multiplyScalar(k).getHexString()}`;
  x.fillStyle = color;
  x.fillRect(0, 0, 256, 256);
  const blot = (n, k, min, max, alpha) => {
    x.globalAlpha = alpha;
    x.fillStyle = tone(k);
    for (let i = 0; i < n; i++) {
      x.beginPath();
      x.arc(r() * 256, r() * 256, min + r() * (max - min), 0, TAU);
      x.fill();
    }
    x.globalAlpha = 1;
  };
  blot(60, 0.78, 6, 22, 0.35);
  blot(60, 1.25, 5, 18, 0.3);
  blot(700, 0.7, 0.8, 2.4, 0.55);
  if (terrain === 'fields' || terrain === 'desert') {
    x.strokeStyle = tone(terrain === 'fields' ? 0.6 : 0.82);
    x.lineWidth = terrain === 'fields' ? 6 : 3;
    for (let y = 4; y < 256; y += terrain === 'fields' ? 17 : 15) {
      x.beginPath();
      for (let i = 0; i <= 256; i += 8) x.lineTo(i, y + (terrain === 'desert' ? Math.sin(i * 0.07 + y) * 4 : 0));
      x.stroke();
    }
  }
  if (terrain === 'hills') {
    x.strokeStyle = tone(0.66);
    x.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      let px = r() * 256, py = r() * 256;
      x.beginPath(); x.moveTo(px, py);
      for (let s = 0; s < 3; s++) { px += (r() - 0.5) * 30; py += (r() - 0.5) * 30; x.lineTo(px, py); }
      x.stroke();
    }
  }
  // A darker edge, so neighbouring tiles stay distinct.
  const edge = x.createRadialGradient(128, 128, 86, 128, 128, 132);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.28)');
  x.fillStyle = edge;
  x.fillRect(0, 0, 256, 256);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  groundCache.set(key, t);
  return t;
}

const bakedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });

/**
 * Melts a group of plain meshes into one vertex-coloured mesh, so a tile with hundreds
 * of little parts still costs a single draw call.
 */
function bake(group) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const pos = [], col = [];
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const p = g.attributes.position, own = g.attributes.color, c = o.material.color;
    m.multiplyMatrices(inverse, o.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      if (own) col.push(own.getX(i), own.getY(i), own.getZ(i));
      else col.push(c.r, c.g, c.b);
    }
    if (g !== o.geometry) g.dispose();
    if (!o.geometry.userData.shared) o.geometry.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return mesh(g, bakedMat);
}

/** How far out a point is, measured so that 0.87 is the tile's edge all the way round. */
const hexDist = (x, z) => Math.max(Math.abs(x), Math.abs(x * 0.5 + z * 0.866), Math.abs(x * 0.5 - z * 0.866));

/** Jittered grid over the part of a tile between the number token and the roads. */
function scatter(r, step, inner, outer) {
  const out = [];
  let row = 0;
  for (let z = -0.85; z <= 0.85; z += step * 0.87, row++) {
    for (let x = -0.85 + (row % 2) * step * 0.5; x <= 0.85; x += step) {
      const px = x + (r() - 0.5) * step * 0.5, pz = z + (r() - 0.5) * step * 0.5;
      if (Math.hypot(px, pz) >= inner && hexDist(px, pz) <= outer) out.push([px, pz]);
    }
  }
  return out;
}

const at = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
const part = (g, color, x, y, z, ry = 0) => at(mesh(g, mat(color)), x, y, z, ry);

// ---------- forest
function pine(r, green, scale) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.02, 0.028, 0.08, 5), mat('#7a3d08'), 0, 0.04, 0));
  g.add(mesh(cone(0.11, 0.17), mat(green), 0, 0.14, 0));
  g.add(mesh(cone(0.086, 0.15), mat(green), 0, 0.22, 0));
  g.add(mesh(cone(0.058, 0.13), mat(green), 0, 0.3, 0));
  g.scale.set(scale, scale * (0.9 + r() * 0.35), scale);
  return g;
}

function roundTree(green, scale) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.018, 0.028, 0.12, 5), mat('#7a3d08'), 0, 0.06, 0));
  g.add(mesh(ico(0.095, 1), mat(green), 0, 0.19, 0));
  g.add(mesh(ico(0.062, 1), mat(green), 0.045, 0.25, 0.02));
  g.scale.setScalar(scale);
  return g;
}

/** A stack of felled logs with their pale cut ends showing. */
function logPile() {
  const g = new THREE.Group();
  const lay = (x, y) => {
    const log = part(cyl(0.036, 0.036, 0.22, 8), '#8a4408', x, y, 0);
    log.rotation.x = Math.PI / 2;
    g.add(log);
    for (const z of [-0.112, 0.112]) {
      const end = part(cyl(0.028, 0.028, 0.006, 8), '#ffd590', x, y, z);
      end.rotation.x = Math.PI / 2;
      g.add(end);
    }
  };
  lay(-0.074, 0.036); lay(0, 0.036); lay(0.074, 0.036);
  lay(-0.037, 0.099); lay(0.037, 0.099);
  lay(0, 0.162);
  return g;
}

function forest(r, still) {
  const greens = look.theme.pines || ['#005c10', '#007818', '#0a9a1c', '#00480c', '#2ab41a'];
  const pick = () => greens[Math.floor(r() * greens.length)];
  still.add(at(logPile(), -0.14, 0, 0.6, 0.55));
  still.add(part(cyl(0.035, 0.042, 0.055, 8), '#8a4408', 0.2, 0.028, 0.62));
  still.add(part(cyl(0.028, 0.028, 0.006, 8), '#ffd590', 0.2, 0.058, 0.62));
  for (const [x, z] of scatter(r, 0.145, 0.44, 0.77)) {
    if (Math.hypot(x + 0.14, z - 0.6) < 0.2 || Math.hypot(x - 0.2, z - 0.62) < 0.09) continue;
    // Trees in front stay shorter so they never cover the number.
    const s = (0.72 + r() * 0.5) * (z > 0.2 ? 0.78 : 1.18);
    still.add(at(r() < 0.14 ? roundTree(pick(), s) : pine(r, pick(), s), x, 0, z, r() * TAU));
  }
  for (const [x, z] of scatter(r, 0.3, 0.4, 0.8)) still.add(part(ico(0.028), '#1c8c14', x, 0.012, z));
}

// ---------- wheat
/** Shared clock for everything that moves in the wind. */
export const wind = { value: 0 };

function swaying(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = `uniform float uWind;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec4 root = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      // Gusts roll across the whole island; each stalk also trembles on its own.
      float gust = sin(root.x * 2.1 + root.z * 1.3 - uWind * 2.4);
      float bend = (0.5 + gust * 0.8 + sin(uWind * 5.3 + root.x * 17.0 + root.z * 23.0) * 0.18)
        * position.y * position.y * 1.5;
      // The push is undone by each stalk's own turn, so they all lean the same way.
      transformed.xz += vec2(dot(instanceMatrix[0].xz, vec2(bend, bend * 0.45)),
                             dot(instanceMatrix[2].xz, vec2(bend, bend * 0.45))) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
    `);
  };
  return material;
}

const wheatMat = swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true }));
const wheatDepth = swaying(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));

function wheatGeo() {
  return geo('wheat', () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.0045, 0.006, 0.15, 3, 2), mat('#c98a00'), 0, 0.075, 0));
    const head = mesh(new THREE.OctahedronGeometry(0.02), mat('#ffd814'), 0, 0.175, 0);
    head.scale.set(1.2, 2.4, 1.2);
    g.add(head);
    g.add(mesh(new THREE.ConeGeometry(0.008, 0.045, 3), mat('#fff08a'), 0, 0.235, 0));
    for (const side of [-1, 1]) {
      const grain = mesh(new THREE.OctahedronGeometry(0.011), mat('#ffbe00'), side * 0.017, 0.155, 0);
      grain.scale.y = 2;
      grain.rotation.z = -side * 0.45;
      g.add(grain);
    }
    const out = bake(g).geometry;
    out.userData.shared = true;
    return out;
  });
}

function fields(r, still, live, animated) {
  const spots = scatter(r, 0.055, 0.42, 0.76).filter(([x, z]) =>
    Math.hypot(x - 0.36, z + 0.45) > 0.17 && Math.hypot(x + 0.5, z - 0.36) > 0.15 && Math.hypot(x, z - 0.57) > 0.13);
  const inst = new THREE.InstancedMesh(wheatGeo(), wheatMat, spots.length);
  inst.customDepthMaterial = wheatDepth;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const s = (0.85 + r() * 0.35) * (z > 0.25 ? 0.85 : 1.08);
    q.setFromAxisAngle(up, r() * TAU);
    m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
    inst.setMatrixAt(i, m);
    inst.setColorAt(i, tint.setScalar(0.82 + r() * 0.24));
  });
  inst.castShadow = true;
  inst.receiveShadow = true;
  live.add(inst);

  const mill = windmill(r);
  at(mill, 0.36, 0, -0.45, -0.35);
  mill.scale.setScalar(1.15);
  live.add(mill);
  animated.push(mill);
  // Bound sheaves and a round bale.
  for (const [x, z] of [[-0.56, 0.3], [-0.44, 0.42]]) {
    still.add(part(cone(0.07, 0.17, 8), '#ffc81e', x, 0.085, z));
    still.add(part(cyl(0.036, 0.036, 0.022, 8), '#a85400', x, 0.082, z));
    const top = part(cone(0.052, 0.07, 8), '#ffe45a', x, 0.19, z);
    top.rotation.x = Math.PI;
    still.add(top);
  }
  const bale = part(cyl(0.062, 0.062, 0.1, 12), '#ff9d00', 0, 0.062, 0.57);
  bale.rotation.z = Math.PI / 2;
  still.add(bale);
}

// ---------- brick
const BL = 0.105, BH = 0.05, BW = 0.056;   // one brick

function brick(r, x, y, z, ry = 0) {
  return part(box(BL, BH, BW), ['#d41800', '#f02c00', '#b81000', '#ff4408'][Math.floor(r() * 4)], x, y, z, ry);
}

/** Courses of bricks on mortar; `counts` is how many bricks each course holds. */
function brickWall(r, counts) {
  const g = new THREE.Group();
  counts.forEach((n, row) => {
    const y = row * (BH + 0.012);
    const width = n * (BL + 0.01);
    g.add(part(box(width - 0.012, 0.012, BW * 0.8), '#f6e2c0', 0, y + 0.006, 0));
    for (let i = 0; i < n; i++) g.add(brick(r, (i - (n - 1) / 2) * (BL + 0.01), y + 0.012 + BH / 2, 0));
  });
  return g;
}

/** A square pallet of bricks, each course turned across the one below. */
function brickCube(r, courses) {
  const g = new THREE.Group();
  g.add(part(box(0.22, 0.02, 0.2), '#8a5a1e', 0, 0.01, 0));
  for (let row = 0; row < courses; row++) {
    const turned = row % 2;
    for (let i = 0; i < 3; i++) {
      const off = (i - 1) * (BW + 0.012);
      const b = brick(r, turned ? off * 1.05 : 0, 0.02 + BH / 2 + row * (BH + 0.007), turned ? 0 : off, turned ? Math.PI / 2 : 0);
      if (!turned) b.scale.x = 1.8;
      else b.scale.x = 1.75;
      g.add(b);
    }
  }
  return g;
}

function dome(rx, h, rz, color, detail = 2) {
  const o = part(ico(1, detail), color, 0, 0, 0);
  o.scale.set(rx, h, rz);
  return o;
}

function hills(r, still, live, animated) {
  // Raw clay banks behind the works.
  for (const [x, z, s] of [[-0.12, -0.6, 1], [-0.55, -0.22, 0.8], [0.6, 0.14, 0.7]]) {
    still.add(at(dome(0.19 * s, 0.17 * s, 0.16 * s, '#c2420c', 1), x, 0, z, r() * TAU));
    still.add(at(dome(0.12 * s, 0.22 * s, 0.11 * s, '#e05a14', 1), x + 0.04, 0, z - 0.03, r() * TAU));
  }
  const big = (o, k) => { o.scale.setScalar(k); still.add(o); };
  big(at(brickWall(r, [4, 4, 3, 2, 1]), -0.49, 0, 0.14, 1.15), 1.28);
  big(at(brickCube(r, 4), -0.33, 0, 0.51, -0.35), 1.28);
  big(at(brickWall(r, [3, 2, 1]), 0.28, 0, 0.55, 0.45), 1.35);
  big(at(brickCube(r, 3), 0.55, 0, 0.28, 0.5), 1.15);
  for (const [x, z] of [[0.04, 0.68], [-0.1, 0.45], [0.5, 0.49], [-0.64, 0.36]]) {
    const loose = brick(r, x, BH / 2, z, r() * TAU);
    loose.scale.setScalar(1.2);
    still.add(loose);
  }
  // The kiln, its chimney and the fire inside.
  const kiln = at(new THREE.Group(), 0.34, 0, -0.48);
  still.add(kiln);
  kiln.add(part(cyl(0.15, 0.17, 0.08, 10), '#a81400', 0, 0.04, 0));
  kiln.add(at(dome(0.15, 0.17, 0.15, '#d42a00'), 0, 0.075, 0));
  kiln.add(part(cyl(0.04, 0.052, 0.3, 8), '#b81c00', 0.07, 0.24, -0.05));
  kiln.add(part(cyl(0.05, 0.05, 0.028, 8), '#f6e2c0', 0.07, 0.39, -0.05));
  kiln.add(part(box(0.095, 0.095, 0.05), '#4a0c00', 0, 0.048, 0.15));
  const fire = mesh(box(0.062, 0.062, 0.012), mat('#ffb347', { emissive: '#ff7a1a', emissiveIntensity: 1.6 }), 0.34, 0.04, -0.302);
  live.add(fire);
  const puffs = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(ico(0.045, 1), new THREE.MeshStandardMaterial({ color: '#eee6de', transparent: true, opacity: 0.7, depthWrite: false }));
    p.userData.offset = i / 3;
    puffs.add(p);
  }
  puffs.position.set(0.41, 0.42, -0.53);
  puffs.userData.smoke = true;
  live.add(puffs);
  animated.push(puffs);
}

// ---------- pasture
function sheep(r) {
  const g = new THREE.Group();
  const wool = mat('#ffffff');
  const dark = mat('#161616');
  g.add(mesh(ico(0.075, 1), wool, 0, 0.11, 0));
  g.add(mesh(ico(0.06, 1), wool, -0.062, 0.115, 0));
  g.add(mesh(ico(0.052, 1), wool, 0.048, 0.125, 0));
  g.add(mesh(ico(0.042, 1), dark, 0.11, 0.135, 0));
  g.add(mesh(ico(0.024), wool, 0.104, 0.175, 0));
  for (const z of [-0.038, 0.038]) g.add(part(box(0.022, 0.014, 0.034), '#161616', 0.1, 0.155, z));
  for (const [x, z] of [[0.045, 0.036], [0.045, -0.036], [-0.07, 0.036], [-0.07, -0.036]]) {
    g.add(mesh(box(0.02, 0.075, 0.02), dark, x, 0.038, z));
  }
  const out = bake(g);
  out.scale.setScalar(1.02 + r() * 0.28);
  return out;
}

const HILLS = [
  // x, z, radius, height
  [-0.36, -0.43, 0.3, 0.19], [0.3, -0.5, 0.27, 0.14], [-0.57, 0.14, 0.24, 0.12],
  [0.55, 0.2, 0.26, 0.15], [-0.26, 0.54, 0.24, 0.08], [0.28, 0.55, 0.23, 0.07],
];
const hillHeight = (x, z) => Math.max(0, ...HILLS.map(([hx, hz, rad, h]) => {
  const k = 1 - ((x - hx) ** 2 + (z - hz) ** 2) / (rad * rad);
  return k > 0 ? h * Math.sqrt(k) : 0;
}));

function pasture(r, still, live, animated) {
  HILLS.forEach(([x, z, rad, h], i) => {
    still.add(at(dome(rad, h, rad, ['#4ee010', '#38c408', '#62ec1c'][i % 3], 3), x, 0, z));
  });
  for (const [x, z] of [[-0.36, -0.4], [0.3, -0.48], [-0.55, 0.14], [0.55, 0.22], [-0.24, 0.55], [0.3, 0.55]]) {
    const s = sheep(r);
    const px = x + (r() - 0.5) * 0.08, pz = z + (r() - 0.5) * 0.08;
    at(s, px, hillHeight(px, pz) - 0.008, pz, r() * TAU);
    s.userData.graze = { phase: r() * TAU, base: s.rotation.y };
    live.add(s);
    animated.push(s);
  }
  // A rail fence along the back.
  const posts = [[-0.14, -0.72], [0, -0.74], [0.14, -0.72]];
  posts.forEach(([x, z], i) => {
    still.add(part(box(0.025, 0.11, 0.025), '#a85c10', x, 0.055, z));
    if (!i) return;
    const [px, pz] = posts[i - 1];
    for (const y of [0.05, 0.088]) {
      still.add(part(box(Math.hypot(x - px, z - pz), 0.014, 0.012), '#c87418', (x + px) / 2, y, (z + pz) / 2, -Math.atan2(z - pz, x - px)));
    }
  });
  for (const [x, z] of scatter(r, 0.17, 0.4, 0.78)) {
    const y = hillHeight(x, z);
    if (r() < 0.5) still.add(part(cone(0.022, 0.05, 4), '#1f9a00', x, y + 0.02, z));
    else if (r() < 0.45) still.add(part(ico(0.014), r() < 0.5 ? '#ffffff' : '#ff2fa0', x, y + 0.012, z));
  }
}

// ---------- ore
/** A craggy peak: snow on top, rock banded and speckled below. */
function peak(r, radius, height) {
  const g = new THREE.ConeGeometry(radius, height, 11, 7).toNonIndexed();
  const p = g.attributes.position;
  const jitter = (i) => {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > height / 2 - 0.001 || y < -height / 2 + 0.001) return;
    // Keyed on position, so faces sharing a corner stay joined.
    const k = Math.sin(x * 91.7 + z * 47.3 + y * 33.1);
    const j = Math.sin(x * 37.1 - z * 83.9 + y * 61.7);
    p.setXYZ(i, x * (1 + k * 0.24), y + j * height * 0.045, z * (1 + k * 0.24));
  };
  for (let i = 0; i < p.count; i++) jitter(i);
  const shades = ['#5a6784', '#48546f', '#6d7b9b', '#3c465e'].map((c) => new THREE.Color(c));
  const snow = [new THREE.Color('#ffffff'), new THREE.Color('#dcebff')];
  const col = [];
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3 / height + 0.5;
    const c = y + (r() - 0.5) * 0.2 > 0.66 ? snow[r() < 0.7 ? 0 : 1] : shades[Math.floor(r() * shades.length)];
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return mesh(g, bakedMat, 0, height / 2, 0);
}

function mountains(r, still, live) {
  for (const [x, z, rad, h] of [[-0.24, -0.53, 0.31, 0.62], [0.28, -0.52, 0.27, 0.48], [0.04, -0.68, 0.19, 0.42],
    [-0.62, -0.14, 0.18, 0.3], [0.64, 0.02, 0.19, 0.34], [0.55, 0.34, 0.13, 0.19]]) {
    const o = peak(r, rad, h);
    o.position.x = x; o.position.z = z; o.rotation.y = r() * TAU;
    still.add(o);
  }
  // The mine: a rock face, a timbered doorway, rails and a loaded cart.
  const mine = at(new THREE.Group(), -0.46, 0, 0.28, 0.42);
  mine.scale.setScalar(1.28);
  still.add(mine);
  const crag = peak(r, 0.23, 0.33);
  crag.position.z = -0.08;
  mine.add(crag);
  mine.add(part(box(0.19, 0.17, 0.14), '#48546f', 0, 0.085, 0.03));
  mine.add(part(box(0.115, 0.125, 0.012), '#0b0d12', 0, 0.062, 0.102));
  for (const x of [-0.072, 0.072]) mine.add(part(box(0.03, 0.15, 0.035), '#c06a10', x, 0.075, 0.11));
  mine.add(part(box(0.21, 0.032, 0.045), '#d87c18', 0, 0.162, 0.112));
  for (const x of [-0.032, 0.032]) mine.add(part(box(0.01, 0.008, 0.27), '#d5dbe6', x, 0.012, 0.23));
  for (let z = 0.13; z < 0.36; z += 0.045) mine.add(part(box(0.11, 0.006, 0.018), '#7a4008', 0, 0.005, z));
  const cart = at(new THREE.Group(), 0, 0, 0.27);
  mine.add(cart);
  cart.add(part(box(0.1, 0.055, 0.11), '#2a3040', 0, 0.062, 0));
  cart.add(part(box(0.115, 0.012, 0.125), '#9aa6bc', 0, 0.094, 0));
  for (const x of [-0.052, 0.052]) {
    for (const z of [-0.035, 0.035]) {
      const wheel = part(cyl(0.022, 0.022, 0.012, 9), '#14161c', x, 0.03, z);
      wheel.rotation.z = Math.PI / 2;
      cart.add(wheel);
    }
  }
  for (const [x, z, c] of [[-0.022, -0.02, '#c8d6ee'], [0.025, 0.01, '#ffc531'], [-0.008, 0.03, '#8fa4cc'], [0.004, -0.012, '#ffd75a']]) {
    cart.add(part(ico(0.028), c, x, 0.112, z));
  }
  // Loose ore that catches the light.
  const gold = mat('#ffd76a', { metalness: 0.5, roughness: 0.25, emissive: '#8a5c00' });
  const silver = mat('#e6f0ff', { metalness: 0.5, roughness: 0.2, emissive: '#35507a' });
  for (const [x, z, m] of [[0.22, 0.62, gold], [0.29, 0.57, silver], [0.55, 0.12, gold], [-0.6, 0.05, silver]]) {
    live.add(mesh(ico(0.034), m, x, 0.028, z));
  }
  for (const [x, z] of scatter(r, 0.2, 0.45, 0.78)) {
    if (z < -0.05 || (x < -0.15 && z > 0.15) || Math.hypot(x, z - 0.57) < 0.14) continue;
    const rock = part(ico(0.025 + r() * 0.035), r() < 0.5 ? '#48546f' : '#6d7b9b', x, 0.018, z);
    rock.rotation.set(r() * 3, r() * 3, r() * 3);
    still.add(rock);
  }
}

// ---------- desert
/** A crescent dune: a long gentle face up to a sharp crest, then a steep lee side. */
function dune(length, width, height, color) {
  const g = new THREE.PlaneGeometry(1, 1, 14, 6).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, v = p.getY(i) + 0.5;           // u: -1..1 along, v: 0..1 across
    const taper = Math.max(0, 1 - u * u);
    const rise = v < 0.66 ? (v / 0.66) ** 1.6 : Math.max(0, (1 - v) / 0.34);
    p.setXYZ(i, (u * length) / 2, rise * taper * height, (0.5 - v) * width * (0.35 + 0.65 * taper) + u * u * width * 0.5);
  }
  return mesh(g, mat(color, { side: THREE.DoubleSide }));
}

function cactus(r) {
  const g = new THREE.Group();
  const limb = (rad, h, x, y, z = 0) => {
    g.add(part(cyl(rad, rad, h, 8), '#00b038', x, y, z));
    g.add(part(ico(rad, 1), '#14c848', x, y + h / 2, z));
  };
  limb(0.038, 0.25, 0, 0.125);
  g.add(part(box(0.08, 0.036, 0.036), '#00b038', 0.052, 0.11, 0));
  limb(0.022, 0.1, 0.09, 0.16);
  g.add(part(box(0.07, 0.036, 0.036), '#00b038', -0.048, 0.165, 0));
  limb(0.022, 0.08, -0.08, 0.205);
  g.add(part(ico(0.018), '#ff2f8a', 0, 0.29, 0));
  g.scale.setScalar(0.85 + r() * 0.3);
  return g;
}

function palm(r, height) {
  const g = new THREE.Group();
  const lean = 0.09;
  for (let i = 0; i < 5; i++) {
    const k = i / 5;
    g.add(part(cyl(0.02, 0.028, height / 5 + 0.012, 6), i % 2 ? '#a86414' : '#8a4c0a', lean * k * k, k * height + height / 10, 0));
  }
  const top = at(new THREE.Group(), lean * 0.8, height + 0.01, 0);
  g.add(top);
  for (let i = 0; i < 7; i++) {
    const frond = at(new THREE.Group(), 0, 0, 0, (i / 7) * TAU + r() * 0.4);
    const inner = part(box(0.11, 0.008, 0.055), '#10a828', 0.055, 0.012, 0);
    inner.rotation.z = 0.22;
    const tip = part(cone(0.028, 0.11, 4), '#28c838', 0.152, -0.006, 0);
    tip.rotation.z = -Math.PI / 2 - 0.45;
    tip.scale.z = 0.25;
    frond.add(inner, tip);
    top.add(frond);
  }
  for (const [x, z] of [[0.02, 0.015], [-0.018, 0.018], [0, -0.022]]) top.add(part(ico(0.022), '#7a3c00', x, -0.02, z));
  return g;
}

function pyramid(size, layers) {
  const g = new THREE.Group();
  for (let i = 0; i < layers; i++) {
    const w = size * (1 - i / layers);
    g.add(part(box(w, 0.05, w), i % 2 ? '#f0a420' : '#ffba38', 0, 0.025 + i * 0.05, 0));
  }
  g.add(part(cone(size / layers * 0.72, 0.07, 4), '#fff3b0', 0, layers * 0.05 + 0.035, 0, Math.PI / 4));
  return g;
}

function desert(r, still) {
  for (const [x, z, len, ry] of [[-0.42, -0.42, 0.52, 0.6], [0.5, 0.18, 0.44, -1.2], [-0.2, 0.34, 0.4, 0.15], [0.16, -0.6, 0.36, -0.3]]) {
    still.add(at(dune(len, len * 0.6, len * 0.24, '#ffbe34'), x, 0.004, z, ry));
  }
  still.add(at(pyramid(0.36, 7), 0.22, 0, -0.34, 0.6));
  still.add(at(pyramid(0.2, 4), 0.55, 0, -0.18, 0.6));
  // The oasis.
  const pool = part(cyl(0.17, 0.17, 0.012, 16), '#2ab41a', -0.46, 0.008, 0.05);
  pool.scale.z = 0.75;
  const water = part(cyl(0.13, 0.13, 0.016, 16), '#00b8ff', -0.46, 0.012, 0.05);
  water.scale.z = 0.72;
  still.add(pool, water);
  still.add(at(palm(r, 0.34), -0.55, 0, -0.08, 2.6));
  still.add(at(palm(r, 0.25), -0.32, 0, -0.04, 0.5));
  for (const [x, z] of [[0.48, 0.44], [-0.44, 0.48], [0.68, -0.02]]) still.add(at(cactus(r), x, 0, z, r() * 0.8 - 0.4));
  // Bleached bones.
  still.add(part(ico(0.042, 1), '#fff8e8', 0.3, 0.034, 0.48));
  still.add(part(box(0.038, 0.026, 0.038), '#fff8e8', 0.3, 0.016, 0.52));
  for (const x of [-0.016, 0.016]) still.add(part(ico(0.01), '#3a2408', 0.3 + x, 0.042, 0.516));
  for (const x of [-0.04, 0.04]) {
    const horn = part(cone(0.012, 0.075, 5), '#fff8e8', 0.3 + x * 1.3, 0.066, 0.475);
    horn.rotation.z = -x * 20;
    still.add(horn);
  }
  for (const [x, z] of scatter(r, 0.3, 0.3, 0.78)) still.add(part(ico(0.016 + r() * 0.016), '#c47a1a', x, 0.01, z));
}

function windmill(r) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.07, 0.11, 0.3, 8), mat('#fff6e0'), 0, 0.15, 0));
  g.add(mesh(cone(0.1, 0.11, 8), mat('#e50000'), 0, 0.355, 0));
  g.add(part(box(0.045, 0.075, 0.015), '#7a3d08', 0, 0.038, 0.104));
  const hub = new THREE.Group();
  hub.position.set(0, 0.28, 0.095);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.add(mesh(box(0.016, 0.22, 0.008), mat('#6b3a12'), 0, 0.11, 0));
    arm.add(mesh(box(0.062, 0.155, 0.006), mat('#ffffff'), 0.037, 0.135, 0));
    arm.rotation.z = (i * Math.PI) / 2;
    hub.add(arm);
  }
  g.add(hub);
  g.userData.spin = { obj: hub, axis: 'z', speed: 0.9 + r() * 0.5 };
  return g;
}

const SCENES = { forest, fields, hills, pasture, mountains, desert };

/**
 * Decorations for one tile, in tile-local space with y = 0 on the surface.
 * Returns { group, animated } where animated objects carry userData the scene ticks.
 */
export function terrainProps(terrain, seed) {
  const r = rand(seed);
  const g = new THREE.Group();
  const animated = [];
  if (SCENES[terrain]) {
    const still = new THREE.Group();   // baked into one mesh
    const live = new THREE.Group();    // moves, glows or is instanced
    SCENES[terrain](r, still, live, animated);
    if (still.children.length) g.add(bake(still));
    g.add(live);
  } else if (terrain === 'unknown') {
    for (const [x, z] of [[0, 0], [0.4, 0.2], [-0.4, 0.22], [0.2, -0.4], [-0.25, -0.35], [0, 0.45]]) {
      const c = mesh(ico(0.27, 1), mat('#eef4fb', { roughness: 1 }), x, 0.07, z);
      c.scale.y = 0.5;
      c.userData.drift = { phase: r() * TAU, y: 0.07 };
      g.add(c);
      animated.push(c);
    }
  }
  return { group: g, animated };
}

// ---------------------------------------------------------------- player pieces
export function playerMat(hex) {
  return mat(hex, { roughness: 0.5, metalness: 0, emissive: hex, emissiveIntensity: 0.12 });
}

/** A darker version of a player colour, for roofs, so buildings read as two-tone. */
function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

export const outlineMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide });
/** A pale rim around a piece, so it reads against any terrain, including its own colour. */
function outlined(m, grow = 1.13) {
  const o = new THREE.Mesh(m.geometry, outlineMat);
  o.scale.setScalar(grow);
  m.add(o);
  return m;
}

function gable(w, h, d) {
  return geo(`g${w},${h},${d}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return g;
  });
}

export function settlement(color) {
  const g = new THREE.Group();
  const body = playerMat(color);
  g.add(outlined(mesh(box(0.25, 0.17, 0.2), body, 0, 0.085, 0)));
  g.add(outlined(mesh(gable(0.31, 0.15, 0.24), playerMat(shade(color, 0.7)), 0, 0.17, 0), 1.09));
  g.add(mesh(box(0.05, 0.09, 0.012), mat('#3a2414'), 0, 0.048, 0.106));
  const glass = mat('#ffe9a3', { emissive: '#ffcc55', emissiveIntensity: 0.9 });
  for (const x of [-0.077, 0.077]) g.add(mesh(box(0.038, 0.038, 0.012), glass, x, 0.095, 0.106));
  g.add(mesh(box(0.035, 0.09, 0.035), mat('#e8e0d0'), 0.07, 0.27, -0.04));
  g.scale.setScalar(1.12);
  return g;
}

export function city(color) {
  const g = new THREE.Group();
  const body = playerMat(color);
  const roof = playerMat(shade(color, 0.68));
  const glass = mat('#ffe9a3', { emissive: '#ffcc55', emissiveIntensity: 1 });
  g.add(outlined(mesh(box(0.38, 0.19, 0.24), body, 0.02, 0.095, 0), 1.09));
  g.add(outlined(mesh(box(0.16, 0.38, 0.17), body, -0.1, 0.19, -0.02), 1.1));
  g.add(outlined(mesh(cone(0.14, 0.17, 4), roof, -0.1, 0.465, -0.02), 1.12));
  g.children[2].rotation.y = Math.PI / 4;
  g.add(outlined(mesh(gable(0.27, 0.12, 0.27), roof, 0.1, 0.19, 0), 1.09));
  for (const [x, y, z] of [[-0.1, 0.29, 0.07], [-0.1, 0.19, 0.07], [0.04, 0.1, 0.126], [0.14, 0.1, 0.126]]) {
    g.add(mesh(box(0.035, 0.045, 0.012), glass, x, y, z));
  }
  g.add(mesh(cyl(0.006, 0.006, 0.14, 4), mat('#dddddd'), -0.1, 0.6, -0.02));
  g.add(mesh(box(0.09, 0.055, 0.008), body, -0.052, 0.64, -0.02));
  g.scale.setScalar(1.1);
  return g;
}

export function road(color, length) {
  const g = new THREE.Group();
  g.add(outlined(mesh(box(length, 0.075, 0.11), playerMat(color), 0, 0.038, 0), 1.04));
  g.children[0].children[0].scale.set(1.03, 1.25, 1.24);
  return g;
}

export function robber() {
  const g = new THREE.Group();
  if (look.robber.id === 'dragon') {
    const scale = mat('#c4001a', { roughness: 0.5 }), wing = mat('#ff7a00');
    const body = mesh(ico(0.15, 1), scale, 0, 0.17, 0); body.scale.set(1, 1.1, 1.25); g.add(body);
    g.add(mesh(ico(0.095, 1), scale, 0, 0.38, 0.12));
    g.add(mesh(cone(0.05, 0.14, 5), scale, 0, 0.36, 0.24)).children.at(-1).rotation.x = Math.PI / 2;
    for (const x of [-1, 1]) {
      const w = mesh(cone(0.16, 0.3, 3), wing, x * 0.2, 0.33, -0.04); w.rotation.z = -x * 1.1; w.scale.z = 0.18; g.add(w);
      g.add(mesh(cone(0.022, 0.09, 5), mat('#ffe27a'), x * 0.05, 0.49, 0.1));
      g.add(mesh(ico(0.018), mat('#ffff33', { emissive: '#ffee00', emissiveIntensity: 2 }), x * 0.045, 0.41, 0.2));
    }
    return g;
  }
  if (look.robber.id === 'pirate') {
    const coat = mat('#8b0a1e'), black = mat('#111119');
    g.add(mesh(cyl(0.09, 0.16, 0.28, 9), coat, 0, 0.16, 0));
    g.add(mesh(cyl(0.18, 0.18, 0.035, 12), black, 0, 0.018, 0));
    g.add(mesh(ico(0.095, 1), mat('#e8a070'), 0, 0.38, 0));
    g.add(mesh(cyl(0.17, 0.17, 0.025, 10), black, 0, 0.455, 0));
    g.add(mesh(cyl(0.07, 0.11, 0.11, 8), black, 0, 0.52, 0));
    g.add(mesh(box(0.045, 0.045, 0.02), mat('#ffffff'), 0, 0.52, 0.095));
    g.add(mesh(box(0.05, 0.035, 0.015), black, -0.035, 0.395, 0.09));
    return g;
  }
  const cloak = mat('#232433', { roughness: 0.6 });
  g.add(mesh(cyl(0.085, 0.17, 0.32, 9), cloak, 0, 0.18, 0));
  g.add(mesh(cyl(0.2, 0.2, 0.035, 12), mat('#14151f'), 0, 0.018, 0));
  g.add(mesh(ico(0.11, 1), cloak, 0, 0.4, 0));
  g.add(mesh(cone(0.085, 0.14, 8), cloak, 0, 0.5, -0.02));
  g.add(mesh(ico(0.062, 1), mat('#0a0a10'), 0, 0.39, 0.065));
  const eye = mat('#ff5a3c', { emissive: '#ff3a1c', emissiveIntensity: 2.2 });
  g.add(mesh(ico(0.015), eye, -0.026, 0.4, 0.122));
  g.add(mesh(ico(0.015), eye, 0.026, 0.4, 0.122));
  return g;
}

export function boat(sailColor) {
  const g = new THREE.Group();
  const hull = mesh(box(0.34, 0.075, 0.14), mat('#7a4a26'), 0, 0.04, 0);
  g.add(hull);
  const bow = mesh(cone(0.07, 0.13, 4), mat('#7a4a26'), 0.23, 0.04, 0);
  bow.rotation.z = -Math.PI / 2;
  g.add(bow);
  g.add(mesh(cyl(0.01, 0.01, 0.36, 5), mat('#c9a172'), 0, 0.25, 0));
  const sail = mesh(box(0.012, 0.2, 0.21), mat(sailColor, { roughness: 1, emissive: sailColor, emissiveIntensity: 0.18 }), 0.014, 0.28, 0);
  g.add(sail);
  return g;
}

/** A skull and crossbones on the owner's colour. */
function jollyRoger(color) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 80;
  const x = c.getContext('2d');
  x.fillStyle = color;
  x.fillRect(0, 0, 128, 80);
  const c3 = new THREE.Color(color);
  const ink = c3.r * 0.3 + c3.g * 0.6 + c3.b * 0.1 > 0.4 ? '#111111' : '#ffffff';
  x.strokeStyle = x.fillStyle = ink;
  x.lineWidth = 9;
  x.lineCap = 'round';
  x.beginPath(); x.moveTo(38, 46); x.lineTo(90, 70); x.moveTo(90, 46); x.lineTo(38, 70); x.stroke();
  x.beginPath(); x.arc(64, 30, 21, 0, TAU); x.fill();
  x.fillRect(52, 42, 24, 14);
  x.fillStyle = color;
  for (const dx of [-9, 9]) { x.beginPath(); x.arc(64 + dx, 30, 6.5, 0, TAU); x.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A billowing square sail, `w` wide and `h` tall. */
function sail(w, h, color) {
  const g = new THREE.PlaneGeometry(w, h, 6, 4).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / w) * 2, v = (p.getY(i) / h) * 2;
    p.setZ(i, (1 - u * u * 0.8) * (1 - v * v * 0.6) * w * 0.2);
  }
  g.computeVertexNormals();
  return mesh(g, mat(color, { side: THREE.DoubleSide, roughness: 1, emissive: color, emissiveIntensity: 0.22 }));
}

/** The ship that takes over a harbour once someone builds on it. Flies `color`. */
export function pirateShip(color) {
  const g = new THREE.Group();
  const wood = mat('#4a2408'), deck = mat('#c98a3c'), trim = mat('#ffc531', { metalness: 0.3, roughness: 0.4 });
  const add = (geometry, m, x, y, z = 0) => { const o = mesh(geometry, m, x, y, z); g.add(o); return o; };
  // Hull, raised stern and pointed bow.
  add(box(0.3, 0.075, 0.15), wood, 0, 0.05);
  add(box(0.3, 0.012, 0.13), deck, 0, 0.093);
  add(box(0.32, 0.014, 0.162), trim, 0, 0.078);
  add(box(0.1, 0.12, 0.155), wood, -0.175, 0.092);
  add(box(0.11, 0.014, 0.165), trim, -0.175, 0.157);
  for (const z of [-0.045, 0, 0.045]) add(box(0.012, 0.028, 0.024), mat('#ffe27a', { emissive: '#ffcc44', emissiveIntensity: 1 }), -0.228, 0.11, z);
  const bow = add(cone(0.0755, 0.13, 4), wood, 0.213, 0.058);
  bow.rotation.z = -Math.PI / 2;
  bow.scale.z = 1.35;
  const sprit = add(cyl(0.007, 0.007, 0.16, 5), wood, 0.28, 0.13);
  sprit.rotation.z = -1.05;
  // Cannons down both sides.
  for (const x of [-0.08, 0.01, 0.1]) {
    for (const z of [-0.082, 0.082]) {
      const gun = add(cyl(0.011, 0.014, 0.035, 6), mat('#15171d'), x, 0.05, z);
      gun.rotation.x = Math.PI / 2;
    }
  }
  // Two masts, their yards turned so the sails show from any side.
  for (const [x, height, width] of [[0.075, 0.37, 0.2], [-0.085, 0.43, 0.23]]) {
    add(cyl(0.009, 0.012, height + (x < 0 ? 0.11 : 0), 6), wood, x, 0.09 + (height + (x < 0 ? 0.11 : 0)) / 2);
    const rig = new THREE.Group();
    rig.position.x = x;
    rig.rotation.y = Math.PI / 2 - 0.75;
    for (const [y, h, w] of [[0.09 + height * 0.42, height * 0.36, width], [0.09 + height * 0.77, height * 0.24, width * 0.72]]) {
      const cloth = sail(w, h, color);
      cloth.position.set(0, y, 0.012);
      const yard = mesh(cyl(0.006, 0.006, w * 1.08, 5), wood, 0, y + h / 2, 0.012);
      yard.rotation.z = Math.PI / 2;
      rig.add(cloth, yard);
    }
    g.add(rig);
  }
  const flag = new THREE.Group();
  flag.position.set(-0.085, 0.57, 0);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.125), new THREE.MeshBasicMaterial({ map: jollyRoger(color), side: THREE.DoubleSide, toneMapped: false }));
  cloth.position.x = 0.105;
  flag.add(cloth);
  g.add(flag);
  add(ico(0.014), trim, -0.085, 0.642);
  g.userData.flag = flag;
  return g;
}
