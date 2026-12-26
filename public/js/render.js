// Minhocaria Online — renderização Canvas 2D otimizada.
// Terreno em offscreen (pintado da máscara, redesenho só da região destruída),
// parallax pré-renderizado em 2 camadas, partículas em pool fixo (teto 160),
// sem alocação pesada no loop de desenho.

import { THEMES, themeOf, hash2, rr, drawWorm, drawVehicle, drawBuilding, drawDecor,
         drawCrate, drawMine, drawTurret, drawGirder, drawMounted, drawProj, drawGrave,
         drawPlane, drawIcon, weaponPose } from './art.js';
import { assetsReady, bgImage, paintTextureTiles } from './assets.js';

export const WORLD_W = 2400, WORLD_H = 1350;
const TS = 0.75;                // escala do offscreen de terreno (1800x1013, cache)
const CELL = 6;                 // unidades por célula da máscara
const PX = CELL * TS;           // 3 px por célula no offscreen
const MAX_PARTICLES = 240;

function mixc(a, b, f) {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.W = 1280; this.H = 720;
    this.map = null; this.theme = THEMES.tropical;
    this.mask = null; this.maskW = 400; this.maskH = 225;
    this.terrain = document.createElement('canvas');
    this.terrain.width = Math.round(WORLD_W * TS); this.terrain.height = Math.round(WORLD_H * TS);
    this.tctx = this.terrain.getContext('2d');
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = this.terrain.width; this.maskCanvas.height = this.terrain.height;
    this.pattern = null; this.patternTheme = null;
    this.far = null; this.mid = null; this.skyGrad = null;
    this.cam = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.8, tx: WORLD_W / 2, ty: WORLD_H / 2, tzoom: 0.8, mode: 'follow' };
    this.shake = 0; this.flash = 0; this.flashX = 0; this.flashY = 0;
    this.frame = 0;
    // pools fixos (sem alocação no loop)
    this.particles = [];
    for (let i = 0; i < MAX_PARTICLES; i++)
      this.particles.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, color: '#fff', grav: 0, drag: 0, shape: 0, rot: 0, vr: 0 });
    this.pCursor = 0;
    this.floaters = [];
    for (let i = 0; i < 32; i++) this.floaters.push({ alive: false, x: 0, y: 0, life: 0, max: 1, text: '', color: '#fff', size: 20, amount: 0, pop: 0 });
    this.rings = [];
    for (let i = 0; i < 14; i++) this.rings.push({ alive: false, x: 0, y: 0, r: 0, vr: 0, life: 0, max: 1, color: '#fff', width: 5 });
    this.tracers = [];
    for (let i = 0; i < 44; i++) this.tracers.push({ alive: false, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, max: 1, kind: '' });
    this.zaps = [];
    for (let i = 0; i < 18; i++) this.zaps.push({ alive: false, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, max: 1, seed: 0 });
    this.muzzles = [];
    for (let i = 0; i < 14; i++) this.muzzles.push({ alive: false, x: 0, y: 0, angle: 0, life: 0, max: 1, big: false });
    this.blasts = [];
    for (let i = 0; i < 10; i++) this.blasts.push({ alive: false, x: 0, y: 0, r: 40, life: 0, max: 1, kind: '' });
    this.pillars = [];
    for (let i = 0; i < 4; i++) this.pillars.push({ alive: false, x: 0, y: 0, life: 0, max: 1 });
    this.swings = [];
    for (let i = 0; i < 6; i++) this.swings.push({ alive: false, x: 0, y: 0, angle: 0, dir: 1, weapon: '', life: 0, max: 1, hit: false });
    this.deaths = [];
    for (let i = 0; i < 12; i++) this.deaths.push({ alive: false, x: 0, y: 0, color: '#fff', cause: '', facing: 1, team: 0, life: 0, max: 1, groundY: 0 });
    this.planes = [];
    for (let i = 0; i < 3; i++) this.planes.push({ alive: false, x: 0, y: 52, tx: 0, vx: 0, dir: 1, kind: '', life: 0 });
    this.teleports = [];
    for (let i = 0; i < 6; i++) this.teleports.push({ alive: false, x: 0, y: 0, life: 0, max: 1, inward: true });
    this.crafts = [];
    for (let i = 0; i < 6; i++) this.crafts.push({ alive: false, x: 0, y: 0, weapon: '', life: 0, max: 1, done: false });
    this.placements = [];
    for (let i = 0; i < 10; i++) this.placements.push({ alive: false, x: 0, y: 0, kind: '', life: 0, max: 1 });
    this.hooks = [];
    for (let i = 0; i < 4; i++) this.hooks.push({ alive: false, worm: -1, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, max: 1 });
    this.wormAnim = new Map();
    this._shadowCache = new Map();
    this._labelW = new Map();
    this.vehAnim = new Map();
    this.crateSquash = new Map();
    this.graves = [];
    this._depth = null;
    assetsReady(() => { // arte pintada chegou: repinta caches
      this.pattern = null; previewCache.clear();
      if (this.map && this.mask) this._paintRegion(0, 0, WORLD_W, WORLD_H, null);
    });
  }

  setSize(w, h) {
    this.W = w; this.H = h;
    this.canvas.width = w; this.canvas.height = h;
    this.skyGrad = null;
  }

  fitZoom() { return Math.min(this.W / WORLD_W, this.H / WORLD_H); }
  defaultZoom() { return Math.max(this.fitZoom() * 1.55, Math.min(0.95, this.W / 1500)); }

  screenToWorld(sx, sy) {
    const c = this.cam;
    return { x: c.x + (sx - this.W / 2) / c.zoom, y: c.y + (sy - this.H / 2) / c.zoom };
  }
  worldToScreen(wx, wy) {
    const c = this.cam;
    return { x: (wx - c.x) * c.zoom + this.W / 2, y: (wy - c.y) * c.zoom + this.H / 2 };
  }

  // deslocamento do foco para a minhoca ativa ficar fora da área do HUD
  // (barras de equipe à esquerda, controles/timer embaixo): ela aparece
  // a ~43% da largura e ~45% da altura da tela, não atrás dos cartões.
  _focusShift(zoom) {
    return { dx: (0.5 - 0.43) * this.W / zoom, dy: (0.5 - 0.45) * this.H / zoom };
  }

  centerOn(x, y, zoom, instant) {
    const c = this.cam;
    if (zoom) c.tzoom = Math.max(this.fitZoom() * 0.98, Math.min(2.3, zoom));
    const sh = this._focusShift(c.tzoom);
    c.tx = x + sh.dx; c.ty = y - 30 + sh.dy;
    c.mode = 'follow';
    if (instant) { c.x = c.tx; c.y = c.ty; c.zoom = c.tzoom; }
    this._clampCam(c, true);
    if (instant) { c.x = c.tx; c.y = c.ty; }
  }
  fitAll(instant) {
    const c = this.cam;
    c.mode = 'fit'; c.tx = WORLD_W / 2; c.ty = WORLD_H / 2; c.tzoom = this.fitZoom();
    if (instant) { c.x = c.tx; c.y = c.ty; c.zoom = c.tzoom; }
  }
  freeCam() { if (this.cam.mode !== 'free') { this.cam.mode = 'free'; this.cam.tx = this.cam.x; this.cam.ty = this.cam.y; this.cam.tzoom = this.cam.zoom; } }

  _clampCam(c, target) {
    const z = target ? c.tzoom : c.zoom;
    const hw = this.W / 2 / z, hh = this.H / 2 / z;
    // margem além da borda do mundo: permite enquadrar minhoca encostada na
    // lateral sem jogá-la para trás do HUD (o céu/parallax preenche o resto)
    const clampAxis = (v, half, size, margin) => half * 2 >= size + margin * 2 ? size / 2
      : Math.max(half - margin, Math.min(size - half + margin, v));
    if (target) { c.tx = clampAxis(c.tx, hw, WORLD_W, 300); c.ty = clampAxis(c.ty, hh, WORLD_H, 170); }
    else { c.x = clampAxis(c.x, hw, WORLD_W, 300); c.y = clampAxis(c.y, hh, WORLD_H, 170); }
  }

  updateCamera(dt, focus) {
    const c = this.cam;
    if (c.mode === 'follow' && focus) {
      const sh = this._focusShift(c.tzoom);
      c.tx = focus.x + sh.dx; c.ty = focus.y - 30 + sh.dy;
    }
    this._clampCam(c, true);
    const k = 1 - Math.exp(-dt * 5.2);
    c.x += (c.tx - c.x) * k;
    c.y += (c.ty - c.y) * k;
    c.zoom += (c.tzoom - c.zoom) * (1 - Math.exp(-dt * 7));
    this._clampCam(c, false);
  }

  // -------------------------------------------------------------- mapa/terreno
  // Terreno pintado: textura procedural rica (estratos, facetas, pedras,
  // musgo) recortada pela máscara suavizada (blur no cache), com borda de
  // grama/neve espessa desenhada por cima. Cratera redesenha só a região.
  setMap(map, mask, destroyed) {
    this.map = map;
    this.theme = themeOf(map);
    this.maskW = mask.w; this.maskH = mask.h;
    this.mask = new Uint8Array(mask.data);
    this._buildMaskCanvas();
    if (destroyed) for (const d of destroyed) this._carve(d[0], d[1], d[2]);
    this._buildCaveClip();
    this._computeDepth();
    this.pattern = null;
    this._paintRegion(0, 0, WORLD_W, WORLD_H, null);
    this._buildParallax();
    this.graves.length = 0;
    for (const p of this.particles) p.alive = false;
    for (const f of this.floaters) f.alive = false;
    for (const pool of [this.tracers, this.zaps, this.muzzles, this.blasts, this.pillars,
                        this.swings, this.deaths, this.planes, this.teleports, this.crafts,
                        this.placements, this.hooks, this.rings])
      for (const e of pool) e.alive = false;
    this.wormAnim.clear(); this.vehAnim.clear(); this.crateSquash.clear();
    this.skyGrad = null;
  }

  solidAt(wx, wy) {
    const cx = (wx / CELL) | 0, cy = (wy / CELL) | 0;
    if (cx < 0 || cy < 0 || cx >= this.maskW || cy >= this.maskH) return false;
    return !!this.mask[cy * this.maskW + cx];
  }

  _buildMaskCanvas() {
    const ctx = this.maskCanvas.getContext('2d');
    ctx.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
    ctx.fillStyle = '#fff';
    for (let cy = 0; cy < this.maskH; cy++) {
      let run = -1;
      for (let cx = 0; cx <= this.maskW; cx++) {
        const solid = cx < this.maskW && this.mask[cy * this.maskW + cx];
        if (solid && run < 0) run = cx;
        if (!solid && run >= 0) {
          ctx.fillRect(run * CELL * TS, cy * CELL * TS, (cx - run) * CELL * TS + 0.6, CELL * TS + 0.6);
          run = -1;
        }
      }
    }
  }

  _carve(x, y, r) {
    const x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(this.maskW - 1, ((x + r) / CELL) | 0);
    const y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(this.maskH - 1, ((y + r) / CELL) | 0);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const dx = cx * CELL + 3 - x, dy = cy * CELL + 3 - y;
        if (dx * dx + dy * dy <= r * r) this.mask[cy * this.maskW + cx] = 0;
      }
    const mctx = this.maskCanvas.getContext('2d');
    mctx.save();
    mctx.globalCompositeOperation = 'destination-out';
    mctx.beginPath(); mctx.arc(x * TS, y * TS, r * TS, 0, 6.2832); mctx.fill();
    mctx.restore();
    return [x0, y0, x1, y1];
  }

  // camada cacheada do interior das cavernas: gradientes escuros recortados
  // pela silhueta dilatada e suavizada do terreno (sem mancha flutuando fora
  // da ilha, sem borda escalonada). Reconstruída ao trocar de mapa/explodir.
  _buildCaveClip() {
    if (!this.caveCanvas) {
      this.caveCanvas = document.createElement('canvas');
      this.caveCanvas.width = this.terrain.width;
      this.caveCanvas.height = this.terrain.height;
    }
    const ctx = this.caveCanvas.getContext('2d');
    ctx.clearRect(0, 0, this.caveCanvas.width, this.caveCanvas.height);
    if (!this.map || !this.map.shapes) return;
    const themeName = this.map.theme;
    ctx.save(); ctx.scale(TS, TS);
    for (const sh of this.map.shapes) {
      if (sh.op !== 'sub') continue;
      const rx = sh.rx || sh.r || 60, ry = sh.ry || sh.r || 60;
      const cg = ctx.createRadialGradient(sh.x, sh.y - ry * 0.3, 6, sh.x, sh.y, Math.max(rx, ry) * 1.08);
      const caveRgb = themeName === 'neve' ? '38,58,84' : themeName === 'rural' ? '34,44,30' : '52,34,18';
      cg.addColorStop(0, `rgba(${caveRgb},.80)`);
      cg.addColorStop(0.72, `rgba(${caveRgb},.52)`);
      cg.addColorStop(1, `rgba(${caveRgb},0)`);
      ctx.fillStyle = cg;
      ctx.beginPath(); // contorno irregular (nada de círculo perfeito)
      for (let k = 0; k <= 26; k++) {
        const a = k / 26 * 6.2832;
        const wob = 0.86 + hash2((sh.x | 0) + k * 3, (sh.y | 0) + k) * 0.22;
        const px = sh.x + Math.cos(a) * rx * wob, py = sh.y + Math.sin(a) * ry * wob;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = themeName === 'neve' ? 'rgba(210,235,250,.30)' : 'rgba(30,20,12,.40)';
      ctx.lineWidth = 5; ctx.stroke();
    }
    ctx.restore();
    // recorta pela silhueta dilatada+suavizada do terreno + cavidades
    const clipC = document.createElement('canvas');
    clipC.width = this.caveCanvas.width; clipC.height = this.caveCanvas.height;
    const cctx = clipC.getContext('2d');
    cctx.fillStyle = '#fff';
    for (const [ox, oy] of [[0, 0], [-16, 0], [16, 0], [0, -16], [0, 16], [-11, -11], [11, 11], [-11, 11], [11, -11]])
      cctx.drawImage(this.maskCanvas, ox, oy);
    cctx.save(); cctx.scale(TS, TS);
    for (const sh of this.map.shapes) {
      if (sh.op !== 'sub' || sh.t !== 'ellipse') continue; // mordida de borda não vira mancha
      cctx.beginPath();
      cctx.ellipse(sh.x, sh.y, (sh.rx || sh.r || 60) * 0.98, (sh.ry || sh.r || 60) * 0.98, 0, 0, 6.2832);
      cctx.fill();
    }
    cctx.restore();
    ctx.globalCompositeOperation = 'destination-in';
    try { ctx.filter = 'blur(5px)'; } catch (e) {}
    ctx.drawImage(clipC, 0, 0);
    try { ctx.filter = 'none'; } catch (e) {}
    ctx.globalCompositeOperation = 'source-over';
  }

  applyBoom(x, y, r, kind) {
    this._shadowCache.clear();
    if (!this.mask) return;
    if (kind === 'teleport' || kind === 'turret') return; // não escavam na sim
    r = r * 0.82; // mesmo raio de destruição da simulação (explode: radius*0.82)
    this._carve(x, y, r);
    this._buildCaveClip();
    const m = r + 120;
    this._paintRegion(Math.max(0, x - m), Math.max(0, y - m),
                      Math.min(WORLD_W, x + m), Math.min(WORLD_H, y + m),
                      { x, y, r });
  }

  _computeDepth() {
    this._depth = new Int16Array(this.maskW * this.maskH);
    for (let cx = 0; cx < this.maskW; cx++) {
      let d = 0;
      for (let cy = 0; cy < this.maskH; cy++) {
        const i = cy * this.maskW + cx;
        if (this.mask[i]) { this._depth[i] = d; d++; } else { this._depth[i] = -1; d = 0; }
      }
    }
  }

  // tile de textura pintada (512px, reaproveitado): facetas de rocha,
  // estratos ondulados, pedras com luz, rachaduras, raízes e musgo.
  _makePattern() {
    const th = this.theme, S = 512;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const rgb = (a, al) => `rgba(${a[0]|0},${a[1]|0},${a[2]|0},${al})`;
    // facetas grandes (planos de rocha com luz/sombra, como no vídeo)
    for (let gy = 0; gy < 6; gy++) for (let gx = 0; gx < 6; gx++) {
      const x = gx * 92 - 20, y = gy * 92 - 20, h1 = hash2(gx * 7 + 1, gy * 13 + 3), h2 = hash2(gx * 3 + 9, gy * 5 + 1);
      const tone = h1 < 0.5 ? mixc(th.rockDark, th.rock, h1 * 1.4) : mixc(th.rock, [255, 240, 210], (h1 - 0.5) * 0.55);
      ctx.fillStyle = rgb(tone, 0.3);
      ctx.beginPath();
      ctx.moveTo(x + h2 * 30, y);
      ctx.lineTo(x + 92, y + 18 + h1 * 34);
      ctx.lineTo(x + 78 - h2 * 22, y + 92);
      ctx.lineTo(x + 8, y + 76 - h1 * 26);
      ctx.closePath(); ctx.fill();
    }
    // estratos ondulados
    for (let i = 0; i < 9; i++) {
      const y = i * 62 + hash2(i, 4) * 22;
      ctx.strokeStyle = i % 2 ? rgb(th.rockDark, 0.22) : 'rgba(255,240,210,.13)';
      ctx.lineWidth = 7 + hash2(i, 8) * 12; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = -10; x <= S + 10; x += 42) {
        const yy = y + Math.sin(x * 0.018 + i * 2.4) * 9;
        if (x === -10) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    // pedras embutidas com luz em cima e sombra embaixo
    for (let i = 0; i < 90; i++) {
      const x = hash2(i, 21) * S, y = hash2(i, 22) * S, r = 4 + hash2(i, 23) * 15;
      ctx.fillStyle = rgb(mixc(th.rock, [255, 244, 220], hash2(i, 24) * 0.4), 0.38);
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.72, hash2(i, 25) * 3, 0, 6.2832); ctx.fill();
      ctx.fillStyle = 'rgba(255,250,235,.4)';
      ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.34, r * 0.55, r * 0.3, -0.4, 0, 6.2832); ctx.fill();
      ctx.fillStyle = rgb(th.rockDark, 0.4);
      ctx.beginPath(); ctx.ellipse(x + r * 0.18, y + r * 0.42, r * 0.7, r * 0.28, 0.2, 0, 6.2832); ctx.fill();
    }
    // rachaduras
    ctx.strokeStyle = rgb(th.rockDark, 0.55); ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      let x = hash2(i, 31) * S, y = hash2(i, 32) * S;
      ctx.lineWidth = 1.4 + hash2(i, 33) * 1.8;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (hash2(i, 34 + k) - 0.5) * 44; y += 12 + hash2(i, 40 + k) * 26; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // musgo/vegetação nas fendas + raízes
    const snow = this.map && this.map.theme === 'neve';
    for (let i = 0; i < 46; i++) {
      const x = hash2(i, 51) * S, y = hash2(i, 52) * S, r = 7 + hash2(i, 53) * 22;
      ctx.fillStyle = snow ? 'rgba(230,244,252,.5)' : `rgba(${60 + hash2(i, 54) * 50|0},${140 + hash2(i, 55) * 60|0},52,.42)`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.42, hash2(i, 56) * 3, 0, 6.2832); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(84,60,36,.34)';
    for (let i = 0; i < 18; i++) {
      const x = hash2(i, 61) * S, y = hash2(i, 62) * S;
      ctx.lineWidth = 2 + hash2(i, 63) * 2.4;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (hash2(i, 64) - 0.5) * 50, y + 30, x + (hash2(i, 65) - 0.5) * 80, y + 62);
      ctx.stroke();
    }
    // grão fino de pincelada
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 71) * S, y = hash2(i, 72) * S;
      ctx.fillStyle = hash2(i, 73) > 0.5 ? 'rgba(255,244,220,.16)' : rgb(th.rockDark, 0.2);
      ctx.beginPath(); ctx.ellipse(x, y, 3 + hash2(i, 74) * 8, 1.6 + hash2(i, 75) * 3, hash2(i, 76) * 3, 0, 6.2832); ctx.fill();
    }
    this.pattern = this.tctx.createPattern(c, 'repeat');
    this.patternTheme = this.map ? this.map.theme : 'tropical';
  }

  _paintTexture(ctx, x, y, w, h) {
    const th = this.theme;
    const rgb = (a, al) => `rgba(${a[0]|0},${a[1]|0},${a[2]|0},${al == null ? 1 : al})`;
    const g = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    g.addColorStop(0, rgb(mixc(th.rock, [255, 242, 214], 0.22)));
    g.addColorStop(0.35, rgb(th.rock));
    g.addColorStop(0.75, rgb(mixc(th.rock, th.rockDark, 0.55)));
    g.addColorStop(1, rgb(th.rockDark));
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    const themeName = this.map ? this.map.theme : 'tropical';
    if (paintTextureTiles(ctx, themeName, x, y, w, h, 430)) {
      // véu de profundidade sobre a textura pintada (luz em cima, sombra embaixo)
      const vg = ctx.createLinearGradient(0, 0, 0, WORLD_H);
      vg.addColorStop(0, 'rgba(255,244,214,.10)');
      vg.addColorStop(0.55, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(18,14,8,.42)');
      ctx.fillStyle = vg; ctx.fillRect(x, y, w, h);
    } else {
      if (!this.pattern || this.patternTheme !== themeName) this._makePattern();
      ctx.fillStyle = this.pattern; ctx.fillRect(x, y, w, h);
    }
    // manchas grandes de luz/sombra (volume pintado)
    const gx0 = Math.floor(x / 210), gx1 = Math.floor((x + w) / 210);
    const gy0 = Math.floor(y / 210), gy1 = Math.floor((y + h) / 210);
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      const cx = gx * 210 + hash2(gx, gy * 3) * 210, cy = gy * 210 + hash2(gx * 5, gy) * 210;
      const r = 120 + hash2(gx * 9, gy * 7) * 150;
      const light = hash2(gx * 13, gy * 11) > 0.46;
      const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
      rg.addColorStop(0, light ? 'rgba(255,240,205,.17)' : 'rgba(30,22,14,.2)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    // terra logo abaixo da superfície (faixa quente sob a grama)
    const snow = this.map && this.map.theme === 'neve';
    if (!snow) {
      ctx.fillStyle = 'rgba(120,84,44,.35)';
      const cx0 = Math.max(0, (x / CELL) | 0), cx1 = Math.min(this.maskW - 1, ((x + w) / CELL) | 0);
      const cy0 = Math.max(1, (y / CELL) | 0), cy1 = Math.min(this.maskH - 1, ((y + h) / CELL) | 0);
      for (let cy = cy0; cy <= cy1; cy++) {
        let run = -1;
        for (let cx = cx0; cx <= cx1 + 1; cx++) {
          const surf = cx <= cx1 && this.mask[cy * this.maskW + cx] && !this.mask[(cy - 1) * this.maskW + cx];
          if (surf && run < 0) run = cx;
          if (!surf && run >= 0) { ctx.fillRect(run * CELL, cy * CELL, (cx - run) * CELL, 26); run = -1; }
        }
      }
    }
  }

  // pinta (ou repinta) uma região do mundo no cache de terreno
  _paintRegion(wx0, wy0, wx1, wy1, scorch) {
    const pad = 30;
    const rx = Math.max(0, wx0 - pad), ry = Math.max(0, wy0 - pad);
    const rw = Math.min(WORLD_W, wx1 + pad) - rx, rh = Math.min(WORLD_H, wy1 + pad) - ry;
    const tmp = document.createElement('canvas');
    tmp.width = Math.ceil(rw * TS); tmp.height = Math.ceil(rh * TS);
    const tc = tmp.getContext('2d');
    tc.scale(TS, TS); tc.translate(-rx, -ry);
    this._paintTexture(tc, rx, ry, rw, rh);
    // recorta pela máscara suavizada (silhueta orgânica, sem degraus)
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.globalCompositeOperation = 'destination-in';
    try { tc.filter = 'blur(2.4px)'; } catch (e) { /* sem blur: borda seca */ }
    tc.drawImage(this.maskCanvas, rx * TS, ry * TS, rw * TS, rh * TS, 0, 0, tmp.width, tmp.height);
    try { tc.filter = 'none'; } catch (e) {}
    tc.globalCompositeOperation = 'source-over';
    // sombra interna junto às bordas (volume): silhueta escura deslocada
    // para cima, recortada pelo próprio terreno, escurece a base das paredes
    const ctx = this.tctx;
    ctx.save();
    ctx.clearRect(wx0 * TS, wy0 * TS, (wx1 - wx0) * TS, (wy1 - wy0) * TS);
    ctx.beginPath(); ctx.rect(wx0 * TS, wy0 * TS, (wx1 - wx0) * TS, (wy1 - wy0) * TS); ctx.clip();
    ctx.drawImage(tmp, (wx0 - rx) * TS, (wy0 - ry) * TS, (wx1 - wx0) * TS, (wy1 - wy0) * TS,
                  wx0 * TS, wy0 * TS, (wx1 - wx0) * TS, (wy1 - wy0) * TS);
    ctx.restore();
    this._paintEdges(wx0, wy0, wx1, wy1, scorch);
  }

  // borda viva do terreno: capa espessa de grama/neve, franja pendurada,
  // tufos, flores e chamuscado da cratera — tudo no cache.
  _paintEdges(wx0, wy0, wx1, wy1, scorch) {
    const ctx = this.tctx, th = this.theme;
    const snow = this.map && this.map.theme === 'neve';
    const rgb = (a, al) => `rgba(${a[0]|0},${a[1]|0},${a[2]|0},${al == null ? 1 : al})`;
    ctx.save();
    ctx.beginPath(); ctx.rect(wx0 * TS, wy0 * TS, (wx1 - wx0) * TS, (wy1 - wy0) * TS); ctx.clip();
    ctx.scale(TS, TS);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const cx0 = Math.max(0, (wx0 / CELL) | 0), cx1 = Math.min(this.maskW - 1, (wx1 / CELL) | 0);
    const cy0 = Math.max(1, (wy0 / CELL) | 0), cy1 = Math.min(this.maskH - 1, (wy1 / CELL) | 0);
    const surfRaw = (cx, cy) => this.mask[cy * this.maskW + cx] && !this.mask[(cy - 1) * this.maskW + cx];
    const surf = (cx, cy) => {
      if (!surfRaw(cx, cy)) return false;
      for (let k = 2; k <= 34 && cy - k >= 0; k++) if (this.mask[(cy - k) * this.maskW + cx]) return false;
      return true;
    };

    // capa de grama/neve: traços grossos seguindo a superfície (3 camadas)
    const layers = snow
      ? [[24, rgb(th.grassDark), 4], [17, '#eef7fd', 0], [9, '#ffffff', -5]]
      : [[11, rgb(mixc(th.grassDark, [52, 66, 30], 0.55)), 4], [7.5, rgb(mixc(th.grassDark, [70, 84, 36], 0.35)), 1], [4.4, rgb(mixc(th.grass, [96, 116, 52], 0.3)), -3], [2, rgb(mixc(th.grass, [230, 240, 170], 0.35)), -6]];
    // superfície por coluna, suavizada (sem degrau/bolinha de célula)
    const surfY = new Float32Array(this.maskW).fill(-1);
    for (let cx = 0; cx < this.maskW; cx++)
      for (let cy = 1; cy < this.maskH; cy++) if (surf(cx, cy)) { surfY[cx] = cy * CELL; break; }
    const smoothY = (cx) => {
      let sum = 0, n = 0;
      for (let k = -3; k <= 3; k++) {
        const v = surfY[Math.max(0, Math.min(this.maskW - 1, cx + k))];
        if (v >= 0 && Math.abs(v - surfY[cx]) < 42) { sum += v; n++; }
      }
      return n ? sum / n : surfY[cx];
    };
    for (const [width, color, dy] of layers) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      let pen = false;
      ctx.beginPath();
      for (let cx = cx0; cx <= cx1; cx++) {
        const y = surfY[cx];
        const prev = cx > 0 ? surfY[cx - 1] : -1;
        if (y < 0 || (prev >= 0 && Math.abs(y - prev) > 46)) { pen = false; continue; }
        const X = cx * CELL + 3, Y = smoothY(cx) + dy;
        if (!pen) { ctx.moveTo(X, Y); pen = true; }
        else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
    // pinceladas de grama/neve com variação de cor ao longo da superfície
    for (let cx = cx0; cx <= cx1; cx++) {
      if (surfY[cx] < 0) continue;
      const h = hash2(cx * 3, 17), wx = cx * CELL + 3, wy = smoothY(cx);
      if (snow) {
        // montinhos de neve acumulada com altura variável (nada de prateleira reta)
        const mound = Math.sin(cx * 0.11) * 0.5 + Math.sin(cx * 0.031 + 2) * 0.5;
        ctx.fillStyle = h > 0.5 ? 'rgba(255,255,255,.9)' : 'rgba(196,226,246,.85)';
        ctx.beginPath(); ctx.ellipse(wx, wy - 6 - h * 5 - mound * 4, 8 + h * 10, 4 + h * 3.4 + Math.abs(mound) * 2.6, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = 'rgba(150,200,235,.5)'; // gelo translúcido logo abaixo da capa
        ctx.beginPath(); ctx.ellipse(wx, wy + 9, 9 + h * 8, 4.6, 0, 0, 6.2832); ctx.fill();
      } else if (h > 0.22) {
        const greens = ['rgba(74,140,44,.75)', 'rgba(96,164,52,.7)', 'rgba(58,118,38,.75)', 'rgba(128,184,70,.6)'];
        ctx.fillStyle = greens[(h * 4) | 0];
        ctx.beginPath(); ctx.ellipse(wx, wy - 3 - h * 5, 6 + h * 8, 3 + h * 2.6, (h - 0.5) * 0.5, 0, 6.2832); ctx.fill();
      }
    }
    // tufos, flores, brilho de neve e franja pendurada nas bordas
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const i = cy * this.maskW + cx;
        if (!this.mask[i]) continue;
        const wx = cx * CELL + 3, wy = cy * CELL, h = hash2(cx, cy * 7);
        if (surf(cx, cy)) {
          if (snow) {
            if (h > 0.6) { ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.beginPath(); ctx.arc(wx, wy - 8, 2.4, 0, 6.2832); ctx.fill(); }
            if (h > 0.9) { ctx.strokeStyle = 'rgba(190,225,250,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx - 4, wy - 9); ctx.lineTo(wx + 4, wy - 9); ctx.moveTo(wx, wy - 13); ctx.lineTo(wx, wy - 5); ctx.stroke(); }
          } else {
            if (h > 0.52) {
              ctx.strokeStyle = h > 0.8 ? '#93e657' : '#57a832'; ctx.lineWidth = 1.9;
              for (let b = -1; b <= 1; b++) {
                ctx.beginPath(); ctx.moveTo(wx + b * 2.6, wy - 4);
                ctx.quadraticCurveTo(wx + b * 3.8, wy - 11, wx + b * 5.4, wy - 15 - h * 7);
                ctx.stroke();
              }
            }
            if (h > 0.925) { // flor
              ctx.fillStyle = th.flower;
              for (let p = 0; p < 5; p++) {
                const a = p / 5 * 6.2832;
                ctx.beginPath(); ctx.arc(wx + Math.cos(a) * 4, wy - 13 + Math.sin(a) * 4, 3.4, 0, 6.2832); ctx.fill();
              }
              ctx.fillStyle = '#fff3b0';
              ctx.beginPath(); ctx.arc(wx, wy - 13, 2.5, 0, 6.2832); ctx.fill();
            }
          }
        }
        const belowEmpty = cy < this.maskH - 1 && !this.mask[i + this.maskW];
        if (belowEmpty && h > 0.38) { // underside irregular: dente de rocha/gelo + franja
          const len = 14 + h * (snow ? 46 : 34), wid = 5 + hash2(cx, 91) * 7;
          if (snow) {
            const ig = ctx.createLinearGradient(0, wy, 0, wy + len);
            ig.addColorStop(0, 'rgba(226,244,253,.95)');
            ig.addColorStop(0.6, 'rgba(168,208,238,.88)');
            ig.addColorStop(1, 'rgba(120,175,220,.75)');
            ctx.fillStyle = ig;
            ctx.beginPath();
            ctx.moveTo(wx - wid, wy + 4);
            ctx.lineTo(wx - wid * 0.35, wy + len * 0.55);
            ctx.lineTo(wx + (hash2(cx, 92) - 0.5) * 6, wy + len);
            ctx.lineTo(wx + wid * 0.45, wy + len * 0.5);
            ctx.lineTo(wx + wid, wy + 4);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,.8)';
            ctx.beginPath(); ctx.ellipse(wx, wy + 5, wid * 1.15, 3.6, 0, 0, 6.2832); ctx.fill();
          } else {
            // dente de pedra pintado (luz de um lado, sombra do outro)
            ctx.fillStyle = rgb(mixc(th.rock, th.rockDark, 0.35 + h * 0.3), 0.96);
            ctx.beginPath();
            ctx.moveTo(wx - wid, wy + 4);
            ctx.lineTo(wx - wid * 0.4, wy + len * 0.6);
            ctx.lineTo(wx + (hash2(cx, 92) - 0.5) * 7, wy + len);
            ctx.lineTo(wx + wid * 0.5, wy + len * 0.52);
            ctx.lineTo(wx + wid, wy + 4);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = 'rgba(255,240,210,.28)';
            ctx.beginPath();
            ctx.moveTo(wx - wid, wy + 4); ctx.lineTo(wx - wid * 0.4, wy + len * 0.6);
            ctx.lineTo(wx, wy + len * 0.72); ctx.lineTo(wx - wid * 0.2, wy + 4);
            ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(70,150,46,.85)'; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.moveTo(wx + wid * 0.5, wy + 5);
            ctx.quadraticCurveTo(wx + wid * 0.5 + 3, wy + 14, wx + wid * 0.5 - 1, wy + 16 + h * 12); ctx.stroke();
          }
        }
        const sideEmpty = (cx > 0 && !this.mask[i - 1]) || (cx < this.maskW - 1 && !this.mask[i + 1]);
        if (sideEmpty && !surf(cx, cy) && h > 0.72 && !snow) { // musgo na parede
          ctx.fillStyle = 'rgba(84,164,58,.5)';
          ctx.beginPath(); ctx.ellipse(wx, wy + 3, 7, 10, 0, 0, 6.2832); ctx.fill();
        }
      }
    }
    // chamuscado + terra exposta ao redor da cratera
    if (scorch) {
      const { x, y, r } = scorch;
      // chamuscado só onde há terreno (clip pela máscara da região)
      ctx.save();
      const clip = new Path2D();
      const cx0 = Math.max(0, Math.floor((x - r * 1.5) / CELL)), cx1 = Math.min(this.maskW - 1, Math.ceil((x + r * 1.5) / CELL));
      const cy0 = Math.max(0, Math.floor((y - r * 1.5) / CELL)), cy1 = Math.min(this.maskH - 1, Math.ceil((y + r * 1.5) / CELL));
      for (let cy = cy0; cy <= cy1; cy++) {
        let run = -1;
        for (let cx = cx0; cx <= cx1 + 1; cx++) {
          const solid = cx <= cx1 && this.mask[cy * this.maskW + cx];
          if (solid && run < 0) run = cx;
          if (!solid && run >= 0) { clip.rect(run * CELL * TS, cy * CELL * TS, (cx - run) * CELL * TS + 1, CELL * TS + 1); run = -1; }
        }
      }
      ctx.clip(clip);
      const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.34);
      g.addColorStop(0, 'rgba(26,18,12,0)');
      g.addColorStop(0.62, 'rgba(26,18,12,0)');
      g.addColorStop(0.78, 'rgba(26,18,12,.92)');
      g.addColorStop(0.9, 'rgba(64,42,24,.55)');
      g.addColorStop(1, 'rgba(96,64,34,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 1.34, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = 'rgba(20,14,10,.8)'; ctx.lineWidth = 3;
      for (let i = 0; i < 9; i++) {
        const a = hash2(i, x | 0) * 6.2832;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
        ctx.lineTo(x + Math.cos(a + 0.24) * r * 1.3, y + Math.sin(a + 0.24) * r * 1.3);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------- parallax
  // Fundo pintado em 2 camadas pré-renderizadas: bandas de nuvem
  // horizontais, penhascos/árvores distantes com névoa atmosférica.
  _buildParallax() {
    const th = this.theme, theme = this.map ? this.map.theme : 'tropical';
    const make = (draw) => {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 640;
      draw(c.getContext('2d')); return c;
    };
    const band = (ctx, y, w, color, seed) => { // banda de nuvem alongada e macia
      for (let i = 0; i < 9; i++) {
        const x = (hash2(i, seed) * 1.3 - 0.15) * 1280;
        const ww = w * (0.5 + hash2(i, seed + 1) * 0.8);
        for (let k = 0; k < 4; k++) {
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = color;
          for (const ox of [-1280, 0, 1280]) {
            ctx.beginPath();
            ctx.ellipse(x + ox + (k - 1.5) * ww * 0.22, y + (hash2(i, seed + 2) - 0.5) * 14 + k * 3,
                        ww * (1 - k * 0.16), ww * 0.075 * (1 - k * 0.14), 0, 0, 6.2832);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    };
    const cliff = (ctx, baseY, amp, color, seed, jag) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(0, 640);
      let x = 0;
      while (x < 1280) {
        const step = 46 + hash2(x, seed) * 90;
        const y = baseY - Math.abs(Math.sin(x * 0.004 + seed) * amp + Math.sin(x * 0.013 + seed * 2) * amp * 0.45)
                  - (jag ? hash2(x, seed + 5) * amp * 0.55 : 0);
        ctx.lineTo(x + step * 0.5, y - (jag ? 14 : 4));
        ctx.lineTo(x + step, y + 8);
        x += step;
      }
      ctx.lineTo(1280, 640); ctx.closePath(); ctx.fill();
      // facetas de luz na silhueta
      ctx.fillStyle = 'rgba(255,244,220,.13)';
      for (let i = 0; i < 22; i++) {
        const fx = hash2(i, seed + 9) * 1280, fy = baseY - hash2(i, seed + 10) * amp * 0.7;
        ctx.beginPath();
        ctx.moveTo(fx, fy); ctx.lineTo(fx + 34 + hash2(i, seed + 11) * 60, fy + 16);
        ctx.lineTo(fx + 18, fy + 64 + hash2(i, seed + 12) * 70); ctx.closePath(); ctx.fill();
      }
    };
    const canopy = (ctx, x, y, r, color, seed) => { // copa densa em cachos
      ctx.fillStyle = color;
      for (let i = 0; i < 11; i++) {
        const a = i / 11 * 6.2832, d = i === 0 ? 0 : r * (0.45 + hash2(i, seed) * 0.4);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.62, r * (0.42 + hash2(i, seed + 1) * 0.22), 0, 6.2832);
        ctx.fill();
      }
    };
    const haze = (ctx, color) => {
      const g = ctx.createLinearGradient(0, 300, 0, 640);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, color);
      ctx.fillStyle = g; ctx.fillRect(0, 300, 1280, 340);
    };
    this.far = make((ctx) => {
      band(ctx, 86, 300, th.cloudDark, 3);
      band(ctx, 168, 380, th.cloud, 7);
      band(ctx, 258, 440, th.cloudDark, 11);
      if (theme === 'neve') {
        cliff(ctx, 560, 240, th.far, 5, true);
        ctx.fillStyle = 'rgba(255,255,255,.8)';
        for (let i = 0; i < 7; i++) {
          const x = 90 + i * 190 + hash2(i, 8) * 70, y = 560 - 190 - hash2(i, 9) * 90;
          ctx.beginPath(); ctx.moveTo(x - 56, y + 62); ctx.lineTo(x, y); ctx.lineTo(x + 56, y + 62);
          ctx.lineTo(x + 20, y + 44); ctx.lineTo(x, y + 58); ctx.lineTo(x - 22, y + 42); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = th.far; // palácio distante
        const px = 980, py = 500;
        ctx.fillRect(px - 66, py, 132, 84);
        for (const [dx, sc] of [[-48, 0.72], [0, 1], [48, 0.72]]) {
          ctx.beginPath();
          ctx.moveTo(px + dx - 22 * sc, py + 5);
          ctx.bezierCurveTo(px + dx - 23 * sc, py - 34 * sc, px + dx - 8 * sc, py - 44 * sc, px + dx, py - 72 * sc);
          ctx.bezierCurveTo(px + dx + 8 * sc, py - 44 * sc, px + dx + 23 * sc, py - 34 * sc, px + dx + 22 * sc, py + 5);
          ctx.closePath(); ctx.fill();
        }
      } else if (theme === 'rural') {
        cliff(ctx, 545, 150, th.far, 7, false);
        for (let i = 0; i < 9; i++) canopy(ctx, hash2(i, 31) * 1280, 470 - hash2(i, 32) * 90, 54 + hash2(i, 33) * 40, th.far, i * 3 + 1);
        ctx.fillStyle = th.far; // ruínas distantes
        for (const rx of [190, 820]) {
          ctx.fillRect(rx, 400, 20, 140); ctx.fillRect(rx + 82, 372, 20, 168);
          ctx.beginPath(); ctx.arc(rx + 51, 404, 51, Math.PI, 0); ctx.lineTo(rx + 102, 420); ctx.lineTo(rx, 420); ctx.closePath(); ctx.fill();
        }
      } else {
        cliff(ctx, 565, 140, th.far, 4, false);
        for (const ix of [220, 700, 1130]) { // ilhas com palmeiras ao longe
          ctx.fillStyle = th.far;
          ctx.beginPath(); ctx.ellipse(ix, 548, 150, 38, 0, Math.PI, 0); ctx.fill();
          ctx.strokeStyle = th.far; ctx.lineCap = 'round';
          ctx.lineWidth = 8;
          ctx.beginPath(); ctx.moveTo(ix, 532); ctx.quadraticCurveTo(ix + 10, 478, ix + 28, 448); ctx.stroke();
          ctx.lineWidth = 6;
          for (let i = 0; i < 7; i++) {
            const a = -Math.PI * (0.06 + i * 0.15);
            ctx.beginPath(); ctx.moveTo(ix + 28, 448);
            ctx.quadraticCurveTo(ix + 28 + Math.cos(a) * 44, 448 + Math.sin(a) * 38 - 10, ix + 28 + Math.cos(a) * 72, 448 + Math.sin(a) * 56 + 18);
            ctx.stroke();
          }
          canopy(ctx, ix - 70, 516, 40, th.far, ix);
        }
      }
      haze(ctx, theme === 'tropical' ? 'rgba(248,196,110,.4)' : theme === 'neve' ? 'rgba(250,238,218,.42)' : 'rgba(205,222,218,.4)');
    });
    this.mid = make((ctx) => {
      band(ctx, 120, 260, th.cloud, 21);
      band(ctx, 226, 340, th.cloudDark, 25);
      cliff(ctx, 640, theme === 'neve' ? 150 : 115, th.mid, 13, theme === 'neve');
      if (theme !== 'neve') {
        for (let i = 0; i < 13; i++) {
          const x = hash2(i, 41) * 1280, y = 640 - 60 - hash2(i, 42) * 110;
          ctx.fillStyle = th.mid; ctx.fillRect(x - 5, y, 10, 640 - y);
          canopy(ctx, x, y - 18, 44 + hash2(i, 43) * 34, th.mid, i * 5 + 2);
        }
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        for (let i = 0; i < 14; i++) {
          const x = hash2(i, 51) * 1280, y = 640 - 70 - hash2(i, 52) * 120;
          ctx.beginPath(); ctx.ellipse(x, y, 66, 16, 0, 0, 6.2832); ctx.fill();
        }
        ctx.fillStyle = th.mid;
        for (let i = 0; i < 10; i++) { // pinheiros distantes
          const x = hash2(i, 61) * 1280, y = 640 - 40 - hash2(i, 62) * 90, h = 70 + hash2(i, 63) * 60;
          ctx.beginPath(); ctx.moveTo(x - h * 0.3, y); ctx.lineTo(x, y - h); ctx.lineTo(x + h * 0.3, y); ctx.closePath(); ctx.fill();
        }
      }
      haze(ctx, theme === 'tropical' ? 'rgba(246,180,96,.3)' : theme === 'neve' ? 'rgba(248,234,214,.32)' : 'rgba(196,216,210,.3)');
    });
  }

  // -------------------------------------------------------------- efeitos
  // Pools fixos, sem alocação no loop. Teto de partículas medido em
  // tests/perf.mjs (explosões simultâneas): 240 mantém o FPS headless.
  _spawn(x, y, vx, vy, life, size, color, grav, drag, shape) {
    const p = this.particles[this.pCursor];
    this.pCursor = (this.pCursor + 1) % MAX_PARTICLES;
    p.alive = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.max = life; p.size = size; p.color = color;
    p.grav = grav || 0; p.drag = drag || 0; p.shape = shape || 0;
    p.rot = Math.random() * 6.2832; p.vr = (Math.random() - 0.5) * 14;
  }
  _burst(x, y, n, opt) {
    for (let i = 0; i < n; i++) {
      const a = opt.a0 != null ? opt.a0 + (Math.random() - 0.5) * (opt.spread || 6.2832)
                               : Math.random() * 6.2832;
      const sp = (opt.sp0 || 40) + Math.random() * (opt.sp1 || 260);
      const col = opt.colors[(Math.random() * opt.colors.length) | 0];
      this._spawn(x + (Math.random() - 0.5) * (opt.jit || 6),
                  y + (Math.random() - 0.5) * (opt.jit || 6),
                  Math.cos(a) * sp + (opt.vx || 0), Math.sin(a) * sp + (opt.vy || 0),
                  (opt.life0 || 0.4) + Math.random() * (opt.life1 || 0.6),
                  (opt.size0 || 3) + Math.random() * (opt.size1 || 6),
                  col, opt.grav == null ? 520 : opt.grav,
                  opt.drag == null ? 1.2 : opt.drag, opt.shape || 0);
    }
  }
  _ring(x, y, r, vr, life, color, width) {
    const ring = this.rings.find((rg) => !rg.alive) || this.rings[0];
    ring.alive = true; ring.x = x; ring.y = y; ring.r = r; ring.vr = vr;
    ring.life = life; ring.max = life; ring.color = color; ring.width = width || 5;
  }
  _floater(x, y, text, color, size, life) {
    const f = this.floaters.find((fl) => !fl.alive) || this.floaters[0];
    f.alive = true; f.x = x; f.y = y; f.life = life || 1.3; f.max = f.life;
    f.text = text; f.color = color; f.size = size || 24; f.amount = 0;
    return f;
  }
  _wormAnim(id) {
    let a = this.wormAnim.get(id);
    if (!a) {
      a = { equipT: 1, weapon: null, recoil: 0, pump: 0, swingT: -1, crouchT: 0,
            landT: 0, jumpT: 0, chuteT: 0, prevVy: 0, prevGrounded: true,
            prevFlags: 0, walkAcc: 0, fireT: 0 };
      this.wormAnim.set(id, a);
    }
    return a;
  }
  _vehAnim(id) {
    let a = this.vehAnim.get(id);
    if (!a) { a = { wheelRot: 0, recoil: 0, flash: 0, hatch: 0, smokeAcc: 0, prevGrounded: true }; this.vehAnim.set(id, a); }
    return a;
  }

  // sombra projetada de verdade: varre a máscara abaixo do objeto
  groundBelow(x, y, waterY) {
    if (!this.mask) return null;
    const limit = Math.min(waterY != null ? waterY : WORLD_H, WORLD_H);
    for (let gy = Math.max(y, 0); gy < limit; gy += 6)
      if (this.solidAt(x, gy)) return gy;
    return null;
  }
  drawShadow(ctx, x, y, rx, waterY, alphaScale) {
    const gy = this.groundBelow(x, y + 2, waterY);
    if (gy == null) return;                       // sobre a água: sem sombra
    const h = Math.max(0, gy - y);
    if (h > 680) return;
    const gl = this.groundBelow(x - rx * 0.8, y + 2, waterY);
    const gr = this.groundBelow(x + rx * 0.8, y + 2, waterY);
    const slope = (gl != null && gr != null) ? Math.atan2(gr - gl, rx * 1.6) : 0;
    const fade = Math.max(0.1, 1 - h / 560) * (alphaScale == null ? 1 : alphaScale);
    const grow = 1 + Math.min(0.85, h / 620);
    ctx.save();
    ctx.translate(x + Math.min(26, h * 0.045), gy + 2.5); // luz desloca a sombra
    ctx.rotate(Math.max(-0.6, Math.min(0.6, slope)));
    ctx.fillStyle = `rgba(26,18,10,${0.34 * fade})`;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * grow, rx * 0.3 * grow, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = `rgba(26,18,10,${0.3 * fade})`;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.66 * grow, rx * 0.2 * grow, 0, 0, 6.2832); ctx.fill();
    ctx.restore();
  }

  // explosão temática por item (nada de explosão genérica igual p/ tudo)
  boomFx(x, y, r, kind, ev = {}) {
    const big = kind === 'holy' || kind === 'superbanana' || kind === 'vehicle';
    const themed = {
      holy:      { colors: ['#fffde7', '#fff59d', '#ffd54f', '#ffb300'], shape: 3 },
      banana:    { colors: ['#fff59d', '#fdd835', '#f9a825', '#8d6e63'], shape: 2 },
      superbanana:{ colors: ['#fff59d', '#fdd835', '#ff8f00', '#c62828'], shape: 2 },
      bananabit: { colors: ['#fff59d', '#fdd835', '#f9a825'], shape: 2 },
      vase:      { colors: ['#d1c4e9', '#9575cd', '#5e35b1', '#ffb300'], shape: 2 },
      vasebit:   { colors: ['#b39ddb', '#7e57c2', '#ff8f00'], shape: 2 },
      battery:   { colors: ['#e0f7fa', '#84ffff', '#aeea00', '#ffd54f'], shape: 3 },
      pie:       { colors: ['#fff8e1', '#ffe0b2', '#d7a05a', '#e53935'], shape: 1 },
      present:   { colors: ['#ff8a80', '#ffd54f', '#69f0ae', '#82b1ff', '#ea80fc'], shape: 2 },
      cluster:   { colors: ['#fff59d', '#ffb300', '#aed581', '#558b2f'], shape: 0 },
      poisonsheep:{ colors: ['#ccff90', '#76ff03', '#558b2f', '#33691e'], shape: 1 },
      oldlady:   { colors: ['#d1c4e9', '#9575cd', '#ccff90', '#76ff03'], shape: 1 },
      firesheep: { colors: ['#fff59d', '#ffb300', '#f4511e', '#bf360c'], shape: 0 },
      sheep:     { colors: ['#ffffff', '#eceff1', '#ffb300', '#f4511e'], shape: 1 },
      supersheep:{ colors: ['#ffffff', '#ffcdd2', '#ffb300', '#c62828'], shape: 1 },
      rocketsheep:{ colors: ['#ffffff', '#fff59d', '#ffb300', '#f4511e'], shape: 1 },
      turkey:    { colors: ['#d7ccc8', '#a1887f', '#ffb300', '#f4511e'], shape: 5 },
      drone:     { colors: ['#ffe082', '#90a4ae', '#546e7a', '#ff8f00'], shape: 2 },
      lacaios:   { colors: ['#d1c4e9', '#9575cd', '#5e35b1', '#ffd54f'], shape: 3 },
      worm:      { colors: ['#e1f5fe', '#b3e5fc', '#fff59d', '#ffb300'], shape: 3 },
      vehicle:   { colors: ['#fff59d', '#ffb300', '#f4511e', '#37474f'], shape: 2 },
    }[kind];
    const n = Math.min(64, 24 + r * 0.52);
    this._burst(x, y, n, {
      colors: themed ? themed.colors : ['#fff59d', '#ffb300', '#f4511e', '#5d4037'],
      sp0: r * 1.1, sp1: r * 4.6, vy: -r * 1.5, life0: 0.35, life1: 0.75,
      size0: 3, size1: big ? 10 : 7.5, grav: 520, drag: 1.6, shape: themed ? themed.shape : 0, jit: r * 0.5,
    });
    // bola de fogo central (cresce e some) — entidade própria no pool de flashes
    const fl = this.blasts.find((b) => !b.alive) || this.blasts[0];
    fl.alive = true; fl.x = x; fl.y = y; fl.r = r; fl.life = 0.42; fl.max = 0.42;
    fl.kind = kind;
    // fumaça / nuvem temática subindo
    const smokeCol = ev.poison || kind === 'poisonsheep' || kind === 'oldlady'
      ? 'rgba(120,200,60,.5)' : kind === 'pie' ? 'rgba(255,243,220,.65)' : 'rgba(90,84,80,.5)';
    this._burst(x, y, ev.poison ? 20 : 13, {
      colors: [smokeCol], sp0: 8, sp1: r * 1.3, vy: -64, life0: 0.9, life1: 1.1,
      size0: 9, size1: 16, grav: -70, drag: 1.2, shape: 1, jit: r * 0.8,
    });
    // detritos de terra
    this._burst(x, y, 12, {
      colors: ['#6d5b3a', '#8a6d45', '#4e3d26'], a0: -Math.PI / 2, spread: 2.2,
      sp0: 170, sp1: 340, life0: 0.7, life1: 0.7, size0: 2.6, size1: 4.6, grav: 800, drag: 0.15, shape: 2,
    });
    if (kind === 'holy') { // pilar de luz + penas
      const pil = this.pillars.find((b) => !b.alive) || this.pillars[0];
      pil.alive = true; pil.x = x; pil.y = y; pil.life = 0.9; pil.max = 0.9;
      this._burst(x, y - 30, 16, { colors: ['#fffdf5', '#fff8e1'], sp0: 30, sp1: 150,
        vy: -40, life0: 1, life1: 1.2, size0: 3.4, size1: 3.4, grav: 60, drag: 1.6, shape: 5, jit: 70 });
    }
    if (kind === 'banana' || kind === 'superbanana' || kind === 'cluster')
      this._ring(x, y, r * 0.3, r * 7.5, 0.3, '255,240,160', 4);   // abertura da fragmentação
    if (ev.electric || kind === 'battery')
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.2832, d = 60 + Math.random() * 110;
        this.zapFx(x, y, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7);
      }
    this._ring(x, y, r * 0.35, r * 6.4, 0.34, big ? '255,240,170' : '255,200,120', 5);
    this.shake = Math.min(17, 4 + r * 0.16);
    this.flash = big ? 0.85 : 0.5; this.flashX = x; this.flashY = y;
  }

  splashFx(x, y, big) {
    this._burst(x, y, big ? 44 : 28, {
      colors: ['rgba(200,240,255,.95)', 'rgba(160,220,250,.9)', '#ffffff'],
      a0: -Math.PI / 2, spread: 1.9, sp0: 120, sp1: big ? 380 : 300,
      life0: 0.45, life1: 0.55, size0: 2.4, size1: 4.2, grav: 840, drag: 0.1, shape: 6, jit: big ? 46 : 14,
    });
    this._ring(x, y, 8, big ? 280 : 190, 0.55, '200,240,255', 4);
  }

  damageFx(x, y, amount) {
    // agrupa dano repetido no mesmo lugar (uzi/sentinela/veneno)
    let f = null;
    for (const fl of this.floaters)
      if (fl.alive && fl.amount > 0 && Math.abs(fl.x - x) < 48 && fl.life > 0.75) { f = fl; break; }
    if (f) {
      f.amount += amount; f.life = Math.max(f.life, 1.05); f.pop = 1;
      f.text = '-' + Math.round(f.amount);
      f.size = f.amount >= 40 ? 27 : 21;
      f.color = f.amount >= 40 ? '#ff5252' : '#ffd54f';
    } else {
      f = this._floater(x + (Math.random() * 16 - 8), y - 52, '-' + Math.round(amount),
                        amount >= 40 ? '#ff5252' : '#ffd54f', amount >= 40 ? 26 : 20, 1.3);
      f.amount = amount; f.pop = 1;
    }
    this._burst(x, y - 16, 6, { colors: ['#ffcc80', '#ffe0b2'], sp0: 40, sp1: 130,
      vy: -90, life0: 0.35, life1: 0.35, size0: 2.4, size1: 3, grav: 620, drag: 0.4, shape: 3 });
  }
  healFx(x, y, amount) {
    const f = this._floater(x, y - 56, '+' + Math.round(amount), '#69f0ae', 22, 1.4);
    f.pop = 1;
    this._burst(x, y - 14, 12, { colors: ['#69f0ae', '#ccff90', '#ffffff'], sp0: 24, sp1: 90,
      vy: -70, life0: 0.6, life1: 0.6, size0: 2.6, size1: 3, grav: -160, drag: 1.2, shape: 3, jit: 26 });
  }

  pickupFx(x, y, label, color) {
    this._burst(x, y - 8, 16, { colors: ['#ffe082', '#fff59d', '#ffffff'], sp0: 60, sp1: 80,
      vy: -40, life0: 0.55, life1: 0.25, size0: 3.2, size1: 1.6, grav: -140, drag: 1.4, shape: 3 });
    this._ring(x, y - 10, 8, 150, 0.45, '255,235,150', 4);
    if (label) { const f = this._floater(x, y - 58, label, color || '#aeea00', 20, 1.5); f.pop = 1; }
  }

  equipFx(wormId, weapon) {
    const a = this._wormAnim(wormId);
    if (a.weapon !== weapon) { a.weapon = weapon; a.equipT = 0; }
  }
  jumpFx(ev) {
    const a = this._wormAnim(ev.worm);
    a.jumpT = 1;
    this._burst(ev.x, ev.y + 14, 8, { colors: ['rgba(214,196,164,.85)', 'rgba(190,168,132,.8)'],
      a0: Math.PI / 2, spread: 2.4, sp0: 40, sp1: 110, life0: 0.35, life1: 0.3,
      size0: 3.4, size1: 4.4, grav: 240, drag: 1.8, shape: 1, jit: 20 });
  }
  fireFx(ev) {
    const a = ev.worm != null ? this._wormAnim(ev.worm) : null;
    if (a) { a.recoil = 1; a.fireT = 0.5; if (ev.weapon === 'shotgun') a.pump = 1; }
    if (ev.vehicle != null) { const va = this._vehAnim(ev.vehicle); va.recoil = 1; va.flash = 1; }
    const ang = ev.angle || 0, mx = ev.x, my = ev.y;
    const guns = ['shotgun', 'uzi', 'mounted', 'tankShell', 'rocket', 'mechMissile'];
    if (guns.includes(ev.weapon) || ev.weapon === 'bazooka' || ev.weapon === 'homing') {
      // clarão de boca + fumaça + cápsula ejetada (hitscan)
      const m = this.muzzles.find((z) => !z.alive) || this.muzzles[0];
      m.alive = true; m.x = mx; m.y = my; m.angle = ang; m.life = 0.11; m.max = 0.11;
      m.big = ev.weapon === 'bazooka' || ev.weapon === 'tankShell';
      this._burst(mx, my, 5, { colors: ['rgba(235,235,235,.55)'], a0: ang, spread: 0.7,
        sp0: 60, sp1: 130, life0: 0.5, life1: 0.5, size0: 4.6, size1: 6, grav: -50, drag: 2, shape: 1 });
      if (guns.includes(ev.weapon) && ev.vehicle == null)
        this._spawn(mx - Math.cos(ang) * 14, my - Math.sin(ang) * 14 - 4,
                    -Math.cos(ang) * 60 + (Math.random() - 0.5) * 60, -190 - Math.random() * 80,
                    0.85, 3.4, '#ffd54f', 780, 0.1, 4); // cápsula
      if (ev.weapon === 'bazooka' || ev.weapon === 'homing') // sopro traseiro
        this._burst(mx - Math.cos(ang) * 46, my - Math.sin(ang) * 46, 12,
          { colors: ['rgba(240,240,240,.6)', 'rgba(255,200,130,.55)'], a0: ang + Math.PI, spread: 0.55,
            sp0: 160, sp1: 260, life0: 0.45, life1: 0.4, size0: 6, size1: 9, grav: -30, drag: 2.2, shape: 1 });
    }
  }
  tracerFx(ev) {
    const tr = this.tracers.find((z) => !z.alive) || this.tracers[0];
    tr.alive = true; tr.x1 = ev.x1; tr.y1 = ev.y1; tr.x2 = ev.x2; tr.y2 = ev.y2;
    tr.life = ev.kind === 'uzi' || ev.kind === 'mounted' ? 0.09 : 0.14; tr.max = tr.life;
    tr.kind = ev.kind;
    if (ev.hit === 'ground') // impacto na terra: poeira + faíscas
      this._burst(ev.x2, ev.y2, 7, { colors: ['#c9b18a', '#ffe082', '#8a6d45'],
        a0: Math.atan2(ev.y1 - ev.y2, ev.x1 - ev.x2), spread: 1.5, sp0: 70, sp1: 210,
        life0: 0.3, life1: 0.35, size0: 2.2, size1: 3.4, grav: 640, drag: 0.6, shape: 2 });
    else if (ev.hit === 'vehicle')
      this._burst(ev.x2, ev.y2, 8, { colors: ['#ffe082', '#ffb300', '#ffffff'], sp0: 90, sp1: 240,
        life0: 0.25, life1: 0.3, size0: 2.2, size1: 2.6, grav: 500, drag: 0.8, shape: 3 });
    else if (ev.hit === 'worm')
      this._burst(ev.x2, ev.y2, 5, { colors: ['#ffcc80', '#ffffff'], sp0: 50, sp1: 140,
        life0: 0.3, life1: 0.3, size0: 2.4, size1: 2.8, grav: 420, drag: 0.8, shape: 3 });
  }
  zapFx(x1, y1, x2, y2) {
    const z = this.zaps.find((q) => !q.alive) || this.zaps[0];
    z.alive = true; z.x1 = x1; z.y1 = y1; z.x2 = x2; z.y2 = y2;
    z.life = 0.22; z.max = 0.22; z.seed = Math.random() * 100;
    this._burst(x2, y2, 6, { colors: ['#e0f7fa', '#84ffff', '#ffffff'], sp0: 60, sp1: 170,
      life0: 0.25, life1: 0.3, size0: 2.2, size1: 2.8, grav: 200, drag: 1, shape: 3 });
  }
  meleeFx(ev) {
    const a = this._wormAnim(ev.worm);
    a.swingT = 0; a.recoil = 0.7;
    // arco/borrão do golpe + linhas de impacto
    const sw = this.swings.find((z) => !z.alive) || this.swings[0];
    sw.alive = true; sw.x = ev.x; sw.y = ev.y - 18; sw.angle = ev.angle;
    sw.dir = ev.dir; sw.weapon = ev.weapon; sw.life = 0.3; sw.max = 0.3; sw.hit = ev.hit;
    if (ev.hit) {
      this._burst(ev.tx, ev.ty - 12, 14, { colors: ['#ffffff', '#ffe082', '#ffd54f'],
        a0: ev.angle, spread: 1.7, sp0: 120, sp1: 320, life0: 0.35, life1: 0.4,
        size0: 3, size1: 3.6, grav: 300, drag: 1, shape: 3 });
      this._ring(ev.tx, ev.ty - 12, 6, 260, 0.3, '255,240,180', 4);
      if (ev.weapon === 'bat') { // home run!
        const f = this._floater(ev.tx, ev.ty - 84, 'HOME RUN!', '#ffd54f', 24, 1.5);
        f.pop = 1;
        this.shake = Math.max(this.shake, 7);
      }
    }
  }
  bounceFx(ev) {
    const n = Math.min(10, 3 + (ev.speed || 200) / 60);
    this._burst(ev.x, ev.y, n, { colors: ['rgba(214,196,164,.85)', '#c9b18a'],
      a0: -Math.PI / 2, spread: 2.2, sp0: 36, sp1: 130, life0: 0.32, life1: 0.3,
      size0: 3.2, size1: 4.6, grav: 300, drag: 1.8, shape: 1, jit: 12 });
  }
  placeFx(ev) {
    if (ev.worm != null) { const a = this._wormAnim(ev.worm); a.crouchT = 1; }
    const pl = this.placements.find((z) => !z.alive) || this.placements[0];
    pl.alive = true; pl.x = ev.x; pl.y = ev.y; pl.kind = ev.kind; pl.life = 0.65; pl.max = 0.65;
    this._burst(ev.x, ev.y + 6, 10, { colors: ['rgba(214,196,164,.9)', '#c9b18a'],
      a0: -Math.PI / 2, spread: 2.6, sp0: 44, sp1: 140, life0: 0.4, life1: 0.35,
      size0: 3.4, size1: 5, grav: 420, drag: 1.6, shape: 1, jit: 26 });
    this._ring(ev.x, ev.y + 4, 6, 170, 0.4, '255,235,180', 3.6);
  }
  ropeFx(ev) {
    const h = this.hooks.find((z) => !z.alive) || this.hooks[0];
    h.alive = true; h.worm = ev.worm; h.x1 = ev.x; h.y1 = ev.y; h.x2 = ev.ax; h.y2 = ev.ay;
    h.life = 0.22; h.max = 0.22;
  }
  chuteFx(ev) { const a = this._wormAnim(ev.worm); a.chuteT = 0; }
  jetFx(ev) {
    this._burst(ev.x - 10, ev.y + 16, 14, { colors: ['rgba(240,240,240,.65)', '#ffb300'],
      a0: Math.PI / 2, spread: 0.9, sp0: 90, sp1: 220, life0: 0.5, life1: 0.5,
      size0: 5, size1: 8, grav: -40, drag: 2, shape: 1 });
  }
  teleportFx(ev) {
    const safe = !!ev.safe; // teleporte seguro: verde/dourado + escudo no destino
    for (const [x, y, inward] of [[ev.x1, ev.y1, true], [ev.x2, ev.y2, false]]) {
      const tp = this.teleports.find((z) => !z.alive) || this.teleports[0];
      tp.alive = true; tp.x = x; tp.y = y; tp.life = 0.75; tp.max = 0.75; tp.inward = inward; tp.safe = safe;
      this._burst(x, y - 16, 22, { colors: safe ? ['#c8e6c9', '#69f0ae', '#ffd54f', '#ffffff']
                                                 : ['#d1c4e9', '#9575cd', '#82b1ff', '#ffffff'],
        sp0: inward ? 130 : 30, sp1: inward ? 60 : 170, vy: inward ? 0 : -50,
        life0: 0.55, life1: 0.55, size0: 3, size1: 3.8, grav: -120, drag: 1.8, shape: 3, jit: 30 });
      this._ring(x, y - 16, inward ? 46 : 8, inward ? -150 : 210, 0.5,
                 safe ? '129,199,132' : '179,157,219', 4.4);
    }
    // NENHUMA cratera: teleporte não escava (nem na sim, nem aqui)
  }
  planeFx(ev) {
    const pl = this.planes.find((z) => !z.alive) || this.planes[0];
    pl.alive = true; pl.kind = ev.kind; pl.dir = ev.dir || 1;
    pl.x = ev.x - pl.dir * 760; pl.y = 52; pl.tx = ev.x; pl.vx = pl.dir * 640;
    pl.life = 2.6;
  }
  drillFx(ev) { // búnquer perfurando: detritos + tremida
    this._burst(ev.x, ev.y, 7, { colors: ['#8a6d45', '#6d5b3a', '#c9b18a', '#ffb300'],
      a0: -Math.PI / 2, spread: 1.8, sp0: 130, sp1: 330, life0: 0.5, life1: 0.55,
      size0: 2.8, size1: 4.6, grav: 820, drag: 0.3, shape: 2, jit: 16 });
    this.shake = Math.max(this.shake, 5.5);
  }
  vehicleFx(ev) {
    const va = this._vehAnim(ev.vehicle);
    va.hatch = 1;
    this._burst(ev.x, ev.y + 14, 14, { colors: ['rgba(214,196,164,.9)', '#c9b18a'],
      a0: -Math.PI / 2, spread: 2.8, sp0: 50, sp1: 170, life0: 0.45, life1: 0.4,
      size0: 3.6, size1: 5.4, grav: 380, drag: 1.7, shape: 1, jit: 60 });
    if (ev.action === 'steal')
      this._burst(ev.x, ev.y - 52, 12, { colors: ['#ffe082', '#ffd54f', '#ffffff'],
        sp0: 60, sp1: 160, vy: -60, life0: 0.5, life1: 0.45, size0: 3.2, size1: 3.6,
        grav: 260, drag: 1, shape: 3, jit: 30 });
    if (ev.action === 'boost') this.shake = Math.max(this.shake, 4);
  }
  vehhitFx(ev) {
    this._burst(ev.x, ev.y - 16, 10, { colors: ['#ffe082', '#ffb300', '#ffffff', '#90a4ae'],
      sp0: 90, sp1: 280, vy: -50, life0: 0.3, life1: 0.35, size0: 2.4, size1: 3.2,
      grav: 560, drag: 0.7, shape: 3, jit: 44 });
  }
  vehdeathFx(ev) {
    this._burst(ev.x, ev.y - 18, 26, { colors: ['#fff59d', '#ffb300', '#f4511e', '#37474f'],
      sp0: 90, sp1: 380, vy: -130, life0: 0.6, life1: 0.8, size0: 4, size1: 9,
      grav: 640, drag: 1.1, shape: 2, jit: 60 });
    this._ring(ev.x, ev.y - 16, 14, 430, 0.42, '255,205,120', 6);
    this.shake = Math.max(this.shake, 11);
  }
  buildingFx(ev) {
    this._burst(ev.x, ev.y + 12, 12, { colors: ['rgba(230,214,180,.9)', '#c9b18a'],
      a0: -Math.PI / 2, spread: 2.6, sp0: 44, sp1: 150, life0: 0.45, life1: 0.4,
      size0: 3.4, size1: 5.4, grav: 360, drag: 1.7, shape: 1, jit: 30 });
    this._ring(ev.x, ev.y - 8, 8, 190, 0.45, '255,224,160', 3.6);
  }
  craftFx(ev) {
    const c = this.crafts.find((z) => !z.alive) || this.crafts[0];
    c.alive = true; c.x = ev.x; c.y = ev.y; c.weapon = ev.weapon;
    c.life = 1.5; c.max = 1.5; c.done = false;
  }
  craftedFx(ev, label) {
    const c = this.crafts.find((z) => !z.alive) || this.crafts[0];
    c.alive = true; c.x = ev.x; c.y = ev.y; c.weapon = ev.weapon;
    c.life = 1.3; c.max = 1.3; c.done = true;
    this._burst(ev.x, ev.y - 34, 16, { colors: ['#ffe082', '#aeea00', '#ffffff'],
      sp0: 50, sp1: 150, vy: -70, life0: 0.6, life1: 0.5, size0: 3, size1: 3.6,
      grav: -80, drag: 1.4, shape: 3, jit: 24 });
    if (label) { const f = this._floater(ev.x, ev.y - 92, label, '#aeea00', 19, 1.6); f.pop = 1; }
  }
  lockFx(ev) { this._ring(ev.x, ev.y, 44, -120, 0.5, '255,82,82', 4); }
  crateLandFx(ev) {
    this.crateSquash.set(Math.round(ev.x) + ':' + Math.round(ev.y), 1);
    this._burst(ev.x, ev.y + 12, 10, { colors: ['rgba(214,196,164,.9)', '#c9b18a'],
      a0: -Math.PI / 2, spread: 2.7, sp0: 44, sp1: 150, life0: 0.4, life1: 0.35,
      size0: 3.4, size1: 5, grav: 420, drag: 1.6, shape: 1, jit: 24 });
  }
  dieFx(x, y, color, cause, facing, team, waterY) {
    // sequência: cai de lado (X nos olhos) → alma/fantasma sobe → túmulo surge
    const gy = cause === 'water' ? null : this.groundBelow(x, y + 4, waterY);
    const d = this.deaths.find((z) => !z.alive) || this.deaths[0];
    d.alive = true; d.x = x; d.y = y; d.color = color; d.cause = cause;
    d.facing = facing || 1; d.team = team || 0; d.life = 3.4; d.max = 3.4;
    d.groundY = gy != null ? gy : y + 15;
    if (cause !== 'water' && cause !== 'abandon')
      this.graves.push({ x, y: d.groundY, color, t0: performance.now() / 1000, rise: 0, delay: 0.95 });
    if (this.graves.length > 20) this.graves.shift();
    if (cause === 'water') this.splashFx(x, waterY != null ? waterY : y, true);
    else this._burst(x, y - 18, 14, { colors: ['rgba(220,240,250,.9)', '#ffffff', '#b3e5fc'],
      sp0: 34, sp1: 120, vy: -110, life0: 0.9, life1: 0.7, size0: 3.6, size1: 5.4,
      grav: -170, drag: 1.1, shape: 1, jit: 22 });
  }

  trailFx(x, y, kind, p) {
    const smoke = (col, size, life) => this._spawn(
      x + (Math.random() - 0.5) * 7, y + (Math.random() - 0.5) * 7,
      (Math.random() - 0.5) * 24, 10 + Math.random() * 22, life || 0.55,
      size || 6, col, -46, 1.7, 1);
    switch (kind) {
      case 'bazooka': case 'homing': case 'tankShell': smoke('rgba(238,238,238,.55)', 6.4); break;
      case 'rocket': case 'mechMissile': case 'rocketsheep': case 'supersheep':
        smoke('rgba(245,245,245,.6)', 6); 
        this._spawn(x, y, (Math.random() - 0.5) * 30, 26, 0.3, 4.4, 'rgba(255,170,60,.85)', 60, 1.4, 0);
        break;
      case 'airstrike': smoke('rgba(240,240,240,.42)', 4.4, 0.42); break;
      case 'bunker': if (p && this.solidAt(x, y)) this.drillFx({ x, y }); else smoke('rgba(240,240,240,.5)', 5); break;
      case 'holy':
        this._spawn(x + (Math.random() - 0.5) * 22, y - 8, (Math.random() - 0.5) * 20, 34,
                    0.7, 3.4, 'rgba(255,240,170,.95)', 30, 1.2, 3);
        break;
      case 'banana': case 'superbanana': case 'bananabit':
        this._spawn(x, y, (Math.random() - 0.5) * 36, 20, 0.42, 3.2, 'rgba(253,216,53,.85)', 160, 1, 2);
        break;
      case 'vase': case 'vasebit': case 'firesheep':
        this._spawn(x + (Math.random() - 0.5) * 12, y + 4, (Math.random() - 0.5) * 34, -34,
                    0.42, 5.2, 'rgba(255,140,0,.85)', -150, 1.1, 0);
        break;
      case 'battery':
        if (Math.random() < 0.55) this.zapFx(x, y, x + (Math.random() - 0.5) * 74, y + (Math.random() - 0.5) * 54);
        break;
      case 'pie':
        this._spawn(x, y + 5, (Math.random() - 0.5) * 26, 44, 0.5, 3.6, 'rgba(255,243,220,.9)', 300, 0.6, 1);
        break;
      case 'poisonsheep': case 'oldlady':
        this._spawn(x + (Math.random() - 0.5) * 18, y + 2, (Math.random() - 0.5) * 22, -26,
                    0.8, 6.4, 'rgba(130,210,70,.45)', -60, 1.3, 1);
        break;
      case 'lacaios':
        this._spawn(x + (Math.random() - 0.5) * 14, y + 6, (Math.random() - 0.5) * 30, 18,
                    0.45, 3.2, 'rgba(179,157,219,.8)', 120, 1.2, 3);
        break;
      case 'turkey':
        if (Math.random() < 0.4)
          this._spawn(x - 12, y + 4, -30 - Math.random() * 40, 26, 0.95, 3.6, 'rgba(215,204,200,.95)', 90, 1.8, 5);
        break;
      case 'drone': break; // vento p/ baixo tratado no desenho (perto do chão)
      case 'sheep': case 'cluster': case 'grenade': break; // poeira nos pés / sem rastro
      default: break;
    }
  }

  // -------------------------------------------------------------- desenho
  draw(view, dt) {
    const ctx = this.ctx, W = this.W, H = this.H, th = this.theme, t = view.t;
    this.frame++;
    // céu
    if (!this.skyGrad) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      const cols = th.sky;
      g.addColorStop(0, cols[0]); g.addColorStop(0.45, cols[1]);
      g.addColorStop(0.78, cols[2]); g.addColorStop(1, cols[3]);
      this.skyGrad = g;
    }
    ctx.fillStyle = this.skyGrad;
    ctx.fillRect(0, 0, W, H);

    const cam = this.cam;
    const bgImg = bgImage(this.map ? this.map.theme : 'tropical');
    if (bgImg) { // fundo pintado com parallax suave (cobre a tela, sem faixas)
      const scale = Math.max(W / bgImg.width, H / bgImg.height) * 1.14;
      const bw = bgImg.width * scale, bh = bgImg.height * scale;
      const ox = (W - bw) / 2 - (cam.x - WORLD_W / 2) * 0.045;
      const oy = (H - bh) / 2 - (cam.y - WORLD_H / 2) * 0.03;
      ctx.drawImage(bgImg, ox, oy, bw, bh);
    }
    // brilho do sol difuso (pôr do sol / neve clara; rural nublado quase sem disco)
    const themeName = this.map ? this.map.theme : 'tropical';
    const sunX = W * 0.72 - cam.x * 0.02, sunY = H * 0.3 - (cam.y - WORLD_H / 2) * 0.03;
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, H * 0.62);
    glow.addColorStop(0, th.sunGlow); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    if (themeName !== 'rural' && !bgImg) {
      ctx.fillStyle = th.sun;
      ctx.globalAlpha = themeName === 'tropical' ? 0.85 : 0.6;
      ctx.beginPath(); ctx.arc(sunX, sunY, H * 0.04, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // camadas de parallax (tile horizontal)
    const layer = (img, factor, alpha) => {
      if (!img) return;
      const scale = (H * 1.08) / img.height;
      const w = img.width * scale;
      let off = (-cam.x * factor) % w; if (off > 0) off -= w;
      const y = H - img.height * scale + (WORLD_H / 2 - cam.y) * factor * 0.55;
      ctx.globalAlpha = alpha;
      for (let x = off; x < W; x += w) ctx.drawImage(img, x, y, w, img.height * scale);
      ctx.globalAlpha = 1;
    };
    if (!bgImg) { layer(this.far, 0.1, 0.9); layer(this.mid, 0.26, 0.94); }

    // bandas de nuvem à deriva (horizontais, como no vídeo)
    for (let i = 0; i < (bgImg ? 0 : 5); i++) {
      const speed = 3 + i * 1.4;
      const cx = ((hash2(i, 77) * (W + 640) + t * speed - cam.x * 0.14) % (W + 640)) - 320;
      const cy = 20 + hash2(i, 78) * H * 0.42 - (cam.y - WORLD_H / 2) * 0.05;
      const w = 130 + hash2(i, 79) * 210;
      ctx.fillStyle = i % 2 ? th.cloud : th.cloudDark;
      for (let k = 0; k < 4; k++) {
        ctx.globalAlpha = 0.15;
        ctx.beginPath();
        ctx.ellipse(cx + (k - 1.5) * w * 0.2, cy + k * 3, w * (1 - k * 0.15), w * 0.07 * (1 - k * 0.13), 0, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // mundo
    ctx.save();
    let shX = 0, shY = 0;
    if (this.shake > 0.15) {
      shX = (Math.random() - 0.5) * 2 * this.shake;
      shY = (Math.random() - 0.5) * 2 * this.shake;
      this.shake *= Math.exp(-dt * 7);
    } else this.shake = 0;
    ctx.translate(W / 2 + shX, H / 2 + shY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    const viewL = cam.x - W / 2 / cam.zoom - 90, viewR = cam.x + W / 2 / cam.zoom + 90;
    const viewT = cam.y - H / 2 / cam.zoom - 90, viewB = cam.y + H / 2 / cam.zoom + 90;
    const vis = (x, y, m) => x > viewL - (m || 0) && x < viewR + (m || 0) && y > viewT - (m || 0) && y < viewB + (m || 0);

    // terreno (offscreen)
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrain, 0, 0, WORLD_W, WORLD_H);
    // interior escuro das cavernas sobre o terreno (só a região visível)
    if (this.caveCanvas) {
      const cx0 = Math.max(0, viewL), cy0 = Math.max(0, viewT);
      const cx1 = Math.min(WORLD_W, viewR), cy1 = Math.min(WORLD_H, viewB);
      if (cx1 > cx0 && cy1 > cy0)
        ctx.drawImage(this.caveCanvas, cx0 * TS, cy0 * TS, (cx1 - cx0) * TS, (cy1 - cy0) * TS,
                      cx0, cy0, cx1 - cx0, cy1 - cy0);
    }

    const map = this.map;
    const buildings = (map && map.buildings) || [];
    // interior das construções
    for (const b of buildings) if (vis(b.x + b.w / 2, b.y + b.h / 2, b.w)) drawBuilding(ctx, b, th, false, false, t);
    // decorações (somem se o chão embaixo foi destruído)
    const decor = (map && map.decor) || [];
    for (const d of decor) {
      if (!vis(d.x, d.y, 130)) continue;
      if (this.mask && !this.solidAt(d.x, d.y + 8) && !this.solidAt(d.x, d.y + 22)) continue;
      drawDecor(ctx, d, th, t);
    }
    // avião do ataque aéreo atravessando o céu (atrás das entidades)
    for (const pl of this.planes) {
      if (!pl.alive) continue;
      pl.life -= dt; pl.x += pl.vx * dt;
      if (pl.life <= 0 || Math.abs(pl.x - pl.tx) > 980) { pl.alive = false; continue; }
      if (vis(pl.x, pl.y, 260)) {
        this.drawShadow(ctx, pl.x, pl.y + 16, 46, view.waterY, 0.55);
        drawPlane(ctx, pl.x, pl.y, pl.dir, t, pl.kind);
      }
    }

    // sombras projetadas no terreno (antes das entidades)
    for (const gd of view.girders) if (vis(gd.x, gd.y, 90)) this.drawShadow(ctx, gd.x, gd.y + 6, 62, view.waterY);
    for (const m of (map && map.mounted) || []) if (vis(m.x, m.y, 60)) this.drawShadow(ctx, m.x, m.y - 4, 20, view.waterY);
    for (const c of view.crates) if (vis(c.x, c.y, 60)) this.drawShadow(ctx, c.x, c.y + 12, 17, view.waterY);
    for (const m of view.mines) if (vis(m.x, m.y, 40)) this.drawShadow(ctx, m.x, m.y + 4, 13, view.waterY);
    for (const tu of view.turrets) if (vis(tu.x, tu.y, 70)) this.drawShadow(ctx, tu.x, tu.y + 12, 21, view.waterY);
    for (const v of view.vehicles) if (vis(v.x, v.y, 140))
      this.drawShadow(ctx, v.x, v.y + (v.kind === 'mech' ? 34 : 16), v.kind === 'mech' ? 34 : 54, view.waterY);
    for (const w of view.worms)
      if (w.alive && !(w.flags & 2) && vis(w.x, w.y, 80)) this.drawShadow(ctx, w.x, w.y + 13, 17, view.waterY);
    for (const p of view.projs) if (vis(p.x, p.y, 90))
      this.drawShadow(ctx, p.x, p.y + 8, p.kind === 'drone' ? 20 : 13, view.waterY);

    // túmulos surgindo do chão
    for (const g of this.graves) {
      if (g.delay > 0) { g.delay -= dt; continue; }
      g.rise = Math.min(1, (g.rise == null ? 1 : g.rise) + dt * 1.5);
      if (vis(g.x, g.y, 50)) drawGrave(ctx, g.x, g.y, g.color, 1, g.rise);
    }
    for (const gd of view.girders) if (vis(gd.x, gd.y, 90)) drawGirder(ctx, gd.x, gd.y, gd.angle);
    // prévia fantasma (viga no ângulo da mira / fantasma do teleporte)
    if (view.preview) {
      const pv = view.preview;
      if (pv.kind === 'girder') drawGirder(ctx, pv.x, pv.y, pv.angle || 0, true, t);
      else if (pv.kind === 'teleport' || pv.kind === 'safeteleport') {
        const safe = pv.kind === 'safeteleport';
        ctx.save(); ctx.globalAlpha = 0.45 + Math.sin(t * 6) * 0.14;
        drawWorm(ctx, { x: pv.x, y: pv.y + 15, facing: pv.facing || 1, team: pv.team || 0,
                        color: pv.color, t, seed: 99, vx: 0, vy: 0, ghost: true });
        ctx.restore();
        this._ringPreview = true;
        ctx.strokeStyle = safe ? 'rgba(129,199,132,.9)' : 'rgba(179,157,219,.8)'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.ellipse(pv.x, pv.y + 16, 22, 7, 0, 0, 6.2832); ctx.stroke();
        if (safe) { // escudinho pulsante sobre o fantasma: pouso seguro
          const bob = Math.sin(t * 5) * 3;
          ctx.save(); ctx.translate(pv.x + 20, pv.y - 34 + bob);
          ctx.fillStyle = '#ffd54f';
          ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8.6, -7.6); ctx.lineTo(8.6, 1);
          ctx.quadraticCurveTo(8.6, 7.6, 0, 12); ctx.quadraticCurveTo(-8.6, 7.6, -8.6, 1);
          ctx.lineTo(-8.6, -7.6); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#8d6e00'; ctx.lineWidth = 1.8; ctx.stroke();
          ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(-4.2, -0.4); ctx.lineTo(-1.4, 2.8); ctx.lineTo(4.8, -4.6); ctx.stroke();
          ctx.restore();
        }
      }
    }
    for (const fr of view.fires || []) {
      if (!vis(fr.x, fr.y, 90)) continue;
      for (let i = 0; i < 5; i++) {
        const fx = fr.x - fr.r + (i / 4) * fr.r * 2 + Math.sin(t * 7 + i * 2.4 + fr.x) * 3;
        const fh = 24 + Math.sin(t * 15 + i * 1.9 + fr.x * 0.1) * 9 + (i === 2 ? 13 : 0);
        const fg = ctx.createLinearGradient(0, fr.y, 0, fr.y - fh);
        fg.addColorStop(0, 'rgba(255,150,0,.94)');
        fg.addColorStop(0.55, 'rgba(244,81,30,.78)');
        fg.addColorStop(1, 'rgba(200,30,10,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(fx - 9.5, fr.y + 2);
        ctx.quadraticCurveTo(fx + Math.sin(t * 11 + i) * 5.4, fr.y - fh * 0.6, fx + Math.sin(t * 9 + i * 2) * 3, fr.y - fh);
        ctx.quadraticCurveTo(fx + 8.5, fr.y - fh * 0.45, fx + 9.5, fr.y + 2);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,213,79,.5)';
      ctx.beginPath(); ctx.ellipse(fr.x, fr.y + 2, fr.r * 0.9, 5, 0, 0, 6.2832); ctx.fill();
      if ((this.frame & 3) === 0) // brasas subindo
        this._spawn(fr.x + (Math.random() - 0.5) * fr.r * 1.6, fr.y - 8,
                    (Math.random() - 0.5) * 36, -70 - Math.random() * 70,
                    0.8, 2.6, 'rgba(255,180,60,.9)', -90, 1.2, 3);
    }
    const activeW = view.worms.find((w) => w.active) || null;
    for (const m of (map && map.mounted) || []) {
      if (!vis(m.x, m.y, 70)) continue;
      const manned = view.manning && activeW && Math.hypot(activeW.x - m.x, activeW.y - m.y) < 110;
      const ma = manned && view.aimAngle != null ? view.aimAngle : null;
      const rec = manned ? this._wormAnim(activeW.id).recoil : 0;
      drawMounted(ctx, m.x, m.y, t, ma, { recoil: rec, flash: rec > 0.55 ? rec : 0 });
    }
    for (const c of view.crates) {
      if (!vis(c.x, c.y, 70)) continue;
      const key = Math.round(c.x) + ':' + Math.round(c.y);
      let squash = this.crateSquash.get(key) || 0;
      if (squash > 0) { squash = Math.max(0, squash - dt * 3.4); this.crateSquash.set(key, squash); }
      const falling = !c.landed;
      drawCrate(ctx, c.kind, c.x, c.y, t, {
        falling, sway: falling ? Math.sin(t * 2.1 + c.id) * 0.13 : 0,
        open: falling ? Math.min(1, Math.abs(c.vy || 0) / 90 + 0.35) : 1,
        squash: squash * Math.sin(Math.min(1, squash) * Math.PI),
      });
    }
    for (const m of view.mines) if (vis(m.x, m.y, 44)) drawMine(ctx, m.x, m.y + 8, m.armed, t, m.trigger);
    for (const tu of view.turrets) {
      if (!vis(tu.x, tu.y, 80)) continue;
      const locked = activeW && activeW.alive && Math.hypot(activeW.x - tu.x, activeW.y - tu.y) < 450;
      drawTurret(ctx, tu.x, tu.y + 14, tu.hp, tu.color, t, tu.aim,
                 { flash: tu.flash ? 1 : 0, recoil: tu.flash ? 1 : 0, locked,
                   mount: tu.mountT != null ? tu.mountT : 1 });
    }

    // veículos: ângulo da encosta/ar, rodas, canhão na mira, dano fumegando
    const wormById = view.wormById;
    for (const v of view.vehicles) {
      if (!vis(v.x, v.y, 150)) continue;
      const va = this._vehAnim(v.id);
      va.wheelRot += (v.vx || 0) * dt / 13 * (v.facing < 0 ? -1 : 1);
      va.recoil = Math.max(0, va.recoil - dt * 5.5);
      va.flash = Math.max(0, va.flash - dt * 9);
      va.hatch = Math.max(0, va.hatch - dt * 1.6);
      const driver = v.driver >= 0 && wormById ? wormById[v.driver] : null;
      const halfH = v.kind === 'mech' ? 39 : v.kind === 'heli' ? 20 : v.kind === 'tank' ? 19 : 17;
      const dmg = v.maxHp ? 1 - Math.max(0, v.hp) / v.maxHp : 0;
      // fumaça/fogo conforme o dano; poeira das rodas/lagartas; vento do heli
      va.smokeAcc += dt * (dmg > 0.72 ? 26 : dmg > 0.45 ? 13 : dmg > 0.22 ? 5 : 0);
      while (va.smokeAcc >= 1) {
        va.smokeAcc -= 1;
        const fire = dmg > 0.72 && Math.random() < 0.45;
        this._spawn(v.x + (Math.random() - 0.5) * 44, v.y - halfH - 8,
                    (Math.random() - 0.5) * 26, -56 - Math.random() * 60,
                    0.9 + Math.random() * 0.7, fire ? 6.4 : 8.6,
                    fire ? 'rgba(255,140,0,.88)' : 'rgba(70,66,62,.55)', -80, 1.2, fire ? 0 : 1);
      }
      if (v.grounded && Math.abs(v.vx || 0) > 70 && (this.frame & 1) === 0)
        this._spawn(v.x - Math.sign(v.vx) * 40, v.y + halfH - 2,
                    -v.vx * 0.32, -26 - Math.random() * 36, 0.55, 6.4,
                    'rgba(214,196,164,.7)', 160, 1.8, 1);
      if (v.kind === 'heli' && v.driver >= 0) {
        const gy = this.groundBelow(v.x, v.y + 22, view.waterY);
        if (gy != null && gy - v.y < 190 && (this.frame & 1) === 0) // downwash
          this._spawn(v.x + (Math.random() - 0.5) * 110, gy - 3,
                      (Math.random() - 0.5) * 260, -14 - Math.random() * 26,
                      0.5, 6.8, 'rgba(220,206,180,.55)', 120, 1.9, 1);
        if (va.prevGrounded && !v.grounded) // decolagem
          this._burst(v.x, v.y + 22, 16, { colors: ['rgba(220,206,180,.8)'],
            a0: Math.PI / 2, spread: 2.6, sp0: 90, sp1: 240, life0: 0.5, life1: 0.4,
            size0: 6, size1: 8, grav: 140, drag: 1.9, shape: 1, jit: 70 });
        if (!va.prevGrounded && v.grounded) // pouso
          this._burst(v.x, v.y + 22, 14, { colors: ['rgba(220,206,180,.85)'],
            a0: -Math.PI / 2, spread: 2.8, sp0: 60, sp1: 190, life0: 0.5, life1: 0.4,
            size0: 6, size1: 8, grav: 260, drag: 1.8, shape: 1, jit: 60 });
      }
      va.prevGrounded = !!v.grounded;
      const aimLocal = driver && driver.active && view.aimAngle != null
        ? (v.facing > 0 ? view.aimAngle : Math.PI - view.aimAngle) : null;
      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle || 0);
      ctx.translate(-v.x, -v.y);
      drawVehicle(ctx, v.kind, v.x, v.y + halfH, v.facing, t, v.hp, v.maxHp,
                  driver ? driver.color : null,
                  { wheelRot: va.wheelRot, aimAngle: aimLocal, recoil: va.recoil,
                    flash: va.flash, damage: dmg, hatch: Math.sin(Math.min(1, va.hatch) * Math.PI),
                    boost: v.kind === 'car' && !v.grounded && Math.abs(v.vx || 0) > 260,
                    speed: v.vx || 0 });
      ctx.restore();
    }

    // corda real: gancho voando, depois linha tensa até a âncora do snapshot
    for (const h of this.hooks) {
      if (!h.alive) continue;
      h.life -= dt;
      if (h.life <= 0) { h.alive = false; continue; }
      const p = 1 - h.life / h.max;
      const hx = h.x1 + (h.x2 - h.x1) * p, hy = h.y1 + (h.y2 - h.y1) * p;
      ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(h.x1, h.y1); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(Math.atan2(h.y2 - h.y1, h.x2 - h.x1));
      ctx.fillStyle = '#90a4ae';
      ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-3, -6); ctx.lineTo(0, 0); ctx.lineTo(-3, 6); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    for (const w of view.worms) {
      if (!w.alive || !(w.flags & 64) || w.ropeX == null) continue;
      const handX = w.x + w.facing * 12, handY = w.y - 6;
      const dist = Math.hypot(w.ropeX - handX, w.ropeY - handY);
      const sag = Math.max(0, 26 - dist * 0.04);
      ctx.strokeStyle = 'rgba(70,48,32,.9)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(handX, handY);
      ctx.quadraticCurveTo((handX + w.ropeX) / 2, (handY + w.ropeY) / 2 + sag, w.ropeX, w.ropeY);
      ctx.stroke();
      ctx.strokeStyle = '#b08968'; ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.moveTo(handX, handY);
      ctx.quadraticCurveTo((handX + w.ropeX) / 2, (handY + w.ropeY) / 2 + sag, w.ropeX, w.ropeY);
      ctx.stroke();
      ctx.save(); ctx.translate(w.ropeX, w.ropeY);
      ctx.fillStyle = '#90a4ae';
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.6;
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 10, Math.sin(a) * 10);
        ctx.lineTo(Math.cos(a + 0.5) * 5, Math.sin(a + 0.5) * 5);
        ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#546e7a'; ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, 6.2832); ctx.fill();
      ctx.restore();
    }

    // escavar: maçarico + terra voando + tremida leve
    if (view.dig) {
      const [dx0, dy0, dang] = view.dig;
      const tipX = dx0 + Math.cos(dang) * 34, tipY = dy0 - 6 + Math.sin(dang) * 34;
      this.shake = Math.max(this.shake, 2.2);
      for (let i = 0; i < 3; i++)
        this._spawn(tipX, tipY, -Math.cos(dang) * (90 + Math.random() * 170) + (Math.random() - 0.5) * 90,
                    -Math.sin(dang) * 90 - 60 - Math.random() * 130,
                    0.55 + Math.random() * 0.4, 3 + Math.random() * 3.6,
                    i ? '#8a6d45' : '#ffb300', 780, 0.3, 2);
      this._spawn(tipX, tipY, (Math.random() - 0.5) * 60, -40, 0.4, 7,
                  'rgba(120,100,80,.5)', -60, 1.6, 1);
    }

    // minhocas (y do snapshot = CENTRO; pé = y + 15)
    const celebrate = view.phase === 'over' && view.winnerTeam != null;
    if (celebrate && (this.frame % 9) === 0) // confete do vencedor
      this._spawn(viewL + Math.random() * (viewR - viewL), viewT + 30,
                  (Math.random() - 0.5) * 70, 40 + Math.random() * 60, 1.6, 4.2,
                  ['#ff8a80', '#ffd54f', '#69f0ae', '#82b1ff', '#ea80fc'][(Math.random() * 5) | 0],
                  130, 1.1, 2);
    for (const w of view.worms) {
      const a = this._wormAnim(w.id);
      // transições p/ animação: pouso, paraquedas abrindo, equipar/baixar
      const grounded = w.grounded != null ? w.grounded : Math.abs(w.vy || 0) < 30;
      if (w.alive && grounded && !a.prevGrounded && a.prevVy > 240) {
        a.landT = 1;
        this._burst(w.x, w.y + 14, Math.min(14, 5 + a.prevVy / 70),
          { colors: ['rgba(214,196,164,.9)', '#c9b18a'], a0: -Math.PI / 2, spread: 2.7,
            sp0: 44, sp1: 160, life0: 0.4, life1: 0.35, size0: 3.6, size1: 5.4,
            grav: 420, drag: 1.7, shape: 1, jit: 24 });
      }
      a.prevGrounded = grounded; a.prevVy = w.vy || 0;
      if ((w.flags & 16) && !(a.prevFlags & 16)) a.chuteT = 0;
      a.prevFlags = w.flags;
      a.chuteT = Math.min(1, a.chuteT + dt * 2.6);
      a.landT = Math.max(0, a.landT - dt * 4.6);
      a.jumpT = Math.max(0, a.jumpT - dt * 3.6);
      a.crouchT = Math.max(0, a.crouchT - dt * 2.2);
      a.recoil = Math.max(0, a.recoil - dt * 6);
      a.pump = Math.max(0, a.pump - dt * 2.6);
      a.fireT = Math.max(0, a.fireT - dt);
      if (a.swingT >= 0) { a.swingT += dt * 3.4; if (a.swingT > 1) a.swingT = -1; }
      const weapon = w.active ? (view.activeWeapon || null) : null;
      if (weapon && a.weapon !== weapon) { a.weapon = weapon; a.equipT = 0; }
      if (weapon && !view.weaponLower) a.equipT = Math.min(1, a.equipT + dt * 3.1);
      else a.equipT = Math.max(0, a.equipT - dt * 3.4);
      if (!w.alive || !vis(w.x, w.y, 90)) continue;
      if (w.flags & 2) continue; // dentro de veículo: cabecinha no veículo
      // andar levanta poeira; jetpack solta fumaça; paraquedas risca o vento
      if (grounded && Math.abs(w.vx || 0) > 40) {
        a.walkAcc += dt * Math.abs(w.vx);
        if (a.walkAcc > 46) { a.walkAcc = 0;
          this._spawn(w.x - Math.sign(w.vx) * 12, w.y + 13, -w.vx * 0.24, -22 - Math.random() * 22,
                      0.42, 4.6, 'rgba(214,196,164,.65)', 200, 1.9, 1); }
      }
      if (w.flags & 32)
        this._spawn(w.x - w.facing * 13, w.y + 12, -w.facing * 26 + (Math.random() - 0.5) * 36,
                    120 + Math.random() * 90, 0.55, 6.4, 'rgba(238,238,238,.55)', -30, 1.8, 1);
      if ((w.flags & 1)) { // luz quente da janela da construção atrás dela
        const wg = ctx.createRadialGradient(w.x, w.y - 12, 4, w.x, w.y - 12, 46);
        wg.addColorStop(0, 'rgba(255,214,140,.5)'); wg.addColorStop(1, 'rgba(255,214,140,0)');
        ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(w.x, w.y - 12, 46, 0, 6.2832); ctx.fill();
      }
      let tilt = 0;
      if ((w.flags & 64) && w.ropeX != null)
        tilt = Math.max(-0.62, Math.min(0.62, Math.atan2(w.x - w.ropeX, Math.max(30, w.y - w.ropeY)) * 0.8));
      if (w.flags & 32) tilt += Math.max(-0.34, Math.min(0.34, (w.vx || 0) * 0.00085));
      if (w.flags & 16) tilt += Math.sin(t * 1.9 + w.id) * 0.13;
      drawWorm(ctx, {
        x: w.x, y: w.y + 15, facing: w.facing, team: w.team, color: w.color, t,
        seed: w.id, vx: w.vx, vy: w.vy, hp: w.hp, maxHp: view.maxHp,
        hurt: w.hurt || 0, flags: w.flags,
        aim: w.active && weapon ? (view.aim ? view.aim.angle
              : view.aimAngle != null ? view.aimAngle : (w.facing > 0 ? -0.7 : Math.PI + 0.7)) : null,
        weapon: a.equipT > 0.02 ? (weapon || a.weapon) : null,
        equip: a.equipT, recoil: a.recoil, pump: Math.sin(Math.min(1, a.pump) * Math.PI),
        swing: a.swingT >= 0 ? a.swingT : null,
        crouch: Math.sin(Math.min(1, a.crouchT) * Math.PI),
        landSquash: Math.sin(Math.min(1, a.landT) * Math.PI),
        jumpStretch: Math.sin(Math.min(1, a.jumpT) * Math.PI),
        chuteOpen: a.chuteT, tilt,
        jetFuel: (w.flags & 32) && w.jetT != null ? w.jetT / 6 : null,
        digAngle: view.dig && w.active ? view.dig[2] : null,
        celebrate: celebrate && w.team === view.winnerTeam,
        fuse: null,
      });
      if (w.active && view.phase !== 'over') { // anel pulsante nos PÉS da ativa
        const pulse = 1 + Math.sin(t * 6) * 0.16;
        ctx.strokeStyle = 'rgba(90,40,0,.55)'; ctx.lineWidth = 5.4 / cam.zoom + 1.6;
        ctx.beginPath(); ctx.ellipse(w.x, w.y + 16, 20 * pulse, 7 * pulse, 0, 0, 6.2832); ctx.stroke();
        ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 3.2 / cam.zoom + 1.2;
        ctx.beginPath(); ctx.ellipse(w.x, w.y + 16, 20 * pulse, 7 * pulse, 0, 0, 6.2832); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6 / cam.zoom + 0.6;
        ctx.beginPath(); ctx.ellipse(w.x, w.y + 16, 16.5 * pulse, 5.4 * pulse, 0, 0, 6.2832); ctx.stroke();
      }
    }

    // mortes: cair de lado → alma subindo / afundar com bolhas
    for (const d of this.deaths) {
      if (!d.alive) continue;
      d.life -= dt;
      if (d.life <= 0) { d.alive = false; continue; }
      const age = d.max - d.life;
      if (!vis(d.x, d.y, 130)) continue;
      if (d.cause === 'water') {
        const sink = Math.min(1, age / 1.5);
        ctx.save(); ctx.globalAlpha = 1 - sink * 0.85;
        drawWorm(ctx, { x: d.x + Math.sin(age * 2.4) * 7, y: d.y + 15 + sink * 66,
                        facing: d.facing, team: d.team, color: d.color, t, seed: 7,
                        vx: 0, vy: 60, dead: true, tilt: Math.sin(age * 2) * 0.3 });
        ctx.restore();
        if ((this.frame & 2) === 0) // bolhas subindo
          this._spawn(d.x + (Math.random() - 0.5) * 30, d.y + 26 + sink * 50,
                      (Math.random() - 0.5) * 22, -66 - Math.random() * 60,
                      0.9, 2.6 + Math.random() * 2.6, 'rgba(210,242,255,.9)', -190, 0.7, 6);
      } else if (d.cause !== 'abandon') {
        const fall = Math.min(1, age / 0.42);
        const ease = fall * fall * (3 - 2 * fall);
        if (age < 1.15) { // corpo caindo de lado, X nos olhos
          ctx.save();
          ctx.translate(d.x, d.groundY);
          ctx.rotate(d.facing * ease * 1.42);
          ctx.translate(-d.x, -d.groundY);
          drawWorm(ctx, { x: d.x, y: d.groundY, facing: d.facing, team: d.team,
                          color: d.color, t, seed: 7, vx: 0, vy: 0, dead: true,
                          hurt: 1 - ease * 0.5 });
          ctx.restore();
          if (fall >= 1 && age < 0.55)
            this._burst(d.x + d.facing * 18, d.groundY - 4, 2,
              { colors: ['rgba(214,196,164,.8)'], sp0: 30, sp1: 80, vy: -26,
                life0: 0.4, life1: 0.3, size0: 4.4, size1: 4.4, grav: 300, drag: 1.8, shape: 1 });
        }
        if (age > 0.55) { // alma/fantasma subindo e sumindo
          const rise = Math.min(1, (age - 0.55) / 2.1);
          ctx.save(); ctx.globalAlpha = Math.sin(Math.min(1, rise * 1.15) * Math.PI) * 0.92;
          drawWorm(ctx, { x: d.x + Math.sin(age * 2.6) * 9, y: d.groundY - rise * 118,
                          facing: d.facing, team: d.team, color: d.color, t, seed: 7,
                          vx: 0, vy: -40, ghost: true, dead: true });
          ctx.restore();
          if ((this.frame & 3) === 0)
            this._spawn(d.x + (Math.random() - 0.5) * 26, d.groundY - rise * 100,
                        (Math.random() - 0.5) * 26, -46, 0.8, 3.4,
                        'rgba(200,235,250,.85)', -120, 1.2, 3);
        }
      }
    }

    // fachadas (translúcidas quando ocupadas)
    for (const b of buildings) {
      if (!vis(b.x + b.w / 2, b.y + b.h / 2, b.w)) continue;
      let occupied = false;
      for (const w of view.worms)
        if (w.alive && (w.flags & 1) && w.x > b.x + 12 && w.x < b.x + b.w - 12 && w.y > b.y - 10 && w.y < b.y + b.h + 14) { occupied = true; break; }
      drawBuilding(ctx, b, th, occupied, true, t);
    }

    // projéteis e animais + rastro + contagem do fuse
    for (const p of view.projs) {
      if (!vis(p.x, p.y, 100)) continue;
      if ((this.frame & 1) === 0) this.trailFx(p.x, p.y, p.kind, p);
      const animalKinds = ['sheep', 'supersheep', 'rocketsheep', 'firesheep', 'poisonsheep', 'oldlady', 'turkey', 'drone', 'lacaios'];
      let groundAngle = 0;
      if (animalKinds.includes(p.kind) && p.kind !== 'drone' && p.kind !== 'lacaios') {
        const gl = this.groundBelow(p.x - 18, p.y, view.waterY);
        const gr = this.groundBelow(p.x + 18, p.y, view.waterY);
        if (gl != null && gr != null && Math.min(gl, gr) - p.y < 46)
          groundAngle = Math.max(-0.55, Math.min(0.55, Math.atan2(gr - gl, 36)));
        // poeira nas patas dos terrestres
        if ((p.kind === 'sheep' || p.kind === 'firesheep' || p.kind === 'poisonsheep' || p.kind === 'oldlady') &&
            Math.abs(p.vx || 0) > 20 && (this.frame % 5) === 0) {
          const gy = this.groundBelow(p.x, p.y + 6, view.waterY);
          if (gy != null && gy - p.y < 34)
            this._spawn(p.x - Math.sign(p.vx) * 14, gy - 2, -p.vx * 0.3, -20 - Math.random() * 24,
                        0.45, 4.8, 'rgba(214,196,164,.7)', 220, 1.9, 1);
        }
        if (p.kind === 'drone') { // vento do drone perto do chão
          const gy = this.groundBelow(p.x, p.y + 10, view.waterY);
          if (gy != null && gy - p.y < 150 && (this.frame & 1) === 0)
            this._spawn(p.x + (Math.random() - 0.5) * 70, gy - 3,
                        (Math.random() - 0.5) * 230, -12 - Math.random() * 22,
                        0.45, 5.6, 'rgba(220,206,180,.5)', 120, 1.9, 1);
        }
      }
      drawProj(ctx, p.kind, p.x, p.y, p.angle, t, p.vx, p.vy,
               { fuse: p.fuse, groundAngle });
      // contagem visual do temporizador: número + piscar acelerando
      if (p.kind !== 'lacaios' && p.fuse != null && p.fuse >= 0 && p.fuse <= 5.05) { // lacaios: sem número, só o brilho de pânico
        const secs = Math.ceil(p.fuse);
        const blinkRate = p.fuse < 1 ? 16 : p.fuse < 2 ? 9 : 4.5;
        const on = Math.sin(t * blinkRate) > -0.25;
        const pop = 1 + Math.max(0, 1 - (p.fuse % 1)) * 0.28;
        ctx.save();
        ctx.translate(p.x, p.y - 34);
        ctx.scale(pop, pop);
        ctx.globalAlpha = on ? 1 : 0.35;
        ctx.fillStyle = p.fuse < 1.05 ? 'rgba(198,40,40,.92)' : 'rgba(20,44,54,.82)';
        ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(0, 0, 12.5, -Math.PI / 2, -Math.PI / 2 + (p.fuse % 1) * 6.2832); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '900 16px system-ui,"Segoe UI",Roboto,sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(secs), 0, 1);
        ctx.restore();
      }
    }

    // traçantes hitscan (boca → impacto)
    for (const tr of this.tracers) {
      if (!tr.alive) continue;
      tr.life -= dt;
      if (tr.life <= 0) { tr.alive = false; continue; }
      const a = tr.life / tr.max;
      ctx.strokeStyle = `rgba(255,190,70,${0.5 * a})`; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
      ctx.strokeStyle = `rgba(255,250,220,${0.95 * a})`; ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
      ctx.fillStyle = `rgba(255,224,130,${a})`;
      ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 4.6 * a + 1.6, 0, 6.2832); ctx.fill();
    }
    // arcos elétricos (bateria/drone)
    for (const z of this.zaps) {
      if (!z.alive) continue;
      z.life -= dt;
      if (z.life <= 0) { z.alive = false; continue; }
      const a = z.life / z.max;
      const segs = 7;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const [width, col] of [[4.6, `rgba(110,210,255,${0.55 * a})`], [1.9, `rgba(240,253,255,${0.98 * a})`]]) {
        ctx.strokeStyle = col; ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(z.x1, z.y1);
        for (let i = 1; i < segs; i++) {
          const tt = i / segs;
          const jx = Math.sin(z.seed + i * 12.9 + t * 90) * 15 * Math.sin(tt * Math.PI);
          const jy = Math.cos(z.seed + i * 7.7 + t * 80) * 15 * Math.sin(tt * Math.PI);
          ctx.lineTo(z.x1 + (z.x2 - z.x1) * tt + jx, z.y1 + (z.y2 - z.y1) * tt + jy);
        }
        ctx.lineTo(z.x2, z.y2); ctx.stroke();
      }
    }
    // clarões de boca
    for (const m of this.muzzles) {
      if (!m.alive) continue;
      m.life -= dt;
      if (m.life <= 0) { m.alive = false; continue; }
      const p = 1 - m.life / m.max;
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.angle);
      const fl = (m.big ? 44 : 30) * (0.55 + p * 0.8);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, fl);
      g.addColorStop(0, 'rgba(255,252,225,.98)'); g.addColorStop(0.4, 'rgba(255,190,70,.92)');
      g.addColorStop(1, 'rgba(244,81,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -6); ctx.lineTo(fl, 0); ctx.lineTo(0, 6);
      ctx.lineTo(fl * 0.42, 11); ctx.lineTo(fl * 0.2, 3); ctx.lineTo(fl * 0.34, -11);
      ctx.lineTo(fl * 0.12, -3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // bola de fogo da explosão + pilar da santa granada
    for (const b of this.blasts) {
      if (!b.alive) continue;
      b.life -= dt;
      if (b.life <= 0) { b.alive = false; continue; }
      const p = 1 - b.life / b.max;
      const r = b.r * (0.35 + p * 0.95);
      const g = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, r);
      const holy = b.kind === 'holy';
      g.addColorStop(0, holy ? 'rgba(255,253,240,.98)' : 'rgba(255,250,215,.97)');
      g.addColorStop(0.38, holy ? 'rgba(255,236,160,.92)' : 'rgba(255,190,70,.92)');
      g.addColorStop(0.72, b.kind === 'pie' ? 'rgba(255,224,178,.75)'
        : b.kind === 'poisonsheep' || b.kind === 'oldlady' ? 'rgba(140,220,80,.8)'
        : 'rgba(244,100,30,.78)');
      g.addColorStop(1, 'rgba(200,50,16,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 6.2832); ctx.fill();
    }
    for (const pil of this.pillars) {
      if (!pil.alive) continue;
      pil.life -= dt;
      if (pil.life <= 0) { pil.alive = false; continue; }
      const a = Math.sin(Math.min(1, (1 - pil.life / pil.max) * 1.2) * Math.PI);
      const g = ctx.createLinearGradient(0, pil.y - 460, 0, pil.y);
      g.addColorStop(0, 'rgba(255,246,200,0)');
      g.addColorStop(0.55, `rgba(255,240,180,${0.34 * a})`);
      g.addColorStop(1, `rgba(255,224,140,${0.6 * a})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(pil.x - 26, pil.y); ctx.lineTo(pil.x - 52, pil.y - 460);
      ctx.lineTo(pil.x + 52, pil.y - 460); ctx.lineTo(pil.x + 26, pil.y);
      ctx.closePath(); ctx.fill();
    }
    // arco/borrão do golpe melee
    for (const sw of this.swings) {
      if (!sw.alive) continue;
      sw.life -= dt;
      if (sw.life <= 0) { sw.alive = false; continue; }
      const p = 1 - sw.life / sw.max;
      const base = sw.dir > 0 ? sw.angle : sw.angle;
      const a0 = base - 1.75 + p * 2.9, a1 = a0 + 1.15;
      ctx.save(); ctx.translate(sw.x, sw.y);
      const g = ctx.createRadialGradient(0, 0, 18, 0, 0, 74);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.72, `rgba(255,244,200,${0.5 * (1 - p)})`);
      g.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a0) * 20, Math.sin(a0) * 20);
      ctx.arc(0, 0, 74, a0, a1);
      ctx.lineTo(Math.cos(a1) * 20, Math.sin(a1) * 20);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.85 * (1 - p)})`; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 68, a0 + 0.2, a1); ctx.stroke();
      ctx.restore();
    }
    // teleporte: anéis desmaterializando/rematerializando (sem cratera)
    for (const tp of this.teleports) {
      if (!tp.alive) continue;
      tp.life -= dt;
      if (tp.life <= 0) { tp.alive = false; continue; }
      const p = 1 - tp.life / tp.max;
      ctx.save(); ctx.translate(tp.x, tp.y - 16);
      for (let i = 0; i < 3; i++) {
        const rp = (p * 1.4 + i / 3) % 1;
        ctx.strokeStyle = tp.safe ? `rgba(129,199,132,${(1 - rp) * 0.9})`
                                   : `rgba(179,157,219,${(1 - rp) * 0.85})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 26 - rp * 62, 24 * (tp.inward ? 1 - rp * 0.55 : 0.45 + rp * 0.55),
                    7.5 * (tp.inward ? 1 - rp * 0.55 : 0.45 + rp * 0.55), 0, 0, 6.2832);
        ctx.stroke();
      }
      if (tp.safe && !tp.inward) { // escudo de pouso seguro surgindo no destino
        const sa = Math.sin(Math.min(1, p * 1.25) * Math.PI);
        ctx.save(); ctx.translate(24, -44 - p * 8); ctx.globalAlpha = sa;
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(9.4, -8.4); ctx.lineTo(9.4, 1);
        ctx.quadraticCurveTo(9.4, 8.4, 0, 13); ctx.quadraticCurveTo(-9.4, 8.4, -9.4, 1);
        ctx.lineTo(-9.4, -8.4); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#8d6e00'; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-4.6, -0.4); ctx.lineTo(-1.6, 3); ctx.lineTo(5.2, -5); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    // colocação de item: feixe de luz + anel de encaixe
    for (const pl of this.placements) {
      if (!pl.alive) continue;
      pl.life -= dt;
      if (pl.life <= 0) { pl.alive = false; continue; }
      const p = 1 - pl.life / pl.max;
      ctx.fillStyle = `rgba(255,235,170,${0.3 * (1 - p)})`;
      ctx.beginPath();
      ctx.moveTo(pl.x - 13, pl.y + 8); ctx.lineTo(pl.x - 6, pl.y - 74);
      ctx.lineTo(pl.x + 6, pl.y - 74); ctx.lineTo(pl.x + 13, pl.y + 8);
      ctx.closePath(); ctx.fill();
    }
    // crafting: progresso com engrenagem / ícone subindo quando pronto
    for (const c of this.crafts) {
      if (!c.alive) continue;
      c.life -= dt;
      if (c.life <= 0) { c.alive = false; continue; }
      const p = 1 - c.life / c.max;
      const cy = c.y - 66 - (c.done ? p * 34 : Math.sin(p * Math.PI) * 8);
      ctx.save(); ctx.translate(c.x, cy);
      ctx.globalAlpha = c.done ? Math.sin(Math.min(1, p * 1.15) * Math.PI) : 1;
      ctx.fillStyle = 'rgba(16,44,54,.78)';
      ctx.beginPath(); ctx.arc(0, 0, 21, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = c.done ? '#aeea00' : '#ffd54f'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 21, -Math.PI / 2, -Math.PI / 2 + (c.done ? 1 : p) * 6.2832); ctx.stroke();
      drawIcon(ctx, c.weapon, 0, 0, 30);
      if (!c.done) { // engrenagem girando ao lado
        ctx.save(); ctx.translate(20, -16); ctx.rotate(t * 5);
        ctx.fillStyle = '#ffd54f';
        for (let i = 0; i < 8; i++) { ctx.save(); ctx.rotate(i * 0.785); ctx.fillRect(-2, -9.4, 4, 5); ctx.restore(); }
        ctx.beginPath(); ctx.arc(0, 0, 6.4, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#37474f'; ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, 6.2832); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // água ondulada
    const waterY = view.waterY != null ? view.waterY : (map ? map.waterY : WORLD_H - 70);
    if (waterY < viewB + 40) {
      const wg = ctx.createLinearGradient(0, waterY, 0, Math.min(WORLD_H + 200, waterY + 320));
      wg.addColorStop(0, th.water[0]); wg.addColorStop(1, th.water[1]);
      ctx.fillStyle = wg;
      ctx.beginPath();
      const step = 34;
      ctx.moveTo(viewL - step, WORLD_H + 240);
      for (let x = viewL - step; x <= viewR + step; x += step) {
        const y = waterY + Math.sin(x * 0.016 + t * 2.1) * 4.4 + Math.sin(x * 0.041 - t * 3.2) * 2.2;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(viewR + step, WORLD_H + 240);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = th.foam; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = viewL - step; x <= viewR + step; x += step) {
        const y = waterY + Math.sin(x * 0.016 + t * 2.1) * 4.4 + Math.sin(x * 0.041 - t * 3.2) * 2.2;
        if (x === viewL - step) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // brilhos na superfície
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2.4;
      const bucket = (t * 2) | 0;
      for (let i = 0; i < 26; i++) {
        const x = viewL + hash2(i, bucket) * (viewR - viewL);
        const y = waterY + 12 + hash2(i, bucket + 40) * 60;
        if (y > WORLD_H + 120) continue;
        const len = 14 + hash2(i, 9) * 30;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
      }
    }

    // partículas
    for (const p of this.particles) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; continue; }
      p.vy += p.grav * dt;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      const a = Math.min(1, p.life / (p.max * 0.55));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.shape === 1) { // fumaça cresce
        const s = p.size * (1.7 - a * 0.7);
        ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.2832); ctx.fill();
      } else if (p.shape === 2) { // detrito quadrado girando
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.x * 0.05 + p.y * 0.03);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.72); ctx.restore();
      } else if (p.shape === 4) { // cápsula ejetada
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot += p.vr * dt);
        ctx.fillRect(-4.4, -1.7, 8.8, 3.4);
        ctx.fillStyle = 'rgba(160,110,30,.9)'; ctx.fillRect(2.6, -1.7, 1.8, 3.4);
        ctx.restore();
      } else if (p.shape === 5) { // pena caindo balançando
        ctx.save(); ctx.translate(p.x + Math.sin(t * 5 + p.rot) * 4, p.y);
        ctx.rotate(Math.sin(t * 4.4 + p.rot) * 0.95);
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.62, p.size * 1.5, 0, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = 'rgba(150,130,110,.65)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(0, -p.size * 1.5); ctx.lineTo(0, p.size * 1.5); ctx.stroke();
        ctx.restore();
      } else if (p.shape === 6) { // bolha/gota com brilho
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + a * 0.4), 0, 6.2832); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath(); ctx.arc(p.x - p.size * 0.3, p.y - p.size * 0.34, p.size * 0.3, 0, 6.2832); ctx.fill();
      } else if (p.shape === 3) { // faísca/estrela
        const s = p.size * a;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - s * 1.8); ctx.lineTo(p.x + s * 0.5, p.y - s * 0.5);
        ctx.lineTo(p.x + s * 1.8, p.y); ctx.lineTo(p.x + s * 0.5, p.y + s * 0.5);
        ctx.lineTo(p.x, p.y + s * 1.8); ctx.lineTo(p.x - s * 0.5, p.y + s * 0.5);
        ctx.lineTo(p.x - s * 1.8, p.y); ctx.lineTo(p.x - s * 0.5, p.y - s * 0.5);
        ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.55 + a * 0.45), 0, 6.2832); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // anéis de choque
    for (const rg of this.rings) {
      if (!rg.alive) continue;
      rg.life -= dt;
      if (rg.life <= 0) { rg.alive = false; continue; }
      rg.r += rg.vr * dt;
      ctx.strokeStyle = `rgba(${rg.color},${Math.min(0.85, rg.life * 2.6)})`;
      ctx.lineWidth = (rg.width || 5) * (rg.life / (rg.max || rg.life)) + 1.2;
      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r, 0, 6.2832); ctx.stroke();
    }

    // mira (arrastar da minhoca): seta + barra de força
    if (view.aim) {
      const { x, y, angle, power } = view.aim;
      const len = 46 + power * 118;
      const ex = x + Math.cos(angle) * len, ey = y - 20 + Math.sin(angle) * len;
      ctx.strokeStyle = 'rgba(20,40,50,.55)'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + Math.cos(angle) * 24, y - 20 + Math.sin(angle) * 24); ctx.lineTo(ex, ey); ctx.stroke();
      const grad = ctx.createLinearGradient(x, y - 20, ex, ey);
      grad.addColorStop(0, '#aeea00'); grad.addColorStop(0.6, '#ffd54f'); grad.addColorStop(1, '#ff5252');
      ctx.strokeStyle = grad; ctx.lineWidth = 5.4;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(angle) * 24, y - 20 + Math.sin(angle) * 24); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(angle);
      ctx.fillStyle = '#ff5252';
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-4, -9.5); ctx.lineTo(-4, 9.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(20,40,50,.6)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
      // arco de força ao redor da minhoca
      ctx.strokeStyle = 'rgba(10,30,38,.55)'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(x, y - 18, 34, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
      ctx.strokeStyle = power > 0.82 ? '#ff5252' : power > 0.5 ? '#ffb300' : '#aeea00';
      ctx.beginPath(); ctx.arc(x, y - 18, 34, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * power)); ctx.stroke();
    }

    // marcador de alvo (ataque aéreo/teleporte/etc.)
    if (view.target) {
      const { x, y } = view.target;
      const pulse = 1 + Math.sin(t * 7) * 0.16;
      ctx.strokeStyle = 'rgba(255,82,82,.95)'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.arc(x, y, 24 * pulse, 0, 6.2832); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 36 * pulse, y); ctx.lineTo(x - 13, y);
      ctx.moveTo(x + 13, y); ctx.lineTo(x + 36 * pulse, y);
      ctx.moveTo(x, y - 36 * pulse); ctx.lineTo(x, y - 13);
      ctx.moveTo(x, y + 13); ctx.lineTo(x, y + 36 * pulse);
      ctx.stroke();
      ctx.fillStyle = '#ff5252';
      ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 6.2832); ctx.fill();
      if (view.targetGuide) { // linha guia vertical (vem do céu)
        ctx.strokeStyle = 'rgba(255,82,82,.4)'; ctx.lineWidth = 2.4;
        ctx.setLineDash([10, 9]);
        ctx.beginPath(); ctx.moveTo(x, Math.max(viewT, y - 560)); ctx.lineTo(x, y - 30); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // plaquinhas de nome/vida translúcidas sobre as minhocas (como no vídeo)
    const fontPx = Math.max(11, Math.min(21, 12.5 / cam.zoom));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const w of view.worms) {
      if (!w.alive || !vis(w.x, w.y, 90)) continue;
      const bobA = w.active ? Math.abs(Math.sin(t * 6)) * 4 : 0;
      const labelY = w.y - 84 - bobA;
      ctx.font = `800 ${fontPx}px system-ui,"Segoe UI",Roboto,sans-serif`;
      let nameW = this._labelW.get(w.name);
      if (nameW == null) { nameW = ctx.measureText(w.name).width; this._labelW.set(w.name, nameW); }
      const hpText = String(Math.max(0, Math.round(w.hp)));
      const pw = Math.max(nameW, fontPx * 1.7) + fontPx * 0.9;
      const ph = fontPx * 2.05;
      // placa clara translúcida com cantos suaves
      ctx.fillStyle = 'rgba(238,248,250,.58)';
      rr(ctx, w.x - pw / 2, labelY - ph / 2, pw, ph, fontPx * 0.32); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.1;
      rr(ctx, w.x - pw / 2, labelY - ph / 2, pw, ph, fontPx * 0.32); ctx.stroke();
      ctx.fillStyle = w.color;
      ctx.fillText(w.name, w.x, labelY - fontPx * 0.5);
      ctx.font = `800 ${fontPx * 0.92}px system-ui,"Segoe UI",Roboto,sans-serif`;
      ctx.fillStyle = w.hp <= 25 ? '#d32f2f' : w.color;
      ctx.fillText(hpText, w.x, labelY + fontPx * 0.52);
      if (w.active) { // setinha discreta da ativa acima da placa
        const ay = labelY - ph / 2 - 15 - Math.abs(Math.sin(t * 6)) * 6;
        ctx.beginPath();
        ctx.moveTo(w.x - 10, ay); ctx.lineTo(w.x + 10, ay); ctx.lineTo(w.x, ay + 14);
        ctx.closePath();
        ctx.fillStyle = '#e53935'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();
      }
    }

    // números de dano flutuantes
    for (const f of this.floaters) {
      if (!f.alive) continue;
      f.life -= dt;
      if (f.life <= 0) { f.alive = false; continue; }
      f.y -= 46 * dt;
      const a = Math.min(1, f.life * 2.2);
      ctx.globalAlpha = a;
      f.pop = Math.max(0, (f.pop || 0) - dt * 4.2);
      const popScale = 1 + Math.sin(Math.min(1, f.pop) * Math.PI) * 0.42;
      ctx.font = `900 ${Math.round(f.size * popScale)}px system-ui,"Segoe UI",Roboto,sans-serif`;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(60,10,10,.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // clima ambiente em espaço de tela (neve / pétalas / garoa) — determinístico e leve
    const theme = map ? map.theme : 'tropical';
    if (theme === 'neve') {
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      for (let i = 0; i < 52; i++) {
        const fall = (hash2(i, 51) * (H + 30) + t * (26 + hash2(i, 52) * 30)) % (H + 30) - 15;
        const x = (hash2(i, 53) * W + Math.sin(t * 1.4 + i) * 17 - cam.x * 0.05) % W;
        ctx.beginPath(); ctx.arc(x < 0 ? x + W : x, fall, 1.4 + hash2(i, 54) * 2.2, 0, 6.2832); ctx.fill();
      }
    } else if (theme === 'tropical') {
      ctx.fillStyle = 'rgba(255,150,180,.75)';
      for (let i = 0; i < 20; i++) {
        const fall = (hash2(i, 61) * (H + 30) + t * (15 + hash2(i, 62) * 16)) % (H + 30) - 15;
        const x = (hash2(i, 63) * W + Math.sin(t * 1.8 + i * 2.1) * 26 + t * 9) % W;
        ctx.save(); ctx.translate(x, fall); ctx.rotate(t * 2 + i);
        ctx.beginPath(); ctx.ellipse(0, 0, 4.6, 2.5, 0, 0, 6.2832); ctx.fill();
        ctx.restore();
      }
    } else {
      ctx.strokeStyle = 'rgba(220,235,240,.4)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 38; i++) {
        const fall = (hash2(i, 71) * (H + 40) + t * 330) % (H + 40) - 20;
        const x = hash2(i, 72) * W + fall * 0.14;
        ctx.moveTo(x % W, fall); ctx.lineTo((x % W) - 3.4, fall + 13);
      }
      ctx.stroke();
    }

    // clarão da explosão
    if (this.flash > 0.01) {
      const s = this.worldToScreen(this.flashX, this.flashY);
      const r = Math.max(W, H) * 0.62;
      const g = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, r);
      g.addColorStop(0, `rgba(255,248,215,${this.flash})`);
      g.addColorStop(0.4, `rgba(255,205,110,${this.flash * 0.45})`);
      g.addColorStop(1, 'rgba(255,180,80,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      this.flash *= Math.exp(-dt * 9);
    }
  }
}

// prévia de mapa para o lobby: mesma pintura do terreno da partida em
// escala pequena (céu do tema, sol, nuvens, colinas, terreno por
// profundidade com borda de grama/neve, água, construções, decoração).
// Cache por mapa+tamanho: repintar só na primeira vez (lobby atualiza muito).
const previewCache = new Map();
export function drawMapPreview(canvas, map, mask) {
  const W = canvas.width, H = canvas.height;
  const key = map && map.id ? `${map.id}:${W}x${H}` : null;
  if (key && previewCache.has(key)) {
    canvas.getContext('2d').drawImage(previewCache.get(key), 0, 0);
    return;
  }
  const th = themeOf(map);
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const ctx = out.getContext('2d');
  const rgb = (a, al) => `rgba(${a[0]|0},${a[1]|0},${a[2]|0},${al == null ? 1 : al})`;
  // céu + bandas de nuvem + brilho
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, th.sky[0]); g.addColorStop(0.45, th.sky[1]);
  g.addColorStop(0.78, th.sky[2]); g.addColorStop(1, th.sky[3]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const bgImg = bgImage(map ? map.theme : 'tropical');
  if (bgImg) ctx.drawImage(bgImg, 0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.74, H * 0.3, 2, W * 0.74, H * 0.3, H * 0.6);
  glow.addColorStop(0, th.sunGlow); glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < (bgImg ? 0 : 6); i++) {
    const cx = hash2(i, 91) * W, cy = H * (0.07 + hash2(i, 92) * 0.42), w = W * (0.16 + hash2(i, 93) * 0.2);
    ctx.fillStyle = i % 2 ? th.cloud : th.cloudDark;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, w * 0.07, 0, 0, 6.2832);
    ctx.ellipse(cx - w * 0.42, cy + 3, w * 0.55, w * 0.052, 0, 0, 6.2832);
    ctx.ellipse(cx + w * 0.44, cy + 2, w * 0.6, w * 0.056, 0, 0, 6.2832);
    ctx.fill();
  }
  // silhuetas distantes com névoa
  const hills = (base, amp, color, seed, alpha) => {
    ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8)
      ctx.lineTo(x, H * base - Math.abs(Math.sin(x * 0.014 + seed) * amp + Math.sin(x * 0.037 + seed * 2) * amp * 0.4));
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  };
  if (!bgImg) { hills(0.88, H * 0.3, th.far, 4, 0.75); hills(0.98, H * 0.2, th.mid, 13, 0.7); }
  // terreno pintado recortado pela máscara suavizada (igual à partida)
  if (mask) {
    const terr = document.createElement('canvas');
    terr.width = W; terr.height = H;
    const tc = terr.getContext('2d');
    const tg = tc.createLinearGradient(0, 0, 0, H);
    tg.addColorStop(0, rgb(mixc(th.rock, [255, 242, 214], 0.22)));
    tg.addColorStop(0.4, rgb(th.rock));
    tg.addColorStop(1, rgb(th.rockDark));
    tc.fillStyle = tg; tc.fillRect(0, 0, W, H);
    paintTextureTiles(tc, map ? map.theme : 'tropical', 0, 0, W, H, Math.max(70, W * 0.34));
    for (let i = 0; i < 40; i++) { // manchas de luz/sombra
      const x = hash2(i, 21) * W, y = hash2(i, 22) * H, r = 4 + hash2(i, 23) * W * 0.05;
      tc.fillStyle = hash2(i, 24) > 0.5 ? 'rgba(255,240,205,.2)' : rgb(th.rockDark, 0.28);
      tc.beginPath(); tc.ellipse(x, y, r, r * 0.6, hash2(i, 25) * 3, 0, 6.2832); tc.fill();
    }
    tc.strokeStyle = rgb(th.rockDark, 0.3); tc.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const y = (i / 7) * H + hash2(i, 4) * 8;
      tc.lineWidth = 2 + hash2(i, 8) * 4;
      tc.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const yy = y + Math.sin(x * 0.03 + i * 2.4) * 4;
        if (x === 0) tc.moveTo(x, yy); else tc.lineTo(x, yy);
      }
      tc.stroke();
    }
    const mc = document.createElement('canvas');
    mc.width = W; mc.height = H;
    const mctx = mc.getContext('2d');
    mctx.fillStyle = '#fff';
    const cw = W / mask.w, ch = H / mask.h;
    for (let cy = 0; cy < mask.h; cy++) {
      let run = -1;
      for (let cx = 0; cx <= mask.w; cx++) {
        const solid = cx < mask.w && mask.data[cy * mask.w + cx];
        if (solid && run < 0) run = cx;
        if (!solid && run >= 0) { mctx.fillRect(run * cw, cy * ch, (cx - run) * cw + 0.6, ch + 0.6); run = -1; }
      }
    }
    tc.globalCompositeOperation = 'destination-in';
    try { tc.filter = 'blur(1.6px)'; } catch (e) {}
    tc.drawImage(mc, 0, 0);
    try { tc.filter = 'none'; } catch (e) {}
    // interior das cavernas recortado pela silhueta dilatada (sem borrão fora da ilha)
    if (map && map.shapes) {
      const cave = document.createElement('canvas');
      cave.width = W; cave.height = H;
      const cc = cave.getContext('2d');
      for (const sh of map.shapes) {
        if (sh.op !== 'sub') continue;
        const rx = (sh.rx || sh.r || 60) / WORLD_W * W, ry = (sh.ry || sh.r || 60) / WORLD_H * H;
        const cg2 = cc.createRadialGradient(sh.x / WORLD_W * W, sh.y / WORLD_H * H, 2, sh.x / WORLD_W * W, sh.y / WORLD_H * H, Math.max(rx, ry));
        const caveCol = map.theme === 'neve' ? '38,58,84' : '48,32,17';
        cg2.addColorStop(0, `rgba(${caveCol},.82)`); cg2.addColorStop(0.75, `rgba(${caveCol},.34)`); cg2.addColorStop(1, `rgba(${caveCol},0)`);
        cc.fillStyle = cg2;
        cc.beginPath(); cc.ellipse(sh.x / WORLD_W * W, sh.y / WORLD_H * H, rx, ry, 0, 0, 6.2832); cc.fill();
      }
      const clipP = document.createElement('canvas');
      clipP.width = W; clipP.height = H;
      const cpctx = clipP.getContext('2d');
      cpctx.fillStyle = '#fff';
      for (const [ox, oy] of [[0, 0], [-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3]])
        cpctx.drawImage(mc, ox, oy);
      for (const sh of map.shapes) {
        if (sh.op !== 'sub' || sh.t !== 'ellipse') continue;
        cpctx.beginPath();
        cpctx.ellipse(sh.x / WORLD_W * W, sh.y / WORLD_H * H,
          (sh.rx || sh.r || 60) / WORLD_W * W * 0.98, (sh.ry || sh.r || 60) / WORLD_H * H * 0.98, 0, 0, 6.2832);
        cpctx.fill();
      }
      cc.globalCompositeOperation = 'destination-in';
      try { cc.filter = 'blur(2px)'; } catch (e) {}
      cc.drawImage(clipP, 0, 0);
      try { cc.filter = 'none'; } catch (e) {}
      ctx.drawImage(terr, 0, 0);
      ctx.drawImage(cave, 0, 0);
    } else {
      ctx.drawImage(terr, 0, 0);
    }
    // capa de grama/neve na superfície
    const snow = map && map.theme === 'neve';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const layers = snow
      ? [[Math.max(3, H * 0.035), rgb(th.grassDark), 1.5], [Math.max(2, H * 0.024), '#ffffff', -1]]
      : [[Math.max(3.4, H * 0.04), rgb(th.grassDark), 1.5], [Math.max(2.2, H * 0.026), rgb(th.grass), -1]];
    for (const [width, color, dy] of layers) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      for (let cy = 1; cy < mask.h; cy++) {
        let run = -1;
        for (let cx = 0; cx <= mask.w; cx++) {
          let on = cx < mask.w && mask.data[cy * mask.w + cx] && !mask.data[(cy - 1) * mask.w + cx];
          if (on) for (let k = 2; k <= 34 && cy - k >= 0; k++) if (mask.data[(cy - k) * mask.w + cx]) { on = false; break; }
          if (on && run < 0) run = cx;
          if (!on && run >= 0) {
            if (cx - run >= 2) {
              ctx.beginPath();
              ctx.moveTo(run * cw, cy * ch + dy);
              ctx.lineTo((cx - 1) * cw, cy * ch + dy);
              ctx.stroke();
            }
            run = -1;
          }
        }
      }
    }
  }
  // água com espuma e reflexos
  const waterY = (map && map.waterY != null ? map.waterY : WORLD_H - 70) / WORLD_H * H;
  const wg = ctx.createLinearGradient(0, waterY, 0, H);
  wg.addColorStop(0, th.water[0]); wg.addColorStop(1, th.water[1]);
  ctx.fillStyle = wg; ctx.fillRect(0, waterY, W, H - waterY);
  ctx.fillStyle = th.foam; ctx.fillRect(0, waterY, W, Math.max(1.5, H * 0.012));
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  for (let i = 0; i < 16; i++) {
    const x = hash2(i, 95) * W, y = waterY + 3 + hash2(i, 96) * Math.max(2, H - waterY - 5);
    ctx.fillRect(x, y, W * (0.02 + hash2(i, 97) * 0.04), 1.4);
  }
  // construções e decoração reais em miniatura (mesma arte da partida)
  ctx.save();
  ctx.scale(W / WORLD_W, H / WORLD_H);
  for (const b of (map && map.buildings) || []) drawBuilding(ctx, b, th, false, true, 1.2);
  for (const d of (map && map.decor) || []) drawDecor(ctx, d, th, 1.2);
  ctx.restore();
  if (key) previewCache.set(key, out);
  canvas.getContext('2d').drawImage(out, 0, 0);
}
