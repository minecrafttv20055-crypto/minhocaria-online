// Minhocaria Online — cliente: rede, telas, HUD, input touch e loop de renderização.
// Servidor autoritativo: aqui só enviamos inputs e renderizamos snapshots interpolados.

import { drawIcon, drawWorm, teamColor, TEAM_COLORS } from './art.js';
import { Renderer, drawMapPreview, WORLD_W, WORLD_H } from './render.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------ dados de reserva
// Usados apenas se /shared ainda não estiver disponível; o normal é importar
// maps.js/weapons.js da frente A conforme a SPEC.
const CAT = { boom: 'Explosivos', shot: 'Tiros', melee: 'Corpo a corpo', animal: 'Animais', util: 'Utilidades' };
const FALLBACK_WEAPONS = {
  bazooka:    { name: 'Bazuca', kind: 'arc', cat: CAT.boom, cost: 3, desc: 'Foguete clássico: o vento empurra. Arraste da minhoca para mirar e solte para atirar.' },
  grenade:    { name: 'Granada', kind: 'arc', cat: CAT.boom, fuse: true, cost: 2, desc: 'Explode depois do temporizador (1 a 5s). Quica no terreno.' },
  cluster:    { name: 'Fragmentação', kind: 'arc', cat: CAT.boom, fuse: true, cost: 4, desc: 'Abre em várias bombinhas ao explodir. Ótima contra grupos.' },
  holy:       { name: 'Granada Sagrada', kind: 'arc', cat: CAT.boom, cost: 8, desc: 'Explosão enorme e gloriosa. Cuidado com o raio!' },
  banana:     { name: 'Banana Bomba', kind: 'arc', cat: CAT.boom, fuse: true, cost: 6, desc: 'Quica muito e explode forte. Use o 2º comando para dividir no ar.' },
  superbanana:{ name: 'Super Banana', kind: 'arc', cat: CAT.boom, fuse: true, cost: 9, desc: 'A banana definitiva da Minhocagem. Dano colossal.' },
  dynamite:   { name: 'Dinamite', kind: 'place', cat: CAT.boom, fuse: true, cost: 4, desc: 'Plante ao lado do inimigo e corra: explode em poucos segundos.' },
  mine:       { name: 'Mina', kind: 'place', cat: CAT.boom, cost: 3, desc: 'Toque no mapa para posicionar. Explode quando alguém chega perto.' },
  homing:     { name: 'Míssil Teleguiado', kind: 'homing', cat: CAT.boom, cost: 6, desc: 'Persegue o alvo marcado. Mire na direção geral do inimigo.' },
  airstrike:  { name: 'Ataque Aéreo', kind: 'airstrike', cat: CAT.boom, cost: 7, desc: 'Toque no mapa: uma esquadrilha bombardeia a área marcada.' },
  bunker:     { name: 'Antibunker', kind: 'bunker', cat: CAT.boom, cost: 7, desc: 'Toque no mapa: míssil que perfura o terreno e explode embaixo.' },
  vase:       { name: 'Vaso Ming', kind: 'arc', cat: CAT.boom, cost: 5, desc: 'Relíquia caríssima… que explode em fragmentos. Não pergunte.' },
  present:    { name: 'Presente Surpresa', kind: 'arc', cat: CAT.boom, cost: 4, desc: 'Ninguém sabe o que tem dentro. Provavelmente explosão.' },
  battery:    { name: 'Bateria', kind: 'arc', cat: CAT.boom, cost: 4, desc: 'Descarga elétrica que eletrocuta e empurra quem estiver perto.' },
  pie:        { name: 'Torta na Cara', kind: 'arc', cat: CAT.melee, cost: 2, desc: 'Humilhação deliciosa: dano e empurrão com cobertura de cereja.' },
  punch:      { name: 'Soco', kind: 'melee', cat: CAT.melee, cost: 1, desc: 'Soco direto que empurra o inimigo. Mire e solte bem de perto.' },
  bat:        { name: 'Taco', kind: 'melee', cat: CAT.melee, cost: 3, desc: 'Rebatida de home run: manda o inimigo voando para longe.' },
  shotgun:    { name: 'Espingarda', kind: 'hitscan', cat: CAT.shot, cost: 3, desc: 'Dois tiros por turno, dano alto de perto. Mire arrastando.' },
  uzi:        { name: 'Uzi', kind: 'hitscan', cat: CAT.shot, cost: 4, desc: 'Rajada rápida que perfura e empurra. Segure a mira firme.' },
  mounted:    { name: 'Arma Montada', kind: 'hitscan', cat: CAT.shot, cost: 5, desc: 'Metralhadora fixa do mapa: fique ao lado e atire.' },
  sheep:      { name: 'Carneiro', kind: 'animal', cat: CAT.animal, cost: 4, desc: 'Corre sozinho e explode. 2º comando detona na hora.' },
  supersheep: { name: 'Super Carneiro', kind: 'animal', cat: CAT.animal, cost: 7, desc: 'Carneiro voador de capa: você pilota com as setas.' },
  rocketsheep:{ name: 'Carneiro Foguete', kind: 'animal', cat: CAT.animal, cost: 6, desc: 'Decola em linha reta e explode no impacto.' },
  firesheep:  { name: 'Carneiro de Fogo', kind: 'animal', cat: CAT.animal, cost: 6, desc: 'Deixa um rastro de chamas por onde passa.' },
  poisonsheep:{ name: 'Carneiro Venenoso', kind: 'animal', cat: CAT.animal, cost: 5, desc: 'Envenena quem estiver perto: dano a cada turno.' },
  oldlady:    { name: 'Velhinha', kind: 'animal', cat: CAT.animal, cost: 5, desc: 'Anda devagarinho com a bolsa… e a bolsa explode.' },
  turkey:     { name: 'Peru', kind: 'animal', cat: CAT.animal, cost: 4, desc: 'Corre bicando e explode no fim do passeio.' },
  drone:      { name: 'Drone', kind: 'animal', cat: CAT.animal, cost: 6, desc: 'Voa até onde você mandar e detona com o 2º comando.' },
  lacaios:    { name: 'Lacaios', kind: 'animal', cat: CAT.animal, cost: 5, desc: 'Libera 5 criaturinhas que pulam aleatoriamente e explodem pequenas no fim. Sem controle.' },
  rope:       { name: 'Corda', kind: 'util', cat: CAT.util, cost: 2, desc: 'Mire e atire a corda para balançar até lugares altos.' },
  parachute:  { name: 'Paraquedas', kind: 'util', cat: CAT.util, cost: 1, desc: 'Abre no ar e evita dano de queda. Ative com o botão Usar.' },
  jetpack:    { name: 'Jetpack', kind: 'util', cat: CAT.util, cost: 5, desc: 'Voe com as setas enquanto durar o combustível.' },
  teleport:   { name: 'Teleporte', kind: 'util', cat: CAT.util, cost: 4, desc: 'Toque no mapa para aparecer lá. Não caia na água!' },
  safeteleport:{ name: 'Teleporte seguro', kind: 'util', cat: CAT.util, cost: 5, desc: 'Toque no mapa: pouso garantido em chão seguro, mas encerra o turno sem recuo.' },
  dig:        { name: 'Escavar', kind: 'util', cat: CAT.util, cost: 2, desc: 'Cava um túnel na direção da mira para se esconder.' },
  girder:     { name: 'Viga', kind: 'util', cat: CAT.util, cost: 2, desc: 'Toque no mapa para colocar uma plataforma. Gire com o 2º comando.' },
  turret:     { name: 'Sentinela', kind: 'place', cat: CAT.util, cost: 6, desc: 'Toque no mapa para instalar: atira em inimigos que se mexem.' },
};
const FALLBACK_SCHEMES = {
  classico: { id: 'classico', name: 'Clássico', hp: 100, turnTime: 45, roundTime: 1200, craft: false,
    inv: { bazooka: { ammo: -1, delay: 0 }, grenade: { ammo: -1, delay: 0 }, cluster: { ammo: 2, delay: 0 },
      dynamite: { ammo: 1, delay: 1 }, mine: { ammo: 2, delay: 0 }, homing: { ammo: 1, delay: 2 },
      airstrike: { ammo: 1, delay: 3 }, shotgun: { ammo: 2, delay: 0 }, uzi: { ammo: 1, delay: 1 },
      punch: { ammo: -1, delay: 0 }, bat: { ammo: 1, delay: 1 }, sheep: { ammo: 1, delay: 2 },
      rope: { ammo: 2, delay: 0 }, parachute: { ammo: -1, delay: 0 }, teleport: { ammo: 1, delay: 2 },
      dig: { ammo: -1, delay: 0 }, girder: { ammo: 2, delay: 0 } } },
  intermediario: { id: 'intermediario', name: 'Intermediário', hp: 100, turnTime: 45, roundTime: 1800, craft: true,
    inv: { bazooka: { ammo: -1, delay: 0 }, grenade: { ammo: -1, delay: 0 }, cluster: { ammo: 1, delay: 0 },
      holy: { ammo: 0, delay: 0 }, banana: { ammo: 0, delay: 0 }, dynamite: { ammo: 1, delay: 0 },
      mine: { ammo: 1, delay: 0 }, homing: { ammo: 0, delay: 0 }, airstrike: { ammo: 0, delay: 0 },
      bunker: { ammo: 0, delay: 0 }, shotgun: { ammo: 2, delay: 0 }, uzi: { ammo: 1, delay: 0 },
      punch: { ammo: -1, delay: 0 }, bat: { ammo: 1, delay: 0 }, sheep: { ammo: 0, delay: 0 },
      supersheep: { ammo: 0, delay: 0 }, drone: { ammo: 0, delay: 0 }, turret: { ammo: 0, delay: 0 },
      rope: { ammo: 2, delay: 0 }, parachute: { ammo: -1, delay: 0 }, jetpack: { ammo: 0, delay: 0 },
      teleport: { ammo: 1, delay: 0 }, dig: { ammo: -1, delay: 0 }, girder: { ammo: 2, delay: 0 } } },
  minhocagem: { id: 'minhocagem', name: 'Minhocagem', hp: 150, turnTime: 60, roundTime: 1800, craft: false,
    inv: Object.fromEntries(Object.keys(FALLBACK_WEAPONS).map((id) => [id, { ammo: id === 'superbanana' || id === 'holy' ? 1 : 3, delay: 0 }])) },
};
const SCHEME_DESC = {
  classico: 'Arsenal clássico, 45s por turno, 20 min de rodada. Sem fabricação.',
  intermediario: 'Colete peças nos caixotes e fabrique armas fortes (prontas no próximo turno). 45s por turno.',
  minhocagem: 'Tudo liberado, vida 150, 60s por turno e Super Banana. Caos total.',
};

