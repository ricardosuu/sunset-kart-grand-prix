// Sunset Kart Grand Prix — an original top-down kart racer drawn entirely with canvas.
// 8 karts, 3 laps, item boxes, drift boosts, boost pads, bananas, shields and comets.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 1280, H = 800;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize); resize();

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
let seed = 1234567;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function fmtTime(t) {
  if (!isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

// ---------- track: closed Catmull-Rom spline ----------
const CTRL = [
  [320, 1120], [660, 1240], [1060, 1170], [1360, 1300], [1760, 1210], [2060, 990],
  [1970, 690], [2160, 430], [1860, 215], [1460, 335], [1150, 175], [800, 305],
  [520, 175], [295, 420], [435, 700], [245, 905]
];
const ROAD_HALF = 96;
const track = [];
(function buildTrack() {
  const n = CTRL.length, per = 26;
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      track.push({
        x: 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        y: 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      });
    }
  }
  let acc = 0;
  for (let i = 0; i < track.length; i++) {
    const a = track[i], b = track[(i + 1) % track.length];
    a.s = acc; acc += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < track.length; i++) {
    const a = track[(i - 1 + track.length) % track.length], b = track[(i + 1) % track.length];
    const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1;
    track[i].tx = dx / m; track[i].ty = dy / m; track[i].nx = -dy / m; track[i].ny = dx / m;
    track[i].ang = Math.atan2(dy, dx);
  }
})();
const TRACK_LEN = track[track.length - 1].s + Math.hypot(track[0].x - track[track.length - 1].x, track[0].y - track[track.length - 1].y);
function pointAt(s, lateral = 0) {
  let ss = ((s % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
  let lo = 0, hi = track.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track[mid].s <= ss) lo = mid; else hi = mid - 1; }
  const a = track[lo], b = track[(lo + 1) % track.length];
  const segLen = ((b.s - a.s) + TRACK_LEN) % TRACK_LEN || 1;
  const t = clamp((ss - a.s) / segLen, 0, 1);
  return {
    x: lerp(a.x, b.x, t) + a.nx * lateral, y: lerp(a.y, b.y, t) + a.ny * lateral,
    tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny, ang: a.ang, idx: lo
  };
}
function nearestOnTrack(k) {
  let best = k.idx || 0, bestD = 1e18;
  for (let o = -46; o <= 46; o++) {
    const i = ((k.idx || 0) + o + track.length) % track.length;
    const dx = k.x - track[i].x, dy = k.y - track[i].y, d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  k.idx = best;
  const p = track[best];
  k.distC = Math.sqrt(bestD);
  k.lateral = (k.x - p.x) * p.nx + (k.y - p.y) * p.ny;
  return p;
}

// ---------- scenery (deterministic, placed off-road) ----------
const trees = [], flowers = [], rocks = [];
(function scatter() {
  seed = 987654;
  let guard = 0;
  while (trees.length < 150 && guard++ < 6000) {
    const x = 60 + rnd() * 2280, y = 60 + rnd() * 1400;
    let ok = true;
    for (let i = 0; i < track.length; i += 4) {
      const dx = x - track[i].x, dy = y - track[i].y;
      if (dx * dx + dy * dy < 175 * 175) { ok = false; break; }
    }
    if (ok) trees.push({ x, y, r: 20 + rnd() * 26, hue: rnd() });
  }
  for (let i = 0; i < 260; i++) flowers.push({ x: 40 + rnd() * 2320, y: 40 + rnd() * 1440, c: ['#ffd166', '#ff8fab', '#ffffff', '#c77dff'][i % 4] });
  for (let i = 0; i < 40; i++) rocks.push({ x: 60 + rnd() * 2280, y: 60 + rnd() * 1400, r: 6 + rnd() * 12 });
})();

// ---------- racers ----------
const RACERS = [
  { name: 'YOU',   body: '#ffcf3f', trim: '#e63946', helmet: '#ffffff', skill: 1.00 },
  { name: 'MANGO', body: '#ff7b00', trim: '#7f4f24', helmet: '#ffe5d9', skill: 0.985 },
  { name: 'PEPPER',body: '#e63946', trim: '#ffffff', helmet: '#ffd166', skill: 0.975 },
  { name: 'MINT',  body: '#2ec4b6', trim: '#ffffff', helmet: '#073b4c', skill: 0.965 },
  { name: 'GRAPE', body: '#8338ec', trim: '#ffbe0b', helmet: '#ffffff', skill: 0.955 },
  { name: 'BUBBLE',body: '#ff8fab', trim: '#ffffff', helmet: '#8338ec', skill: 0.945 },
  { name: 'AZURE', body: '#3a86ff', trim: '#ffffff', helmet: '#ffbe0b', skill: 0.935 },
  { name: 'LIME',  body: '#80b918', trim: '#1b4332', helmet: '#ffffff', skill: 0.925 }
];
const GRID_ORDER = [1, 2, 0, 3, 4, 5, 6, 7]; // player starts 3rd on the grid
let karts = [], boxes = [], pads = [], bananas = [], comets = [], particles = [], confetti = [];
let state = 'title'; // title | countdown | race | finish
let countdownT = 0, raceTime = 0, message = '', messageT = 0, shake = 0, paused = false;
let cam = { x: 1200, y: 760, zoom: 0.62 };
let buttons = [];
const LAPS = 3;

function makeKart(def, gridPos) {
  const row = Math.floor(gridPos / 2), col = gridPos % 2;
  const back = 70 + row * 78, lat = col === 0 ? -46 : 46;
  const p = pointAt(-back, lat);
  return {
    def, name: def.name, isPlayer: def.name === 'YOU',
    x: p.x, y: p.y, ang: p.ang, vx: 0, vy: 0, speed: 0,
    idx: p.idx, distC: Math.abs(lat), lateral: lat,
    total: -back, prevS: ((TRACK_LEN - back) % TRACK_LEN), lap: 1,
    item: null, roulette: 0, boost: 0, shield: 0, spin: 0, drift: 0, driftDir: 0,
    finished: false, finishTime: 0, lapStart: 0, bestLap: Infinity, lastLap: 0,
    aiLat: (rnd() - 0.5) * 90, aiPhase: rnd() * TAU, itemTimer: 2 + rnd() * 4,
    wheel: 0, pos: gridPos + 1
  };
}
function resetRace() {
  seed = 424242;
  karts = GRID_ORDER.map((ri, gp) => makeKart(RACERS[ri], gp));
  boxes = []; pads = []; bananas = []; comets = []; particles = []; confetti = [];
  for (const f of [0.10, 0.30, 0.52, 0.72, 0.90]) {
    for (const lat of [-66, -22, 22, 66]) {
      const p = pointAt(TRACK_LEN * f, lat);
      boxes.push({ x: p.x, y: p.y, s: TRACK_LEN * f, lat, active: true, timer: 0, spin: rnd() * TAU });
    }
  }
  for (const [f, lat] of [[0.20, -40], [0.44, 42], [0.63, -42], [0.83, 40], [0.97, 0]]) {
    const p = pointAt(TRACK_LEN * f, lat);
    pads.push({ x: p.x, y: p.y, ang: p.ang, cool: 0 });
  }
  raceTime = 0; message = ''; messageT = 0; paused = false;
  updatePositions();
  const pl = player();
  cam.x = pl.x; cam.y = pl.y; cam.zoom = 1.02;
}
function player() { return karts.find(k => k.isPlayer); }
function updatePositions() {
  [...karts].sort((a, b) => (b.finished - a.finished) || (b.total - a.total) || (a.finishTime - b.finishTime))
    .forEach((k, i) => k.pos = i + 1);
}
function say(text, t = 1.6) { message = text; messageT = t; }

// ---------- audio (tiny WebAudio bleeps) ----------
let audio = null, muted = false, engineOsc = null, engineGain = null;
function ensureAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator(); engineGain = audio.createGain();
    engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60; engineGain.gain.value = 0;
    const filt = audio.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineOsc.connect(filt).connect(engineGain).connect(audio.destination); engineOsc.start();
  } catch (e) { audio = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.05, slide = 0) {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  count: () => beep(440, 0.14), go: () => beep(880, 0.35, 'square', 0.07),
  pickup: () => { beep(660, 0.09); setTimeout(() => beep(990, 0.12), 70); },
  boost: () => beep(220, 0.4, 'sawtooth', 0.05, 700),
  hit: () => beep(140, 0.25, 'triangle', 0.09, -80),
  lap: () => { beep(784, 0.12); setTimeout(() => beep(1047, 0.18), 110); },
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.28, 'square', 0.06), i * 150))
};

