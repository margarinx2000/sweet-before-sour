// SWEET BEFORE SOUR — a palm-sap tapper's season.
// Three.js r160 (vendored). Procedural grove, procedural tapper, real-time
// fermentation clocks, three-buyer market, 30-day season.
import * as THREE from 'three';

/* ============================== config ============================== */
const LOWFX = /lowfx/.test(location.search);
const DAYS = 30;
const SHIFT_SECONDS = 70;
const FERMENT_HANG = 0.55;      // ferment points per second, hanging pot
const FERMENT_INV = 0.22;       // per second, carried in inventory
const LIME_FACTOR = 0.5;        // lime pots ferment at half speed
const HOT_FACTOR = 1.35;
const RAIN_FACTOR = 0.9;
const FILL_THIN = 1 / 55;       // pot fraction per second after a thin shave
const FILL_DEEP = 1 / 30;       // after a deep cut
const FULL_SEAL_TIME = 15;      // seconds a brim-full pot may sit before the stalk seals
const OVERNIGHT_FERMENT = 18;   // hanging pots ferment this much while you sleep
const LIME_COST = 5, LIME_MAX = 6;
const DMG_PENALTY = 8, SPOIL_PENALTY = 5;
const PRICES = {
  sugar:   { sweet: 14, turning: 3,  wine: 1,  vinegar: 0 },
  toddy:   { sweet: 6,  turning: 12, wine: 13, vinegar: 2 },
  vinegar: { sweet: 3,  turning: 4,  wine: 5,  vinegar: 7 },
};
const BUYER_NAMES = { sugar: 'Sugar maker', toddy: 'Toddy buyer', vinegar: 'Vinegar collector' };
const FLOWER_DAYS = [1, 1, 1, 1, 4, 7, 10, 13, 16]; // per palm index
const WEATHERS = {
  sunny: { label: '☀ Clear', ferment: 1, rain: false },
  hot:   { label: '☀ Hot — ferments fast', ferment: HOT_FACTOR, rain: false },
  rain:  { label: '🌧 Rain — sap dilutes', ferment: RAIN_FACTOR, rain: true },
};

const fermentState = f => f < 35 ? 'sweet' : f < 60 ? 'turning' : f < 85 ? 'wine' : 'vinegar';
const SAP_COLORS = [ // gradient stops at ferment 0 / 35 / 60 / 85 / 100
  [0, new THREE.Color('#f6e2a0')], [35, new THREE.Color('#eda93e')], [60, new THREE.Color('#c05a35')],
  [85, new THREE.Color('#8a4a33')], [100, new THREE.Color('#7d805c')],
];
function sapColor(f, out) {
  for (let i = 1; i < SAP_COLORS.length; i++) {
    if (f <= SAP_COLORS[i][0]) {
      const [f0, c0] = SAP_COLORS[i - 1], [f1, c1] = SAP_COLORS[i];
      return out.copy(c0).lerp(c1, (f - f0) / (f1 - f0));
    }
  }
  return out.copy(SAP_COLORS[SAP_COLORS.length - 1][1]);
}

/* ============================== state ============================== */
let screen = 'title';           // title | dawn | dusk | market | end | pause
let pausedFrom = null;
let timeScale = 1;
let day = 1, shift = 'dawn';    // shift: 'dawn' | 'dusk'
let shiftTime = SHIFT_SECONDS;
let weather = 'sunny';
let money = 20, totalEarned = 0, damagedCrowns = 0, spoiledPots = 0, potsSold = 0;
let limeStock = 3;              // lime pots not currently hanging
let inventory = [];             // collected pots: {fill, ferment, lime, quality}
let selected = -1;              // selected palm index
let muted = localStorage.getItem('sbs-muted') === '1';
let bannerUntil = 0, toastUntil = 0;   // wall-clock deadlines (ms)
let marketReturn = 'dusk';      // where the market continue button leads

const stalks = [];              // one per palm, filled in buildGrove()

/* ============================== audio ============================== */
let AC = null, masterGain = null;
function audio() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = AC.createGain(); masterGain.gain.value = muted ? 0 : 0.5; masterGain.connect(AC.destination);
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq0, freq1, dur, type = 'sine', vol = 0.2, delay = 0) {
  if (muted) return; const ac = audio(), t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t + dur + 0.02);
}
function noiseBurst(dur = 0.12, vol = 0.12, freq = 1800) {
  if (muted) return; const ac = audio(), t = ac.currentTime;
  const len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  const g = ac.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(masterGain); src.start(t);
}
const sfx = {
  drip: () => tone(880 + Math.random() * 240, 420, 0.09, 'sine', 0.05),
  shave: () => { noiseBurst(0.1, 0.14, 2400); noiseBurst(0.08, 0.1, 1500); },
  hang: () => tone(300, 210, 0.1, 'triangle', 0.15),
  collect: () => { tone(520, 760, 0.09, 'triangle', 0.16); tone(760, 990, 0.1, 'triangle', 0.12, 0.07); },
  coin: () => { tone(1240, 1240, 0.07, 'square', 0.08); tone(1860, 1860, 0.12, 'square', 0.08, 0.07); },
  bell: () => { tone(1318, 1310, 0.7, 'sine', 0.16); tone(1760, 1750, 0.9, 'sine', 0.1, 0.16); },
  bad: () => tone(220, 130, 0.3, 'sawtooth', 0.1),
  chirp: () => { for (let i = 0; i < 3; i++) tone(2400 + Math.random() * 600, 3200, 0.09, 'sine', 0.05, i * 0.22 + Math.random() * 0.1); },
  seal: () => tone(340, 180, 0.25, 'triangle', 0.12),
};

/* ============================== renderer / scene ============================== */
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOWFX ? 1 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !LOWFX;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe8a06a, 50, 150);
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 300);
const CAM_CENTER = new THREE.Vector3(0, 9.2, 0);
let camTheta = 0.5, camFocus = new THREE.Vector3().copy(CAM_CENTER);
let camOverride = null;   // debug/screenshot camera: {pos, look}
let mouseNX = 0, mouseNY = 0;

const hemi = new THREE.HemisphereLight(0xffe0b8, 0x2c4632, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb37a, 2.3);
sun.castShadow = !LOWFX;
sun.shadow.mapSize.set(LOWFX ? 1024 : 2048, LOWFX ? 1024 : 2048);
sun.shadow.camera.left = -17; sun.shadow.camera.right = 17;
sun.shadow.camera.top = 17; sun.shadow.camera.bottom = -17;
sun.shadow.camera.far = 90; sun.shadow.bias = -0.0006;
scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight(0x91b8ff, 0.35);
fill.position.set(-12, 20, -18); scene.add(fill);

/* sky dome: canvas gradient, regenerated per shift */
const skyCanvas = document.createElement('canvas'); skyCanvas.width = 32; skyCanvas.height = 512;
const skyTex = new THREE.CanvasTexture(skyCanvas); skyTex.colorSpace = THREE.SRGBColorSpace;
const SKIES = {
  dawn: ['#274069', '#7d5a78', '#e8906f', '#ffd9a0'],
  dusk: ['#1d2547', '#5d3a5e', '#b8556f', '#ff9c4a'],
  title: ['#22355c', '#6d527a', '#dd8a66', '#ffcf96'],
};
function paintSky(kind) {
  const g = skyCanvas.getContext('2d'), cols = SKIES[kind];
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, cols[0]); grad.addColorStop(0.45, cols[1]);
  grad.addColorStop(0.72, cols[2]); grad.addColorStop(1, cols[3]);
  g.fillStyle = grad; g.fillRect(0, 0, 32, 512);
  skyTex.needsUpdate = true;
}
paintSky('title');
const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 16),
  new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }));
scene.add(sky);

/* sun glow billboard + soft drifting clouds */
const glowTex = canvasTex(128, 128, (g, w, h) => {
  const grad = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,255,255,.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,.16)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
}, false);
const cloudTex = canvasTex(256, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 16; i++) {
    const x = 30 + Math.random() * (w - 60), y = 44 + Math.random() * 40, r = 16 + Math.random() * 26;
    const grad = g.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,.34)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
}, false);
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
sunGlow.scale.set(58, 58, 1);
scene.add(sunGlow);
const clouds = [];
for (let i = 0; i < 6; i++) {
  const cl = new THREE.Sprite(new THREE.SpriteMaterial({
    map: cloudTex, color: 0xffe3c4, transparent: true, opacity: 0.32 + (i % 3) * 0.08, depthWrite: false, fog: false }));
  const a = i * 1.13 + 0.4, r = 95 + (i % 3) * 16;
  cl.position.set(Math.cos(a) * r, 27 + (i % 4) * 4.5, Math.sin(a) * r);
  cl.scale.set(38 + (i % 3) * 12, 13 + (i % 3) * 4, 1);
  cl.userData.drift = 0.12 + (i % 3) * 0.05;
  scene.add(cl); clouds.push(cl);
}
sunGlow.position.set(34, 15, 8).normalize().multiplyScalar(126);
sunGlow.position.y = 15;

function setShiftLighting(kind) {
  paintSky(kind);
  if (kind === 'dawn') {
    sun.position.set(38, 12.5, 8); sun.color.set(0xffb37a); sun.intensity = 2.3;
    hemi.color.set(0xffe0b8); scene.fog.color.set(0xe8a06a);
    sunGlow.material.color.set(0xffd9a0); sunGlow.material.opacity = 0.9;
    for (const cl of clouds) cl.material.color.set(0xffe3c4);
  } else {
    sun.position.set(-36, 9, -6); sun.color.set(0xff8c52); sun.intensity = 2.0;
    hemi.color.set(0xffc9a0); scene.fog.color.set(0xd97e56);
    sunGlow.material.color.set(0xff9c4a); sunGlow.material.opacity = 0.8;
    for (const cl of clouds) cl.material.color.set(0xe8a37e);
  }
  sunGlow.position.copy(sun.position).normalize().multiplyScalar(126);
  sunGlow.position.y = Math.max(13, sunGlow.position.y);
  sun.target.position.set(0, 8, 0);
}