function fallbackMap(id, name, theme, shapes, extra) {
  return Object.assign({ id, name, theme, shapes, spawns: [], buildings: [], vehicles: [], mounted: [], turrets: [], cratePoints: [], waterY: 1265, decor: [] }, extra || {});
}
const ELL = (x, y, rx, ry) => ({ op: 'add', t: 'ellipse', x, y, rx, ry });
const RECT = (x, y, w, h) => ({ op: 'add', t: 'rect', x, y, w, h });
const FALLBACK_MAPS = [
  fallbackMap('tropical1', 'Ilhas do Pôr do Sol', 'tropical',
    [ELL(420, 980, 430, 300), ELL(1250, 900, 380, 380), ELL(2050, 960, 420, 320), ELL(820, 560, 240, 150), ELL(1680, 520, 260, 160), RECT(0, 1180, 2400, 170)],
    { decor: [{ kind: 'palm', x: 420, y: 700, s: 1.1 }, { kind: 'palm', x: 2050, y: 660, s: 1, flip: 1 }, { kind: 'bush', x: 1250, y: 545, s: 1.2 }, { kind: 'flowers', x: 820, y: 425, s: 1 }],
      vehicles: [{ kind: 'tank', x: 1250, y: 540 }] }),
  fallbackMap('tropical2', 'Falésias Douradas', 'tropical',
    [RECT(60, 620, 520, 640), ELL(320, 640, 300, 130), RECT(1820, 560, 520, 700), ELL(2080, 580, 300, 140), ELL(1200, 1020, 460, 260), ELL(1200, 430, 300, 120)],
    { decor: [{ kind: 'palm', x: 300, y: 530, s: 1 }, { kind: 'flowers', x: 1200, y: 325, s: 1.1 }],
      vehicles: [{ kind: 'heli', x: 1200, y: 330 }] }),
  fallbackMap('rural1', 'Ruínas do Vale', 'rural',
    [ELL(500, 1000, 560, 320), ELL(1350, 940, 520, 360), ELL(2100, 1010, 420, 300), ELL(950, 560, 280, 150), RECT(0, 1190, 2400, 160)],
    { buildings: [{ x: 1020, y: 700, w: 430, h: 150, kind: 'bus' }, { x: 1700, y: 760, w: 330, h: 250, kind: 'ruin' }],
      decor: [{ kind: 'tree', x: 420, y: 700, s: 1.15 }, { kind: 'tree', x: 2150, y: 730, s: 1 }, { kind: 'bush', x: 950, y: 430, s: 1.2 }],
      vehicles: [{ kind: 'car', x: 600, y: 705 }] }),
  fallbackMap('rural2', 'Colinas Nubladas', 'rural',
    [ELL(380, 920, 420, 380), ELL(1150, 1040, 480, 280), ELL(1980, 900, 460, 400), ELL(760, 500, 240, 140), ELL(1620, 470, 260, 150)],
    { buildings: [{ x: 240, y: 640, w: 360, h: 140, kind: 'bus' }],
      decor: [{ kind: 'tree', x: 1980, y: 520, s: 1.2 }, { kind: 'mushroom', x: 1150, y: 775, s: 1.1 }],
      vehicles: [{ kind: 'mech', x: 1620, y: 335 }] }),
  fallbackMap('neve1', 'Palácio de Gelo', 'neve',
    [RECT(0, 180, 2400, 150), ELL(420, 1010, 500, 300), ELL(1300, 960, 520, 340), ELL(2120, 1020, 420, 290), ELL(880, 600, 300, 140), RECT(0, 1200, 2400, 150)],
    { buildings: [{ x: 1080, y: 560, w: 440, h: 300, kind: 'palace' }],
      decor: [{ kind: 'snowtree', x: 360, y: 730, s: 1.15 }, { kind: 'snowman', x: 2050, y: 750, s: 1 }, { kind: 'deadtree', x: 700, y: 760, s: 1 }],
      vehicles: [{ kind: 'tank', x: 420, y: 725 }] }),
  fallbackMap('neve2', 'Caverna Congelada', 'neve',
    [RECT(0, 120, 2400, 260), RECT(0, 420, 330, 930), RECT(2070, 420, 330, 930), ELL(800, 1080, 520, 250), ELL(1650, 1040, 460, 280), ELL(1220, 700, 340, 130)],
    { buildings: [{ x: 1030, y: 430, w: 380, h: 260, kind: 'palace' }],
      decor: [{ kind: 'snowtree', x: 600, y: 855, s: 1 }, { kind: 'snowtree', x: 1850, y: 790, s: 1.1 }],
      vehicles: [{ kind: 'heli', x: 1220, y: 585 }] }),
];
function fallbackBuildMask(map) {
  const w = 400, h = 225, cell = 6, data = new Uint8Array(w * h);
  const inside = (s, x, y) => {
    if (s.t === 'ellipse') { const dx = (x - s.x) / s.rx, dy = (y - s.y) / s.ry; return dx * dx + dy * dy <= 1; }
    if (s.t === 'circle') { const dx = x - s.x, dy = y - s.y; return dx * dx + dy * dy <= s.r * s.r; }
    if (s.t === 'rect') return x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h;
    if (s.t === 'poly') {
      let c = false;
      for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) {
        const [xi, yi] = s.pts[i], [xj, yj] = s.pts[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
      }
      return c;
    }
    return false;
  };
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    const x = cx * cell + 3, y = cy * cell + 3;
    let solid = 0;
    for (const s of map.shapes || []) if (inside(s, x, y)) solid = s.op === 'sub' ? 0 : 1;
    data[cy * w + cx] = solid;
  }
  return { w, h, cell, data };
}

// ------------------------------------------------------------ estado
const S = {
  screen: 'home',
  maps: FALLBACK_MAPS, weapons: { ...FALLBACK_WEAPONS }, schemes: FALLBACK_SCHEMES,
  buildMask: fallbackBuildMask, sharedOk: false,
  ws: null, wsOpen: false, connecting: false, intentionalClose: false,
  reconnectTimer: 0, reconnectDelay: 1000, pendingAfterOpen: null,
  code: null, token: null, playerId: null, host: false, lobby: null,
  players: [], myTeam: -1, mapId: 'tropical1', schemeId: 'classico',
  snapPrev: null, snapCurr: null, tPrev: 0, tCurr: 0,
  selectedWeapon: 'bazooka', detailWeapon: null, fuse: 3, aimAngle: -0.7,
  aim: null, targetMark: null, keys: { left: false, right: false, up: false, down: false },
  wormNames: new Map(), hurtUntil: new Map(), vehicleMaxHp: new Map(),
  turretSeen: new Map(), winnerTeam: null,
  lastTurnKey: '', lastAlertSec: -1, panelTab: 'weapons',
  adaptScale: 1, fpsEma: 60, lastAdaptCheck: 0, goodFpsSince: 0,
};
const sfx = new Sfx();
const renderer = new Renderer($('game'));
const WORM_NAMES = [
  ['Capitão', 'Biscoito', 'Trovão', 'Pipoca', 'Zé Gotinha'],
  ['Almirante', 'Bolacha', 'Relâmpago', 'Paçoca', 'Mergulhão'],
  ['Sargento', 'Cenoura', 'Furacão', 'Amendoim', 'Folha Seca'],
  ['General', 'Quindim', 'Terremoto', 'Castanha', 'Sol Nascente'],
];

async function loadShared() {
  try {
    const [mapsMod, weaponsMod] = await Promise.all([
      import('/shared/maps.js'), import('/shared/weapons.js'),
    ]);
    const maps = Array.isArray(mapsMod.MAPS) ? mapsMod.MAPS : Object.values(mapsMod.MAPS || {});
    if (maps.length) S.maps = maps;
    if (typeof mapsMod.buildMask === 'function') S.buildMask = mapsMod.buildMask;
    if (weaponsMod.WEAPONS) {
      for (const [id, w] of Object.entries(weaponsMod.WEAPONS))
        S.weapons[id] = { ...(FALLBACK_WEAPONS[id] || {}), ...w, id };
    }
    if (weaponsMod.SCHEMES) S.schemes = { ...FALLBACK_SCHEMES, ...weaponsMod.SCHEMES };
    S.sharedOk = true;
  } catch (e) {
    console.warn('[Minhocaria] /shared indisponível, usando dados de reserva:', e && e.message);
  }
  buildMapThumbs();
  renderLobbyConfig();
}

function getMap(id) { return S.maps.find((m) => m.id === id) || S.maps[0]; }
function getScheme(id) { return S.schemes[id] || FALLBACK_SCHEMES.classico; }
const maskCache = new Map();
function maskFor(map) {
  if (!maskCache.has(map.id)) {
    try { maskCache.set(map.id, S.buildMask(map)); }
    catch (e) { maskCache.set(map.id, fallbackBuildMask(map)); }
  }
  return maskCache.get(map.id);
}

// ------------------------------------------------------------ utilidades de UI
let toastTimer = 0;
function toast(msg, info) {
  const t = $('toast');
  t.textContent = msg;
  t.className = info ? 'info' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, info ? 2600 : 4200);
}
let announceTimer = 0;
function announce(text, yourTurn) {
  const a = $('announce');
  a.textContent = text;
  a.className = yourTurn ? 'your-turn' : '';
  a.hidden = false;
  a.style.animation = 'none'; void a.offsetWidth; a.style.animation = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { a.hidden = true; }, 2900);
}
function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec || 0));
  return `${(sec / 60) | 0}:${String(sec % 60).padStart(2, '0')}`;
}
function showScreen(name) {
  S.screen = name;
  $('screen-home').hidden = name !== 'home';
  $('screen-lobby').hidden = name !== 'lobby';
  $('screen-results').hidden = name !== 'results';
  const inGame = name === 'game' || name === 'results';
  $('game').hidden = !inGame;
  $('hud').hidden = name !== 'game';
  document.body.classList.toggle('in-game', inGame);
  if (name !== 'game') closeWeaponPanel();
}
function setConnecting(on, text) {
  $('connecting').hidden = !on;
  if (text) $('connecting-text').textContent = text;
}