// ---------- input ----------
const keys = {};
let mouse = { x: 0, y: 0 };
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; ensureAudio();
  if (e.code === 'KeyM') muted = !muted;
  if (e.code === 'KeyP' || e.code === 'Escape') { if (state === 'race') paused = !paused; }
  if (e.code === 'Enter' && state === 'title') startCountdown();
  if (e.code === 'KeyR' && (state === 'finish' || state === 'race')) startCountdown();
  if (e.code === 'Space' && state === 'race' && !paused) useItem(player());
});
window.addEventListener('keyup', e => keys[e.code] = false);
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('click', e => {
  ensureAudio();
  for (const b of buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) { b.fn(); return; }
  }
  if (state === 'race' && !paused) useItem(player());
});
function startCountdown() { resetRace(); state = 'countdown'; countdownT = 3.6; }

// ---------- items ----------
const ITEMS = {
  boost:  { label: 'BOOST',  icon: '🚀', color: '#ff7b00' },
  shield: { label: 'SHIELD', icon: '🛡', color: '#3a86ff' },
  banana: { label: 'BANANA', icon: '🍌', color: '#ffd60a' },
  comet:  { label: 'COMET',  icon: '☄', color: '#c77dff' }
};
function grantItem(k) {
  const behind = k.pos / 8; // further back -> stronger items
  const pool = behind < 0.3 ? ['banana', 'shield', 'boost', 'banana']
    : behind < 0.65 ? ['boost', 'shield', 'banana', 'comet']
    : ['boost', 'comet', 'boost', 'comet', 'shield'];
  k.item = pool[Math.floor(Math.random() * pool.length)];
  if (k.isPlayer) { sfx.pickup(); say(ITEMS[k.item].label + '!', 1.1); }
}
function useItem(k) {
  if (!k || !k.item || k.spin > 0 || state !== 'race') return;
  const it = k.item; k.item = null;
  if (it === 'boost') { k.boost = Math.max(k.boost, 1.7); if (k.isPlayer) sfx.boost(); }
  if (it === 'shield') { k.shield = 9; if (k.isPlayer) beep(520, 0.2, 'sine', 0.06, 300); }
  if (it === 'banana') {
    bananas.push({ x: k.x - Math.cos(k.ang) * 46, y: k.y - Math.sin(k.ang) * 46, owner: k, arm: 0.8, rot: Math.random() * TAU });
    if (k.isPlayer) beep(300, 0.15, 'triangle', 0.05, -120);
  }
  if (it === 'comet') {
    comets.push({ x: k.x + Math.cos(k.ang) * 44, y: k.y + Math.sin(k.ang) * 44,
      vx: Math.cos(k.ang) * 640 + k.vx * 0.4, vy: Math.sin(k.ang) * 640 + k.vy * 0.4, owner: k, life: 3.2 });
    if (k.isPlayer) sfx.boost();
  }
}
function hitKart(k, source) {
  if (k.shield > 0) { k.shield = 0; burst(k.x, k.y, '#7cc7ff', 16, 180); if (k.isPlayer) { say('SHIELD BLOCKED IT!', 1.2); sfx.hit(); } return; }
  if (k.spin > 0) return;
  k.spin = 1.25; k.boost = 0;
  burst(k.x, k.y, '#ffe66d', 18, 220);
  if (k.isPlayer) { say('SPUN OUT!', 1.3); sfx.hit(); shake = 9; }
  else if (source && source.isPlayer) say('DIRECT HIT ON ' + k.name + '!', 1.3);
}
function burst(x, y, color, n, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = spd * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, max: 1, color, r: 2 + Math.random() * 4 });
  }
}

