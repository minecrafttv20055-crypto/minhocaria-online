// Minhocaria Online — arte procedural desenhada em código (sem assets, sem emojis).
// Todas as funções desenham em coordenadas do mundo (origem no pé/centro indicado),
// salvo drawIcon, que desenha centrado em (cx,cy) com tamanho s (px de tela).

import { drawSprite, drawSpriteRegion } from './assets.js';

export const TEAM_COLORS = ['#e53935', '#1e88e5', '#43a047', '#f9a825'];
export const TEAM_NAMES_COLOR = { vermelho: 0, azul: 1, verde: 2, amarelo: 3, roxo: 3, red: 0, blue: 1, green: 2, yellow: 3, purple: 3 };

export function teamColor(color, idx) {
  if (typeof color === 'string' && color[0] === '#') return color;
  if (typeof color === 'number') return TEAM_COLORS[((color % 4) + 4) % 4];
  if (typeof color === 'string' && TEAM_NAMES_COLOR[color.toLowerCase()] !== undefined)
    return TEAM_COLORS[TEAM_NAMES_COLOR[color.toLowerCase()]];
  return TEAM_COLORS[((idx || 0) % 4 + 4) % 4];
}

export const THEMES = {
  tropical: {
    sky: ['#f9e29a', '#f7cf7d', '#f0a95e', '#dd7f45'], sun: '#fff6cf', sunGlow: 'rgba(255,220,140,.5)',
    far: '#d99a5b', mid: '#a8743f', cloud: 'rgba(244,164,92,.62)', cloudDark: 'rgba(205,110,62,.5)',
    grass: [104, 186, 60], grassDark: [56, 124, 38], dirt: [128, 96, 54], rock: [128, 100, 60], rockDark: [72, 56, 36],
    rim: [168, 232, 104], water: ['rgba(150,96,38,.94)', 'rgba(96,58,24,.97)'], foam: 'rgba(255,224,160,.85)',
    flower: '#ff4f8b', leaf: '#3f942f',
  },
  rural: {
    sky: ['#6f8798', '#93a9b4', '#b7c8c4', '#d3e0d2'], sun: '#f4f6ee', sunGlow: 'rgba(240,246,235,.28)',
    far: '#7d97a3', mid: '#66806f', cloud: 'rgba(226,235,238,.82)', cloudDark: 'rgba(96,122,138,.55)',
    grass: [112, 192, 66], grassDark: [62, 132, 42], dirt: [116, 98, 64], rock: [138, 134, 112], rockDark: [92, 90, 70],
    rim: [184, 242, 122], water: ['rgba(18,132,124,.94)', 'rgba(8,84,90,.97)'], foam: 'rgba(220,255,245,.85)',
    flower: '#ffd54f', leaf: '#4c9a3f',
  },
  neve: {
    sky: ['#e8d8c8', '#f2e2cc', '#f7ead2', '#fbf0da'], sun: '#fff8ea', sunGlow: 'rgba(255,240,210,.42)',
    far: '#aebfd0', mid: '#7f9ab0', cloud: 'rgba(250,244,235,.85)', cloudDark: 'rgba(160,168,185,.48)',
    grass: [255, 255, 255], grassDark: [196, 224, 242], dirt: [150, 178, 202], rock: [104, 126, 150], rockDark: [62, 80, 104],
    rim: [255, 255, 255], water: ['rgba(28,170,190,.94)', 'rgba(10,110,150,.97)'], foam: 'rgba(235,255,255,.9)',
    flower: '#b3e5fc', leaf: '#2e5d4b',
  },
};
export function themeOf(map) { return THEMES[map && map.theme] || THEMES.tropical; }

// hash determinístico barato (sem alocação)
export function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function circ(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); }
function ell(ctx, x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); }
function poly(ctx, pts) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function shade(hex, f) { // f<1 escurece, >1 clareia
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.min(255, r * f) | 0; g = Math.min(255, g * f) | 0; b = Math.min(255, b * f) | 0;
  return `rgb(${r},${g},${b})`;
}
export { shade };

// ---------------------------------------------------------------- minhoca
// o: {x,y (PÉ no chão), facing, team, color, t, seed, vx, vy, aim(null|rad),
//     weapon, hurt, flags, active, hp, maxHp, ghost,
//     equip (0..1 progresso de levantar a arma), recoil (0..1),
//     swing (0..1 progresso do golpe melee|null), crouch (0..1 agachar p/ colocar),
//     celebrate (bool), tilt (rad, balanço na corda), chuteOpen (0..1),
//     jetFuel (0..1|null), digAngle (rad|null), dead (bool: X nos olhos),
//     landSquash (0..1), jumpStretch (0..1)}
// Pose da arma em cena por tipo (nunca ícone miniatura do painel).
export function weaponPose(id) {
  if (!id) return null;
  if (id === 'bazooka' || id === 'homing') return 'shoulder';
  if (id === 'shotgun' || id === 'uzi' || id === 'mounted' || id === 'rope') return 'twohand';
  if (id === 'punch' || id === 'bat') return 'melee';
  if (id === 'airstrike' || id === 'bunker') return 'radio';
  if (id === 'teleport' || id === 'safeteleport' || id === 'girder') return 'device';
  if (id === 'vase' || id === 'present' || id === 'battery' || id === 'holy') return 'overhead';
  if (id === 'dynamite' || id === 'mine' || id === 'turret') return 'place';
  if (id === 'dig') return 'torch';
  if (id === 'parachute' || id === 'jetpack') return 'pack';
  return 'throw'; // granadas, banana, torta e animais segurados p/ soltar
}

