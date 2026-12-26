// Minhocaria Online — 6 mapas pré-prontos (decisão do Bruno: sem geração
// aleatória; composição fiel aos mapas do vídeo, leve para o celular).
// Formas rasterizadas identicamente no servidor e no cliente via buildMask().
// Mundo 2400x1350, y para baixo, água na parte inferior (waterY).

import { WORLD_W, WORLD_H, CELL, MASK_W, MASK_H } from './constants.js';

// --- construtores de formas (produzem dados simples) -------------------------
const add = (t, o) => ({ op: 'add', t, ...o });
const sub = (t, o) => ({ op: 'sub', t, ...o });
const poly = (pts) => add('poly', { pts });
const rect = (x, y, w, h) => add('rect', { x, y, w, h });
const ell = (x, y, rx, ry) => add('ellipse', { x, y, rx, ry });
const circ = (x, y, r) => add('circle', { x, y, r });
const hole = (x, y, rx, ry) => sub('ellipse', { x, y, rx, ry });
const bite = (x, y, r) => sub('circle', { x, y, r });

// Colina/ilha: linha de topo (esq->dir) fechada por baixo até `bottom`.
const hill = (top, bottom = WORLD_H) =>
  poly([...top, [top[top.length - 1][0], bottom], [top[0][0], bottom]]);
// Ilha flutuante/penhasco com underside rochoso irregular (sem "cogumelo" liso).
const island = (cx, topY, w, depth) => poly([
  [cx - w / 2, topY + 26], [cx - w / 2 + 40, topY], [cx - w / 4, topY - 14],
  [cx + w / 6, topY - 8], [cx + w / 2 - 46, topY + 4], [cx + w / 2, topY + 34],
  [cx + w / 2 - 52, topY + depth * 0.5], [cx + w / 3.4, topY + depth * 0.78],
  [cx + w / 6, topY + depth * 0.62], [cx + w / 14, topY + depth],
  [cx - w / 7, topY + depth * 0.7], [cx - w / 3.6, topY + depth * 0.92],
  [cx - w / 2 + 58, topY + depth * 0.52],
]);
// Prateleira de gelo irregular: topo ondulado e barriga profunda com dentes.
const shelf = (x, y, w, depth = 95) => poly([
  [x, y + 14], [x + w * 0.12, y - 2], [x + w * 0.34, y + 3], [x + w * 0.55, y - 3],
  [x + w * 0.78, y + 2], [x + w, y + 16], [x + w - 26, y + depth * 0.62],
  [x + w * 0.72, y + depth], [x + w * 0.52, y + depth * 0.68],
  [x + w * 0.3, y + depth * 0.94], [x + 30, y + depth * 0.58],
]);
// Plataforma/ruína retangular com topo levemente irregular.
const plat = (x, y, w, h = 34) => poly([
  [x, y + 8], [x + 18, y], [x + w - 18, y - 4], [x + w, y + 10],
  [x + w - 14, y + h], [x + 14, y + h],
]);
const decor = (kind, x, y, s = 1, flip = false) => ({ kind, x, y, s, flip });