/* ============================== canvas textures ============================== */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const frondTex = canvasTex(128, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#5d7038'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 0); g.stroke();
  const greens = ['#4d6b2f', '#678540', '#597a36', '#75904a', '#425f28'];
  for (let i = 0; i < 68; i++) {
    const y = 10 + i * 7.2, len = 54 * (1 - i / 88) + 8, sway = (i % 2 ? 3 : -2);
    g.lineWidth = 2.4;
    g.strokeStyle = i > 58 && i % 3 === 0 ? '#8a8544' : greens[i % greens.length];
    g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 - len * 0.6, y + 7, w / 2 - len, y + 19 + sway); g.stroke();
    g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + len * 0.6, y + 7, w / 2 + len, y + 19 - sway); g.stroke();
  }
});
const barkTex = canvasTex(128, 256, (g, w, h) => {
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#63492e'); grad.addColorStop(0.5, '#715639'); grad.addColorStop(1, '#5d4429');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // long vertical streaks, varied tone and alpha
  for (let i = 0; i < 340; i++) {
    g.fillStyle = ['#59422c', '#7d6244', '#4c3823', '#866c4b', '#3e2d1a'][i % 5];
    g.globalAlpha = 0.35 + (i % 4) * 0.16;
    const x = Math.random() * w;
    g.fillRect(x, Math.random() * h * 0.5, 1.5 + Math.random() * 3.5, 22 + Math.random() * 60);
  }
  g.globalAlpha = 1;
  // ring scars: aren trunks carry banded rings up their length
  for (let y = 8; y < h; y += 21 + (y % 3)) {
    g.fillStyle = 'rgba(38,26,14,.55)'; g.fillRect(0, y, w, 3.2);
    g.fillStyle = 'rgba(214,182,138,.28)'; g.fillRect(0, y + 3.2, w, 1.6);
  }
  // knots and mossy patches
  for (let i = 0; i < 9; i++) {
    g.fillStyle = 'rgba(30,20,10,.6)';
    g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 2.5 + Math.random() * 3, 4 + Math.random() * 5, 0, 0, 7); g.fill();
  }
  for (let i = 0; i < 12; i++) {
    g.fillStyle = 'rgba(84,102,52,.35)';
    g.beginPath(); g.ellipse(Math.random() * w, h * 0.55 + Math.random() * h * 0.45, 5 + Math.random() * 9, 3 + Math.random() * 6, 0, 0, 7); g.fill();
  }
  g.fillStyle = 'rgba(40,28,16,.45)';
  for (let x = 6; x < w; x += 14) g.fillRect(x, 0, 2, h);
});
barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping; barkTex.repeat.set(2, 5);
const barkBump = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 340; i++) {
    const v = 90 + (i * 37) % 110;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.random() * w, Math.random() * h * 0.5, 1.5 + Math.random() * 3.5, 22 + Math.random() * 60);
  }
  for (let y = 8; y < h; y += 21 + (y % 3)) { g.fillStyle = '#2e2e2e'; g.fillRect(0, y, w, 3.2); g.fillStyle = '#c8c8c8'; g.fillRect(0, y + 3.2, w, 1.6); }
}, false);
barkBump.wrapS = barkBump.wrapT = THREE.RepeatWrapping; barkBump.repeat.set(2, 5);
const groundTex = canvasTex(512, 512, (g, w, h) => {
  const grad = g.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, w / 2);
  grad.addColorStop(0, '#3d4c26'); grad.addColorStop(0.55, '#2c381a'); grad.addColorStop(1, '#1a240e');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = ['#46582e', '#243015', '#54653c', '#35331b'][i % 4];
    g.globalAlpha = 0.5; g.fillRect(Math.random() * w, Math.random() * h, 3, 3 + Math.random() * 6);
  }
  // soft tonal blotches
  for (let i = 0; i < 26; i++) {
    g.fillStyle = ['#2f3d1e', '#414f27', '#232d12'][i % 3]; g.globalAlpha = 0.16;
    g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 18 + Math.random() * 42, 12 + Math.random() * 26, Math.random() * 3, 0, 7); g.fill();
  }
  // leaf litter: fallen fronds and dry leaves in tan and brown
  for (let i = 0; i < 420; i++) {
    g.fillStyle = ['#8a6f3c', '#6e5626', '#a3834c', '#54431f', '#77603a'][i % 5];
    g.globalAlpha = 0.35 + (i % 3) * 0.2;
    g.save(); g.translate(Math.random() * w, Math.random() * h); g.rotate(Math.random() * 3.2);
    g.fillRect(-4 - Math.random() * 5, -0.8, 8 + Math.random() * 10, 1.6);
    g.restore();
  }
  g.globalAlpha = 1;
});
const mistTex = canvasTex(256, 128, (g, w, h) => {
  g.save(); g.translate(w / 2, h / 2); g.scale(1, h / w);
  const grad = g.createRadialGradient(0, 0, 8, 0, 0, w / 2 - 8);
  grad.addColorStop(0, 'rgba(255,240,220,.8)'); grad.addColorStop(0.55, 'rgba(255,240,220,.32)');
  grad.addColorStop(1, 'rgba(255,240,220,0)');
  g.fillStyle = grad; g.fillRect(-w / 2, -w / 2, w, w);
  g.restore();
}, false);
const clayTex = canvasTex(128, 128, (g, w, h) => {
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#c98a5a'); grad.addColorStop(0.5, '#b06a3e'); grad.addColorStop(1, '#96502c');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) {           // kiln speckle and grain
    g.fillStyle = ['#8a4526', '#d09a68', '#a55c33', '#7c3e20'][i % 4]; g.globalAlpha = 0.4;
    g.fillRect(Math.random() * w, Math.random() * h, 1.5 + Math.random() * 3, 1 + Math.random() * 2.5);
  }
  g.globalAlpha = 0.35; g.fillStyle = '#6e3418';   // throwing bands
  for (let y = 14; y < h; y += 22) g.fillRect(0, y, w, 2);
  g.globalAlpha = 1;
});
clayTex.wrapS = clayTex.wrapT = THREE.RepeatWrapping;
const weaveTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#c9a55a'; g.fillRect(0, 0, w, h);
  const s = 16;
  for (let y = 0; y < h / s; y++) for (let x = 0; x < w / s; x++) {
    g.fillStyle = (x + y) % 2 ? '#b8934a' : '#d8b96c';
    if ((x + y) % 2) g.fillRect(x * s, y * s, s, s / 2); else g.fillRect(x * s, y * s, s / 2, s);
    g.fillStyle = 'rgba(90,64,20,.35)';
    if ((x + y) % 2) g.fillRect(x * s, y * s + s / 2 - 1, s, 1); else g.fillRect(x * s + s / 2 - 1, y * s, 1, s);
  }
});
weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping; weaveTex.repeat.set(2, 2);
const contactTex = canvasTex(128, 128, (g, w, h) => {
  const grad = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
  grad.addColorStop(0, 'rgba(10,14,4,.5)'); grad.addColorStop(0.6, 'rgba(10,14,4,.28)');
  grad.addColorStop(1, 'rgba(10,14,4,0)');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
}, false);

/* ============================== grove ============================== */
const PALM_COUNT = 9;
const grove = new THREE.Group(); scene.add(grove);
const crowns = [];        // { pos, platformPos, group, stalkTip }
const hitProxies = [];

function frondGeometry(len, droop) {
  const geo = new THREE.PlaneGeometry(1.15, len, 2, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), v = (y + len / 2) / len;      // 0 at base, 1 at tip
    // droop curve steepens toward the tip; the two halves fold down off the midrib
    pos.setZ(i, -droop * Math.pow(v, 1.6) * len * 0.42 - Math.abs(x) * 0.24);
    pos.setX(i, x * (1 - v * 0.55));
  }
  geo.computeVertexNormals();
  geo.translate(0, len / 2, 0);
  return geo;
}
const frondMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
const frondMats = [frondMat,
  new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.92, color: 0xd9e8bc }),
  new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.92, color: 0xb9d09a })];
const frondGeos = [frondGeometry(3.6, 0.75), frondGeometry(3.1, 0.95), frondGeometry(4.1, 0.6)];
const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkBump, bumpScale: 0.5, roughness: 1 });
const clayMat = new THREE.MeshStandardMaterial({ map: clayTex, bumpMap: clayTex, bumpScale: 0.15, roughness: 0.92 });
const limeMat = new THREE.MeshStandardMaterial({ map: clayTex, color: 0xd9c9ac, bumpMap: clayTex, bumpScale: 0.15, roughness: 0.95 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xd89a63, roughness: 0.75 });
const bambooMat = new THREE.MeshStandardMaterial({ color: 0xb08d4f, roughness: 0.9 });
const stalkMat = new THREE.MeshStandardMaterial({ color: 0xb3a04b, roughness: 0.9 });
const ropeMat = new THREE.MeshStandardMaterial({ color: 0x8a6f42, roughness: 1 });
const ropeMats = [ropeMat,
  new THREE.MeshStandardMaterial({ color: 0x79613a, roughness: 1 }),
  new THREE.MeshStandardMaterial({ color: 0x99824f, roughness: 1 })];

const potProfile = [];
[[0.02, 0], [0.16, 0.02], [0.215, 0.18], [0.19, 0.34], [0.125, 0.42], [0.15, 0.49]].forEach(p =>
  potProfile.push(new THREE.Vector2(p[0], p[1])));
const potGeo = new THREE.LatheGeometry(potProfile, 14);
const rimGeo = new THREE.TorusGeometry(0.148, 0.02, 8, 18);
const sapGeo = new THREE.CircleGeometry(0.125, 14);

