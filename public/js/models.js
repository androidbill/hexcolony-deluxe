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

/** A spot on a tile that stays clear of the number token in the middle and the corners. */
function ringSpot(r, inner = 0.48, outer = 0.74) {
  const a = r() * TAU;
  const d = inner + r() * (outer - inner);
  return [Math.cos(a) * d, Math.sin(a) * d];
}

/** Evenly scattered spots around the ring, jittered, so props never bunch on one side. */
function ringSpots(r, n, inner, outer) {
  const start = r() * TAU;
  return Array.from({ length: n }, (_, i) => {
    const a = start + (i / n) * TAU + (r() - 0.5) * (TAU / n) * 0.7;
    const d = inner + r() * (outer - inner);
    return [Math.cos(a) * d, Math.sin(a) * d];
  });
}

// ---------------------------------------------------------------- terrain
export const TERRAIN_LOOK = {
  forest:    { top: '#008c14', side: '#7a3f10' },
  hills:     { top: '#f04400', side: '#a82400' },
  pasture:   { top: '#35d000', side: '#7a4a10' },
  fields:    { top: '#ffc800', side: '#b07000' },
  mountains: { top: '#5f78a8', side: '#2f4474' },
  desert:    { top: '#ffdc73', side: '#c98a20' },
  unknown:   { top: '#a9cbee', side: '#5d86b8' },
};

function pine(r, x, z) {
  const g = new THREE.Group();
  const s = 0.75 + r() * 0.55;
  const green = (look.theme.pines || ['#006b00', '#008200', '#005a0a', '#009212'])[Math.floor(r() * 4)];
  g.add(mesh(cyl(0.022, 0.03, 0.09, 5), mat('#6b3300'), 0, 0.045, 0));
  g.add(mesh(cone(0.125, 0.19), mat(green), 0, 0.17, 0));
  g.add(mesh(cone(0.1, 0.17), mat(green), 0, 0.25, 0));
  g.add(mesh(cone(0.07, 0.14), mat(green), 0, 0.33, 0));
  g.position.set(x, 0, z);
  g.scale.setScalar(s);
  g.rotation.y = r() * TAU;
  return g;
}

function sheep(r) {
  const g = new THREE.Group();
  const wool = mat('#ffffff', { roughness: 1 });
  const dark = mat('#141414');
  g.add(mesh(ico(0.08, 1), wool, 0, 0.1, 0));
  g.add(mesh(ico(0.06, 1), wool, -0.055, 0.11, 0));
  g.add(mesh(ico(0.042, 1), dark, 0.095, 0.13, 0));
  for (const [x, z] of [[0.045, 0.035], [0.045, -0.035], [-0.06, 0.035], [-0.06, -0.035]]) {
    g.add(mesh(box(0.018, 0.06, 0.018), dark, x, 0.03, z));
  }
  g.scale.setScalar(0.95 + r() * 0.25);
  return g;
}

function mountain(x, z, radius, height, r) {
  const g = new THREE.Group();
  const rock = new THREE.ConeGeometry(radius, height, 7, 3);
  const p = rock.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (Math.abs(y) < height / 2 - 0.001) {
      // Jitter keyed on position, so the duplicated seam vertices move together.
      const k = Math.sin(p.getX(i) * 91.7 + p.getZ(i) * 47.3 + y * 33.1);
      p.setX(i, p.getX(i) * (1 + k * 0.18));
      p.setZ(i, p.getZ(i) * (1 + k * 0.18));
    }
  }
  rock.computeVertexNormals();
  g.add(mesh(rock, mat('#445c90'), 0, height / 2, 0));
  const capH = height * 0.34;
  g.add(mesh(new THREE.ConeGeometry(radius * 0.37, capH, 7), mat('#ffffff', { roughness: 0.6 }), 0, height - capH / 2 + 0.008, 0));
  g.position.set(x, 0, z);
  g.rotation.y = r() * TAU;
  return g;
}

