// The 3D island: sea, sky, tiles, pieces, camera, dice and tap handling.
// It draws whatever game state it is given and reports taps; it knows no rules.

import * as THREE from '../vendor/three/three.module.min.js';
import { HEXES, VERTS, EDGES, edgeOutward, pips, isRed } from '../board.js';
import * as M from './models.js';
import { longestTrail, runWindow, drawArmyColours, SWEEP_SECONDS, FADE_SECONDS, HOIST_SECONDS } from './awards.js';
import { look as cosmetics } from './content.js';
import { RES_ICON, RES_COLOR } from './icons.js';

const Y = M.TILE_TOP;
const TAU = Math.PI * 2;
const TOKEN_LIFT = 0.09;
const PITCH = 0.92;                  // camera elevation, radians from the horizon
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const backOut = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

const canvasTex = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// The 3D board uses purer colours than the menus and cards: the player's colour and each
// resource are swapped for their boldest version as they are drawn.
const VIVID_PLAYER = {
  '#ff4d4f': '#ff0000', '#35c4ff': '#0080ff', '#ffd52b': '#ffe600', '#9ef01a': '#4cff00',
  '#13e3c8': '#00e6c3', '#b06cff': '#8c00ff', '#ff5cb8': '#ff008c', '#f4f7fb': '#ffffff',
  '#93a7bd': '#5c7fb0', '#c8802e': '#e06600', '#2a3444': '#101010',
};
const vivid = (hex) => VIVID_PLAYER[hex?.toLowerCase()] || hex;
const VIVID_RES = { wood: '#009e18', brick: '#ff2a00', sheep: '#45e000', wheat: '#ffd000', ore: '#4a6cc0', any: '#0090ff' };