// ------------------------------------------------------------ sessão / rede
function saveSession() {
  try {
    if (S.code && S.token) localStorage.setItem('minhocaria.session', JSON.stringify({ code: S.code, token: S.token }));
    else localStorage.removeItem('minhocaria.session');
  } catch (e) { /* sem storage */ }
}
function loadSession() {
  try { return JSON.parse(localStorage.getItem('minhocaria.session') || 'null'); } catch (e) { return null; }
}
function myName() {
  const v = $('input-name').value.trim().slice(0, 16);
  return v || 'Equipe Minhoca';
}
function wsUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:')
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/`;
  return 'ws://localhost:3000/';
}
function send(obj) {
  if (S.ws && S.wsOpen) { S.ws.send(JSON.stringify(obj)); return true; }
  return false;
}
function sendInput(obj) { return send({ t: 'input', ...obj }); }

function connect(afterOpen) {
  if (S.ws && (S.wsOpen || S.ws.readyState === WebSocket.CONNECTING)) {
    if (S.wsOpen && afterOpen) afterOpen();
    else if (afterOpen) S.pendingAfterOpen = afterOpen;
    return;
  }
  S.intentionalClose = false;
  S.connecting = true;
  if (afterOpen) S.pendingAfterOpen = afterOpen;
  let ws;
  try { ws = new WebSocket(wsUrl()); }
  catch (e) { onWsDown('Não consegui conectar ao servidor.'); return; }
  S.ws = ws;
  ws.onopen = () => {
    S.wsOpen = true; S.connecting = false; S.reconnectDelay = 1000;
    const cb = S.pendingAfterOpen; S.pendingAfterOpen = null;
    if (cb) cb();
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    handleMessage(msg);
  };
  ws.onclose = () => { S.wsOpen = false; onWsDown(); };
  ws.onerror = () => { try { ws.close(); } catch (e) { /* ok */ } };
}

function onWsDown(errText) {
  S.connecting = false;
  if (S.intentionalClose) return;
  const session = loadSession();
  if ((S.screen === 'game' || S.screen === 'lobby' || S.screen === 'results') && session && session.code && session.token) {
    setConnecting(true, 'Conexão caiu. Reconectando à sala ' + session.code + '…');
    clearTimeout(S.reconnectTimer);
    S.reconnectTimer = setTimeout(() => {
      connect(() => send({ t: 'rejoin', code: session.code, token: session.token }));
    }, S.reconnectDelay);
    S.reconnectDelay = Math.min(8000, S.reconnectDelay * 1.7);
  } else {
    setConnecting(false);
    showHomeError(errText || 'Conexão com o servidor caiu. Confira sua internet e tente de novo.');
    updateReconnectButton();
  }
}

function showHomeError(msg) {
  if (S.screen === 'home') {
    const e = $('home-error');
    e.textContent = msg; e.hidden = false;
  } else toast(msg);
  sfx.play('error');
}
function friendlyError(msg) {
  const m = String(msg || 'Algo deu errado.');
  const low = m.toLowerCase();
  if (low.includes('cheia') || low.includes('full')) return 'Essa sala já está cheia (4 equipes). Peça outro código ou crie uma sala.';
  if (low.includes('não encontr') || low.includes('nao encontr') || low.includes('invalid') || low.includes('inválid') || low.includes('not found'))
    return 'Código inválido ou sala encerrada. Confira as 5 letras/números e tente de novo.';
  if (low.includes('token') || low.includes('sess')) return 'Sua sessão expirou. Entre de novo com o código da sala.';
  if (low.includes('pronto') || low.includes('ready')) return 'Ainda falta alguém ficar pronto para começar.';
  if (low.includes('jogadores') || low.includes('players')) return 'Precisa de pelo menos 2 equipes para começar.';
  return m;
}

function updateReconnectButton() {
  const session = loadSession();
  const btn = $('btn-reconnect');
  if (session && session.code && session.token) {
    btn.hidden = false;
    btn.textContent = 'Reconectar à sala ' + session.code;
  } else btn.hidden = true;
}

function handleMessage(msg) {
  switch (msg.t) {
    case 'ping': send({ t: 'pong' }); break;
    case 'joined': {
      S.code = msg.code; S.token = msg.token; S.playerId = msg.playerId; S.host = !!msg.host;
      saveSession(); setConnecting(false);
      if (msg.lobby) applyLobby(msg.lobby);
      if (S.screen !== 'game') showScreen('lobby'); // reconexão no meio da partida: o 'start' vem em seguida
      announceLobbyReady();
      break;
    }
    case 'lobby': {
      setConnecting(false);
      applyLobby(msg);
      // durante a partida, 'lobby' da reconexão não pode tirar o jogador do jogo;
      // revanche chega com a tela de resultados aberta
      if (S.screen !== 'lobby' && S.screen !== 'game') showScreen('lobby');
      break;
    }
    case 'error': {
      setConnecting(false);
      const text = friendlyError(msg.msg);
      if (/sessão expirou|Código inválido/.test(text) && S.screen !== 'game') {
        S.code = null; S.token = null; saveSession(); updateReconnectButton();
        if (S.screen === 'lobby') showScreen('home');
      }
      showHomeError(text);
      break;
    }
    case 'start': startGame(msg); break;
    case 'snap': onSnapshot(msg); break;
    case 'events': for (const ev of msg.events || []) onEvent(ev); break;
    case 'over': onGameOver(msg); break;
    default: break;
  }
}
function announceLobbyReady() { /* gancho leve; o lobby já mostra o estado */ }

// ------------------------------------------------------------ lobby
function playerColor(p, idx) { return teamColor(p && p.color, idx); }
function applyLobby(lobby) {
  S.lobby = lobby;
  S.code = lobby.code || S.code;
  if (lobby.mapId) S.mapId = lobby.mapId;
  if (lobby.schemeId) S.schemeId = lobby.schemeId;
  const players = lobby.players || [];
  const me = players.find((p) => p.id === S.playerId);
  if (me) S.host = !!(me.host || lobby.hostId === S.playerId);
  else if (lobby.hostId != null) S.host = lobby.hostId === S.playerId;
  $('room-code').textContent = S.code || '-----';
  $('players-count').textContent = `${players.length}/4 equipes`;
  $('lobby-status').textContent = S.host
    ? 'Você é o anfitrião.'
    : 'Aguardando o anfitrião iniciar…';
  renderPlayerSlots(players);
  renderLobbyConfig();
  const allReady = players.length >= 2 && players.every((p) => p.ready || p.host || p.id === lobby.hostId);
  $('btn-ready').hidden = S.host;
  $('btn-start').hidden = !S.host;
  $('btn-start').disabled = !allReady;
  $('btn-start').textContent = players.length < 2
    ? 'Aguardando equipes…'
    : allReady ? 'Iniciar partida' : 'Aguardando todos ficarem prontos…';
  if (me) {
    $('btn-ready').textContent = me.ready ? 'Pronto! (toque para desfazer)' : 'Estou pronto';
    $('btn-ready').classList.toggle('btn-primary', !!me.ready);
    $('btn-ready').classList.toggle('btn-secondary', !me.ready);
  }
  $('lobby-hint').textContent = S.host
    ? 'Compartilhe o código. Quando todos estiverem prontos, inicie a partida (2 a 4 equipes, 5 minhocas cada).'
    : 'Confira o mapa e o esquema escolhidos pelo anfitrião e toque em “Estou pronto”.';
}

function renderPlayerSlots(players) {
  const wrap = $('player-slots');
  wrap.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const p = players[i];
    const div = document.createElement('div');
    div.className = 'player-slot' + (p ? '' : ' empty') + (p && p.id === S.playerId ? ' me' : '');
    const canvas = document.createElement('canvas');
    canvas.className = 'slot-worm'; canvas.width = 88; canvas.height = 88;
    const color = p ? playerColor(p, i) : '#90a4ae';
    const cctx = canvas.getContext('2d');
    cctx.translate(44, 80); cctx.scale(1.55, 1.55);
    drawWorm(cctx, { x: 0, y: 0, facing: 1, team: i, color, t: i * 1.3 + 0.6, seed: i, vx: 0, vy: 0, hp: 100, maxHp: 100, flags: 0 });
    div.appendChild(canvas);
    const main = document.createElement('div');
    main.className = 'slot-main';
    if (p) {
      const isHost = p.host || (S.lobby && S.lobby.hostId === p.id);
      main.innerHTML = `<div class="slot-name" style="color:${esc(color)}">${esc(p.name)}${p.id === S.playerId ? ' (você)' : ''}</div>
        <div class="slot-sub">${isHost ? 'Anfitrião' : 'Equipe ' + (i + 1)} &middot; 5 minhocas${p.connected === false ? ' &middot; desconectado' : ''}</div>`;
      div.appendChild(main);
      const badge = document.createElement('span');
      if (p.connected === false) { badge.className = 'slot-badge off'; badge.textContent = 'Caiu'; }
      else if (isHost) { badge.className = 'slot-badge host'; badge.innerHTML = '<svg><use href="#i-crown"/></svg>Anfitrião'; }
      else if (p.ready) { badge.className = 'slot-badge ready'; badge.innerHTML = '<svg><use href="#i-check"/></svg>Pronto'; }
      else { badge.className = 'slot-badge'; badge.textContent = 'Aguardando'; }
      div.appendChild(badge);
    } else {
      main.innerHTML = `<div class="slot-name">Vaga livre</div><div class="slot-sub">Esperando alguém entrar com o código…</div>`;
      div.appendChild(main);
    }
    wrap.appendChild(div);
  }
}

function buildMapThumbs() {
  const wrap = $('map-thumbs');
  wrap.innerHTML = '';
  for (const map of S.maps) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = map.name || map.id;
    btn.setAttribute('role', 'option');
    btn.dataset.mapId = map.id;
    const canvas = document.createElement('canvas');
    canvas.width = 192; canvas.height = 108;
    drawMapPreview(canvas, map, maskFor(map));
    btn.appendChild(canvas);
    btn.addEventListener('click', () => {
      sfx.unlock(); sfx.play('click');
      if (!S.host) { toast('Só o anfitrião escolhe o mapa.', true); return; }
      S.mapId = map.id;
      renderLobbyConfig();
      send({ t: 'config', mapId: S.mapId, schemeId: S.schemeId });
    });
    wrap.appendChild(btn);
  }
}
function renderLobbyConfig() {
  const map = getMap(S.mapId);
  $('map-name').textContent = '— ' + (map.name || map.id);
  drawMapPreview($('map-preview'), map, maskFor(map));
  for (const btn of $('map-thumbs').children) {
    btn.classList.toggle('selected', btn.dataset.mapId === S.mapId);
    btn.disabled = !S.host && S.screen === 'lobby';
  }
  for (const btn of $('scheme-row').children) {
    btn.classList.toggle('active', btn.dataset.scheme === S.schemeId);
    btn.disabled = !S.host && S.screen === 'lobby';
  }
  $('scheme-desc').textContent = SCHEME_DESC[S.schemeId] || '';
}

// ------------------------------------------------------------ partida: início/snapshot
function teamIdxOf(ref) {
  if (ref == null) return -1;
  const byId = S.players.findIndex((p) => p.id === ref);
  if (typeof ref === 'string') return byId;
  if (Number.isInteger(ref) && ref >= 0 && ref < S.players.length) {
    if (S.players[ref].id === ref || byId < 0 || byId === ref) return ref;
    return byId;
  }
  return byId;
}
function startGame(msg) {
  setConnecting(false);
  S.mapId = msg.mapId || S.mapId;
  S.schemeId = msg.schemeId || S.schemeId;
  S.players = (msg.players || []).map((p, i) => ({ ...p, color: playerColor(p, i) }));
  S.myTeam = teamIdxOf(msg.yourTeam);
  if (S.myTeam < 0 && Number.isInteger(msg.yourTeam)) S.myTeam = msg.yourTeam;
  S.snapPrev = null; S.snapCurr = null;
  S.wormNames.clear(); S.hurtUntil.clear(); S.vehicleMaxHp.clear();
  S.turretSeen.clear(); S.winnerTeam = null;
  S.selectedWeapon = 'bazooka'; S.detailWeapon = null; S.aim = null; S.targetMark = null;
  S.lastTurnKey = '';
  const map = getMap(S.mapId);
  const destroyed = msg.snapshot && msg.snapshot.destroyed;
  renderer.setMap(map, maskFor(map), destroyed);
  buildTeamBars();
  showScreen('game');
  resize();
  if (msg.snapshot) onSnapshot({ t: 'snap', ...msg.snapshot }, true);
  const active = activeWorm();
  if (active) renderer.centerOn(active.x, active.y, renderer.defaultZoom(), true);
  else renderer.fitAll(true);
  announce('A partida começou! Boa caçada.', false);
  sfx.play('turn');
  updateWeaponPanel();
  updateSelectedChip();
}

function onSnapshot(snap, isInitial) {
  if (snap.destroyed && !isInitial && S.screen === 'game') {
    // reconexão no meio da partida: reconstrói o terreno com as destruições
    const map = getMap(S.mapId);
    renderer.setMap(map, maskFor(map), snap.destroyed);
  }
  S.snapPrev = S.snapCurr; S.tPrev = S.tCurr;
  S.snapCurr = snap; S.tCurr = performance.now();
  if (!S.snapPrev) { S.snapPrev = snap; S.tPrev = S.tCurr; }
  if (myTurn() && snap.selected && S.weapons[snap.selected] && snap.selected !== S.selectedWeapon && !S.aim) {
    S.selectedWeapon = snap.selected;
    S.detailWeapon = snap.selected;
  }
  updateHudFromSnap(snap);
  if (!$('weapon-panel').hidden) updateWeaponPanel();
  updateContextButtons();
}

function snapWorms(snap) { return (snap && snap.worms) || []; }
function wormName(wormId, team) {
  if (!S.wormNames.has(wormId)) {
    const usedInTeam = [...S.wormNames.values()].filter((v) => v.team === team).length;
    const names = WORM_NAMES[((team % 4) + 4) % 4];
    S.wormNames.set(wormId, { team, name: names[usedInTeam % names.length] });
  }
  return S.wormNames.get(wormId).name;
}
function activeWormRaw() {
  const snap = S.snapCurr;
  if (!snap) return null;
  const w = snapWorms(snap).find((x) => x[0] === snap.activeWorm);
  if (!w) return null;
  return { id: w[0], team: teamIdxOf(w[1]), x: w[2], y: w[3], vx: w[4], vy: w[5], hp: w[6], alive: !!w[7], facing: w[8] || 1, flags: w[9] || 0 };
}
function activeWorm() { return activeWormRaw(); }
function myTurn() {
  const snap = S.snapCurr;
  return !!snap && teamIdxOf(snap.turnTeam) === S.myTeam && snap.phase !== 'over';
}
function myTeamData() {
  const snap = S.snapCurr;
  if (!snap || !snap.teams) return null;
  return snap.teams[S.myTeam] || null;
}
function ammoOf(weaponId) {
  const team = myTeamData();
  if (team && team.inv && weaponId in team.inv) {
    const v = team.inv[weaponId];
    return typeof v === 'object' && v ? (v.ammo != null ? v.ammo : 0) : v;
  }
  const scheme = getScheme(S.schemeId);
  const entry = scheme.inv && scheme.inv[weaponId];
  return entry ? entry.ammo : 0;
}
function pendingOf(weaponId) {
  const team = myTeamData();
  return team && team.pending ? (team.pending[weaponId] || 0) : 0;
}

// ------------------------------------------------------------ eventos do servidor
function onEvent(ev) {
  if (!ev || !ev.e) return;
  switch (ev.e) {
    case 'boom':
      renderer.applyBoom(ev.x, ev.y, ev.r || 40, ev.kind); // cratera = r*0.82, igual à sim
      renderer.boomFx(ev.x, ev.y, ev.r || 40, ev.kind, ev);
      sfx.play(ev.kind === 'holy' || ev.kind === 'superbanana' ? 'boom-holy' : 'boom');
      break;
    case 'equip': renderer.equipFx(ev.worm, ev.weapon); break;
    case 'jump': renderer.jumpFx(ev); break;
    case 'tracer': renderer.tracerFx(ev); break;
    case 'zap': renderer.zapFx(ev.x1, ev.y1, ev.x2, ev.y2); break;
    case 'melee': renderer.meleeFx(ev); break;
    case 'bounce': renderer.bounceFx(ev); break;
    case 'hop': renderer.bounceFx({ x: ev.x, y: ev.y, speed: 150 }); break; // pulo dos lacaios: poeira
    case 'place': renderer.placeFx(ev); break;
    case 'rope': renderer.ropeFx(ev); break;
    case 'chute': renderer.chuteFx(ev); break;
    case 'jet': renderer.jetFx(ev); break;
    case 'teleport': renderer.teleportFx(ev); sfx.play('teleport'); break;
    case 'plane': renderer.planeFx(ev); break;
    case 'drill': renderer.drillFx(ev); break;
    case 'vehicle': renderer.vehicleFx(ev); break;
    case 'vehhit': renderer.vehhitFx(ev); break;
    case 'vehdeath': renderer.vehdeathFx(ev); break;
    case 'building': renderer.buildingFx(ev); break;
    case 'mounted': renderer.buildingFx(ev); break;
    case 'animal': renderer.bounceFx({ x: ev.x, y: ev.y + 12, speed: 260 }); break;
    case 'lock': renderer.lockFx(ev); break;
    case 'crateland': renderer.crateLandFx(ev); break;
    case 'craft': renderer.craftFx(ev); break;
    case 'damage': {
      const w = snapWorms(S.snapCurr).find((x) => x[0] === ev.worm);
      const x = ev.x != null ? ev.x : (w ? w[2] : 0);
      const y = ev.y != null ? ev.y : (w ? w[3] : 0);
      renderer.damageFx(x, y, ev.amount || 0);
      S.hurtUntil.set(ev.worm, performance.now() + 650);
      if ((ev.amount || 0) > 0) sfx.play('hurt');
      break;
    }
    case 'die': {
      const w = snapWorms(S.snapCurr).find((x) => x[0] === ev.worm);
      const team = ev.team != null ? teamIdxOf(ev.team) : (w ? teamIdxOf(w[1]) : 0);
      renderer.dieFx(ev.x != null ? ev.x : (w ? w[2] : 0), ev.y != null ? ev.y : (w ? w[3] : 0),
                     (S.players[team] || {}).color || TEAM_COLORS[team % 4],
                     ev.cause, ev.facing || (w ? w[8] : 1), team,
                     S.snapCurr ? S.snapCurr.waterY : null);
      const name = wormName(ev.worm, team);
      const teamName = (S.players[team] || {}).name || '';
      announce(ev.cause === 'water' || ev.cause === 'agua'
        ? `${name} (${teamName}) caiu na água!`
        : `${name} (${teamName}) foi eliminado!`, false);
      sfx.play('die');
      break;
    }
    case 'announce':
      if (performance.now() < (S.suppressAnnounceUntil || 0) && /^(Vez de|Caixote)/.test(ev.text || '')) break;
      announce(ev.text, false);
      break;
    case 'sound': sfx.play(ev.name); break;
    case 'crate':
      announce('Um caixote caiu no mapa!', false);
      break;
    case 'pickup': {
      // floater de coleta no mundo (+50 / +3 peças / nome da arma)
      const label = ev.kind === 'health' ? '+' + (ev.amount || 50)
        : ev.kind === 'parts' ? '+' + (ev.amount || 3) + ' peças'
        : (S.weapons[ev.weapon] ? S.weapons[ev.weapon].name + '!' : 'Arma!');
      if (ev.x != null) {
        if (ev.kind === 'health') renderer.healFx(ev.x, ev.y, ev.amount || 50);
        renderer.pickupFx(ev.x, ev.y, ev.kind === 'health' ? null : label,
                          ev.kind === 'parts' ? '#ffd54f' : '#aeea00');
      }
      sfx.play('pickup');
      break;
    }
    case 'turn': {
      const team = teamIdxOf(ev.team);
      const mine = team === S.myTeam;
      const p = S.players[team];
      if (mine) { announce('Sua vez! Faça valer.', true); S.suppressAnnounceUntil = performance.now() + 1200; }
      else announce(`Vez de ${p ? p.name : 'outra equipe'}`, false);
      if (mine) sfx.play('turn');
      S.lastAlertSec = -1;
      S.targetMark = null;
      // câmera vai para a minhoca ativa no começo do turno
      setTimeout(() => {
        const w = activeWorm();
        if (w) renderer.centerOn(w.x, w.y, Math.max(renderer.cam.zoom, renderer.defaultZoom() * 0.92));
      }, 60);
      if (mine) sendInput({ a: 'select', weapon: S.selectedWeapon });
      updateContextButtons();
      break;
    }
    case 'splash':
      renderer.splashFx(ev.x, ev.y, false);
      sfx.play('splash');
      break;
    case 'fire': {
      renderer.fireFx(ev); // clarão, fumaça, recuo, cápsula, sopro traseiro
      const w = S.weapons[ev.weapon];
      sfx.play(ev.weapon === 'bazooka' || ev.weapon === 'homing' ? 'bazooka'
        : w && w.kind === 'hitscan' ? 'shoot'
        : w && w.kind === 'animal' ? (ev.weapon.includes('sheep') ? 'sheep' : 'launch')
        : 'launch');
      if (renderer.cam.mode !== 'free') renderer.cam.mode = 'follow';
      break;
    }
    case 'crafted': {
      const mine = teamIdxOf(ev.team) === S.myTeam;
      const name = S.weapons[ev.weapon] ? S.weapons[ev.weapon].name : ev.weapon;
      if (ev.x) renderer.craftedFx(ev, mine ? name + ' pronto!' : null);
      announce(mine ? `${name} fabricado! Pronto no seu próximo turno.` : `Uma equipe fabricou ${name}.`, mine);
      if (mine) sfx.play('craft');
      if (!$('weapon-panel').hidden) updateWeaponPanel();
      break;
    }
    case 'water':
      announce('Morte súbita! A água está subindo!', false);
      sfx.play('alert');
      break;
    default: break;
  }
}

function onGameOver(msg) {
  const results = (msg.results || []).slice().sort((a, b) => (a.place || 99) - (b.place || 99));
  const winner = results.find((r) => r.playerId === msg.winnerId) || results[0];
  const winnerTeam = winner ? teamIdxOf(winner.playerId) : -1;
  S.winnerTeam = winnerTeam >= 0 ? winnerTeam : null;
  $('winner-name').textContent = winner ? winner.name : 'Empate';
  $('winner-name').style.color = winner ? teamColor(winner.color, winnerTeam) : '#fff';
  const tbody = $('results-table').querySelector('tbody');
  tbody.innerHTML = '';
  results.forEach((r, i) => {
    const team = teamIdxOf(r.playerId);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.place || i + 1}º</td>
      <td class="team-cell"><span class="team-dot" style="background:${esc(teamColor(r.color, team))}"></span>${esc(r.name)}${r.playerId === S.playerId ? ' (você)' : ''}</td>
      <td>${Math.round(r.damage || 0)}</td><td>${r.kills || 0}</td><td>${r.wormsLeft != null ? r.wormsLeft : '—'}</td>`;
    tbody.appendChild(tr);
  });
  showScreen('results');
  if (msg.winnerId === S.playerId) sfx.play('victory');
  else sfx.play('die');
}