// --- TROPICAL 1: penhascos e ilhas em vários níveis ao pôr do sol -----------
const tropical1 = {
  id: 'tropical1', name: 'Ilhas do Pôr do Sol', theme: 'tropical', waterY: 1215,
  shapes: [
    // penhasco esquerdo alto
    hill([[0, 560], [120, 505], [300, 480], [430, 530], [520, 640], [560, 820], [520, 1080], [430, 1240], [0, 1280]]),
    // ilha central grande, vários níveis
    hill([[700, 900], [820, 760], [1010, 700], [1200, 735], [1330, 820], [1420, 980], [1400, 1220], [760, 1260], [690, 1080]]),
    shelf(930, 560, 330, 110),          // platô alto central
    shelf(1080, 430, 210, 85),          // nível superior
    // ilha direita com ruína
    hill([[1620, 860], [1760, 720], [1960, 680], [2140, 730], [2280, 850], [2400, 900], [2400, 1300], [1680, 1270], [1600, 1040]]),
    shelf(1830, 545, 300, 105),
    // ilhotas flutuantes
    island(620, 430, 240, 120), island(1520, 470, 260, 130), island(330, 300, 200, 100),
    island(2050, 330, 230, 110), island(1180, 250, 190, 90),
    // cavidades / esconderijos
    hole(1050, 950, 150, 90), hole(1950, 930, 130, 80), hole(260, 780, 110, 80),
    bite(1420, 820, 70), bite(560, 700, 62),
  ],
  spawns: [
    [[180, 470], [1150, 400], [1830, 510], [1520, 440], [860, 720]],
    [[330, 450], [1010, 530], [2200, 750], [620, 400], [1240, 730]],
    [[2050, 300], [800, 770], [1880, 665], [430, 500], [1180, 220]],
    [[330, 270], [1360, 840], [1720, 730], [1060, 670], [2250, 820]],
  ],
  buildings: [{ x: 1860, y: 440, w: 240, h: 105, kind: 'ruin' }],
  vehicles: [{ kind: 'heli', x: 1090, y: 520 }, { kind: 'tank', x: 1990, y: 650 }],
  mounted: [{ x: 450, y: 500 }, { x: 1330, y: 790 }],
  turrets: [],
  cratePoints: [[620, 380], [1180, 200], [1520, 420], [2050, 280], [330, 250], [1050, 510], [1980, 500]],
  decor: [
    decor('palm', 150, 500, 1.2), decor('palm', 380, 505, 1, true), decor('palm', 900, 730, 1.1),
    decor('palm', 1300, 790, 1, true), decor('palm', 1750, 730, 1.2), decor('palm', 2220, 800, 1),
    decor('palm', 620, 415, 0.8), decor('palm', 1520, 455, 0.85, true), decor('bush', 240, 490, 1),
    decor('bush', 1120, 720, 1), decor('rock', 760, 860, 1), decor('rock', 2100, 715, 0.9),
    decor('grass', 1000, 560, 1), decor('grass', 1900, 550, 1),
    decor('bigflower', 300, 495, 1.15), decor('bigflower', 1080, 705, 1), decor('bigflower', 2050, 700, 1.2, true),
  ],
};

// --- TROPICAL 2: arquipélago com ponte natural e caverna na ilha maior -------
const tropical2 = {
  id: 'tropical2', name: 'Arquipélago Dourado', theme: 'tropical', waterY: 1225,
  shapes: [
    hill([[0, 820], [160, 700], [360, 660], [520, 760], [560, 1020], [430, 1260], [0, 1290]]),
    hill([[640, 980], [780, 830], [980, 790], [1150, 860], [1220, 1040], [1160, 1260], [700, 1270], [630, 1120]]),
    hill([[1330, 900], [1470, 720], [1680, 660], [1880, 730], [1960, 920], [1900, 1250], [1400, 1260], [1320, 1060]]),
    hill([[2050, 800], [2200, 690], [2400, 720], [2400, 1290], [2120, 1260], [2040, 1000]]),
    shelf(430, 560, 300, 95),           // ponte/platô entre ilha 1 e 2
    shelf(1120, 600, 330, 105),         // platô central alto
    shelf(1780, 520, 300, 100),
    island(860, 430, 230, 110), island(1600, 360, 240, 110), island(240, 420, 210, 100),
    island(2220, 430, 220, 105),
    hole(1620, 950, 170, 105), hole(920, 1020, 130, 85), hole(300, 950, 105, 80),
    bite(1960, 800, 66), bite(560, 900, 60),
  ],
  spawns: [
    [[200, 670], [1280, 570], [2220, 660], [860, 400], [1560, 665]],
    [[400, 640], [760, 820], [1790, 490], [240, 390], [1080, 830]],
    [[1600, 330], [480, 730], [2180, 400], [980, 760], [1450, 700]],
    [[580, 530], [1740, 650], [120, 700], [1350, 570], [2320, 700]],
  ],
  buildings: [{ x: 1810, y: 415, w: 240, h: 105, kind: 'ruin' }],
  vehicles: [{ kind: 'car', x: 930, y: 760 }, { kind: 'heli', x: 1600, y: 330 }, { kind: 'mech', x: 300, y: 640 }],
  mounted: [{ x: 1200, y: 570 }, { x: 540, y: 740 }],
  turrets: [{ x: 1880, y: 705 }],
  cratePoints: [[240, 370], [860, 380], [1600, 310], [2220, 380], [1280, 550], [1930, 470], [580, 510]],
  decor: [
    decor('palm', 140, 730, 1.1), decor('palm', 470, 730, 1, true), decor('palm', 850, 800, 1.1),
    decor('palm', 1500, 695, 1.2), decor('palm', 2280, 695, 1, true), decor('palm', 860, 415, 0.8),
    decor('palm', 1600, 345, 0.85), decor('bush', 1050, 840, 1), decor('bush', 2120, 712, 1),
    decor('rock', 700, 940, 1), decor('rock', 1850, 720, 0.9), decor('grass', 1200, 600, 1), decor('grass', 560, 560, 1),
    decor('bigflower', 760, 845, 1.1), decor('bigflower', 1860, 738, 1.15, true),
  ],
};