const iconImages = {};
const iconsReady = Promise.all(Object.entries(RES_ICON).map(([k, s]) => new Promise((done) => {
  const img = new Image();
  img.onload = img.onerror = () => done();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.replace('<svg ', '<svg width="128" height="128" '))}`;
  iconImages[k] = img;
})));

function tokenTexture(num) {
  return canvasTex(256, 256, (x) => {
    const grd = x.createRadialGradient(104, 92, 20, 128, 128, 128);
    grd.addColorStop(0, '#fffaea'); grd.addColorStop(1, '#ecd8ab');
    x.fillStyle = grd;
    x.beginPath(); x.arc(128, 128, 126, 0, TAU); x.fill();
    x.strokeStyle = '#a9844a'; x.lineWidth = 8;
    x.beginPath(); x.arc(128, 128, 118, 0, TAU); x.stroke();
    const hot = isRed(num);
    x.fillStyle = hot ? '#e60000' : '#111111';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `800 ${hot ? 140 : 128}px Georgia, "Times New Roman", serif`;
    x.fillText(String(num), 128, 112);
    const n = pips(num);
    for (let i = 0; i < n; i++) {
      x.beginPath(); x.arc(128 + (i - (n - 1) / 2) * 27, 198, 10, 0, TAU); x.fill();
    }
  });
}

function portTexture(kind) {
  return canvasTex(256, 256, (x) => {
    x.fillStyle = 'rgba(9,28,48,0.92)';
    x.beginPath(); x.arc(128, 128, 120, 0, TAU); x.fill();
    x.lineWidth = 12; x.strokeStyle = VIVID_RES[kind];
    x.beginPath(); x.arc(128, 128, 118, 0, TAU); x.stroke();
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    if (kind === 'any') {
      x.font = '800 100px system-ui, sans-serif';
      x.fillText('3:1', 128, 134);
    } else {
      const img = iconImages[kind];
      if (img?.width) x.drawImage(img, 58, 26, 140, 140);
      x.font = '800 62px system-ui, sans-serif';
      x.fillText('2:1', 128, 200);
    }
  });
}

// ---------------------------------------------------------------- sea
const WATER_VERT = `
  uniform float uTime;
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    w.y += sin(w.x * 1.3 + uTime * 0.9) * 0.018 + sin(w.z * 1.7 - uTime * 1.1) * 0.016;
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const WATER_FRAG = `
  precision highp float;
  uniform float uTime;
  uniform vec3 uDeep, uMid, uShallow;
  uniform vec2 uHex[64];
  uniform int uCount;
  varying vec3 vWorld;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec2 p = vWorld.xz;
    float d = 100.0;
    for (int i = 0; i < 64; i++) {
      if (i >= uCount) break;
      d = min(d, length(p - uHex[i]));
    }
    float shore = d - 1.02;
    vec3 col = mix(uShallow, uMid, smoothstep(0.0, 0.85, shore));
    col = mix(col, uDeep, smoothstep(0.7, 4.5, shore));

    float a = noise(p * 1.7 + vec2(uTime * 0.16, uTime * 0.11));
    float b = noise(p * 2.9 - vec2(uTime * 0.13, -uTime * 0.19));
    float ripple = abs(a - b);
    col += vec3(0.10, 0.16, 0.17) * smoothstep(0.07, 0.0, ripple) * 0.3;
    col *= 0.92 + 0.16 * noise(p * 0.45 + uTime * 0.04);

    // Surf rolling in to the beach.
    float wob = noise(p * 4.0 + uTime * 0.35) * 0.09;
    float foam = smoothstep(0.17, 0.03, shore + wob - 0.04);
    float ring = smoothstep(0.05, 0.0, abs(shore + wob - 0.27 - 0.1 * sin(uTime * 0.9)));
    col = mix(col, vec3(0.93, 0.98, 1.0), clamp(foam * 0.9 + ring * 0.35, 0.0, 1.0));

    // Sun glints.
    float g = noise(p * 11.0 + uTime * 0.9) * noise(p * 13.0 - uTime * 0.7);
    col += vec3(1.0, 0.92, 0.7) * smoothstep(0.7, 0.92, g) * 0.4;

    col = mix(col, vec3(0.0, 0.03, 0.25), smoothstep(9.0, 26.0, length(p)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

const LIGHT_VERT = `
  attribute float along;
  attribute float across;
  varying float vAlong, vAcross;
  void main() {
    vAlong = along; vAcross = across;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const LIGHT_FRAG = `
  uniform vec3 uColor;
  uniform float uFrom, uTo, uSweep, uFade;
  varying float vAlong, vAcross;
  void main() {
    float run = smoothstep(uFrom - 0.08, uFrom + 0.12, vAlong) * (1.0 - smoothstep(uTo - 0.08, uTo + 0.04, vAlong));
    float wash = (1.0 - smoothstep(uSweep - 0.05, uSweep + 0.05, vAlong)) * uFade;
    float core = 1.0 - smoothstep(0.34, 0.52, abs(vAcross));
    float halo = (1.0 - abs(vAcross)) * 0.8;
    float alpha = max(run, wash) * mix(halo, 0.95, core);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core), alpha);
    #include <colorspace_fragment>
  }`;

/** A flat strip along a run of vertices, mitred at the bends, that knows how far along it each point is. */
function ribbon(verts, width) {
  const pts = verts.map((v) => [VERTS[v].x, VERTS[v].y]);
  const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  const pos = [], along = [], across = [], index = [];
  let total = 0;
  pts.forEach(([x, z], i) => {
    const before = i ? unit(x - pts[i - 1][0], z - pts[i - 1][1]) : null;
    const after = i < pts.length - 1 ? unit(pts[i + 1][0] - x, pts[i + 1][1] - z) : null;
    if (i) total += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const [tx, tz] = unit((before?.[0] || 0) + (after?.[0] || 0), (before?.[1] || 0) + (after?.[1] || 0));
    const seg = after || before;
    const reach = width / 2 / Math.max(0.5, tx * seg[0] + tz * seg[1]);
    for (const side of [-1, 1]) {
      pos.push(x - tz * reach * side, 0, z + tx * reach * side);
      along.push(total);
      across.push(side);
    }
    if (i) { const a = i * 2 - 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
  g.setIndex(index);
  return { geometry: g, total };
}

export class Board3D {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NoToneMapping;   // film tone mapping greys out bright colours

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#00286e');

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 300);
    scene.add(new THREE.HemisphereLight('#ffffff', '#4e5268', 1.12));
    const sun = this.sun = new THREE.DirectionalLight('#fff4e0', 2.7);
    sun.position.set(-7, 8.5, 4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#ffffff', 0.25);
    rim.position.set(8, 4, -8);
    scene.add(rim);

    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160, 150, 150),
      new THREE.ShaderMaterial({
        vertexShader: WATER_VERT,
        fragmentShader: WATER_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uDeep: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() },
          uCount: { value: 0 },
          uHex: { value: Array.from({ length: 64 }, () => new THREE.Vector2()) },
        },
      }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = 0.035;
    scene.add(this.water);

    this.island = new THREE.Group();
    this.pieces = new THREE.Group();
    this.marks = new THREE.Group();
    this.fx = new THREE.Group();
    scene.add(this.island, this.pieces, this.marks, this.fx);

    this.view = { target: new THREE.Vector3(), yaw: 0, zoom: 1, dist: 20, pitch: PITCH };
    this.fitDist = 20;
    this.insets = { top: 0, bottom: 0, left: 0, right: 0 };
    this.tweens = [];
    this.animated = [];
    this.numberDiscs = new Map();
    this.pieceMap = new Map();
    this.boardKey = '';
    this.marksKey = '';
    this.onTap = null;
    this.spinning = false;
    this.clock = new THREE.Clock();
    this.time = 0;

    this.restyle();
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    r.setAnimationLoop(() => this.frame());
  }

  /** Stop drawing while the other board is showing. */
  setPaused(on) {
    if (!on) this.clock.getDelta();
    this.renderer.setAnimationLoop(on ? null : () => this.frame());
  }

  /** Redraw with the equipped rewards. */
  restyle() {
    const u = this.water.material.uniforms, sea = cosmetics.theme.sea;
    if (sea) { u.uShallow.value.set(sea[0]); u.uMid.value.set(sea[1]); u.uDeep.value.set(sea[2]); }
    else { u.uShallow.value.setRGB(0, 0.68, 0.9); u.uMid.value.setRGB(0, 0.22, 0.85); u.uDeep.value.setRGB(0, 0.07, 0.48); }
    M.outlineMat.color.set(cosmetics.rim.color);
    this.boardKey = '';
  }

  /** The running light on the Longest Road, and a wash down it when it changes hands. */
  lightRoad(game, colorOf, animate) {
    const pid = game.award?.road || null;
    const verts = pid ? longestTrail(game, pid) : null;
    const key = verts ? `${pid}|${verts.join('.')}|${colorOf(pid)}` : '';
    const taken = animate && pid && pid !== this.roadHolder;
    this.roadHolder = pid;
    if (key === this.roadKey) return;
    this.roadKey = key;
    const old = this.roadLight;
    if (old) { this.fx.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh.material.dispose(); }
    this.roadLight = null;
    if (!verts) return;
    const { geometry, total } = ribbon(verts, 0.24);
    const material = new THREE.ShaderMaterial({
      vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(vivid(colorOf(pid))).lerp(new THREE.Color('#ffffff'), 0.45) },
        uFrom: { value: 0 }, uTo: { value: 0 }, uSweep: { value: -1 }, uFade: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = Y + 0.12;
    mesh.renderOrder = 1;
    this.fx.add(mesh);
    this.roadLight = { mesh, total, sweptAt: taken ? this.time : old?.sweptAt ?? -100 };
  }

  /** Flags over every building of whoever holds the Largest Army, run up when they first appear. */
  hoist(game, colorOf, animate) {
    const pid = game.award?.army || null;
    const color = pid ? vivid(colorOf(pid)) : null;
    const want = new Map();
    for (const [v, b] of Object.entries(game.bldg)) if (b.p === pid) want.set(v, `${b.t}${color}`);
    this.flags ||= new Map();
    for (const [v, f] of this.flags) {
      if (want.get(v) === f.sig) continue;
      this.fx.remove(f.group);
      f.cloth.geometry.dispose(); f.cloth.material.map.dispose(); f.cloth.material.dispose();
      this.flags.delete(v);
    }
    for (const [v, sig] of want) {
      if (this.flags.has(v)) continue;
      const city = sig[0] === 'c';
      const foot = city ? 0.3 : 0.2, top = city ? 1.12 : 0.92;
      const group = new THREE.Group();
      group.position.set(VERTS[v].x + (city ? 0.15 : 0.09), Y, VERTS[v].y);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, top - foot, 6), M.mat('#f4f1e6'));
      pole.position.y = (top + foot) / 2;
      const knob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.028, 1), M.mat('#ffc531', { emissive: '#7a5200' }));
      knob.position.y = top + 0.015;
      const map = canvasTex(192, 128, (x, w, h) => drawArmyColours(x, w, h, color));
      const geometry = new THREE.PlaneGeometry(0.39, 0.26);
      geometry.translate(0.195, -0.13, 0);             // hangs from the pole, by its top corner
      const cloth = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false }));
      group.add(pole, knob, cloth);
      this.fx.add(group);
      this.flags.set(v, { sig, group, cloth, from: foot + 0.26, top, born: animate ? this.time : -100, phase: Number(v) });
    }
  }

  /** A quick push in and back, for big moments. */
  punch() {
    const z = this.view.zoom;
    this.tween(0.6, (k) => { this.view.zoom = z * (1 - Math.sin(k * Math.PI) * 0.09); });
  }

  /** The smothered tile on a volcano island. */
  setLava(i) {
    if (this.lavaAt === i && this.lava?.parent) return;
    this.lavaAt = i;
    if (this.lava) { this.fx.remove(this.lava); this.lava.geometry.dispose(); this.lava.material.dispose(); this.lava = null; }
    if (i === undefined || i === null || !HEXES[i]) return;
    this.lava = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.12, 6), new THREE.MeshBasicMaterial({ color: '#ff3c00', transparent: true, opacity: 0.72, depthWrite: false }));
    this.lava.position.set(HEXES[i].x, Y + 0.07, HEXES[i].y);
    this.fx.add(this.lava);
  }

  // ------------------------------------------------------------ building the island
  async setBoard(board, game) {
    await iconsReady;
    const fogKey = game?.fog ? game.discovered.join('.') : '';
    const key = `${board.seed}|${board.mode}|${board.layout}|${fogKey}`;
    if (key === this.boardKey) return false;
    const fresh = this.boardKey.split('|').slice(0, 3).join('|') !== key.split('|').slice(0, 3).join('|');
    this.boardKey = key;

    this.disposeGroup(this.island);
    this.animated = [];
    this.harbours = [];
    this.numberDiscs.clear();
    const seen = game?.fog ? new Set(game.discovered) : null;

    const sand = M.mat('#ffd860');
    const beachGeo = new THREE.CylinderGeometry(1.1, 1.24, 0.14, 6);
    const tileGeo = new THREE.CylinderGeometry(0.975, 0.985, Y - 0.06, 6);
    const lipGeo = new THREE.CylinderGeometry(0.93, 0.975, 0.06, 6);

    for (const t of board.tiles) {
      const h = HEXES[t.i];
      const terrain = seen && !seen.has(t.i) ? 'unknown' : t.terrain;
      const look = { ...M.TERRAIN_LOOK[terrain] };
      if (cosmetics.theme.top?.[terrain]) look.top = cosmetics.theme.top[terrain];
      const cell = new THREE.Group();
      cell.position.set(h.x, 0, h.y);

      const beach = new THREE.Mesh(beachGeo, sand);
      beach.position.y = 0.035;
      const soil = new THREE.Mesh(tileGeo, M.mat(look.side));
      soil.position.y = (Y - 0.06) / 2;
      const rimSide = M.mat(look.top, { roughness: 0.95 });
      const ground = new THREE.MeshStandardMaterial({ map: M.groundTexture(terrain, look.top), roughness: 0.95 });
      const lip = new THREE.Mesh(lipGeo, [rimSide, ground, rimSide]);
      lip.position.y = Y - 0.03;
      for (const m of [beach, soil, lip]) { m.receiveShadow = true; m.castShadow = true; cell.add(m); }

      const props = M.terrainProps(terrain, board.seed + t.i * 7919);
      props.group.position.y = Y;
      cell.add(props.group);
      this.animated.push(...props.animated);

      if (t.num && terrain !== 'unknown') {
        const disc = new THREE.Group();
        const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.37, 0.15, 40), M.mat('#b9945a', { flatShading: false }));
        rimMesh.castShadow = true;
        const face = new THREE.Mesh(new THREE.CircleGeometry(0.34, 40), new THREE.MeshBasicMaterial({ map: tokenTexture(t.num), toneMapped: false }));
        face.rotation.x = -Math.PI / 2;
        face.position.y = 0.077;
        disc.add(rimMesh, face);
        disc.position.y = Y + TOKEN_LIFT;
        cell.add(disc);
        this.numberDiscs.set(t.i, { disc, face });
      }

      this.island.add(cell);
      if (fresh) {
        // The island rises out of the sea, tile by tile from the middle outward.
        const delay = Math.hypot(h.x, h.y) * 0.09 + (t.i % 3) * 0.03;
        cell.position.y = -1.3;
        this.tween(0.75, (k) => { cell.position.y = -1.3 * (1 - backOut(k)); }, null, delay);
      }
    }

    for (const p of board.ports) this.addPort(p);

    const u = this.water.material.uniforms;
    u.uCount.value = Math.min(64, HEXES.length);
    for (let i = 0; i < u.uCount.value; i++) u.uHex.value[i].set(HEXES[i].x, HEXES[i].y);

    const xs = VERTS.map((v) => v.x), zs = VERTS.map((v) => v.y);
    this.bounds = {
      minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
    };
    const half = Math.max(this.bounds.maxX - this.bounds.minX, this.bounds.maxZ - this.bounds.minZ) / 2 + 2;
    Object.assign(this.sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 40 });
    this.sun.shadow.camera.updateProjectionMatrix();

    if (fresh) {
      this.lightRoad({ roads: {}, bldg: {} });
      this.hoist({ bldg: {} });
      this.disposeGroup(this.pieces);
      this.pieceMap.clear();
      this.marksKey = '';
      this.disposeGroup(this.marks);
      this.recenter(true);
    }
    return true;
  }

  addPort(p) {
    const e = EDGES[p.edge];
    const out = edgeOutward(p.edge);
    const px = e.x + out.x * 0.92, pz = e.y + out.y * 0.92;

    // Two plank piers from the harbour's two corners.
    for (const vi of [p.a, p.b]) {
      const v = VERTS[vi];
      const dx = px - out.x * 0.28 - v.x, dz = pz - out.y * 0.28 - v.y;
      const len = Math.hypot(dx, dz);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(len, 0.045, 0.085), M.mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.55 }));
      pier.position.set(v.x + dx / 2, 0.11, v.y + dz / 2);
      pier.rotation.y = -Math.atan2(dz, dx);
      pier.castShadow = true;
      this.island.add(pier);
    }

    const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: portTexture(p.kind), depthTest: false, toneMapped: false }));
    badge.position.set(px, 0.78, pz);
    badge.scale.setScalar(0.56);
    badge.renderOrder = 4;
    this.island.add(badge);

    const harbour = { p, out, px, pz, badge, ship: null, holder: undefined };
    this.harbours.push(harbour);
    this.moor(harbour, null);
  }

  /** Put the right vessel in a harbour: a little boat, or the holder's pirate ship. */
  moor(h, color, animate = false) {
    if (h.holder === color) return;
    h.holder = color;
    if (h.ship) {
      this.animated.splice(this.animated.indexOf(h.ship), 1);
      this.island.remove(h.ship);
      h.ship.traverse((o) => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
        if (o.material?.isMeshBasicMaterial) { o.material.map?.dispose(); o.material.dispose(); }
      });
    }
    const ship = h.ship = color ? M.pirateShip(color) : M.boat(VIVID_RES[h.p.kind]);
    const reach = color ? 0.3 : 0.12;
    ship.position.set(h.px + h.out.x * reach, 0.03, h.pz + h.out.y * reach);
    ship.rotation.y = -Math.atan2(h.out.y, h.out.x) + Math.PI / 2;
    ship.userData.bob = { phase: h.p.edge };
    const size = color ? 2 : 1;
    ship.scale.setScalar(size);
    h.badge.position.y = color ? 1.95 : 0.78;     // clear of the masts and flag
    this.island.add(ship);
    this.animated.push(ship);
    if (color && animate) {
      this.puff(new THREE.Vector3(ship.position.x, 0.1, ship.position.z), '#ffffff', 14);
      this.tween(0.7, (k) => ship.scale.setScalar(size * Math.max(0.01, backOut(k))));
    }
  }

  // ------------------------------------------------------------ game state
  /** colorOf(pid) -> hex string. `animate` drops new pieces in. */
  sync(game, colorOf, animate = true) {
    this.setLava(game.burnt);
    this.lightRoad(game, colorOf, animate);
    this.hoist(game, colorOf, animate);
    for (const h of this.harbours || []) {
      // Neighbouring corners can't both be built on, so a harbour has one holder at most.
      const b = game.bldg[h.p.a] || game.bldg[h.p.b];
      this.moor(h, b ? vivid(colorOf(b.p)) : null, animate);
    }
    const want = new Map();
    for (const [v, b] of Object.entries(game.bldg)) want.set(`v${v}`, `${b.t}${vivid(colorOf(b.p))}`);
    for (const [e, p] of Object.entries(game.roads)) want.set(`e${e}`, `r${vivid(colorOf(p))}`);

    for (const [k, piece] of this.pieceMap) {
      if (want.get(k) !== piece.sig) {
        this.pieces.remove(piece.obj);
        this.pieceMap.delete(k);
      }
    }
    for (const [k, sig] of want) {
      if (this.pieceMap.has(k)) continue;
      const i = Number(k.slice(1));
      const color = sig.slice(1);
      let obj;
      if (k[0] === 'e') {
        const e = EDGES[i], a = VERTS[e.a], b = VERTS[e.b];
        obj = M.road(color, 0.7);
        obj.position.set(e.x, Y + 0.02, e.y);
        obj.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      } else {
        const v = VERTS[i];
        obj = sig[0] === 'c' ? M.city(color) : M.settlement(color);
        obj.position.set(v.x, Y + 0.02, v.y);
      }
      this.pieces.add(obj);
      this.pieceMap.set(k, { obj, sig });
      if (animate) this.dropIn(obj);
    }

    // The robber.
    if (game.robber >= 0 && HEXES[game.robber]) {
      const h = HEXES[game.robber];
      const to = new THREE.Vector3(h.x, Y, h.y + 0.56);
      if (!this.robber || !this.pieces.children.includes(this.robber)) {
        this.robber = M.robber();
        this.robber.scale.setScalar(1.15);
        this.robber.position.copy(to);
        this.pieces.add(this.robber);
        this.robberHex = game.robber;
      } else if (this.robberHex !== game.robber) {
        this.robberHex = game.robber;
        const from = this.robber.position.clone();
        this.tween(0.85, (k) => {
          this.robber.position.lerpVectors(from, to, ease(k));
          this.robber.position.y = Y + Math.sin(k * Math.PI) * 1.6;
          this.robber.rotation.y = ease(k) * TAU;
        }, () => this.puff(to, '#3b3550', 12));
      }
      for (const [i, n] of this.numberDiscs) n.face.material.color.set(i === game.robber ? '#8d8792' : '#ffffff');
    }
  }

  dropIn(obj) {
    const y = obj.position.y;
    const s = obj.scale.x;
    obj.position.y = y + 1.8;
    this.tween(0.55, (k) => {
      obj.position.y = y + 1.8 * (1 - k * k);
    }, () => {
      this.puff(new THREE.Vector3(obj.position.x, y, obj.position.z), '#f3e6c4', 10);
      this.tween(0.25, (k) => {
        const q = Math.sin(k * Math.PI) * 0.22;
        obj.scale.set(s * (1 + q), s * (1 - q), s * (1 + q));
      });
    });
  }

  puff(pos, color, n = 10) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const g = new THREE.IcosahedronGeometry(0.06, 0);
    const bits = [];
    for (let i = 0; i < n; i++) {
      const b = new THREE.Mesh(g, m);
      b.position.copy(pos);
      this.fx.add(b);
      const a = (i / n) * TAU;
      bits.push({ b, dx: Math.cos(a) * (0.3 + Math.random() * 0.25), dz: Math.sin(a) * (0.3 + Math.random() * 0.25) });
    }
    this.tween(0.6, (k) => {
      for (const { b, dx, dz } of bits) {
        b.position.set(pos.x + dx * easeOut(k), pos.y + 0.05 + Math.sin(k * Math.PI) * 0.18, pos.z + dz * easeOut(k));
        b.scale.setScalar(1 - k * 0.7);
      }
      m.opacity = 1 - k;
    }, () => { for (const { b } of bits) this.fx.remove(b); g.dispose(); m.dispose(); });
  }

  /** Flash and lift the tiles that just paid out. */
  pulseHexes(list) {
    for (const i of list) {
      const n = this.numberDiscs.get(i);
      const h = HEXES[i];
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 0.96, 6, 1, Math.PI / 6),
        new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(h.x, Y + 0.03, h.y);
      this.fx.add(ring);
      this.tween(1.5, (k) => {
        ring.material.opacity = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k * 0.5);
        if (n) {
          const up = Math.sin(Math.min(1, k * 2) * Math.PI);
          n.disc.position.y = Y + TOKEN_LIFT + up * 0.35;
          n.disc.scale.setScalar(1 + up * 0.3);
        }
      }, () => { this.fx.remove(ring); ring.geometry.dispose(); ring.material.dispose(); });
    }
  }

  // ------------------------------------------------------------ highlights
  /** h = { verts, edges, hexes, cities }; `ghost` = { kind, id, color } previews a choice. */
  setHighlights(h, color, ghost = null) {
    const key = JSON.stringify([h, color, ghost]);
    if (key === this.marksKey) return;
    this.marksKey = key;
    this.disposeGroup(this.marks);
    this.targets = [];
    const glow = () => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
    const dark = () => new THREE.MeshBasicMaterial({ color: '#10182c', transparent: true, opacity: 0.85, depthTest: false, toneMapped: false });
    const add = (obj, kind, id, x, z) => {
      obj.renderOrder = 3;
      // A dark surround, so a white marker still reads on sand and tile edges.
      const g = obj.geometry.parameters;
      const back = new THREE.Mesh(obj.geometry.type === 'BoxGeometry'
        ? new THREE.BoxGeometry(g.width + 0.07, g.height, g.depth + 0.07)
        : new THREE.RingGeometry(g.innerRadius - 0.03, g.outerRadius + 0.035, g.thetaSegments, 1, g.thetaStart), dark());
      back.renderOrder = 2;
      obj.add(back);
      this.marks.add(obj);
      this.targets.push({ kind, id, x, z, obj });
    };
    const picked = (kind, id) => ghost && ghost.kind === kind && ghost.id === id;

    for (const id of h.edges || []) {
      const e = EDGES[id], a = VERTS[e.a], b = VERTS[e.b];
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.02, 0.12), glow());
      bar.position.set(e.x, Y + 0.09, e.y);
      bar.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      bar.visible = !picked('edge', id);
      add(bar, 'edge', id, e.x, e.y);
    }
    for (const id of h.verts || []) {
      const v = VERTS[id];
      const dot = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.155, 24), glow());
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(v.x, Y + 0.11, v.y);
      dot.visible = !picked('vert', id);
      add(dot, 'vert', id, v.x, v.y);
    }
    for (const id of h.cities || []) {
      const v = VERTS[id];
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.35, 32), glow());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(v.x, Y + 0.08, v.y);
      add(ring, 'city', id, v.x, v.y);
    }
    for (const id of h.hexes || []) {
      const hx = HEXES[id];
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.66, 6, 1, Math.PI / 6), glow());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(hx.x, Y + 0.13, hx.y);
      ring.material.opacity = 0.85;
      add(ring, 'hex', id, hx.x, hx.y);
    }

    if (ghost) {
      let obj = null;
      if (ghost.kind === 'edge') {
        const e = EDGES[ghost.id], a = VERTS[e.a], b = VERTS[e.b];
        obj = M.road(vivid(ghost.color), 0.7);
        obj.position.set(e.x, Y + 0.03, e.y);
        obj.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      } else if (ghost.kind === 'vert' || ghost.kind === 'city') {
        const v = VERTS[ghost.id];
        obj = ghost.kind === 'city' ? M.city(vivid(ghost.color)) : M.settlement(vivid(ghost.color));
        obj.position.set(v.x, Y + 0.03, v.y);
      } else if (ghost.kind === 'hex') {
        const hx = HEXES[ghost.id];
        obj = M.robber();
        obj.position.set(hx.x, Y, hx.y + 0.56);
      }
      if (obj) {
        obj.userData.ghost = obj.position.y;
        this.marks.add(obj);
        this.ghostObj = obj;
      }
    } else this.ghostObj = null;
  }

  // ------------------------------------------------------------ dice
  async rollDice(values) {
    this.clearDice();
    const faces = (n) => canvasTex(128, 128, (x) => {
      x.fillStyle = cosmetics.dice.face; x.fillRect(0, 0, 128, 128);
      x.strokeStyle = cosmetics.dice.edge; x.lineWidth = 8; x.strokeRect(4, 4, 120, 120);
      x.fillStyle = n === 1 ? cosmetics.dice.ace : cosmetics.dice.pip;
      const P = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
      for (const [cx, cy] of P[n]) { x.beginPath(); x.arc(30 + cx * 34, 30 + cy * 34, n === 1 ? 18 : 13, 0, TAU); x.fill(); }
    });
    // BoxGeometry face order: +x -x +y -y +z -z
    const order = [3, 4, 1, 6, 2, 5];
    const normals = { 1: [0, 1, 0], 2: [0, 0, 1], 3: [1, 0, 0], 4: [-1, 0, 0], 5: [0, 0, -1], 6: [0, -1, 0] };
    const mats = order.map((n) => new THREE.MeshStandardMaterial({ map: faces(n), roughness: 0.35 }));

    const fwd = new THREE.Vector3(-Math.sin(this.view.yaw), 0, -Math.cos(this.view.yaw));
    const right = new THREE.Vector3(Math.cos(this.view.yaw), 0, -Math.sin(this.view.yaw));
    const size = Math.max(0.55, this.view.dist / 26);
    this.dice = values.map((v, i) => {
      const die = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats);
      die.castShadow = true;
      const rest = this.view.target.clone()
        .addScaledVector(right, (i ? 0.62 : -0.62) * size * 1.5)
        .addScaledVector(fwd, (i ? 0.1 : -0.2) * size)
        .setY(1.35 + size / 2);
      const start = rest.clone().addScaledVector(right, (i ? 1 : -1) * size * 3.5).addScaledVector(fwd, -size * 4).setY(4.5);
      const final = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...normals[v]), new THREE.Vector3(0, 1, 0));
      final.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.view.yaw + (Math.random() - 0.5) * 0.6));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const spins = 3 + Math.random() * 2;
      this.fx.add(die);
      this.tween(0.95, (k) => {
        die.position.lerpVectors(start, rest, easeOut(k));
        die.position.y = rest.y + (start.y - rest.y) * (1 - k) ** 2 + Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 1.1;
        const spin = new THREE.Quaternion().setFromAxisAngle(axis, (1 - easeOut(k)) * spins * TAU);
        die.quaternion.copy(final).premultiply(spin);
      });
      return die;
    });
    await this.wait(1.05);
  }

  clearDice() {
    for (const d of this.dice || []) {
      this.fx.remove(d);
      d.geometry.dispose();
      for (const m of d.material) { m.map?.dispose(); m.dispose(); }
    }
    this.dice = null;
  }

  async dismissDice() {
    const dice = this.dice;
    if (!dice) return;
    this.tween(0.3, (k) => { for (const d of dice) d.scale.setScalar(Math.max(0.001, 1 - ease(k))); });
    await this.wait(0.32);
    if (this.dice === dice) this.clearDice();
  }

  // ------------------------------------------------------------ camera
  setInsets(insets) {
    this.insets = { top: 0, bottom: 0, left: 0, right: 0, ...insets };
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const { top, bottom, left, right } = this.insets;
    // Shift the picture so the island sits in the middle of the space the HUD leaves.
    this.camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
    this.fit();
  }

  /** Camera distance at which the whole island (and its harbours) fits the free area. */
  fit() {
    if (!this.bounds) return;
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const { top, bottom, left, right } = this.insets;
    const freeW = Math.max(120, w - left - right) / w;
    const freeH = Math.max(120, h - top - bottom) / h;
    const t = Math.tan((this.camera.fov * Math.PI) / 360);
    const bw = this.bounds.maxX - this.bounds.minX + 1.7;
    const bh = (this.bounds.maxZ - this.bounds.minZ + 2.1) * Math.sin(PITCH) + 0.6;
    this.fitDist = Math.max(bw / (2 * t * this.camera.aspect * freeW), bh / (2 * t * freeH));
  }

  recenter(intro = false) {
    this.fit();
    const b = this.bounds;
    if (!b) return;
    const centre = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    const from = { t: this.view.target.clone(), z: this.view.zoom, y: this.view.yaw };
    if (intro) { from.z = 1.9; from.y = -0.55; from.t.copy(centre); }
    const yaw = Math.round(from.y / TAU) * TAU;
    this.tween(intro ? 1.8 : 0.5, (k) => {
      const e = ease(k);
      this.view.target.lerpVectors(from.t, centre, e);
      this.view.zoom = from.z + (1 - from.z) * e;
      this.view.yaw = from.y + (yaw - from.y) * e;
    });
  }

  updateCamera() {
    const v = this.view;
    v.dist = this.fitDist * v.zoom;
    const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
    this.camera.position.set(
      v.target.x + Math.sin(v.yaw) * cp * v.dist,
      sp * v.dist,
      v.target.z + Math.cos(v.yaw) * cp * v.dist,
    );
    this.camera.lookAt(v.target);
    this.camera.updateProjectionMatrix();
  }

  /** Where a world point lands on screen, in CSS pixels. */
  project(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
  hexScreen(i) { return this.project(HEXES[i].x, Y + 0.2, HEXES[i].y); }

  groundAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: ((clientX - r.left) / r.width) * 2 - 1, y: -((clientY - r.top) / r.height) * 2 + 1 }, this.camera);
    const out = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y), out) ? out : null;
  }

  pick(clientX, clientY) {
    const p = this.groundAt(clientX, clientY);
    if (!p) return null;
    let best = null, bestD = Infinity;
    for (const t of this.targets || []) {
      const reach = t.kind === 'hex' ? 0.95 : 0.46;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < reach && d < bestD) { best = t; bestD = d; }
    }
    return best ? { kind: best.kind, id: best.id } : null;
  }

  bindInput() {
    const el = this.canvas;
    const pts = new Map();
    let moved = 0, gesture = null, rotating = false;
    const clampTarget = () => {
      const b = this.bounds;
      if (!b) return;
      this.view.target.x = Math.min(b.maxX, Math.max(b.minX, this.view.target.x));
      this.view.target.z = Math.min(b.maxZ, Math.max(b.minZ, this.view.target.z));
    };
    const pan = (dx, dy) => {
      const per = (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.view.dist) / (el.clientHeight || 1);
      const c = Math.cos(this.view.yaw), s = Math.sin(this.view.yaw);
      const mx = -dx * per, mz = (-dy * per) / Math.sin(PITCH);
      this.view.target.x += mx * c + mz * s;
      this.view.target.z += -mx * s + mz * c;
      clampTarget();
    };
    const zoom = (f) => { this.view.zoom = Math.min(1.25, Math.max(0.35, this.view.zoom * f)); };
    const two = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) { moved = 0; rotating = e.button === 2; } else { gesture = two(); moved = 99; }
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (rotating) this.view.yaw -= dx * 0.006;
        else if (moved > 8) pan(dx, dy);
      } else if (pts.size === 2 && gesture) {
        const g = two();
        zoom(gesture.d / Math.max(1, g.d));
        let turn = g.a - gesture.a;
        if (turn > Math.PI) turn -= TAU;
        if (turn < -Math.PI) turn += TAU;
        this.view.yaw += turn;
        pan(g.x - gesture.x, g.y - gesture.y);
        gesture = g;
      }
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && pts.size === 0 && moved <= 8 && e.button !== 2) {
        this.onTap?.(this.pick(e.clientX, e.clientY));
      }
      gesture = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ------------------------------------------------------------ loop
  tween(dur, fn, done, delay = 0) {
    this.tweens.push({ t: -delay, dur, fn, done });
    if (delay <= 0) fn(0);
  }
  wait(seconds) { return new Promise((res) => setTimeout(res, seconds * 1000)); }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.time += dt;
    const t = this.time;
    // Tweens run on wall time, so an animation still finishes in a background tab.
    for (let i = 0; i < this.tweens.length; i++) {
      const w = this.tweens[i];
      w.t += dt;
      if (w.t < 0) continue;
      const k = Math.min(1, w.t / w.dur);
      w.fn(k);
      if (k >= 1) { this.tweens.splice(i--, 1); w.done?.(); }
    }
    this.water.material.uniforms.uTime.value = t;
    for (const f of this.flags?.values() || []) {
      const up = easeOut(Math.min(1, Math.max(0, t - f.born) / HOIST_SECONDS));
      f.cloth.position.y = f.from + (f.top - f.from) * up;
      f.cloth.rotation.y = Math.sin(t * 3.4 + f.phase) * 0.3 - 0.15;
    }
    if (this.roadLight) {
      const { mesh, total, sweptAt } = this.roadLight, u = mesh.material.uniforms;
      [u.uFrom.value, u.uTo.value] = runWindow(t, total);
      const since = t - sweptAt;
      u.uSweep.value = (1 - (1 - Math.min(1, since / SWEEP_SECONDS)) ** 3) * total;
      u.uFade.value = Math.max(0, Math.min(1, 1 - (since - SWEEP_SECONDS) / FADE_SECONDS));
    }
    M.wind.value = t;
    for (const o of this.animated) {
      const u = o.userData;
      if (u.spin) u.spin.obj.rotation[u.spin.axis] = t * u.spin.speed;
      if (u.graze) {
        o.rotation.y = u.graze.base + Math.sin(t * 0.35 + u.graze.phase) * 0.6;
        o.rotation.z = -Math.max(0, Math.sin(t * 0.9 + u.graze.phase)) * 0.12;
      }
      if (u.bob) {
        o.position.y = 0.03 + Math.sin(t * 1.4 + u.bob.phase) * 0.018;
        o.rotation.z = Math.sin(t * 1.1 + u.bob.phase) * 0.05;
      }
      if (u.flag) u.flag.rotation.y = Math.sin(t * 3.1 + u.bob.phase) * 0.35 - 0.3;
      if (u.drift) o.position.y = u.drift.y + Math.sin(t * 0.8 + u.drift.phase) * 0.03;
      if (u.smoke) {
        for (const p of o.children) {
          const k = (t * 0.35 + p.userData.offset) % 1;
          p.position.set(k * k * 0.14, k * 0.32, 0);
          p.scale.setScalar(0.4 + k * 1.1);
          p.material.opacity = 0.65 * (1 - k);
        }
      }
    }
    const beat = 1 + Math.sin(t * 4.5) * 0.14;
    for (const m of this.targets || []) m.obj.scale.setScalar(m.kind === 'hex' ? 1 + Math.sin(t * 3) * 0.05 : beat);
    if (this.ghostObj) this.ghostObj.position.y = this.ghostObj.userData.ghost + 0.14 + Math.sin(t * 5) * 0.06;
    if (this.spinning) this.view.yaw += dt * 0.07;
    this.updateCamera();
    this.renderer.render(this.scene, this.camera);
  }

  disposeGroup(group) {
    group.traverse((o) => {
      if (o === group) return;
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      if (Array.isArray(o.material)) o.material[1].dispose();   // a tile's ground
      if (o.isSprite || o.material?.isMeshBasicMaterial) {
        if (o.material.map) { o.material.map.dispose(); o.material.dispose(); }
      }
    });
    group.clear();
  }
}