function makeGaugeSprite() {
  const c = document.createElement('canvas'); c.width = 160; c.height = 48;
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(1.75, 0.52, 1);
  sp.userData = { canvas: c, tex, lastF: -99, lastFill: -99 };
  return sp;
}
function drawGauge(sp, pot) {
  const { canvas: c, tex } = sp.userData, g = c.getContext('2d');
  g.clearRect(0, 0, 160, 48);
  g.fillStyle = 'rgba(16,9,3,.72)'; g.beginPath(); g.roundRect(0, 0, 160, 48, 8); g.fill();
  // fill bar
  g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(10, 7, 140, 9);
  g.fillStyle = '#f6e2a0'; g.fillRect(10, 7, 140 * Math.min(1, pot.fill), 9);
  // ferment bar with zones
  const zones = ['#f6e2a0', '#eda93e', '#c05a35', '#7d805c'], widths = [0.35, 0.25, 0.25, 0.15];
  let x = 10;
  for (let i = 0; i < 4; i++) { g.fillStyle = zones[i]; g.globalAlpha = 0.5; g.fillRect(x, 25, 140 * widths[i], 11); x += 140 * widths[i]; }
  g.globalAlpha = 1;
  const nx = 10 + 140 * Math.min(1, pot.ferment / 100);
  g.fillStyle = '#fff'; g.fillRect(nx - 1.5, 21, 3, 19);
  g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeRect(nx - 1.5, 21, 3, 19);
  tex.needsUpdate = true;
  sp.userData.lastF = pot.ferment; sp.userData.lastFill = pot.fill;
}

function buildPalm(i) {
  const ang = (i / PALM_COUNT) * Math.PI * 2 + 0.35;
  const radius = 10.5 + Math.sin(i * 2.7) * 1.1;
  const bx = Math.cos(ang) * radius, bz = Math.sin(ang) * radius;
  const h = 8.8 + ((i * 37) % 10) / 10 * 2.4;              // 8.8 .. 11.2
  const lean = 0.9 + Math.sin(i * 3.31) * 0.3;             // per-palm lean variation
  const top = new THREE.Vector3(bx * (1 + lean / radius), h, bz * (1 + lean / radius));
  const grp = new THREE.Group(); grove.add(grp);
  // trunk: gently bending tube
  const mid1 = new THREE.Vector3(bx * 1.01, h * 0.35, bz * 1.01);
  const mid2 = new THREE.Vector3(bx * 1.05, h * 0.72, bz * 1.05);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(bx, -0.3, bz), mid1, mid2, top]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.21, 7), barkMat);
  trunk.castShadow = true; grp.add(trunk);
  // crown
  const crown = new THREE.Group(); crown.position.copy(top); grp.add(crown);
  const frondCount = LOWFX ? 9 : 13;
  for (let f = 0; f < frondCount; f++) {
    const fr = new THREE.Mesh(frondGeos[f % 3], frondMats[(f + i) % 3]);
    const yaw = (f / frondCount) * Math.PI * 2 + i;
    fr.rotation.order = 'YXZ';
    fr.rotation.y = yaw;
    fr.rotation.x = -(0.55 + (f % 4) * 0.16);            // tilt down from horizontal-ish
    fr.position.y = 0.1;
    crown.add(fr);
  }
  for (let f = 0; f < 3; f++) {                            // young spears, near upright
    const fr = new THREE.Mesh(frondGeos[1], frondMat);
    fr.rotation.order = 'YXZ'; fr.rotation.y = i + f * 2.1; fr.rotation.x = -0.12;
    fr.scale.setScalar(0.7); crown.add(fr);
  }
  // flower stalk: hangs down and outward from crown centre
  const outward = new THREE.Vector3(top.x, 0, top.z).normalize();
  const stalkBase = top.clone().add(new THREE.Vector3(0, -0.15, 0));
  const stalkTip = stalkBase.clone().add(outward.clone().multiplyScalar(0.85)).add(new THREE.Vector3(0, -1.15, 0));
  const sCurve = new THREE.CatmullRomCurve3([
    stalkBase,
    stalkBase.clone().add(outward.clone().multiplyScalar(0.4)).add(new THREE.Vector3(0, -0.45, 0)),
    stalkTip,
  ]);
  const stalkMesh = new THREE.Mesh(new THREE.TubeGeometry(sCurve, 8, 0.085, 6), stalkMat);
  stalkMesh.castShadow = true; grp.add(stalkMesh);
  const spathe = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 7), stalkMat);
  spathe.position.copy(stalkBase).add(outward.clone().multiplyScalar(0.12)).add(new THREE.Vector3(0, -0.18, 0));
  spathe.rotation.z = Math.atan2(outward.x, 1) * 0.4; spathe.rotation.x = -outward.z * 0.5;
  grp.add(spathe);
  // platform lashed under the crown, toward grove centre
  const platformPos = top.clone().add(outward.clone().multiplyScalar(-0.95));
  platformPos.y = top.y - 1.62;
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.55, 0.09, 10), bambooMat);
  plat.position.copy(platformPos); plat.castShadow = true; grp.add(plat);
  // hanging pot group (pot + rope + sap surface + gauge), hidden until hung
  const potGroup = new THREE.Group();
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 5), ropeMat);
  rope.position.y = -0.25; potGroup.add(rope);
  const potMesh = new THREE.Mesh(potGeo, clayMat);
  potMesh.position.y = -0.98; potMesh.castShadow = true; potGroup.add(potMesh);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.x = Math.PI / 2; rim.position.y = -0.49; potGroup.add(rim);
  const sapDisc = new THREE.Mesh(sapGeo, new THREE.MeshStandardMaterial({ color: 0xf6e2a0, roughness: 0.35 }));
  sapDisc.rotation.x = -Math.PI / 2; sapDisc.position.y = -0.52; sapDisc.visible = false; potGroup.add(sapDisc);
  const gauge = makeGaugeSprite(); gauge.position.y = 0.45; gauge.visible = false; potGroup.add(gauge);
  potGroup.position.copy(stalkTip);
  potGroup.visible = false;
  grp.add(potGroup);
  // drip droplets
  const drips = [];
  for (let d = 0; d < 2; d++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.9 }));
    drop.scale.y = 1.7; drop.visible = false; grp.add(drop); drips.push(drop);
  }
  // click proxy
  const proxy = new THREE.Mesh(new THREE.SphereGeometry(1.8, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.copy(top); proxy.userData.palm = i; grp.add(proxy); hitProxies.push(proxy);

  crowns.push({ pos: top, platformPos, group: grp, crownGroup: crown, stalkTip, potGroup, potMesh, sapDisc, gauge, drips, phase: i * 1.37, base: new THREE.Vector3(bx, 0, bz) });
  stalks.push({
    palm: i, state: FLOWER_DAYS[i] <= 1 ? 'active' : 'bud', health: 100, restDays: 0,
    pot: null, flowOpen: false, flowRate: 0, shavesThisShift: 0, damagedCounted: false, sealWarned: false,
  });
}

/* ropes between platforms: ring neighbours + two chords */
const ropeEdges = [];
const ropeMeshes = [];   // {a, b, segs:[mesh], edge}
function catenaryPoint(a, b, t, sag, out) {
  out.lerpVectors(a, b, t);
  out.y -= sag * (1 - Math.pow(2 * t - 1, 2));
  return out;
}
function buildRopes() {
  const edges = [];
  for (let i = 0; i < PALM_COUNT; i++) edges.push([i, (i + 1) % PALM_COUNT]);
  edges.push([0, 3], [4, 7]);
  const segGeo = new THREE.CylinderGeometry(0.028, 0.028, 1, 5);
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpM = new THREE.Vector3();
  for (const [ai, bi] of edges) {
    const a = crowns[ai].platformPos.clone(); a.y += 0.06;
    const b = crowns[bi].platformPos.clone(); b.y += 0.06;
    const segs = [];
    const mat = ropeMats[(ai + bi) % 3];
    for (let s = 0; s < 10; s++) {
      const m = new THREE.Mesh(segGeo, mat);
      grove.add(m); segs.push(m);
    }
    const edge = { a: ai, b: bi, segs, baseSag: 0.4, thick: 0.85 + ((ai * 7 + bi * 13) % 5) * 0.1 };
    ropeEdges.push(edge); ropeMeshes.push(edge);
    layoutRope(edge, edge.baseSag, tmpA, tmpB, tmpM);
  }
}
function layoutRope(edge, sag, tmpA, tmpB, tmpM) {
  const A = crowns[edge.a].platformPos, B = crowns[edge.b].platformPos;
  for (let s = 0; s < edge.segs.length; s++) {
    const t0 = s / edge.segs.length, t1 = (s + 1) / edge.segs.length;
    catenaryPoint(A, B, t0, sag, tmpA); tmpA.y += 0.06;
    catenaryPoint(A, B, t1, sag, tmpB); tmpB.y += 0.06;
    tmpM.addVectors(tmpA, tmpB).multiplyScalar(0.5);
    const m = edge.segs[s];
    m.position.copy(tmpM);
    m.scale.set(edge.thick || 1, tmpA.distanceTo(tmpB) * 1.06, edge.thick || 1);
    m.lookAt(tmpB); m.rotateX(Math.PI / 2);
  }
}
function ropePath(aIdx, bIdx) {           // BFS over rope graph
  if (aIdx === bIdx) return [aIdx];
  const prev = new Map([[aIdx, -1]]), queue = [aIdx];
  while (queue.length) {
    const cur = queue.shift();
    for (const e of ropeEdges) {
      const nxt = e.a === cur ? e.b : e.b === cur ? e.a : -1;
      if (nxt >= 0 && !prev.has(nxt)) { prev.set(nxt, cur); queue.push(nxt); }
    }
  }
  if (!prev.has(bIdx)) return [aIdx, bIdx];
  const path = [bIdx];
  while (path[0] !== aIdx) path.unshift(prev.get(path[0]));
  return path;
}
function findEdge(a, b) { return ropeEdges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a)); }