// ------------------------------------------------------------ HUD
function buildTeamBars() {
  const wrap = $('team-bars');
  wrap.innerHTML = '';
  S.players.forEach((p, i) => {
    const div = document.createElement('div');
    div.className = 'team-bar';
    div.title = p.name + (i === S.myTeam ? ' (você)' : '');
    div.innerHTML = `<span class="team-bar-main">
        <span class="team-bar-name">${esc(p.name)}${i === S.myTeam ? ' (você)' : ''}</span>
        <span class="team-bar-track"><span class="team-bar-fill" style="background:${esc(playerColor(p, i))};width:100%"></span></span>
      </span>
      <span class="team-bar-hp">—</span>
      <span class="team-bar-worms"></span><span class="team-bar-parts"></span>`;
    const avatar = document.createElement('canvas');
    avatar.className = 'team-avatar'; avatar.width = 64; avatar.height = 64;
    const actx = avatar.getContext('2d');
    actx.translate(32, 58); actx.scale(1.05, 1.05);
    drawWorm(actx, { x: 0, y: 0, facing: 1, team: i, color: playerColor(p, i), t: i * 1.3 + 0.6, seed: i, vx: 0, vy: 0, hp: 100, maxHp: 100, flags: 0 });
    div.prepend(avatar);
    wrap.appendChild(div);
  });
}
const PHASE_LABEL = { turn: 'Turno', action: 'Ação!', retreat: 'Recuo', settle: 'Aguardando…', over: 'Fim' };
function updateHudFromSnap(snap) {
  const scheme = getScheme(S.schemeId);
  const maxTeamHp = (scheme.hp || 100) * 5;
  const bars = $('team-bars').children;
  (snap.teams || []).forEach((team, i) => {
    const bar = bars[i];
    if (!bar) return;
    const hp = Math.max(0, Math.round(team.hp || 0));
    bar.querySelector('.team-bar-hp').textContent = hp;
    bar.querySelector('.team-bar-fill').style.width = clamp(hp / maxTeamHp * 100, 0, 100) + '%';
    const wormsEl = bar.querySelector('.team-bar-worms');
    wormsEl.textContent = team.worms != null ? `×${team.worms}` : '';
    wormsEl.title = team.worms != null ? `${team.worms} minhocas vivas` : '';
    const partsEl = bar.querySelector('.team-bar-parts');
    partsEl.textContent = scheme.craft ? `${team.parts || 0} pç` : '';
    partsEl.title = scheme.craft ? `${team.parts || 0} peças para fabricar` : '';
    bar.classList.toggle('turn', teamIdxOf(snap.turnTeam) === i && snap.phase !== 'over');
    bar.classList.toggle('dead', hp <= 0 || team.worms === 0);
  });
  $('round-clock').textContent = fmtClock(snap.roundTime);
  $('round-clock').classList.toggle('sudden', !!snap.suddenDeath);
  const wind = snap.wind || 0;
  const arrows = $('wind-arrows');
  if (wind === 0) arrows.textContent = 'sem vento';
  else {
    const n = clamp(Math.ceil(Math.abs(wind) / 2), 1, 5);
    arrows.textContent = (wind > 0 ? '▶' : '◀').repeat(n) + ' ' + Math.abs(wind);
  }
  arrows.classList.toggle('strong', Math.abs(wind) >= 7);
  $('phase-label').textContent = snap.suddenDeath ? 'Morte súbita' : (PHASE_LABEL[snap.phase] || '');
  updateSelectedChip();
}
function updateTimerHud() {
  const snap = S.snapCurr;
  if (!snap || S.screen !== 'game') return;
  const sec = Math.max(0, Math.ceil(snap.turnTime || 0));
  const el = $('turn-timer');
  if (el.textContent !== String(sec)) el.textContent = sec;
  el.classList.toggle('low', sec <= 5 && snap.phase === 'turn');
  if (myTurn() && snap.phase === 'turn' && sec <= 5 && sec > 0 && sec !== S.lastAlertSec) {
    S.lastAlertSec = sec;
    sfx.play('alert');
  }
}