// Modelo da arma em cena, em coordenadas locais da minhoca (já espelhada,
// +x = frente). (hx,hy) = mão principal; a = ângulo local da mira.
export function drawHeldWeapon(ctx, id, hx, hy, a, t, o = {}) {
  const rec = (o.recoil || 0) * 7;
  ctx.save();
  ctx.translate(hx - Math.cos(a) * rec, hy - Math.sin(a) * rec);
  const metal = '#546e7a', metalD = '#37474f', metalL = '#90a4ae';
  switch (weaponPose(id)) {
    case 'shoulder': { // tubo longo apoiado no ombro, sino atrás, mira em cima
      ctx.rotate(a);
      const g = ctx.createLinearGradient(0, -7, 0, 7);
      g.addColorStop(0, metalL); g.addColorStop(0.5, metal); g.addColorStop(1, metalD);
      ctx.fillStyle = g; rr(ctx, -26, -6.4, 56, 12.8, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(20,30,36,.55)'; ctx.lineWidth = 1.6; rr(ctx, -26, -6.4, 56, 12.8, 5); ctx.stroke();
      ctx.fillStyle = metalD; poly(ctx, [[-26, -6.4], [-36, -11], [-36, 11], [-26, 6.4]]); ctx.fill(); // sino
      ctx.fillStyle = '#263238'; ell(ctx, -36, 0, 3.4, 10); ctx.fill();
      ctx.fillStyle = '#c62828'; ctx.fillRect(14, -6.4, 6, 12.8);
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(-12, -6.4, 4.4, 12.8);
      ctx.fillStyle = 'rgba(255,255,255,.4)'; rr(ctx, -22, -5.4, 44, 3.2, 1.6); ctx.fill();
      ctx.fillStyle = metalD; rr(ctx, -4, -13.5, 13, 7.4, 2.4); ctx.fill();      // mira
      ctx.fillStyle = '#90caf9'; circ(ctx, 2.4, -9.8, 2.5); ctx.fill();
      ctx.fillStyle = '#fff'; circ(ctx, 3.2, -10.6, 0.9); ctx.fill();
      ctx.fillStyle = metalD; rr(ctx, 2, 6, 6.4, 10, 2.4); ctx.fill();            // empunhadura
      if (id === 'homing') { ctx.fillStyle = Math.sin(t * 10) > 0 ? '#ff1744' : '#7f0000'; circ(ctx, 24, -3, 2.6); ctx.fill(); }
      break;
    }
    case 'twohand': {
      ctx.rotate(a + (id === 'uzi' ? Math.sin(t * 70) * 0.02 * (o.recoil || 0) : 0));
      if (id === 'shotgun') {
        ctx.fillStyle = '#6d4c2f'; poly(ctx, [[-24, 3], [-13, -3.4], [-5, -1.4], [-7, 7.4], [-20, 9.6]]); ctx.fill(); // coronha
        ctx.fillStyle = '#8d6e63'; poly(ctx, [[-22, 1], [-13, -2], [-8, 0], [-10, 5], [-19, 6.4]]); ctx.fill();
        const pump = (o.pump || 0) * 7;
        ctx.fillStyle = metalD; rr(ctx, -9, -4.6, 36, 5.8, 2.6); ctx.fill();       // cano
        ctx.fillStyle = metalL; rr(ctx, -9, -4.6, 36, 2, 1); ctx.fill();
        ctx.fillStyle = '#263238'; rr(ctx, 24, -5.8, 7, 8, 2); ctx.fill();
        ctx.fillStyle = '#111'; circ(ctx, 31, -1.8, 2.8); ctx.fill();
        ctx.fillStyle = '#a1887f'; rr(ctx, 2 - pump, 1.2, 14, 5.4, 2.4); ctx.fill(); // bomba (vai e volta)
        ctx.fillStyle = '#c62828'; rr(ctx, -12, 3, 6.4, 9.4, 2); ctx.fill();
      } else if (id === 'uzi') {
        ctx.fillStyle = '#263238'; rr(ctx, -18, -7, 36, 11.4, 3); ctx.fill();
        ctx.fillStyle = metal; rr(ctx, -18, -7, 36, 3.6, 1.8); ctx.fill();
        ctx.fillStyle = metalD; rr(ctx, 16, -5.4, 11, 5.6, 2); ctx.fill();
        ctx.fillStyle = '#111'; circ(ctx, 27, -2.6, 2.7); ctx.fill();
        ctx.fillStyle = metal; rr(ctx, -3, 4.4, 8.4, 17, 2.4); ctx.fill();          // carregador
        rr(ctx, -16, 4.4, 7.4, 12, 2.4); ctx.fill();
        ctx.fillStyle = '#ffb300'; circ(ctx, 7, -1.4, 2.3); ctx.fill();
        ctx.fillStyle = metalD; rr(ctx, 10, -11, 3, 4.6, 1.2); ctx.fill();          // massa de mira
      } else { // corda ninja: lançador com gancho na ponta
        ctx.fillStyle = metalD; rr(ctx, -14, -5.4, 28, 10.8, 4); ctx.fill();
        ctx.fillStyle = '#8d6e63'; rr(ctx, -14, -5.4, 28, 3.6, 1.8); ctx.fill();
        ctx.fillStyle = metalL; poly(ctx, [[14, -3], [24, -7], [21, 0], [24, 7], [14, 3]]); ctx.fill(); // gancho
        ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(-6, 8.5, 6, 0, 6.2832); ctx.stroke();             // carretel
        ctx.fillStyle = '#c62828'; circ(ctx, -6, 8.5, 2.4); ctx.fill();
      }
      break;
    }
    case 'melee': {
      if (id === 'punch') { // luva de boxe grande no punho
        const g = ctx.createRadialGradient(-4, -6, 3, 0, 0, 17);
        g.addColorStop(0, '#ef5350'); g.addColorStop(1, '#b71c1c');
        ctx.fillStyle = g; ell(ctx, 3, -3, 14.5, 15.5); ctx.fill();
        ell(ctx, -10, 5, 7.4, 9.4, 0.5); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.45)'; ell(ctx, -3, -11, 8, 6, -0.5); ctx.fill();
        ctx.fillStyle = '#f5f5f5'; rr(ctx, -11, 9, 21, 9, 3); ctx.fill();
        ctx.strokeStyle = '#bdbdbd'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-11, 13.5); ctx.lineTo(10, 13.5); ctx.stroke();
      } else { // taco de beisebol (o giro do swing vem do chamador)
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, -6, 0, 6);
        g.addColorStop(0, '#e8c48a'); g.addColorStop(0.55, '#c99a58'); g.addColorStop(1, '#9a6f36');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-16, -2.6); ctx.lineTo(26, -6.4); ctx.quadraticCurveTo(38, -5, 38, 0);
        ctx.quadraticCurveTo(38, 5, 26, 6.4); ctx.lineTo(-16, 2.6);
        ctx.quadraticCurveTo(-19, 0, -16, -2.6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(110,74,32,.6)'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = '#7a5226'; rr(ctx, -19, -3.4, 6, 6.8, 2); ctx.fill();       // cabo
        ctx.strokeStyle = 'rgba(255,240,200,.55)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(-8, -2.4); ctx.quadraticCurveTo(14, -4.6, 32, -3.4); ctx.stroke();
      }
      break;
    }
    case 'radio': { // rádio de campo com antena: chama o avião
      ctx.fillStyle = '#37474f'; rr(ctx, -9, -4, 18, 22, 4); ctx.fill();
      ctx.fillStyle = '#546e7a'; rr(ctx, -9, -4, 18, 6, 3); ctx.fill();
      ctx.fillStyle = '#aeea00'; rr(ctx, -5.4, 4, 10.8, 6, 1.6); ctx.fill();        // visor
      ctx.fillStyle = '#263238';
      for (let i = 0; i < 3; i++) ctx.fillRect(-5, 12.6 + i * 2.6, 10, 1.4);        // alto-falante
      ctx.strokeStyle = '#263238'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(6, -4); ctx.lineTo(15, -30 + Math.sin(t * 3) * 1.4); ctx.stroke(); // antena
      ctx.fillStyle = Math.sin(t * 8) > 0 ? '#ff1744' : '#7f0000'; circ(ctx, 15, -30 + Math.sin(t * 3) * 1.4, 2.8); ctx.fill();
      if (Math.sin(t * 8) > 0) { ctx.strokeStyle = 'rgba(255,80,80,.65)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(15, -30, 7 + (t * 14) % 6, -0.9, 0.9); ctx.stroke(); }
      break;
    }
    case 'device': {
      if (id === 'teleport' || id === 'safeteleport') {
        const safe = id === 'safeteleport';
        ctx.fillStyle = safe ? '#1b5e20' : '#4527a0'; rr(ctx, -8, -6, 16, 20, 4); ctx.fill();
        ctx.fillStyle = safe ? '#43a047' : '#7e57c2'; rr(ctx, -8, -6, 16, 6, 3); ctx.fill();
        const pulse = 0.6 + Math.sin(t * 7) * 0.4;
        ctx.fillStyle = safe ? `rgba(165,214,167,${pulse})` : `rgba(179,157,219,${pulse})`;
        circ(ctx, 0, 4, 5.4); ctx.fill();
        ctx.fillStyle = '#ede7f6'; circ(ctx, 0, 4, 2.4); ctx.fill();
        ctx.strokeStyle = safe ? '#123d16' : '#311b92'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(5, -6); ctx.lineTo(12, -24); ctx.stroke();
        ctx.fillStyle = safe ? '#ffd54f' : '#b39ddb'; circ(ctx, 12, -25, 3); ctx.fill();
        if (safe) { // escudinho dourado: pouso seguro
          ctx.fillStyle = '#ffd54f';
          ctx.beginPath(); ctx.moveTo(-13, -14); ctx.lineTo(-5, -17); ctx.lineTo(3, -14);
          ctx.lineTo(3, -5); ctx.quadraticCurveTo(3, 1, -5, 4);
          ctx.quadraticCurveTo(-13, 1, -13, -5); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#8d6e00'; ctx.lineWidth = 1.8; ctx.stroke();
          ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(-9.4, -7); ctx.lineTo(-6.2, -3.8); ctx.lineTo(-1, -10.4); ctx.stroke();
        }
      } else { // viga: barra metálica carregada nos braços
        ctx.rotate(-0.18);
        const g = ctx.createLinearGradient(0, -6, 0, 6);
        g.addColorStop(0, '#b0bec5'); g.addColorStop(0.5, '#78909c'); g.addColorStop(1, '#546e7a');
        ctx.fillStyle = g; rr(ctx, -30, -6, 60, 12, 3.4); ctx.fill();
        ctx.strokeStyle = '#37474f'; ctx.lineWidth = 1.8; rr(ctx, -30, -6, 60, 12, 3.4); ctx.stroke();
        ctx.fillStyle = '#37474f';
        for (let i = 0; i < 5; i++) { circ(ctx, -22 + i * 11, 0, 2.2); ctx.fill(); }
      }
      break;
    }
    case 'torch': { // maçarico de escavar
      ctx.rotate(a);
      ctx.fillStyle = '#c62828'; rr(ctx, -16, -6, 20, 12, 4); ctx.fill();           // tanque
      ctx.fillStyle = '#ef5350'; rr(ctx, -16, -6, 20, 4, 2); ctx.fill();
      ctx.fillStyle = metalD; poly(ctx, [[4, -4.4], [20, -2], [20, 2], [4, 4.4]]); ctx.fill(); // bico
      ctx.fillStyle = '#ffb300'; circ(ctx, -8, 0, 3); ctx.fill();                   // válvula
      if (o.digging) {
        const fl = 17 + Math.sin(t * 46) * 5;
        const g = ctx.createLinearGradient(20, 0, 20 + fl, 0);
        g.addColorStop(0, '#fffde7'); g.addColorStop(0.35, '#ffd54f'); g.addColorStop(1, 'rgba(244,81,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(20, -3.6); ctx.lineTo(20 + fl, 0); ctx.lineTo(20, 3.6); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'pack': break; // paraquedas/jetpack desenhados no corpo
    default: { // throw / overhead / place: o próprio item nas mãos (modelo em cena)
      const s = id === 'turret' ? 0.72 : 0.92;
      ctx.scale(s, s);
      if (id === 'mine') drawMine(ctx, 0, 8, false, t);
      else if (id === 'turret') drawTurret(ctx, 0, 16, 100, o.color || '#e53935', t, -0.5);
      else drawProj(ctx, id, 0, 0, -0.4, t, 1, -0.3, o);
      break;
    }
  }
  ctx.restore();
}

export function drawWorm(ctx, o) {
  const f = o.facing < 0 ? -1 : 1;
  const t = o.t + (o.seed || 0) * 1.7;
  const speed = Math.abs(o.vx || 0);
  const walking = speed > 12 && Math.abs(o.vy || 0) < 30 && !o.celebrate;
  const airborne = Math.abs(o.vy || 0) > 60;
  let squash = 1 + Math.sin(t * 2.4) * 0.022;              // respiração idle
  let lean = 0, bob = 0;
  if (walking) { const p = Math.sin(t * 11); squash = 1 + p * 0.1; lean = f * 0.15; bob = Math.abs(Math.cos(t * 11)) * 2.6; }
  if (airborne) { squash = 1.13 + Math.min(0.1, Math.abs(o.vy) / 6000); lean = f * Math.min(0.38, Math.abs(o.vy) / 850); }
  if (o.jumpStretch) squash *= 1 + o.jumpStretch * 0.16;   // esticada do pulo
  if (o.landSquash) squash *= 1 - o.landSquash * 0.2;      // amassada do pouso
  if (o.crouch) squash *= 1 - o.crouch * 0.24;             // agachar p/ colocar item
  if (o.recoil) { lean -= f * o.recoil * 0.16; squash *= 1 - o.recoil * 0.05; }
  if (o.hurt > 0) { lean += Math.sin(t * 60) * 0.13 * o.hurt; squash *= 1 - 0.11 * o.hurt; }
  if (o.celebrate) { bob = Math.abs(Math.sin(t * 7)) * 9; squash = 1 + Math.sin(t * 14) * 0.07; lean = Math.sin(t * 7) * 0.12; }
  if (o.tilt) lean += o.tilt;                              // corpo gira no balanço da corda

  ctx.save();
  ctx.translate(o.x, o.y - bob); ctx.scale(1.06, 1.06);
  if (o.ghost) ctx.globalAlpha = 0.78;
  // (sombra projetada no terreno é desenhada pelo render — nunca colada no pé)
  ctx.scale(f, 1);
  ctx.rotate(lean);
  ctx.scale(1 / Math.sqrt(squash), squash);

  const skin = o.ghost ? '#cfe8f5' : '#f4b183';
  const skinD = o.ghost ? '#9fc6da' : '#dd8a5c';
  const skinDD = o.ghost ? '#7fb0c6' : '#c06a3e';
  const belly = o.ghost ? '#eef7fc' : '#ffe3c2';
  const col = o.color || TEAM_COLORS[((o.team % 4) + 4) % 4];
  const colD = shade(col[0] === '#' ? col : '#888888', 0.68);
  const colL = shade(col[0] === '#' ? col : '#888888', 1.28);
  const pose = weaponPose(o.weapon);
  const aiming = o.aim != null && o.weapon && pose !== 'pack';
  const equip = o.equip == null ? 1 : Math.max(0, Math.min(1, o.equip));
  const raise = equip * equip * (3 - 2 * equip);           // smoothstep de levantar
  const aLocal = aiming ? (f > 0 ? o.aim : Math.PI - o.aim) : -0.7;
  // mão principal: sobe do lado do corpo até a pose de mira ao equipar
  const restX = 13, restY = -7 + Math.sin(t * 2.4) * 1.2;
  let hx = restX, hy = restY;
  if (aiming) {
    let tx, ty;
    if (pose === 'shoulder') { tx = 5 + Math.cos(aLocal) * 7; ty = -23 + Math.sin(aLocal) * 7; }
    else if (pose === 'overhead') { tx = 8; ty = -46 + Math.sin(t * 5) * 1.4; }
    else if (pose === 'place') { tx = 15; ty = -9; }
    else if (pose === 'radio' || pose === 'device') { tx = 13; ty = -19; }
    else if (pose === 'melee') {
      if (o.swing != null) { const sw = o.swing; tx = 10 + Math.cos(aLocal) * (10 + sw * 16); ty = -20 + Math.sin(aLocal) * 12 - (1 - sw) * 10; }
      else { tx = 6; ty = -30; }                            // taco/luva prontos atrás da cabeça
    }
    else if (pose === 'throw') { tx = 12 + Math.cos(aLocal) * 7; ty = -30 + Math.sin(aLocal) * 7; }
    else { tx = 9 + Math.cos(aLocal) * 12; ty = -19 + Math.sin(aLocal) * 12; }
    hx = restX + (tx - restX) * raise;
    hy = restY + (ty - restY) * raise - Math.sin(raise * Math.PI) * 5; // arco de tirar a arma
  }
  const twoHands = aiming && raise > 0.25 &&
    (pose === 'shoulder' || pose === 'twohand' || pose === 'overhead' || pose === 'torch' || pose === 'device' || pose === 'throw');
  const hand2 = () => { // segunda mão no apoio da arma
    if (pose === 'overhead') return [hx - 13, hy + 4];
    if (pose === 'shoulder') return [hx + Math.cos(aLocal) * 17, hy + Math.sin(aLocal) * 17 + 5];
    if (pose === 'throw') return [hx - 9, hy + 8];
    return [hx + Math.cos(aLocal) * 15, hy + Math.sin(aLocal) * 15 + 3];
  };

  // rabo enrolado atrás, com ponta animada e volume
  const tailWag = Math.sin(t * (walking ? 9 : 3.1)) * 2.2;
  ctx.strokeStyle = skinDD; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-5, -3.4);
  ctx.quadraticCurveTo(-19, -2, -20.5, -11 + tailWag); ctx.stroke();
  ctx.strokeStyle = skinD; ctx.lineWidth = 5.6;
  ctx.beginPath(); ctx.moveTo(-5, -4.2);
  ctx.quadraticCurveTo(-18.4, -3, -19.8, -11.6 + tailWag); ctx.stroke();
  ctx.strokeStyle = belly; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(-6, -5.4);
  ctx.quadraticCurveTo(-16, -4.6, -17.8, -11.4 + tailWag); ctx.stroke();

  // braço de trás (mais escuro) — balança ao andar / apoia a arma
  const armSwing = walking ? Math.sin(t * 11) * 3.4 : Math.sin(t * 2.4) * 1.3;
  ctx.strokeStyle = skinDD; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
  if (o.celebrate) {
    ctx.beginPath(); ctx.moveTo(2, -18); ctx.quadraticCurveTo(-9, -30, -13, -42 + Math.sin(t * 14) * 3); ctx.stroke();
    ctx.fillStyle = skinD; circ(ctx, -13, -42 + Math.sin(t * 14) * 3, 3.2); ctx.fill();
  } else if (twoHands) {
    const [bx, by] = hand2();
    ctx.beginPath(); ctx.moveTo(4, -17); ctx.quadraticCurveTo((4 + bx) / 2, -13 + (by + 17) * 0.3, bx, by); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(3, -16); ctx.quadraticCurveTo(-4, -11 - armSwing * 0.4, -5.5, -6 - armSwing); ctx.stroke();
    ctx.fillStyle = skinD; circ(ctx, -5.5, -6 - armSwing, 3); ctx.fill();
  }

  // corpo pintado com volume: costas curvas, barriga clara, pinceladas
  const body = ctx.createLinearGradient(-11, 0, 13, 0);
  body.addColorStop(0, skinDD); body.addColorStop(0.3, skinD);
  body.addColorStop(0.62, skin); body.addColorStop(0.85, belly); body.addColorStop(1, skin);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-9.5, 0);
  ctx.bezierCurveTo(-12.5, -15, -11, -29.5, -3.5, -37);
  ctx.bezierCurveTo(1, -41.6, 8.8, -40.6, 11.8, -34.4);
  ctx.bezierCurveTo(14.4, -27, 13.4, -18, 11.8, -11);
  ctx.bezierCurveTo(10.2, -4, 6.5, 0, 0.5, 0);
  ctx.closePath(); ctx.fill();
  ctx.save(); ctx.clip();
  for (let i = 0; i < 8; i++) { // pinceladas verticais de luz/sombra
    ctx.fillStyle = i % 2 ? 'rgba(255,238,208,.22)' : 'rgba(168,88,44,.2)';
    ell(ctx, -7 + i * 3, -19 + (i % 3) * 4.4, 2.7, 15.5, 0.12); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,.42)'; ell(ctx, 5.8, -33.4, 4.8, 7.4, 0.3); ctx.fill();  // luz na cabeça
  ctx.fillStyle = 'rgba(255,255,255,.28)'; ell(ctx, 8.6, -14, 3.6, 9, 0.1); ctx.fill();       // luz na barriga
  ctx.fillStyle = 'rgba(128,62,28,.34)'; ell(ctx, -9, -14, 3.6, 13.5, 0.15); ctx.fill();     // sombra das costas
  ctx.fillStyle = 'rgba(128,62,28,.22)'; ell(ctx, 0, -1.6, 10.5, 3.4); ctx.fill();           // sombra na base
  if (o.ghost) { // cauda ondulada de fantasma
    ctx.fillStyle = 'rgba(207,232,245,.9)';
    for (let i = 0; i < 4; i++) { circ(ctx, -7 + i * 5.4, -1 + Math.sin(t * 6 + i * 1.6) * 2.4, 3.6); ctx.fill(); }
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(104,48,20,.42)'; ctx.lineWidth = 1.4; ctx.stroke();

  // segmentos da barriga
  ctx.strokeStyle = 'rgba(186,104,54,.45)'; ctx.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.arc(6.8, -6 - i * 5.6, 6.4 - i * 0.5, 0.35, 2.5); ctx.stroke();
  }
  // faixa da equipe no pescoço com volume e ponta voando
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-9.8, -24.8); ctx.quadraticCurveTo(2, -21.6, 13.2, -25.2);
  ctx.lineTo(13.6, -20.4); ctx.quadraticCurveTo(2, -17.4, -9.2, -19.8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = colD;
  const flap = Math.sin(t * (walking || airborne ? 10 : 4)) * 2.2;
  ctx.beginPath(); ctx.moveTo(-9.6, -24.4); ctx.lineTo(-15.5, -17 + flap);
  ctx.lineTo(-9.4, -19.2); ctx.closePath(); ctx.fill();

  // acessório por equipe com volume (luz em cima, sombra embaixo)
  const team = ((o.team % 4) + 4) % 4;
  const accG = col;
  ctx.fillStyle = accG;
  if (team === 0) { // bandana com nó e pontas
    ctx.beginPath(); ctx.arc(3, -35.4, 9.9, Math.PI * 1.0, Math.PI * 2.0); ctx.lineTo(12.7, -32.8); ctx.lineTo(-6.4, -33.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ell(ctx, 0, -42.4, 6, 2.8, -0.25); ctx.fill();
    ctx.fillStyle = col; circ(ctx, -6.8, -33.8, 3.2); ctx.fill();
    ctx.fillStyle = colD;
    ctx.beginPath(); ctx.moveTo(-7.4, -32.6); ctx.lineTo(-15, -25 + flap); ctx.lineTo(-5.8, -29); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6.4, -31); ctx.lineTo(-12.6, -22.4 + flap * 0.7); ctx.lineTo(-4.6, -27.4); ctx.closePath(); ctx.fill();
  } else if (team === 1) { // boné com aba e botão
    ctx.beginPath(); ctx.arc(2.5, -34.8, 10.1, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.38)'; ell(ctx, -1, -42.6, 5.6, 2.6, -0.3); ctx.fill();
    ctx.fillStyle = colD; ell(ctx, 14, -34.8, 7.6, 2.6); ctx.fill();
    ctx.fillStyle = col; ell(ctx, 14, -35.6, 7.6, 2.4); ctx.fill();
    ctx.fillStyle = '#fff'; circ(ctx, 2.5, -44.8, 2.3); ctx.fill();
    ctx.strokeStyle = colD; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(2.5, -44.6); ctx.quadraticCurveTo(7, -41, 10.6, -35.6); ctx.stroke();
  } else if (team === 2) { // capacete militar com rede
    ctx.beginPath(); ctx.arc(2.5, -34.4, 11.3, Math.PI * 0.97, Math.PI * 2.03); ctx.closePath(); ctx.fill();
    ctx.fillStyle = colD; rr(ctx, -10, -35.8, 26, 3.8, 1.9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ell(ctx, -2.4, -41.6, 5.4, 2.6, -0.4); ctx.fill();
    ctx.strokeStyle = 'rgba(30,50,30,.4)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(2.5, -34.4, 8.6 - i * 2.6, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); }
  } else { // capacete de obra com crista
    ctx.beginPath(); ctx.arc(2.5, -34.6, 10.7, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = colD; rr(ctx, -10.6, -36, 27, 4, 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.45)'; rr(ctx, 0.2, -45.8, 4.8, 8.6, 2.2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ell(ctx, -3.4, -42, 4.6, 2.2, -0.35); ctx.fill();
  }

  if (aiming && raise > 0.03 && pose === 'shoulder') { // tubo atrás da cabeça
    ctx.save(); ctx.globalAlpha *= Math.min(1, raise * 2.4);
    drawHeldWeapon(ctx, o.weapon, hx, hy, aLocal, t, { recoil: o.recoil || 0, color: col });
    ctx.restore();
  }
  // rosto: olhos grandes expressivos com brilho, sobrancelha, boca
  const dead = o.dead || o.ghost;
  const blink = dead ? 1 : ((t % 3.7) > 3.57 ? 0.1 : 1);
  const lookX = aiming ? Math.cos(aLocal) * 1.9 : (o.celebrate ? 0 : 1.7);
  const lookY = aiming ? Math.sin(aLocal) * 1.9 : (walking ? 0.7 : o.celebrate ? -1.2 : 0);
  const eyeY = -30.4;
  const wide = (o.hurt > 0.1 || airborne) ? 1.14 : 1;
  for (const ex of [4.1, 10]) {
    ctx.fillStyle = 'rgba(116,62,30,.4)'; ell(ctx, ex, eyeY + 0.9, 3.7 * wide, 4.5 * blink * wide); ctx.fill();
    ctx.fillStyle = '#fff'; ell(ctx, ex, eyeY, 3.5 * wide, 4.4 * blink * wide); ctx.fill();
    ctx.strokeStyle = 'rgba(116,62,30,.5)'; ctx.lineWidth = 1;
    ell(ctx, ex, eyeY, 3.5 * wide, 4.4 * blink * wide); ctx.stroke();
    if (blink > 0.5) {
      if (dead || o.hurt > 0.4) { // olho em X
        ctx.strokeStyle = '#3a2110'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - 1.9, eyeY - 1.9); ctx.lineTo(ex + 1.9, eyeY + 1.9);
        ctx.moveTo(ex + 1.9, eyeY - 1.9); ctx.lineTo(ex - 1.9, eyeY + 1.9);
        ctx.stroke();
      } else {
        const iris = ctx.createRadialGradient(ex + lookX - 0.6, eyeY + lookY - 0.8, 0.4, ex + lookX, eyeY + lookY, 2.3);
        iris.addColorStop(0, '#6d4c2f'); iris.addColorStop(0.55, '#33200f'); iris.addColorStop(1, '#170d05');
        ctx.fillStyle = iris; circ(ctx, ex + lookX, eyeY + lookY, 2.05); ctx.fill();
        ctx.fillStyle = '#fff'; circ(ctx, ex + lookX + 0.72, eyeY + lookY - 0.78, 0.72); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.75)'; circ(ctx, ex + lookX - 0.8, eyeY + lookY + 0.9, 0.38); ctx.fill();
      }
    } else { // pálpebra fechada
      ctx.strokeStyle = '#7a4526'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(ex, eyeY - 1.4, 3, 0.25, Math.PI - 0.25); ctx.stroke();
    }
  }
  ctx.strokeStyle = '#6e3d1e'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
  const lowHp = o.hp != null && o.maxHp && o.hp / o.maxHp < 0.3;
  const browA = dead ? 0.7 : aiming ? 0.55 : lowHp ? -0.5 : o.celebrate ? -0.35 : 0.1;
  ctx.beginPath(); ctx.moveTo(1.6, eyeY - 5.4 + browA * 2.2); ctx.lineTo(7.2, eyeY - 6 - browA); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, eyeY - 6 - browA); ctx.lineTo(13.4, eyeY - 5.4 + browA * 2.2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,116,104,.5)'; ell(ctx, 12.9, -25.2, 2.8, 1.8); ctx.fill(); // bochecha
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ell(ctx, 12.4, -25.8, 1.4, 0.8); ctx.fill();
  // boca
  ctx.strokeStyle = '#7e3f1e'; ctx.lineWidth = 1.9;
  ctx.beginPath();
  if (dead) { ctx.moveTo(7.6, -21.8); ctx.quadraticCurveTo(9.8, -23.4, 12, -21.8); }       // língua de fora vem abaixo
  else if (o.hurt > 0.2 || airborne) ctx.arc(9.8, -21.4, 2.5, 0, 6.2832);                  // "o" de dor/susto
  else if (o.celebrate) ctx.arc(9.6, -23.6, 3.8, Math.PI * 0.05, Math.PI * 0.95);          // gargalhada
  else if (aiming) { ctx.moveTo(7.4, -22.2); ctx.lineTo(12.8, -22.8); }                     // concentrada
  else if (lowHp) ctx.arc(9.9, -19.4, 3.1, Math.PI * 1.15, Math.PI * 1.85);                 // triste
  else ctx.arc(9.5, -24.4, 3.6, Math.PI * 0.12, Math.PI * 0.82);                            // sorriso
  ctx.stroke();
  if (!dead && (o.hurt > 0.2 || airborne)) { ctx.fillStyle = '#7c3524'; circ(ctx, 9.8, -21.4, 2.3); ctx.fill(); }
  if (o.celebrate) { ctx.fillStyle = '#7c3524'; ctx.beginPath(); ctx.arc(9.6, -23.6, 3.5, Math.PI * 0.08, Math.PI * 0.92); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff8a80'; ell(ctx, 9.6, -20.6, 2.2, 1.2); ctx.fill(); }
  if (dead) { ctx.fillStyle = '#ff8a80'; ell(ctx, 11.6, -20.2, 1.9, 2.8, 0.35); ctx.fill(); } // língua

  // arma em cena + braço da frente (dois braços segurando)
  if (aiming && raise > 0.03 && pose !== 'shoulder') {
    const swingA = o.swing != null && pose === 'melee'
      ? aLocal - 1.9 + o.swing * o.swing * 3.1 : aLocal;
    ctx.save();
    ctx.globalAlpha *= Math.min(1, raise * 2.4);
    drawHeldWeapon(ctx, o.weapon, hx, hy, swingA, t,
      { recoil: o.recoil || 0, pump: o.pump || 0, color: col, digging: o.digAngle != null, fuse: o.fuse });
    ctx.restore();
  }
  if (aiming && twoHands) { const [bx, by] = hand2(); ctx.fillStyle = skinD; circ(ctx, bx, by, 3.1); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; circ(ctx, bx - 0.8, by - 0.9, 1.1); ctx.fill(); }
  ctx.strokeStyle = skinD; ctx.lineWidth = 4.8; ctx.lineCap = 'round';
  if (o.celebrate) {
    ctx.beginPath(); ctx.moveTo(7, -17); ctx.quadraticCurveTo(15, -30, 17, -43 + Math.sin(t * 14 + 1) * 3); ctx.stroke();
    ctx.fillStyle = skin; circ(ctx, 17, -43 + Math.sin(t * 14 + 1) * 3, 3.4); ctx.fill();
  } else if (aiming) {
    ctx.beginPath(); ctx.moveTo(7, -16.5);
    ctx.quadraticCurveTo(7 + (hx - 7) * 0.55, -14 + (hy + 16.5) * 0.35, hx, hy); ctx.stroke();
    ctx.fillStyle = skin; circ(ctx, hx, hy, 3.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; circ(ctx, hx - 0.9, hy - 1, 1.2); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(7, -15.5); ctx.quadraticCurveTo(13.4, -11 + armSwing * 0.4, 15, -6 + armSwing); ctx.stroke();
    ctx.fillStyle = skin; circ(ctx, 15, -6 + armSwing, 3.2); ctx.fill();
  }

  // estados por flags
  const flags = o.flags || 0;
  if (flags & 16) { // paraquedas abrindo e balançando com o vento
    const open = o.chuteOpen == null ? 1 : Math.max(0.06, Math.min(1, o.chuteOpen));
    const sway = Math.sin(t * 1.9 + (o.seed || 0)) * 0.14 * open;
    ctx.save(); ctx.translate(2, -30); ctx.rotate(sway);
    const cw = 24 * (0.35 + 0.65 * open), ch = 13 * open + 2;
    ctx.strokeStyle = 'rgba(60,50,40,.85)'; ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-cw, -26); ctx.lineTo(-2, 0); ctx.moveTo(cw, -26); ctx.lineTo(4, 0);
    ctx.moveTo(-cw * 0.45, -26 - ch * 0.7); ctx.lineTo(0, 0); ctx.moveTo(cw * 0.45, -26 - ch * 0.7); ctx.lineTo(2, 0);
    ctx.stroke();
    const cg = ctx.createLinearGradient(-cw, 0, cw, 0);
    cg.addColorStop(0, colD); cg.addColorStop(0.5, colL); cg.addColorStop(1, colD);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-cw, -26);
    ctx.quadraticCurveTo(-cw * 0.7, -26 - ch * 1.9, 0, -27 - ch * 1.9);
    ctx.quadraticCurveTo(cw * 0.7, -26 - ch * 1.9, cw, -26);
    ctx.quadraticCurveTo(cw * 0.55, -21.5, cw * 0.28, -25.4);
    ctx.quadraticCurveTo(0, -20.8, -cw * 0.28, -25.4);
    ctx.quadraticCurveTo(-cw * 0.55, -21.5, -cw, -26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.beginPath();
    ctx.moveTo(-cw * 0.34, -25.8);
    ctx.quadraticCurveTo(-cw * 0.2, -26 - ch * 1.86, 0, -27 - ch * 1.9);
    ctx.quadraticCurveTo(cw * 0.2, -26 - ch * 1.86, cw * 0.34, -25.8);
    ctx.quadraticCurveTo(0, -21.6, -cw * 0.34, -25.8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (flags & 32) { // jetpack com chama, inclinação e medidor de combustível
    ctx.fillStyle = '#546e7a'; rr(ctx, -17, -31, 9, 18, 3.4); ctx.fill();
    ctx.fillStyle = '#90a4ae'; rr(ctx, -16, -30, 3.4, 16, 1.7); ctx.fill();
    ctx.fillStyle = '#c62828'; rr(ctx, -17, -31, 9, 4.4, 2.2); ctx.fill();
    ctx.fillStyle = '#37474f'; poly(ctx, [[-16.6, -13], [-8.4, -13], [-10, -8.6], [-15, -8.6]]); ctx.fill(); // bocal
    const fl = 12 + Math.sin(t * 42) * 4.6 + Math.abs(o.vy || 0) * 0.012;
    const g = ctx.createLinearGradient(0, -9, 0, -9 + fl + 9);
    g.addColorStop(0, '#fff9c4'); g.addColorStop(0.35, '#ffb300'); g.addColorStop(0.75, '#f4511e'); g.addColorStop(1, 'rgba(244,81,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-15.8, -9); ctx.quadraticCurveTo(-12.5, -9 + fl, -12.4, -9 + fl + 9);
    ctx.quadraticCurveTo(-12.2, -9 + fl, -9.2, -9); ctx.closePath(); ctx.fill();
    if (o.jetFuel != null) { // medidor ao lado da minhoca
      const p = Math.max(0, Math.min(1, o.jetFuel));
      ctx.fillStyle = 'rgba(10,30,38,.72)'; rr(ctx, 17, -34, 6.4, 30, 3.2); ctx.fill();
      ctx.fillStyle = p > 0.3 ? '#ffb300' : '#ef5350';
      if (p > 0.02) { rr(ctx, 18.2, -34 + 28.6 * (1 - p) + 0.7, 4, 28.6 * p - 1.4 + 1.4, 2); ctx.fill(); }
      ctx.fillStyle = '#fff'; circ(ctx, 20.2, -37.4, 2); ctx.fill();
    }
  }
  if (flags & 4) { // veneno: bolhas + nuvem verde
    ctx.fillStyle = 'rgba(104,196,52,.26)'; ell(ctx, 2, -19, 14.5, 20.5); ctx.fill();
    ctx.fillStyle = 'rgba(140,230,70,.8)';
    for (let i = 0; i < 4; i++) { const p = (t * 0.65 + i / 4) % 1; circ(ctx, -5 + i * 5.4, -6 - p * 34, 1.8 + p * 2.6); ctx.fill(); }
    ctx.fillStyle = 'rgba(90,180,50,.55)'; ell(ctx, 6, -27, 5.4, 3.4); ctx.fill(); // rosto esverdeado
  }
  if (flags & 8) { // pegando fogo
    for (let i = 0; i < 4; i++) {
      const fx = -7 + i * 6, fh = 14 + Math.sin(t * 17 + i * 2.1) * 5.4;
      const g = ctx.createLinearGradient(0, -6, 0, -6 - fh);
      g.addColorStop(0, 'rgba(255,170,0,.92)'); g.addColorStop(0.6, 'rgba(244,90,20,.8)'); g.addColorStop(1, 'rgba(220,40,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(fx - 4.4, -5);
      ctx.quadraticCurveTo(fx + Math.sin(t * 13 + i) * 2.4, -6 - fh * 0.6, fx, -6 - fh);
      ctx.quadraticCurveTo(fx + 4.4, -6 - fh * 0.45, fx + 4.4, -5); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

// avião do ataque aéreo / búnquer atravessando o céu (origem no centro)
export function drawPlane(ctx, x, y, dir, t, kind) {
  const f = dir < 0 ? -1 : 1;
  ctx.save(); ctx.translate(x, y + Math.sin(t * 2.2) * 3); ctx.scale(f, 1);
  ctx.rotate(Math.sin(t * 1.7) * 0.03);
  // rastro de condensação
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-64, 4); ctx.quadraticCurveTo(-130, 8, -210, 2 + Math.sin(t * 3) * 4); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(-70, 7); ctx.quadraticCurveTo(-140, 13, -220, 7); ctx.stroke();
  // fuselagem pintada
  const g = ctx.createLinearGradient(0, -17, 0, 15);
  g.addColorStop(0, '#b8c8d2'); g.addColorStop(0.45, '#7e97a6'); g.addColorStop(1, '#4e6575');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-62, -4); ctx.quadraticCurveTo(-66, -13, -50, -14);
  ctx.lineTo(28, -15); ctx.quadraticCurveTo(58, -13, 68, -3);
  ctx.quadraticCurveTo(70, 4, 56, 8); ctx.lineTo(-38, 11);
  ctx.quadraticCurveTo(-60, 10, -62, -4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(ctx, 8, -11.5, 34, 3.6); ctx.fill();
  // asa principal (atrás e frente p/ volume)
  ctx.fillStyle = '#5d7686';
  poly(ctx, [[-8, 6], [16, 6], [30, 34], [8, 36]]); ctx.fill();
  ctx.fillStyle = '#8fa9ba';
  poly(ctx, [[-4, -8], [18, -9], [34, -34], [14, -36]]); ctx.fill();
  ctx.fillStyle = '#c62828'; poly(ctx, [[14, -36], [34, -34], [31, -27], [17, -28.4]]); ctx.fill();
  // cauda
  ctx.fillStyle = '#5d7686'; poly(ctx, [[-58, -10], [-76, -34], [-62, -36], [-44, -13]]); ctx.fill();
  ctx.fillStyle = '#c62828'; poly(ctx, [[-76, -34], [-62, -36], [-57, -27], [-70, -25]]); ctx.fill();
  ctx.fillStyle = '#6d8799'; poly(ctx, [[-56, 6], [-74, 20], [-60, 22], [-42, 10]]); ctx.fill();
  // cabine + janelas
  const glass = ctx.createLinearGradient(0, -16, 0, -4);
  glass.addColorStop(0, 'rgba(205,242,252,.97)'); glass.addColorStop(1, 'rgba(96,164,200,.94)');
  ctx.fillStyle = glass; ell(ctx, 40, -9, 15, 7, -0.12); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.65)'; ell(ctx, 45, -12, 6.4, 2.6, -0.4); ctx.fill();
  ctx.fillStyle = '#33505f';
  for (let i = 0; i < 6; i++) { circ(ctx, -30 + i * 11, -5.4, 2.7); ctx.fill(); }
  ctx.fillStyle = '#c62828'; ctx.fillRect(-46, 1.4, 96, 4.6); // faixa
  // hélice girando (borrão) + motor
  ctx.fillStyle = '#37474f'; ell(ctx, 66, -2, 6, 10); ctx.fill();
  const blur = Math.abs(Math.sin(t * 48));
  ctx.strokeStyle = `rgba(38,48,56,${0.32 + blur * 0.42})`; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(71, -26); ctx.lineTo(71, 22); ctx.stroke();
  ctx.strokeStyle = 'rgba(38,48,56,.18)'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(71, -23); ctx.lineTo(71, 19); ctx.stroke();
  ctx.fillStyle = '#ffd54f'; circ(ctx, 71, -2, 3.6); ctx.fill();
  // bombas sob a asa (airstrike) / míssil do búnquer
  if (kind === 'bunker') {
    ctx.save(); ctx.translate(2, 15); ctx.rotate(0.06);
    ctx.fillStyle = '#546e7a'; rr(ctx, -26, -5, 44, 10, 5); ctx.fill();
    ctx.fillStyle = '#78909c'; poly(ctx, [[18, -5], [30, 0], [18, 5]]); ctx.fill();
    ctx.fillStyle = '#c62828'; ctx.fillRect(6, -5, 5, 10);
    ctx.restore();
  } else {
    for (let i = 0; i < 3; i++) {
      const bx = -26 + i * 24;
      ctx.fillStyle = '#455a64'; ell(ctx, bx, 14.5, 11, 5.4); ctx.fill();
      ctx.fillStyle = '#607d8b'; poly(ctx, [[bx - 11, 11], [bx - 17, 7], [bx - 15, 15], [bx - 17, 22], [bx - 11, 18]]); ctx.fill();
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(bx + 3, 9.4, 3.6, 10.2);
    }
  }
  ctx.restore();
}

// túmulo onde a minhoca morreu
export function drawGrave(ctx, x, y, color, alpha, rise) {
  const r = rise == null ? 1 : Math.max(0, Math.min(1, rise));
  ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.translate(x, y);
  // monte de terra fresca (cresce junto com a lápide)
  ctx.fillStyle = 'rgba(96,70,42,.95)';
  ell(ctx, 0, 1.5, 17 * r + 3, 5.4 * r + 1); ctx.fill();
  ctx.fillStyle = 'rgba(128,96,58,.9)';
  ell(ctx, -6, 0.4, 9 * r + 2, 3.6 * r + 0.8); ctx.fill();
  ell(ctx, 7, 0.8, 8 * r + 2, 3.2 * r + 0.8); ctx.fill();
  ctx.translate(0, (1 - r) * 26); ctx.rotate((1 - r) * 0.06);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ell(ctx, 0, 1, 13, 3.6); ctx.fill();
  ctx.fillStyle = '#9aa5ad';
  ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-9, -15); ctx.arc(0, -15, 9, Math.PI, 0); ctx.lineTo(9, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7c8891'; ctx.beginPath(); ctx.moveTo(3, 0); ctx.lineTo(3, -23); ctx.arc(0, -15, 9, -Math.PI / 2, 0); ctx.lineTo(9, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(50,60,66,.7)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-4, -17); ctx.lineTo(4, -17); ctx.moveTo(0, -21); ctx.lineTo(0, -12); ctx.stroke();
  ctx.fillStyle = color; circ(ctx, 0, -6.5, 2.6); ctx.fill(); // flor da cor da equipe
  ctx.fillStyle = '#fff'; circ(ctx, 0, -6.5, 1.1); ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- veículos
// origem no centro da base (chão). facing 1|-1. hp/maxHp opcionais.
// opts: {wheelRot, aimAngle (local, já espelhado p/ frente), recoil, flash,
//        damage (0..1), boost, hatch (0..1 escotilha abrindo), speed}
export function drawVehicle(ctx, kind, x, y, facing, t, hp, maxHp, driverColor, opts = {}) {
  const f = facing < 0 ? -1 : 1;
  ctx.save(); ctx.translate(x, y); ctx.scale(f, 1);
  const dmg = opts.damage || 0;
  const wheel = (wx, wy, r) => { // roda girando sobre o sprite/procedural
    ctx.save(); ctx.translate(wx, wy); ctx.rotate(opts.wheelRot || 0);
    ctx.fillStyle = 'rgba(24,24,24,.88)'; circ(ctx, 0, 0, r); ctx.fill();
    ctx.strokeStyle = 'rgba(176,190,197,.85)'; ctx.lineWidth = Math.max(1.8, r * 0.24); ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { const a = i * 2.094;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
      ctx.lineTo(-Math.cos(a) * r * 0.72, -Math.sin(a) * r * 0.72); ctx.stroke(); }
    ctx.fillStyle = '#78909c'; circ(ctx, 0, 0, r * 0.28); ctx.fill();
    ctx.restore();
  };
  const muzzle = (mx, my, a) => { // clarão + fumaça do canhão
    if (!opts.flash) return;
    ctx.save(); ctx.translate(mx, my); ctx.rotate(a);
    const fl = 26 + opts.flash * 30;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, fl);
    g.addColorStop(0, 'rgba(255,250,210,.98)'); g.addColorStop(0.4, 'rgba(255,180,60,.9)');
    g.addColorStop(1, 'rgba(244,81,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(fl, 0); ctx.lineTo(0, 7);
    ctx.lineTo(fl * 0.4, 3); ctx.lineTo(fl * 0.55, 13); ctx.lineTo(fl * 0.18, 4);
    ctx.lineTo(fl * 0.3, -12); ctx.lineTo(fl * 0.1, -4); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  const spriteOk = kind === 'tank'
    ? (drawSpriteRegion(ctx, 'tank', 0, 3, 158, 0, 0, 0.625, 1) &&
       drawSpriteRegion(ctx, 'tank', 0, 3, 158, 0.625, 0.44, 1, 1))
    : kind === 'car' ? drawSprite(ctx, 'car', 0, 3, 148) : false;
  if (spriteOk) {
    if (kind === 'tank') {
      // lagartas girando (rodas de apoio sobre o sprite)
      for (let i = 0; i < 6; i++) wheel(-58 + i * 20, -10, 7.6);
      // canhão seguindo a mira, com recuo e clarão (sprite sem canhão fixo)
      const a = opts.aimAngle == null ? -0.12 : opts.aimAngle;
      const rec = (opts.recoil || 0) * 9;
      ctx.save(); ctx.translate(14 - Math.cos(a) * rec, -48 - Math.sin(a) * rec); ctx.rotate(a);
      const cg = ctx.createLinearGradient(0, -6, 0, 6);
      cg.addColorStop(0, '#c9a92e'); cg.addColorStop(0.55, '#9a7d1e'); cg.addColorStop(1, '#6d5712');
      ctx.fillStyle = cg; rr(ctx, -10, -5.4, 68, 10.8, 4.6); ctx.fill();
      ctx.fillStyle = '#5d4a12'; rr(ctx, 48, -7.4, 14, 14.8, 3.4); ctx.fill();
      ctx.fillStyle = '#241a04'; circ(ctx, 62, 0, 4.6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(ctx, -6, -4.6, 50, 2.8, 1.4); ctx.fill();
      ctx.fillStyle = '#8a6d1c'; ell(ctx, -8, 0, 9, 8.6); ctx.fill(); // mantelete
      ctx.restore();
      muzzle(14 + Math.cos(a) * 68, -48 + Math.sin(a) * 68, a);
      // escotilha abrindo p/ entrar/sair
      if (opts.hatch) { ctx.save(); ctx.translate(-24, -62); ctx.rotate(-opts.hatch * 1.9);
        ctx.fillStyle = '#8a6d1c'; ell(ctx, 9, 0, 10, 3.6); ctx.fill(); ctx.restore(); }
    } else {
      wheel(-42, -14, 13.5); wheel(42, -14, 13.5);
      if (opts.boost) { // chama do turbo atrás
        const fl = 34 + Math.sin(t * 46) * 11;
        const g = ctx.createLinearGradient(-70, 0, -70 - fl, 0);
        g.addColorStop(0, '#fff9c4'); g.addColorStop(0.4, '#ffb300'); g.addColorStop(1, 'rgba(244,81,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(-68, -26); ctx.lineTo(-70 - fl, -17); ctx.lineTo(-68, -8); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) { ctx.beginPath();
          ctx.moveTo(-76, -30 + i * 13); ctx.lineTo(-76 - 26 - (t * 220 + i * 17) % 30, -30 + i * 13); ctx.stroke(); }
      }
    }
    if (driverColor) { const hy = kind === 'tank' ? -72 : -52; ctx.fillStyle = '#f4b183'; circ(ctx, -4, hy, 8); ctx.fill(); ctx.fillStyle = driverColor; ctx.beginPath(); ctx.arc(-4, hy - 1, 8.4, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2b1a10'; circ(ctx, 1.4, hy - 0.6, 1.5); ctx.fill(); }
  } else if (kind === 'tank') {
    ctx.fillStyle = '#37474f'; rr(ctx, -46, -20, 92, 20, 10); ctx.fill();           // lagartas
    ctx.fillStyle = '#263238';
    for (let i = 0; i < 6; i++) { circ(ctx, -36 + i * 14.5, -10, 6.4); ctx.fill(); }
    ctx.fillStyle = '#78909c';
    for (let i = 0; i < 6; i++) { circ(ctx, -36 + i * 14.5, -10, 2.6); ctx.fill(); }
    const g = ctx.createLinearGradient(0, -46, 0, -16);
    g.addColorStop(0, '#d8b93e'); g.addColorStop(1, '#9a7d1e');
    ctx.fillStyle = g;
    poly(ctx, [[-44, -18], [-34, -34], [30, -34], [46, -18]]); ctx.fill();          // casco
    ctx.fillStyle = '#c9a92e'; rr(ctx, -20, -52, 44, 20, 8); ctx.fill();             // torre
    ctx.fillStyle = '#8a6d1c'; rr(ctx, 20, -47, 52, 8, 4); ctx.fill();               // canhão
    ctx.fillStyle = '#5d4a12'; rr(ctx, 62, -49, 12, 12, 3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; rr(ctx, -16, -50, 30, 5, 2.5); ctx.fill();
    if (driverColor) { ctx.fillStyle = '#f4b183'; circ(ctx, -2, -54, 8); ctx.fill(); ctx.fillStyle = driverColor; ctx.beginPath(); ctx.arc(-2, -55, 8.4, Math.PI, 0); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = '#ffd54f'; circ(ctx, 40, -26, 3.4); ctx.fill();                  // farol
  } else if (kind === 'heli') {
    const bobY = Math.sin(t * 2.6) * 2.4;
    ctx.translate(0, bobY - 6);
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-18, -12); ctx.lineTo(-24, 0); ctx.moveTo(20, -12); ctx.lineTo(26, 0); ctx.moveTo(-34, 1); ctx.lineTo(36, 1); ctx.stroke(); // patins
    ctx.fillStyle = '#c62828';
    poly(ctx, [[-14, -30], [-72, -38], [-76, -28], [-16, -18]]); ctx.fill();        // cauda
    ctx.fillStyle = '#8e1414'; poly(ctx, [[-76, -46], [-66, -34], [-78, -26]]); ctx.fill();
    const rot = Math.sin(t * 55) * 0.9;                                              // rotor traseiro
    ctx.strokeStyle = 'rgba(40,40,40,.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-74, -36 - 11 * Math.cos(rot)); ctx.lineTo(-74, -36 + 11 * Math.cos(rot)); ctx.stroke();
    const g = ctx.createLinearGradient(0, -58, 0, -8);
    g.addColorStop(0, '#ef5350'); g.addColorStop(1, '#b71c1c');
    ctx.fillStyle = g; ell(ctx, 4, -32, 40, 25); ctx.fill();                         // cabine
    const glass = ctx.createLinearGradient(0, -54, 0, -26);
    glass.addColorStop(0, 'rgba(190,235,250,.95)'); glass.addColorStop(1, 'rgba(90,160,200,.9)');
    ctx.fillStyle = glass; ell(ctx, 20, -38, 21, 16, -0.15); ctx.fill();
    if (driverColor) { ctx.fillStyle = '#f4b183'; circ(ctx, 16, -38, 7.5); ctx.fill(); ctx.fillStyle = driverColor; ctx.beginPath(); ctx.arc(16, -39, 7.8, Math.PI, 0); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(ctx, 28, -46, 9, 4.5, -0.5); ctx.fill();
    ctx.fillStyle = '#37474f'; rr(ctx, -3, -62, 12, 8, 2); ctx.fill();
    const blur = Math.abs(Math.sin(t * 40));
    ctx.strokeStyle = `rgba(50,50,50,${0.35 + blur * 0.4})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-58, -63); ctx.lineTo(64, -63); ctx.stroke();       // rotor principal
    ctx.strokeStyle = 'rgba(50,50,50,.18)'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(-52, -61); ctx.lineTo(58, -61); ctx.stroke();
    // vento do rotor p/ baixo + luz piscante + lançador seguindo a mira
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) { const wx = -44 + i * 28 + Math.sin(t * 9 + i * 2) * 5;
      ctx.beginPath(); ctx.moveTo(wx, -2); ctx.quadraticCurveTo(wx - 4, 6, wx - 10, 10); ctx.stroke(); }
    ctx.fillStyle = Math.sin(t * 9) > 0.4 ? '#ff1744' : '#7f0000'; circ(ctx, -72, -40, 3.2); ctx.fill();
    const ha = opts.aimAngle == null ? 0.25 : opts.aimAngle;
    ctx.save(); ctx.translate(26, -14); ctx.rotate(ha);
    ctx.fillStyle = '#37474f'; rr(ctx, 0, -4.6, 34, 9.2, 3.6); ctx.fill();
    ctx.fillStyle = '#111'; circ(ctx, 34, 0, 3.6); ctx.fill();
    ctx.restore();
    muzzle(26 + Math.cos(ha) * 38, -14 + Math.sin(ha) * 38, ha);
  } else if (kind === 'car') {
    const g = ctx.createLinearGradient(0, -46, 0, -8);
    g.addColorStop(0, '#42a5f5'); g.addColorStop(1, '#1565c0');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-48, -12); ctx.quadraticCurveTo(-50, -26, -36, -28);
    ctx.quadraticCurveTo(-26, -46, -6, -47); ctx.lineTo(16, -47);
    ctx.quadraticCurveTo(32, -46, 40, -30); ctx.quadraticCurveTo(52, -27, 50, -12);
    ctx.closePath(); ctx.fill();
    const glass = ctx.createLinearGradient(0, -46, 0, -28);
    glass.addColorStop(0, 'rgba(200,240,252,.95)'); glass.addColorStop(1, 'rgba(110,180,215,.9)');
    ctx.fillStyle = glass;
    poly(ctx, [[-22, -30], [-13, -44], [2, -44], [2, -30]]); ctx.fill();
    poly(ctx, [[6, -30], [6, -44], [15, -44], [28, -30]]); ctx.fill();
    if (driverColor) { ctx.fillStyle = '#f4b183'; circ(ctx, -6, -36, 6.6); ctx.fill(); ctx.fillStyle = driverColor; ctx.beginPath(); ctx.arc(-6, -37, 6.9, Math.PI, 0); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,.55)'; rr(ctx, -44, -25, 84, 4, 2); ctx.fill();
    ctx.fillStyle = '#fff59d'; ell(ctx, 47, -20, 4.5, 3.4); ctx.fill();
    ctx.fillStyle = '#ef5350'; ell(ctx, -47, -20, 4, 3.2); ctx.fill();
    for (const wx of [-30, 30]) {
      ctx.fillStyle = '#212121'; circ(ctx, wx, -11, 11.5); ctx.fill();
      ctx.fillStyle = '#b0bec5'; circ(ctx, wx, -11, 5.6); ctx.fill();
      ctx.fillStyle = '#607d8b'; circ(ctx, wx, -11, 2.2); ctx.fill();
    }
  } else { // mech
    const step = Math.sin((opts.wheelRot || 0) * 2.2 + t * (Math.abs(opts.speed || 0) > 8 ? 0 : 1.2)) * (Math.abs(opts.speed || 0) > 8 ? 5 : 1.6);
    ctx.strokeStyle = '#455a64'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -38); ctx.lineTo(-18, -18); ctx.lineTo(-16, -2 + step * 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(10, -38); ctx.lineTo(20, -18); ctx.lineTo(18, -2 - step * 0.4); ctx.stroke();
    ctx.fillStyle = '#37474f'; rr(ctx, -27, -6 + step * 0.4, 22, 7, 3); ctx.fill(); rr(ctx, 7, -6 - step * 0.4, 22, 7, 3); ctx.fill();
    const g = ctx.createLinearGradient(0, -92, 0, -36);
    g.addColorStop(0, '#90a4ae'); g.addColorStop(1, '#546e7a');
    ctx.fillStyle = g; rr(ctx, -24, -90, 50, 56, 12); ctx.fill();                    // torso
    ctx.fillStyle = '#37474f'; rr(ctx, -24, -52, 50, 8, 3); ctx.fill();
    const glass = ctx.createLinearGradient(0, -88, 0, -62);
    glass.addColorStop(0, 'rgba(190,235,250,.95)'); glass.addColorStop(1, 'rgba(80,150,195,.9)');
    ctx.fillStyle = glass; rr(ctx, -14, -86, 32, 24, 8); ctx.fill();                 // visor
    if (driverColor) { ctx.fillStyle = '#f4b183'; circ(ctx, 2, -73, 7.6); ctx.fill(); ctx.fillStyle = driverColor; ctx.beginPath(); ctx.arc(2, -74, 7.9, Math.PI, 0); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,.5)'; rr(ctx, -11, -84, 14, 5, 2.5); ctx.fill();
    ctx.fillStyle = '#ff7043'; circ(ctx, 16, -56, 4); ctx.fill();                    // luz
    const ma = opts.aimAngle == null ? -0.1 : opts.aimAngle;
    const mrec = (opts.recoil || 0) * 8;
    ctx.strokeStyle = '#455a64'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(24, -78);
    ctx.lineTo(24 + Math.cos(ma) * 22, -78 + Math.sin(ma) * 22); ctx.stroke();        // braço-canhão
    ctx.save(); ctx.translate(24 + Math.cos(ma) * (22 - mrec), -78 + Math.sin(ma) * (22 - mrec)); ctx.rotate(ma);
    ctx.fillStyle = '#263238'; rr(ctx, 0, -6.5, 38, 13, 5); ctx.fill();
    ctx.fillStyle = '#455a64'; rr(ctx, 0, -6.5, 38, 4, 2); ctx.fill();
    ctx.fillStyle = '#ff7043'; ctx.fillRect(24, -6.5, 5, 13);
    ctx.fillStyle = '#111'; circ(ctx, 38, 0, 5); ctx.fill();
    ctx.restore();
    muzzle(24 + Math.cos(ma) * 64, -78 + Math.sin(ma) * 64, ma);
    ctx.beginPath(); ctx.moveTo(-24, -78); ctx.lineTo(-38, -54); ctx.stroke();
    ctx.fillStyle = '#607d8b'; circ(ctx, -39, -50, 8); ctx.fill();                   // garra
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-16, -90); ctx.lineTo(-24, -108); ctx.stroke();
    ctx.fillStyle = '#ef5350'; circ(ctx, -24, -109, 3); ctx.fill();
  }
  if (dmg > 0.25) { // marcas de dano: escurecido + rachaduras + faíscas
    ctx.fillStyle = `rgba(24,20,16,${(dmg - 0.25) * 0.55})`;
    ell(ctx, 0, kind === 'mech' ? -58 : -30, kind === 'mech' ? 30 : 52, kind === 'mech' ? 38 : 26); ctx.fill();
    ctx.strokeStyle = 'rgba(16,12,8,.75)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const sx = -26 + i * 24, sy = kind === 'mech' ? -78 + i * 9 : -46 + i * 8;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 9, sy + 12); ctx.lineTo(sx + 3, sy + 20); ctx.stroke();
    }
    if (dmg > 0.55 && Math.sin(t * 23) > 0.55) {
      ctx.fillStyle = '#ffe082';
      const ex = Math.sin(t * 31) * 30, ey = (kind === 'mech' ? -70 : -42) + Math.cos(t * 27) * 9;
      circ(ctx, ex, ey, 2.6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,224,130,.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ex - 7, ey + 4); ctx.lineTo(ex, ey); ctx.lineTo(ex + 6, ey + 6); ctx.stroke();
    }
  }
  ctx.restore();
  if (hp != null && maxHp && hp < maxHp) {
    const w = 56, p = Math.max(0, hp / maxHp);
    ctx.fillStyle = 'rgba(10,30,38,.75)'; rr(ctx, x - w / 2, y - (kind === 'mech' ? 122 : 74), w, 7, 3.5); ctx.fill();
    ctx.fillStyle = p > 0.45 ? '#7ed957' : (p > 0.2 ? '#ffb300' : '#ef5350');
    if (p > 0) { rr(ctx, x - w / 2 + 1, y - (kind === 'mech' ? 122 : 74) + 1, (w - 2) * p, 5, 2.5); ctx.fill(); }
  }
}

// ---------------------------------------------------------------- construções
// b:{x,y (canto sup. esq.),w,h,kind}. front=true desenha só a fachada (pode ir translúcida).
export function drawBuilding(ctx, b, theme, occupied, front, t) {
  const { x, y, w, h } = b;
  ctx.save();
  if (front && occupied) ctx.globalAlpha = 0.52;
  if (front && (b.kind === 'bus' || b.kind === 'ruin' || b.kind === 'palace')) {
    // fundação de terra/pedras integrando a construção ao terreno
    ctx.fillStyle = 'rgba(74,62,40,.85)';
    ctx.beginPath(); ctx.ellipse(x + w / 2, y + h + 8, w * 0.52, 17, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(112,96,62,.9)';
    for (let i = 0; i < 9; i++) { const rx = x + w * (0.08 + hash2(i, w | 0) * 0.84); ell(ctx, rx, y + h + 4 + hash2(i, 3) * 9, 13 + hash2(i, 5) * 17, 6.5); ctx.fill(); }
    ctx.fillStyle = 'rgba(20,26,18,.3)'; ell(ctx, x + w / 2, y + h + 4, w * 0.46, 10); ctx.fill();
    const sw = b.kind === 'bus' ? Math.max(w * 0.98, h * 2.1) : b.kind === 'ruin' ? Math.max(w * 0.94, h * 1.02) : Math.max(w * 0.82, h * 1.02);
    if (drawSprite(ctx, b.kind, x + w / 2, y + h + 7, sw)) {
      // integração: pedras caídas e vegetação/neve quebrando as bordas retas
      const snow = theme === THEMES.neve;
      for (let i = 0; i < 11; i++) {
        const side = i % 2 ? 1 : -1;
        const ex = x + w / 2 + side * sw * (0.44 + hash2(i, 31) * 0.07);
        const ey = y + h - hash2(i, 32) * h * 0.5;
        ctx.fillStyle = snow ? 'rgba(240,248,253,.95)' : (i % 3 ? 'rgba(112,108,90,.95)' : 'rgba(84,150,56,.9)');
        ell(ctx, ex, ey, 6 + hash2(i, 33) * 11, 4 + hash2(i, 34) * 6, hash2(i, 35)); ctx.fill();
      }
      for (let i = 0; i < 9; i++) { // monte de terra/neve na base
        const gx = x + w * (0.04 + hash2(i, 41) * 0.92);
        ctx.fillStyle = snow ? 'rgba(255,255,255,.95)' : (i % 2 ? 'rgba(96,168,58,.92)' : 'rgba(122,96,58,.9)');
        ell(ctx, gx, y + h + 6 - hash2(i, 42) * 4, 12 + hash2(i, 43) * 16, 5.5); ctx.fill();
      }
      ctx.restore(); return;
    }
  }
  if (b.kind === 'bus') {
    if (!front) { // interior: piso e bancos
      ctx.fillStyle = '#5d4a26'; ctx.fillRect(x + 4, y + h - 14, w - 8, 14);
      ctx.fillStyle = 'rgba(255,240,200,.16)'; ctx.fillRect(x + 4, y + 8, w - 8, h - 22);
      ctx.fillStyle = '#8a6d3b';
      for (let i = 0; i < Math.floor(w / 46); i++) { rr(ctx, x + 16 + i * 46, y + h - 34, 30, 20, 4); ctx.fill(); }
      return ctx.restore();
    }
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#f2d24b'); g.addColorStop(0.55, '#dfb52e'); g.addColorStop(1, '#b98f1d');
    ctx.fillStyle = g; rr(ctx, x, y, w, h, Math.min(26, h * 0.3)); ctx.fill();
    ctx.strokeStyle = 'rgba(110,80,10,.55)'; ctx.lineWidth = 2.4; rr(ctx, x, y, w, h, Math.min(26, h * 0.3)); ctx.stroke();
    ctx.fillStyle = '#c9a227'; rr(ctx, x + 6, y + h * 0.52, w - 12, 7, 3.5); ctx.fill(); // faixa
    const winY = y + h * 0.14, winH = h * 0.3, n = Math.max(3, Math.floor(w / 52));
    for (let i = 0; i < n; i++) {
      const wx = x + 14 + i * ((w - 28) / n);
      const glass = ctx.createLinearGradient(0, winY, 0, winY + winH);
      glass.addColorStop(0, 'rgba(200,238,250,.95)'); glass.addColorStop(1, 'rgba(96,160,190,.92)');
      ctx.fillStyle = glass; rr(ctx, wx, winY, (w - 28) / n - 9, winH, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; poly(ctx, [[wx + 4, winY + winH - 3], [wx + 14, winY + 3], [wx + 21, winY + 3], [wx + 11, winY + winH - 3]]); ctx.fill();
    }
    ctx.fillStyle = '#8a6d1c'; rr(ctx, x + w - 44, y + h * 0.42, 34, h * 0.5, 5); ctx.fill(); // porta
    ctx.fillStyle = 'rgba(190,230,245,.9)'; rr(ctx, x + w - 40, y + h * 0.46, 26, h * 0.22, 4); ctx.fill();
    ctx.fillStyle = '#fff59d'; circ(ctx, x + w - 8, y + h * 0.62, 5); ctx.fill();
    ctx.fillStyle = '#5d4a26'; rr(ctx, x + w * 0.3, y - 9, w * 0.4, 13, 5); ctx.fill();       // letreiro
    ctx.fillStyle = '#ffe082'; ctx.font = `bold ${Math.max(9, h * 0.11)}px system-ui,sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('MINHOCARIA', x + w / 2, y - 2);
    for (const wx of [x + w * 0.18, x + w * 0.8]) {
      ctx.fillStyle = '#263238'; circ(ctx, wx, y + h - 4, Math.min(17, h * 0.2)); ctx.fill();
      ctx.fillStyle = '#90a4ae'; circ(ctx, wx, y + h - 4, Math.min(8, h * 0.1)); ctx.fill();
    }
    // musgo no teto (ônibus abandonado do mapa rural)
    ctx.fillStyle = '#69b83a';
    for (let i = 0; i < 9; i++) { const mx = x + 12 + hash2(i, 7) * (w - 24); ell(ctx, mx, y + 3, 13 + hash2(i, 3) * 16, 6); ctx.fill(); }
  } else if (b.kind === 'palace') {
    if (!front) {
      ctx.fillStyle = 'rgba(255,236,200,.2)'; ctx.fillRect(x + 6, y + h * 0.3, w - 12, h * 0.7);
      ctx.fillStyle = '#6d5a43'; ctx.fillRect(x + 4, y + h - 12, w - 8, 12);
      ctx.fillStyle = 'rgba(255,190,90,.5)';
      for (let i = 0; i < 3; i++) { circ(ctx, x + w * (0.25 + i * 0.25), y + h * 0.55, 7 + Math.sin((t || 0) * 3 + i) * 1.2); ctx.fill(); }
      return ctx.restore();
    }
    const wall = ctx.createLinearGradient(0, y, 0, y + h);
    wall.addColorStop(0, '#f3e5cf'); wall.addColorStop(1, '#cbb493');
    ctx.fillStyle = wall; rr(ctx, x + w * 0.08, y + h * 0.34, w * 0.84, h * 0.66, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(120,95,60,.5)'; ctx.lineWidth = 2; rr(ctx, x + w * 0.08, y + h * 0.34, w * 0.84, h * 0.66, 6); ctx.stroke();
    // torres laterais + cúpulas cebola douradas
    const dome = (cx, baseY, s) => {
      ctx.fillStyle = '#e8dcc4'; rr(ctx, cx - 15 * s, baseY, 30 * s, h * 0.4, 4); ctx.fill();
      const g = ctx.createLinearGradient(cx - 20 * s, 0, cx + 20 * s, 0);
      g.addColorStop(0, '#b8860b'); g.addColorStop(0.45, '#ffd54f'); g.addColorStop(1, '#c99612');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx - 19 * s, baseY + 2);
      ctx.bezierCurveTo(cx - 21 * s, baseY - 22 * s, cx - 8 * s, baseY - 30 * s, cx, baseY - 52 * s);
      ctx.bezierCurveTo(cx + 8 * s, baseY - 30 * s, cx + 21 * s, baseY - 22 * s, cx + 19 * s, baseY + 2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#8a6408'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, baseY - 52 * s); ctx.lineTo(cx, baseY - 64 * s); ctx.stroke();
      ctx.fillStyle = '#ffd54f'; circ(ctx, cx, baseY - 66 * s, 3.4 * s); ctx.fill();
      ctx.fillStyle = '#7a5c33'; rr(ctx, cx - 5 * s, baseY + h * 0.1, 10 * s, 18 * s, 5 * s); ctx.fill();
    };
    dome(x + w * 0.16, y + h * 0.42, 0.78);
    dome(x + w * 0.84, y + h * 0.42, 0.78);
    dome(x + w * 0.5, y + h * 0.3, 1.18);
    // janelas em arco acesas
    const n = Math.max(3, Math.floor(w / 44));
    for (let i = 0; i < n; i++) {
      const wx = x + w * 0.16 + i * (w * 0.68 / Math.max(1, n - 1));
      ctx.fillStyle = '#ffca6a'; rr(ctx, wx - 7, y + h * 0.52, 14, h * 0.2, 7); ctx.fill();
      ctx.strokeStyle = '#8a6d45'; ctx.lineWidth = 1.8; rr(ctx, wx - 7, y + h * 0.52, 14, h * 0.2, 7); ctx.stroke();
    }
    ctx.fillStyle = '#6d4c2f'; rr(ctx, x + w / 2 - 15, y + h * 0.72, 30, h * 0.28, 12); ctx.fill(); // porta
    ctx.fillStyle = '#ffd54f'; circ(ctx, x + w / 2 + 8, y + h * 0.87, 2.6); ctx.fill();
    ctx.fillStyle = '#fff'; // neve nos beirais
    ell(ctx, x + w * 0.5, y + h * 0.345, w * 0.44, 7); ctx.fill();
    ell(ctx, x + w * 0.16, y + h * 0.425, 26, 5); ctx.fill();
    ell(ctx, x + w * 0.84, y + h * 0.425, 26, 5); ctx.fill();
  } else { // ruin — ruínas de pedra com arcos (mapa rural)
    if (!front) { ctx.fillStyle = 'rgba(230,240,225,.14)'; ctx.fillRect(x + 4, y + 6, w - 8, h - 10); return ctx.restore(); }
    const stone = ctx.createLinearGradient(0, y, 0, y + h);
    stone.addColorStop(0, '#b8b4a2'); stone.addColorStop(1, '#7e7a66');
    ctx.fillStyle = stone;
    ctx.beginPath();
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + h * 0.3); ctx.lineTo(x + w * 0.14, y + h * 0.12);
    ctx.lineTo(x + w * 0.3, y + h * 0.3); ctx.lineTo(x + w * 0.44, y + h * 0.06);
    ctx.lineTo(x + w * 0.58, y + h * 0.26); ctx.lineTo(x + w * 0.72, y + h * 0.1);
    ctx.lineTo(x + w * 0.88, y + h * 0.34); ctx.lineTo(x + w, y + h * 0.22); ctx.lineTo(x + w, y + h);
    ctx.closePath();
    const arches = Math.max(2, Math.floor(w / 74)); // arcos vazados (even-odd, sem apagar o fundo)
    for (let i = 0; i < arches; i++) {
      const ax = x + w * (i + 0.5) / arches;
      ctx.moveTo(ax - 19, y + h); ctx.lineTo(ax - 19, y + h * 0.52);
      ctx.arc(ax, y + h * 0.52, 19, Math.PI, 0); ctx.lineTo(ax + 19, y + h);
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(70,68,54,.5)'; ctx.lineWidth = 2;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x + 4, y + h * i / 6); ctx.lineTo(x + w - 4, y + h * i / 6); ctx.stroke(); }
    for (let r2 = 0; r2 < 6; r2++) for (let c2 = 0; c2 < 7; c2++) {
      const bx = x + ((c2 + (r2 % 2) * 0.5) / 7) * w;
      ctx.beginPath(); ctx.moveTo(bx, y + h * r2 / 6); ctx.lineTo(bx, y + h * (r2 + 1) / 6); ctx.stroke();
    }
    // sombra lateral + luz no topo + moldura dos arcos
    const shg = ctx.createLinearGradient(x, 0, x + w, 0);
    shg.addColorStop(0, 'rgba(255,250,230,.2)'); shg.addColorStop(0.55, 'rgba(0,0,0,0)'); shg.addColorStop(1, 'rgba(40,38,26,.38)');
    ctx.fillStyle = shg; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(88,84,66,.8)'; ctx.lineWidth = 5;
    for (let i = 0; i < arches; i++) {
      const ax = x + w * (i + 0.5) / arches;
      ctx.beginPath(); ctx.arc(ax, y + h * 0.52, 21, Math.PI, 0); ctx.stroke();
    }
    ctx.fillStyle = '#69b83a'; // musgo/grama no topo
    for (let i = 0; i < 10; i++) { const mx = x + hash2(i, 11) * w; ell(ctx, mx, y + h * (0.08 + hash2(i, 5) * 0.2), 12 + hash2(i, 2) * 15, 5.5); ctx.fill(); }
    ctx.strokeStyle = 'rgba(76,140,50,.8)'; ctx.lineWidth = 3; ctx.lineCap = 'round'; // hera
    for (let i = 0; i < 4; i++) {
      const vx = x + w * (0.15 + i * 0.22);
      ctx.beginPath(); ctx.moveTo(vx, y + h * 0.16);
      ctx.quadraticCurveTo(vx + 9, y + h * 0.4, vx - 4, y + h * (0.55 + hash2(i, 9) * 0.25)); ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- decorações do mapa
export function drawDecor(ctx, d, theme, t) {
  const s = d.s || 1, flip = d.flip ? -1 : 1;
  const SPRITE_DECOR = { palm: ['palm', 154], palmeira: ['palm', 154], tree: ['tree', 176], arvore: ['tree', 176],
    snowtree: ['pine', 144], pinheiro: ['pine', 144], flowers: ['flowers', 104], bigflower: ['flowers', 112], ruin: ['ruin', 196] };
  const sd = SPRITE_DECOR[d.kind];
  if (sd) {
    ctx.save();
    // sombra de contato macia + névoa do tema na base (integra o sprite ao chão)
    const shg = ctx.createRadialGradient(d.x, d.y + 3, 2, d.x, d.y + 3, sd[1] * 0.42 * s);
    shg.addColorStop(0, 'rgba(20,28,14,.42)'); shg.addColorStop(1, 'rgba(20,28,14,0)');
    ctx.fillStyle = shg;
    ctx.beginPath(); ctx.ellipse(d.x + 6 * s, d.y + 3, sd[1] * 0.42 * s, 10 * s, 0, 0, 6.2832); ctx.fill();
    const sway = Math.sin(t * 1.15 + d.x * 0.01) * 0.012;
    ctx.translate(d.x, d.y); ctx.rotate(sway); ctx.translate(-d.x, -d.y);
    if (drawSprite(ctx, sd[0], d.x, d.y + 5, sd[1] * s, flip < 0)) {
      // tufos de grama/neve sobre a base escondem a junção sprite×terreno
      const snow = theme === THEMES.neve;
      for (let i = 0; i < 7; i++) {
        const gx = d.x + (hash2(i, d.x | 0) - 0.5) * sd[1] * 0.62 * s;
        ctx.fillStyle = snow ? 'rgba(255,255,255,.92)' : (i % 2 ? 'rgba(74,150,48,.9)' : 'rgba(96,176,60,.9)');
        ctx.beginPath(); ctx.ellipse(gx, d.y + 3 - hash2(i, 7) * 3, (7 + hash2(i, 3) * 9) * s, 4.4 * s, 0, 0, 6.2832); ctx.fill();
      }
      ctx.restore(); return;
    }
    ctx.restore();
  }
  ctx.save(); ctx.translate(d.x, d.y); ctx.scale(flip * s, s);
  const leaf = theme.leaf;
  switch (d.kind) {
    case 'palm': case 'palmeira': {
      // sombra no chão
      ctx.fillStyle = 'rgba(40,30,10,.28)'; ell(ctx, 16, 2, 44, 7); ctx.fill();
      // tronco curvo afunilado com anéis
      ctx.fillStyle = '#8a6d45';
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.quadraticCurveTo(-2, -48, 20, -86);
      ctx.lineTo(31, -84);
      ctx.quadraticCurveTo(12, -46, 8, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,230,190,.35)';
      ctx.beginPath();
      ctx.moveTo(-4, 0); ctx.quadraticCurveTo(0, -46, 21, -84); ctx.lineTo(25, -83);
      ctx.quadraticCurveTo(7, -44, 3, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,64,32,.65)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (let i = 1; i < 7; i++) {
        const yy = -i * 13, xx = -3 + i * i * 0.62;
        ctx.beginPath(); ctx.moveTo(xx - 5, yy); ctx.quadraticCurveTo(xx + 2, yy - 3, xx + 9, yy - 1); ctx.stroke();
      }
      // folhas em camadas: cada folha é uma lâmina preenchida com folíolos
      const sway = Math.sin(t * 1.2 + d.x * 0.01) * 0.035;
      const greens = ['#2f7d26', '#3f942f', '#55b03c', '#6fc44e'];
      for (let layer = 0; layer < 3; layer++) {
        const n = layer === 0 ? 8 : 7;
        for (let i = 0; i < n; i++) {
          const a = -Math.PI * (0.04 + i * (0.92 / (n - 1))) + sway + layer * 0.16;
          const len = (layer === 0 ? 92 : layer === 1 ? 78 : 62) + hash2(i, layer * 7 + 3) * 18;
          const tipX = 26 + Math.cos(a) * len, tipY = -88 + Math.sin(a) * len * 0.72 + len * 0.34;
          const midX = 26 + Math.cos(a) * len * 0.55, midY = -88 + Math.sin(a) * len * 0.62 - 14;
          ctx.fillStyle = greens[(i + layer) % 4];
          ctx.beginPath();
          ctx.moveTo(26, -88);
          ctx.quadraticCurveTo(midX, midY - 13, tipX, tipY);
          ctx.quadraticCurveTo(midX, midY + 11, 26, -84);
          ctx.closePath(); ctx.fill();
          // folíolos (riscos ao longo da folha)
          ctx.strokeStyle = greens[(i + layer + 2) % 4]; ctx.lineWidth = 2;
          for (let k = 1; k <= 5; k++) {
            const f = k / 6;
            const px = 26 + (tipX - 26) * f, py = -88 + (tipY + 88) * f - Math.sin(f * Math.PI) * 13;
            ctx.beginPath(); ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(a + 0.9) * 13, py + Math.abs(Math.sin(a + 0.9)) * 11 + 4);
            ctx.stroke();
          }
        }
      }
      // cocos
      for (const [cx2, cy2] of [[19, -80], [30, -78], [25, -73]]) {
        ctx.fillStyle = '#6d4c2f'; circ(ctx, cx2, cy2, 6); ctx.fill();
        ctx.fillStyle = 'rgba(255,230,190,.5)'; circ(ctx, cx2 - 2, cy2 - 2.4, 2.2); ctx.fill();
      }
      break;
    }
    case 'tree': case 'arvore': {
      ctx.fillStyle = 'rgba(30,50,20,.3)'; ell(ctx, 6, 2, 52, 8); ctx.fill();
      // tronco com galhos e textura
      ctx.fillStyle = '#6d4c2f';
      ctx.beginPath();
      ctx.moveTo(-11, 0); ctx.quadraticCurveTo(-6, -40, -3, -62);
      ctx.lineTo(6, -62); ctx.quadraticCurveTo(8, -36, 13, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#6d4c2f'; ctx.lineCap = 'round';
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(0, -48); ctx.quadraticCurveTo(-22, -62, -38, -82); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2, -54); ctx.quadraticCurveTo(24, -70, 40, -90); ctx.stroke();
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-20, -64); ctx.lineTo(-44, -76); ctx.moveTo(22, -72); ctx.lineTo(48, -84); ctx.stroke();
      ctx.strokeStyle = 'rgba(46,30,16,.6)'; ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(-6 + i * 4, -4);
        ctx.quadraticCurveTo(-4 + i * 3.4, -30, -1 + i * 2.4, -56); ctx.stroke();
      }
      // copa: muitos cachos de folhas em 3 tons + luz no topo
      const greens = ['#2f7029', '#3d8a33', '#4c9a3f', '#5fb34a', '#77c95e'];
      const sway = Math.sin(t * 1.1 + d.x * 0.008) * 2;
      for (let ring = 0; ring < 3; ring++) {
        const n = [9, 7, 5][ring], rad = [46, 34, 20][ring], rr2 = [27, 24, 20][ring];
        for (let i = 0; i < n; i++) {
          const a = i / n * 6.2832 + ring * 0.7;
          const cx2 = Math.cos(a) * rad + sway * (ring * 0.4 + 0.4);
          const cy2 = -96 + Math.sin(a) * rad * 0.6 - ring * 9;
          ctx.fillStyle = greens[(i + ring * 2) % 5];
          for (let k = 0; k < 5; k++) {
            const ka = k / 5 * 6.2832;
            circ(ctx, cx2 + Math.cos(ka) * rr2 * 0.45, cy2 + Math.sin(ka) * rr2 * 0.34, rr2 * 0.62); ctx.fill();
          }
          circ(ctx, cx2, cy2, rr2 * 0.7); ctx.fill();
        }
      }
      ctx.fillStyle = 'rgba(255,255,220,.22)'; ell(ctx, -20 + sway, -122, 34, 15, -0.35); ctx.fill();
      // cipós pendurados
      ctx.strokeStyle = 'rgba(70,140,52,.75)'; ctx.lineWidth = 2.4;
      for (let i = 0; i < 4; i++) {
        const vx = -38 + i * 25;
        ctx.beginPath(); ctx.moveTo(vx, -78);
        ctx.quadraticCurveTo(vx + 5 + sway, -58, vx - 2 + sway, -42 - hash2(i, 4) * 16); ctx.stroke();
      }
      break;
    }
    case 'snowtree': case 'pinheiro': {
      ctx.fillStyle = 'rgba(90,120,150,.35)'; ell(ctx, 4, 2, 34, 6); ctx.fill();
      ctx.fillStyle = '#5d4230';
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-3.4, -24); ctx.lineTo(3.4, -24); ctx.lineTo(6, 0); ctx.closePath(); ctx.fill();
      for (let i = 0; i < 4; i++) {
        const w = 58 - i * 12, yy = -16 - i * 24, hh = 40 - i * 3;
        // galhos serrilhados
        ctx.fillStyle = i % 2 ? '#2a5543' : '#33654f';
        ctx.beginPath(); ctx.moveTo(0, yy - hh);
        for (let k = 1; k <= 4; k++) {
          ctx.lineTo(w / 2 * (k / 4), yy - hh + (hh * k / 4) - 5);
          ctx.lineTo(w / 2 * (k / 4) - 6, yy - hh + hh * k / 4 + 3);
        }
        ctx.lineTo(-w / 2 + 6, yy + 3);
        for (let k = 4; k >= 1; k--) {
          ctx.lineTo(-w / 2 * (k / 4), yy - hh + (hh * k / 4) - 5);
          ctx.lineTo(-w / 2 * (k / 4) + 6, yy - hh + hh * k / 4 + 3);
        }
        ctx.closePath(); ctx.fill();
        // neve acumulada sobre cada camada
        ctx.fillStyle = 'rgba(255,255,255,.94)';
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 4, yy - 4);
        ctx.quadraticCurveTo(-w / 4, yy - 13, 0, yy - hh + 7);
        ctx.quadraticCurveTo(w / 4, yy - 13, w / 2 - 4, yy - 4);
        ctx.quadraticCurveTo(w / 4, yy - 1, 0, yy - 5);
        ctx.quadraticCurveTo(-w / 4, yy - 1, -w / 2 + 4, yy - 4);
        ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'bush': case 'arbusto': {
      ctx.fillStyle = 'rgba(30,50,20,.28)'; ell(ctx, 2, 2, 36, 6); ctx.fill();
      const greens = ['#3d8a33', '#4c9a3f', '#63b84c', '#7ed957'];
      for (let i = 0; i < 12; i++) {
        const cx2 = -30 + (i % 6) * 12 + hash2(i, 3) * 6;
        const cy2 = -10 - Math.floor(i / 6) * 13 - hash2(i, 5) * 7;
        ctx.fillStyle = greens[i % 4];
        for (let k = 0; k < 4; k++) {
          const ka = k / 4 * 6.2832;
          circ(ctx, cx2 + Math.cos(ka) * 7, cy2 + Math.sin(ka) * 5, 9.5); ctx.fill();
        }
        circ(ctx, cx2, cy2, 10.5); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,220,.2)'; ell(ctx, -12, -30, 22, 8, -0.3); ctx.fill();
      for (let i = 0; i < 26; i++) { // pinceladas de folha (sombra/luz)
        const fx = -34 + hash2(i, 21) * 68, fy = -6 - hash2(i, 22) * 30;
        ctx.fillStyle = i % 3 ? 'rgba(34,96,30,.55)' : 'rgba(150,220,110,.5)';
        ell(ctx, fx, fy, 5 + hash2(i, 23) * 5, 2.6, hash2(i, 24) * 3); ctx.fill();
      }
      for (let i = 0; i < 7; i++) { // florzinhas/frutinhas
        const fx = -26 + hash2(i, 8) * 54, fy = -12 - hash2(i, 9) * 22;
        ctx.fillStyle = theme.flower; circ(ctx, fx, fy, 3); ctx.fill();
        ctx.fillStyle = '#fff3b0'; circ(ctx, fx, fy, 1.3); ctx.fill();
      }
      break;
    }
    case 'flower': case 'flor': case 'flowers': {
      ctx.strokeStyle = leaf; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const fx = -16 + i * 8, fh = 14 + hash2(i, 6) * 12;
        ctx.beginPath(); ctx.moveTo(fx, 0); ctx.quadraticCurveTo(fx + 3, -fh / 2, fx + Math.sin(t * 2 + i) * 2, -fh); ctx.stroke();
        ctx.fillStyle = i % 2 ? theme.flower : '#ffd54f';
        for (let p = 0; p < 5; p++) { const a = p / 5 * 6.283; circ(ctx, fx + Math.cos(a) * 3.6, -fh + Math.sin(a) * 3.6, 3); ctx.fill(); }
        ctx.fillStyle = '#fff3b0'; circ(ctx, fx, -fh, 2.2); ctx.fill();
      }
      break;
    }
    case 'rock': case 'pedra': {
      const g = ctx.createLinearGradient(0, -34, 0, 0);
      g.addColorStop(0, '#a8a294'); g.addColorStop(1, '#6e6a58');
      ctx.fillStyle = g;
      poly(ctx, [[-26, 0], [-20, -20], [-6, -33], [13, -28], [25, -12], [22, 0]]); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.28)'; poly(ctx, [[-20, -20], [-6, -33], [4, -24], [-8, -15]]); ctx.fill();
      break;
    }
    case 'mushroom': case 'cogumelo': {
      ctx.fillStyle = '#f3e5cf'; rr(ctx, -5, -16, 10, 16, 4); ctx.fill();
      ctx.fillStyle = '#e53935';
      ctx.beginPath(); ctx.arc(0, -15, 17, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';
      circ(ctx, -7, -23, 3.2); ctx.fill(); circ(ctx, 5, -27, 2.6); ctx.fill(); circ(ctx, 9, -19, 2); ctx.fill();
      break;
    }
    case 'sign': case 'placa': {
      ctx.fillStyle = '#6d4c2f'; ctx.fillRect(-3, -34, 6, 34);
      ctx.fillStyle = '#a67c52'; rr(ctx, -24, -48, 48, 19, 4); ctx.fill();
      ctx.strokeStyle = '#6d4c2f'; ctx.lineWidth = 2; rr(ctx, -24, -48, 48, 19, 4); ctx.stroke();
      ctx.fillStyle = '#fff3d6'; ctx.font = 'bold 10px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('PERIGO', 0, -35);
      break;
    }
    case 'cactus': {
      ctx.fillStyle = '#3e8e5a';
      rr(ctx, -8, -52, 16, 52, 8); ctx.fill();
      rr(ctx, -24, -38, 10, 22, 5); ctx.fill(); rr(ctx, -24, -22, 17, 9, 4.5); ctx.fill();
      rr(ctx, 14, -44, 10, 26, 5); ctx.fill(); rr(ctx, 7, -26, 17, 9, 4.5); ctx.fill();
      ctx.fillStyle = '#ff5d8f'; circ(ctx, 0, -54, 4.4); ctx.fill();
      break;
    }
    case 'deadtree': case 'arvore_morta': {
      ctx.strokeStyle = '#4a3a2c'; ctx.lineCap = 'round';
      ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(3, -34, -2, -62); ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-1, -48); ctx.lineTo(-26, -72); ctx.moveTo(-2, -58); ctx.lineTo(22, -84); ctx.moveTo(10, -72); ctx.lineTo(28, -76); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ell(ctx, 14, -80, 13, 3.6, -0.5); ctx.fill(); ell(ctx, -18, -68, 10, 3, 0.5); ctx.fill();
      break;
    }
    case 'snowman': case 'boneco_neve': {
      ctx.fillStyle = '#fff'; circ(ctx, 0, -13, 15); ctx.fill(); circ(ctx, 0, -36, 10.5); ctx.fill();
      ctx.fillStyle = '#263238'; circ(ctx, -3.4, -38, 1.5); ctx.fill(); circ(ctx, 3.4, -38, 1.5); ctx.fill();
      ctx.fillStyle = '#fb8c00'; poly(ctx, [[0, -35], [13, -33], [0, -31.6]]); ctx.fill();
      ctx.strokeStyle = '#6d4c2f'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-12, -22); ctx.lineTo(-26, -34); ctx.moveTo(12, -22); ctx.lineTo(26, -30); ctx.stroke();
      ctx.fillStyle = '#e53935'; rr(ctx, -8, -29, 16, 5, 2.5); ctx.fill();
      break;
    }
    case 'bigflower': { // flor gigante tropical (como as do vídeo)
      ctx.fillStyle = 'rgba(40,30,10,.28)'; ell(ctx, 4, 2, 40, 7); ctx.fill();
      // folhas grandes na base
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * (0.12 + i * 0.19);
        ctx.fillStyle = i % 2 ? '#3f942f' : '#55b03c';
        ctx.beginPath();
        ctx.moveTo(0, -4);
        ctx.quadraticCurveTo(Math.cos(a) * 34, -8 + Math.sin(a) * 26, Math.cos(a) * 56, 2 + Math.sin(a) * 30);
        ctx.quadraticCurveTo(Math.cos(a) * 30, 4, 0, 2);
        ctx.closePath(); ctx.fill();
      }
      const sway = Math.sin(t * 1.4 + d.x * 0.01) * 3;
      ctx.strokeStyle = '#3f942f'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(sway * 0.4, -26, sway, -46); ctx.stroke();
      // pétalas grandes com degradê e pintinhas
      const petal = theme.flower;
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * 6.2832 + 0.4;
        const px = sway + Math.cos(a) * 21, py = -52 + Math.sin(a) * 19;
        const g = ctx.createRadialGradient(sway, -52, 4, px, py, 30);
        g.addColorStop(0, '#ffd1e3'); g.addColorStop(0.45, petal); g.addColorStop(1, shade(petal[0] === '#' ? petal : '#e5397a', 0.72));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(px, py, 19, 13.5, a, 0, 6.2832); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        circ(ctx, px + Math.cos(a) * 6, py + Math.sin(a) * 5, 2.6); ctx.fill();
        circ(ctx, px - Math.sin(a) * 6, py + Math.cos(a) * 5, 1.9); ctx.fill();
      }
      const cg = ctx.createRadialGradient(sway - 4, -57, 2, sway, -52, 17);
      cg.addColorStop(0, '#ffe082'); cg.addColorStop(0.7, '#f9a825'); cg.addColorStop(1, '#c17900');
      ctx.fillStyle = cg; circ(ctx, sway, -52, 11.5); ctx.fill();
      ctx.fillStyle = 'rgba(120,70,0,.65)';
      for (let i = 0; i < 12; i++) { const a = i * 2.4, r = 3 + (i % 4) * 3.2; circ(ctx, sway + Math.cos(a) * r, -52 + Math.sin(a) * r * 0.9, 1.7); ctx.fill(); }
      break;
    }
    case 'hay': { // fardo de feno
      ctx.fillStyle = 'rgba(60,45,10,.3)'; ell(ctx, 3, 2, 38, 7); ctx.fill();
      const g = ctx.createLinearGradient(0, -52, 0, 0);
      g.addColorStop(0, '#f2d24b'); g.addColorStop(1, '#c79a1d');
      ctx.fillStyle = g; circ(ctx, 0, -26, 27); ctx.fill();
      ctx.strokeStyle = 'rgba(150,110,20,.65)'; ctx.lineWidth = 2.4;
      for (let r = 8; r <= 24; r += 5.4) { ctx.beginPath(); ctx.arc(0, -26, r, 0.4, 5.6); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,240,170,.8)';
      for (let i = 0; i < 16; i++) {
        const a = hash2(i, 3) * 6.2832, r = 10 + hash2(i, 4) * 16;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r, -26 + Math.sin(a) * r);
        ctx.lineTo(Math.cos(a + 0.5) * (r + 7), -26 + Math.sin(a + 0.5) * (r + 7));
        ctx.stroke();
      }
      break;
    }
    case 'ruin': { // ruína decorativa de pedra com arco
      ctx.fillStyle = 'rgba(40,40,30,.3)'; ell(ctx, 4, 2, 52, 7); ctx.fill();
      const stone = ctx.createLinearGradient(0, -96, 0, 0);
      stone.addColorStop(0, '#bdb9a6'); stone.addColorStop(1, '#7e7a66');
      ctx.fillStyle = stone;
      ctx.beginPath();
      ctx.moveTo(-46, 0); ctx.lineTo(-46, -64); ctx.lineTo(-30, -84); ctx.lineTo(-12, -70);
      ctx.lineTo(4, -96); ctx.lineTo(22, -74); ctx.lineTo(38, -88); ctx.lineTo(46, -58); ctx.lineTo(46, 0);
      ctx.closePath();
      ctx.moveTo(-17, 0); ctx.lineTo(-17, -38); ctx.arc(0, -38, 17, Math.PI, 0); ctx.lineTo(17, 0); ctx.closePath();
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(70,68,54,.55)'; ctx.lineWidth = 2;
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-44, -i * 18); ctx.lineTo(44, -i * 18 + 3); ctx.stroke(); }
      for (let i = 0; i < 6; i++) { const bx = -36 + i * 15; ctx.beginPath(); ctx.moveTo(bx, -8 - (i % 2) * 18); ctx.lineTo(bx, -26 - (i % 2) * 18); ctx.stroke(); }
      ctx.fillStyle = '#69b83a';
      for (let i = 0; i < 8; i++) { ell(ctx, -38 + hash2(i, 6) * 78, -72 - hash2(i, 7) * 20, 13, 5.5); ctx.fill(); }
      ctx.strokeStyle = 'rgba(76,140,50,.85)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const vx = -28 + i * 27;
        ctx.beginPath(); ctx.moveTo(vx, -80); ctx.quadraticCurveTo(vx + 8, -52, vx - 3, -30 - hash2(i, 9) * 18); ctx.stroke();
      }
      break;
    }
    case 'crystal': { // cristais de gelo
      ctx.fillStyle = 'rgba(90,130,165,.35)'; ell(ctx, 2, 2, 30, 6); ctx.fill();
      for (const [dx, h, w, tone] of [[-16, 34, 11, '#9fd4ee'], [0, 52, 14, '#c4e9fa'], [16, 40, 12, '#8ec9e8'], [27, 24, 8, '#b5e0f5']]) {
        const g = ctx.createLinearGradient(dx - w, 0, dx + w, 0);
        g.addColorStop(0, '#6fb3d9'); g.addColorStop(0.45, tone); g.addColorStop(1, '#eaf7ff');
        ctx.fillStyle = g;
        poly(ctx, [[dx - w, 0], [dx - w * 0.4, -h * 0.72], [dx + 2, -h], [dx + w * 0.55, -h * 0.6], [dx + w, 0]]);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(dx + 2, -h); ctx.lineTo(dx - w * 0.2, -4); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; ell(ctx, 0, -1, 30, 6); ctx.fill();
      break;
    }
    case 'icicle': { // estalactites do teto (origem no teto, pendem para baixo)
      for (const [dx, len, w] of [[-26, 44, 9], [-9, 66, 12], [9, 54, 10], [25, 36, 8]]) {
        const g = ctx.createLinearGradient(dx - w, 0, dx + w, 0);
        g.addColorStop(0, '#a9cfe6'); g.addColorStop(0.5, '#e8f6fd'); g.addColorStop(1, '#ffffff');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(dx - w, -6);
        ctx.quadraticCurveTo(dx - w * 0.4, len * 0.55, dx, len);
        ctx.quadraticCurveTo(dx + w * 0.4, len * 0.55, dx + w, -6);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(dx - w * 0.3, 0); ctx.quadraticCurveTo(dx - w * 0.15, len * 0.5, dx, len - 5); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; ell(ctx, 0, -5, 40, 9); ctx.fill();
      break;
    }
    case 'grass': case 'grama': default: {
      ctx.strokeStyle = leaf; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const gx = -14 + i * 4.6, sway = Math.sin(t * 2.2 + i * 1.3) * 2.4;
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.quadraticCurveTo(gx + sway * 0.4, -9, gx + sway, -15 - (i % 3) * 3.4); ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- itens no mapa
// opts: {falling, sway (rad), squash (0..1 pouso), open (0..1 paraquedas)}
export function drawCrate(ctx, kind, x, y, t, opts = {}) {
  const bob = opts.falling ? 0 : Math.sin(t * 2.6 + x * 0.05) * 1.6;
  ctx.save(); ctx.translate(x, y + bob);
  if (opts.sway) ctx.rotate(opts.sway);
  if (opts.squash) ctx.scale(1 + opts.squash * 0.22, 1 - opts.squash * 0.24);
  if (opts.falling) { // paraquedas do caixote descendo
    const open = opts.open == null ? 1 : Math.max(0.1, Math.min(1, opts.open));
    const cw = 27 * (0.4 + 0.6 * open);
    ctx.strokeStyle = 'rgba(60,50,40,.85)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-cw, -40); ctx.lineTo(-11, -12); ctx.moveTo(cw, -40); ctx.lineTo(11, -12);
    ctx.moveTo(-cw * 0.4, -40 - 12 * open); ctx.lineTo(-4, -12);
    ctx.moveTo(cw * 0.4, -40 - 12 * open); ctx.lineTo(4, -12);
    ctx.stroke();
    const cols2 = { health: '#e53935', weapon: '#8d6e63', parts: '#546e7a' };
    const cg = ctx.createLinearGradient(-cw, 0, cw, 0);
    cg.addColorStop(0, shade(cols2[kind] || '#8d6e63', 0.66));
    cg.addColorStop(0.5, shade(cols2[kind] || '#8d6e63', 1.3));
    cg.addColorStop(1, shade(cols2[kind] || '#8d6e63', 0.66));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-cw, -40);
    ctx.quadraticCurveTo(-cw * 0.65, -40 - 21 * open, 0, -41 - 21 * open);
    ctx.quadraticCurveTo(cw * 0.65, -40 - 21 * open, cw, -40);
    ctx.quadraticCurveTo(cw * 0.5, -35, cw * 0.25, -39.4);
    ctx.quadraticCurveTo(0, -34.4, -cw * 0.25, -39.4);
    ctx.quadraticCurveTo(-cw * 0.5, -35, -cw, -40);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.beginPath();
    ctx.moveTo(-cw * 0.32, -39.6);
    ctx.quadraticCurveTo(-cw * 0.18, -40 - 20 * open, 0, -41 - 21 * open);
    ctx.quadraticCurveTo(cw * 0.18, -40 - 20 * open, cw * 0.32, -39.6);
    ctx.quadraticCurveTo(0, -35.2, -cw * 0.32, -39.6);
    ctx.closePath(); ctx.fill();
  }
  const cols = { health: ['#f5f5f5', '#e53935'], weapon: ['#8d6e63', '#5d4037'], parts: ['#546e7a', '#ffd54f'] };
  const c = cols[kind] || cols.weapon;
  const g = ctx.createLinearGradient(0, -14, 0, 13);
  g.addColorStop(0, c[0]); g.addColorStop(1, shade(c[0][0] === '#' ? c[0] : '#888888', 0.78));
  ctx.fillStyle = g; rr(ctx, -15, -14, 30, 27, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,20,.6)'; ctx.lineWidth = 2; rr(ctx, -15, -14, 30, 27, 4); ctx.stroke();
  ctx.strokeStyle = c[1]; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-15, -5); ctx.lineTo(15, -5); ctx.stroke();
  if (kind === 'health') {
    ctx.fillStyle = '#e53935';
    ctx.fillRect(-3, -11, 6, 17); ctx.fillRect(-8.5, -5.5, 17, 6);
  } else if (kind === 'parts') {
    ctx.fillStyle = '#ffd54f'; // engrenagem
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + t * 0.6; ctx.save(); ctx.translate(Math.cos(a) * 7.6, 2 + Math.sin(a) * 7.6); ctx.rotate(a); ctx.fillRect(-2, -2.4, 4, 4.8); ctx.restore(); }
    circ(ctx, 0, 2, 6.4); ctx.fill();
    ctx.fillStyle = '#546e7a'; circ(ctx, 0, 2, 2.8); ctx.fill();
  } else {
    ctx.fillStyle = '#ffd54f'; // estrela de arma
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 4.2 : 9.4; const px = Math.cos(a) * r, py = 2 + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.fill();
  }
  // brilho pulsante p/ destacar o caixote
  ctx.strokeStyle = `rgba(255,235,150,${0.35 + Math.sin(t * 4 + x) * 0.2})`; ctx.lineWidth = 2;
  rr(ctx, -17.5, -16.5, 35, 32, 6); ctx.stroke();
  ctx.restore();
}

export function drawMine(ctx, x, y, armed, t, triggerT) {
  ctx.save(); ctx.translate(x, y);
  if (triggerT != null && triggerT >= 0) ctx.translate(Math.sin(t * 90) * 1.1, 0); // tremendo p/ explodir
  const g = ctx.createLinearGradient(0, -13, 0, 2);
  g.addColorStop(0, '#78909c'); g.addColorStop(1, '#37474f');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 13, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#263238'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(0, 0, 13, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#263238';
  for (let i = 0; i < 5; i++) { const a = Math.PI + i * Math.PI / 4; circ(ctx, Math.cos(a) * 9, Math.sin(a) * 9, 1.9); ctx.fill(); }
  const blinkRate = triggerT != null && triggerT >= 0 ? 46 : 9;
  const blink = armed ? (Math.sin(t * blinkRate) > 0 ? '#ff1744' : '#7f0000') : '#90a4ae';
  ctx.fillStyle = blink; circ(ctx, 0, -12, 3.2); ctx.fill();
  if (armed && Math.sin(t * blinkRate) > 0) { ctx.fillStyle = 'rgba(255,23,68,.34)'; circ(ctx, 0, -12, triggerT != null && triggerT >= 0 ? 10 : 7); ctx.fill(); }
  ctx.restore();
}

// opts: {flash, recoil, mount (0..1 surgindo do chão)}
export function drawTurret(ctx, x, y, hp, color, t, aimAngle, opts = {}) {
  ctx.save(); ctx.translate(x, y);
  if (opts.mount != null && opts.mount < 1) {
    const m = Math.max(0, opts.mount);
    ctx.translate(0, (1 - m) * 30);
    ctx.fillStyle = 'rgba(110,84,50,.9)'; ell(ctx, 0, 30 * (1 - m) + 2, 20, 5); ctx.fill();
  }
  ctx.fillStyle = '#455a64'; poly(ctx, [[-19, 0], [-13, -13], [13, -13], [19, 0]]); ctx.fill();
  ctx.fillStyle = '#607d8b'; rr(ctx, -15, -30, 30, 19, 7); ctx.fill();
  ctx.fillStyle = color || '#e53935'; rr(ctx, -15, -30, 30, 7, 3.5); ctx.fill();
  const a = aimAngle == null ? -0.5 + Math.sin(t * 1.4 + x) * 0.45 : aimAngle;
  const rec = (opts.recoil || 0) * 6;
  ctx.save(); ctx.translate(-Math.cos(a) * rec, -22 - Math.sin(a) * rec); ctx.rotate(a);
  ctx.fillStyle = '#263238'; rr(ctx, 6, -4, 30, 8, 3.5); ctx.fill();
  ctx.fillStyle = '#546e7a'; rr(ctx, 6, -4, 30, 2.8, 1.4); ctx.fill();
  ctx.fillStyle = '#111'; circ(ctx, 36, 0, 4); ctx.fill();
  if (opts.flash) {
    const fl = 18 + opts.flash * 22;
    const g = ctx.createRadialGradient(38, 0, 1, 38, 0, fl);
    g.addColorStop(0, 'rgba(255,250,210,.98)'); g.addColorStop(0.45, 'rgba(255,180,60,.9)');
    g.addColorStop(1, 'rgba(244,81,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(36, -5); ctx.lineTo(38 + fl, 0); ctx.lineTo(36, 5);
    ctx.lineTo(38 + fl * 0.4, 9); ctx.lineTo(38 + fl * 0.22, 2); ctx.lineTo(38 + fl * 0.3, -9);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // laserzinho de mira quando travada no alvo
  if (opts.locked) {
    ctx.strokeStyle = 'rgba(255,40,60,.4)'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 6]);
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 38, -22 + Math.sin(a) * 38);
    ctx.lineTo(Math.cos(a) * 150, -22 + Math.sin(a) * 150); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.fillStyle = opts.locked ? '#ff1744' : '#ff8a65'; circ(ctx, 0, -21, opts.locked ? 4.6 : 4); ctx.fill(); // olho sensor
  ctx.fillStyle = '#fff'; circ(ctx, 1.3, -22.3, 1.3); ctx.fill();
  ctx.restore();
  if (hp != null && hp < 100) {
    const p = Math.max(0, hp / 100);
    ctx.fillStyle = 'rgba(10,30,38,.75)'; rr(ctx, x - 20, y - 44, 40, 6, 3); ctx.fill();
    ctx.fillStyle = p > 0.4 ? '#7ed957' : '#ef5350';
    if (p > 0) { rr(ctx, x - 19, y - 43, 38 * p, 4, 2); ctx.fill(); }
  }
}

// sólido na sim: 156 de comprimento x 16 de espessura — desenho idêntico.
// ghost=true: prévia translúcida pulsante antes de colocar.
export function drawGirder(ctx, x, y, angle, ghost, t) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle || 0);
  if (ghost) ctx.globalAlpha = 0.5 + Math.sin((t || 0) * 6) * 0.16;
  const g = ctx.createLinearGradient(0, -8, 0, 8);
  g.addColorStop(0, '#c3d2da'); g.addColorStop(0.45, '#8299a6'); g.addColorStop(1, '#4e6575');
  ctx.fillStyle = g; rr(ctx, -78, -8, 156, 16, 4); ctx.fill();
  ctx.strokeStyle = ghost ? '#e8f6ff' : '#37474f'; ctx.lineWidth = 2; rr(ctx, -78, -8, 156, 16, 4); ctx.stroke();
  ctx.fillStyle = '#37474f';
  for (let i = 0; i < 9; i++) { circ(ctx, -64 + i * 16, 0, 2.8); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,.5)'; rr(ctx, -74, -7, 148, 3.6, 1.8); ctx.fill();
  ctx.fillStyle = 'rgba(20,30,36,.35)'; rr(ctx, -74, 4.6, 148, 3, 1.5); ctx.fill();
  if (ghost) { // marcadores de encaixe nas pontas
    ctx.strokeStyle = '#ffe082'; ctx.lineWidth = 2.6;
    for (const ex of [-78, 78]) { ctx.beginPath(); ctx.arc(ex, 0, 7, 0, 6.2832); ctx.stroke(); }
  }
  ctx.restore();
}

// arma montada fixa do mapa
export function drawMounted(ctx, x, y, t, aimAngle, opts = {}) {
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = '#37474f'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-15, 0); ctx.moveTo(0, -16); ctx.lineTo(15, 0); ctx.moveTo(0, -16); ctx.lineTo(0, 0); ctx.stroke();
  ctx.fillStyle = '#263238'; ell(ctx, -15, 1, 6, 2.6); ctx.fill(); ell(ctx, 15, 1, 6, 2.6); ctx.fill();
  const a = aimAngle == null ? -0.35 + Math.sin(t * 1.1 + x) * 0.3 : aimAngle;
  const rec = (opts.recoil || 0) * 5;
  ctx.save(); ctx.translate(-Math.cos(a) * rec, -23 - Math.sin(a) * rec); ctx.rotate(a);
  ctx.fillStyle = '#546e7a'; rr(ctx, -12, -7.5, 32, 15, 5); ctx.fill();
  ctx.fillStyle = '#90a4ae'; rr(ctx, -12, -7.5, 32, 4.6, 2.3); ctx.fill();
  ctx.fillStyle = '#263238'; rr(ctx, 18, -3.6, 28, 7.2, 3); ctx.fill();
  ctx.fillStyle = '#111'; circ(ctx, 46, 0, 3.8); ctx.fill();
  ctx.fillStyle = '#c62828'; rr(ctx, -16, -3, 6, 12, 2.4); ctx.fill();      // coronha
  ctx.fillStyle = '#ffb300'; // cinta de munição pendurada
  for (let i = 0; i < 5; i++) { rr(ctx, -2 + i * 4.4, 7.5 + Math.sin(t * 6 + i) * 0.8, 3.2, 6.4, 1.4); ctx.fill(); }
  if (opts.flash) {
    const fl = 20 + opts.flash * 26;
    const g = ctx.createRadialGradient(48, 0, 1, 48, 0, fl);
    g.addColorStop(0, 'rgba(255,250,210,.98)'); g.addColorStop(0.45, 'rgba(255,180,60,.9)');
    g.addColorStop(1, 'rgba(244,81,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(46, -5.4); ctx.lineTo(48 + fl, 0); ctx.lineTo(46, 5.4);
    ctx.lineTo(48 + fl * 0.42, 10); ctx.lineTo(48 + fl * 0.24, 2); ctx.lineTo(48 + fl * 0.32, -10);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------- projéteis e animais
// opts: {fuse (s restantes|null), panic (0..1), groundAngle (encosta)}
export function drawProj(ctx, kind, x, y, angle, t, vx, vy, opts = {}) {
  ctx.save(); ctx.translate(x, y);
  const a = angle != null ? angle : Math.atan2(vy || 0, vx || 1);
  const fuse = opts.fuse;
  const panic = opts.panic != null ? opts.panic
    : (fuse != null && fuse >= 0 && fuse < 1.6 ? 1 - fuse / 1.6 : 0);
  switch (kind) {
    case 'bazooka': case 'homing': case 'airstrike': case 'bunker': {
      ctx.rotate(a);
      const fl = 12 + Math.sin(t * 46) * 5;
      const g = ctx.createLinearGradient(-14, 0, -14 - fl, 0);
      g.addColorStop(0, '#fff59d'); g.addColorStop(0.45, '#ffb300'); g.addColorStop(1, 'rgba(244,81,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-13, -4.6); ctx.lineTo(-14 - fl, 0); ctx.lineTo(-13, 4.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = kind === 'homing' ? '#c62828' : '#546e7a';
      rr(ctx, -14, -5.4, 27, 10.8, 5.4); ctx.fill();
      ctx.fillStyle = kind === 'homing' ? '#ef5350' : '#78909c';
      poly(ctx, [[10, -5.4], [21, 0], [10, 5.4]]); ctx.fill();
      ctx.fillStyle = '#37474f';
      poly(ctx, [[-14, -5], [-21, -12], [-9, -5]]); ctx.fill();
      poly(ctx, [[-14, 5], [-21, 12], [-9, 5]]); ctx.fill();
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(-4, -5.4, 4, 10.8);
      if (kind === 'homing') { ctx.fillStyle = Math.sin(t * 12) > 0 ? '#ff1744' : '#7f0000'; circ(ctx, 14, 0, 2.6); ctx.fill(); }
      break;
    }
    case 'grenade': case 'cluster': {
      ctx.rotate(t * 7);
      const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, 13);
      g.addColorStop(0, '#8bc34a'); g.addColorStop(1, '#33691e');
      ctx.fillStyle = g; circ(ctx, 0, 0, 11.5); ctx.fill();
      ctx.strokeStyle = 'rgba(27,60,20,.7)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(0, 0, 11.5, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-11.5, 0); ctx.lineTo(11.5, 0); ctx.moveTo(0, -11.5); ctx.lineTo(0, 11.5); ctx.stroke();
      ctx.fillStyle = '#90a4ae'; rr(ctx, -4, -16, 8, 6, 2); ctx.fill();
      ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(6, -16, 4.4, 0, 6.2832); ctx.stroke();
      break;
    }
    case 'holy': {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
      glow.addColorStop(0, 'rgba(255,245,180,.95)'); glow.addColorStop(1, 'rgba(255,210,80,0)');
      ctx.fillStyle = glow; circ(ctx, 0, 0, 30); ctx.fill();
      ctx.rotate(Math.sin(t * 3) * 0.24);
      const g = ctx.createLinearGradient(0, -14, 0, 13);
      g.addColorStop(0, '#fff8e1'); g.addColorStop(1, '#ffca6a');
      ctx.fillStyle = g; ell(ctx, 0, 1, 10.5, 12.5); ctx.fill();
      ctx.fillStyle = '#c62828'; ctx.fillRect(-2.2, -9, 4.4, 19); ctx.fillRect(-7, -4.4, 14, 4.4);
      ctx.strokeStyle = 'rgba(255,220,120,.95)'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(0, -17 + Math.sin(t * 4) * 1.6, 9, 3.4, 0, 0, 6.2832); ctx.stroke(); // auréola
      // penas caindo + pilar de luz
      ctx.fillStyle = 'rgba(255,246,200,.28)';
      ctx.beginPath(); ctx.moveTo(-7, -14); ctx.lineTo(7, -14); ctx.lineTo(13, -64); ctx.lineTo(-13, -64); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,252,240,.92)';
      for (let i = 0; i < 4; i++) {
        const pp = (t * 0.55 + i / 4) % 1;
        const px2 = Math.sin(t * 3 + i * 2.2) * 13, py2 = -12 + pp * 34;
        ctx.save(); ctx.translate(px2, py2); ctx.rotate(Math.sin(t * 5 + i) * 0.9);
        ell(ctx, 0, 0, 2.2, 5); ctx.fill(); ctx.restore();
      }
      break;
    }
    case 'banana': case 'superbanana': {
      ctx.rotate(t * 9);
      // cascas abrindo ao redor
      ctx.fillStyle = '#f9e04b';
      for (let i = 0; i < 3; i++) {
        const pa = i * 2.1 + Math.sin(t * 6 + i) * 0.24;
        ctx.save(); ctx.rotate(pa);
        ctx.beginPath(); ctx.moveTo(4, 0);
        ctx.quadraticCurveTo(15, -8, 21, -2); ctx.quadraticCurveTo(13, 1.4, 4, 3.4);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
      const big = kind === 'superbanana' ? 1.45 : 1;
      ctx.scale(big, big);
      ctx.fillStyle = '#fdd835';
      ctx.beginPath();
      ctx.moveTo(-13, -9); ctx.quadraticCurveTo(-2, 13, 15, 8);
      ctx.quadraticCurveTo(2, 6, -7, -13); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.fillStyle = '#8d6e63'; rr(ctx, -10, -15, 5, 6, 2); ctx.fill();
      if (big > 1) { ctx.fillStyle = '#e53935'; circ(ctx, 2, 2, 3); ctx.fill(); }
      break;
    }
    case 'dynamite': {
      ctx.rotate(a);
      ctx.fillStyle = '#c62828';
      rr(ctx, -13, -9, 26, 6.4, 3); ctx.fill(); rr(ctx, -13, -2.4, 26, 6.4, 3); ctx.fill(); rr(ctx, -13, 4.2, 26, 6.4, 3); ctx.fill();
      ctx.fillStyle = '#7f1d1d'; ctx.fillRect(-3, -10, 6, 21);
      ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(13, -6); ctx.quadraticCurveTo(20, -12, 17, -18); ctx.stroke();
      ctx.fillStyle = Math.sin(t * 30) > 0 ? '#ffd54f' : '#ff8f00';
      circ(ctx, 17, -19, 3.4 + panic * 2.6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,213,79,.9)'; ctx.lineWidth = 1.8;
      for (let i = 0; i < 4; i++) { const sa = t * 17 + i * 1.7;
        ctx.beginPath(); ctx.moveTo(17, -19);
        ctx.lineTo(17 + Math.cos(sa) * (6 + panic * 6), -19 + Math.sin(sa) * (6 + panic * 6)); ctx.stroke(); }
      break;
    }
    case 'mine': drawMine(ctx, 0, 6, true, t); break;
    case 'vase': {
      ctx.rotate(t * 5);
      const g = ctx.createLinearGradient(-10, 0, 10, 0);
      g.addColorStop(0, '#7e57c2'); g.addColorStop(0.5, '#b39ddb'); g.addColorStop(1, '#5e35b1');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-6, -14); ctx.lineTo(6, -14); ctx.quadraticCurveTo(7, -8, 12, -2);
      ctx.quadraticCurveTo(13, 9, 5, 13); ctx.lineTo(-5, 13);
      ctx.quadraticCurveTo(-13, 9, -12, -2); ctx.quadraticCurveTo(-7, -8, -6, -14);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(-6.5, -15.5, 13, 3.4);
      ctx.strokeStyle = 'rgba(255,213,79,.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-11, 3); ctx.quadraticCurveTo(0, 8, 11, 3); ctx.stroke();
      break;
    }
    case 'present': {
      const tremble = 0.3 + panic * 1.6;
      ctx.rotate(Math.sin(t * (4 + panic * 26)) * 0.3);
      ctx.translate(Math.sin(t * 61) * panic * 1.7, Math.cos(t * 53) * panic * 1.4);
      const swell = 1 + Math.sin(t * (5 + panic * 18)) * 0.045 * (1 + panic * 2);
      ctx.scale(swell, swell);
      void tremble;
      ctx.fillStyle = '#e53935'; rr(ctx, -13, -11, 26, 24, 3); ctx.fill();
      ctx.fillStyle = '#c62828'; rr(ctx, -15, -15, 30, 8, 3); ctx.fill();
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(-3, -15, 6, 28); ctx.fillRect(-15, -3, 30, 5.4);
      ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(-6, -18, 6, 3.6, -0.6, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(6, -18, 6, 3.6, 0.6, 0, 6.2832); ctx.stroke();
      break;
    }
    case 'battery': {
      // faíscas elétricas ao redor (mais perto do fim do fuse, mais arcos)
      ctx.strokeStyle = 'rgba(190,240,255,.92)'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      const nArc = 3 + Math.round(panic * 4);
      for (let i = 0; i < nArc; i++) {
        const a0 = t * 7 + i * (6.2832 / nArc);
        const r0 = 15 + Math.sin(t * 31 + i * 2.7) * 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a0) * 9, Math.sin(a0) * 11);
        ctx.lineTo(Math.cos(a0 + 0.3) * r0, Math.sin(a0 + 0.3) * r0);
        ctx.lineTo(Math.cos(a0 + 0.12) * (r0 + 7), Math.sin(a0 + 0.12) * (r0 + 7));
        ctx.stroke();
      }
      ctx.rotate(t * 6);
      ctx.fillStyle = '#37474f'; rr(ctx, -9, -14, 18, 28, 3.4); ctx.fill();
      ctx.fillStyle = '#90a4ae'; rr(ctx, -4, -18, 8, 5, 1.6); ctx.fill();
      ctx.fillStyle = '#aeea00'; rr(ctx, -9, -4, 18, 12, 2); ctx.fill();
      ctx.fillStyle = '#263238';
      poly(ctx, [[2, -12], [-5, 1], [0, 1], [-2, 11], [6, -3], [1, -3]]); ctx.fill(); // raio
      break;
    }
    case 'pie': {
      ctx.rotate(t * 8);
      ctx.fillStyle = '#b0bec5'; ell(ctx, 0, 4, 16, 6); ctx.fill();
      ctx.fillStyle = '#d7a05a'; ell(ctx, 0, 0, 15, 8.5); ctx.fill();
      ctx.strokeStyle = '#a96f35'; ctx.lineWidth = 2.4;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 8 - 5, -6); ctx.lineTo(i * 8 + 5, 5); ctx.stroke(); }
      ctx.fillStyle = '#e53935'; circ(ctx, 0, -7, 4); ctx.fill();
      ctx.strokeStyle = '#33691e'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.quadraticCurveTo(4, -15, 8, -14); ctx.stroke();
      break;
    }
    case 'drone': {
      const f = (vx || 1) < 0 ? -1 : 1; ctx.scale(f, 1);
      ctx.rotate(Math.max(-0.42, Math.min(0.42, (vx || 0) * f * 0.0011)) +
                 Math.max(-0.2, Math.min(0.2, (vy || 0) * 0.0006))); // inclina p/ onde voa
      ctx.translate(0, Math.sin(t * 6.4) * 1.6); // paira tremendo
      ctx.strokeStyle = '#37474f'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, -7); ctx.lineTo(13, -7); ctx.stroke();
      const blur = Math.abs(Math.sin(t * 44));
      ctx.strokeStyle = `rgba(40,40,40,${0.3 + blur * 0.45})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-24, -9); ctx.lineTo(-3, -9); ctx.moveTo(3, -9); ctx.lineTo(24, -9); ctx.stroke();
      const g = ctx.createLinearGradient(0, -8, 0, 10);
      g.addColorStop(0, '#78909c'); g.addColorStop(1, '#455a64');
      ctx.fillStyle = g; ell(ctx, 0, 1, 15, 9.5); ctx.fill();
      ctx.fillStyle = '#263238'; circ(ctx, 7, 3, 5); ctx.fill();
      ctx.fillStyle = Math.sin(t * 10) > 0 ? '#ff1744' : '#7f0000'; circ(ctx, 7, 3, 2.4); ctx.fill();
      ctx.fillStyle = '#ffb300'; rr(ctx, -5, 9, 10, 6, 2); ctx.fill(); // carga explosiva
      ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(-12, 15); ctx.moveTo(10, 8); ctx.lineTo(12, 15); ctx.stroke(); // perninhas
      ctx.fillStyle = Math.sin(t * 12) > 0 ? '#76ff03' : '#33691e'; circ(ctx, -13, -2, 2.2); ctx.fill(); // luz de navegação
      if (panic > 0) { ctx.fillStyle = `rgba(255,60,60,${panic * 0.5})`; ell(ctx, 0, 1, 17, 11); ctx.fill(); }
      break;
    }
    case 'sheep': case 'supersheep': case 'rocketsheep': case 'firesheep': case 'poisonsheep': {
      const f = (vx || 1) < 0 ? -1 : 1; ctx.scale(f, 1);
      if (opts.groundAngle) ctx.rotate(opts.groundAngle * f);
      if (panic > 0) ctx.translate(Math.sin(t * 55) * panic * 1.3, Math.cos(t * 47) * panic * 1.1);
      const wool = kind === 'poisonsheep' ? '#aed581' : '#fafafa';
      const woolD = kind === 'poisonsheep' ? '#7cb342' : '#cfd8dc';
      if (kind === 'rocketsheep' || kind === 'supersheep') {
        const fl = 13 + Math.sin(t * 42) * 5;
        const g = ctx.createLinearGradient(-16, 0, -16 - fl, 0);
        g.addColorStop(0, '#fff59d'); g.addColorStop(1, 'rgba(244,81,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(-15, -5); ctx.lineTo(-16 - fl, 1); ctx.lineTo(-15, 7); ctx.closePath(); ctx.fill();
      }
      if (kind === 'supersheep') { // capa
        ctx.fillStyle = '#c62828';
        ctx.beginPath(); ctx.moveTo(8, -10); ctx.quadraticCurveTo(-16, -16 + Math.sin(t * 9) * 3, -30, -4 + Math.sin(t * 9 + 1) * 4);
        ctx.quadraticCurveTo(-14, 2, 6, 4); ctx.closePath(); ctx.fill();
      }
      const gallop = Math.sin(t * 15);
      ctx.strokeStyle = '#455a64'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 8); ctx.lineTo(-13 + gallop * 5, 18);
      ctx.moveTo(9, 8); ctx.lineTo(13 - gallop * 5, 18);
      ctx.stroke();
      for (let i = 0; i < 9; i++) { // lã fofa
        const a2 = i / 9 * 6.283;
        ctx.fillStyle = i % 2 ? wool : woolD;
        circ(ctx, Math.cos(a2) * 13, -2 + Math.sin(a2) * 8.4, 9.4); ctx.fill();
      }
      ctx.fillStyle = wool; ell(ctx, 0, -2, 16, 11.5); ctx.fill();
      ctx.fillStyle = '#37474f'; ell(ctx, 18, -6, 8.6, 7.4); ctx.fill();      // cabeça
      ctx.fillStyle = wool; circ(ctx, 15, -13, 6.4); ctx.fill(); circ(ctx, 21, -12, 5.4); ctx.fill();
      ctx.fillStyle = '#fff'; circ(ctx, 21, -7, 2.7 + panic * 1.5); ctx.fill();
      ctx.fillStyle = '#111'; circ(ctx, 21.9, -7, panic > 0.4 ? 0.9 : 1.4); ctx.fill();
      if (panic > 0.25) { // gotas de suor do pânico
        ctx.fillStyle = 'rgba(160,220,255,.95)';
        for (let i = 0; i < 3; i++) { const pp = (t * 2.4 + i / 3) % 1;
          ell(ctx, 14 + i * 5 - pp * 7, -16 - pp * 9, 1.7, 2.6); ctx.fill(); }
        ctx.strokeStyle = '#263238'; ctx.lineWidth = 1.7; // boca aberta
        ctx.beginPath(); ctx.arc(24.4, -2.6, 2.2, 0, 6.2832); ctx.stroke();
      }
      ctx.fillStyle = '#37474f'; ell(ctx, 12.5, -4, 4.6, 2.6, 0.7); ctx.fill(); // orelha
      if (kind === 'firesheep') {
        for (let i = 0; i < 4; i++) {
          const fx = -13 + i * 8, fh = 15 + Math.sin(t * 19 + i * 2) * 5;
          const g = ctx.createLinearGradient(0, -8, 0, -8 - fh);
          g.addColorStop(0, 'rgba(255,160,0,.92)'); g.addColorStop(1, 'rgba(244,60,20,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.moveTo(fx - 4.4, -8); ctx.quadraticCurveTo(fx, -8 - fh, fx + 4.4, -8); ctx.closePath(); ctx.fill();
        }
      }
      if (kind === 'poisonsheep') {
        const aura = ctx.createRadialGradient(0, -4, 6, 0, -4, 44);
        aura.addColorStop(0, 'rgba(140,230,70,.32)'); aura.addColorStop(1, 'rgba(140,230,70,0)');
        ctx.fillStyle = aura; circ(ctx, 0, -4, 44); ctx.fill();
        ctx.fillStyle = 'rgba(124,252,0,.7)';
        for (let i = 0; i < 3; i++) { const p = (t * 0.8 + i / 3) % 1; circ(ctx, -8 + i * 9, -12 - p * 15, 2.2 + p * 2); ctx.fill(); }
      }
      break;
    }
    case 'oldlady': {
      const f = (vx || 1) < 0 ? -1 : 1; ctx.scale(f, 1);
      if (opts.groundAngle) ctx.rotate(opts.groundAngle * f);
      // aura de veneno ao redor dela
      const aura = ctx.createRadialGradient(0, -6, 6, 0, -6, 46);
      aura.addColorStop(0, 'rgba(140,230,70,.34)'); aura.addColorStop(1, 'rgba(140,230,70,0)');
      ctx.fillStyle = aura; circ(ctx, 0, -6, 46); ctx.fill();
      ctx.fillStyle = 'rgba(140,230,70,.75)';
      for (let i = 0; i < 4; i++) { const pp = (t * 0.6 + i / 4) % 1;
        circ(ctx, -16 + i * 11, 10 - pp * 38, 2 + pp * 2.6); ctx.fill(); }
      const step = Math.sin(t * 9);
      ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-3, 8); ctx.lineTo(-5 + step * 4, 18); ctx.moveTo(4, 8); ctx.lineTo(6 - step * 4, 18); ctx.stroke();
      ctx.fillStyle = '#7e57c2'; // vestido
      poly(ctx, [[-5, -14], [7, -14], [14, 11], [-12, 11]]); ctx.fill();
      ctx.fillStyle = '#9575cd'; poly(ctx, [[-5, -14], [1, -14], [3, 11], [-6, 11]]); ctx.fill();
      ctx.fillStyle = '#f4b183'; circ(ctx, 1, -20, 8); ctx.fill();            // cabeça
      ctx.fillStyle = '#eceff1'; circ(ctx, -1, -26.5, 6.4); ctx.fill(); circ(ctx, 5, -25, 5); ctx.fill(); // coque grisalho
      ctx.fillStyle = '#263238'; circ(ctx, 4.6, -20, 1.4); ctx.fill();
      ctx.strokeStyle = '#8a4b28'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(4, -16.6, 2.6, 0.2, 2.4); ctx.stroke();
      ctx.strokeStyle = '#f4b183'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(5, -10); ctx.lineTo(14, -2 + step * 2); ctx.stroke();
      ctx.fillStyle = '#c62828'; rr(ctx, 10, -4 + step * 2, 13, 11, 3); ctx.fill(); // bolsa explosiva
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(16.5, -4 + step * 2, 5, Math.PI, 0); ctx.stroke();
      // balão de reclamação (rabiscos + exclamação, sem texto/emoji)
      const bub = 0.85 + Math.sin(t * 3.4) * 0.15;
      ctx.save(); ctx.translate(20, -40); ctx.scale(bub, bub);
      ctx.fillStyle = 'rgba(255,255,255,.94)';
      ell(ctx, 0, 0, 15, 10.5); ctx.fill();
      poly(ctx, [[-8, 7], [-13, 15], [-2, 9]]); ctx.fill();
      ctx.strokeStyle = 'rgba(90,70,60,.8)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
      for (let i = 0; i < 2; i++) { ctx.beginPath();
        ctx.moveTo(-10, -3.4 + i * 5.4);
        ctx.quadraticCurveTo(-4, -5.4 + i * 5.4, 1, -3.4 + i * 5.4);
        ctx.quadraticCurveTo(5, -1.8 + i * 5.4, 7.4, -3.4 + i * 5.4); ctx.stroke(); }
      ctx.fillStyle = '#c62828'; rr(ctx, 9.6, -6.4, 2.8, 7.4, 1.4); ctx.fill();
      circ(ctx, 11, 4, 1.7); ctx.fill();
      ctx.restore();
      if (panic > 0) { ctx.fillStyle = `rgba(255,60,60,${panic * 0.35})`; ell(ctx, 0, -6, 17, 24); ctx.fill(); }
      break;
    }
    case 'turkey': {
      const f = (vx || 1) < 0 ? -1 : 1; ctx.scale(f, 1);
      const step = Math.sin(t * 13);
      ctx.strokeStyle = '#fb8c00'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-3, 9); ctx.lineTo(-5 + step * 4, 18); ctx.moveTo(5, 9); ctx.lineTo(7 - step * 4, 18); ctx.stroke();
      for (let i = 0; i < 5; i++) { // leque da cauda
        const a2 = Math.PI * (0.72 + i * 0.17);
        ctx.fillStyle = i % 2 ? '#8d6e63' : '#a1887f';
        ell(ctx, -13 + Math.cos(a2) * 12, -4 + Math.sin(a2) * 13, 6, 11, a2 + Math.PI / 2); ctx.fill();
      }
      const g = ctx.createLinearGradient(0, -13, 0, 12);
      g.addColorStop(0, '#a1887f'); g.addColorStop(1, '#6d4c41');
      ctx.fillStyle = g; ell(ctx, 0, 0, 16, 12.5); ctx.fill();
      const flap = Math.sin(t * 26) * 0.95; // asa batendo
      ctx.save(); ctx.translate(4, -5); ctx.rotate(-0.5 - flap);
      const wg2 = ctx.createLinearGradient(0, 0, -24, 10);
      wg2.addColorStop(0, '#a1887f'); wg2.addColorStop(1, '#5d4037');
      ctx.fillStyle = wg2;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-16, -7, -27, 3); ctx.quadraticCurveTo(-16, 10, -4, 8);
      ctx.quadraticCurveTo(2, 6, 0, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(70,48,36,.7)'; ctx.lineWidth = 1.7;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-3 - i * 3, 1 + i);
        ctx.quadraticCurveTo(-13 - i * 3, -2 + i * 2, -23 + i * 2, 3 + i * 1.6); ctx.stroke(); }
      ctx.restore();
      if (panic > 0) { ctx.fillStyle = `rgba(255,60,60,${panic * 0.35})`; ell(ctx, 0, 0, 18, 14); ctx.fill(); }
      ctx.strokeStyle = '#5d7fa3'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(12, -6); ctx.quadraticCurveTo(18, -14, 19, -20); ctx.stroke();
      ctx.fillStyle = '#5d7fa3'; circ(ctx, 19.5, -21, 6); ctx.fill();
      ctx.fillStyle = '#fb8c00'; poly(ctx, [[24, -22], [33, -19.6], [24, -17.4]]); ctx.fill();
      ctx.fillStyle = '#e53935'; ell(ctx, 22, -14.5, 2.6, 4.6); ctx.fill();   // barbela
      ctx.fillStyle = '#fff'; circ(ctx, 20.5, -22.6, 2.2); ctx.fill();
      ctx.fillStyle = '#111'; circ(ctx, 21.2, -22.6, 1.15); ctx.fill();
      break;
    }
    case 'tankShell': { // projétil de tanque: ogiva pesada com rastro de fumaça
      ctx.rotate(a);
      ctx.fillStyle = '#5d4a12'; poly(ctx, [[-16, -4], [-23, -9], [-19, 0], [-23, 9], [-16, 4]]); ctx.fill();
      const g = ctx.createLinearGradient(0, -6, 0, 6);
      g.addColorStop(0, '#d8b93e'); g.addColorStop(0.55, '#a8842a'); g.addColorStop(1, '#6d5712');
      ctx.fillStyle = g; rr(ctx, -17, -5.6, 30, 11.2, 5); ctx.fill();
      ctx.fillStyle = '#8a6d1c'; poly(ctx, [[12, -5.6], [26, 0], [12, 5.6]]); ctx.fill();
      ctx.fillStyle = '#c62828'; ctx.fillRect(2, -5.6, 5, 11.2);
      ctx.fillStyle = 'rgba(255,255,255,.45)'; rr(ctx, -14, -4.8, 24, 2.8, 1.4); ctx.fill();
      break;
    }
    case 'rocket': case 'mechMissile': { // foguete do heli / míssil do mech
      ctx.rotate(a);
      const fl = 15 + Math.sin(t * 48) * 5.4;
      const fg = ctx.createLinearGradient(-15, 0, -15 - fl, 0);
      fg.addColorStop(0, '#fff59d'); fg.addColorStop(0.45, '#ffb300'); fg.addColorStop(1, 'rgba(244,81,30,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.moveTo(-14, -4.6); ctx.lineTo(-15 - fl, 0); ctx.lineTo(-14, 4.6); ctx.closePath(); ctx.fill();
      const bodyC = kind === 'rocket' ? '#c62828' : '#ef6c00';
      const g = ctx.createLinearGradient(0, -6, 0, 6);
      g.addColorStop(0, shade(bodyC, 1.35)); g.addColorStop(0.55, bodyC); g.addColorStop(1, shade(bodyC, 0.62));
      ctx.fillStyle = g; rr(ctx, -15, -5.8, 30, 11.6, 5.4); ctx.fill();
      ctx.fillStyle = '#eceff1'; poly(ctx, [[14, -5.8], [27, 0], [14, 5.8]]); ctx.fill();
      ctx.fillStyle = '#37474f';
      poly(ctx, [[-15, -5], [-23, -12.5], [-9, -5.4]]); ctx.fill();
      poly(ctx, [[-15, 5], [-23, 12.5], [-9, 5.4]]); ctx.fill();
      ctx.fillStyle = '#263238'; circ(ctx, 9, 0, 3); ctx.fill();
      ctx.fillStyle = Math.sin(t * 14) > 0 ? '#ff1744' : '#7f0000'; circ(ctx, 9, 0, 1.7); ctx.fill();
      break;
    }
    case 'clusterlet': ctx.scale(0.62, 0.62); drawProj(ctx, 'grenade', 0, 0, a, t, vx, vy, opts); break;
    case 'bananabit': ctx.scale(0.66, 0.66); drawProj(ctx, 'banana', 0, 0, a, t, vx, vy, opts); break;
    case 'vasebit': {
      const fl = 13 + Math.sin(t * 34 + x * 0.1) * 4; // chama atrás do caco
      const fg = ctx.createRadialGradient(0, 0, 1, 0, 0, fl + 6);
      fg.addColorStop(0, 'rgba(255,240,170,.95)'); fg.addColorStop(0.5, 'rgba(255,140,0,.75)');
      fg.addColorStop(1, 'rgba(244,60,20,0)');
      ctx.fillStyle = fg; circ(ctx, 0, 0, fl + 6); ctx.fill();
      ctx.rotate(t * 11);
      ctx.fillStyle = '#b39ddb';
      poly(ctx, [[-8, 5], [0, -10], [9, 4], [2, 8]]); ctx.fill();
      ctx.fillStyle = '#7e57c2'; poly(ctx, [[-8, 5], [0, -10], [1, 6]]); ctx.fill();
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(-6, 2, 13, 3);
      break;
    }
    case 'lacaios': {
      // criaturinha autônoma (identidade incerta no vídeo): diabinho redondo
      // de um olho só, chifrinhos e rabo; amassa/estica conforme o pulo.
      const f = (vx || 1) < 0 ? -1 : 1; ctx.scale(f, 1);
      const stretch = Math.max(-0.22, Math.min(0.3, -(vy || 0) * 0.00055));
      ctx.scale(1 - stretch * 0.55, 1 + stretch);
      if (panic > 0) ctx.translate(Math.sin(t * 58) * panic * 1.4, Math.cos(t * 49) * panic * 1.2);
      const wob = Math.sin(t * 13 + x * 0.05);
      ctx.strokeStyle = '#4a2b6b'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9, 6); // rabo com ponta de seta
      ctx.quadraticCurveTo(-20, 2 + wob * 3, -22, -6 + wob * 4); ctx.stroke();
      ctx.fillStyle = '#4a2b6b';
      poly(ctx, [[-22, -12 + wob * 4], [-17, -4 + wob * 4], [-27, -3 + wob * 4]]); ctx.fill();
      ctx.strokeStyle = '#5e3a8c'; ctx.lineWidth = 4.2; // perninhas chutando
      ctx.beginPath();
      ctx.moveTo(-5, 11); ctx.lineTo(-8 + wob * 4, 18);
      ctx.moveTo(6, 11); ctx.lineTo(9 - wob * 4, 18); ctx.stroke();
      ctx.strokeStyle = '#7e57c2'; ctx.lineWidth = 4; // bracinhos
      ctx.beginPath();
      ctx.moveTo(-11, 0); ctx.lineTo(-17, -4 + wob * 3.4);
      ctx.moveTo(11, 0); ctx.lineTo(17, -4 - wob * 3.4); ctx.stroke();
      const g = ctx.createRadialGradient(-5, -8, 3, 0, 0, 19);
      g.addColorStop(0, '#b39ddb'); g.addColorStop(0.55, '#7e57c2'); g.addColorStop(1, '#4527a0');
      ctx.fillStyle = g; ell(ctx, 0, 0, 14.5, 13.5); ctx.fill(); // corpo redondo
      ctx.fillStyle = '#d1c4e9'; ell(ctx, 1, 6.4, 8.6, 6.4); ctx.fill(); // barriga
      ctx.fillStyle = '#ffd54f'; // chifrinhos
      poly(ctx, [[-11, -9], [-15, -19], [-5, -13]]); ctx.fill();
      poly(ctx, [[11, -9], [15, -19], [5, -13]]); ctx.fill();
      const blink = Math.sin(t * 2.2 + x * 0.03) > 0.96 ? 0.12 : 1;
      ctx.fillStyle = '#fff'; ell(ctx, 3.4, -4.6, 6.8, 7.4 * blink); ctx.fill(); // olho único
      if (blink > 0.5) {
        ctx.fillStyle = panic > 0.35 ? '#c62828' : '#263238';
        circ(ctx, 5 + Math.max(-2, Math.min(2, (vx || 0) * 0.01)), -4.6, panic > 0.35 ? 2.2 : 3); ctx.fill();
        ctx.fillStyle = '#fff'; circ(ctx, 6.2, -6, 1.1); ctx.fill();
      }
      ctx.strokeStyle = '#311b92'; ctx.lineWidth = 2; ctx.lineCap = 'round'; // boquinha
      ctx.beginPath();
      if (panic > 0.3) ctx.arc(4.4, 3.6, 2.8, 0, 6.2832);
      else ctx.arc(4.4, 1.6, 4.2, 0.25, 2.5);
      ctx.stroke();
      ctx.fillStyle = '#fff'; // dentinho
      poly(ctx, [[1.4, 4.6], [4.4, 4.6], [2.9, 8]]); ctx.fill();
      if (panic > 0) { // prestes a explodir: brilho vermelho pulsante
        ctx.fillStyle = `rgba(255,60,60,${panic * (0.3 + Math.sin(t * 26) * 0.18)})`;
        ell(ctx, 0, 0, 16, 15); ctx.fill();
      }
      break;
    }
    default: { // projétil genérico (tiro/fragmento)
      ctx.rotate(a);
      ctx.fillStyle = '#ffd54f'; ell(ctx, 0, 0, 8, 3.6); ctx.fill();
      ctx.fillStyle = '#ff8f00'; ell(ctx, 4, 0, 4, 2.6); ctx.fill();
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- ícones de armas (desenhados)
export function drawIcon(ctx, id, cx, cy, s) {
  ctx.save(); ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(10,30,38,.35)';
  ctx.beginPath(); ctx.ellipse(0, s * 0.36, s * 0.34, s * 0.1, 0, 0, 6.2832); ctx.fill();
  const k = s / 46; ctx.scale(k, k);
  const proj = (kind, ang) => drawProj(ctx, kind, 0, 0, ang == null ? -0.5 : ang, 1.3, 1, -0.4);
  switch (id) {
    case 'bazooka': {
      ctx.rotate(-0.42);
      ctx.fillStyle = '#546e7a'; rr(ctx, -21, -6.4, 42, 12.8, 5); ctx.fill();
      ctx.fillStyle = '#37474f'; rr(ctx, 14, -8.4, 9, 16.8, 3); ctx.fill();
      ctx.fillStyle = '#263238'; circ(ctx, 23, 0, 5.4); ctx.fill();
      ctx.fillStyle = '#78909c'; rr(ctx, -19, -5, 30, 3.6, 1.8); ctx.fill();
      ctx.fillStyle = '#c62828'; ctx.fillRect(-6, -6.4, 5, 12.8);
      ctx.fillStyle = '#37474f'; rr(ctx, -2, 6, 7, 10, 2.4); ctx.fill();   // empunhadura
      rr(ctx, -14, -13, 12, 7, 2.4); ctx.fill();                            // mira
      ctx.fillStyle = '#90caf9'; circ(ctx, -8, -9.5, 2.4); ctx.fill();
      break;
    }
    case 'homing': proj('homing', -0.5); break;
    case 'airstrike': {
      ctx.fillStyle = '#78909c'; // avião
      ell(ctx, 0, -8, 20, 6); ctx.fill();
      poly(ctx, [[-4, -9], [4, -9], [10, 3], [2, 3]]); ctx.fill();
      poly(ctx, [[-19, -10], [-24, -18], [-15, -13]]); ctx.fill();
      ctx.fillStyle = '#90caf9'; circ(ctx, 12, -9.4, 3); ctx.fill();
      proj('bazooka', Math.PI / 2.25);
      ctx.save(); ctx.translate(-11, 12); ctx.scale(0.8, 0.8); drawProj(ctx, 'bazooka', 0, 0, Math.PI / 2.25, 1.3, 0.4, 1); ctx.restore();
      break;
    }
    case 'bunker': {
      ctx.fillStyle = '#8d9aa5'; rr(ctx, -19, 8, 38, 11, 3); ctx.fill();   // solo/blindagem
      ctx.fillStyle = '#607d8b'; rr(ctx, -13, -2, 26, 11, 3); ctx.fill();
      proj('bunker', Math.PI / 2);
      ctx.strokeStyle = '#ef5350'; ctx.lineWidth = 2.6;                    // mira
      ctx.beginPath(); ctx.arc(0, 13.5, 6, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-9, 13.5); ctx.lineTo(-3.4, 13.5); ctx.moveTo(3.4, 13.5); ctx.lineTo(9, 13.5); ctx.stroke();
      break;
    }
    case 'grenade': case 'cluster': case 'holy': case 'banana': case 'superbanana':
    case 'dynamite': case 'vase': case 'present': case 'battery': case 'pie':
    case 'drone': case 'sheep': case 'supersheep': case 'rocketsheep':
    case 'firesheep': case 'poisonsheep': case 'oldlady': case 'turkey':
      proj(id, -0.4); break;
    case 'lacaios': { // três criaturinhas pulando
      ctx.save(); ctx.translate(-11, 7); ctx.scale(0.66, 0.66);
      drawProj(ctx, 'lacaios', 0, 0, 0, 2.1, -1, -160); ctx.restore();
      ctx.save(); ctx.translate(12, 9); ctx.scale(0.6, 0.6);
      drawProj(ctx, 'lacaios', 0, 0, 0, 0.7, 1, 120); ctx.restore();
      ctx.save(); ctx.translate(1, -5); ctx.scale(0.92, 0.92);
      drawProj(ctx, 'lacaios', 0, 0, 0, 1.3, 1, -260); ctx.restore();
      break;
    }
    case 'mine': drawMine(ctx, 0, 9, true, 1.2); break;
    case 'turret': drawTurret(ctx, 0, 15, 100, '#e53935', 1.2, -0.55); break;
    case 'shotgun': {
      ctx.rotate(-0.3);
      ctx.fillStyle = '#6d4c2f'; poly(ctx, [[-22, 2], [-12, -3], [-4, -1], [-6, 7], [-18, 9]]); ctx.fill(); // coronha
      ctx.fillStyle = '#37474f'; rr(ctx, -8, -4.6, 31, 5.6, 2.6); ctx.fill();
      ctx.fillStyle = '#263238'; rr(ctx, 19, -5.6, 6, 7.6, 2); ctx.fill();
      ctx.fillStyle = '#8d6e63'; rr(ctx, 0, 1.4, 13, 5, 2.4); ctx.fill();  // bomba
      ctx.fillStyle = '#c62828'; rr(ctx, -11, 3, 6, 9, 2); ctx.fill();
      break;
    }
    case 'uzi': {
      ctx.rotate(-0.18);
      ctx.fillStyle = '#263238'; rr(ctx, -17, -7, 34, 11, 3); ctx.fill();
      ctx.fillStyle = '#37474f'; rr(ctx, 15, -5.4, 10, 5.4, 2); ctx.fill();
      ctx.fillStyle = '#111'; circ(ctx, 25, -2.7, 2.6); ctx.fill();
      ctx.fillStyle = '#455a64'; rr(ctx, -4, 4, 8, 17, 2.4); ctx.fill();   // carregador
      rr(ctx, -15, 4, 7, 12, 2.4); ctx.fill();
      ctx.fillStyle = '#ffb300'; circ(ctx, 6, -1.5, 2.2); ctx.fill();
      break;
    }
    case 'mounted': {
      drawMounted(ctx, -2, 16, 1.2);
      break;
    }
    case 'punch': {
      ctx.fillStyle = '#c62828'; // luva de boxe
      ell(ctx, 2, -4, 14.5, 15.5); ctx.fill();
      ell(ctx, -10, 4, 7.4, 9.4, 0.5); ctx.fill();                          // polegar
      ctx.fillStyle = '#ef5350'; ell(ctx, -3, -11, 8, 6.4, -0.5); ctx.fill();
      ctx.fillStyle = '#f5f5f5'; rr(ctx, -9, 10, 21, 9, 3); ctx.fill();    // punho
      ctx.strokeStyle = '#bdbdbd'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-9, 14.5); ctx.lineTo(12, 14.5); ctx.stroke();
      break;
    }
    case 'bat': {
      ctx.rotate(0.7);
      const g = ctx.createLinearGradient(-6, 0, 6, 0);
      g.addColorStop(0, '#a96f35'); g.addColorStop(0.5, '#d7a05a'); g.addColorStop(1, '#8a5a28');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-3.4, 20); ctx.lineTo(-8.6, -14); ctx.quadraticCurveTo(0, -22, 8.6, -14);
      ctx.lineTo(3.4, 20); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6d4c2f'; rr(ctx, -4.4, 17, 8.8, 6, 2.6); ctx.fill();
      ctx.strokeStyle = 'rgba(109,76,47,.65)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-2, 14); ctx.lineTo(-4.4, -12); ctx.moveTo(2.4, 14); ctx.lineTo(4.4, -12); ctx.stroke();
      break;
    }
    case 'rope': {
      ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-16, 18); ctx.quadraticCurveTo(-4, -4, 13, -13); ctx.stroke();
      ctx.strokeStyle = '#a1887f'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-16, 18); ctx.quadraticCurveTo(-4, -4, 13, -13); ctx.stroke();
      ctx.fillStyle = '#90a4ae'; // gancho
      ctx.beginPath(); ctx.arc(15, -15, 7.4, Math.PI * 0.7, Math.PI * 2.15); ctx.lineWidth = 4; ctx.strokeStyle = '#90a4ae'; ctx.stroke();
      poly(ctx, [[19, -21], [24, -14], [16.5, -13.4]]); ctx.fill();
      ctx.fillStyle = '#6d4c2f'; circ(ctx, -16, 18, 4.4); ctx.fill();      // nó
      break;
    }
    case 'parachute': {
      ctx.fillStyle = '#e53935';
      ctx.beginPath(); ctx.arc(0, -4, 20, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f5f5f5';
      ctx.beginPath(); ctx.arc(0, -4, 20, Math.PI * 1.3, Math.PI * 1.7); ctx.lineTo(0, -4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#546e7a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-19, -4); ctx.lineTo(-3, 13); ctx.moveTo(19, -4); ctx.lineTo(3, 13); ctx.moveTo(0, -24); ctx.lineTo(0, 13); ctx.stroke();
      ctx.fillStyle = '#f4b183'; circ(ctx, 0, 17, 6.4); ctx.fill();        // cabecinha
      ctx.fillStyle = '#263238'; circ(ctx, -2.2, 16.4, 1.2); ctx.fill(); circ(ctx, 2.2, 16.4, 1.2); ctx.fill();
      break;
    }
    case 'jetpack': {
      ctx.fillStyle = '#546e7a'; rr(ctx, -14, -16, 12, 30, 5); ctx.fill(); rr(ctx, 2, -16, 12, 30, 5); ctx.fill();
      ctx.fillStyle = '#90a4ae'; rr(ctx, -12, -14, 4, 26, 2); ctx.fill(); rr(ctx, 4, -14, 4, 26, 2); ctx.fill();
      ctx.fillStyle = '#c62828'; rr(ctx, -14, -18, 28, 7, 3.4); ctx.fill();
      for (const fx of [-8, 8]) {
        const g = ctx.createLinearGradient(0, 14, 0, 26);
        g.addColorStop(0, '#fff59d'); g.addColorStop(1, 'rgba(244,81,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(fx - 4.6, 14); ctx.lineTo(fx, 27); ctx.lineTo(fx + 4.6, 14); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'teleport': case 'safeteleport': {
      const safe = id === 'safeteleport';
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 21);
      if (safe) { g.addColorStop(0, 'rgba(220,255,220,.95)'); g.addColorStop(0.55, 'rgba(90,200,110,.75)'); g.addColorStop(1, 'rgba(40,140,60,0)'); }
      else { g.addColorStop(0, 'rgba(200,245,255,.95)'); g.addColorStop(0.55, 'rgba(80,200,240,.75)'); g.addColorStop(1, 'rgba(60,120,255,0)'); }
      ctx.fillStyle = g; circ(ctx, 0, 0, 21); ctx.fill();
      ctx.strokeStyle = safe ? '#a5d6a7' : '#b3e5fc'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, 0, 11, 18, 0.25, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, 6, 13, 0.25, 0, 6.2832); ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const [sx, sy] of [[-15, -13], [15, -9], [12, 14], [-13, 11]]) {
        poly(ctx, [[sx, sy - 4.4], [sx + 1.6, sy - 1.6], [sx + 4.4, sy], [sx + 1.6, sy + 1.6], [sx, sy + 4.4], [sx - 1.6, sy + 1.6], [sx - 4.4, sy], [sx - 1.6, sy - 1.6]]); ctx.fill();
      }
      if (safe) { // escudo dourado com visto
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(10, -9.4); ctx.lineTo(10, 1);
        ctx.quadraticCurveTo(10, 9, 0, 14); ctx.quadraticCurveTo(-10, 9, -10, 1);
        ctx.lineTo(-10, -9.4); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#8d6e00'; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-5, -0.6); ctx.lineTo(-1.6, 3.4); ctx.lineTo(5.6, -5.4); ctx.stroke();
      }
      break;
    }
    case 'dig': {
      ctx.rotate(0.5);
      ctx.fillStyle = '#8d6e63'; rr(ctx, -3.4, -20, 6.8, 26, 3); ctx.fill(); // cabo
      ctx.fillStyle = '#90a4ae';
      ctx.beginPath(); ctx.moveTo(-10, 4); ctx.lineTo(10, 4); ctx.quadraticCurveTo(9, 18, 0, 22);
      ctx.quadraticCurveTo(-9, 18, -10, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)'; poly(ctx, [[-8, 6], [-2, 6], [-4, 17], [-7.4, 12]]); ctx.fill();
      ctx.fillStyle = '#6d4c2f'; circ(ctx, -15, 18, 4.6); ctx.fill(); circ(ctx, 14, 19, 3.8); ctx.fill();
      break;
    }
    case 'girder': drawGirder(ctx, 0, 0, -0.28); break;
    default: proj(id, -0.4); break;
  }
  ctx.restore();
}