/* ground, mist, village */
const mistPlanes = [];
function buildGround() {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 32),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true;
  scene.add(ground);
  const bushMats = [new THREE.MeshStandardMaterial({ color: 0x3d5226, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x4a6030, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x33461f, roughness: 1 })];
  for (let i = 0; i < 26; i++) {
    const bush = new THREE.Group();
    const bm = bushMats[i % 3];
    const main = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7 + Math.random() * 1.3, 1), bm);
    main.scale.y = 0.65; bush.add(main);
    const side = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4 + Math.random() * 0.6, 1), bm);
    side.position.set(0.6 + Math.random() * 0.5, -0.12, 0.3 - Math.random() * 0.6); side.scale.y = 0.6; bush.add(side);
    const a = Math.random() * Math.PI * 2, r = 15 + Math.random() * 26;
    bush.position.set(Math.cos(a) * r, 0.35, Math.sin(a) * r);
    bush.rotation.y = Math.random() * 3;
    scene.add(bush);
  }
  // soft contact darkening under each palm
  const contactMat = new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false });
  for (const c of crowns) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.9, 18), contactMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(c.base.x, 0.02, c.base.z);
    scene.add(disc);
  }
  // fallen fronds drying on the ground
  const dryMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 1, color: 0xa8894e });
  for (let i = 0; i < 9; i++) {
    const fr = new THREE.Mesh(frondGeos[i % 3], dryMat);
    const a = Math.random() * Math.PI * 2, r = 12.5 + Math.random() * 17;
    fr.position.set(Math.cos(a) * r, 0.06, Math.sin(a) * r);
    fr.rotation.set(-Math.PI / 2 + 0.12, 0, Math.random() * Math.PI * 2, 'ZXY');
    scene.add(fr);
  }
  // scattered rocks
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f6a5e, roughness: 1, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ color: 0x59544a, roughness: 1, flatShading: true });
  for (let i = 0; i < 13; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + Math.random() * 0.55, 0), i % 2 ? rockMat : rockMat2);
    const a = Math.random() * Math.PI * 2, r = 12 + Math.random() * 30;
    rock.position.set(Math.cos(a) * r, 0.12, Math.sin(a) * r);
    rock.scale.y = 0.55 + Math.random() * 0.3;
    rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    scene.add(rock);
  }
  // distant silhouette palms
  const silMat = new THREE.MeshBasicMaterial({ color: 0x2a2416 });
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + 0.8, r = 46 + (i % 3) * 9;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = 10 + (i % 4);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, h, 5), silMat);
    trunk.position.set(x, h / 2, z); scene.add(trunk);
    for (let f = 0; f < 6; f++) {
      const fr = new THREE.Mesh(frondGeos[f % 3], new THREE.MeshBasicMaterial({ map: frondTex, alphaTest: 0.4, side: THREE.DoubleSide, color: 0x54482c }));
      fr.rotation.order = 'YXZ'; fr.rotation.y = f * 1.05 + i; fr.rotation.x = -0.7;
      fr.position.set(x, h, z); fr.scale.setScalar(1.25); scene.add(fr);
    }
  }
  // village huts below
  const hutMat = new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3d2c1c, roughness: 1 });
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffc36b });
  [[-19, 14, 0.4], [-23, 6, 1.2], [18, 17, -0.6], [24, 9, 2.4], [4, 24, 0.9]].forEach(([x, z, ry]) => {
    const hut = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.2), hutMat); base.position.y = 0.8; hut.add(base);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.1, 4), roofMat); roof.position.y = 2.15; roof.rotation.y = Math.PI / 4; hut.add(roof);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), winMat); win.position.set(0, 0.9, 1.11); hut.add(win);
    hut.position.set(x, 0, z); hut.rotation.y = ry; scene.add(hut);
  });
  // mist layers under the canopy
  for (let i = 0; i < 5; i++) {
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(36 + i * 5, 13 + i * 1.5),
      new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, opacity: 0.15, depthWrite: false }));
    mist.rotation.x = -Math.PI / 2;
    mist.rotation.z = i * 1.3;
    mist.position.set((i % 2 ? 5 : -5), 1.3 + i * 0.45, (i % 3 - 1) * 6);
    mist.userData.drift = 0.05 + i * 0.02;
    scene.add(mist); mistPlanes.push(mist);
  }
}

for (let i = 0; i < PALM_COUNT; i++) buildPalm(i);
buildRopes();
buildGround();

/* selection ring */
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.045, 8, 28),
  new THREE.MeshBasicMaterial({ color: 0xffc966 }));
ring.rotation.x = Math.PI / 2; ring.visible = false; scene.add(ring);

/* ============================== the tapper ============================== */
const fig = { at: 0, mode: 'idle', workT: 0, travel: null, pose: {} };
const F = {};   // figure bones
const ballGeo = new THREE.SphereGeometry(1, 12, 9);
function ball(r, mat, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(ballGeo, mat);
  m.scale.set(r * sx, r * sy, r * sz);
  m.castShadow = true;
  return m;
}
function capsuleLimb(r, len, mat) {
  // pivot at the joint; the capsule spans the bone and rounds over both ends
  const geo = new THREE.CapsuleGeometry(r, len, 4, 10);
  geo.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}