// ------------------------------------------------------------ arsenal / fabricação
const CAT_ORDER = ['Projéteis', 'Explosivos', 'Tiros', 'Corpo a corpo', 'Animais', 'Utilidades', 'Estruturas'];
function weaponCat(w) {
  const c = w.cat || CAT.util;
  const map = { 'projéteis': 'Projéteis', explosivos: 'Explosivos', tiro: 'Tiros', tiros: 'Tiros',
    'corpo a corpo': 'Corpo a corpo', animais: 'Animais', utilidades: 'Utilidades', estruturas: 'Estruturas',
    boom: 'Explosivos', shot: 'Tiros', melee: 'Corpo a corpo', animal: 'Animais', util: 'Utilidades' };
  return map[String(c).toLowerCase()] || c;
}
function schemeWeaponIds() {
  const scheme = getScheme(S.schemeId);
  const ids = scheme.inv ? Object.keys(scheme.inv) : Object.keys(S.weapons);
  return ids.filter((id) => S.weapons[id]);
}
function isFuseWeapon(id) {
  const w = S.weapons[id];
  return !!(w && (w.fuse || ['grenade', 'cluster', 'banana', 'superbanana', 'dynamite'].includes(id)));
}
function isTargetWeapon(id) {
  const w = S.weapons[id];
  if (!w) return false;
  return w.kind === 'airstrike' || w.kind === 'bunker' || id === 'teleport' || id === 'safeteleport' || id === 'girder' || id === 'turret' || id === 'mine';
}
function isAimWeapon(id) {
  const w = S.weapons[id];
  if (!w) return false;
  return ['arc', 'homing', 'hitscan', 'melee', 'animal'].includes(w.kind) || id === 'dig' || id === 'rope';
}
function drawIconInto(canvas, id) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawIcon(ctx, id, canvas.width / 2, canvas.height / 2, canvas.width * 0.92);
}
function ammoText(id) {
  const ammo = ammoOf(id);
  const pending = pendingOf(id);
  if (pending > 0 && ammo <= 0) return 'a caminho';
  return ammo < 0 ? '∞' : String(ammo);
}
function updateWeaponPanel() {
  const scheme = getScheme(S.schemeId);
  $('tab-craft').hidden = !scheme.craft;
  const crafting = S.panelTab === 'craft' && scheme.craft;
  $('tab-weapons').classList.toggle('active', !crafting);
  $('tab-craft').classList.toggle('active', crafting);
  $('weapon-grid').hidden = crafting;
  $('craft-list').hidden = !crafting;
  if (crafting) buildCraftList();
  else buildWeaponGrid();
  updateWeaponDetail(S.detailWeapon || S.selectedWeapon);
}
function buildWeaponGrid() {
  const grid = $('weapon-grid');
  grid.innerHTML = '';
  const byCat = new Map();
  for (const id of schemeWeaponIds()) {
    const cat = weaponCat(S.weapons[id]);
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(id);
  }
  const cats = [...CAT_ORDER.filter((c) => byCat.has(c)), ...[...byCat.keys()].filter((c) => !CAT_ORDER.includes(c))];
  const scheme = getScheme(S.schemeId);
  for (const cat of cats) {
    const h = document.createElement('div');
    h.className = 'wp-cat'; h.textContent = cat;
    grid.appendChild(h);
    const row = document.createElement('div');
    row.className = 'wp-row';
    for (const id of byCat.get(cat)) {
      const w = S.weapons[id];
      const ammo = ammoOf(id);
      const pending = pendingOf(id);
      const delay = scheme.inv && scheme.inv[id] ? (scheme.inv[id].delay || 0) : 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wp-item'
        + (id === (S.detailWeapon || S.selectedWeapon) ? ' selected' : '')
        + (id === S.selectedWeapon ? ' equipped' : '')
        + (ammo === 0 && pending === 0 ? ' locked' : '');
      btn.dataset.weapon = id;
      const canvas = document.createElement('canvas');
      canvas.width = 96; canvas.height = 96;
      drawIconInto(canvas, id);
      btn.appendChild(canvas);
      const name = document.createElement('span');
      name.className = 'wp-name'; name.textContent = w.name || id;
      btn.appendChild(name);
      const badge = document.createElement('span');
      badge.className = 'wp-ammo'; badge.textContent = ammoText(id);
      btn.appendChild(badge);
      if (ammo === 0 && delay > 0 && pending === 0) {
        const lock = document.createElement('span');
        lock.className = 'wp-lock'; lock.textContent = `atraso ${delay}`;
        btn.appendChild(lock);
      } else if (pending > 0) {
        const lock = document.createElement('span');
        lock.className = 'wp-lock'; lock.textContent = 'próximo turno';
        btn.appendChild(lock);
      }
      btn.addEventListener('click', () => onWeaponTap(id));
      row.appendChild(btn);
    }
    grid.appendChild(row);
  }
}
function buildCraftList() {
  const list = $('craft-list');
  list.innerHTML = '';
  const team = myTeamData();
  const parts = team ? (team.parts || 0) : 0;
  const head = document.createElement('div');
  head.className = 'craft-head';
  head.innerHTML = `Você tem <strong>${parts} peças</strong>. Pegue mais nos caixotes de engrenagem. O item fabricado fica <strong>pronto no seu próximo turno</strong>.`;
  list.appendChild(head);
  const scheme = getScheme(S.schemeId);
  const ids = schemeWeaponIds()
    .map((id) => ({ id, cost: (scheme.inv[id] && scheme.inv[id].cost) || S.weapons[id].cost || 0 }))
    .filter((x) => x.cost > 0)
    .sort((a, b) => a.cost - b.cost);
  for (const { id, cost } of ids) {
    const w = S.weapons[id];
    const pending = pendingOf(id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'craft-item' + (pending > 0 ? ' pending' : '');
    btn.disabled = parts < cost;
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 96;
    drawIconInto(canvas, id);
    btn.appendChild(canvas);
    const main = document.createElement('div');
    main.className = 'craft-main';
    main.innerHTML = `<div class="craft-name">${esc(w.name || id)}${pending > 0 ? ' — a caminho' : ''}</div>
      <div class="craft-desc">${esc(w.desc || '')}</div>`;
    btn.appendChild(main);
    const costEl = document.createElement('div');
    costEl.className = 'craft-cost';
    costEl.innerHTML = `${cost}<small>peças</small>`;
    btn.appendChild(costEl);
    btn.addEventListener('click', () => {
      sfx.unlock();
      if (!myTurn()) { toast('Fabricar só durante o seu turno.', true); return; }
      sendInput({ a: 'craft', weapon: id });
      sfx.play('click');
      toast(`Fabricando ${w.name || id}… pronto no próximo turno.`, true);
    });
    list.appendChild(btn);
  }
}
function updateWeaponDetail(id) {
  const w = S.weapons[id];
  if (!w) return;
  drawIconInto($('detail-icon'), id);
  $('detail-name').textContent = w.name || id;
  $('detail-desc').textContent = w.desc || '';
  const scheme = getScheme(S.schemeId);
  const delay = scheme.inv && scheme.inv[id] ? (scheme.inv[id].delay || 0) : 0;
  const bits = [`Munição: ${ammoText(id)}`];
  if (delay > 0) bits.push(`atraso de ${delay} rodada${delay > 1 ? 's' : ''}`);
  if (isFuseWeapon(id)) bits.push('temporizador 1–5s');
  if (isTargetWeapon(id)) bits.push('toque no mapa p/ mirar');
  $('detail-meta').textContent = bits.join(' · ');
  const equip = $('btn-equip');
  const ammo = ammoOf(id);
  equip.disabled = ammo === 0 && pendingOf(id) === 0;
  equip.textContent = id === S.selectedWeapon ? 'Equipado' : 'Equipar';
}
function onWeaponTap(id) {
  sfx.unlock(); sfx.play('click');
  if (S.detailWeapon === id || id === S.selectedWeapon) {
    equipWeapon(id);
    closeWeaponPanel();
    return;
  }
  S.detailWeapon = id;
  updateWeaponPanel();
}
function equipWeapon(id) {
  S.selectedWeapon = id;
  const aw0 = activeWorm();
  if (aw0) renderer.equipFx(aw0.id, id);
  S.detailWeapon = id;
  S.targetMark = null;
  const w = activeWorm();
  if (w) S.aimAngle = w.facing >= 0 ? -0.7 : Math.PI + 0.7;
  if (myTurn()) sendInput({ a: 'select', weapon: id });
  updateSelectedChip();
  updateContextButtons();
  const weapon = S.weapons[id];
  if (isTargetWeapon(id) && myTurn()) announce(`${weapon.name}: toque no mapa para escolher o alvo.`, true);
}
function openWeaponPanel() {
  S.detailWeapon = S.selectedWeapon;
  $('weapon-panel').hidden = false;
  updateWeaponPanel();
}
function closeWeaponPanel() { $('weapon-panel').hidden = true; }
function updateSelectedChip() {
  const chip = $('selected-chip');
  if (S.screen !== 'game') { chip.hidden = true; return; }
  const w = S.weapons[S.selectedWeapon];
  chip.hidden = false;
  drawIconInto($('selected-icon'), S.selectedWeapon);
  $('selected-name').textContent = w ? (w.name || S.selectedWeapon) : S.selectedWeapon;
  $('selected-ammo').textContent = 'Munição: ' + ammoText(S.selectedWeapon)
    + (isFuseWeapon(S.selectedWeapon) ? ` · tempo ${S.fuse}s` : '');
  $('fuse-row').hidden = !(myTurn() && isFuseWeapon(S.selectedWeapon));
  $('target-hint').hidden = !(myTurn() && isTargetWeapon(S.selectedWeapon) && S.snapCurr && S.snapCurr.phase === 'turn');
}

// ------------------------------------------------------------ botões contextuais
const VEHICLE_NAME = { tank: 'tanque', heli: 'helicóptero', car: 'carro', mech: 'robô' };
const BUILDING_NAME = { bus: 'ônibus', palace: 'palácio', ruin: 'ruínas' };
function contextInfo() {
  const w = activeWorm();
  const snap = S.snapCurr;
  if (!w || !snap) return { label: 'Usar', show: false };
  if (w.flags & 2) return { label: 'Sair do veículo', show: true, action: 'use' };
  if (w.flags & 1) return { label: 'Sair da construção', show: true, action: 'use' };
  for (const v of snap.vehicles || []) {
    if (Math.hypot(v[3] - w.x, v[4] - w.y) < 105)
      return { label: 'Entrar no ' + (VEHICLE_NAME[v[1]] || 'veículo'), show: true, action: 'use' };
  }
  const map = getMap(S.mapId);
  for (const b of map.buildings || []) {
    if (w.x > b.x - 46 && w.x < b.x + b.w + 46 && w.y > b.y - 30 && w.y < b.y + b.h + 46)
      return { label: 'Entrar: ' + (BUILDING_NAME[b.kind] || 'construção'), show: true, action: 'use' };
  }
  const weapon = S.weapons[S.selectedWeapon];
  if (weapon && weapon.kind === 'place' && !isTargetWeapon(S.selectedWeapon))
    return { label: 'Colocar aqui', show: true, action: 'place' };
  if (['parachute', 'jetpack', 'rope', 'dig'].includes(S.selectedWeapon))
    return { label: 'Usar ' + (weapon ? weapon.name.toLowerCase() : ''), show: true, action: 'use' };
  return { label: 'Usar', show: false, action: 'use' };
}
function updateContextButtons() {
  const mine = myTurn();
  const snap = S.snapCurr;
  const phase = snap ? snap.phase : '';
  const ctx = contextInfo();
  const useBtn = $('btn-use');
  useBtn.hidden = !(mine && ctx.show);
  $('use-label').textContent = ctx.label;
  useBtn.dataset.action = ctx.action;
  const secondBtn = $('btn-second');
  const secondWeapons = ['banana', 'superbanana', 'sheep', 'supersheep', 'rocketsheep', 'firesheep', 'poisonsheep', 'oldlady', 'turkey', 'drone', 'rope'];
  const showSecond = mine && (phase === 'action' || secondWeapons.includes(S.selectedWeapon) || S.selectedWeapon === 'girder');
  secondBtn.hidden = !showSecond;
  secondBtn.querySelector('span').textContent =
    S.selectedWeapon === 'girder' ? 'Girar viga'
    : S.selectedWeapon === 'banana' || S.selectedWeapon === 'superbanana' ? 'Dividir'
    : S.selectedWeapon === 'rope' ? 'Soltar corda'
    : 'Detonar / 2º comando';
  $('btn-end').disabled = !mine;
  for (const id of ['btn-left', 'btn-right', 'btn-up', 'btn-down', 'btn-jump', 'btn-flip'])
    $(id).disabled = !mine;
  updateSelectedChip();
}

// ------------------------------------------------------------ input: botões e teclado
function sendKeys() {
  if (myTurn()) sendInput({ a: 'keys', ...S.keys });
}
function setKey(name, value) {
  if (S.keys[name] === value) return;
  S.keys[name] = value;
  sendKeys();
}
function bindHold(id, key) {
  const btn = $(id);
  const on = (e) => { e.preventDefault(); sfx.unlock(); btn.classList.add('pressed'); setKey(key, true); };
  const off = (e) => { e.preventDefault(); btn.classList.remove('pressed'); setKey(key, false); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}
function bindTap(id, fn) {
  const btn = $(id);
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.unlock(); fn(); });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}
function rotateAim(dir, dt) {
  // dir -1 = mirar mais para cima, +1 = mais para baixo (respeita o lado da mira)
  const side = Math.cos(S.aimAngle) >= 0 ? 1 : -1;
  S.aimAngle += dir * side * dt * 1.7;
  sendAimThrottled();
}
let lastAimSent = 0;
function sendAimThrottled() {
  const now = performance.now();
  if (now - lastAimSent < 90 || !myTurn()) return;
  lastAimSent = now;
  sendInput({ a: 'aim', angle: S.aimAngle });
}

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
};
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (KEYMAP[e.code]) { e.preventDefault(); setKey(KEYMAP[e.code], true); }
  else if (e.code === 'Space') { e.preventDefault(); if (myTurn() && !e.repeat) { sendInput({ a: 'jump', back: e.shiftKey }); sfx.play('jump'); } }
  else if (e.code === 'KeyQ' || e.code === 'Tab') { e.preventDefault(); $('weapon-panel').hidden ? openWeaponPanel() : closeWeaponPanel(); }
  else if (e.code === 'KeyE' && myTurn()) $('btn-use').click();
  else if (e.code === 'KeyF' && myTurn()) sendInput({ a: 'second' });
  else if (e.code === 'KeyX' && myTurn()) sendInput({ a: 'end' });
  else if (e.code === 'Escape') {
    if (!$('weapon-panel').hidden) closeWeaponPanel();
    else if (S.screen === 'game') $('overlay-pause').hidden = !$('overlay-pause').hidden;
  }
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) setKey(KEYMAP[e.code], false); });

