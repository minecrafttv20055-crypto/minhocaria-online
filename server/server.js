// Minhocaria Online — servidor: HTTP estático + WebSocket + salas.
// Servidor autoritativo: simula a 30 Hz, snapshot a 15 Hz, eventos imediatos.
// Uso: node server/server.js   (PORT via env, padrão 3000)
// Testes: import { startServer } from './server.js'; const { server, close } = startServer(0);

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game } from '../shared/sim.js';
import { MAPS } from '../shared/maps.js';
import { SCHEMES } from '../shared/weapons.js';
import { TEAM_COLORS, TICK } from '../shared/constants.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
};
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I/L confusos

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  let base = PUBLIC_DIR, rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/shared/')) { base = SHARED_DIR; rel = rel.slice('/shared'.length); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('não encontrado'); }
    const ext = path.extname(file).toLowerCase();
    const noCache = ext === '.html' || file.endsWith('sw.js') || ext === '.webmanifest';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

// ---------- salas ----------
const rooms = new Map(); // code -> room
let nextPlayerId = 1;

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}
function lobbyOf(room) {
  return {
    t: 'lobby', code: room.code, hostId: room.hostId, mapId: room.mapId, schemeId: room.schemeId,
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, color: p.color, ready: p.ready,
      connected: p.connected, host: p.id === room.hostId,
    })),
  };
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj) { for (const p of room.players.values()) send(p.ws, obj); }
function broadcastLobby(room) { broadcast(room, lobbyOf(room)); }

function newRoom() {
  const room = {
    code: makeCode(), players: new Map(), hostId: null,
    mapId: 'tropical1', schemeId: 'classico',
    game: null, loop: null, tickN: 0, overSent: false, seed: 0,
  };
  rooms.set(room.code, room);
  return room;
}
function addPlayer(room, ws, name) {
  const used = new Set([...room.players.values()].map((p) => p.color));
  const color = TEAM_COLORS.find((c) => !used.has(c)) || TEAM_COLORS[room.players.size % 4];
  const p = {
    id: 'p' + nextPlayerId++, name: String(name || 'Jogador').slice(0, 18) || 'Jogador',
    color, ready: false, connected: true, ws, token: crypto.randomBytes(12).toString('hex'),
  };
  room.players.set(p.id, p);
  if (!room.hostId) room.hostId = p.id;
  ws._room = room; ws._playerId = p.id;
  return p;
}
function joinedMsg(room, p) {
  return { t: 'joined', code: room.code, token: p.token, playerId: p.id, host: p.id === room.hostId, lobby: lobbyOf(room) };
}
function startGame(room) {
  const players = [...room.players.values()];
  room.seed = crypto.randomInt(1, 2 ** 31);
  room.game = new Game({
    mapId: room.mapId, schemeId: room.schemeId, seed: room.seed,
    players: players.map((p) => ({ id: p.id, name: p.name, color: p.color })),
  });
  room.overSent = false; room.tickN = 0;
  for (const p of players) {
    send(p.ws, {
      t: 'start', mapId: room.mapId, schemeId: room.schemeId, seed: room.seed,
      players: players.map((x) => ({ id: x.id, name: x.name, color: x.color })),
      yourTeam: players.indexOf(p), snapshot: room.game.snapshot(true),
    });
  }
  const events = room.game.drainEvents();
  if (events.length) broadcast(room, { t: 'events', events });
  clearInterval(room.loop);
  room.loop = setInterval(() => {
    const game = room.game;
    if (!game) return;
    game.tick(TICK);
    room.tickN++;
    const ev = game.drainEvents();
    if (ev.length) broadcast(room, { t: 'events', events: ev });
    if (room.tickN % 2 === 0) broadcast(room, { t: 'snap', ...game.snapshot(false) });
    if (game.over && !room.overSent) {
      room.overSent = true;
      const results = game.results();
      broadcast(room, { t: 'snap', ...game.snapshot(false) });
      broadcast(room, { t: 'over', results, winnerId: results[0]?.wormsLeft > 0 ? results[0].playerId : null });
      clearInterval(room.loop); room.loop = null;
    }
  }, 1000 / 30);
}
function stopGame(room) {
  clearInterval(room.loop); room.loop = null; room.game = null; room.overSent = false;
}
function cleanupRoom(room) {
  if ([...room.players.values()].some((p) => p.connected)) return;
  stopGame(room);
  rooms.delete(room.code);
}
function removePlayer(room, p, { abandonGame = false } = {}) {
  if (room.game) {
    if (abandonGame) room.game.abandon(p.id);
    else room.game.setConnected(p.id, false);
  }
  if (!room.game || abandonGame) {
    room.players.delete(p.id);
    if (room.hostId === p.id) {
      const next = [...room.players.values()].find((x) => x.connected) || [...room.players.values()][0];
      room.hostId = next ? next.id : null;
    }
  } else p.connected = false;
  broadcastLobby(room);
  cleanupRoom(room);
}