function buildFigure() {
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a5c36, roughness: 0.75 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0xb5502e, roughness: 0.95 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x4c4438, roughness: 1 });
  const clothLight = new THREE.MeshStandardMaterial({ color: 0x5d5546, roughness: 1 });
  const hatM = new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.9 });
  const g = new THREE.Group();
  F.hips = new THREE.Group(); F.hips.position.y = 0.98; g.add(F.hips);
  const pelvis = ball(0.16, cloth, 1.18, 0.78, 0.92); F.hips.add(pelvis);
  F.torso = new THREE.Group(); F.hips.add(F.torso);
  const chestGeo = new THREE.CapsuleGeometry(0.185, 0.26, 6, 12);
  const chest = new THREE.Mesh(chestGeo, shirt);
  chest.position.y = 0.37; chest.scale.set(1.1, 1, 0.76); chest.castShadow = true; F.torso.add(chest);
  const belly = ball(0.15, shirt, 1.05, 0.8, 0.8); belly.position.y = 0.1; F.torso.add(belly);
  // woven satchel on his back
  const bag = ball(0.15, hatM, 0.9, 1.05, 0.5);
  bag.position.set(0.05, 0.32, -0.21); bag.rotation.x = 0.15; F.torso.add(bag);
  F.head = new THREE.Group(); F.head.position.y = 0.72; F.torso.add(F.head);
  const neck = capsuleLimb(0.05, 0.05, skin); neck.rotation.x = Math.PI; F.head.add(neck);
  const skull = ball(0.135, skin, 0.94, 1.1, 0.99);
  skull.position.y = 0.13; F.head.add(skull);
  // woven hat: lathed dome with a brim that droops at the edge
  const hatPts = [[0.0, 0.315], [0.06, 0.305], [0.11, 0.27], [0.135, 0.215], [0.15, 0.19],
    [0.21, 0.175], [0.27, 0.15], [0.315, 0.115], [0.325, 0.1]]
    .map(p => new THREE.Vector2(Math.max(0.001, p[0]), p[1]));
  const hat = new THREE.Mesh(new THREE.LatheGeometry(hatPts, 16), hatM);
  hat.castShadow = true; F.head.add(hat);
  for (const side of [-1, 1]) {
    const key = side < 0 ? 'L' : 'R';
    const sh = new THREE.Group(); sh.position.set(0.26 * side, 0.6, 0); F.torso.add(sh);
    sh.add(ball(0.072, shirt));
    sh.add(capsuleLimb(0.052, 0.27, shirt));                       // upper arm, sleeved
    const el = new THREE.Group(); el.position.y = -0.34; sh.add(el);
    el.add(ball(0.05, skin));
    el.add(capsuleLimb(0.042, 0.23, skin));                        // forearm
    const hand = ball(0.046, skin); hand.position.y = -0.31; el.add(hand);
    F['sh' + key] = sh; F['el' + key] = el;
    const hip = new THREE.Group(); hip.position.set(0.11 * side, -0.04, 0); F.hips.add(hip);
    hip.add(ball(0.078, cloth));
    hip.add(capsuleLimb(0.068, 0.38, cloth));                      // thigh, trousered
    const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
    knee.add(ball(0.058, clothLight));
    knee.add(capsuleLimb(0.05, 0.37, clothLight));                 // shin, faded trousers
    const ank = new THREE.Group(); ank.position.y = -0.42; knee.add(ank);
    const footGeo = new THREE.CapsuleGeometry(0.042, 0.1, 4, 8);
    const foot = new THREE.Mesh(footGeo, dark);
    foot.rotation.x = Math.PI / 2 - 0.12; foot.position.set(0, -0.015, 0.045);
    foot.castShadow = true; ank.add(foot);
    F['hip' + key] = hip; F['knee' + key] = knee; F['ank' + key] = ank;
  }
  // tapping knife in the right hand: wooden grip + a flattened, tapered blade
  const knife = new THREE.Group(); knife.position.set(0, -0.33, 0.03); knife.rotation.x = 0.45;
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.07, 3, 8),
    new THREE.MeshStandardMaterial({ color: 0x5d4028, roughness: 0.9 }));
  knife.add(grip);
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.21, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8d8de, roughness: 0.35, metalness: 0.7 }));
  blade.scale.z = 0.18; blade.rotation.x = Math.PI; blade.position.y = -0.15;
  knife.add(blade);
  F.elR.add(knife);
  g.traverse(o => { o.frustumCulled = false; });
  scene.add(g);
  return g;
}
const figure = buildFigure();
figure.position.copy(crowns[0].platformPos);

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
function dampRot(obj, axis, target, lambda, dt) {
  obj.rotation[axis] = THREE.MathUtils.damp(obj.rotation[axis], target, lambda, dt);
}
let walkPhase = 0;
function updateFigure(dt, t) {
  const lam = 11;
  if (fig.travel) {
    const tr = fig.travel;
    tr.dist += dt * 2.6;
    const tSeg = Math.min(1, tr.dist / tr.segLen);
    const sag = tr.edge.baseSag + Math.sin(tSeg * Math.PI) * 0.55;
    layoutRope(tr.edge, sag, _v1, _v2, _v3);
    catenaryPoint(crowns[tr.from].platformPos, crowns[tr.to].platformPos, tSeg, sag, _v1);
    figure.position.copy(_v1);
    catenaryPoint(crowns[tr.from].platformPos, crowns[tr.to].platformPos, Math.min(1, tSeg + 0.03), sag, _v2);
    const yaw = Math.atan2(_v2.x - _v1.x, _v2.z - _v1.z);
    figure.rotation.y = THREE.MathUtils.damp(figure.rotation.y, yaw, 8, dt);
    walkPhase += dt * 5.6;
    const sw = Math.sin(walkPhase), cw = Math.cos(walkPhase);
    // gait: hips swing opposite, each knee bends while its leg swings through,
    // ankles compensate so the feet stay level, with a toe-push as a leg leaves
    const hipLt = sw * 0.5, hipRt = -sw * 0.5;
    const kneeLt = 0.07 + Math.max(0, -cw) * 0.8, kneeRt = 0.07 + Math.max(0, cw) * 0.8;
    dampRot(F.hipL, 'x', hipLt, lam, dt); dampRot(F.hipR, 'x', hipRt, lam, dt);
    dampRot(F.kneeL, 'x', kneeLt, lam, dt); dampRot(F.kneeR, 'x', kneeRt, lam, dt);
    dampRot(F.ankL, 'x', -(hipLt + kneeLt) * 0.62 + Math.max(0, sw) * 0.3, lam, dt);
    dampRot(F.ankR, 'x', -(hipRt + kneeRt) * 0.62 + Math.max(0, -sw) * 0.3, lam, dt);
    // arms stay up on the rope but reach forward in alternation, like a shuffle along it
    dampRot(F.shL, 'x', -2.5 + Math.max(0, sw) * 0.2, lam, dt);
    dampRot(F.shR, 'x', -2.5 + Math.max(0, -sw) * 0.2, lam, dt);
    dampRot(F.elL, 'x', -0.38 - Math.max(0, sw) * 0.3, lam, dt);
    dampRot(F.elR, 'x', -0.38 - Math.max(0, -sw) * 0.3, lam, dt);
    dampRot(F.shL, 'z', 0.1, lam, dt); dampRot(F.shR, 'z', -0.1, lam, dt);
    dampRot(F.torso, 'x', 0.1, lam, dt); dampRot(F.torso, 'y', 0, lam, dt);
    dampRot(F.head, 'x', 0.18, lam, dt); dampRot(F.head, 'y', 0, lam, dt);
    F.hips.position.y = 0.98 + Math.abs(cw) * 0.04;
    F.hips.position.x = THREE.MathUtils.damp(F.hips.position.x, 0, lam, dt);
    // sideways sway follows the stride and deepens with the rope's sag
    const sway = Math.sin(walkPhase) * 0.04 + Math.sin(tSeg * Math.PI) * Math.sin(walkPhase * 0.5) * 0.05;
    F.torso.rotation.z = THREE.MathUtils.damp(F.torso.rotation.z, sway, lam, dt);
    if (tSeg >= 1) {
      layoutRope(tr.edge, tr.edge.baseSag, _v1, _v2, _v3);
      fig.at = tr.to;
      fig.travel = tr.path.length ? startLeg(tr.path) : null;
      if (!fig.travel) { fig.mode = 'idle'; refreshPanel(); }
    }
    return;
  }
  // standing on a platform
  const plat = crowns[fig.at].platformPos;
  figure.position.x = THREE.MathUtils.damp(figure.position.x, plat.x, 10, dt);
  figure.position.z = THREE.MathUtils.damp(figure.position.z, plat.z, 10, dt);
  figure.position.y = THREE.MathUtils.damp(figure.position.y, plat.y + 0.05, 10, dt);
  // face the stalk (outward) when working, else face grove centre slowly
  const c = crowns[fig.at];
  const faceOut = Math.atan2(c.pos.x - plat.x, c.pos.z - plat.z);
  const targetYaw = fig.mode === 'work' ? faceOut : faceOut + Math.sin(t * 0.3 + fig.at) * 0.4;
  figure.rotation.y = THREE.MathUtils.damp(figure.rotation.y, targetYaw, 6, dt);
  if (fig.mode === 'work') {
    // two-arm chop: the knife arm drives, the off arm braces, the torso twists
    // into each stroke and the hips dip as the blade lands
    const ph = t * 6.4, chop = Math.sin(ph);
    dampRot(F.shR, 'x', -1.8 + chop * 0.55, 16, dt);
    dampRot(F.elR, 'x', -0.45 + Math.max(0, -chop) * 0.5, 16, dt);
    dampRot(F.shL, 'x', -1.3 + chop * 0.18, lam, dt); dampRot(F.elL, 'x', -0.62, lam, dt);
    dampRot(F.shL, 'z', 0.06, lam, dt); dampRot(F.shR, 'z', -0.06, lam, dt);
    dampRot(F.torso, 'x', 0.13 + Math.max(0, chop) * 0.06, lam, dt);
    F.torso.rotation.y = THREE.MathUtils.damp(F.torso.rotation.y, Math.sin(ph - 0.5) * 0.17, lam, dt);
    F.torso.rotation.z = THREE.MathUtils.damp(F.torso.rotation.z, 0, lam, dt);
    F.hips.position.y = 0.98 - Math.max(0, chop) * 0.03;
    F.hips.position.x = THREE.MathUtils.damp(F.hips.position.x, 0, lam, dt);
    dampRot(F.head, 'x', 0.12, lam, dt); dampRot(F.head, 'y', 0, lam, dt);
    dampRot(F.hipL, 'x', 0.1, lam, dt); dampRot(F.hipR, 'x', -0.14, lam, dt);
    dampRot(F.kneeL, 'x', 0.16, lam, dt); dampRot(F.kneeR, 'x', 0.2, lam, dt);
    dampRot(F.ankL, 'x', -0.16, lam, dt); dampRot(F.ankR, 'x', -0.04, lam, dt);
    fig.workT -= dt;
    if (fig.workT <= 0) fig.mode = 'idle';
  } else {
    // idle: breathing, a slow weight shift from foot to foot, the odd look around
    const shift = Math.sin(t * 0.21 + fig.at * 1.7);
    F.hips.position.y = 0.98 + Math.sin(t * 1.7) * 0.008;
    F.hips.position.x = THREE.MathUtils.damp(F.hips.position.x, shift * 0.035, 4, dt);
    dampRot(F.shR, 'x', -0.1 + Math.sin(t * 1.7) * 0.03, lam, dt);
    dampRot(F.shL, 'x', -0.1 - Math.sin(t * 1.7) * 0.03, lam, dt);
    dampRot(F.shL, 'z', 0.07, lam, dt); dampRot(F.shR, 'z', -0.07, lam, dt);
    dampRot(F.elR, 'x', -0.2, lam, dt); dampRot(F.elL, 'x', -0.2, lam, dt);
    dampRot(F.torso, 'x', 0.02 + Math.sin(t * 1.7) * 0.012, lam, dt);
    F.torso.rotation.y = THREE.MathUtils.damp(F.torso.rotation.y, 0, lam, dt);
    F.torso.rotation.z = THREE.MathUtils.damp(F.torso.rotation.z, -shift * 0.02 + Math.sin(t * 0.6) * 0.012, 6, dt);
    dampRot(F.head, 'x', 0.03 + Math.sin(t * 0.9) * 0.02, lam, dt);
    dampRot(F.head, 'y', Math.sin(t * 0.13 + 2.0) * 0.3, 3, dt);
    dampRot(F.hipL, 'x', 0, lam, dt); dampRot(F.hipR, 'x', 0, lam, dt);
    dampRot(F.kneeL, 'x', 0.04, lam, dt); dampRot(F.kneeR, 'x', 0.04, lam, dt);
    dampRot(F.ankL, 'x', -0.03, lam, dt); dampRot(F.ankR, 'x', -0.03, lam, dt);
  }
}
function startLeg(path) {
  const to = path.shift();
  const from = fig.at;
  const edge = findEdge(from, to);
  const a = crowns[from].platformPos, b = crowns[to].platformPos;
  return { path, from, to, edge, dist: 0, segLen: a.distanceTo(b) * 1.12 };
}
function sendFigureTo(target) {
  if (fig.travel) { // retarget from the node we are heading to
    const base = fig.travel.to;
    if (base === target) return;
    fig.travel.path = ropePath(base, target).slice(1);
    return;
  }
  if (target === fig.at) return;
  const path = ropePath(fig.at, target).slice(1);
  fig.travel = startLeg(path);
  fig.mode = 'travel';
}

/* ============================== DOM ============================== */
const $ = id => document.getElementById(id);
const el = {
  hud: $('hud'), invbar: $('invbar'), panel: $('panel'), banner: $('banner'), toast: $('toast'),
  day: $('hud-day'), shift: $('hud-shift'), weather: $('hud-weather'), money: $('hud-money'),
  pots: $('hud-pots'), lime: $('hud-lime'), shiftFill: $('shiftbar-fill'), clock: $('hud-clock'),
  invChips: $('inv-chips'), pTitle: $('panel-title'), pStatus: $('panel-status'),
  pHealthRow: $('panel-health'), healthFill: $('health-fill'), healthText: $('health-text'),
  pPot: $('panel-pot'), fillFill: $('fill-fill'), fillText: $('fill-text'),
  fermentFill: $('ferment-fill'), fermentText: $('ferment-text'),
  pNote: $('panel-note'), pBtns: $('panel-btns'),
  title: $('screen-title'), market: $('screen-market'), pause: $('screen-pause'), end: $('screen-end'),
  marketTitle: $('market-title'), marketList: $('market-list'), marketTotal: $('market-total'),
  marketNext: $('btn-market-next'), buyLime: $('btn-buy-lime'), shopText: $('shop-text'),
};
function showBanner(text, dur = 2.2) { el.banner.textContent = text; el.banner.classList.remove('hidden'); bannerUntil = performance.now() + dur * 1000; }
function showToast(text, dur = 2.6) { el.toast.textContent = text; el.toast.classList.remove('hidden'); toastUntil = performance.now() + dur * 1000; }