// --- RURAL 1: colinas verdes, ruínas, árvore grande, estrutura amarela, ônibus
const rural1 = {
  id: 'rural1', name: 'Colinas e Ruínas', theme: 'rural', waterY: 1230,
  shapes: [
    // chão contínuo ondulado com vale central
    hill([[0, 760], [220, 680], [470, 700], [680, 800], [900, 880], [1120, 840], [1330, 760],
          [1560, 800], [1780, 900], [1980, 860], [2200, 760], [2400, 800]]),
    shelf(120, 540, 340, 92),          // ruína elevada esquerda (fundação)
    shelf(980, 600, 360, 140),          // platô da árvore grande
    shelf(1660, 560, 520, 120),         // estrutura amarela / ônibus elevado
    rect(1720, 600, 46, 210), rect(2060, 600, 46, 240), // pilares do ônibus
    shelf(2060, 430, 280, 95),          // topo direito
    island(620, 430, 240, 105), island(1450, 380, 230, 100),
    hole(1150, 1020, 180, 100), hole(350, 950, 140, 90), hole(2050, 1040, 150, 90),
    bite(900, 880, 64), bite(1780, 900, 60),
  ],
  spawns: [
    [[440, 510], [1150, 570], [2100, 400], [620, 400], [1560, 770]],
    [[380, 670], [1450, 350], [2130, 530], [820, 820], [2300, 740]],
    [[1050, 570], [240, 650], [1750, 530], [1450, 730], [680, 770]],
    [[2200, 730], [800, 830], [140, 510], [1250, 780], [1980, 830]],
  ],
  buildings: [
    { x: 1760, y: 455, w: 340, h: 105, kind: 'bus' },
    { x: 150, y: 435, w: 260, h: 105, kind: 'ruin' },
  ],
  vehicles: [{ kind: 'tank', x: 1330, y: 742 }, { kind: 'car', x: 470, y: 692 }],
  mounted: [{ x: 1150, y: 570 }, { x: 2200, y: 730 }],
  turrets: [{ x: 1010, y: 570 }],
  cratePoints: [[620, 380], [1450, 330], [280, 490], [1150, 550], [1930, 430], [2200, 380], [900, 830]],
  decor: [
    decor('tree', 1160, 600, 1.6), decor('tree', 300, 682, 1.1), decor('tree', 2280, 760, 1.2, true),
    decor('hay', 1720, 560, 1.2), decor('bush', 700, 812, 1),
    decor('bush', 1600, 806, 1), decor('rock', 950, 916, 1), decor('rock', 2050, 850, 0.9),
    decor('grass', 500, 700, 1), decor('grass', 1350, 760, 1), decor('sign', 850, 914, 1),
    decor('tree', 620, 425, 0.8), decor('bush', 1450, 375, 0.8),
  ],
};