// ------------------------------------------------------------ input: canvas (mira/câmera/alvo)
const canvas = $('game');
const pointers = new Map();
let gesture = null; // {mode:'aim'|'camera'|'pinch'|'target', ...}
function toInternal(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * canvas.width / rect.width,
    y: (e.clientY - rect.top) * canvas.height / rect.height,
    cssX: e.clientX - rect.left, cssY: e.clientY - rect.top,
  };
}
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  canvas.setPointerCapture(e.pointerId);
  const p = toInternal(e);
  pointers.set(e.pointerId, { ...p, startCssX: p.cssX, startCssY: p.cssY, t0: performance.now() });
  if (pointers.size === 2) {
    // segundo dedo: cancela mira/alvo (sem disparo acidental) e entra em pinça
    S.aim = null; S.targetMark = null;
    const [a, b] = [...pointers.values()];
    gesture = {
      mode: 'pinch',
      startDist: Math.hypot(a.x - b.x, a.y - b.y),
      startZoom: renderer.cam.zoom,
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
    renderer.freeCam();
    return;
  }
  if (pointers.size > 2) return;
  const snap = S.snapCurr;
  const w = activeWorm();
  const canAct = myTurn() && snap && snap.phase === 'turn' && w;
  if (canAct && isAimWeapon(S.selectedWeapon)) {
    const ws = renderer.worldToScreen(w.x, w.y - 18);
    if (Math.hypot(p.x - ws.x, p.y - ws.y) < 185) {
      gesture = { mode: 'aim' };
      updateAimFromPointer(p);
      return;
    }
  }
  if (canAct && isTargetWeapon(S.selectedWeapon)) {
    gesture = { mode: 'target' };
    S.targetMark = renderer.screenToWorld(p.x, p.y);
    return;
  }
  gesture = { mode: 'camera', lastX: p.x, lastY: p.y };
  renderer.freeCam();
});
canvas.addEventListener('pointermove', (e) => {
  const rec = pointers.get(e.pointerId);
  if (!rec || !gesture) return;
  const p = toInternal(e);
  rec.x = p.x; rec.y = p.y; rec.cssX = p.cssX; rec.cssY = p.cssY;
  if (gesture.mode === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const cam = renderer.cam;
    const worldAtCenter = renderer.screenToWorld(center.x, center.y);
    const newZoom = clamp(gesture.startZoom * dist / Math.max(20, gesture.startDist),
                          renderer.fitZoom() * 0.98, 2.3);
    cam.zoom = cam.tzoom = newZoom;
    cam.x = cam.tx = worldAtCenter.x - (center.x - renderer.W / 2) / newZoom;
    cam.y = cam.ty = worldAtCenter.y - (center.y - renderer.H / 2) / newZoom;
    renderer._clampCam(cam, true); renderer._clampCam(cam, false);
    return;
  }
  if (gesture.mode === 'aim') { updateAimFromPointer(p); return; }
  if (gesture.mode === 'target') {
    const moved = Math.hypot(p.cssX - rec.startCssX, p.cssY - rec.startCssY);
    if (moved > 16) { // virou arrasto de câmera: cancela o alvo
      gesture = { mode: 'camera', lastX: p.x, lastY: p.y };
      S.targetMark = null;
      renderer.freeCam();
    } else {
      S.targetMark = renderer.screenToWorld(p.x, p.y);
    }
    return;
  }
  if (gesture.mode === 'camera') {
    const cam = renderer.cam;
    cam.x = cam.tx -= (p.x - gesture.lastX) / cam.zoom;
    cam.y = cam.ty -= (p.y - gesture.lastY) / cam.zoom;
    gesture.lastX = p.x; gesture.lastY = p.y;
    renderer._clampCam(cam, true); renderer._clampCam(cam, false);
  }
});
function endPointer(e, cancelled) {
  const rec = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.mode === 'aim') {
    const aim = S.aim;
    S.aim = null;
    if (!cancelled && aim && aim.power > 0.07 && myTurn() && S.snapCurr && S.snapCurr.phase === 'turn') {
      sendInput({ a: 'fire', angle: aim.angle, power: aim.power, timer: S.fuse });
      renderer.cam.mode = 'follow';
    }
    gesture = null;
    return;
  }
  if (gesture.mode === 'target') {
    const quick = rec && performance.now() - rec.t0 < 450;
    if (!cancelled && quick && S.targetMark && myTurn()) {
      if (S.selectedWeapon === 'girder') sendInput({ a: 'aim', angle: S.aimAngle });
      sendInput({ a: 'target', x: Math.round(S.targetMark.x), y: Math.round(S.targetMark.y) });
      sfx.play('click');
      const mark = S.targetMark;
      setTimeout(() => { if (S.targetMark === mark) S.targetMark = null; }, 1000);
    } else S.targetMark = null;
    gesture = null;
    return;
  }
  if (pointers.size === 0) gesture = null;
  else if (gesture.mode === 'pinch' && pointers.size === 1) {
    const [only] = [...pointers.values()];
    gesture = { mode: 'camera', lastX: only.x, lastY: only.y };
  }
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  renderer.freeCam();
  const p = toInternal(e);
  const cam = renderer.cam;
  const world = renderer.screenToWorld(p.x, p.y);
  cam.zoom = cam.tzoom = clamp(cam.zoom * (e.deltaY < 0 ? 1.12 : 0.89), renderer.fitZoom() * 0.98, 2.3);
  cam.x = cam.tx = world.x - (p.x - renderer.W / 2) / cam.zoom;
  cam.y = cam.ty = world.y - (p.y - renderer.H / 2) / cam.zoom;
  renderer._clampCam(cam, true); renderer._clampCam(cam, false);
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function updateAimFromPointer(p) {
  const w = activeWorm();
  if (!w) return;
  const world = renderer.screenToWorld(p.x, p.y);
  const dx = world.x - w.x, dy = world.y - (w.y - 20);
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const power = clamp((dist - 26) / 270, 0, 1);
  S.aim = { x: w.x, y: w.y, angle, power };
  S.aimAngle = angle;
  sendAimThrottled();
}