/* ============================== actions ============================== */
function canWork() { return (screen === 'dawn' || screen === 'dusk'); }
function figureHere(i) { return !fig.travel && fig.at === i; }

function doShave(mode, useLime) {
  const st = stalks[selected], c = crowns[selected];
  if (!canWork() || !figureHere(selected) || st.state !== 'active' || st.pot || st.shavesThisShift >= 2) return;
  if (useLime && limeStock <= 0) return;
  st.shavesThisShift++;
  st.flowOpen = true;
  st.flowRate = mode === 'deep' ? FILL_DEEP : FILL_THIN;
  st.sealWarned = false;
  if (mode === 'deep') {
    st.health -= 34;
    if (st.health < 40 && !st.damagedCounted) {
      st.damagedCounted = true; damagedCrowns++;
      st.state = 'resting'; st.restDays = 3;
      showToast('The deep cuts were too much. This crown is wounded and must rest for days.');
      sfx.bad();
    } else if (st.health < 40) {
      st.state = 'resting'; st.restDays = 3;
    }
  } else {
    st.health = Math.max(30, st.health - 4);
  }
  st.pot = { fill: 0, ferment: 0, lime: useLime, quality: 1, fullTimer: 0 };
  if (useLime) limeStock--;
  c.potGroup.visible = true;
  c.potMesh.material = useLime ? limeMat : clayMat;
  c.sapDisc.visible = true;
  c.gauge.visible = true;
  drawGauge(c.gauge, st.pot);
  fig.mode = 'work'; fig.workT = 1.4;
  sfx.shave();
  refreshPanel(); refreshHUD();
}
function doHang(useLime) {
  const st = stalks[selected], c = crowns[selected];
  if (!canWork() || !figureHere(selected) || st.state !== 'active' || st.pot || !st.flowOpen) return;
  if (useLime && limeStock <= 0) return;
  st.pot = { fill: 0, ferment: 0, lime: useLime, quality: 1, fullTimer: 0 };
  if (useLime) limeStock--;
  c.potGroup.visible = true;
  c.potMesh.material = useLime ? limeMat : clayMat;
  c.sapDisc.visible = true; c.gauge.visible = true;
  drawGauge(c.gauge, st.pot);
  fig.mode = 'work'; fig.workT = 0.8;
  sfx.hang();
  refreshPanel(); refreshHUD();
}
function doCollect() {
  const st = stalks[selected], c = crowns[selected];
  if (!canWork() || !figureHere(selected) || !st.pot) return;
  const pot = st.pot;
  if (pot.fill < 0.05) { showToast('The pot is nearly empty. Let it fill first.'); return; }
  inventory.push({ fill: pot.fill, ferment: pot.ferment, lime: pot.lime, quality: pot.quality });
  if (pot.lime) limeStock++;          // the emptied lime pot comes back to stock
  st.pot = null;
  c.potGroup.visible = false; c.sapDisc.visible = false; c.gauge.visible = false;
  fig.mode = 'work'; fig.workT = 0.9;
  sfx.collect();
  refreshPanel(); refreshHUD();
}

/* ============================== simulation ============================== */
function weatherFermentMult() { return WEATHERS[weather].ferment; }
function simulate(dt) {
  // dt is game seconds (already time-scaled)
  for (let i = 0; i < PALM_COUNT; i++) {
    const st = stalks[i], c = crowns[i];
    if (!st.pot) continue;
    const pot = st.pot;
    if (st.flowOpen && pot.fill < 1) {
      pot.fill = Math.min(1, pot.fill + st.flowRate * dt * (WEATHERS[weather].rain ? 1.12 : 1));
      if (Math.random() < dt * 1.4) sfx.drip();
    }
    if (pot.fill >= 1 && st.flowOpen) {
      pot.fullTimer += dt;
      if (pot.fullTimer > FULL_SEAL_TIME * 0.6 && !st.sealWarned) {
        st.sealWarned = true;
        showToast('A brim-full pot is sealing its stalk — collect it soon!');
      }
      if (pot.fullTimer > FULL_SEAL_TIME) {
        st.flowOpen = false; st.sealWarned = false;
        showToast('The stalk sealed over. It needs a fresh shave to flow again.');
        sfx.seal();
      }
    }
    let rate = FERMENT_HANG * weatherFermentMult() * (pot.lime ? LIME_FACTOR : 1);
    pot.ferment = Math.min(100, pot.ferment + rate * dt);
    if (WEATHERS[weather].rain) pot.quality = Math.max(0.8, pot.quality - dt * 0.004);
    // visuals
    sapColor(pot.ferment, c.sapDisc.material.color);
    c.sapDisc.scale.setScalar(0.4 + pot.fill * 0.6);
    if (Math.abs(c.gauge.userData.lastF - pot.ferment) > 1.5 || Math.abs(c.gauge.userData.lastFill - pot.fill) > 0.03)
      drawGauge(c.gauge, pot);
    // drips
    const flowing = st.flowOpen && pot.fill < 1;
    c.drips.forEach((d, di) => {
      d.visible = flowing;
      if (flowing) {
        const ph = (performance.now() / 420 + di * 0.5 + i) % 1;
        d.position.lerpVectors(c.stalkTip, _v1.copy(c.stalkTip).setY(c.stalkTip.y - 0.5), ph);
      }
    });
  }
  for (const pot of inventory)
    pot.ferment = Math.min(100, pot.ferment + FERMENT_INV * weatherFermentMult() * (pot.lime ? LIME_FACTOR : 1) * dt);
  if (selected >= 0) refreshPanelMeters();
}

/* ============================== shift / day flow ============================== */
function startShift(kind) {
  shift = kind; screen = kind;
  shiftTime = SHIFT_SECONDS;
  for (const st of stalks) st.shavesThisShift = 0;
  setShiftLighting(kind);
  el.title.classList.add('hidden'); el.market.classList.add('hidden'); el.end.classList.add('hidden');
  el.hud.classList.remove('hidden'); el.invbar.classList.remove('hidden');
  showBanner(kind === 'dawn' ? `DAY ${day} — DAWN` : `DAY ${day} — DUSK`, 2.0);
  if (kind === 'dawn') sfx.chirp();
  refreshHUD();
  saveGame();
}
function endShift() {
  screen = 'market';
  el.panel.classList.add('hidden');
  ring.visible = false;
  openMarket();
}
function openMarket() {
  el.market.classList.remove('hidden');
  el.marketTitle.textContent = shift === 'dawn' ? 'MIDDAY MARKET' : 'EVENING MARKET';
  el.marketNext.textContent = shift === 'dawn'
    ? 'BEGIN DUSK SHIFT' : (day >= DAYS ? 'END THE SEASON' : 'SLEEP — NEXT DAY');
  sfx.bell();
  renderMarket();
  saveGame();
}
function renderMarket() {
  el.marketList.innerHTML = '';
  if (!inventory.length) {
    el.marketList.innerHTML = '<div class="mkt-empty">You carry no pots. The buyers shrug and wave you on.</div>';
  }
  inventory.forEach((pot, idx) => {
    const row = document.createElement('div'); row.className = 'mkt-row';
    const stName = fermentState(pot.ferment);
    let html = `<div class="mkt-pot"><span class="chip st-${stName}">${stName.toUpperCase()}</span>
      <small>${Math.round(pot.fill * 100)}% full${pot.lime ? ' · lime pot' : ''}${pot.quality < 0.95 ? ' · rain-diluted' : ''}</small></div><div class="mkt-sell">`;
    let bestBuyer = null, bestPrice = -1;
    for (const b of Object.keys(PRICES)) {
      const p = priceFor(pot, b);
      if (p > bestPrice) { bestPrice = p; bestBuyer = b; }
    }
    for (const b of Object.keys(PRICES)) {
      const p = priceFor(pot, b);
      html += `<button class="sell-btn${b === bestBuyer && p > 0 ? ' best' : ''}" data-sell="${idx}:${b}">${BUYER_NAMES[b]} · ${p}</button>`;
    }
    row.innerHTML = html + '</div>';
    el.marketList.appendChild(row);
  });
  el.marketList.querySelectorAll('[data-sell]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [idx, buyer] = btn.dataset.sell.split(':');
      sellPot(parseInt(idx), buyer);
    });
  });
  el.buyLime.disabled = money < LIME_COST || limeStock + hangingLime() >= LIME_MAX;
  el.shopText.textContent = `Lime-treated pot — slows fermentation by half (${limeStock + hangingLime()} of ${LIME_MAX} owned)`;
  el.marketTotal.textContent = `Coins: ${money} · Earned this season: ${totalEarned}`;
}
function hangingLime() { return stalks.reduce((n, st) => n + (st.pot && st.pot.lime ? 1 : 0), 0); }
function priceFor(pot, buyer) {
  return Math.round(PRICES[buyer][fermentState(pot.ferment)] * pot.fill * pot.quality);
}
function sellPot(idx, buyer) {
  const pot = inventory[idx];
  if (!pot) return;
  const price = priceFor(pot, buyer);
  money += price; totalEarned += price; potsSold++;
  if (price === 0) { spoiledPots++; showToast('The sugar maker will not pay for that. It is poured away.'); sfx.bad(); }
  else sfx.coin();
  inventory.splice(idx, 1);
  renderMarket(); refreshHUD();
}
function marketContinue() {
  el.market.classList.add('hidden');
  if (shift === 'dawn') { startShift('dusk'); return; }
  if (day >= DAYS) { endSeason(); return; }
  overnight();
  startShift('dawn');
}
function overnight() {
  day++;
  for (const st of stalks) {
    st.flowOpen = false;
    if (st.pot) st.pot.ferment = Math.min(100, st.pot.ferment + OVERNIGHT_FERMENT);
    if (st.state === 'resting') {
      st.restDays--;
      st.health = Math.min(100, st.health + 25);
      if (st.restDays <= 0) { st.state = 'active'; st.health = Math.max(st.health, 65); st.damagedCounted = false; }
    } else if (st.state === 'active') {
      st.health = Math.min(100, st.health + 7);
    }
  }
  stalks.forEach((st, i) => {
    if (st.state === 'bud' && FLOWER_DAYS[i] <= day) { st.state = 'active'; showToast(`A new flower stalk has opened on Palm ${i + 1}.`); }
  });
  const roll = Math.random();
  weather = roll < 0.55 ? 'sunny' : roll < 0.8 ? 'hot' : 'rain';
}
function endSeason() {
  screen = 'end';
  spoiledPots += inventory.length;         // unsold carried pots spoil
  inventory = [];
  for (const st of stalks) if (st.pot) { spoiledPots++; st.pot = null; }
  const score = totalEarned - damagedCrowns * DMG_PENALTY - spoiledPots * SPOIL_PENALTY;
  const rows = [
    ['Sap sold (gross earnings)', totalEarned, false],
    [`Pots sold`, potsSold, false],
    [`Crowns damaged × ${DMG_PENALTY}`, -damagedCrowns * DMG_PENALTY, damagedCrowns > 0],
    [`Spoiled pots × ${SPOIL_PENALTY}`, -spoiledPots * SPOIL_PENALTY, spoiledPots > 0],
  ];
  $('end-rows').innerHTML = rows.map(([k, v]) =>
    `<div class="end-row${v < 0 ? ' neg' : ''}"><span>${k}</span><span>${v > 0 ? '+' : ''}${v}</span></div>`).join('') +
    `<div class="end-row total"><span>SEASON SCORE</span><span>${score}</span></div>`;
  const best = Math.max(score, parseInt(localStorage.getItem('sbs-best') || '0'));
  localStorage.setItem('sbs-best', String(best));
  $('end-score').textContent = `Coins in hand: ${money} · Best season score: ${best}`;
  $('end-note').textContent = score >= 220 ? 'A master tapper. The grove barely felt your knife, and the sugar maker asks for you by name.'
    : score >= 130 ? 'A solid season. A few pots turned on you, but the crowns are healthy.'
    : score >= 60 ? 'The grove survived you. Gentler shaves and faster feet would earn more.'
    : 'A hard season. The sap mostly turned before it sold. Thin shaves, lime on the far crowns, sell sweet early.';
  el.end.classList.remove('hidden');
  el.hud.classList.add('hidden'); el.invbar.classList.add('hidden'); el.panel.classList.add('hidden');
  localStorage.removeItem('sbs-save-v1');
}