function handleMessage(ws, raw) {
  // rate-limit simples por conexão (inputs contínuos são o caso pesado)
  const now = Date.now();
  ws._rl = (ws._rl || []).filter((t) => now - t < 1000);
  if (ws._rl.length >= 90) return;
  ws._rl.push(now);
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg.t !== 'string') return;
  const room = ws._room;
  const me = room ? room.players.get(ws._playerId) : null;

  switch (msg.t) {
    case 'pong': return;
    case 'create': {
      if (room) return send(ws, { t: 'error', msg: 'Você já está numa sala' });
      const r = newRoom();
      const p = addPlayer(r, ws, msg.name);
      p.ready = true;
      send(ws, joinedMsg(r, p));
      broadcastLobby(r);
      return;
    }
    case 'join': {
      if (room) return send(ws, { t: 'error', msg: 'Você já está numa sala' });
      const r = rooms.get(String(msg.code || '').toUpperCase().trim());
      if (!r) return send(ws, { t: 'error', msg: 'Sala não encontrada. Confira o código.' });
      if (r.game) return send(ws, { t: 'error', msg: 'A partida já começou.' });
      if (r.players.size >= 4) return send(ws, { t: 'error', msg: 'Sala cheia (máx. 4 jogadores).' });
      const p = addPlayer(r, ws, msg.name);
      send(ws, joinedMsg(r, p));
      broadcastLobby(r);
      return;
    }
    case 'rejoin': {
      const r = rooms.get(String(msg.code || '').toUpperCase().trim());
      const p = r ? [...r.players.values()].find((x) => x.token === msg.token) : null;
      if (!r || !p) return send(ws, { t: 'error', msg: 'Não foi possível reconectar.' });
      if (p.ws && p.ws !== ws) try { p.ws.close(); } catch { /* já fechado */ }
      p.ws = ws; p.connected = true;
      ws._room = r; ws._playerId = p.id;
      send(ws, joinedMsg(r, p));
      if (r.game) {
        r.game.setConnected(p.id, true);
        const players = [...r.players.values()];
        send(ws, {
          t: 'start', mapId: r.mapId, schemeId: r.schemeId, seed: r.seed,
          players: players.map((x) => ({ id: x.id, name: x.name, color: x.color })),
          yourTeam: players.indexOf(p), snapshot: r.game.snapshot(true),
        });
        if (r.game.over) {
          const results = r.game.results();
          send(ws, { t: 'over', results, winnerId: results[0]?.wormsLeft > 0 ? results[0].playerId : null });
        }
      }
      broadcastLobby(r);
      return;
    }
    case 'ready':
      if (me && !room.game) { me.ready = !!msg.ready; broadcastLobby(room); }
      return;
    case 'config':
      if (me && room.hostId === me.id && !room.game) {
        if (MAPS[msg.mapId]) room.mapId = msg.mapId;
        if (SCHEMES[msg.schemeId]) room.schemeId = msg.schemeId;
        broadcastLobby(room);
      }
      return;
    case 'start': {
      if (!me || room.hostId !== me.id || room.game) return;
      const players = [...room.players.values()];
      if (players.length < 2) return send(ws, { t: 'error', msg: 'Precisa de pelo menos 2 jogadores.' });
      if (!players.every((p) => p.id === room.hostId || p.ready))
        return send(ws, { t: 'error', msg: 'Nem todos estão prontos.' });
      startGame(room);
      return;
    }
    case 'input':
      if (me && room.game) room.game.applyInput(me.id, msg);
      return;
    case 'rematch':
      if (me && room.game && room.game.over) {
        stopGame(room);
        for (const p of room.players.values()) p.ready = p.id === room.hostId;
        broadcastLobby(room);
      }
      return;
    case 'leave':
      if (me) { removePlayer(room, me, { abandonGame: true }); ws._room = null; ws._playerId = null; }
      return;
    default:
      return;
  }
}

export function startServer(port = 3000) {
  const server = http.createServer(serveStatic);
  const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => handleMessage(ws, data.toString()));
    ws.on('close', () => {
      const room = ws._room;
      const p = room ? room.players.get(ws._playerId) : null;
      if (room && p && p.ws === ws) {
        p.connected = false;
        if (room.game && !room.game.over) {
          room.game.setConnected(p.id, false);   // relógio continua; abandona em 120s
          broadcastLobby(room);
        } else {
          removePlayer(room, p);                  // lobby/resultados: sai e migra anfitrião
        }
      }
    });
    ws.on('error', () => { /* close trata */ });
  });
  const heartbeat = setInterval(() => {
    for (const room of [...rooms.values()])
      if ((![...room.players.values()].some((p) => p.connected)) && (!room.game || room.game.over)) cleanupRoom(room);
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* ignore */ }
      send(ws, { t: 'ping' });
    }
  }, 20000);
  heartbeat.unref?.();
  server.listen(port);
  const close = () => new Promise((resolve) => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) stopGame(room);
    rooms.clear();
    for (const ws of wss.clients) try { ws.terminate(); } catch { /* ignore */ }
    wss.close(() => server.close(() => resolve()));
  });
  return { server, wss, rooms, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = startServer(port);
  server.on('listening', () => console.log(`Minhocaria Online ouvindo em http://localhost:${port}`));
}