// ------------------------------------------------------------ interpolação e loop
function buildView(now) {
  const snap = S.snapCurr, prev = S.snapPrev;
  const scheme = getScheme(S.schemeId);
  let alpha = 1;
  if (prev && prev !== snap && S.tCurr > S.tPrev)
    alpha = clamp((now - 55 - S.tPrev) / (S.tCurr - S.tPrev), 0, 1);
  const prevById = new Map();
  if (prev) for (const w of snapWorms(prev)) prevById.set(w[0], w);
  const worms = snapWorms(snap).map((w) => {
    const team = teamIdxOf(w[1]);
    const pw = prevById.get(w[0]);
    const x = pw ? pw[2] + (w[2] - pw[2]) * alpha : w[2];
    const y = pw ? pw[3] + (w[3] - pw[3]) * alpha : w[3];
    return {
      id: w[0], team, x, y, vx: w[4], vy: w[5], hp: w[6], alive: !!w[7],
      facing: w[8] || 1, flags: w[9] || 0,
      ropeX: (w[9] & 64) ? w[10] : null, ropeY: (w[9] & 64) ? w[11] : null,
      jetT: w[12] != null ? w[12] : null, grounded: w[13] != null ? !!w[13] : null,
      name: wormName(w[0], team),
      color: (S.players[team] || {}).color || TEAM_COLORS[((team % 4) + 4) % 4],
      active: w[0] === snap.activeWorm && snap.phase !== 'over',
      hurt: clamp(((S.hurtUntil.get(w[0]) || 0) - now) / 650, 0, 1),
    };
  });
  const wormById = {};
  for (const w of worms) wormById[w.id] = w;
  const prevProj = new Map();
  if (prev) for (const p of prev.projs || []) prevProj.set(p[0], p);
  const projs = (snap.projs || []).map((p) => {
    const pp = prevProj.get(p[0]);
    return {
      id: p[0], kind: p[1],
      x: pp ? pp[2] + (p[2] - pp[2]) * alpha : p[2],
      y: pp ? pp[3] + (p[3] - pp[3]) * alpha : p[3],
      vx: p[4], vy: p[5], angle: p[6] != null ? p[6] : null,
      fuse: p[7] != null && p[7] >= 0 ? p[7] : null,
    };
  });
  const vehicles = (snap.vehicles || []).map((v) => {
    const hp = v[6];
    const seen = Math.max(S.vehicleMaxHp.get(v[0]) || 0, hp || 0);
    S.vehicleMaxHp.set(v[0], seen);
    return { id: v[0], kind: v[1], x: v[2], y: v[3], vx: v[4], vy: v[5], hp,
             maxHp: v[10] || Math.max(100, seen), driver: v[7], facing: v[8] || 1,
             angle: v[9] || 0, grounded: v[11] != null ? !!v[11] : Math.abs(v[5] || 0) < 30 };
  });
  return {
    t: now / 1000, worms, wormById, projs, vehicles,
    crates: (snap.crates || []).map((c) => {
      const pc = prev ? (prev.crates || []).find((q) => q[0] === c[0]) : null;
      return { id: c[0], kind: c[1],
               x: pc ? pc[2] + (c[2] - pc[2]) * alpha : c[2],
               y: pc ? pc[3] + (c[3] - pc[3]) * alpha : c[3],
               landed: c[4] != null ? !!c[4] : true, vy: c[5] || 0 };
    }),
    mines: (snap.mines || []).map((m) => ({ id: m[0], x: m[1], y: m[2], armed: !!m[3],
                                            trigger: m[4] != null && m[4] >= 0 ? m[4] : null })),
    turrets: (snap.turrets || []).map((tu) => {
      if (!S.turretSeen.has(tu[0])) S.turretSeen.set(tu[0], now);
      return {
        id: tu[0], x: tu[1], y: tu[2], hp: tu[3],
        color: (S.players[teamIdxOf(tu[4])] || {}).color || '#e53935',
        aim: tu[5] != null ? tu[5] : null, flash: !!tu[6],
        mountT: Math.min(1, (now - S.turretSeen.get(tu[0])) / 650),
      };
    }),
    girders: (snap.girders || []).map((g) => ({ x: g[0], y: g[1], angle: g[2] || 0 })),
    waterY: snap.waterY, maxHp: scheme.hp || 100,
    fires: (snap.fires || []).map((f) => ({ x: f[0], y: f[1], r: f[2] || 28 })),
    aim: S.aim,
    aimAngle: snap.phase === 'turn' || snap.phase === 'action'
      ? (snap.aim != null && !myTurn() ? snap.aim : S.aimAngle) : null,
    selectedWeapon: S.selectedWeapon,
    // arma em cena p/ TODOS os tipos (equipar/mirar), baixa no recuo
    activeWeapon: snap.phase !== 'over' && snap.phase !== 'settle'
      ? (snap.selected || S.selectedWeapon) : null,
    weaponLower: snap.phase === 'retreat' || snap.phase === 'settle',
    phase: snap.phase, winnerTeam: S.winnerTeam,
    manning: !!snap.manning,
    dig: snap.dig || null,
    preview: S.targetMark && myTurn() && snap.phase === 'turn'
      ? (S.selectedWeapon === 'girder'
          ? { kind: 'girder', x: S.targetMark.x, y: S.targetMark.y,
              angle: Math.round((S.aimAngle || 0) / (Math.PI / 12)) * (Math.PI / 12) }
          : S.selectedWeapon === 'teleport' || S.selectedWeapon === 'safeteleport'
            ? { kind: S.selectedWeapon, x: S.targetMark.x, y: S.targetMark.y,
                team: S.myTeam, color: (S.players[S.myTeam] || {}).color,
                facing: (activeWorm() || {}).facing || 1 }
            : null)
      : null,
    myTurn: myTurn(), target: S.targetMark,
    targetGuide: ['airstrike', 'bunker', 'teleport', 'safeteleport'].includes(S.selectedWeapon),
  };
}

