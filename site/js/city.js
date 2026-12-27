import * as THREE from 'three';
import { Builder, ll, ribbon, SegGrid, Path, pip, rng, clamp, undelta, G, setTerrain, drape, BOX } from './util.js';
import * as T from './tex.js';

const LANE = 3.2, MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']), WALKS = new Set(['footway', 'path', 'track', 'pedestrian', 'cycleway']);
const WIDTH = { residential: 6.6, unclassified: 7, service: 4.6, pedestrian: 6, footway: 2.6, path: 1.6, track: 3, cycleway: 2.3 }, LANES = { motorway: 3, trunk: 3, primary: 2, secondary: 2, tertiary: 1 };
// storey height and window-bay width of each building style; the styles are listed in tools/build-city.mjs
const CH = 800, FH = [3, 3.25, 2.85, 4.2, 5, 3.6, 2.9, 3.6, 4.6, 2.95, 4, 4.6], BAY = [3.4, 2.5, 3.5, 5, 7, 3.4, 4, 3, 4, 2.4, 4, 4];
export const RAIL = .32; // rail height above whatever carries the track

export function sliceP(P, s0, s1) {
  s0 = Math.max(0, s0); s1 = Math.min(P.len, s1); if (s1 - s0 < .05) return [];
  const o = [], a = P.at(s0, {}), b = P.at(s1, {}); o.push(a.x, a.z); for (let i = 0; i < P.s.length; i++) if (P.s[i] > s0 + .05 && P.s[i] < s1 - .05) o.push(P.p[i * 2], P.p[i * 2 + 1]); o.push(b.x, b.z); return o;
}
// rectangles that together cover a right-angled footprint, biggest first; each one gets its own roof
function rects(p) {
  const n = p.length / 2; let bl = 0, a = 0; for (let i = 0; i < n; i++) { const dx = p[(i + 1) % n * 2] - p[i * 2], dz = p[(i + 1) % n * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz); if (l > bl) { bl = l; a = Math.atan2(dz, dx); } }
  const c = Math.cos(a), s = Math.sin(a), q = []; for (let i = 0; i < n; i++) q.push(p[i * 2] * c + p[i * 2 + 1] * s, -p[i * 2] * s + p[i * 2 + 1] * c);
  const uniq = k => { const v = []; for (let i = k; i < q.length; i += 2) v.push(q[i]); v.sort((x, y) => x - y); return v.filter((x, i) => !i || x - v[i - 1] > .7); }, U = uniq(0), W = uniq(1), nu = U.length - 1, nw = W.length - 1;
  if (nu < 1 || nw < 1) return []; if (nu > 9 || nw > 9) return [{ a, c, s, u0: U[0], u1: U.at(-1), w0: W[0], w1: W.at(-1) }];
  const inn = [], done = []; for (let i = 0; i < nu; i++) { inn.push([]); done.push([]); for (let j = 0; j < nw; j++) { inn[i].push(pip((U[i] + U[i + 1]) / 2, (W[j] + W[j + 1]) / 2, q)); done[i].push(false); } }
  const out = []; for (let t = 0; t < 4; t++) {
    let best = null; for (let i = 0; i < nu; i++) for (let j = 0; j < nw; j++) { if (!inn[i][j]) continue; let jm = nw; for (let i2 = i; i2 < nu && inn[i2][j]; i2++) { let j2 = j; while (j2 < jm && inn[i2][j2]) j2++; jm = j2; let fresh = 0; for (let x = i; x <= i2; x++) for (let y = j; y < jm; y++) if (!done[x][y]) fresh += (U[x + 1] - U[x]) * (W[y + 1] - W[y]); const v = fresh + .2 * (U[i2 + 1] - U[i]) * (W[jm] - W[j]); if (fresh > 5 && (!best || v > best[0])) best = [v, i, i2, j, jm]; } }
    if (!best) break; const [, i, i2, j, jm] = best; for (let x = i; x <= i2; x++) for (let y = j; y < jm; y++) done[x][y] = true; out.push({ a, c, s, u0: U[i], u1: U[i2 + 1], w0: W[j], w1: W[jm] });
  }
  return out;
}

// the outline moved inwards by D on every side that is not marked; null when it would fold over itself
function inset(p, party, D) {
  const n = p.length / 2, q = [], N = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz) || 1; N.push([-dz / l, dx / l, party[i] ? 0 : D]); }
  for (let i = 0; i < n; i++) { const a = N[(i + n - 1) % n], b = N[i], c = a[0] * b[1] - a[1] * b[0]; let x, z; if (Math.abs(c) < .12) { const m = (a[2] + b[2]) / 2; x = b[0] * m; z = b[1] * m; } else { x = (a[2] * b[1] - b[2] * a[1]) / c; z = (a[0] * b[2] - b[0] * a[2]) / c; } if (Math.hypot(x, z) > D * 3.2) return null; q.push(p[i * 2] + x, p[i * 2 + 1] + z); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1]; if ((q[j * 2] - q[i * 2]) * dx + (q[j * 2 + 1] - q[i * 2 + 1]) * dz < -.01) return null; } return q;
}

// footprints replaced by hand-made landmarks: x, z, radius
export const SKIP = [[-2527, 416, 60], [-2487, -1310, 30], [1476, 977, 16], [502, 110, 5], [512, 67, 4], [538, 126, 4], [480, 152, 4], [223, -2472, 6], [1714, 163, 8], [-1152, -249, 4], [-1104, -251, 4], [-1161, -118, 4], [-1112, -119, 4], [1161, 601, 5], [1197, 613, 5], [1209, 620, 5], [1257, 642, 5], [32, -609, 6]];
// buildings the map knows only as a plain outline, or paints in a colour that is not theirs: x, z, radius, test, changes
const SLATE = 0x68717a, FIX = [
  [1530, 1003, 90, o => o.k === 10 || o.k === 6 || o.k === 5, { k: 10, wc: 0xdccfb3, rc: 0x8f979b }], // Notre-Dame
  [1027, -2750, 70, o => o.rc === 0xf4f3ee, { k: 10, wc: 0xf0ece2, rc: 0xf0ece2 }], // Sacré-Cœur
  [1254, 1757, 65, o => o.k === 10 || o.k === 6 || o.k === 5, { k: 10, wc: 0xddd1b7 }], [1256, 1758, 6, o => o.rf === 5 || o.rf === 4, { rc: 0x8f9896 }], // Panthéon
  [-1201, 775, 6, o => o.rf === 5 || o.rf === 4, { rc: 0xd9ab3c }], [-1200, 740, 80, o => o.k === 10 || o.k === 6 && o.rc !== 0xd9ab3c, { wc: 0xe0d4b8 }], [-1200, 640, 260, o => o.k === 8, { k: 11, wc: 0xe0d4b8, rc: SLATE }], // Les Invalides
  [466, 115, 400, o => o.k === 8 && o.r > 40, { k: 11, wc: 0xe2d6bb, h: 24, rf: 8, rh: 6, rc: SLATE }], // the Louvre
  [198, -1116, 90, o => o.rc !== undefined && o.k === 8, { k: 10, wc: 0xe2d6bb }], // Palais Garnier
  [-183, 228, 12, () => true, { k: 10, h: 22, wc: 0xe2d6bb, rf: 0, rc: 0x8f979b }], // Musée d'Orsay
  [-514, 2212, 10, () => true, { k: 7, wc: 0x7d746c, dk: 1 }], // Tour Montparnasse
  [-1215, -460, 60, o => o.rc === 0x7fa0b4, { k: 10, wc: 0x9db8ac, rc: 0xa9c4bb }], // Grand Palais
  [-577, -388, 9, () => true, { wc: 0xb98f78, rc: 0xb98f78 }], [-576, -387, 2, o => o.rf === 4, { wc: 0xc09a82, rc: 0xe3b93c }], // Luxor obelisk
  [2940, 982, 8, () => true, { k: 10, wc: 0x55806f, rc: 0x55806f }], // July Column
  [594, 1495, 95, o => o.k === 8 && !o.rf, { k: 11, wc: 0xdfd3b6, rf: 8, rh: 5, rc: SLATE }], // Luxembourg
  [2673, 712, 104, o => o.h > 7 && o.r < 40, { k: 9, h: 14, wc: 0xc58a70, rc: SLATE, rf: 3, rh: 6 }], // Place des Vosges
  [-2920, -60, 190, o => o.r > 60, { k: 11, h: 24, wc: 0xe9e0ca, rf: 0 }], // Palais de Chaillot
];