// ---------- driving ----------
function driveKart(k, ctl, dt) {
  const fx = Math.cos(k.ang), fy = Math.sin(k.ang);
  let fwd = k.vx * fx + k.vy * fy;
  let latX = k.vx - fx * fwd, latY = k.vy - fy * fwd;
  const off = k.distC > ROAD_HALF, sand = k.distC > ROAD_HALF + 34;
  let top = 355 * (k.isPlayer ? 1 : k.def.skill);
  if (off) top *= sand ? 0.42 : 0.58;
  if (k.boost > 0) top = 560;
  const drifting = ctl.drift && Math.abs(ctl.steer) > 0 && fwd > 190 && !off && k.spin <= 0;
  if (k.spin > 0) {
    k.spin -= dt; k.ang += dt * 9; fwd *= Math.pow(0.12, dt);
  } else {
    const steerRate = 2.55 * clamp(Math.abs(fwd) / 240, 0, 1) * (drifting ? 1.45 : 1);
    k.ang += ctl.steer * steerRate * dt * (fwd < 0 ? -1 : 1);
    if (ctl.throttle > 0) fwd += (k.boost > 0 ? 620 : 330) * ctl.throttle * dt;
    if (ctl.throttle < 0) fwd += (fwd > 12 ? -520 : -190) * dt;
  }
  if (drifting) {
    if (k.driftDir === 0) k.driftDir = Math.sign(ctl.steer);
    k.drift += dt;
    if (Math.random() < 0.75) particles.push({ x: k.x - fx * 24, y: k.y - fy * 24, vx: -k.vx * 0.15 + (Math.random() - 0.5) * 40, vy: -k.vy * 0.15 + (Math.random() - 0.5) * 40, life: 0.55, max: 0.55, color: k.drift > 0.85 ? '#4cc9f0' : '#f1fa8c', r: 4 + Math.random() * 5 });
  } else {
    if (k.drift > 0.85 && k.spin <= 0) { k.boost = Math.max(k.boost, 0.95); if (k.isPlayer) { sfx.boost(); say('DRIFT BOOST!', 0.9); } }
    k.drift = 0; k.driftDir = 0;
  }
  // drag toward top speed / rolling resistance
  if (fwd > top) fwd -= Math.min(fwd - top, (off ? 420 : 260) * dt);
  fwd -= fwd * (ctl.throttle === 0 ? 0.55 : 0.12) * dt;
  if (Math.abs(fwd) < 2 && ctl.throttle === 0) fwd = 0;
  const grip = drifting ? 2.1 : 9.5;
  const latDecay = Math.exp(-grip * dt);
  latX *= latDecay; latY *= latDecay;
  const nfx = Math.cos(k.ang), nfy = Math.sin(k.ang);
  k.vx = nfx * fwd + latX; k.vy = nfy * fwd + latY;
  k.x += k.vx * dt; k.y += k.vy * dt;
  k.x = clamp(k.x, 30, 2370); k.y = clamp(k.y, 30, 1490);
  k.speed = fwd; k.wheel += fwd * dt * 0.06;
  if (k.boost > 0) {
    k.boost -= dt;
    particles.push({ x: k.x - nfx * 34, y: k.y - nfy * 34, vx: -nfx * 190 + (Math.random() - 0.5) * 60, vy: -nfy * 190 + (Math.random() - 0.5) * 60, life: 0.32, max: 0.32, color: Math.random() < 0.5 ? '#ff8500' : '#ffd60a', r: 6 + Math.random() * 7 });
  }
  if (k.shield > 0) k.shield -= dt;
  if (off && Math.abs(fwd) > 90 && Math.random() < 0.5)
    particles.push({ x: k.x, y: k.y + 14, vx: (Math.random() - 0.5) * 90, vy: -Math.random() * 60, life: 0.5, max: 0.5, color: sand ? '#e9c46a' : '#90be6d', r: 3 + Math.random() * 4 });
}
function aiControl(k, dt) {
  const look = 130 + Math.abs(k.speed) * 0.55;
  const wobble = Math.sin(raceTime * 0.35 + k.aiPhase) * 34;
  let lat = clamp(k.aiLat + wobble, -68, 68);
  for (const b of bananas) { // dodge bananas near the racing line
    const dx = b.x - k.x, dy = b.y - k.y;
    if (dx * dx + dy * dy < 150 * 150) lat = clamp(lat + (k.lateral > 0 ? 55 : -55), -72, 72);
  }
  const p = nearestOnTrack(k);
  const target = pointAt(p.s + look, lat);
  const desired = Math.atan2(target.y - k.y, target.x - k.x);
  const diff = angDiff(desired, k.ang);
  const steer = clamp(diff * 2.4, -1, 1);
  let throttle = Math.abs(diff) > 0.85 ? 0.25 : Math.abs(diff) > 0.45 ? 0.62 : 1;
  const gap = player().total - k.total; // gentle rubber-banding keeps the pack honest
  if (gap > 700) throttle = 1; else if (gap < -900) throttle *= 0.9;
  if (k.item) {
    k.itemTimer -= dt;
    const someoneAhead = karts.some(o => o !== k && o.total > k.total && o.total - k.total < 520);
    if (k.itemTimer <= 0 && (k.item !== 'comet' || someoneAhead)) { useItem(k); k.itemTimer = 2.5 + Math.random() * 4; }
  }
  return { steer, throttle, drift: Math.abs(diff) > 0.55 && k.speed > 240 };
}
function playerControl() {
  const up = keys.ArrowUp || keys.KeyW, down = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  return { steer: (right ? 1 : 0) - (left ? 1 : 0), throttle: up ? 1 : down ? -1 : 0, drift: !!(keys.ShiftLeft || keys.ShiftRight) };
}
function updateProgress(k) {
  const p = nearestOnTrack(k);
  let delta = p.s - k.prevS;
  if (delta < -TRACK_LEN / 2) delta += TRACK_LEN;
  if (delta > TRACK_LEN / 2) delta -= TRACK_LEN;
  if (Math.abs(delta) < 260) k.total += delta;
  k.prevS = p.s;
  const newLap = clamp(Math.floor(k.total / TRACK_LEN) + 1, 1, LAPS);
  if (newLap > k.lap && !k.finished) {
    k.lastLap = raceTime - k.lapStart; k.bestLap = Math.min(k.bestLap, k.lastLap); k.lapStart = raceTime;
    if (k.isPlayer) { sfx.lap(); say(newLap === LAPS ? 'FINAL LAP!' : 'LAP ' + newLap + ' / ' + LAPS, 1.8); }
  }
  k.lap = newLap;
  if (!k.finished && k.total >= LAPS * TRACK_LEN) {
    k.finished = true; k.finishTime = raceTime;
    k.lastLap = raceTime - k.lapStart; k.bestLap = Math.min(k.bestLap, k.lastLap);
    if (k.isPlayer) finishRace();
  }
}
function finishRace() {
  state = 'finish'; updatePositions(); sfx.fanfare();
  const pl = player();
  for (let i = 0; i < 160; i++) confetti.push({
    x: pl.x + (Math.random() - 0.5) * 700, y: pl.y - 260 - Math.random() * 240,
    vx: (Math.random() - 0.5) * 70, vy: 90 + Math.random() * 130, rot: Math.random() * TAU,
    vr: (Math.random() - 0.5) * 9, color: ['#ffcf3f', '#e63946', '#2ec4b6', '#8338ec', '#ff8fab'][i % 5]
  });
}
function update(dt) {
  if (messageT > 0) messageT -= dt;
  shake = Math.max(0, shake - dt * 26);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  for (const c of confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; if (c.y > player().y + 420) c.y = player().y - 420; }
  if (state === 'countdown') {
    const before = Math.ceil(countdownT);
    countdownT -= dt;
    const after = Math.ceil(countdownT);
    if (after !== before && after > 0) sfx.count();
    if (countdownT <= 0) { state = 'race'; raceTime = 0; karts.forEach(k => k.lapStart = 0); say('GO!', 1.0); sfx.go(); }
    return;
  }
  if (state !== 'race' && state !== 'finish') return;
  if (paused) return;
  if (state === 'race') raceTime += dt;
  for (const k of karts) {
    if (k.roulette > 0) { k.roulette -= dt; if (k.roulette <= 0) grantItem(k); }
    const ctl = k.finished ? aiControl(k, dt) : k.isPlayer ? playerControl() : aiControl(k, dt);
    if (state === 'finish' && k.isPlayer) ctl.throttle = Math.min(ctl.throttle, 0.35);
    driveKart(k, ctl, dt);
    updateProgress(k);
  }
  // kart-vs-kart bumps
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy;
    if (d2 < 46 * 46 && d2 > 0.01) {
      const d = Math.sqrt(d2); dx /= d; dy /= d; const push = (46 - d) / 2;
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
      const rel = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
      if (rel < 0) { a.vx += dx * rel * 0.55; a.vy += dy * rel * 0.55; b.vx -= dx * rel * 0.55; b.vy -= dy * rel * 0.55; }
    }
  }
  for (const box of boxes) {
    if (!box.active) { box.timer -= dt; if (box.timer <= 0) box.active = true; continue; }
    box.spin += dt * 2.4;
    for (const k of karts) {
      if (!k.item && k.roulette <= 0 && Math.hypot(k.x - box.x, k.y - box.y) < 40) {
        box.active = false; box.timer = 6; k.roulette = 0.75;
        burst(box.x, box.y, '#7bf1a8', 12, 150); break;
      }
    }
  }
  for (const pad of pads) {
    pad.cool -= dt;
    for (const k of karts) if (Math.hypot(k.x - pad.x, k.y - pad.y) < 52 && k.boost < 0.8) {
      k.boost = Math.max(k.boost, 1.0); if (k.isPlayer && pad.cool <= 0) { sfx.boost(); say('BOOST PAD!', 0.8); }
      pad.cool = 1.2;
    }
  }
  for (const b of bananas) b.arm -= dt;
  bananas = bananas.filter(b => {
    for (const k of karts) {
      if (b.arm > 0 && k === b.owner) continue;
      if (Math.hypot(k.x - b.x, k.y - b.y) < 30) { hitKart(k, b.owner); return false; }
    }
    return true;
  });
  comets = comets.filter(c => {
    c.life -= dt;
    let target = null, best = 460;
    for (const k of karts) {
      if (k === c.owner || k.finished) continue;
      const d = Math.hypot(k.x - c.x, k.y - c.y);
      if (k.total > c.owner.total && d < best) { best = d; target = k; }
    }
    if (target) {
      const desired = Math.atan2(target.y - c.y, target.x - c.x);
      const cur = Math.atan2(c.vy, c.vx), turn = clamp(angDiff(desired, cur), -2.6 * dt, 2.6 * dt);
      const sp = Math.hypot(c.vx, c.vy);
      c.vx = Math.cos(cur + turn) * sp; c.vy = Math.sin(cur + turn) * sp;
    }
    c.x += c.vx * dt; c.y += c.vy * dt;
    particles.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, life: 0.35, max: 0.35, color: '#e0aaff', r: 4 });
    for (const k of karts) if (k !== c.owner && Math.hypot(k.x - c.x, k.y - c.y) < 34) { hitKart(k, c.owner); return false; }
    return c.life > 0;
  });
  updatePositions();
  const pl = player();
  const lookX = pl.x + pl.vx * 0.32, lookY = pl.y + pl.vy * 0.32;
  cam.x = lerp(cam.x, lookX, 1 - Math.exp(-4.5 * dt));
  cam.y = lerp(cam.y, lookY, 1 - Math.exp(-4.5 * dt));
  cam.zoom = lerp(cam.zoom, 1.02 - clamp(Math.abs(pl.speed) / 560, 0, 1) * 0.13, 1 - Math.exp(-2 * dt));
  if (engineGain && !muted && state === 'race') {
    engineGain.gain.value = 0.012 + Math.abs(pl.speed) / 560 * 0.03;
    engineOsc.frequency.value = 55 + Math.abs(pl.speed) * 0.32 + (pl.boost > 0 ? 45 : 0);
  } else if (engineGain) engineGain.gain.value = 0;
}

