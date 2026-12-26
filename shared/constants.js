// Minhocaria Online — constantes compartilhadas (servidor autoritativo + cliente).
// Convenções: mundo 2400x1350, y cresce para BAIXO (canvas), ângulos em radianos
// com 0 = direita, -PI/2 = cima, PI = esquerda, PI/2 = baixo.

export const WORLD_W = 2400;
export const WORLD_H = 1350;
export const CELL = 6;                 // célula da máscara de terreno
export const MASK_W = WORLD_W / CELL;  // 400
export const MASK_H = WORLD_H / CELL;  // 225

export const TICK = 1 / 30;            // passo fixo da simulação (30 Hz)
export const SNAP_EVERY = 2;           // snapshot a cada 2 ticks (15 Hz)
export const MAX_PLAYERS = 4;
export const WORMS_PER_TEAM = 5;

export const GRAVITY = 820;            // u/s^2 para minhocas/animais
export const PROJ_GRAVITY = 720;       // u/s^2 para projéteis
export const WIND_ACCEL = 17;          // aceleração por ponto de vento (x fator da arma)
export const WIND_MAX = 10;

export const WORM_R = 13;              // raio aproximado do corpo
export const WORM_HALF_H = 15;         // metade da altura (centro -> pés)
export const WALK_SPEED = 118;         // u/s
export const JUMP_VX = 175;
export const JUMP_VY = -395;
export const BACKFLIP_VX = 155;
export const BACKFLIP_VY = -545;
export const FALL_DMG_VY = 540;        // vy de pouso acima disso machuca
export const RETREAT_TIME = 5;         // recuo após ação principal (s)
export const ABANDON_TIME = 120;       // desconectado até abandonar (s)
export const SUDDEN_RISE = 7;          // subida da água na morte súbita (u/s)

export const TEAM_COLORS = ['#e23b3b', '#2f7fe0', '#37b24d', '#f2b705'];
export const TEAM_NAMES = ['Vermelhos', 'Azuis', 'Verdes', 'Amarelos'];

// flags da minhoca no snapshot
export const FLAG_BUILDING = 1;
export const FLAG_VEHICLE = 2;
export const FLAG_POISON = 4;
export const FLAG_FIRE = 8;
export const FLAG_CHUTE = 16;
export const FLAG_JETPACK = 32;
export const FLAG_ROPE = 64;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist2 = (x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; };

// RNG determinístico (mulberry32) — mesma seed => mesma partida.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