/* ============================== save / load ============================== */
function saveGame() {
  if (screen === 'end' || screen === 'title') return;
  const data = {
    day, money, totalEarned, damagedCrowns, spoiledPots, potsSold, limeStock, weather,
    inventory: inventory.map(p => ({ ...p })),
    stalks: stalks.map(st => ({
      state: st.state, health: st.health, restDays: st.restDays, damagedCounted: st.damagedCounted,
      pot: st.pot ? { ...st.pot } : null, flowOpen: st.flowOpen, flowRate: st.flowRate,
    })),
  };
  localStorage.setItem('sbs-save-v1', JSON.stringify(data));
}
function loadSave() {
  try {
    const data = JSON.parse(localStorage.getItem('sbs-save-v1'));
    if (!data || data.day > DAYS) return false;
    day = data.day; money = data.money; totalEarned = data.totalEarned;
    damagedCrowns = data.damagedCrowns; spoiledPots = data.spoiledPots; potsSold = data.potsSold;
    limeStock = data.limeStock; weather = data.weather || 'sunny';
    inventory = data.inventory || [];
    data.stalks.forEach((sv, i) => {
      const st = stalks[i]; if (!st) return;
      Object.assign(st, sv);
      const c = crowns[i];
      c.potGroup.visible = !!st.pot;
      if (st.pot) {
        c.potMesh.material = st.pot.lime ? limeMat : clayMat;
        c.sapDisc.visible = true; c.gauge.visible = true; drawGauge(c.gauge, st.pot);
      }
    });
    return true;
  } catch { return false; }
}
function resetSeason() {
  day = 1; money = 20; totalEarned = 0; damagedCrowns = 0; spoiledPots = 0; potsSold = 0;
  limeStock = 3; inventory = []; weather = 'sunny'; selected = -1;
  stalks.forEach((st, i) => {
    st.state = FLOWER_DAYS[i] <= 1 ? 'active' : 'bud';
    st.health = 100; st.restDays = 0; st.pot = null; st.flowOpen = false; st.flowRate = 0;
    st.shavesThisShift = 0; st.damagedCounted = false; st.sealWarned = false;
    crowns[i].potGroup.visible = false;
  });
  fig.at = 0; fig.travel = null; fig.mode = 'idle';
  figure.position.copy(crowns[0].platformPos);
  el.panel.classList.add('hidden'); ring.visible = false;
}

/* ============================== UI refresh ============================== */
function refreshHUD() {
  el.day.textContent = `DAY ${day} / ${DAYS}`;
  el.shift.textContent = screen === 'market' ? 'MARKET' : shift === 'dawn' ? 'DAWN SHIFT' : 'DUSK SHIFT';
  el.weather.textContent = WEATHERS[weather].label;
  el.money.textContent = money;
  const hanging = stalks.reduce((n, st) => n + (st.pot ? 1 : 0), 0);
  el.pots.textContent = `${inventory.length} carried · ${hanging} hanging`;
  el.lime.textContent = limeStock + hangingLime();
  el.invChips.innerHTML = inventory.length
    ? inventory.map(p => `<span class="chip st-${fermentState(p.ferment)}">${fermentState(p.ferment).toUpperCase()} <small>${Math.round(p.fill * 100)}%</small></span>`).join('')
    : '<span class="inv-empty">none yet — collect a hanging pot</span>';
}
function stalkStatusText(st, i) {
  if (st.state === 'bud') return `No flower stalk yet — opens on day ${FLOWER_DAYS[i]}`;
  if (st.state === 'resting') return `Wounded — resting ${st.restDays} more day${st.restDays > 1 ? 's' : ''}`;
  if (st.pot) return st.flowOpen ? 'Sap is flowing into the pot' : 'Pot hanging — the stalk has sealed';
  if (st.flowOpen) return 'Stalk is open and dripping — hang a pot';
  return 'Ready to shave';
}
function refreshPanel() {
  if (selected < 0) { el.panel.classList.add('hidden'); ring.visible = false; return; }
  const st = stalks[selected], c = crowns[selected];
  el.panel.classList.remove('hidden');
  ring.visible = true;
  ring.position.copy(c.platformPos); ring.position.y += 0.08;
  el.pTitle.textContent = `PALM ${selected + 1}`;
  el.pStatus.textContent = stalkStatusText(st, selected);
  el.pHealthRow.style.display = st.state === 'bud' ? 'none' : 'flex';
  el.pPot.classList.toggle('hidden', !st.pot);
  refreshPanelMeters();
  const here = figureHere(selected);
  const btns = [];
  let note = '';
  if (!canWork()) note = 'The market is open. Work resumes next shift.';
  else if (fig.travel) note = 'The tapper is crossing the ropes…';
  else if (!here) note = 'The tapper is on his way to this crown.';
  else if (st.state === 'bud') note = 'Nothing to tap here yet. Young stalks open as the season goes on.';
  else if (st.state === 'resting') note = 'Deep cuts wounded this crown. It needs rest days before it can flow again.';
  else if (st.pot) {
    const fs = fermentState(st.pot.ferment);
    note = fs === 'sweet' ? 'Still sweet. The sugar maker pays 14 for a full sweet pot — collect before it turns.'
      : fs === 'turning' ? 'It is turning. Still fine for the toddy buyer, but the sugar maker has lost interest.'
      : fs === 'wine' ? 'Proper toddy now. Sell it to the toddy buyer; do not let it slide to vinegar.'
      : 'Vinegar. Only the collector will pay, and little. Collect it and cut your losses.';
    btns.push(`<button class="act-btn" data-act="collect">COLLECT POT<small>carry it to market</small></button>`);
  } else if (st.flowOpen) {
    note = 'The cut is open and sap is dripping away. Hang a pot under it.';
    btns.push(`<button class="act-btn" data-act="hang:0">HANG CLAY POT</button>`);
    btns.push(`<button class="act-btn alt" data-act="hang:1" ${limeStock <= 0 ? 'disabled' : ''}>HANG LIME POT<small>ferments half as fast · ${limeStock} in stock</small></button>`);
  } else if (st.shavesThisShift >= 2) {
    note = 'This stalk has been shaved twice this shift. Let it be until the next round.';
  } else {
    note = 'Choose the cut. Thin is gentle and lasts; deep is fast and wounds.';
    btns.push(`<button class="act-btn" data-act="shave:thin:0">THIN SHAVE + CLAY POT<small>slow drip, stalk stays healthy</small></button>`);
    btns.push(`<button class="act-btn alt" data-act="shave:thin:1" ${limeStock <= 0 ? 'disabled' : ''}>THIN SHAVE + LIME POT<small>${limeStock} lime pots in stock</small></button>`);
    btns.push(`<button class="act-btn deep" data-act="shave:deep:0">DEEP CUT + CLAY POT<small>fills twice as fast, wounds the stalk</small></button>`);
    btns.push(`<button class="act-btn deep" data-act="shave:deep:1" ${limeStock <= 0 ? 'disabled' : ''}>DEEP CUT + LIME POT<small>fast and safer from souring</small></button>`);
  }
  el.pNote.textContent = note;
  el.pBtns.innerHTML = btns.join('');
  el.pBtns.querySelectorAll('[data-act]').forEach(b => {
    b.addEventListener('click', () => {
      const parts = b.dataset.act.split(':');
      if (parts[0] === 'collect') doCollect();
      else if (parts[0] === 'hang') doHang(parts[1] === '1');
      else if (parts[0] === 'shave') doShave(parts[1], parts[2] === '1');
    });
  });
}
const _c = new THREE.Color();
function refreshPanelMeters() {
  if (selected < 0) return;
  const st = stalks[selected];
  el.healthFill.style.width = `${Math.max(0, st.health)}%`;
  el.healthText.textContent = st.state === 'resting' ? 'wounded' : `${Math.round(st.health)}% healthy`;
  if (st.pot) {
    el.fillFill.style.width = `${Math.round(st.pot.fill * 100)}%`;
    el.fillText.textContent = `${Math.round(st.pot.fill * 100)}% full`;
    el.fermentFill.style.width = `${100 - st.pot.ferment}%`;
    const fs = fermentState(st.pot.ferment);
    el.fermentText.textContent = `${fs.toUpperCase()} · ${Math.round(st.pot.ferment)}`;
    el.fermentText.style.color = '#' + sapColor(st.pot.ferment, _c).getHexString();
  }
}
function selectCrown(i) {
  selected = i;
  if (canWork() && i !== fig.at) sendFigureTo(i);
  refreshPanel();
}