function windmill(r) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.07, 0.11, 0.3, 8), mat('#fff6e0'), 0, 0.15, 0));
  g.add(mesh(cone(0.1, 0.11, 8), mat('#e50000'), 0, 0.355, 0));
  const hub = new THREE.Group();
  hub.position.set(0, 0.28, 0.095);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.add(mesh(box(0.014, 0.21, 0.008), mat('#6b4a2e'), 0, 0.105, 0));
    arm.add(mesh(box(0.06, 0.15, 0.006), mat('#fbf5e4'), 0.035, 0.13, 0));
    arm.rotation.z = (i * Math.PI) / 2;
    hub.add(arm);
  }
  g.add(hub);
  g.userData.spin = { obj: hub, axis: 'z', speed: 0.7 + r() * 0.5 };
  return g;
}

function cactus(r) {
  const g = new THREE.Group();
  const green = mat('#00a82d');
  g.add(mesh(cyl(0.035, 0.04, 0.26, 7), green, 0, 0.13, 0));
  g.add(mesh(box(0.08, 0.035, 0.035), green, 0.055, 0.12, 0));
  g.add(mesh(cyl(0.022, 0.022, 0.1, 6), green, 0.09, 0.165, 0));
  g.add(mesh(box(0.07, 0.035, 0.035), green, -0.05, 0.17, 0));
  g.add(mesh(cyl(0.022, 0.022, 0.08, 6), green, -0.08, 0.205, 0));
  g.scale.setScalar(0.8 + r() * 0.4);
  g.rotation.y = r() * TAU;
  return g;
}

/**
 * Decorations for one tile, in tile-local space with y = 0 on the surface.
 * Returns { group, animated } where animated objects carry userData the scene ticks.
 */