// --- RURAL 2: vale com rio, ônibus à esquerda, ruínas dos dois lados ---------
const rural2 = {
  id: 'rural2', name: 'Vale do Ônibus', theme: 'rural', waterY: 1240,
  shapes: [
    hill([[0, 700], [260, 620], [520, 660], [720, 780], [880, 940], [1010, 1080], [1120, 1150],
          [1300, 1120], [1420, 960], [1580, 820], [1800, 740], [2050, 700], [2400, 760]]),
    shelf(140, 470, 520, 130),          // ônibus elevado esquerdo
    rect(210, 510, 46, 190), rect(560, 510, 46, 190),
    shelf(900, 560, 340, 135),          // ruína central
    shelf(1850, 500, 360, 135),         // ruína direita
    shelf(1520, 380, 240, 85),
    island(480, 300, 220, 95), island(2050, 300, 230, 100),
    hole(1900, 950, 160, 95), hole(420, 930, 150, 90),    bite(1420, 900, 62), bite(720, 760, 58),
  ],
  spawns: [
    [[620, 440], [1070, 530], [2050, 270], [1800, 710], [640, 715]],
    [[480, 270], [1650, 790], [300, 600], [2180, 470], [1200, 1090]],
    [[1640, 350], [560, 440], [1500, 855], [320, 600], [2300, 730]],
    [[950, 530], [2050, 670], [480, 630], [1860, 470], [820, 865]],
  ],
  buildings: [
    { x: 220, y: 365, w: 340, h: 105, kind: 'bus' },
    { x: 1880, y: 395, w: 260, h: 105, kind: 'ruin' },
  ],
  vehicles: [{ kind: 'mech', x: 1800, y: 710 }, { kind: 'heli', x: 1070, y: 530 }, { kind: 'tank', x: 2300, y: 730 }],
  mounted: [{ x: 1640, y: 350 }, { x: 700, y: 750 }],
  turrets: [{ x: 1210, y: 530 }],
  cratePoints: [[480, 250], [2050, 250], [390, 340], [1070, 510], [2010, 370], [1640, 330], [1200, 1040]],
  decor: [
    decor('tree', 760, 818, 1.3), decor('tree', 2150, 695, 1.2, true), decor('tree', 120, 685, 1),
    decor('hay', 1580, 800, 1.1), decor('ruin', 1070, 560, 0.85),
    decor('bush', 520, 650, 1), decor('bush', 1850, 730, 1), decor('rock', 1350, 1040, 1),
    decor('grass', 300, 622, 1), decor('grass', 1950, 700, 1), decor('sign', 1450, 930, 1),
  ],
};