/* ============================== input ============================== */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downX = 0, downY = 0;
canvas.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; audio(); });
canvas.addEventListener('pointerup', e => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
  if (!canWork()) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(hitProxies, false);
  if (hits.length) selectCrown(hits[0].object.userData.palm);
});
addEventListener('mousemove', e => {
  mouseNX = (e.clientX / innerWidth) * 2 - 1;
  mouseNY = (e.clientY / innerHeight) * 2 - 1;
});
addEventListener('keydown', e => {
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (screen === 'pause') resumeGame();
    else if (canWork()) pauseGame();
  }
});
function pauseGame() {
  pausedFrom = screen; screen = 'pause';
  el.pause.classList.remove('hidden');
}
function resumeGame() {
  screen = pausedFrom || 'dawn'; pausedFrom = null;
  el.pause.classList.add('hidden');
}
function toggleMute() {
  muted = !muted;
  localStorage.setItem('sbs-muted', muted ? '1' : '0');
  if (masterGain) masterGain.gain.value = muted ? 0 : 0.5;
  $('btn-mute').textContent = muted ? '✕' : '♪';
}
$('btn-mute').textContent = muted ? '✕' : '♪';
$('btn-mute').addEventListener('click', () => { audio(); toggleMute(); });
$('btn-pause').addEventListener('click', () => { if (canWork()) pauseGame(); });
$('panel-close').addEventListener('click', () => { selected = -1; refreshPanel(); });
$('btn-play').addEventListener('click', () => {
  audio(); localStorage.removeItem('sbs-save-v1');
  resetSeason(); el.end.classList.add('hidden');
  startShift('dawn'); refreshPanel();
});
$('btn-continue').addEventListener('click', () => {
  audio();
  if (loadSave()) { el.end.classList.add('hidden'); startShift('dawn'); refreshHUD(); }
});
$('btn-market-next').addEventListener('click', () => { audio(); marketContinue(); });
el.buyLime.addEventListener('click', () => {
  if (money >= LIME_COST && limeStock + hangingLime() < LIME_MAX) {
    money -= LIME_COST; limeStock++; sfx.coin(); renderMarket(); refreshHUD();
  }
});
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart').addEventListener('click', () => {
  el.pause.classList.add('hidden'); pausedFrom = null;
  localStorage.removeItem('sbs-save-v1'); resetSeason(); startShift('dawn');
});
$('btn-quit-title').addEventListener('click', () => {
  el.pause.classList.add('hidden'); pausedFrom = null;
  screen = 'title'; paintSky('title');
  el.hud.classList.add('hidden'); el.invbar.classList.add('hidden'); el.panel.classList.add('hidden');
  el.title.classList.remove('hidden'); refreshContinueBtn();
});
$('btn-again').addEventListener('click', () => {
  el.end.classList.add('hidden'); resetSeason(); startShift('dawn');
});
$('btn-end-title').addEventListener('click', () => {
  el.end.classList.add('hidden'); screen = 'title'; paintSky('title');
  el.title.classList.remove('hidden'); refreshContinueBtn();
});
function refreshContinueBtn() {
  const raw = localStorage.getItem('sbs-save-v1');
  const btn = $('btn-continue');
  if (raw) {
    try {
      const d = JSON.parse(raw);
      btn.textContent = `CONTINUE — DAY ${d.day}`;
      btn.classList.remove('hidden');
      return;
    } catch { /* fall through */ }
  }
  btn.classList.add('hidden');
}
refreshContinueBtn();
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* ============================== main loop ============================== */
const clock = new THREE.Clock();
let elapsed = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;
  const t = elapsed;
  const inShift = canWork();
  const gdt = inShift ? dt * timeScale : 0;
  if (inShift) {
    shiftTime -= gdt;
    simulate(gdt);
    if (shiftTime <= 0) { shiftTime = 0; endShift(); }
    el.shiftFill.style.width = `${Math.max(0, shiftTime / SHIFT_SECONDS * 100)}%`;
    el.clock.textContent = shiftTime > 45 ? 'the sap runs sweet…' : shiftTime > 20 ? 'pots are turning in the heat…' : 'the market bell is near…';
  }
  updateFigure(inShift ? gdt : dt, t);
  // grove life: crown sway, pot sway, mist drift
  for (let i = 0; i < PALM_COUNT; i++) {
    const c = crowns[i];
    c.crownGroup.rotation.z = Math.sin(t * 0.55 + c.phase) * 0.02;
    c.crownGroup.rotation.x = Math.cos(t * 0.42 + c.phase) * 0.014;
    if (c.potGroup.visible) c.potGroup.rotation.z = Math.sin(t * 0.9 + c.phase) * 0.05;
  }
  for (const m of mistPlanes) {
    m.position.x += Math.sin(t * 0.05 + m.userData.drift * 40) * dt * m.userData.drift;
  }
  for (const cl of clouds) {
    cl.position.x += dt * cl.userData.drift;
    if (cl.position.x > 135) cl.position.x = -135;
  }
  if (ring.visible) ring.scale.setScalar(1 + Math.sin(t * 3.2) * 0.05);
  // camera
  if (camOverride) {
    camera.position.copy(camOverride.pos);
    camera.lookAt(camOverride.look);
  } else {
    const titleView = screen === 'title';
    const theta = camTheta + Math.sin(t * 0.045) * 0.06 + mouseNX * 0.12;
    const radius = titleView ? 25 : 21.5;
    const cy = (titleView ? 11.4 : 12.6) + mouseNY * -0.8;
    camera.position.set(Math.sin(theta) * radius, cy, Math.cos(theta) * radius);
    const focusTarget = _v3.copy(CAM_CENTER);
    if (selected >= 0 && inShift) focusTarget.lerp(crowns[selected].pos, 0.4);
    camFocus.x = THREE.MathUtils.damp(camFocus.x, focusTarget.x, 3, dt);
    camFocus.y = THREE.MathUtils.damp(camFocus.y, focusTarget.y, 3, dt);
    camFocus.z = THREE.MathUtils.damp(camFocus.z, focusTarget.z, 3, dt);
    camera.lookAt(camFocus);
  }
  const nowMs = performance.now();
  if (bannerUntil && nowMs > bannerUntil) { el.banner.classList.add('hidden'); bannerUntil = 0; }
  if (toastUntil && nowMs > toastUntil) { el.toast.classList.add('hidden'); toastUntil = 0; }
  renderer.render(scene, camera);
}
animate();

/* ============================== debug / test API ============================== */
window.SBS = {
  state: () => ({
    screen, day, shift, money, totalEarned, damagedCrowns, spoiledPots, potsSold, limeStock,
    weather, shiftTime: Math.round(shiftTime), selected, figureAt: fig.at, traveling: !!fig.travel,
    inventory: inventory.map(p => ({ fill: +p.fill.toFixed(2), ferment: Math.round(p.ferment), state: fermentState(p.ferment), lime: p.lime, quality: +p.quality.toFixed(2) })),
    stalks: stalks.map(st => ({
      state: st.state, health: Math.round(st.health), restDays: st.restDays, flowOpen: st.flowOpen,
      shaves: st.shavesThisShift,
      pot: st.pot ? { fill: +st.pot.fill.toFixed(2), ferment: Math.round(st.pot.ferment), state: fermentState(st.pot.ferment), lime: st.pot.lime } : null,
    })),
  }),
  start: () => { localStorage.removeItem('sbs-save-v1'); resetSeason(); startShift('dawn'); },
  continueSave: () => { if (loadSave()) startShift('dawn'); },
  select: i => selectCrown(i),
  shave: (mode, lime) => doShave(mode, !!lime),
  hang: lime => doHang(!!lime),
  collect: () => doCollect(),
  sell: (i, b) => sellPot(i, b),
  price: (potLike, b) => priceFor({ fill: 1, quality: 1, ...potLike }, b),
  marketNext: () => marketContinue(),
  buyLime: () => el.buyLime.click(),
  debug: {
    setTimeScale: x => { timeScale = x; },
    setDay: n => { day = n; },
    setWeather: w => { weather = w; refreshHUD(); },
    setFerment: (i, v) => { if (stalks[i].pot) stalks[i].pot.ferment = v; },
    setInvFerment: (i, v) => { if (inventory[i]) inventory[i].ferment = v; },
    setFill: (i, v) => { if (stalks[i].pot) stalks[i].pot.fill = v; },
    setHealth: (i, v) => { stalks[i].health = v; },
    endShiftSoon: () => { shiftTime = Math.min(shiftTime, 0.05); },
    givePot: (ferment, fill = 1, lime = false) => inventory.push({ fill, ferment, lime, quality: 1 }),
    setMoney: n => { money = n; },
    figureAt: i => { fig.at = i; fig.travel = null; figure.position.copy(crowns[i].platformPos); },
    figurePos: () => figure.position.toArray(),
    crownPos: i => crowns[i].pos.toArray(),
    platformPos: i => crowns[i].platformPos.toArray(),
    setCam: (x, y, z, lx, ly, lz) => {
      camOverride = { pos: new THREE.Vector3(x, y, z), look: new THREE.Vector3(lx, ly, lz) };
    },
    clearCam: () => { camOverride = null; },
  },
};