let lastFrame = performance.now();
let rafId = 0;
function loop(now) {
  rafId = requestAnimationFrame(loop);
  const dt = clamp((now - lastFrame) / 1000, 0.001, 0.05);
  lastFrame = now;
  if (S.screen !== 'game' && S.screen !== 'results') return;
  if (!S.snapCurr) return;
  // resolução adaptativa: degrada se o FPS cair, recupera se sobrar folga
  const fps = 1 / Math.max(dt, 0.001);
  S.fpsEma = S.fpsEma * 0.94 + Math.min(fps, 120) * 0.06;
  if (now - S.lastAdaptCheck > 2500) {
    S.lastAdaptCheck = now;
    if (S.fpsEma < 45 && S.adaptScale > 0.7) {
      S.adaptScale = S.adaptScale > 0.85 ? 0.85 : 0.7;
      resize();
    } else if (S.fpsEma > 57 && S.adaptScale < 1) {
      if (!S.goodFpsSince) S.goodFpsSince = now;
      else if (now - S.goodFpsSince > 6000) {
        S.adaptScale = S.adaptScale < 0.85 ? 0.85 : 1;
        S.goodFpsSince = 0;
        resize();
      }
    } else S.goodFpsSince = 0;
  }
  if (S.keys.up && myTurn() && isAimWeapon(S.selectedWeapon)) rotateAim(-1, dt);
  if (S.keys.down && myTurn() && isAimWeapon(S.selectedWeapon)) rotateAim(1, dt);
  const view = buildView(now);
  let focus = null;
  if (view.projs.length) focus = view.projs[0];
  else {
    const w = view.worms.find((x) => x.active);
    if (w) focus = w;
  }
  renderer.updateCamera(dt, focus);
  renderer.draw(view, dt);
  updateTimerHud();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(rafId);
    for (const k of Object.keys(S.keys)) setKey(k, false);
    S.aim = null;
  } else {
    lastFrame = performance.now();
    rafId = requestAnimationFrame(loop);
  }
});

function resize() {
  const cssW = Math.max(320, window.innerWidth);
  const cssH = Math.max(240, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const fit = Math.min(1280 / cssW, 720 / cssH, dpr) * S.adaptScale;
  renderer.setSize(Math.round(cssW * fit), Math.round(cssH * fit));
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));

// ------------------------------------------------------------ ligação das telas
function tryLandscape() {
  try {
    if (screen.orientation && screen.orientation.lock)
      screen.orientation.lock('landscape').catch(() => { /* nem todo navegador deixa */ });
  } catch (e) { /* ok */ }
}
function updateMuteButtons() {
  const icon = `<svg><use href="#i-${sfx.muted ? 'mute' : 'sound'}"/></svg>`;
  $('btn-mute').innerHTML = icon;
  $('btn-mute-home').innerHTML = icon;
}
function leaveToHome() {
  send({ t: 'leave' });
  S.code = null; S.token = null; S.lobby = null; S.snapCurr = null; S.snapPrev = null;
  saveSession(); updateReconnectButton();
  $('overlay-pause').hidden = true;
  setConnecting(false);
  showScreen('home');
}

function init() {
  // nome salvo
  try {
    const saved = localStorage.getItem('minhocaria.name');
    if (saved) $('input-name').value = saved;
  } catch (e) { /* ok */ }
  updateReconnectButton();
  updateMuteButtons();
  resize();
  rafId = requestAnimationFrame(loop);
  loadShared();

  $('input-code').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  });
  $('input-name').addEventListener('change', (e) => {
    try { localStorage.setItem('minhocaria.name', e.target.value.trim()); } catch (err) { /* ok */ }
  });
  const startFlow = (fn) => {
    sfx.unlock(); tryLandscape();
    $('home-error').hidden = true;
    try { localStorage.setItem('minhocaria.name', myName()); } catch (e) { /* ok */ }
    setConnecting(true, 'Conectando ao servidor…');
    connect(fn);
  };
  $('btn-create').addEventListener('click', () =>
    startFlow(() => send({ t: 'create', name: myName() })));
  const joinFlow = () => {
    const code = $('input-code').value.trim().toUpperCase();
    if (code.length < 4) { showHomeError('Digite o código da sala (5 letras/números) que seu amigo compartilhou.'); return; }
    const session = loadSession();
    startFlow(() => {
      if (session && session.code === code && session.token)
        send({ t: 'rejoin', code, token: session.token });
      else send({ t: 'join', code, name: myName() });
    });
  };
  $('btn-join').addEventListener('click', joinFlow);
  $('input-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinFlow(); });
  $('btn-reconnect').addEventListener('click', () => {
    const session = loadSession();
    if (!session) return;
    startFlow(() => send({ t: 'rejoin', code: session.code, token: session.token }));
  });

  // lobby
  for (const btn of $('scheme-row').children) {
    btn.addEventListener('click', () => {
      sfx.unlock(); sfx.play('click');
      if (!S.host) { toast('Só o anfitrião escolhe o esquema.', true); return; }
      S.schemeId = btn.dataset.scheme;
      renderLobbyConfig();
      send({ t: 'config', mapId: S.mapId, schemeId: S.schemeId });
    });
  }
  $('btn-ready').addEventListener('click', () => {
    sfx.unlock();
    const me = (S.lobby && S.lobby.players || []).find((p) => p.id === S.playerId);
    send({ t: 'ready', ready: !(me && me.ready) });
    sfx.play('click');
  });
  $('btn-start').addEventListener('click', () => { sfx.unlock(); sfx.play('turn'); send({ t: 'start' }); });
  $('btn-leave-lobby').addEventListener('click', leaveToHome);
  $('btn-copy-code').addEventListener('click', async () => {
    sfx.unlock();
    const text = `Entra na minha sala do Minhocaria Online! Código: ${S.code}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Minhocaria Online', text }); return; }
      throw new Error('sem share');
    } catch (e) {
      try {
        await navigator.clipboard.writeText(S.code || '');
        toast('Código copiado: ' + S.code, true);
      } catch (err) {
        toast('Código da sala: ' + S.code + ' — compartilhe com seus amigos!', true);
      }
    }
  });

  // resultados
  $('btn-rematch').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); send({ t: 'rematch' }); });
  $('btn-results-home').addEventListener('click', leaveToHome);

  // HUD / controles
  bindHold('btn-left', 'left');
  bindHold('btn-right', 'right');
  bindHold('btn-up', 'up');
  bindHold('btn-down', 'down');
  bindTap('btn-jump', () => { if (myTurn()) { sendInput({ a: 'jump', back: false }); sfx.play('jump'); } });
  bindTap('btn-flip', () => { if (myTurn()) { sendInput({ a: 'jump', back: true }); sfx.play('jump'); } });
  bindTap('btn-end', () => { if (myTurn()) { sendInput({ a: 'end' }); sfx.play('click'); } });
  bindTap('btn-second', () => {
    if (!myTurn()) return;
    if (S.selectedWeapon === 'girder') {
      S.aimAngle += Math.PI / 8;
      sendInput({ a: 'aim', angle: S.aimAngle });
      toast('Viga girada. Toque no mapa para colocar.', true);
    } else sendInput({ a: 'second' });
    sfx.play('click');
  });
  $('btn-use').addEventListener('click', () => {
    sfx.unlock();
    if (!myTurn()) return;
    const action = $('btn-use').dataset.action;
    if (action === 'place') {
      const w = activeWorm();
      sendInput({ a: 'fire', angle: w && w.facing < 0 ? Math.PI : 0, power: 0, timer: S.fuse });
    } else sendInput({ a: 'use' });
    sfx.play('click');
  });
  $('btn-weapons').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); openWeaponPanel(); });
  $('btn-close-weapons').addEventListener('click', closeWeaponPanel);
  $('tab-weapons').addEventListener('click', () => { S.panelTab = 'weapons'; updateWeaponPanel(); });
  $('tab-craft').addEventListener('click', () => { S.panelTab = 'craft'; updateWeaponPanel(); });
  $('btn-equip').addEventListener('click', () => {
    const id = S.detailWeapon || S.selectedWeapon;
    equipWeapon(id);
    closeWeaponPanel();
    sfx.play('select');
  });
  // temporizador 1–5
  const fuseWrap = $('fuse-btns');
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = i;
    b.classList.toggle('active', i === S.fuse);
    b.addEventListener('click', () => {
      S.fuse = i;
      for (const x of fuseWrap.children) x.classList.toggle('active', x === b);
      updateSelectedChip();
      sfx.play('click');
    });
    fuseWrap.appendChild(b);
  }
  $('btn-cam-worm').addEventListener('click', () => {
    const w = activeWorm();
    if (w) renderer.centerOn(w.x, w.y, Math.max(renderer.cam.zoom, renderer.defaultZoom()));
    sfx.play('click');
  });
  $('btn-cam-map').addEventListener('click', () => { renderer.fitAll(false); sfx.play('click'); });
  const muteToggle = () => { sfx.unlock(); sfx.setMuted(!sfx.muted); updateMuteButtons(); };
  $('btn-mute').addEventListener('click', muteToggle);
  $('btn-mute-home').addEventListener('click', muteToggle);
  $('btn-pause').addEventListener('click', () => { $('overlay-pause').hidden = false; });
  $('btn-resume').addEventListener('click', () => { $('overlay-pause').hidden = true; });
  $('btn-quit-match').addEventListener('click', leaveToHome);
  $('btn-help').addEventListener('click', () => { sfx.unlock(); $('overlay-help').hidden = false; });
  $('btn-help-2').addEventListener('click', () => { $('overlay-help').hidden = false; });
  $('btn-close-help').addEventListener('click', () => { $('overlay-help').hidden = true; });

  document.addEventListener('gesturestart', (e) => e.preventDefault());
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* PWA é bônus */ });
  }
}
init();