// ---------- rendering ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function trackPath(lateral = 0) {
  ctx.beginPath();
  for (let i = 0; i < track.length; i++) {
    const p = track[i], x = p.x + p.nx * lateral, y = p.y + p.ny * lateral;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
function drawWorld(t) {
  // sunset-tinted grass with mowing stripes
  const g = ctx.createLinearGradient(0, 0, 2400, 1520);
  g.addColorStop(0, '#57a773'); g.addColorStop(0.55, '#40916c'); g.addColorStop(1, '#2d6a4f');
  ctx.fillStyle = g; ctx.fillRect(-400, -400, 3200, 2320);
  ctx.save(); ctx.globalAlpha = 0.10; ctx.fillStyle = '#ffffff';
  for (let x = -400; x < 2800; x += 240) ctx.fillRect(x, -400, 120, 2320);
  ctx.restore();
  for (const f of flowers) { ctx.fillStyle = f.c; ctx.beginPath(); ctx.arc(f.x, f.y, 3.2, 0, TAU); ctx.fill(); }
  for (const r of rocks) { ctx.fillStyle = '#8d99ae'; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.7, 0.4, 0, TAU); ctx.fill(); }
  // pond inside the loop
  ctx.fillStyle = '#48cae4'; ctx.beginPath(); ctx.ellipse(1245, 745, 215, 128, -0.25, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(1180, 705, 110, 42, -0.25, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f4e1b6'; ctx.beginPath(); ctx.ellipse(1245, 745, 232, 143, -0.25, 0, TAU);
  ctx.globalCompositeOperation = 'destination-over'; ctx.fill(); ctx.globalCompositeOperation = 'source-over';

  // sand runoff, kerbs, asphalt
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  trackPath(); ctx.strokeStyle = '#e9c46a'; ctx.lineWidth = (ROAD_HALF + 40) * 2; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#f8f9fa'; ctx.lineWidth = (ROAD_HALF + 15) * 2; ctx.stroke();
  ctx.setLineDash([52, 52]); trackPath(); ctx.strokeStyle = '#e63946'; ctx.lineWidth = (ROAD_HALF + 15) * 2; ctx.stroke(); ctx.setLineDash([]);
  const ag = ctx.createLinearGradient(0, 0, 2400, 1520);
  ag.addColorStop(0, '#4a4e69'); ag.addColorStop(1, '#34364f');
  trackPath(); ctx.strokeStyle = ag; ctx.lineWidth = ROAD_HALF * 2; ctx.stroke();
  ctx.globalAlpha = 0.16; trackPath(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = ROAD_HALF * 2 - 46; ctx.stroke(); ctx.globalAlpha = 1;
  for (const lat of [-ROAD_HALF + 9, ROAD_HALF - 9]) {
    trackPath(lat); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.setLineDash([34, 40]); trackPath(); ctx.strokeStyle = 'rgba(255,209,102,.75)'; ctx.lineWidth = 6; ctx.stroke(); ctx.setLineDash([]);

  // start/finish chequered line + grid slots
  const s0 = pointAt(0, 0);
  ctx.save(); ctx.translate(s0.x, s0.y); ctx.rotate(s0.ang);
  for (let rI = 0; rI < 2; rI++) for (let cI = 0; cI < 12; cI++) {
    ctx.fillStyle = (rI + cI) % 2 ? '#141414' : '#ffffff';
    ctx.fillRect(-13 + rI * 13, -ROAD_HALF + cI * (ROAD_HALF * 2 / 12), 13, ROAD_HALF * 2 / 12);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4;
  for (let gp = 0; gp < 8; gp++) {
    const row = Math.floor(gp / 2), col = gp % 2;
    const p = pointAt(-70 - row * 78, col === 0 ? -46 : 46);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.strokeRect(-30, -24, 60, 48); ctx.restore();
  }
  // grandstand + billboard near the start
  const gs = pointAt(-120, -235);
  ctx.save(); ctx.translate(gs.x, gs.y); ctx.rotate(gs.ang);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(-148, -44, 310, 104, 12); ctx.fill();
  ctx.fillStyle = '#6d597a'; rr(-155, -52, 310, 104, 12); ctx.fill();
  for (let rI = 0; rI < 4; rI++) for (let i = 0; i < 26; i++) {
    ctx.fillStyle = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#ffffff'][(i + rI * 2) % 5];
    ctx.beginPath(); ctx.arc(-140 + i * 11, -36 + rI * 22, 4.4, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#ffffff'; ctx.font = '900 25px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SUNSET GRAND PRIX', 0, 46); ctx.restore();
  for (const [f, lat, c] of [[0.16, 215, '#ef476f'], [0.47, -225, '#06d6a0'], [0.78, 220, '#ffd166']]) {
    const p = pointAt(TRACK_LEN * f, lat);
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(6, 26, 58, 14, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-58, 24); ctx.lineTo(0, -52); ctx.lineTo(58, 24); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.moveTo(-20, 24); ctx.lineTo(0, -52); ctx.lineTo(20, 24); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // boost pads: orange chevrons
  for (const pad of pads) {
    ctx.save(); ctx.translate(pad.x, pad.y); ctx.rotate(pad.ang);
    const pulse = 0.75 + Math.sin(t * 6) * 0.25;
    ctx.globalAlpha = pulse;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 2 ? '#ffd60a' : '#ff8500';
      ctx.beginPath(); const ox = -30 + i * 26;
      ctx.moveTo(ox, -34); ctx.lineTo(ox + 24, 0); ctx.lineTo(ox, 34); ctx.lineTo(ox + 12, 0); ctx.closePath(); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // item boxes
  for (const box of boxes) {
    if (!box.active) continue;
    const bob = Math.sin(t * 3 + box.spin) * 4;
    ctx.save(); ctx.translate(box.x, box.y + bob); ctx.rotate(Math.sin(box.spin) * 0.35);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(0, 26 - bob, 24, 8, 0, 0, TAU); ctx.fill();
    const bg = ctx.createLinearGradient(-24, -24, 24, 24);
    bg.addColorStop(0, '#80ffdb'); bg.addColorStop(0.5, '#48bfe3'); bg.addColorStop(1, '#6930c3');
    ctx.fillStyle = bg; rr(-25, -25, 50, 50, 11); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; rr(-25, -25, 50, 50, 11); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 34px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2); ctx.restore();
  }
  for (const b of bananas) drawBanana(b.x, b.y, b.rot, 1);
  // trees above ground, below karts
  for (const tr of trees) {
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(tr.x + 10, tr.y + 14, tr.r, tr.r * 0.55, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = tr.hue < 0.25 ? '#e76f51' : tr.hue < 0.5 ? '#f4a261' : '#1b4332';
    ctx.beginPath(); ctx.arc(tr.x, tr.y, tr.r, 0, TAU); ctx.fill();
    ctx.fillStyle = tr.hue < 0.5 ? '#ffb703' : '#2d6a4f';
    ctx.beginPath(); ctx.arc(tr.x - tr.r * 0.3, tr.y - tr.r * 0.3, tr.r * 0.62, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(tr.x - tr.r * 0.42, tr.y - tr.r * 0.45, tr.r * 0.3, 0, TAU); ctx.fill();
  }
}
function drawBanana(x, y, rot, scale) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(scale, scale);
  ctx.strokeStyle = '#ffd60a'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -4, 17, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
  ctx.strokeStyle = '#e0a800'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, -4, 12, Math.PI * 0.2, Math.PI * 0.9); ctx.stroke();
  ctx.fillStyle = '#6a994e'; ctx.fillRect(11, -16, 6, 9);
  ctx.restore();
}
function drawKart(k, t) {
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = 'rgba(0,0,0,.32)'; ctx.beginPath(); ctx.ellipse(4, 9, 36, 22, k.ang, 0, TAU); ctx.fill();
  ctx.rotate(k.ang);
  // wheels
  ctx.fillStyle = '#17171c';
  for (const [wx, wy] of [[19, -21], [19, 21], [-19, -22], [-19, 22]]) { rr(wx - 10, wy - 7, 20, 14, 5); ctx.fill(); }
  ctx.fillStyle = '#ced4da';
  for (const [wx, wy] of [[19, -21], [19, 21], [-19, -22], [-19, 22]]) { ctx.beginPath(); ctx.arc(wx, wy, 4.4, 0, TAU); ctx.fill(); }
  // spoiler
  ctx.fillStyle = k.def.trim; rr(-36, -24, 11, 48, 4); ctx.fill();
  ctx.fillStyle = '#22223b'; ctx.fillRect(-27, -14, 7, 5); ctx.fillRect(-27, 9, 7, 5);
  // body: nose + side pods
  const bg = ctx.createLinearGradient(-30, -22, 34, 22);
  bg.addColorStop(0, k.def.body); bg.addColorStop(1, k.def.trim);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(38, 0); ctx.quadraticCurveTo(34, -15, 14, -17); ctx.lineTo(-16, -20);
  ctx.quadraticCurveTo(-30, -19, -30, -8); ctx.lineTo(-30, 8); ctx.quadraticCurveTo(-30, 19, -16, 20);
  ctx.lineTo(14, 17); ctx.quadraticCurveTo(34, 15, 38, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.ellipse(22, 0, 12, 7.5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#22223b'; ctx.font = '900 12px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(RACERS.indexOf(k.def) + 1), 22, 1);
  // seat + driver
  ctx.fillStyle = '#22223b'; rr(-20, -13, 24, 26, 8); ctx.fill();
  ctx.fillStyle = k.def.trim; ctx.beginPath(); ctx.ellipse(-7, 0, 11, 12, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = k.def.helmet; ctx.beginPath(); ctx.arc(-4, 0, 10.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#14213d'; ctx.beginPath(); ctx.ellipse(2, 0, 6, 8.4, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
  ctx.fillStyle = k.def.body; ctx.fillRect(-13, -3, 15, 6);
  // steering wheel + exhausts
  ctx.strokeStyle = '#17171c'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(8, 0, 6.5, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#adb5bd'; ctx.fillRect(-34, -9, 7, 5); ctx.fillRect(-34, 4, 7, 5);
  ctx.restore();
  if (k.shield > 0) {
    const sg = ctx.createRadialGradient(k.x - 12, k.y - 14, 6, k.x, k.y, 52);
    sg.addColorStop(0, 'rgba(160,225,255,.12)'); sg.addColorStop(0.8, 'rgba(90,190,255,.30)'); sg.addColorStop(1, 'rgba(160,225,255,.75)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(k.x, k.y, 50 + Math.sin(t * 5) * 2.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(200,240,255,.9)'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (k.spin > 0) {
    ctx.fillStyle = '#ffe66d'; ctx.font = '900 24px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('★ ★ ★', k.x, k.y - 44);
  }
  // name label
  ctx.font = '800 15px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
  const label = k.isPlayer ? '▼ YOU' : k.name;
  const wdt = ctx.measureText(label).width + 16;
  ctx.fillStyle = k.isPlayer ? 'rgba(230,57,70,.92)' : 'rgba(20,20,40,.68)';
  const bobY = k.isPlayer ? Math.sin(t * 5) * 3 : 0;
  rr(k.x - wdt / 2, k.y - 62 + bobY, wdt, 22, 11); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; ctx.fillText(label, k.x, k.y - 50 + bobY);
}
function drawItemIcon(x, y, type, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (type === 'banana') drawBanana(0, 2, -0.5, 1.15);
  else if (type === 'shield') {
    ctx.fillStyle = '#3a86ff'; ctx.beginPath();
    ctx.moveTo(0, -24); ctx.quadraticCurveTo(20, -18, 20, -4); ctx.quadraticCurveTo(20, 16, 0, 26);
    ctx.quadraticCurveTo(-20, 16, -20, -4); ctx.quadraticCurveTo(-20, -18, 0, -24); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
  } else if (type === 'boost') {
    ctx.fillStyle = '#ff8500'; ctx.beginPath();
    ctx.moveTo(0, -27); ctx.quadraticCurveTo(17, -6, 11, 16); ctx.quadraticCurveTo(5, 26, 0, 19);
    ctx.quadraticCurveTo(-5, 26, -11, 16); ctx.quadraticCurveTo(-17, -6, 0, -27); ctx.fill();
    ctx.fillStyle = '#ffd60a'; ctx.beginPath();
    ctx.moveTo(0, -10); ctx.quadraticCurveTo(9, 2, 5, 14); ctx.quadraticCurveTo(0, 19, -5, 14);
    ctx.quadraticCurveTo(-9, 2, 0, -10); ctx.fill();
  } else if (type === 'comet') {
    ctx.strokeStyle = 'rgba(199,125,255,.8)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-24, 20); ctx.lineTo(-4, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-14, 26); ctx.lineTo(-2, 8); ctx.stroke();
    ctx.fillStyle = '#e0aaff'; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 9 : 21;
      const px = 8 + Math.cos(a) * r, py = -8 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6; ctx.stroke();
  }
  ctx.restore();
}

function panel(x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(18,16,44,${alpha})`; rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; rr(x, y, w, h, 18); ctx.stroke();
}
function bigText(text, x, y, size, color = '#ffffff', align = 'left') {
  ctx.font = `900 ${size}px Trebuchet MS, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = Math.max(3, size / 9); ctx.strokeStyle = 'rgba(10,8,32,.85)';
  ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
}
function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 0.62);
  const sx = v => x + 14 + (v / 2400) * (w - 28), sy = v => y + 12 + (v / 1520) * (h - 24);
  ctx.beginPath();
  track.forEach((p, i) => i === 0 ? ctx.moveTo(sx(p.x), sy(p.y)) : ctx.lineTo(sx(p.x), sy(p.y)));
  ctx.closePath(); ctx.strokeStyle = '#f8f9fa'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#4a4e69'; ctx.lineWidth = 4; ctx.stroke();
  const s0 = pointAt(0, 0);
  ctx.fillStyle = '#ffd60a'; ctx.fillRect(sx(s0.x) - 3, sy(s0.y) - 7, 6, 14);
  for (const k of karts) {
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.isPlayer ? 7 : 5, 0, TAU); ctx.fill();
    ctx.strokeStyle = k.isPlayer ? '#ffffff' : 'rgba(0,0,0,.5)'; ctx.lineWidth = 2.4; ctx.stroke();
  }
}
function drawHUD(t) {
  const pl = player(); if (!pl) return;
  // lap (top-left, huge)
  panel(18, 16, 252, 104);
  bigText('LAP ' + pl.lap + '/' + LAPS, 40, 76, 54, '#ffd60a');
  ctx.font = '700 21px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff'; ctx.textAlign = 'left';
  ctx.fillText('TIME ' + fmtTime(raceTime), 42, 106);
  // position (top-right, huge) + minimap
  panel(W - 272, 16, 254, 104);
  bigText(ORD[pl.pos - 1], W - 238, 82, 62, pl.pos === 1 ? '#7bf1a8' : '#ffffff');
  ctx.font = '800 22px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff';
  ctx.fillText('of 8 racers', W - 236, 108);
  if (state !== 'finish') drawMinimap(W - 272, 132, 254, 176);
  // item slot (bottom-left, huge)
  panel(18, H - 158, 252, 140);
  ctx.font = '800 19px Trebuchet MS, sans-serif'; ctx.fillStyle = '#cdd6ff'; ctx.textAlign = 'left';
  ctx.fillText('ITEM — SPACE', 40, H - 126);
  if (pl.roulette > 0) {
    const types = Object.keys(ITEMS);
    drawItemIcon(84, H - 72, types[Math.floor(t * 14) % 4], 1.25);
    bigText('???', 132, H - 54, 40, '#ffffff');
  } else if (pl.item) {
    const pulse = 1.2 + Math.sin(t * 6) * 0.08;
    drawItemIcon(84, H - 72, pl.item, pulse);
    bigText(ITEMS[pl.item].label, 128, H - 56, 36, ITEMS[pl.item].color);
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3; ctx.setLineDash([8, 8]);
    rr(48, H - 108, 74, 74, 14); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = '700 21px Trebuchet MS, sans-serif'; ctx.fillStyle = '#aab3e8';
    ctx.fillText('grab a ?', 136, H - 78); ctx.fillText('box!', 136, H - 50);
  }
  if (pl.shield > 0) { ctx.font = '800 19px Trebuchet MS, sans-serif'; ctx.fillStyle = '#7cc7ff'; ctx.fillText('SHIELD ' + pl.shield.toFixed(0) + 's', 40, H - 24); }
  // speed (bottom-right, huge)
  panel(W - 272, H - 158, 254, 140);
  const kmh = Math.round(Math.abs(pl.speed) * 0.36);
  bigText(String(kmh), W - 238, H - 62, 68, pl.boost > 0 ? '#ff8500' : '#ffffff');
  ctx.font = '800 24px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff';
  ctx.fillText('km/h', W - 112, H - 62);
  ctx.fillStyle = 'rgba(255,255,255,.25)'; rr(W - 238, H - 44, 186, 14, 7); ctx.fill();
  ctx.fillStyle = pl.boost > 0 ? '#ff8500' : '#2ec4b6';
  rr(W - 238, H - 44, 186 * clamp(Math.abs(pl.speed) / 560, 0, 1), 14, 7); ctx.fill();
  if (pl.drift > 0.25) bigText(pl.drift > 0.85 ? 'DRIFT READY!' : 'DRIFTING…', W / 2, H - 42, 34, pl.drift > 0.85 ? '#4cc9f0' : '#f1fa8c', 'center');
  // centre message
  if (messageT > 0 && message) {
    const scale = 1 + Math.max(0, messageT - 1.35) * 0.5;
    bigText(message, W / 2, 150, Math.round(58 * scale), '#ffd60a', 'center');
  }
  // standings strip (left, under lap; hidden on the finish screen, which has its own table)
  if (state !== 'finish') {
  panel(18, 132, 252, 8 * 27 + 18, 0.55);
  [...karts].sort((a, b) => a.pos - b.pos).forEach((k, i) => {
    const y = 132 + 34 + i * 27;
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(46, y - 6, 8, 0, TAU); ctx.fill();
    ctx.font = (k.isPlayer ? '900' : '700') + ' 19px Trebuchet MS, sans-serif';
    ctx.fillStyle = k.isPlayer ? '#ffd60a' : '#e8e8ff'; ctx.textAlign = 'left';
    ctx.fillText((i + 1) + '. ' + k.name + (k.finished ? '  ✓' : ''), 64, y);
  });
  }
  ctx.font = '600 16px Trebuchet MS, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.textAlign = 'center';
  ctx.fillText('WASD / arrows drive · SPACE item · SHIFT drift · P pause · M ' + (muted ? 'unmute' : 'mute'), W / 2, H - 12);
}
function addButton(x, y, w, h, label, fn, color = '#e63946') {
  buttons.push({ x, y, w, h, fn });
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = hover ? '#ff5964' : color; rr(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; rr(x, y, w, h, 16); ctx.stroke();
  ctx.font = '900 ' + (label.length > 10 ? 25 : 30) + 'px Trebuchet MS, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
}
function drawTitle(t) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(38,16,74,.30)'); grad.addColorStop(1, 'rgba(20,8,44,.78)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // sunset disc
  const sg = ctx.createRadialGradient(W * 0.78, H * 0.22, 10, W * 0.78, H * 0.22, 190);
  sg.addColorStop(0, 'rgba(255,214,102,.95)'); sg.addColorStop(0.45, 'rgba(255,133,0,.55)'); sg.addColorStop(1, 'rgba(255,133,0,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(W * 0.78, H * 0.22, 190, 0, TAU); ctx.fill();
  bigText('SUNSET KART', W / 2, 150, 92, '#ffd60a', 'center');
  bigText('GRAND PRIX', W / 2, 242, 92, '#ff8fab', 'center');
  ctx.font = '700 27px Trebuchet MS, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
  ctx.fillText('8 karts · 3 laps · item boxes · drift boosts — cross the line first!', W / 2, 292);
  panel(W / 2 - 330, 322, 660, 196, 0.78);
  ctx.font = '700 24px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff'; ctx.textAlign = 'left';
  const lines = [
    '🏁  WASD / arrow keys — drive & steer',
    '🎁  Drive through ? boxes, SPACE — use item',
    '💨  SHIFT + steer — drift, release for a boost',
    '🍌  Boost · Shield · Banana · homing Comet'
  ];
  lines.forEach((s, i) => ctx.fillText(s, W / 2 - 292, 372 + i * 42));
  addButton(W / 2 - 170, 548, 340, 74, '▶  START RACE', () => { ensureAudio(); startCountdown(); });
  addButton(W / 2 + 196, 548, 150, 74, muted ? '🔇 OFF' : '🔊 ON', () => { muted = !muted; }, '#3a506b');
  ctx.font = '600 19px Trebuchet MS, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.textAlign = 'center';
  ctx.fillText('or press ENTER · click during a race also fires your item', W / 2, 662);
}
function drawCountdown() {
  const lit = clamp(3 - Math.ceil(countdownT) + 1, 0, 3);
  panel(W / 2 - 170, 44, 340, 118, 0.8);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lit ? '#e63946' : '#3a3a55';
    ctx.beginPath(); ctx.arc(W / 2 - 92 + i * 92, 96, 34, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke();
    if (i < lit) { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(W / 2 - 104 + i * 92, 84, 11, 0, TAU); ctx.fill(); }
  }
  bigText(countdownT > 0.6 ? 'READY…' : 'GO!', W / 2, 212, 54, '#ffd60a', 'center');
}
function drawFinish() {
  const pl = player();
  const pw = 470, px = W - pw - 26, py = 126;
  panel(px, py, pw, 512, 0.9);
  bigText(pl.pos === 1 ? '🏆 YOU WIN!' : 'FINISH — ' + ORD[pl.pos - 1], px + pw / 2, py + 66, 46, pl.pos === 1 ? '#ffd60a' : '#ffffff', 'center');
  ctx.font = '700 22px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff'; ctx.textAlign = 'center';
  ctx.fillText('Your time ' + fmtTime(pl.finishTime) + ' · best lap ' + fmtTime(pl.bestLap), px + pw / 2, py + 102);
  [...karts].sort((a, b) => a.pos - b.pos).forEach((k, i) => {
    const y = py + 150 + i * 36;
    if (k.isPlayer) { ctx.fillStyle = 'rgba(255,214,10,.22)'; rr(px + 18, y - 26, pw - 36, 34, 9); ctx.fill(); }
    ctx.fillStyle = k.def.body; ctx.beginPath(); ctx.arc(px + 48, y - 7, 10, 0, TAU); ctx.fill();
    ctx.font = (k.isPlayer ? '900' : '700') + ' 23px Trebuchet MS, sans-serif';
    ctx.fillStyle = k.isPlayer ? '#ffd60a' : '#ffffff'; ctx.textAlign = 'left';
    const gap = k.finished ? fmtTime(k.finishTime) : '+' + Math.max(0, Math.round((LAPS * TRACK_LEN - k.total) / 300)) + 's';
    ctx.fillText(ORD[i] + '  ' + k.name, px + 70, y);
    ctx.textAlign = 'right'; ctx.fillText(gap, px + pw - 34, y);
  });
  addButton(px + 30, py + 436, 202, 58, '↻ RACE AGAIN', () => startCountdown());
  addButton(px + pw - 232, py + 436, 202, 58, 'TITLE', () => { state = 'title'; resetRace(); }, '#3a506b');
}
function render(t) {
  buttons = [];
  ctx.fillStyle = '#1d1033'; ctx.fillRect(0, 0, W, H);
  let cx = cam.x, cy = cam.y, zoom = cam.zoom;
  if (state === 'title') { cx = 1120; cy = 800; zoom = Math.min(W / 2150, H / 1350); }
  ctx.save();
  const shx = shake ? (Math.random() - 0.5) * shake : 0, shy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.translate(W / 2 + shx, H / 2 + shy); ctx.scale(zoom, zoom); ctx.translate(-cx, -cy);
  drawWorld(t);
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1) * 0.85;
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const c of comets) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(Math.atan2(c.vy, c.vx));
    const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.4, '#e0aaff'); cg.addColorStop(1, 'rgba(147,51,234,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.fill();
    drawItemIcon(0, 0, 'comet', 0.85); ctx.restore();
  }
  [...karts].sort((a, b) => a.y - b.y).forEach(k => drawKart(k, t));
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color; ctx.fillRect(-7, -3.5, 14, 7); ctx.restore();
  }
  ctx.restore();
  // warm sunset vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(255,140,0,0)'); vg.addColorStop(1, 'rgba(60,10,60,.38)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (state === 'title') drawTitle(t);
  else {
    drawHUD(t);
    if (state === 'countdown') drawCountdown();
    if (state === 'finish') drawFinish();
    if (paused) {
      ctx.fillStyle = 'rgba(10,8,32,.55)'; ctx.fillRect(0, 0, W, H);
      bigText('PAUSED', W / 2, H / 2, 72, '#ffffff', 'center');
      ctx.font = '700 24px Trebuchet MS, sans-serif'; ctx.fillStyle = '#e8e8ff'; ctx.textAlign = 'center';
      ctx.fillText('press P to resume · R to restart', W / 2, H / 2 + 48);
    }
  }
}

// ---------- screenshot scenes (?shot=start|race|item|finish) ----------
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
function place(k, s, lat, total, speed) {
  const p = pointAt(s, lat);
  k.x = p.x; k.y = p.y; k.ang = p.ang; k.idx = p.idx; k.lateral = lat; k.distC = Math.abs(lat);
  k.vx = p.tx * speed; k.vy = p.ty * speed; k.speed = speed;
  k.total = total; k.prevS = ((s % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
  k.lap = clamp(Math.floor(total / TRACK_LEN) + 1, 1, LAPS);
}
function setupShot(mode) {
  resetRace();
  const pl = player();
  const others = karts.filter(k => !k.isPlayer);
  if (mode === 'start') {
    state = 'countdown'; countdownT = 1.4; raceTime = 0;
    cam.x = pl.x + 120; cam.y = pl.y - 30; cam.zoom = 1.02;
  } else if (mode === 'race') {
    state = 'race'; raceTime = 74.6;
    const s = TRACK_LEN * 0.335;
    place(pl, s, -18, TRACK_LEN + s, 468); pl.boost = 1.2; pl.item = 'boost';
    place(others[0], s + 210, 34, TRACK_LEN + s + 210, 340);
    place(others[1], s + 96, -58, TRACK_LEN + s + 96, 332);
    place(others[2], s - 150, 48, TRACK_LEN + s - 150, 326);
    place(others[3], s - 265, -30, TRACK_LEN + s - 265, 318);
    place(others[4], s - 380, 22, TRACK_LEN + s - 380, 310);
    place(others[5], s - 500, -52, TRACK_LEN + s - 500, 302);
    place(others[6], s - 630, 40, TRACK_LEN + s - 630, 295);
    boxes.forEach((b, i) => { if (i < 4) { const p = pointAt(s + 430, [-66, -22, 22, 66][i]); b.x = p.x; b.y = p.y; b.active = true; } });
    for (let i = 0; i < 26; i++) particles.push({ x: pl.x - Math.cos(pl.ang) * (36 + i * 7), y: pl.y - Math.sin(pl.ang) * (36 + i * 7) + (Math.random() - 0.5) * 22, vx: 0, vy: 0, life: 0.3, max: 0.32, color: i % 2 ? '#ff8500' : '#ffd60a', r: 5 + Math.random() * 8 });
    say('LAP 2 / 3', 2);
    cam.x = pl.x + 90; cam.y = pl.y; cam.zoom = 1.0;
  } else if (mode === 'item') {
    state = 'race'; raceTime = 121.3;
    const s = TRACK_LEN * 0.565;
    place(pl, s, 10, TRACK_LEN * 2 + s, 338); pl.item = 'comet'; pl.shield = 7;
    place(others[0], s + 300, -26, TRACK_LEN * 2 + s + 300, 330);
    place(others[1], s + 150, 52, TRACK_LEN * 2 + s + 150, 324);
    place(others[2], s - 170, -44, TRACK_LEN * 2 + s - 170, 318);
    place(others[3], s - 320, 30, TRACK_LEN * 2 + s - 320, 310);
    place(others[4], s - 470, -18, TRACK_LEN * 2 + s - 470, 302);
    place(others[5], s - 620, 46, TRACK_LEN * 2 + s - 620, 296);
    place(others[6], s - 780, -38, TRACK_LEN * 2 + s - 780, 288);
    boxes.forEach((b, i) => { if (i < 4) { const p = pointAt(s + 470, [-66, -22, 22, 66][i]); b.x = p.x; b.y = p.y; b.active = true; } });
    const b1 = pointAt(s + 215, -6), b2 = pointAt(s - 90, 58);
    bananas.push({ x: b1.x, y: b1.y, owner: others[0], arm: 0, rot: 0.7 }, { x: b2.x, y: b2.y, owner: pl, arm: 0, rot: 2.2 });
    comets.push({ x: pl.x + Math.cos(pl.ang) * 190, y: pl.y + Math.sin(pl.ang) * 190, vx: Math.cos(pl.ang) * 640, vy: Math.sin(pl.ang) * 640, owner: pl, life: 3 });
    say('COMET AWAY!', 2);
    cam.x = pl.x + 110; cam.y = pl.y; cam.zoom = 1.0;
  } else if (mode === 'finish') {
    state = 'finish'; raceTime = 168.4;
    place(pl, 64, -14, LAPS * TRACK_LEN + 64, 372);
    pl.finished = true; pl.finishTime = 168.4; pl.bestLap = 54.2; pl.lap = 3;
    const gaps = [240, 430, 660, 920, 1210, 1530, 1900];
    others.forEach((k, i) => place(k, -gaps[i], [-44, 40, -20, 52, -54, 16, -34][i], LAPS * TRACK_LEN - gaps[i], 330 - i * 8));
    for (let i = 0; i < 150; i++) confetti.push({
      x: pl.x + (Math.random() - 0.5) * 760, y: pl.y - 300 + Math.random() * 430,
      vx: 0, vy: 0, rot: Math.random() * TAU, vr: 0, color: ['#ffcf3f', '#e63946', '#2ec4b6', '#8338ec', '#ff8fab'][i % 5]
    });
    cam.x = pl.x + 40; cam.y = pl.y - 10; cam.zoom = 1.0;
  }
  updatePositions();
}

// ---------- boot + main loop ----------
resetRace();
if (shotMode) setupShot(shotMode);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (!shotMode) update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