// --- NEVE 1: caverna fechada, teto de gelo, palácio ocupável -----------------
const neve1 = {
  id: 'neve1', name: 'Cavernas do Palácio', theme: 'neve', waterY: 1255,
  shapes: [
    // teto espesso de gelo (bloqueia ataque aéreo)
    hill([[0, 0], [2400, 0], [2400, 210], [2150, 300], [1900, 230], [1650, 330], [1400, 250],
          [1150, 340], [900, 260], [650, 350], [420, 270], [180, 340], [0, 280]], 0),
    // chão da caverna com ondulações
    hill([[0, 1020], [300, 950], [620, 990], [900, 920], [1200, 980], [1500, 910], [1800, 970],
          [2100, 930], [2400, 990]]),
    shelf(180, 700, 420, 120),          // prateleira esquerda
    shelf(820, 640, 460, 125),          // prateleira central
    shelf(1560, 660, 560, 130),         // base do palácio
    shelf(1050, 450, 300, 85),          // ponte alta central
    shelf(2050, 470, 300, 85),
    rect(300, 742, 60, 230), rect(980, 682, 60, 250), rect(1980, 704, 60, 240), // pilares
    hole(600, 1120, 170, 85), hole(1650, 1120, 180, 85), hole(1200, 820, 120, 70),
    bite(820, 640, 58), bite(2120, 660, 60),
  ],
  spawns: [
    [[300, 670], [1200, 420], [2060, 630], [620, 960], [2200, 440]],
    [[1050, 610], [450, 945], [1650, 630], [2200, 900], [500, 670]],
    [[2050, 630], [900, 890], [2250, 440], [150, 960], [1350, 915]],
    [[750, 925], [1800, 940], [1150, 610], [350, 670], [2050, 900]],
  ],
  buildings: [{ x: 1660, y: 545, w: 380, h: 115, kind: 'palace' }],
  vehicles: [{ kind: 'mech', x: 1050, y: 610 }, { kind: 'tank', x: 620, y: 960 }],
  mounted: [{ x: 1200, y: 420 }, { x: 390, y: 670 }],
  turrets: [{ x: 1580, y: 630 }],
  cratePoints: [[390, 650], [1050, 590], [1200, 400], [1850, 520], [2200, 420], [900, 870], [1800, 920]],
  decor: [
    decor('icicle', 420, 270, 1.2), decor('icicle', 900, 260, 1), decor('icicle', 1400, 250, 1.3),
    decor('icicle', 1900, 230, 1), decor('snowtree', 260, 700, 1), decor('snowtree', 900, 640, 0.9),
    decor('crystal', 700, 985, 1), decor('crystal', 1750, 965, 1.1), decor('rock', 1300, 975, 1),
    decor('snowman', 500, 976, 1), decor('icicle', 650, 350, 0.9), decor('icicle', 1650, 330, 0.9),
  ],
};

// --- NEVE 2: câmaras ligadas por pontes, palácio à esquerda ------------------
const neve2 = {
  id: 'neve2', name: 'Câmaras de Gelo', theme: 'neve', waterY: 1260,
  shapes: [
    hill([[0, 0], [2400, 0], [2400, 260], [2200, 200], [1980, 320], [1750, 240], [1500, 330],
          [1250, 250], [1000, 340], [760, 260], [520, 340], [280, 260], [0, 330]], 0),
    hill([[0, 980], [280, 920], [560, 1010], [840, 940], [1120, 1020], [1400, 940], [1680, 1010],
          [1960, 930], [2200, 1000], [2400, 950]]),
    shelf(120, 640, 560, 130),          // base do palácio (esquerda)
    shelf(880, 600, 420, 120),          // câmara central
    shelf(1680, 620, 520, 125),         // prateleira direita
    shelf(620, 430, 300, 82),           // ponte alta esquerda
    shelf(1400, 420, 320, 82),          // ponte alta direita
    rect(760, 642, 56, 300), rect(1500, 642, 56, 320), rect(2050, 664, 56, 280),
    hole(1100, 1140, 180, 80), hole(400, 1120, 150, 75), hole(1950, 1120, 160, 80),
    bite(1300, 600, 56), bite(680, 640, 54),
  ],
  spawns: [
    [[640, 610], [1560, 390], [2100, 590], [840, 910], [500, 980]],
    [[1090, 570], [200, 920], [1900, 590], [770, 400], [1680, 980]],
    [[2200, 970], [950, 570], [600, 610], [1400, 910], [2050, 590]],
    [[280, 890], [1250, 960], [1750, 590], [900, 930], [1470, 390]],
  ],
  buildings: [{ x: 180, y: 525, w: 380, h: 115, kind: 'palace' }],
  vehicles: [{ kind: 'heli', x: 1090, y: 570 }, { kind: 'car', x: 1960, y: 900 }, { kind: 'mech', x: 770, y: 400 }],
  mounted: [{ x: 1560, y: 390 }, { x: 1250, y: 570 }],
  turrets: [{ x: 1700, y: 590 }],
  cratePoints: [[370, 500], [770, 380], [1090, 550], [1560, 370], [1940, 570], [840, 890], [1960, 880]],
  decor: [
    decor('icicle', 520, 340, 1.1), decor('icicle', 1000, 340, 1), decor('icicle', 1500, 330, 1.2),
    decor('icicle', 1980, 320, 1), decor('snowtree', 1250, 628, 0.9), decor('snowtree', 2150, 620, 1),
    decor('crystal', 650, 1005, 1), decor('crystal', 1600, 1005, 1.1), decor('snowman', 1450, 935, 1),
    decor('rock', 300, 915, 1), decor('icicle', 760, 260, 0.9), decor('icicle', 1750, 240, 0.9),
  ],
};