export function terrainProps(terrain, seed) {
  const r = rand(seed);
  const g = new THREE.Group();
  const animated = [];
  const put = (o, x, z, y = 0) => { o.position.set(x, y, z); g.add(o); return o; };

  if (terrain === 'forest') {
    for (const [x, z] of ringSpots(r, 13, 0.5, 0.74)) g.add(pine(r, x, z));
    for (const [x, z] of ringSpots(r, 6, 0.44, 0.6)) g.add(pine(r, x, z));
  } else if (terrain === 'pasture') {
    for (const [x, z] of ringSpots(r, 4, 0.5, 0.68)) {
      const s = sheep(r);
      s.rotation.y = r() * TAU;
      put(s, x, z);
      s.userData.graze = { phase: r() * TAU, base: s.rotation.y };
      animated.push(s);
    }
    for (const [x, z] of ringSpots(r, 8, 0.45, 0.76)) {
      put(mesh(ico(0.035), mat('#1fa800')), x, z, 0.02);
    }
    for (let i = 0; i < 14; i++) {
      const [x, z] = ringSpot(r, 0.42, 0.78);
      put(mesh(ico(0.012), mat(r() < 0.5 ? '#ffffff' : '#ff2fa0')), x, z, 0.012);
    }
  } else if (terrain === 'fields') {
    // Furrowed rows of standing wheat.
    const stalk = geo('stalk', () => new THREE.ConeGeometry(0.02, 0.12, 4));
    const spots = [];
    for (let zz = -0.72; zz <= 0.72; zz += 0.105) {
      for (let xx = -0.72; xx <= 0.72; xx += 0.062) {
        const d = Math.hypot(xx, zz);
        if (d < 0.46 || d > 0.76) continue;
        if (xx > 0.1 && zz < -0.25) continue;            // room for the windmill
        spots.push([xx + (r() - 0.5) * 0.03, zz + (r() - 0.5) * 0.02]);
      }
    }
    const inst = new THREE.InstancedMesh(stalk, mat('#ffe100'), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    spots.forEach(([x, z], i) => {
      e.set((r() - 0.5) * 0.3, r() * TAU, (r() - 0.5) * 0.3);
      const s = 0.75 + r() * 0.5;
      m.compose(new THREE.Vector3(x, 0.055 * s, z), q.setFromEuler(e), new THREE.Vector3(s, s, s));
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    g.add(inst);
    const mill = windmill(r);
    put(mill, 0.38, -0.46);
    mill.rotation.y = -0.35;
    animated.push(mill);
    for (const [x, z] of [[-0.5, 0.4], [-0.62, 0.22]]) {
      const bale = mesh(cyl(0.06, 0.06, 0.09, 9), mat('#ff9d00'), x, 0.06, z);
      bale.rotation.z = Math.PI / 2;
      bale.rotation.y = r();
      g.add(bale);
    }
  } else if (terrain === 'hills') {
    for (const [x, z] of ringSpots(r, 3, 0.54, 0.64)) {
      const mound = mesh(ico(0.19, 1), mat('#d83400'), x, -0.02, z);
      mound.scale.set(1.2, 0.75 + r() * 0.4, 1);
      mound.rotation.y = r() * TAU;
      g.add(mound);
    }
    // A stack of fired bricks and a kiln with smoke.
    const stack = new THREE.Group();
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 3 - row; i++) {
        stack.add(mesh(box(0.09, 0.045, 0.055), mat(row % 2 ? '#ff2a00' : '#d40000'), (i - (2 - row) / 2) * 0.098, 0.025 + row * 0.047, 0));
      }
    }
    stack.rotation.y = r() * 0.6 - 0.3;
    put(stack, -0.05, 0.6);
    const kiln = new THREE.Group();
    kiln.add(mesh(cyl(0.085, 0.12, 0.17, 8), mat('#b81c00'), 0, 0.085, 0));
    kiln.add(mesh(cyl(0.035, 0.05, 0.1, 7), mat('#7a1000'), 0, 0.21, 0));
    kiln.add(mesh(box(0.05, 0.06, 0.02), mat('#ffb347', { emissive: '#ff7a1a', emissiveIntensity: 1.4 }), 0, 0.045, 0.108));
    const puffs = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(ico(0.04, 1), new THREE.MeshStandardMaterial({ color: '#eee6de', transparent: true, opacity: 0.7, depthWrite: false }));
      p.userData.offset = i / 3;
      puffs.add(p);
    }
    puffs.position.y = 0.27;
    puffs.userData.smoke = true;
    kiln.add(puffs);
    animated.push(puffs);
    put(kiln, 0.34, -0.52);
  } else if (terrain === 'mountains') {
    g.add(mountain(-0.14, -0.56, 0.28, 0.5, r));
    g.add(mountain(0.28, -0.5, 0.23, 0.37, r));
    g.add(mountain(-0.55, -0.22, 0.19, 0.28, r));
    g.add(mountain(0.6, 0.18, 0.15, 0.22, r));
    for (const [x, z] of ringSpots(r, 7, 0.5, 0.72)) {
      if (z < -0.1) continue;
      const rock = mesh(ico(0.03 + r() * 0.04), mat('#4c6498'), x, 0.02, z);
      rock.rotation.set(r() * 3, r() * 3, r() * 3);
      g.add(rock);
    }
    // The mine entrance.
    const mine = new THREE.Group();
    mine.add(mesh(box(0.14, 0.1, 0.06), mat('#22262d'), 0, 0.05, 0));
    for (const x of [-0.075, 0.075]) mine.add(mesh(box(0.025, 0.13, 0.075), mat('#a84f00'), x, 0.065, 0));
    mine.add(mesh(box(0.2, 0.028, 0.08), mat('#a84f00'), 0, 0.14, 0));
    put(mine, -0.3, 0.55);
    put(mesh(ico(0.035), mat('#ffd76a', { metalness: 0.5, roughness: 0.3, emissive: '#7a5200' })), -0.1, 0.62, 0.025);
  } else if (terrain === 'desert') {
    for (const [x, z] of ringSpots(r, 4, 0.35, 0.6)) {
      const dune = mesh(ico(0.22, 1), mat('#ffc94a'), x, -0.02, z);
      dune.scale.set(1.3, 0.22, 0.7);
      dune.rotation.y = 0.5;
      g.add(dune);
    }
    for (const [x, z] of ringSpots(r, 4, 0.52, 0.72)) put(cactus(r), x, z);
    for (const [x, z] of ringSpots(r, 3, 0.4, 0.68)) put(mesh(ico(0.035), mat('#c47a1a')), x, z, 0.02);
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