export async function buildCity(scene, data, step) {
  const M = a => a.map(v => v / 10);
  const city = { raw: data, night: [], places: data.places.map(p => [p[0], p[1] / 10, p[2] / 10]), ground: G }; if (data.terr) setTerrain(data.terr);

  // ---------- flat layers: painter's order, so coplanar polygons never z-fight
  let order = -100;
  const layer = (b, mat) => { if (!b.count) return null; mat.vertexColors = true; mat.depthWrite = false; mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -6; const m = new THREE.Mesh(drape(b).build(), mat); m.renderOrder = order++; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; };
  const std = (map, rough = .95, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, ...extra });
  const tEarth = T.field('earth'), tGrass = T.field('grass'), tAsph = T.asphalt(), tPave = T.paving(), tConc = T.concrete(), tSett = T.setts();
  { const b = new Builder(), R = 9000; b.poly([BOX.x0 - R, BOX.z0 - R, BOX.x1 + R, BOX.z0 - R, BOX.x1 + R, BOX.z1 + R, BOX.x0 - R, BOX.z1 + R], 0, 14, 0xdfe8c4); const m = layer(b, std(tGrass)); m.material.depthWrite = true; m.material.polygonOffset = false; } // the ground itself; every later layer lies exactly on it
  { const b = new Builder(); b.poly([BOX.x0 - 60, BOX.z0 - 60, BOX.x1 + 60, BOX.z0 - 60, BOX.x1 + 60, BOX.z1 + 60, BOX.x0 - 60, BOX.z1 + 60], 0, 5, 0xcac7c0); layer(b, std(tConc)); }
  const Z = Object.groupBy(data.zones.map(z => ({ k: z[0], p: undelta(z, 1) })), z => z.k); city.zones = Z;
  const r0 = rng(4), zl = (ks, map, s, cols) => { const b = new Builder(); for (const k of ks) for (const z of Z[k] || []) b.poly(z.p, 0, s, cols[r0() * cols.length | 0]); return layer(b, std(map)); };
  zl(['garden'], tGrass, 9, [0xdbe3c0, 0xd3dcb6]); zl(['park', 'allot', 'cemetery'], tGrass, 9, [0xe4eec4, 0xdce9bc]); zl(['wood'], tGrass, 11, [0xb4bf8c, 0xa8b584]); zl(['yard'], T.field('yard'), 7, [0xd4cdc2]); zl(['grass'], tGrass, 9, [0xe9f4cc, 0xdcebb8, 0xe2efc2]); zl(['sand'], T.field('dry'), 12, [0xfff4d4, 0xfbecc6]); zl(['pitch'], tGrass, 9, [0xd4f0b4, 0xc4e6a6]); zl(['court'], tConc, 9, [0xb9614a, 0xa85540, 0x5e8f72]); zl(['play'], T.field('dry'), 8, [0xf0dfb8, 0xe6d2a6]);
  zl(['plaza'], tSett, 3, [0xe2ddd4, 0xd6d0c6]); zl(['platform'], tPave, 2.4, [0xdedbd4]); zl(['lot', 'parking'], tAsph, 9, [0xf4f2ee, 0xe4e2de]); zl(['flower'], T.field('flower'), 3, [0xffffff]);
  { // painted stalls on the large car parks: one 2.7 m x 18.1 m tile, turned to each lot's longest side
    const b = new Builder(); city.lots = [];
    for (const z of Z.parking || []) { const p = z.p, n = p.length / 2; let L = 0, a = 0; for (let i = 0; i < n; i++) { const dx = p[(i + 1) % n * 2] - p[i * 2], dz = p[(i + 1) % n * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz); if (l > L) { L = l; a = Math.atan2(dz, dx); } } const c = Math.cos(a), s = Math.sin(a), k = b.count; b.poly(p, 0); for (let i = k; i < b.count; i++) { const x = b.p[i * 3], y = b.p[i * 3 + 2]; b.u[i * 2] = (x * c + y * s) / 2.7; b.u[i * 2 + 1] = (-x * s + y * c) / 18.1; } city.lots.push({ p, c, s, a }); }
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 512; const g = cv.getContext('2d'); g.fillStyle = '#eeeeea'; g.fillRect(0, 512 * (1 - 10.8 / 18.1), 4, 512 * 10.8 / 18.1); g.fillRect(0, 512 * (1 - 5.4 / 18.1) - 2, 64, 4); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; city.stalls = [b, () => std(t, .8, { alphaTest: .4 })];
  }
  // water
  const wmat = new THREE.MeshStandardMaterial({ color: 0x5d6358, roughness: .14, metalness: .22, normalMap: T.rippleNormal(), normalScale: new THREE.Vector2(.3, .3) });
  city.water = data.water.map(M); city.isles = data.isles.map(M); city.waterBox = city.water.map(w => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d]; });
  { const e = new Builder(), b = new Builder(), g = new Builder(); for (const w of city.water) b.poly(w, 0, 31); for (const q of city.isles) g.poly(q, 0, 9); const st = data.streams.map(s => Object.assign(M(s.p), { n: s.n, w: s.c === 'canal' ? 9 : 3 })); for (const s of st) { ribbon(e, s, s.w + 5, 0, { vScale: 9 }); ribbon(b, s, s.w, 0, { vScale: 9 }); } city.streams = st; layer(e, std(tGrass)); const m = layer(b, wmat); city.waterMat = wmat; m.receiveShadow = true; layer(g, std(tGrass)); }
  await step(.12, 'Laying out the ground');

  // ---------- roads. path.hs holds the height of bridges and their ramps
  const lift = h => h && h.map(v => v / 10);
  const roads = data.roads.map(d => { const major = MAJOR.has(d.c), link = d.c.endsWith('_link'), p = undelta(d.p), flat = new Path(p); let ln = d.l || (major ? LANES[d.c] * (d.o ? 1 : 2) : 0); ln = Math.min(ln, 6);
    const w = d.W ? d.W : major ? ln * LANE + (d.o ? .8 : 1.2) : link ? Math.max(1, d.l || 1) * LANE + 1.4 : (WIDTH[d.c] || 5) - (d.o && d.c === 'residential' ? 1.6 : 0), r = { n: '', b: 0, o: 0, l: 0, ...d, p, w, ln, major, path: new Path(p, lift(d.h)), nodes: [] }; for (let i = 0; i < d.j.length; i += 3) r.nodes.push({ s: flat.s[d.j[i]], id: d.j[i + 1], use: d.j[i + 2] }); r.cross = (d.x || []).map(i => flat.s[i]); return r; });
  city.roads = roads; const grid = new SegGrid(60), decks = new SegGrid(60); city.grid = grid;
  for (const r of roads) for (let i = 0; i < r.p.length - 2; i += 2) { grid.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r); const H = r.path.hs; if (H && (H[i / 2] > .02 || H[i / 2 + 1] > .02)) decks.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], [H[i / 2], H[i / 2 + 1], r.w / 2 + (r.major ? 3.4 : 1.2), r.path]); }
  // the surface under someone standing at height y: a deck above their head does not count
  city.floor = (x, z, y = 0) => { const g0 = G(x, z); let f = g0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const s of decks.m.get(decks.key(Math.floor(x / 60) + a, Math.floor(z / 60) + b)) || []) { const dx = s.bx - s.ax, dz = s.bz - s.az, t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) > s.data[2]) continue; const h = g0 + s.data[0] + (s.data[1] - s.data[0]) * t; if (h > f && h < y + 1.3) f = h; } return f; };
  const arms = new Map(), nodeRoads = new Map();
  for (const r of roads) r.nodes.forEach((n, i) => { const e = i && i < r.nodes.length - 1 ? 2 : 1; if (r.major) arms.set(n.id, (arms.get(n.id) || 0) + e); if (!nodeRoads.has(n.id)) nodeRoads.set(n.id, []); nodeRoads.get(n.id).push({ r, s: n.s }); });
  city.nodeRoads = nodeRoads;
  // each surface has a flat builder and a raised one
  const KEYS = ['dirt', 'walk', 'foot', 'bike', 'kerb', 'minor', 'sett', 'maj', 'white', 'dash', 'zebra'], flat = {}, up = {}; KEYS.forEach(k => { flat[k] = new Builder(); up[k] = new Builder(); });
  const rib = (k, r, s0, s1, w, o = {}) => {
    const P = r.path, p = sliceP(P, s0, s1); if (p.length < 4) return; if (!P.hs) return ribbon(flat[k], p, w, 0, o);
    let s = Math.max(0, s0); const e = .012 * (KEYS.indexOf(k) + 1), ys = [], n = p.length / 2; for (let i = 0; i < n; i++) { if (i) s += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); ys.push(P.y(s)); }
    for (let i = 0; i < n - 1;) { const hi = ys[i] > .02 || ys[i + 1] > .02; let j = i + 1; while (j < n - 1 && (ys[j] > .02 || ys[j + 1] > .02) === hi) j++; const q = p.slice(i * 2, j * 2 + 2); hi ? ribbon(up[k], q, w, ys.slice(i, j + 1).map((y, n) => G(q[n * 2], q[n * 2 + 1]) + y + e), o) : ribbon(flat[k], q, w, 0, o); i = j; }
  };
  const disc = (b, x, z, rad, s, c) => { const p = []; for (let i = 0; i < 14; i++) p.push(x + Math.cos(i / 14 * 6.283) * rad, z + Math.sin(i / 14 * 6.283) * rad); b.poly(p, 0, s, c); };
  // ---------- signals: mapped signal nodes grouped by junction, then the arms of that junction
  city.lights = []; city.fence = new SegGrid(60); const S = data.signals, sig = new SegGrid(60); for (let i = 0; i < S.length; i += 2) sig.add(S[i] / 10, S[i + 1] / 10, S[i] / 10, S[i + 1] / 10, 1);
  { const seen = new Set(), at = new Map(); for (const r of roads) if (r.major) for (const n of r.nodes) if (arms.get(n.id) >= 3 && !at.has(n.id)) { const q = r.path.at(n.s, {}); if (sig.near(q.x, q.z, 32)) at.set(n.id, [q.x, q.z, r.path.Y(n.s)]); }
    const cell = new Map(); for (const [k, p] of at) { const c = Math.floor(p[0] / 60) + ',' + Math.floor(p[1] / 60); cell.has(c) ? cell.get(c).push([k, p]) : cell.set(c, [[k, p]]); } const nearIds = (x, z) => { const o = []; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const [k, p] of cell.get((Math.floor(x / 60) + a) + ',' + (Math.floor(z / 60) + b)) || []) if (!seen.has(k) && Math.hypot(p[0] - x, p[1] - z) < 42) o.push(k); return o; };
    for (const [id, [x0, z0, y]] of [...at].sort((p, q) => arms.get(q[0]) - arms.get(p[0]))) {
      if (seen.has(id)) continue; const ids = nearIds(x0, z0); ids.forEach(k => seen.add(k)); const x = ids.reduce((s, k) => s + at.get(k)[0], 0) / ids.length, z = ids.reduce((s, k) => s + at.get(k)[1], 0) / ids.length; let R = 0; const out = [];
      for (const k of ids) for (const { r, s } of nodeRoads.get(k)) { if (WALKS.has(r.c) || r.c === 'motorway') continue; const [px, pz] = at.get(k), d0 = Math.hypot(px - x, pz - z); if (r.major) R = Math.max(R, d0 + r.w / 2);
        for (const e of [-1, 1]) { const s1 = s + e * 34; if (s1 < -20 || s1 > r.path.len + 20) continue; const q = r.path.at(s1, {}), d = Math.hypot(q.x - x, q.z - z); if (d < d0 + 10) continue; const a = Math.atan2(q.x - x, q.z - z), old = out.find(o => Math.cos(o.a - a) > .82); if (old) old.w = Math.max(old.w, r.w * (r.o ? 2 : 1)); else out.push({ a, w: r.w * (r.o ? 2 : 1) }); } }
      if (out.length < 3) continue; const main = out.reduce((m, o) => o.w > m.w ? o : m); city.lights.push({ id, ids, x, z, y, R: Math.min(R, 34) + 7.5, a: main.a, arms: out });
    } }
  const signalled = new Set(city.lights.flatMap(l => l.ids));
  for (const r of roads) {
    const L = r.path.len, caps = (k, w, s, c) => { for (const [x, z, d] of [[r.p[0], r.p[1], 0], [r.p.at(-2), r.p.at(-1), L]]) if (r.path.y(d) < .02) disc(flat[k], x, z, w / 2, s, c); };
    if (r.b < 0) continue;
    if (r.c === 'track') { rib('dirt', r, 0, L, r.w, { vScale: 6 }); continue; }
    if (r.c === 'cycleway') { rib('bike', r, 0, L, r.w, { vScale: 5 }); continue; }
    if (WALKS.has(r.c)) { rib(r.c === 'path' ? 'dirt' : 'foot', r, 0, L, r.w, { vScale: 2.4 }); continue; }
    if (r.major) { rib('walk', r, 0, L, r.w + 6.4, { vScale: 2.4 }); rib('kerb', r, 0, L, r.w + .5, { vScale: 3, color: 0xd8d5ce }); rib('maj', r, 0, L, r.w, { vScale: 9 }); caps('maj', r.w, 9); }
    else { const k = r.ped ? 'sett' : 'minor', s = r.ped ? 3 : 7, c = r.c === 'service' ? 0xe9e6e0 : 0xffffff; if (r.c === 'residential') { rib('walk', r, 0, L, r.w + 3.6, { vScale: 2.4, color: 0xe4e0d8 }); rib('kerb', r, 0, L, r.w + .4, { vScale: 3, color: 0xd8d5ce }); } rib(k, r, 0, L, r.w, { vScale: s, color: c }); caps(k, r.w, s, c); }
    // zebra crossings where the map has them
    const zs = []; for (const s of r.cross) if (s > 2 && s < L - 2 && !zs.some(z => Math.abs(z - s) < 6)) { zs.push(s); if (r.c !== 'service') rib('zebra', r, s - 1.9, s + 1.9, r.w - .5, { uScale: (r.w - .5) / 1, vScale: 4 }); }
    if (!r.major && !r.c.endsWith('_link')) continue;
    // markings, cut back at junctions; all of them white
    const cuts = [[-1, 0], [L, L + 1], ...zs.map(s => [s - 3.4, s + 3.4])], h = r.w / 2;
    for (const n of r.nodes) if ((arms.get(n.id) || 0) >= 3) { let ow = 7; for (const o of nodeRoads.get(n.id)) if (o.r !== r && o.r.major) ow = Math.max(ow, o.r.w / 2); const go = ow + 3; cuts.push([n.s - go, n.s + go]); if (signalled.has(n.id)) for (const sg of [-1, 1]) { const s = n.s + sg * (go + 1.4); if (s > 3 && s < L - 3 && (!r.o || sg < 0) && !zs.some(z => Math.abs(z - s) < 4)) rib('white', r, s - .25, s + .25, (r.o ? r.w : r.w / 2) - .6, { off: r.o ? 0 : -sg * r.w / 4 }); } }
    cuts.sort((a, b) => a[0] - b[0]); let e = 0;
    for (const [a, b2] of cuts) {
      if (a - e > 6) { const n = r.ln || 1, edge = h - .5;
        if (r.o) for (let k = 1; k < n; k++) rib('dash', r, e, a, .13, { off: -edge + 2 * edge * k / n, uScale: 1, vScale: 8 });
        else { const half = Math.max(1, Math.round(n / 2)); if (half > 1) { rib('white', r, e, a, .12, { off: -.13 }); rib('white', r, e, a, .12, { off: .13 }); } else rib('dash', r, e, a, .13, { uScale: 1, vScale: 8 }); for (const s of [-1, 1]) for (let k = 1; k < half; k++) rib('dash', r, e, a, .13, { off: s * edge * k / half, uScale: 1, vScale: 8 }); } }
      e = Math.max(e, b2);
    }
  }
  const stripe = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const tDash = stripe(4, 64, g => { g.fillStyle = '#eee'; g.fillRect(0, 0, 4, 18); }), tZeb = stripe(32, 4, g => { g.fillStyle = '#eee'; g.fillRect(0, 0, 16, 4); });
  const look = { dirt: () => std(tEarth), walk: () => std(tPave), foot: () => std(tPave), bike: () => std(tAsph, .92, { color: 0xc98a78 }), kerb: () => std(tConc), minor: () => std(tAsph), sett: () => std(tSett), maj: () => std(tAsph, .92), white: () => std(null, .8, { color: 0xe8e8e4 }), dash: () => std(tDash, .8, { alphaTest: .5 }), zebra: () => std(tZeb, .8, { alphaTest: .5 }) };
  layer(city.stalls[0], city.stalls[1]());
  city.wet = []; for (const k of KEYS) { const m = look[k](); if (k === 'maj' || k === 'minor') city.wet.push(m); layer(flat[k], m); }
  KEYS.forEach((k, i) => { if (!up[k].count) return; const m = look[k](); m.vertexColors = true; m.polygonOffset = true; m.polygonOffsetFactor = -i * .6; m.polygonOffsetUnits = -i * 3; if (k === 'maj' || k === 'minor') city.wet.push(m); const q = new THREE.Mesh(up[k].build(), m); q.receiveShadow = true; scene.add(q); });
  city.flatOrder = () => order++;
  await step(.24, 'Paving streets, painting zebra crossings');

  // ---------- bridges: walls under ramps, slab, piers and parapets
  const deckBeside = (x, z, y, P) => { for (const s of decks.m.get(decks.key(Math.floor(x / 60), Math.floor(z / 60))) || []) { if (s.data[3] === P) continue; const dx = s.bx - s.ax, dz = s.bz - s.az, t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.data[2] + 1.6 && Math.abs(s.data[0] + (s.data[1] - s.data[0]) * t - y) < 1.2) return true; } return false; };
  city.layer = layer; city.nearDeck = (x, z, r) => { const g = (h, k) => h[0] + (h[1] - h[0]) * k; for (const s of decks.m.get(decks.key(Math.floor(x / 60), Math.floor(z / 60))) || []) { const dx = s.bx - s.ax, dz = s.bz - s.az, t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (g(s.data, t) > .5 && Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.data[2] + r) return true; } return false; };
  const trackGrid = new SegGrid(60), tramGrid = new SegGrid(60);
  const under = (x, z, y, r) => y > 4.6 && tramGrid.near(x, z, r, s => { const P = s.data.path; if (!P.hs) return true; for (let i = 0; i < P.hs.length - 1; i++) if (P.p[i * 2] === s.ax && P.p[i * 2 + 1] === s.az) return Math.max(P.hs[i], P.hs[i + 1]) < y - 4.4; return false; }); // tracks passing below a ramp
  const conc = new Builder(), wall = (P, w, solid, barrier, col = 0xc9c3b6, edge = 0xd6d1c6) => { let bridge = solid; const p = P.p, H = P.hs, n = p.length / 2; if (!H) return;
    for (let i = 0; i < n - 1; i++) { const a = H[i], b = H[i + 1]; if (a < .15 && b < .15) continue; const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3], L = Math.hypot(bx - ax, bz - az); if (L < .05) continue; const nx = -(bz - az) / L * w / 2, nz = (bx - ax) / L * w / 2, ga = G(ax, az), gb = G(bx, bz); bridge = solid || !!under((ax + bx) / 2, (az + bz) / 2, Math.min(a, b), w / 2 + 3 + L / 2);
      for (const s of [1, -1]) { const A = [ax + nx * s, az + nz * s], B = [bx + nx * s, bz + nz * s], lo = bridge ? 1.25 : 99, q = [[A[0], bridge ? ga + Math.max(0, a - lo) : ga - .4, A[1]], [B[0], bridge ? gb + Math.max(0, b - lo) : gb - .4, B[1]], [B[0], gb + b, B[1]], [A[0], ga + a, A[1]]]; s > 0 ? conc.quad(q[1], q[0], q[3], q[2], [0, 0, L / 6, 1], col) : conc.quad(...q, [0, 0, L / 6, 1], col); if (barrier && Math.max(a, b) > .9 && !deckBeside((ax + bx) / 2 + nx * s * 1.08, (az + bz) / 2 + nz * s * 1.08, (a + b) / 2, P)) { const A2 = [A[0], ga + a, A[1]], B2 = [B[0], gb + b, B[1]], t = v => [v[0], v[1] + .85, v[2]]; conc.quad(A2, B2, t(B2), t(A2), [0, 0, L / 6, .2], edge); conc.quad(B2, A2, t(A2), t(B2), [0, 0, L / 6, .2], edge); } }
      if (bridge) conc.quad([ax + nx, ga + a - 1.2, az + nz], [bx + nx, gb + b - 1.2, bz + nz], [bx - nx, gb + b - 1.2, bz - nz], [ax - nx, ga + a - 1.2, az - nz], [0, 0, 1, 1], 0x8f8a80); } };
  const piers = (P, w, gap) => { for (let s = gap / 2; s < P.len; s += gap) { const q = P.at(s, {}), y = P.y(s); if (y < 4) continue; if (grid.near(q.x, q.z, 30, g => !WALKS.has(g.data.c) && !(g.data.path.y(0) > 3) && Math.hypot(q.x - g.ax, q.z - g.az) < 400 && Math.hypot(q.x - (g.ax + clamp(((q.x - g.ax) * (g.bx - g.ax) + (q.z - g.az) * (g.bz - g.az)) / ((g.bx - g.ax) ** 2 + (g.bz - g.az) ** 2 || 1), 0, 1) * (g.bx - g.ax)), q.z - (g.az + clamp(((q.x - g.ax) * (g.bx - g.ax) + (q.z - g.az) * (g.bz - g.az)) / ((g.bx - g.ax) ** 2 + (g.bz - g.az) ** 2 || 1), 0, 1) * (g.bz - g.az))) < g.data.w / 2 + 1.5)) continue; for (let u = -w / 2 + 2; u <= w / 2 - 1.5; u += Math.max(5, w - 4)) conc.box(q.x - q.dz * u, G(q.x, q.z) + (y - 1.2) / 2, q.z + q.dx * u, 1.5, y - 1.2, 1.5, 0xbdb7aa, Math.atan2(q.dx, q.dz)); } };

  // ---------- tram tracks: grooved rails in the street, on the same deck as the cars where there is a bridge
   city.trackGrid = trackGrid; city.tramGrid = tramGrid; const bed = new Builder(), tFlat = new Builder(), tUp = new Builder();
  const trams = data.trams.map(d => { const p = undelta(d.p); return { ...d, p, path: new Path(p, lift(d.h)) }; }); city.trams = trams;
  for (const r of trams) { if (r.b < 0) continue; const H = r.path.hs, n = r.p.length / 2; for (let i = 0; i < r.p.length - 2; i += 2) { tramGrid.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r); if (H && (H[i / 2] > .02 || H[i / 2 + 1] > .02)) decks.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], [H[i / 2], H[i / 2 + 1], 2.4, r.path]); }
    if (!H) { ribbon(tFlat, r.p, 2.9, 0, { uScale: 1, vScale: 5 }); continue; } for (let i = 0; i < n - 1;) { const hi = H[i] > .02 || H[i + 1] > .02; let j = i + 1; while (j < n - 1 && (H[j] > .02 || H[j + 1] > .02) === hi) j++; const q = r.p.slice(i * 2, j * 2 + 2); hi ? ribbon(tUp, q, 2.9, H.slice(i, j + 1).map((y, n) => G(q[n * 2], q[n * 2 + 1]) + y + .16), { uScale: 1, vScale: 5 }) : ribbon(tFlat, q, 2.9, 0, { uScale: 1, vScale: 5 }); i = j; } }
  for (const r of roads) if (r.path.hs) { const w = r.w + (r.major ? 6.4 : .8); wall(r.path, w, r.up, true); if (r.up && !/^(Pont Alexandre III|Pont Neuf|Pont de Bir-Hakeim)$/.test(r.n)) piers(r.path, w, 26); }
  for (const r of trams) if (r.b >= 0 && r.path.hs) { wall(r.path, 3.6, r.up, true, 0x8a948b, 0x7d8a82); if (r.up) piers(r.path, 3.4, 22); } // steel viaducts of the elevated metro
  const tTram = T.tramTrack(); layer(tFlat, std(tTram, .8));

  // ---------- railways, at grade unless the map says bridge
  const dense = d => { const p = undelta(d.p), h = lift(d.h); if (!p.some((_, i) => i % 2 === 0 && G(p[i], p[i + 1]))) return [p, h]; const q = [p[0], p[1]], k = h && [h[0]]; for (let i = 2; i < p.length; i += 2) { const n = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 18) || 1; for (let c = 1; c <= n; c++) { q.push(p[i - 2] + (p[i] - p[i - 2]) * c / n, p[i - 1] + (p[i + 1] - p[i - 1]) * c / n); k?.push(h[i / 2 - 1] + (h[i / 2] - h[i / 2 - 1]) * c / n); } } return [q, k]; };
  const rails = data.rails.map(d => { const [p, h] = dense(d); return { n: '', b: 0, ...d, p, path: new Path(p, h) }; }); city.rails = rails;
  for (const r of rails) { if (r.b < 0) continue; const P = r.path, ys = P.s.map((_, i) => (P.hs ? P.hs[i] : 0) + RAIL); ribbon(bed, r.p, 4.4, ys.map((y, i) => G(r.p[i * 2], r.p[i * 2 + 1]) + y), { uScale: 1, vScale: 4.8 }); for (let i = 0; i < r.p.length - 2; i += 2) trackGrid.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r); const Q = new Path(r.p, ys); wall(Q, 5, r.up, false, 0x9c958a); if (r.up) piers(Q, 4.6, 24); }
  const mesh = (b, mat, cast = true) => { if (!b.count) return; mat.vertexColors = true; const m = new THREE.Mesh(b.build(), mat); m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
  mesh(bed, std(T.ballast())); mesh(tUp, std(tTram, .8), false); mesh(conc, std(tConc, .95, { side: THREE.DoubleSide }));
  city.rides = data.lines.map(l => ({ n: l.n, d: l.d, path: new Path(M(l.p), M(l.h)) }));
  await step(.34, 'Laying tram tracks');

  // ---------- buildings: plain walls and roofs for the whole city, fine detail only near the camera (see city.stream)
  const F = { 0: T.house(), 1: T.tenement(), 2: T.block(), 3: T.upper(), 4: T.shed(), 5: T.civic(), 7: T.curtain(), 8: T.stone(), 9: T.townhouse(), shop: T.shopfront() }; F[11] = { map: F[8].map, emissiveMap: F[8].map }; // 11: the same stone, floodlit await step(.42, 'Plastering the walls');
  const mats = {}; for (const k in F) { mats[k] = new THREE.MeshStandardMaterial({ map: F[k].map, emissiveMap: F[k].emissiveMap, emissive: k == 11 ? 0xffc98c : 0xffffff, emissiveIntensity: 0, roughness: k == 7 ? .22 : k == 5 ? .6 : .88, metalness: k == 7 ? .35 : 0, vertexColors: true, side: THREE.DoubleSide }); city.night.push([mats[k], k === 'shop' ? 1.25 : k == 11 ? .42 : k == 7 ? .75 : .95]); }
  const tSign = T.signs(), sm = mats.sign = new THREE.MeshStandardMaterial({ map: tSign, emissiveMap: tSign, emissive: 0xffffff, emissiveIntensity: 0, roughness: .5, vertexColors: true }); city.night.push([sm, .8]);
  mats.iron = std(T.ironwork(), .6, { alphaTest: .45, side: THREE.DoubleSide }); mats.roof = std(tConc); mats.steel = mats.shingle = std(T.shingle(), .95, { side: THREE.DoubleSide }); mats.plain = std(null, .8, { side: THREE.DoubleSide }); mats[6] = std(null, .9, { side: THREE.DoubleSide }); mats[10] = std(null, .85, { side: THREE.DoubleSide, emissive: 0xffd2a0, emissiveIntensity: 0 }); mats[10].onBeforeCompile = q => { q.fragmentShader = q.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb;'); }; city.night.push([mats[10], .42]); mats.metal = std(null, .55, { side: THREE.DoubleSide, metalness: .12 }); for (const k of ['roof', 'shingle', 'plain', 'metal', 'iron', 6, 10]) mats[k].vertexColors = true; city.mats = mats; city.tConc = tConc; city.tPave = tPave; city.tSett = tSett;
  const bgrid = new Map(); city.bgrid = bgrid;
  const WALL = { 0: [0xffffff, 0xfaf0dc, 0xf3e4cc, 0xeae6de, 0xf6ecc6], 1: [0xe6dabf, 0xdfd1b3, 0xe9dfc8, 0xd9ccb0, 0xe3d8c2, 0xece3d0], 2: [0xf4f0e6, 0xf3e6c4, 0xefd9c2, 0xe2e6d6, 0xdfe3e6, 0xf1e9d6, 0xe8cdb4, 0xdadad6], 3: [0xe9e7e2, 0xd9dcde, 0xe6dcc8], 4: [0xdfe1e0, 0xc9ced0, 0xd9cfbc], 5: [0xe6e0d4, 0xd9d2c4, 0xeceae4, 0xcfcac0, 0xe2d6bc], 6: [0xd9d4ca, 0xc6c0b4, 0xe2dccf, 0xb9b4aa], 7: [0xdfe9ee, 0xcfe0e6, 0xe6e8e8, 0xc2d4de], 8: [0xe2d6bb, 0xdccfb2], 11: [0xe2d6bb, 0xdccfb2], 10: [0xdcd0b6], 9: [0xeae4d6, 0xe2d9c7, 0xf0ebe0, 0xd8cebb, 0xe9dcc4, 0xddd6cb] };
  const ZINC = [0x9aa3a9, 0x8b959c, 0xa5adb1, 0x7f8a92, 0x6a737c], TILE = [0xa8644c, 0x9a5843, 0xb27258, 0x8c5446], FLATR = [0x8d8b87, 0xa3a09a, 0x77767a, 0xb7b3ab], all = [], cells = new Map(), DC = 200;
  const k7 = o => o.k === 7 && !o.dk ? new THREE.Color(o.wc).lerp(new THREE.Color(0xe4eef2), .45).getHex() : o.wc; // glass shows more sky than its mapped colour says
  const lookOf = o => { const r = rng(o.seed), W = WALL[o.k]; return { r, tint: o.wc >= 0 ? o.k === 10 ? new THREE.Color(o.wc).multiplyScalar(.84).getHex() : k7(o) : W[r() * W.length | 0], uo: (r() * 4 | 0) / 4, vo: (r() * 4 | 0) / 4, roof: o.rc >= 0 ? o.rc : o.k === 1 || o.k === 9 || o.k === 8 || o.k === 11 ? ZINC[r() * 5 | 0] : o.rf ? ( [0x6f7376, 0x656c74, 0x5f5d60, 0x8f9698][r() * 4 | 0]) : FLATR[r() * 4 | 0] }; };
  const enter = (o, q = bgrid) => { for (let i = Math.floor((o.x - o.r) / 40); i <= Math.floor((o.x + o.r) / 40); i++) for (let j = Math.floor((o.z - o.r) / 40); j <= Math.floor((o.z + o.r) / 40); j++) { const k = i + ',' + j; let a = q.get(k); if (!a) q.set(k, a = []); a.push(o); } };
  const extent = p => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } return { x: (a + c) / 2, z: (b + d) / 2, r: Math.hypot(c - a, d - b) / 2 }; };
  for (const d of data.blds) {
    let party = null; if (d[3] === 8) { party = []; for (let i = 8; i < d.length; i += 2) { party.push(d[i] & 1); d[i] >>= 1; } }
    const p = undelta(d, 8), o = { k: d[0], y0: d[1] / 10, h: d[2] / 10, rf: d[3], rh: d[4] / 10, wc: d[5], rc: d[6], dir: d[7] === -1 || d[7] === 999 ? null : d[7] % 1000, across: d[7] >= 999, party, p, ...extent(p) }; for (const [x, z, r, f, v] of FIX) if (Math.hypot(o.x - x, o.z - z) < r && f(o)) Object.assign(o, v); if (o.rf === 8 && !o.party) { const n = p.length / 2; o.party = Array.from({ length: n }, (_, i) => { const j = (i + 1) % n; for (let k = 0; k < n; k++) { const m = (k + 1) % n; if (p[k * 2] === p[j * 2] && p[k * 2 + 1] === p[j * 2 + 1] && p[m * 2] === p[i * 2] && p[m * 2 + 1] === p[i * 2 + 1]) return 1; } return 0; }); } o.seed = Math.abs(Math.round(o.x * 131 + o.z * 7919)) | 0; o.up = o.y0 > 0; if (SKIP.some(q => Math.hypot(o.x - q[0], o.z - q[1]) < q[2])) continue; all.push(o); if (o.y0 < 2.2 && o.h + o.rh > 1.2) enter(o);
    const c = Math.floor(o.x / DC) + ',' + Math.floor(o.z / DC); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(o);
  }
  for (const h of data.hulls) { const p = undelta(h), o = { p, h: 0, rh: 0, y0: 0, hull: true, ...extent(p) }; if (!SKIP.some(q => Math.hypot(o.x - q[0], o.z - q[1]) < q[2])) enter(o); }
  city.all = all;
  for (const o of all) { let m = o; if (o.up || o.k === 6 || o.k === 10) { const a = bgrid.get(Math.floor(o.x / 40) + ',' + Math.floor(o.z / 40)); if (a) for (const q of a) if ((q.hull || !q.up && q.r > m.r) && pip(o.x, o.z, q.p)) m = q; } o.g = G(m.x, m.z); o.low = 1e9; for (let i = 0; i < o.p.length; i += 2) o.low = Math.min(o.low, G(o.p[i], o.p[i + 1])); o.low = Math.min(o.low, o.g) - .4; o.y0 += o.g; o.h += o.g; }
  const metalRoof = c => c >= 0 && ((c >> 16) < 150 || ((c >> 8) & 255) > (c >> 16));
  // roofs. rh is the rise above the top of the wall
  const roofOf = (o, get, col, tint, wall) => {
    const { p, h: H, rf, rh } = o, n = p.length / 2;
    if (!rf || rh < .15) { get('roof').poly(p, H, 6, col); return; }
    const b = get(o.rc >= 0 && metalRoof(o.rc) || o.k > 0 && o.rc < 0 ? 'metal' : 'shingle');
    if (rf === 1) { // one slope, falling towards o.dir
      let a = o.dir; if (a == null) { let L = 0; for (let i = 0; i < n; i++) { const dx = p[(i + 1) % n * 2] - p[i * 2], dz = p[(i + 1) % n * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz); if (l > L) { L = l; a = Math.atan2(dz, -dx) * 180 / Math.PI; } } } const s = Math.sin(a * Math.PI / 180), c = -Math.cos(a * Math.PI / 180), t = []; for (let i = 0; i < n; i++) t.push(p[i * 2] * s + p[i * 2 + 1] * c); const lo = Math.min(...t), hi = Math.max(...t), ys = t.map(v => H + rh * (hi - v) / (hi - lo || 1));
      b.slab(p, ys, 3, col); for (let i = 0; i < n; i++) { const j = (i + 1) % n; wall.quad([p[j * 2], H, p[j * 2 + 1]], [p[i * 2], H, p[i * 2 + 1]], [p[i * 2], ys[i], p[i * 2 + 1]], [p[j * 2], ys[j], p[j * 2 + 1]], [0, 0, .02, .02], tint); } return;
    }
    if (rf === 8 && o.party) { // follows the outline: slopes towards the street and the courtyard, upright gables where it leans on a neighbour
      for (const D of [rh * .42, rh * .22]) { const q = inset(p, o.party, D); if (!q) continue; const T = H + rh; for (let i = 0; i < n; i++) { const j = (i + 1) % n, A = [p[i * 2], H, p[i * 2 + 1]], B = [p[j * 2], H, p[j * 2 + 1]], C = [q[j * 2], T, q[j * 2 + 1]], E = [q[i * 2], T, q[i * 2 + 1]]; o.party[i] ? wall.quad(B, A, E, C, [0, 0, .02, .02], tint) : b.quad(B, A, E, C, [0, 0, Math.hypot(B[0] - A[0], B[2] - A[2]) / 3, D / 2.4], col); } get('roof').poly(q, T, 6, col); return; }
      get('roof').poly(p, H, 6, col); return;
    }
    if (rf >= 4 && rf <= 6) { // rings shrinking to a point: spire, dome, onion
      const S = rf === 4 ? [[1, 0], [0, 1]] : rf === 5 ? Array.from({ length: 7 }, (_, i) => [Math.cos(i / 6 * 1.5708), Math.sin(i / 6 * 1.5708)]) : [[1, 0], [1.16, .12], [1.18, .24], [1, .4], [.66, .55], [.32, .7], [.12, .85], [0, 1]]; let cx = 0, cz = 0, A = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n, f = p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; A += f; cx += (p[i * 2] + p[j * 2]) * f; cz += (p[i * 2 + 1] + p[j * 2 + 1]) * f; } if (Math.abs(A) < .01) return; cx /= 3 * A; cz /= 3 * A; const P = (i, [f, y]) => [cx + (p[i * 2] - cx) * f, H + rh * y, cz + (p[i * 2 + 1] - cz) * f];
      for (let k = 0; k < S.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (S[k + 1][0] > .001) b.quad(P(j, S[k]), P(i, S[k]), P(i, S[k + 1]), P(j, S[k + 1]), [0, 0, 1, 1], col); else b.tri(P(j, S[k]), P(i, S[k]), P(i, S[k + 1]), col); } return;
    }
    get('roof').poly(p, H, 6, col);
    for (const q of rects(p)) { const { c, s, u0, u1, w0, w1 } = q, ov = rf === 7 || o.up ? 0 : .35, P = (u, v, y) => [u * c - v * s, y, u * s + v * c], U = u1 - u0, W = w1 - w0; let along = U >= W; if (o.across) along = !along; else if (o.dir != null) { const a = o.dir * Math.PI / 180, du = Math.sin(a) * c - Math.cos(a) * s; along = Math.abs(du) < .7; } const wd = along ? W : U, ln = along ? U : W, rise = rf === 7 ? rh : Math.min(rh, wd * .75), hip = rf === 3 ? Math.min(wd / 2 + ov, ln / 2) : 0, a0 = along ? u0 : w0, a1 = along ? u1 : w1, m = along ? (w0 + w1) / 2 : (u0 + u1) / 2, Q = along ? (l, x, y) => P(l, m + x, y) : (l, x, y) => P(m - x, l, y), h2 = wd / 2;
      if (rf === 7) { const N = 8, at = i => { const t = Math.PI * i / N; return [h2 * Math.cos(t), H + rise * Math.sin(t)]; }; for (let i = 0; i < N; i++) { const [x0, y0] = at(i), [x1, y1] = at(i + 1); b.quad(Q(a0, x0, y0), Q(a1, x0, y0), Q(a1, x1, y1), Q(a0, x1, y1), [0, 0, 1, 1], col); for (const e of [a0, a1]) wall.tri(Q(e, x0, y0), Q(e, x1, y1), Q(e, 0, H), tint, [0, 0], [.02, 0], [.01, .02]); } continue; }
      const e = H - ov * .5, top = H + rise, r0 = Q(a0 - ov + hip, 0, top), r1 = Q(a1 + ov - hip, 0, top), uv = [0, 0, ln / 3, h2 / 3]; for (const k of [1, -1]) { const A = Q(a0 - ov, k * (h2 + ov), e), B = Q(a1 + ov, k * (h2 + ov), e); k > 0 ? b.quad(A, B, r1, r0, uv, col) : b.quad(B, A, r0, r1, uv, col); }
      for (const [l, k, r] of [[a0, -1, r0], [a1, 1, r1]]) { if (hip) b.tri(Q(l + k * ov, k * (h2 + ov), e), Q(l + k * ov, -k * (h2 + ov), e), r, col, [0, 0], [wd / 3, 0], [wd / 6, 1]); else wall.tri(Q(l, h2, H), Q(l, -h2, H), Q(l, 0, top), tint, [.01, .01], [.02, .01], [.015, .02]); } }
  };
  const base = (o, get) => {
    const { p, k, y0, h: H, rf } = o, L0 = lookOf(o), { tint, uo, vo } = L0, n = p.length / 2, w = get(k), hh = H - y0, foot = o.up ? y0 : o.low, fl = Math.max(1, Math.round(hh / FH[k])), sink = !rf && !o.up && o.r > 6 && (k === 1 || k === 2 || k === 5 || k === 3) ? .7 : 0;
    if (o.up && y0 - o.g > 1) get(6).poly(p, y0, 6, 0x9a958c);
    for (let i = 0; i < n; i++) { const ax = p[i * 2], az = p[i * 2 + 1], bx = p[(i + 1) % n * 2], bz = p[(i + 1) % n * 2 + 1], L = Math.hypot(bx - ax, bz - az); if (L < .04) continue; const u1 = uo + (L < 1.7 ? .012 : Math.max(1, Math.round(L / BAY[k])) / 4), solid = k === 6 || k === 10;
      w.quad([bx, foot, bz], [ax, foot, az], [ax, H, az], [bx, H, bz], solid ? [0, 0, L / 6, hh / 6] : [uo, vo, u1, vo + fl / 4], tint); }
    if (sink) get('roof').poly(p, H - sink, 6, L0.roof); else roofOf(o, get, L0.roof, tint, w);
  };
  const major = s => s.data.major || s.data.c === 'pedestrian' || s.data.c === 'residential' && s.data.n;
  const detail = (o, get) => {
    const { p, k, h: H, x: cx, z: cz } = o; if (o.up || k > 5 && k !== 9) return; const { tint } = lookOf(o), n = p.length / 2, r = rng(o.seed + 5), pl = get('plain');
    const edges = []; for (let i = 0; i < n; i++) { const ax = p[i * 2], az = p[i * 2 + 1], bx = p[(i + 1) % n * 2], bz = p[(i + 1) % n * 2 + 1], L = Math.hypot(bx - ax, bz - az); if (L > 1.4) edges.push({ i, ax, az, bx, bz, L, nx: (bz - az) / L, nz: -(bx - ax) / L, mx: (ax + bx) / 2, mz: (az + bz) / 2 }); }
    const at = (e, t, off, v) => [e.ax + (e.bx - e.ax) * t + e.nx * off, v + e.g, e.az + (e.bz - e.az) * t + e.nz * off], shade = (c, f) => new THREE.Color(c).multiplyScalar(f).getHex();
    for (const e of edges) { if (e.L < 5) continue; e.g = 0; const street = G(e.mx + e.nx * 2, e.mz + e.nz * 2); const q = grid.near(e.mx + e.nx * 2, e.mz + e.nz * 2, 34, major), face = q && ((q.x - e.mx) * e.nx + (q.z - e.mz) * e.nz) / (q.d || 1) > .6, big = face && (q.data.major || q.data.c === 'pedestrian'), a = Math.atan2(e.nx, e.nz);
      if (!o.quiet && (k === 1 || k === 3 || k === 9 || k === 2 && big && H - o.g < 32) && face && (big || r() < .3)) { e.g = street; const cnt = Math.max(1, Math.round(e.L / 6.5)), sb = get('shop'), sg = get('sign'), hs = k === 9 ? 2.7 : 3.2; for (let j = 0; j < cnt; j++) { if (r() < .14) continue; const g = .2 / e.L, t0 = j / cnt + g, t1 = (j + 1) / cnt - g, v = r() * 4 | 0, id = r() * 64 | 0, su = id % 4 / 4, sv = 1 - ((id >> 2) + 1) / 16, w = Math.min(k === 9 ? 2.4 : 4, e.L / cnt - .8) / 2 / e.L, m = (t0 + t1) / 2; sb.quad(at(e, t1, .07, 0), at(e, t0, .07, 0), at(e, t0, .07, hs), at(e, t1, .07, hs), [v / 4 + .002, 0, v / 4 + .248, 1], tint); sg.quad(at(e, m + w, .16, hs + .05), at(e, m - w, .16, hs + .05), at(e, m - w, .16, hs + .05 + w * e.L * .4), at(e, m + w, .16, hs + .05 + w * e.L * .4), [su + .004, sv + .001, su + .246, sv + .0615]); } }
      e.g = 0; if (k === 1 || k === 9) { const c = shade(tint, 1.06), b = (v, h, d, col) => { const m = at(e, .5, d / 2, v); pl.box(m[0], m[1], m[2], e.L + d, h, d, col, a); }; b(H - .25, .45, .42, c); if (k === 1) b(o.g + 3.95, .22, .2, c);
        const party = o.party?.[e.i], fl = Math.max(1, Math.round((H - o.g) / FH[k])), iron = get('iron');
        // running balconies on the second and fifth floors
        if (k === 1 && !party && face && e.L > 5) for (const f of [2, fl > 5 ? 5 : fl > 4 ? fl - 1 : 0]) { if (!f || f >= fl) continue; const y = o.g + f * (H - o.g) / fl, m = at(e, .5, .38, y - .02); pl.box(m[0], m[1], m[2], e.L - .5, .2, .76, c, a); const t = .3 / e.L, n = e.L / 1.25; iron.quad(at(e, 1 - t, .72, y + .06), at(e, t, .72, y + .06), at(e, t, .72, y + 1.04), at(e, 1 - t, .72, y + 1.04), [0, 0, n, 1], 0xffffff); }
        // dormers in the steep part of the roof, chimney stacks with their pots on the party walls
        if (o.rf === 8 && !party && (face || r() < .25) && e.L > 4) { const n = Math.max(1, Math.round(e.L / 2.9)), z = k === 1 ? 1 : .8; for (let j = 0; j < n; j++) { if (r() < .12) continue; const t = (j + .5) / n, m = at(e, t, -.62 * z, H + 1.15 * z), w = .42 / e.L * z; pl.box(m[0], m[1], m[2], 1.15 * z, 1.9 * z, 1.1 * z, 0xb9bfc2, a); pl.quad(at(e, t + w, -.05 * z, H + .4 * z), at(e, t - w, -.05 * z, H + .4 * z), at(e, t - w, -.05 * z, H + 1.85 * z), at(e, t + w, -.05 * z, H + 1.85 * z), undefined, 0x2c3a45); } }
        if (o.rf === 8 && party && e.L > 5) for (const t of e.L > 11 ? [.28, .7] : [.45]) { const l = Math.min(3.4, e.L * .3) * (.7 + r() * .4), up = o.rh + 1 + r() * .8, m = at(e, t, -.32, H + up / 2); pl.box(m[0], m[1], m[2], l, up, .6, shade(tint, .93), a); const q = at(e, t, -.32, H + up + .26); pl.box(q[0], q[1], q[2], l - .3, .52, .26, 0xb8683f, a); } }
      if (k === 2 && e.L > 14 && H - o.g > 11) { const fl = Math.max(1, Math.round((H - o.g) / FH[2])), bays = Math.round(e.L / BAY[2]), off = r() * 3 | 0, c = shade(tint, .9), bc = [0xf2efe8, c, 0x8fa3ae, 0xc9a07a][r() * 4 | 0]; for (let j = 0; j < bays; j++) if ((j + off) % 3 === 0) for (let f = 1; f < fl; f++) { const m = at(e, (j + .5) / bays, .6, o.g + f * (H - o.g) / fl + .06), q = at(e, (j + .5) / bays, 1.18, o.g + f * (H - o.g) / fl + .58); pl.box(m[0], m[1], m[2], 2.9, .14, 1.2, 0xc9c5bd, a); pl.box(q[0], q[1], q[2], 2.9, .98, .06, bc, a); } } }
    if (!o.rf && o.r > 8) { const cnt = Math.min(9, 1 + o.r / 7 | 0), e = edges[0], a = e ? Math.atan2(e.nx, e.nz) : 0; for (let i = 0; i < cnt; i++) { const t = r() * 6.28, d = r() * o.r * .7, x = cx + Math.cos(t) * d, z = cz + Math.sin(t) * d; if (!pip(x, z, p)) continue; k === 1 || k === 9 ? pl.box(x, H + .5, z, 1.5, 2.2, .7, 0xa86a50, a) : k === 2 && i < 2 ? pl.box(x, H + .7, z, 5, 2.6, 4, shade(tint, .92), a) : pl.box(x, H + .3, z, 2.4, 1.5, 1.8, 0xc9ccce, a); } } else if (o.rf && o.rf !== 8 && (k === 9 || k === 0 || k === 1)) for (const s of [-.25, .28]) { const e = edges[0]; if (!e || r() < .3) continue; const x = cx + (e.bx - e.ax) / e.L * o.r * s, z = cz + (e.bz - e.az) / e.L * o.r * s; if (pip(x, z, p)) pl.box(x, H + o.rh * .8, z, .9, o.rh * .7 + 1.4, .6, 0xa86a50, Math.atan2(e.nx, e.nz)); }
  };
  { const by = new Map(); for (const o of all) { const c = Math.floor(o.x / CH) + ',' + Math.floor(o.z / CH); if (!by.has(c)) by.set(c, []); by.get(c).push(o); }
    city.far = []; let i = 0; for (const [c, list] of by) { if (++i % 12 === 0) await step(.45 + .35 * i / by.size, 'Building the houses'); const bs = new Map(), get = k => { let b = bs.get(k); if (!b) bs.set(k, b = new Builder()); return b; }; for (const o of list) base(o, get);
      const [a, b] = c.split(',').map(Number), ms = []; for (const [k, q] of bs) { if (!q.count) continue; const m = new THREE.Mesh(q.build(true), mats[k]); m.castShadow = m.receiveShadow = true; scene.add(m); ms.push(m); } city.far.push({ x: (a + .5) * CH, z: (b + .5) * CH, ms }); } city.chunks = by.size; }
  const live = new Map(); city.live = live;
  city.stream = (x, z, sight, budget = 1) => { // sight: how far the fog lets you see
    for (const c of city.far) { const v = Math.hypot(c.x - x, c.z - z) < sight + CH * .75; for (const m of c.ms) m.visible = v; }
    const R = 540, i0 = Math.floor(x / DC), j0 = Math.floor(z / DC), want = [], q = Math.ceil(R / DC); for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j++) { const k = (i0 + i) + ',' + (j0 + j); if (live.has(k) || !cells.has(k)) continue; const d = Math.hypot((i0 + i + .5) * DC - x, (j0 + j + .5) * DC - z); if (d < R) want.push([d, k]); } want.sort((a, b) => a[0] - b[0]);
    for (const [, k] of want.slice(0, budget)) { const bs = new Map(), get = m => { let b = bs.get(m); if (!b) bs.set(m, b = new Builder()); return b; }; for (const o of cells.get(k)) detail(o, get); const ms = []; for (const [m, b] of bs) if (b.count) { const e = new THREE.Mesh(b.build(true), mats[m]); e.castShadow = m !== 'shop'; e.receiveShadow = true; scene.add(e); ms.push(e); } live.set(k, ms); }
    for (const [k, ms] of live) { const [a, b] = k.split(','); if (Math.hypot((+a + .5) * DC - x, (+b + .5) * DC - z) > R + 260) { for (const m of ms) { scene.remove(m); m.geometry.dispose(); } live.delete(k); } }
  };
  city.solidAt = (x, z) => { const a = bgrid.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)); if (a) for (const o of a) if (Math.abs(x - o.x) < o.r && Math.abs(z - o.z) < o.r && pip(x, z, o.p)) return o; return null; };
  const inWater = (x, z) => city.water.some((w, i) => { const b = city.waterBox[i]; return x > b[0] && x < b[2] && z > b[1] && z < b[3] && pip(x, z, w); }) && !city.isles.some(q => pip(x, z, q));
  city.blocked = (x, z) => {
    if (city.solidAt(x, z)) return 'b'; if (city.solid) for (const s of city.solid) if (Math.hypot(x - s[0], z - s[1]) < s[2]) return 'l';
    if (!inWater(x, z)) return null; const on = grid.near(x, z, 24); return on && on.d < on.data.w / 2 + 2 ? null : 'w';
  };
  const sg = new SegGrid(60); for (const s of city.streams) for (let i = 0; i < s.length - 2; i += 2) sg.add(s[i], s[i + 1], s[i + 2], s[i + 3], s.w);
  city.wetAt = (x, z) => { const q = sg.near(x, z, 16); return !!q && q.d < q.data / 2 + 2 || inWater(x, z); };
  const hgrid = new Map(); for (const o of all) enter(o, hgrid); city.heightAt = (x, z) => { const a = hgrid.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)); let h = G(x, z); if (a) for (const o of a) if (h < o.h + o.rh && pip(x, z, o.p)) h = o.h + o.rh + 3; return h; };
  return city;
}