export const MAPS = { tropical1, tropical2, rural1, rural2, neve1, neve2 };
export const getMap = (id) => MAPS[id] || MAPS.tropical1;

// --- rasterização da máscara --------------------------------------------------
function pointInPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function buildMask(map) {
  const data = new Uint8Array(MASK_W * MASK_H);
  for (const s of map.shapes) {
    // caixa delimitadora da forma, em células
    let minX = 0, minY = 0, maxX = WORLD_W, maxY = WORLD_H;
    if (s.t === 'poly') {
      minX = Math.min(...s.pts.map(p => p[0])); maxX = Math.max(...s.pts.map(p => p[0]));
      minY = Math.min(...s.pts.map(p => p[1])); maxY = Math.max(...s.pts.map(p => p[1]));
    } else if (s.t === 'rect') { minX = s.x; minY = s.y; maxX = s.x + s.w; maxY = s.y + s.h; }
    else if (s.t === 'ellipse') { minX = s.x - s.rx; maxX = s.x + s.rx; minY = s.y - s.ry; maxY = s.y + s.ry; }
    else if (s.t === 'circle') { minX = s.x - s.r; maxX = s.x + s.r; minY = s.y - s.r; maxY = s.y + s.r; }
    if (maxX - minX <= 0 || maxY - minY <= 0) continue;
    const cx0 = Math.max(0, Math.floor(minX / CELL)), cx1 = Math.min(MASK_W - 1, Math.floor(maxX / CELL));
    const cy0 = Math.max(0, Math.floor(minY / CELL)), cy1 = Math.min(MASK_H - 1, Math.floor(maxY / CELL));
    const val = s.op === 'add' ? 1 : 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      const y = cy * CELL + CELL / 2;
      for (let cx = cx0; cx <= cx1; cx++) {
        const x = cx * CELL + CELL / 2;
        let hit = false;
        if (s.t === 'poly') hit = pointInPoly(s.pts, x, y);
        else if (s.t === 'rect') hit = x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h;
        else if (s.t === 'ellipse') { const dx = (x - s.x) / s.rx, dy = (y - s.y) / s.ry; hit = dx * dx + dy * dy <= 1; }
        else if (s.t === 'circle') { const dx = x - s.x, dy = y - s.y; hit = dx * dx + dy * dy <= s.r * s.r; }
        if (hit) data[cy * MASK_W + cx] = val;
      }
    }
  }
  return { w: MASK_W, h: MASK_H, cell: CELL, data };
}

export function maskSolid(mask, x, y) {
  const cx = Math.floor(x / mask.cell), cy = Math.floor(y / mask.cell);
  if (cx < 0 || cx >= mask.w) return true;        // paredes laterais do mundo
  if (cy < 0) return false;                        // céu aberto acima
  if (cy >= mask.h) return false;                  // abaixo é água/morte
  return mask.data[cy * mask.w + cx] === 1;
}
