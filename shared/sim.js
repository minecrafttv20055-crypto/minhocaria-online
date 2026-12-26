// Minhocaria Online — simulação autoritativa determinística (30 Hz).
// Roda só no servidor. Mesma seed + mesmos inputs => mesma partida.
// Sem alocação pesada por tick: entidades em arrays reutilizados, máscara fixa.

import {
  WORLD_W, WORLD_H, CELL, MASK_W, GRAVITY, PROJ_GRAVITY, WIND_ACCEL, WIND_MAX,
  WORM_R, WORM_HALF_H, WALK_SPEED, JUMP_VX, JUMP_VY, BACKFLIP_VX, BACKFLIP_VY,
  FALL_DMG_VY, RETREAT_TIME, ABANDON_TIME, SUDDEN_RISE, clamp, makeRng,
  FLAG_BUILDING, FLAG_VEHICLE, FLAG_POISON, FLAG_FIRE, FLAG_CHUTE, FLAG_JETPACK, FLAG_ROPE,
} from './constants.js';
import { getMap, buildMask, maskSolid } from './maps.js';
import { WEAPONS, getScheme } from './weapons.js';

const VEHICLE_STATS = {
  tank: { hp: 150, w: 78, h: 38, shots: 6, speed: 105 },
  heli: { hp: 110, w: 84, h: 40, shots: 8, speed: 230 },
  car:  { hp: 95,  w: 76, h: 34, shots: 0, speed: 340 },
  mech: { hp: 185, w: 56, h: 78, shots: 6, speed: 95 },
};
let NEXT_ID = 1;

export class Game {
  constructor({ mapId, schemeId, players, seed = 1, roundTimeOverride = null }) {
    this.map = getMap(mapId);
    this.scheme = getScheme(schemeId);
    this.mask = buildMask(this.map);
    this.destroyed = [];               // círculos [x,y,r] p/ snapshot completo
    this.rng = makeRng(seed);
    this.seed = seed;
    this.time = 0;
    this.tickCount = 0;
    this.events = [];
    this.phase = 'turn';               // turn | action | retreat | settle | over
    this.round = 1;
    this.turnCount = 0;
    this.wind = 0;
    this.waterY = this.map.waterY;
    this.suddenDeath = false;
    this.roundTime = roundTimeOverride ?? this.scheme.roundTime;
    this.turnTime = this.scheme.turnTime;
    this.keys = { left: false, right: false, up: false, down: false };
    this.projs = []; this.mines = []; this.crates = []; this.fires = [];
    this.girders = []; this.pendingBooms = [];
    this.actionDone = false; this.retreatAllowed = false;
    this.settleT = 0; this.hurtThisTurn = false; this.manning = false;
    this.digT = 0; this.digDir = 0; this.waterEventT = 0; this.crateTurns = 0;

    this.teams = players.map((p, i) => ({
      id: p.id, name: p.name, color: p.color, index: i,
      inv: Object.fromEntries(Object.entries(this.scheme.inv).map(([k, v]) => [k, v.ammo])),
      parts: this.scheme.craft ? 2 : 0,
      pending: {}, wormPtr: 0, selected: 'bazooka', aim: -0.7, shotsLeft: 0,
      lockTarget: null, connected: true, disconnectT: 0, abandoned: false,
      stats: { damage: 0, kills: 0 },
    }));

    this.worms = [];
    this.teams.forEach((team, ti) => {
      for (let wi = 0; wi < 5; wi++) {
        const [sx, sy] = this.map.spawns[ti][wi];
        const w = {
          id: NEXT_ID++, team: ti, x: sx, y: sy, vx: 0, vy: 0,
          hp: this.scheme.hp, maxHp: this.scheme.hp, alive: true,
          facing: sx < WORLD_W / 2 ? 1 : -1, grounded: false,
          poisonT: 0, fireT: 0, chute: false, jetT: 0, rope: null,
          vehicleId: -1, lastX: sx, lastY: sy, speed: 0,
        };
        this.settleWorm(w);
        this.worms.push(w);
      }
    });

    this.vehicles = this.map.vehicles.map((v) => {
      const st = VEHICLE_STATS[v.kind];
      const veh = {
        id: NEXT_ID++, kind: v.kind, x: v.x, y: v.y, vx: 0, vy: 0,
        hp: st.hp, maxHp: st.hp, w: st.w, h: st.h, shots: st.shots,
        driver: -1, facing: v.x < WORLD_W / 2 ? 1 : -1, grounded: false,
        angle: 0, runCd: 0, boostCd: 0, dead: false,
      };
      const g = this.groundY(v.x, v.y - 60);
      if (g !== null) veh.y = g - st.h / 2;
      return veh;
    });
    this.turrets = this.map.turrets.map((t) => ({ id: NEXT_ID++, x: t.x, y: t.y, hp: 60, team: -1, cd: 0.5, aim: -0.5, flashT: 0 }));
    for (const t of this.turrets) { const g = this.groundY(t.x, t.y - 60); if (g !== null) t.y = g - 14; }
    this.mounted = this.map.mounted.map((m) => ({ x: m.x, y: m.y }));

    // caixotes iniciais pousados
    for (let i = 0; i < 2; i++) this.dropCrate(true);

    this.turnTeam = 0;
    this.activeWorm = -1;
    this.startTurn(0, true);
  }

  // ---------- utilidades de terreno ----------
  solid(x, y) { return maskSolid(this.mask, x, y); }
  groundY(x, fromY) { // primeiro sólido abaixo de fromY (ou null)
    for (let y = Math.max(0, fromY); y < WORLD_H; y += 3) if (this.solid(x, y)) return y;
    return null;
  }
  settleWorm(w) {
    let guard = 0;
    while (this.solid(w.x, w.y) && guard++ < 60) w.y -= 3;      // saiu de dentro da terra
    const g = this.groundY(w.x, w.y);
    if (g !== null && g - w.y < 140) { w.y = g - WORM_HALF_H; w.grounded = true; }
  }
  destroyCircle(x, y, r) {
    if (r < 4) return;
    const last = this.destroyed[this.destroyed.length - 1];
    if (r >= 14 && (!last || Math.hypot(last[0] - x, last[1] - y) > 18 || Math.abs(last[2] - r) > 10))
      this.destroyed.push([Math.round(x), Math.round(y), Math.round(r)]);
    const c0 = Math.max(0, Math.floor((x - r) / CELL)), c1 = Math.min(MASK_W - 1, Math.floor((x + r) / CELL));
    const r0 = Math.max(0, Math.floor((y - r) / CELL)), r1 = Math.min(this.mask.h - 1, Math.floor((y + r) / CELL));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const px = cx * CELL + 3 - x, py = cy * CELL + 3 - y;
      if (px * px + py * py <= r * r) this.mask.data[cy * MASK_W + cx] = 0;
    }
    for (const w of this.worms) if (w.rope && !this.solid(w.rope.x, w.rope.y)) w.rope = null;
  }
  los(x1, y1, x2, y2) {
    const d = Math.hypot(x2 - x1, y2 - y1), steps = Math.max(1, Math.floor(d / 9));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.solid(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
    }
    return true;
  }
  buildingAt(x, y) {
    for (const b of this.map.buildings)
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return b;
    return null;
  }
  emit(e) { this.events.push(e); }
  announce(text) { this.emit({ e: 'announce', text }); }
  drainEvents() { const ev = this.events; this.events = []; return ev; }
  get over() { return this.phase === 'over'; }
  teamAlive(ti) { return this.worms.some((w) => w.team === ti && w.alive); }
  active() { return this.worms.find((w) => w.id === this.activeWorm) || null; }

  // ---------- dano / explosões ----------
  damageWorm(w, amount, cause = 'explosion', srcTeam = -1) {
    if (!w.alive || amount <= 0) return 0;
    const real = Math.min(w.hp, Math.round(amount));
    if (real <= 0) return 0;
    w.hp -= real;
    this.emit({ e: 'damage', worm: w.id, amount: real, x: Math.round(w.x), y: Math.round(w.y) });
    if (srcTeam >= 0 && srcTeam !== w.team) this.teams[srcTeam].stats.damage += real;
    if (w.id === this.activeWorm && this.phase === 'turn' && real >= 20) this.hurtThisTurn = true;
    if (w.hp <= 0) this.killWorm(w, cause, srcTeam);
    return real;
  }
  killWorm(w, cause, srcTeam = -1) {
    if (!w.alive) return;
    w.alive = false; w.hp = 0; w.rope = null; w.chute = false; w.jetT = 0;
    if (w.vehicleId >= 0) {
      const v = this.vehicles.find((v) => v.id === w.vehicleId);
      if (v && v.driver === w.id) v.driver = -1;
      w.vehicleId = -1;
    }
    if (srcTeam >= 0 && srcTeam !== w.team) this.teams[srcTeam].stats.kills++;
    this.emit({ e: 'die', worm: w.id, cause, team: w.team, x: Math.round(w.x), y: Math.round(w.y), facing: w.facing });
    this.emit({ e: 'sound', name: cause === 'water' ? 'splash' : 'die', x: Math.round(w.x) });
    if (cause === 'water') this.emit({ e: 'splash', x: Math.round(w.x), y: Math.round(this.waterY) });
    else if (cause !== 'abandon')
      this.pendingBooms.push({ x: w.x, y: w.y, t: 0.28, damage: 20, radius: 48, push: 1, team: srcTeam, kind: 'worm' });
  }
  explode(x, y, o = {}) {
    const { damage = 45, radius = 58, push = 1, team = -1, kind = 'boom',
            fire = false, poison = false, electric = false, terrain = true } = o;
    this.emit({ e: 'boom', x: Math.round(x), y: Math.round(y), r: Math.round(radius), kind, fire: !!fire, poison: !!poison, electric: !!electric });
    this.emit({ e: 'sound', name: 'explosion', x: Math.round(x) });
    if (terrain) this.destroyCircle(x, y, radius * 0.82);
    const reach = radius + 20;
    for (const w of this.worms) {
      if (!w.alive || w.vehicleId >= 0) continue;
      const dx = w.x - x, dy = w.y - y, d = Math.hypot(dx, dy);
      if (d > reach + (poison ? 40 : 0)) continue;
      const fall = clamp(1 - d / reach, 0, 1);
      let dmg = damage * (0.25 + 0.75 * fall);
      const b = this.buildingAt(w.x, w.y);
      if (b && kind !== 'bunker' && !(x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)) dmg *= 0.35;
      if (d <= reach) {
        const nx = d > 1 ? dx / d : 0, ny = d > 1 ? dy / d : -1;
        w.vx += nx * push * 430 * fall;
        w.vy += (ny - 0.38) * push * 430 * fall;
        w.grounded = false; w.rope = null;
        this.damageWorm(w, dmg, 'explosion', team);
      }
      if (poison && w.alive) { w.poisonT = Math.max(w.poisonT, 20); this.announce('Envenenada!'); }
      if (fire && w.alive && d <= reach) w.fireT = Math.max(w.fireT, 2.5);
    }
    for (const v of this.vehicles) {
      if (v.dead) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < reach + v.w / 2) this.damageVehicle(v, damage * clamp(1 - d / (reach + v.w / 2), 0, 1), team, x, y, push);
    }
    for (const t of this.turrets) {
      if (t.hp <= 0) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < reach) { t.hp -= damage * clamp(1 - d / reach, 0, 1); if (t.hp <= 0) this.emit({ e: 'boom', x: t.x, y: t.y, r: 30, kind: 'turret' }); }
    }
    for (const m of this.mines) if (!m.dead && Math.hypot(m.x - x, m.y - y) < reach) m.triggerT = Math.min(m.triggerT ?? 9, 0.18);
    this.crates = this.crates.filter((c) => Math.hypot(c.x - x, c.y - y) > reach * 0.8);
    if (fire) for (let i = 0; i < 5; i++)
      this.fires.push({ x: x + (this.rng() - 0.5) * radius * 1.3, y: y + (this.rng() - 0.5) * 20, r: 30, until: this.time + 4 + this.rng() * 3 });
    if (electric) {
      let chained = 0;
      for (const w of this.worms) {
        if (chained >= 3 || !w.alive) continue;
        if (Math.hypot(w.x - x, w.y - y) < 190 && Math.hypot(w.x - x, w.y - y) > reach) {
          this.emit({ e: 'sound', name: 'zap', x: Math.round(w.x) });
          this.emit({ e: 'zap', x1: Math.round(x), y1: Math.round(y), x2: Math.round(w.x), y2: Math.round(w.y - 10) });
          this.damageWorm(w, 14, 'electric', team); chained++;
        }
      }
    }
  }
  damageVehicle(v, amount, srcTeam = -1, fromX = v.x, fromY = v.y, push = 1) {
    if (v.dead || amount <= 0) return;
    v.hp -= amount;
    this.emit({ e: 'vehhit', vehicle: v.id, kind: v.kind, x: Math.round(v.x), y: Math.round(v.y),
                hp: Math.max(0, Math.round(v.hp)), maxHp: v.maxHp, amount: Math.round(amount) });
    const dx = v.x - fromX, dy = v.y - fromY, d = Math.hypot(dx, dy) || 1;
    v.vx += (dx / d) * push * 160; if (!v.grounded || v.kind === 'heli') v.vy += (dy / d - 0.3) * push * 160;
    if (v.hp <= 0) {
      v.dead = true; v.hp = 0;
      const driver = this.worms.find((w) => w.id === v.driver);
      this.emit({ e: 'vehdeath', vehicle: v.id, kind: v.kind, x: Math.round(v.x), y: Math.round(v.y),
                  worm: driver ? driver.id : -1 });
      if (driver) { driver.vehicleId = -1; driver.x = v.x; driver.y = v.y - 30; driver.vy = -260; driver.vx = (this.rng() - 0.5) * 200; this.damageWorm(driver, 18, 'vehicle', srcTeam); }
      v.driver = -1;
      this.emit({ e: 'announce', text: 'Veículo destruído!' });
      this.pendingBooms.push({ x: v.x, y: v.y, t: 0.05, damage: 38, radius: 66, push: 1.1, team: srcTeam, kind: 'vehicle' });
    }
  }

  // ---------- turnos ----------
  startTurn(ti, first = false) {
    this.turnTeam = ti;
    const team = this.teams[ti];
    // crafting: itens produzidos ficam prontos neste turno da equipe
    for (const [wid, n] of Object.entries(team.pending)) {
      if (team.inv[wid] >= 0) team.inv[wid] += n;
      const cw = this.worms.find((x) => x.team === ti && x.alive);
      this.emit({ e: 'crafted', team: ti, weapon: wid, worm: cw ? cw.id : -1,
                  x: cw ? Math.round(cw.x) : 0, y: cw ? Math.round(cw.y) : 0 });
      this.announce(`${WEAPONS[wid].name} pronto!`);
    }
    team.pending = {};
    // rodízio de minhocas pulando mortas
    const mine = this.worms.filter((w) => w.team === ti);
    for (let k = 0; k < mine.length; k++) {
      const w = mine[(team.wormPtr + k) % mine.length];
      if (w.alive) { this.activeWorm = w.id; team.wormPtr = (team.wormPtr + k + 1) % mine.length; break; }
    }
    this.wind = Math.round((this.rng() * 2 - 1) * WIND_MAX);
    this.turnTime = this.scheme.turnTime;
    this.phase = 'turn';
    this.actionDone = false; this.retreatAllowed = false; this.hurtThisTurn = false;
    this.manning = false; this.digT = 0; team.lockTarget = null; team.shotsLeft = 0;
    this.keys = { left: false, right: false, up: false, down: false };
    this.turnCount++;
    if (!first && ++this.crateTurns >= 4) { this.crateTurns = 0; if (this.rng() < 0.8) this.dropCrate(); }
    const w = this.active();
    this.emit({ e: 'turn', team: ti, worm: this.activeWorm, wind: this.wind });
    this.emit({ e: 'sound', name: 'turn' });
    this.announce(`Vez de ${team.name}${w ? '' : ''} — vento ${this.wind > 0 ? '→' : this.wind < 0 ? '←' : 'calmo'} ${Math.abs(this.wind)}`);
  }
  nextTurn() {
    if (this.checkWin()) return;
    let ti = this.turnTeam;
    for (let k = 0; k < this.teams.length; k++) {
      ti = (ti + 1) % this.teams.length;
      if (ti <= this.turnTeam && k < this.teams.length - 1) this.round++;
      if (this.teamAlive(ti) && !this.teams[ti].abandoned) break;
    }
    this.startTurn(ti);
  }
  checkWin() {
    const alive = this.teams.filter((t, i) => this.teamAlive(i) && !t.abandoned);
    if (alive.length <= 1 && this.teams.length >= 2) {
      this.phase = 'over';
      this.emit({ e: 'sound', name: 'victory' });
      this.announce(alive.length ? `${alive[0].name} venceu!` : 'Empate!');
      return true;
    }
    return false;
  }
  results() {
    const rows = this.teams.map((t, i) => {
      const ws = this.worms.filter((w) => w.team === i && w.alive);
      return {
        playerId: t.id, name: t.name, color: t.color, place: 0,
        damage: t.stats.damage, kills: t.stats.kills, wormsLeft: ws.length,
        hp: ws.reduce((s, w) => s + w.hp, 0),
      };
    });
    rows.sort((a, b) => b.wormsLeft - a.wormsLeft || b.hp - a.hp || b.damage - a.damage);
    rows.forEach((r, i) => { r.place = i + 1; delete r.hp; });
    return rows;
  }
  setConnected(playerId, connected) {
    const t = this.teams.find((t) => t.id === playerId);
    if (!t) return;
    t.connected = connected;
    if (connected) t.disconnectT = 0;
    else this.announce(`${t.name} desconectou…`);
  }
  abandon(playerId) {
    const t = this.teams.find((t) => t.id === playerId);
    if (!t || t.abandoned) return;
    t.abandoned = true;
    this.announce(`${t.name} abandonou a partida`);
    for (const w of this.worms) if (w.team === t.index && w.alive) this.killWorm(w, 'abandon');
    if (this.turnTeam === t.index && this.phase !== 'over') { this.phase = 'settle'; this.settleT = 0.6; }
    this.checkWin();
  }

  // ---------- inventário ----------
  canUse(team, wid) {
    const entry = this.scheme.inv[wid];
    if (!entry) return 'indisponível neste esquema';
    if (team.inv[wid] === 0) return 'sem munição';
    if (this.round <= entry.delay) return `libera na rodada ${entry.delay + 1}`;
    return null;
  }
  consume(team, wid) { if (team.inv[wid] > 0) team.inv[wid]--; }
  finishAction(retreat = true) {
    this.actionDone = true;
    this.retreatAllowed = retreat;
    if (this.phase === 'turn') this.phase = 'action';
  }

  // ---------- inputs ----------
  applyInput(playerId, input) {
    if (!input || this.phase === 'over') return false;
    const team = this.teams[this.turnTeam];
    if (!team || team.id !== playerId) return false;   // só o jogador da vez age
    const w = this.active();
    if (!w || !w.alive) return false;
    const a = input.a;
    if (a === 'keys') {
      this.keys = { left: !!input.left, right: !!input.right, up: !!input.up, down: !!input.down };
      return true;
    }
    if (a === 'aim' && typeof input.angle === 'number') {
      team.aim = input.angle;
      if (Math.cos(input.angle) !== 0) w.facing = Math.cos(input.angle) > 0 ? 1 : -1;
      return true;
    }
    if (a === 'craft') return this.craft(team, input.weapon);
    if (this.phase !== 'turn' && !(a === 'second' || a === 'target' || a === 'use' || a === 'end' || a === 'jump')) return false;
    switch (a) {
      case 'select': {
        if (this.phase !== 'turn') return false;
        const wid = input.weapon;
        if (!WEAPONS[wid] || wid === 'mounted') return false;
        const err = this.canUse(team, wid);
        if (err) { this.announce(`${WEAPONS[wid].name}: ${err}`); return false; }
        team.selected = wid; this.manning = false;
        team.shotsLeft = WEAPONS[wid].shots || 1;
        this.emit({ e: 'equip', worm: w.id, weapon: wid, x: Math.round(w.x), y: Math.round(w.y) });
        return true;
      }
      case 'jump': {
        if (w.vehicleId >= 0) {
          const v = this.vehicles.find((v) => v.id === w.vehicleId);
          if (v && v.kind === 'mech' && v.grounded) { v.vy = -430; v.grounded = false; }
          return true;
        }
        if (w.rope) { w.vx += w.facing * 130; w.vy = Math.min(w.vy, -180); w.rope = null; return true; }
        if (!w.grounded || this.digT > 0) return false;
        if (input.back) { w.vx = -w.facing * BACKFLIP_VX; w.vy = BACKFLIP_VY; }
        else { w.vx = w.facing * JUMP_VX; w.vy = JUMP_VY; }
        w.grounded = false;
        this.emit({ e: 'sound', name: 'jump', x: Math.round(w.x) });
        this.emit({ e: 'jump', worm: w.id, back: !!input.back, x: Math.round(w.x), y: Math.round(w.y) });
        return true;
      }
      case 'fire': return this.fire(team, w, input);
      case 'target': return this.target(team, w, input);
      case 'second': return this.second(team, w);
      case 'use': return this.use(team, w, input);
      case 'end': {
        if (this.phase === 'turn' || this.phase === 'retreat') {
          const animal = this.projs.find((p) => p.animal && p.kind !== 'lacaios' && p.team === this.turnTeam);
          if (animal) this.explodeAnimal(animal);
          this.phase = 'settle'; this.settleT = 0.5;
          return true;
        }
        return false;
      }
      default: return false;
    }
  }
  craft(team, wid) {
    if (!this.scheme.craft || this.phase !== 'turn') return false;
    const entry = this.scheme.inv[wid];
    if (!entry || entry.cost === undefined) { this.announce('Item não produzível'); return false; }
    if (team.parts < entry.cost) { this.announce(`Faltam peças: ${WEAPONS[wid].name} custa ${entry.cost}`); return false; }
    team.parts -= entry.cost;
    team.pending[wid] = (team.pending[wid] || 0) + 1;
    this.emit({ e: 'sound', name: 'craft' });
    const cw2 = this.active();
    this.emit({ e: 'craft', team: team.index, weapon: wid, worm: cw2 ? cw2.id : -1,
                x: cw2 ? Math.round(cw2.x) : 0, y: cw2 ? Math.round(cw2.y) : 0, cost: entry.cost });
    this.announce(`Produzindo ${WEAPONS[wid].name} — pronto no seu próximo turno`);
    return true;
  }
  second(team, w) {
    const p = this.projs.find((p) => p.team === this.turnTeam && ((p.animal && p.kind !== 'lacaios') || p.kind === 'banana' || p.kind === 'superbanana'));
    if (p) {
      if (p.animal) this.explodeAnimal(p);
      else this.explodeProj(p);           // divide banana/superbanana
      return true;
    }
    if (w.rope) { w.rope = null; return true; }
    return false;
  }
  use(team, w, input) {
    // paraquedas / jetpack já selecionados
    if (w.vehicleId < 0 && team.selected === 'parachute' && !w.grounded && !w.chute) return this.fire(team, w, input);
    if (w.vehicleId < 0 && team.selected === 'jetpack' && this.phase === 'turn') return this.fire(team, w, input);
    if (w.rope) { w.rope = null; return true; }
    if (this.phase !== 'turn' && this.phase !== 'retreat') return false;
    // sair de veículo
    if (w.vehicleId >= 0) {
      const v = this.vehicles.find((v) => v.id === w.vehicleId);
      if (v) {
        v.driver = -1; w.vehicleId = -1;
        this.emit({ e: 'vehicle', action: 'exit', worm: w.id, vehicle: v.id, kind: v.kind,
                    x: Math.round(v.x), y: Math.round(v.y) });
        w.x = clamp(v.x + v.facing * (v.w / 2 + 24), 30, WORLD_W - 30);
        w.y = v.y - 10; w.vx = v.vx * 0.4; w.vy = -60; w.grounded = false;
        this.settleWorm(w);
        this.announce('Saiu do veículo');
        return true;
      }
    }
    // entrar em veículo próximo (rouba se tiver motorista inimigo)
    let best = null, bestD = 110;
    for (const v of this.vehicles) {
      if (v.dead) continue;
      const d = Math.hypot(v.x - w.x, v.y - w.y);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (best) {
      if (best.driver >= 0) {
        const old = this.worms.find((x) => x.id === best.driver);
        if (old) {
          old.vehicleId = -1;
          old.x = clamp(best.x - best.facing * (best.w / 2 + 26), 30, WORLD_W - 30);
          old.y = best.y - 24; old.vx = -best.facing * 160; old.vy = -220; old.grounded = false;
          this.emit({ e: 'vehicle', action: 'steal', worm: w.id, victim: old.id, vehicle: best.id,
                      kind: best.kind, x: Math.round(best.x), y: Math.round(best.y) });
          this.announce('Veículo roubado!');
        }
      } else {
        this.emit({ e: 'vehicle', action: 'enter', worm: w.id, vehicle: best.id, kind: best.kind,
                    x: Math.round(best.x), y: Math.round(best.y) });
        this.announce('Entrou no veículo — setas dirigem, fogo atira');
      }
      best.driver = w.id; w.vehicleId = best.id; w.rope = null; w.chute = false;
      this.emit({ e: 'sound', name: 'vehicle', x: Math.round(w.x) });
      return true;
    }
    // arma montada próxima
    for (const m of this.mounted) {
      if (Math.hypot(m.x - w.x, m.y - w.y) < 95) {
        this.manning = !this.manning;
        this.emit({ e: 'mounted', on: this.manning, worm: w.id, x: Math.round(m.x), y: Math.round(m.y) });
        this.announce(this.manning ? 'Na arma montada — mire e atire' : 'Saiu da arma montada');
        return true;
      }
    }
    // construção: entrar/sair
    const inside = this.buildingAt(w.x, w.y);
    if (inside) {
      const doorX = w.x < inside.x + inside.w / 2 ? inside.x - 34 : inside.x + inside.w + 34;
      w.x = clamp(doorX, 30, WORLD_W - 30); w.y = inside.y + inside.h - WORM_HALF_H;
      w.vx = 0; w.vy = 0; this.settleWorm(w);
      this.emit({ e: 'building', action: 'exit', worm: w.id, kind: inside.kind,
                  x: Math.round(w.x), y: Math.round(w.y) });
      this.announce('Saiu da construção');
      return true;
    }
    for (const b of this.map.buildings) {
      if (w.x > b.x - 70 && w.x < b.x + b.w + 70 && w.y > b.y - 60 && w.y < b.y + b.h + 70) {
        const slot = this.worms.filter((x) => x.alive && this.buildingAt(x.x, x.y) === b).length;
        w.x = b.x + b.w / 2 + (slot % 3 - 1) * 52;
        w.y = b.y + b.h - WORM_HALF_H; w.vx = 0; w.vy = 0; w.grounded = true;
        this.emit({ e: 'building', action: 'enter', worm: w.id, kind: b.kind,
                    x: Math.round(w.x), y: Math.round(w.y), bx: b.x, by: b.y, bw: b.w, bh: b.h });
        this.announce(b.kind === 'bus' ? 'Dentro do ônibus — protegido!' : b.kind === 'palace' ? 'Dentro do palácio — protegido!' : 'Dentro da ruína — protegido!');
        return true;
      }
    }
    return false;
  }

  // ---------- disparos ----------
  spawnProj(o) {
    const p = Object.assign({
      id: NEXT_ID++, kind: 'bazooka', x: 0, y: 0, vx: 0, vy: 0, angle: 0,
      team: this.turnTeam, owner: this.activeWorm, fuse: null, bounce: 0,
      animal: false, control: false, fly: false, ttl: 14, age: 0, dead: false,
      target: null, entered: false, zapCd: 0, trailCd: 0,
    }, o);
    this.projs.push(p);
    return p;
  }
  fire(team, w, input) {
    if (this.phase !== 'turn') return false;
    const angle = typeof input.angle === 'number' ? input.angle : team.aim;
    const power = clamp(typeof input.power === 'number' ? input.power : 0.65, 0.05, 1);
    const timer = clamp(Math.round(input.timer || 3), 1, 5);
    team.aim = angle;
    if (Math.cos(angle) !== 0) w.facing = Math.cos(angle) > 0 ? 1 : -1;

    if (w.vehicleId >= 0) return this.fireVehicle(team, w, angle, power);
    if (this.manning) {
      this.hitscan(w, angle, WEAPONS.mounted, team.index);
      this.manning = false;
      this.finishAction(true);
      return true;
    }
    const wid = team.selected;
    const wpn = WEAPONS[wid];
    if (!wpn) return false;
    const err = this.canUse(team, wid);
    if (err) { this.announce(`${wpn.name}: ${err}`); return false; }
    const mx = w.x + Math.cos(angle) * 24, my = w.y - 6 + Math.sin(angle) * 24;
    const speed = 270 + 680 * power;

    switch (wpn.kind) {
      case 'arc': case 'homing': {
        this.consume(team, wid);
        this.spawnProj({
          kind: wid, x: mx, y: my, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          angle, fuse: wpn.fuse ? timer : null, bounce: wpn.bounce || 0,
          target: wid === 'homing' ? team.lockTarget : null,
        });
        this.emit({ e: 'sound', name: 'shoot', x: Math.round(w.x) });
        this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
        this.finishAction(true);
        return true;
      }
      case 'hitscan': {
        this.consume(team, wid);
        this.hitscan(w, angle, wpn, team.index);
        this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
        team.shotsLeft = (team.shotsLeft || 1) - 1;
        if (team.shotsLeft > 0) { this.announce('Mais um tiro!'); return true; }
        this.finishAction(true);
        return true;
      }
      case 'melee': {
        this.consume(team, wid);
        this.melee(w, angle, wpn, team.index);
        this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
        this.finishAction(true);
        return true;
      }
      case 'place': {
        this.consume(team, wid);
        if (wid === 'dynamite') {
          this.spawnProj({ kind: 'dynamite', x: w.x + w.facing * 20, y: w.y + 6, fuse: 5, bounce: 0 });
          this.emit({ e: 'place', kind: 'dynamite', worm: w.id, x: Math.round(w.x + w.facing * 20), y: Math.round(w.y + 6) });
          this.emit({ e: 'sound', name: 'fuse', x: Math.round(w.x) });
          this.finishAction(true);
        } else if (wid === 'mine') this.placeMine(w.x + w.facing * 26, w.y, team.index);
        else if (wid === 'turret') this.placeTurret(w.x + w.facing * 34, w.y, team.index);
        this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
        return true;
      }
      case 'animal': {
        this.consume(team, wid);
        const dir = Math.cos(angle) >= 0 ? 1 : -1;
        if (wid === 'lacaios') {
          // demonstrado ~01:41: criaturas pulam aleatório, sem controle nem
          // dano confirmado; explosão pequena só no fim do temporizador.
          for (let i = 0; i < (wpn.minions || 5); i++) {
            this.spawnProj({ kind: 'lacaios', animal: true,
              x: w.x + dir * (22 + i * 8), y: w.y - 8 - i * 3, angle,
              vx: dir * (55 + this.rng() * 95), vy: -(170 + this.rng() * 170),
              fuse: 5.2 + this.rng() * 1.8, delay: i * 0.16, hopT: 0.3 + this.rng() * 0.45 });
          }
          this.emit({ e: 'animal', kind: wid, worm: w.id, x: Math.round(w.x + dir * 30), y: Math.round(w.y - 8),
                      vx: dir * 90, vy: -220 });
          this.emit({ e: 'sound', name: 'lacaios', x: Math.round(w.x) });
          this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
          this.finishAction(false);
          this.retreatAllowed = true;
          return true;
        }
        const base = { kind: wid, animal: true, x: w.x + dir * 30, y: w.y - 4, angle,
                       fuse: wid === 'oldlady' ? 7 : 6.5, control: !!wpn.control, fly: !!wpn.fly };
        if (wid === 'supersheep' || wid === 'rocketsheep')
          Object.assign(base, { vx: Math.cos(angle) * (270 + 380 * power), vy: Math.sin(angle) * (270 + 380 * power) });
        else if (wid === 'drone') Object.assign(base, { x: w.x, y: w.y - 46, vx: dir * 60, vy: 0 });
        else if (wid === 'turkey') Object.assign(base, { vx: dir * 190, vy: -300 });
        else Object.assign(base, { vx: dir * (wpn.slow ? 42 : 78), vy: 0 });
        const ap = this.spawnProj(base);
        this.emit({ e: 'animal', kind: wid, worm: w.id, x: Math.round(ap.x), y: Math.round(ap.y),
                    vx: Math.round(ap.vx), vy: Math.round(ap.vy) });
        this.emit({ e: 'sound', name: wid === 'drone' ? 'drone' : 'animal', x: Math.round(w.x) });
        this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(mx), y: Math.round(my), angle: Math.round(angle * 100) / 100, wx: Math.round(w.x), wy: Math.round(w.y) });
        this.finishAction(false);   // recuo só depois que o animal explode
        this.retreatAllowed = true;
        return true;
      }
      case 'util': return this.useUtil(team, w, wid, angle, input);
      case 'airstrike': case 'bunker':
        this.announce('Toque no mapa para escolher o alvo');
        return false;
      default: return false;
    }
  }
  useUtil(team, w, wid, angle, input) {
    if (wid === 'rope') {
      if (w.rope) { w.rope = null; return true; }
      for (let d = 30; d <= 540; d += 6) {
        const x = w.x + Math.cos(angle) * d, y = w.y - 8 + Math.sin(angle) * d;
        if (this.solid(x, y)) {
          this.consume(team, wid);
          w.rope = { x, y, len: Math.max(70, d) };
          w.grounded = false; w.chute = false;
          this.emit({ e: 'sound', name: 'rope', x: Math.round(w.x) });
          this.emit({ e: 'rope', worm: w.id, x: Math.round(w.x), y: Math.round(w.y - 8),
                      ax: Math.round(x), ay: Math.round(y) });
          return true;
        }
        if (x < 0 || x > WORLD_W || y > this.waterY) break;
      }
      this.announce('Corda não alcançou nada');
      return false;
    }
    if (wid === 'parachute') {
      if (w.grounded || w.chute) { this.announce('Paraquedas só caindo'); return false; }
      this.consume(team, wid);
      w.chute = true; w.rope = null;
      this.emit({ e: 'sound', name: 'chute', x: Math.round(w.x) });
      this.emit({ e: 'chute', worm: w.id, x: Math.round(w.x), y: Math.round(w.y) });
      return true;
    }
    if (wid === 'jetpack') {
      if (w.jetT > 0) { w.jetT = 0; return true; }
      this.consume(team, wid);
      w.jetT = 6; w.grounded = false; w.rope = null; w.chute = false;
      this.emit({ e: 'sound', name: 'jetpack', x: Math.round(w.x) });
      this.emit({ e: 'jet', worm: w.id, on: true, x: Math.round(w.x), y: Math.round(w.y) });
      return true;
    }
    if (wid === 'dig') {
      this.consume(team, wid);
      this.digT = 2.6;
      this.digDir = angle;
      this.emit({ e: 'sound', name: 'dig', x: Math.round(w.x) });
      this.emit({ e: 'dig', worm: w.id, x: Math.round(w.x), y: Math.round(w.y),
                  angle: Math.round(angle * 100) / 100 });
      return true;
    }
    this.announce('Toque no mapa para escolher o destino');
    return false; // teleport / girder via target
  }
  target(team, w, input) {
    const x = clamp(input.x || 0, 10, WORLD_W - 10), y = clamp(input.y || 0, 10, WORLD_H - 10);
    // corrigir míssil guiado em voo
    const homing = this.projs.find((p) => p.kind === 'homing' && p.team === this.turnTeam);
    if (homing) { homing.target = { x, y }; return true; }
    if (this.phase !== 'turn' || w.vehicleId >= 0) return false;
    const wid = team.selected, wpn = WEAPONS[wid];
    if (!wpn) return false;
    if (wid === 'homing') { team.lockTarget = { x, y }; this.emit({ e: 'lock', x: Math.round(x), y: Math.round(y) }); this.announce('Alvo travado — dispare!'); return true; }
    const err = this.canUse(team, wid);
    if (err) { this.announce(`${wpn.name}: ${err}`); return false; }
    if (wid === 'airstrike') {
      this.consume(team, wid);
      const dir = w.facing;
      for (let i = 0; i < 5; i++)
        this.spawnProj({ kind: 'airstrike', x: x - dir * (160 - i * 46), y: 24 - i * 6,
                         vx: dir * 330, vy: 30, angle: dir > 0 ? 0.5 : Math.PI - 0.5, fuse: null, delay: i * 0.16 });
      this.emit({ e: 'sound', name: 'plane' });
      this.emit({ e: 'plane', kind: 'airstrike', x: Math.round(x), y: 40, dir });
      this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(x), y: Math.round(y), angle: 0, wx: Math.round(w.x), wy: Math.round(w.y) });
      this.finishAction(true);
      return true;
    }
    if (wid === 'bunker') {
      this.consume(team, wid);
      this.spawnProj({ kind: 'bunker', x, y: 16, vx: 0, vy: 420, angle: Math.PI / 2, target: { x, y } });
      this.emit({ e: 'sound', name: 'plane' });
      this.emit({ e: 'plane', kind: 'bunker', x: Math.round(x), y: 40, dir: w.facing });
      this.emit({ e: 'fire', worm: w.id, weapon: wid, x: Math.round(x), y: Math.round(y), angle: Math.PI / 2, wx: Math.round(w.x), wy: Math.round(w.y) });
      this.finishAction(true);
      return true;
    }
    if (wid === 'teleport') {
      if (y > this.waterY - 24 || this.solid(x, y) || this.solid(x, y - 18)) {
        this.announce('Destino inválido'); return false;
      }
      this.consume(team, wid);
      const tx0 = Math.round(w.x), ty0 = Math.round(w.y);
      w.x = x; w.y = y; w.vx = 0; w.vy = 0; w.rope = null; w.chute = false; w.jetT = 0;
      this.settleWorm(w);
      this.emit({ e: 'teleport', worm: w.id, x1: tx0, y1: ty0,
                  x2: Math.round(w.x), y2: Math.round(w.y) });
      this.emit({ e: 'sound', name: 'teleport', x: Math.round(x) });
      this.finishAction(true);
      return true;
    }
    if (wid === 'safeteleport') {
      // variante demonstrada ~01:42:45, regra exata incerta: comportamento
      // conservador = pouso seguro em chão próximo e turno encerrado, sem recuo.
      let best = null;
      for (const dx of [0, -24, 24, -48, 48, -72, 72, -96, 96, -120, 120]) {
        const cx = clamp(x + dx, 24, WORLD_W - 24);
        const g = this.groundY(cx, y - 40);
        if (g === null || g >= this.waterY - 8) continue;
        if (Math.abs(g - (y + WORM_HALF_H)) > 230) continue;
        if (this.solid(cx, g - 20) || this.solid(cx, g - 40)) continue;
        const score = Math.abs(dx) + Math.abs(g - (y + WORM_HALF_H)) * 0.35;
        if (!best || score < best.score) best = { x: cx, y: g - WORM_HALF_H, score };
      }
      if (!best) { this.announce('Sem pouso seguro aí perto'); return false; }
      this.consume(team, wid);
      const sx0 = Math.round(w.x), sy0 = Math.round(w.y);
      w.x = best.x; w.y = best.y; w.vx = 0; w.vy = 0; w.rope = null; w.chute = false; w.jetT = 0;
      w.grounded = true;
      this.emit({ e: 'teleport', safe: true, worm: w.id, x1: sx0, y1: sy0,
                  x2: Math.round(w.x), y2: Math.round(w.y) });
      this.emit({ e: 'sound', name: 'teleport-safe', x: Math.round(best.x) });
      this.announce('Teleporte seguro — turno encerrado');
      this.finishAction(false); // sem recuo: é o custo da segurança
      return true;
    }
    if (wid === 'girder') {
      this.consume(team, wid);
      const ang = typeof input.angle === 'number' ? input.angle : team.aim;
      const snapped = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
      this.placeGirder(x, y, snapped);
      this.emit({ e: 'sound', name: 'girder', x: Math.round(x) });
      this.emit({ e: 'place', kind: 'girder', worm: w.id, x: Math.round(x), y: Math.round(y),
                  angle: Math.round(snapped * 100) / 100 });
      return true;
    }
    if (wid === 'turret') { this.consume(team, wid); this.placeTurret(x, y, team.index); return true; }
    if (wid === 'mine') { this.consume(team, wid); this.placeMine(x, y, team.index); return true; }
    return false;
  }
  placeMine(x, y, teamIdx) {
    const g = this.groundY(x, y - 40);
    const mine = { id: NEXT_ID++, x, y: (g !== null ? g - 8 : y), team: teamIdx, armT: 1, triggerT: 9, dead: false, owner: this.activeWorm, age: 0 };
    this.mines.push(mine);
    this.emit({ e: 'sound', name: 'place', x: Math.round(x) });
    this.emit({ e: 'place', kind: 'mine', worm: this.activeWorm, x: Math.round(mine.x), y: Math.round(mine.y) });
  }
  placeTurret(x, y, teamIdx) {
    const g = this.groundY(x, y - 60);
    this.turrets.push({ id: NEXT_ID++, x, y: (g !== null ? g - 14 : y), hp: 60, team: teamIdx, cd: 0.6, aim: -0.5, flashT: 0 });
    this.emit({ e: 'sound', name: 'place', x: Math.round(x) });
    const nt = this.turrets[this.turrets.length - 1];
    this.emit({ e: 'place', kind: 'turret', worm: this.activeWorm, x: Math.round(nt.x), y: Math.round(nt.y) });
    this.announce('Sentinela posicionada');
  }
  placeGirder(x, y, angle) {
    this.girders.push({ x: Math.round(x), y: Math.round(y), angle: Math.round(angle * 100) / 100 });
    const cos = Math.cos(angle), sin = Math.sin(angle), L = 78, T = 8;
    const R = Math.ceil(Math.hypot(L, T));
    for (let cy = Math.floor((y - R) / CELL); cy <= Math.floor((y + R) / CELL); cy++)
      for (let cx = Math.floor((x - R) / CELL); cx <= Math.floor((x + R) / CELL); cx++) {
        if (cx < 0 || cy < 0 || cx >= MASK_W || cy >= this.mask.h) continue;
        const px = cx * CELL + 3 - x, py = cy * CELL + 3 - y;
        const along = px * cos + py * sin, across = -px * sin + py * cos;
        if (Math.abs(along) <= L && Math.abs(across) <= T) this.mask.data[cy * MASK_W + cx] = 1;
      }
  }
  hitscan(w, angle, wpn, teamIdx) {
    this.emit({ e: 'sound', name: wpn.id === 'shotgun' ? 'shotgun' : 'uzi', x: Math.round(w.x) });
    const pellets = wpn.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const a = angle + (this.rng() - 0.5) * (wpn.id === 'shotgun' ? 0.16 : 0.07);
      const dx = Math.cos(a), dy = Math.sin(a);
      let hx = w.x + dx * 900, hy = w.y - 6 + dy * 900, hitWorm = null, hitVeh = null;
      for (let d = 26; d < 900; d += 7) {
        const x = w.x + dx * d, y = w.y - 6 + dy * d;
        if (this.solid(x, y)) { hx = x; hy = y; this.destroyCircle(x, y, 9); break; }
        for (const t of this.worms) {
          if (!t.alive || t.id === w.id || t.vehicleId >= 0) continue;
          if (Math.hypot(t.x - x, t.y - y) < 17) { hitWorm = t; hx = x; hy = y; break; }
        }
        if (hitWorm) break;
        for (const v of this.vehicles) {
          if (v.dead) continue;
          if (Math.abs(v.x - x) < v.w / 2 && Math.abs(v.y - y) < v.h / 2) { hitVeh = v; hx = x; hy = y; break; }
        }
        if (hitVeh) break;
      }
      this.emit({ e: 'tracer', kind: wpn.id, x1: Math.round(w.x + dx * 26), y1: Math.round(w.y - 6 + dy * 26),
                  x2: Math.round(hx), y2: Math.round(hy),
                  hit: hitWorm ? 'worm' : hitVeh ? 'vehicle' : (hx === w.x + dx * 900 ? 'none' : 'ground') });
      const per = wpn.damage / pellets;
      if (hitWorm) {
        let dmg = per;
        const b = this.buildingAt(hitWorm.x, hitWorm.y);
        if (b && !this.buildingAt(w.x, w.y)) dmg *= 0.35;
        hitWorm.vx += dx * wpn.push * 46; hitWorm.vy += dy * wpn.push * 30 - 12; hitWorm.grounded = false;
        this.damageWorm(hitWorm, dmg, 'shot', teamIdx);
      } else if (hitVeh) this.damageVehicle(hitVeh, per, teamIdx, w.x, w.y, 0.3);
    }
  }
  melee(w, angle, wpn, teamIdx) {
    this.emit({ e: 'sound', name: wpn.id === 'bat' ? 'bat' : 'punch', x: Math.round(w.x) });
    const dir = Math.cos(angle) >= 0 ? 1 : -1;
    let best = null, bestD = 78;
    for (const t of this.worms) {
      if (!t.alive || t.id === w.id) continue;
      const d = Math.hypot(t.x - w.x, t.y - w.y);
      if (d < bestD && Math.sign(t.x - w.x || dir) === dir) { bestD = d; best = t; }
    }
    if (best) {
      if (best.vehicleId >= 0) {
        const v = this.vehicles.find((v) => v.id === best.vehicleId);
        if (v) this.damageVehicle(v, wpn.damage, teamIdx, w.x, w.y, wpn.push * 0.4);
      } else {
        best.vx = dir * wpn.push * 215;
        best.vy = wpn.id === 'bat' ? -330 : -430;
        best.grounded = false; best.rope = null;
        this.damageWorm(best, wpn.damage, 'melee', teamIdx);
      }
    } else this.announce('Errou!');
    this.emit({ e: 'melee', weapon: wpn.id, worm: w.id, x: Math.round(w.x), y: Math.round(w.y),
                angle: Math.round(angle * 100) / 100, dir, hit: !!best,
                tx: best ? Math.round(best.x) : Math.round(w.x + dir * 60),
                ty: best ? Math.round(best.y) : Math.round(w.y) });
  }
  fireVehicle(team, w, angle, power) {
    const v = this.vehicles.find((v) => v.id === w.vehicleId);
    if (!v || v.dead) return false;
    if (Math.cos(angle) !== 0) v.facing = Math.cos(angle) > 0 ? 1 : -1;
    if (v.kind === 'car') {
      if (v.boostCd > 0) return false;
      v.boostCd = 1.2;
      v.vx += v.facing * 330; v.vy = -330; v.grounded = false;
      this.emit({ e: 'sound', name: 'boost', x: Math.round(v.x) });
      this.emit({ e: 'vehicle', action: 'boost', worm: w.id, vehicle: v.id, kind: v.kind,
                  x: Math.round(v.x), y: Math.round(v.y) });
      this.announce('Turbo!');
      return true; // não encerra o turno
    }
    if (v.shots <= 0) { this.announce('Sem munição no veículo!'); this.emit({ e: 'sound', name: 'click' }); return false; }
    v.shots--;
    const speed = 320 + 620 * power;
    const kind = v.kind === 'tank' ? 'tankShell' : v.kind === 'heli' ? 'rocket' : 'mechMissile';
    this.spawnProj({ kind, x: v.x + Math.cos(angle) * (v.w / 2 + 8), y: v.y - 8 + Math.sin(angle) * 30,
                     vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, angle });
    this.emit({ e: 'sound', name: 'shoot', x: Math.round(v.x) });
    this.emit({ e: 'fire', worm: w.id, weapon: kind, vehicle: v.id,
                x: Math.round(v.x + Math.cos(angle) * (v.w / 2 + 8)),
                y: Math.round(v.y - 8 + Math.sin(angle) * 30),
                angle: Math.round(angle * 100) / 100, wx: Math.round(v.x), wy: Math.round(v.y) });
    this.announce(`Tiros restantes do veículo: ${v.shots}`);
    this.finishAction(true);
    return true;
  }
  dropCrate(landed = false) {
    const pts = this.map.cratePoints;
    const [cx, cy] = pts[Math.floor(this.rng() * pts.length)];
    const roll = this.rng();
    const kind = roll < 0.4 ? 'health' : roll < 0.75 || !this.scheme.craft ? 'weapon' : 'parts';
    let y = 30;
    while (y < cy && this.solid(cx, y)) y += 6;      // nasce abaixo do teto (cavernas)
    const g = this.groundY(cx, cy - 80);
    const crate = { id: NEXT_ID++, kind, x: cx, y: landed && g !== null ? g - 16 : y, vy: 0, landed };
    this.crates.push(crate);
    if (!landed) { this.emit({ e: 'crate', kind, x: cx, y: Math.round(crate.y) }); this.announce('Caixote a caminho!'); }
    return crate;
  }

  // ---------- física / tick ----------
  projStats(kind) {
    if (kind === 'tankShell') return { damage: 50, radius: 60, push: 1.05, wind: 0.4 };
    if (kind === 'rocket') return { damage: 40, radius: 54, push: 1, wind: 0.4 };
    if (kind === 'mechMissile') return { damage: 50, radius: 62, push: 1.1, wind: 0.4 };
    if (kind === 'airstrike') return WEAPONS.airstrike;
    if (kind === 'bunker') return WEAPONS.bunker;
    return WEAPONS[kind] || WEAPONS.bazooka;
  }
  explodeProj(p) {
    if (p.dead) return;
    p.dead = true;
    const st = this.projStats(p.kind);
    this.explode(p.x, p.y, { damage: st.damage, radius: st.radius, push: st.push, team: p.team,
      kind: p.kind, fire: !!st.fire, poison: !!st.poison, electric: !!st.electric });
    if (st.cluster) {
      const cl = st.cluster;
      for (let i = 0; i < cl.n; i++) {
        const a = -Math.PI / 2 + (this.rng() - 0.5) * 2 * (cl.spread ?? 1.2);
        const sp = cl.speed ? cl.speed[0] + this.rng() * (cl.speed[1] - cl.speed[0])
                            : 190 + this.rng() * 260;
        const bit = WEAPONS[cl.weapon];
        this.spawnProj({ kind: cl.weapon, x: p.x, y: p.y - 8,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, angle: a, team: p.team, owner: p.owner,
          bounce: bit.bounce || 0.5,
          fuse: cl.fuse != null ? cl.fuse + this.rng() * 0.5
               : cl.weapon === 'banana' ? 2.6 : 1.6 + this.rng() * 1.2 });
      }
    }
  }
  explodeAnimal(p) {
    if (p.dead) return;
    p.dead = true;
    const st = WEAPONS[p.kind];
    this.explode(p.x, p.y, { damage: st.damage, radius: st.radius, push: st.push, team: p.team,
      kind: p.kind, fire: !!st.fire, poison: !!st.poison });
  }
  settled() {
    return this.worms.every((w) => !w.alive || w.vehicleId >= 0 || w.grounded || Math.abs(w.vy) < 30);
  }
  liveProjs() { return this.projs.some((p) => !p.dead && p.kind !== 'bullet' && !(p.delay > 0)); }

  tick(dt) {
    if (this.phase === 'over') return;
    this.time += dt; this.tickCount++;
    // relógio da rodada / morte súbita
    if (!this.suddenDeath) {
      this.roundTime -= dt;
      if (this.roundTime <= 0) {
        this.roundTime = 0; this.suddenDeath = true;
        this.announce('MORTE SÚBITA! A água está subindo!');
        this.emit({ e: 'water', y: Math.round(this.waterY) });
        this.emit({ e: 'sound', name: 'sudden' });
        for (const w of this.worms) if (w.alive) w.poisonT = Math.max(w.poisonT, 9999);
      }
    } else if (this.waterY > 430) {
      this.waterY -= SUDDEN_RISE * dt;
      this.waterEventT -= dt;
      if (this.waterEventT <= 0) { this.waterEventT = 2; this.emit({ e: 'water', y: Math.round(this.waterY) }); }
    }
    // desconexão / abandono
    for (const t of this.teams) {
      if (!t.connected && !t.abandoned && this.teamAlive(t.index)) {
        t.disconnectT += dt;
        if (t.disconnectT >= ABANDON_TIME) this.abandon(t.id);
      }
    }
    // explosões agendadas (morte de minhoca/veículo)
    for (const b of this.pendingBooms) {
      b.t -= dt;
      if (b.t <= 0) this.explode(b.x, b.y, b);
    }
    this.pendingBooms = this.pendingBooms.filter((b) => b.t > 0);

    this.applyKeys(dt);
    for (const w of this.worms) this.stepWorm(w, dt);
    for (const v of this.vehicles) this.stepVehicle(v, dt);
    for (const p of this.projs) this.stepProj(p, dt);
    this.projs = this.projs.filter((p) => !p.dead);
    this.stepMines(dt); this.stepTurrets(dt); this.stepCrates(dt);
    this.fires = this.fires.filter((f) => f.until > this.time);

    // fases
    if (this.phase === 'turn') {
      this.turnTime -= dt;
      if (this.hurtThisTurn) { this.phase = 'settle'; this.settleT = 0.7; this.announce('Dano grave — turno encerrado'); }
      else if (this.turnTime <= 0) {
        this.turnTime = 0; this.announce('Tempo esgotado!');
        this.emit({ e: 'sound', name: 'timeout' });
        this.phase = 'settle'; this.settleT = 0.5;
      }
    } else if (this.phase === 'action') {
      if (!this.liveProjs() && this.settled()) {
        const w = this.active();
        if (this.retreatAllowed && w && w.alive) {
          this.phase = 'retreat'; this.turnTime = RETREAT_TIME;
          this.announce('Recuo! 5 segundos');
        } else { this.phase = 'settle'; this.settleT = 0.7; }
      }
    } else if (this.phase === 'retreat') {
      this.turnTime -= dt;
      if (this.turnTime <= 0) { this.phase = 'settle'; this.settleT = 0.4; }
    } else if (this.phase === 'settle') {
      this.settleT -= dt;
      if (this.settleT <= 0 && !this.liveProjs() && (this.settled() || this.settleT < -3)) this.nextTurn();
    }
    if (this.phase !== 'over' && !this.liveProjs()) this.checkWin();
  }

  applyKeys(dt) {
    const w = this.active();
    if (!w || !w.alive) return;
    const team = this.teams[this.turnTeam];
    const k = this.keys;
    // animal controlado em voo
    const animal = this.projs.find((p) => p.animal && p.team === this.turnTeam && !p.dead);
    if (this.phase === 'action' && animal && animal.control) {
      const acc = animal.kind === 'drone' ? 780 : 900;
      if (k.left) animal.vx -= acc * dt;
      if (k.right) animal.vx += acc * dt;
      if (k.up) animal.vy -= acc * dt;
      if (k.down) animal.vy += acc * dt;
      return;
    }
    if (this.phase !== 'turn' && this.phase !== 'retreat') return;
    const dir = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    if (w.vehicleId >= 0) {
      const v = this.vehicles.find((v) => v.id === w.vehicleId);
      if (!v) return;
      if (dir) v.facing = dir;
      if (v.kind === 'heli') {
        v.vx += dir * 620 * dt;
        v.vy += ((k.down ? 1 : 0) - (k.up ? 1 : 0)) * 560 * dt;
      } else if (v.kind === 'car') {
        v.vx += dir * 560 * dt;
      } else if (v.grounded) {
        const target = dir * VEHICLE_STATS[v.kind].speed;
        v.vx += clamp(target - v.vx, -700 * dt, 700 * dt);
      }
      return;
    }
    // mira com setas
    if (k.up || k.down) {
      const rate = 1.7 * dt * (w.facing > 0 ? 1 : -1);
      team.aim += (k.up ? -rate : rate);
      if (team.aim > Math.PI) team.aim -= Math.PI * 2;
      if (team.aim < -Math.PI) team.aim += Math.PI * 2;
    }
    if (w.rope) {
      if (dir) w.vx += dir * 340 * dt;                       // balanço
      if (k.up) w.rope.len = Math.max(60, w.rope.len - 150 * dt);
      if (k.down) w.rope.len = Math.min(540, w.rope.len + 150 * dt);
      if (dir) w.facing = dir;
      return;
    }
    if (w.jetT > 0) {
      if (dir) { w.vx += dir * 620 * dt; w.facing = dir; }
      if (k.up) w.vy -= 1150 * dt;
      if (k.down) w.vy += 700 * dt;
      return;
    }
    if (this.digT > 0) return;
    if (dir) w.facing = dir;
    if (w.grounded) w.vx = dir * WALK_SPEED;
    else if (dir) w.vx = clamp(w.vx + dir * (w.chute ? 420 : 240) * dt, -330, 330);
  }

  stepWorm(w, dt) {
    if (!w.alive) return;
    w.lastX = w.x; w.lastY = w.y;
    if (w.vehicleId >= 0) {
      const v = this.vehicles.find((v) => v.id === w.vehicleId);
      if (v) { w.x = v.x; w.y = v.y - 6; w.vx = v.vx; w.vy = v.vy; w.facing = v.facing; }
      if (w.y > this.waterY) this.killWorm(w, 'water');
      return;
    }
    // veneno / fogo
    if (w.poisonT > 0) {
      w.poisonT -= dt;
      w.poisonAcc = (w.poisonAcc || 0) + dt * 2.2;
      if (w.poisonAcc >= 1) { const d = Math.floor(w.poisonAcc); w.poisonAcc -= d; this.damageWorm(w, d, 'poison'); if (!w.alive) return; }
    }
    if (w.fireT > 0) w.fireT -= dt;
    for (const f of this.fires) {
      if (Math.hypot(w.x - f.x, w.y - f.y) < f.r + 12) {
        w.fireT = Math.max(w.fireT, 0.4);
        w.fireAcc = (w.fireAcc || 0) + dt * 7;
        if (w.fireAcc >= 1) { const d = Math.floor(w.fireAcc); w.fireAcc -= d; this.damageWorm(w, d, 'fire'); if (!w.alive) return; }
        break;
      }
    }
    // escavar
    if (this.digT > 0 && w.id === this.activeWorm) {
      this.digT -= dt;
      const dx = Math.cos(this.digDir), dy = Math.sin(this.digDir);
      this.destroyCircle(w.x + dx * 22, w.y + dy * 22, 25);
      w.x += dx * 58 * dt; w.y += dy * 58 * dt;
      w.vx = 0; w.vy = 0; w.grounded = false;
      if (this.digT <= 0) this.settleWorm(w);
      w.speed = 58;
      return;
    }
    if (w.jetT > 0) { w.jetT -= dt; w.vy += GRAVITY * 0.32 * dt; w.vx *= (1 - 0.7 * dt); w.vy = clamp(w.vy, -300, 320); }
    else if (w.chute) { w.vy = Math.min(w.vy + GRAVITY * dt, 98); w.vx *= (1 - 0.5 * dt); }
    else w.vy += GRAVITY * dt;
    w.vy = clamp(w.vy, -980, 1050);
    w.vx = clamp(w.vx, -980, 980);

    if (w.rope) {
      w.x += w.vx * dt; w.y += w.vy * dt;
      const dx = w.x - w.rope.x, dy = w.y - w.rope.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > w.rope.len) {
        const nx = dx / d, ny = dy / d;
        w.x = w.rope.x + nx * w.rope.len; w.y = w.rope.y + ny * w.rope.len;
        const radial = w.vx * nx + w.vy * ny;
        if (radial > 0) { w.vx -= radial * nx; w.vy -= radial * ny; }
      }
      w.grounded = false;
      if (this.solid(w.x, w.y + WORM_HALF_H)) { // tocou o chão: pode pousar soltando
        const g = this.groundY(w.x, w.y);
        if (g !== null && g - w.y < WORM_HALF_H + 8) { w.y = g - WORM_HALF_H; if (Math.abs(w.vy) < 60) w.grounded = true; }
      }
    } else {
      // horizontal com subida de encosta
      const nx = clamp(w.x + w.vx * dt, 16, WORLD_W - 16);
      if (Math.abs(w.vx) > 1) {
        const side = Math.sign(w.vx);
        if (this.solid(nx + side * 11, w.y) || this.solid(nx + side * 11, w.y - 10)) {
          const g = this.groundY(nx + side * 12, w.y - WORM_HALF_H - 22);
          if (w.grounded && g !== null && g <= w.y + WORM_HALF_H + 4 && g >= w.y + WORM_HALF_H - 24) {
            w.x = nx; w.y = g - WORM_HALF_H;
          } else { w.vx = Math.abs(w.vx) > 230 ? -w.vx * 0.32 : 0; }
        } else w.x = nx;
      }
      // vertical
      const prevVy = w.vy;
      w.y += w.vy * dt;
      if (w.vy >= 0 && (this.solid(w.x - 8, w.y + WORM_HALF_H) || this.solid(w.x + 8, w.y + WORM_HALF_H) || this.solid(w.x, w.y + WORM_HALF_H))) {
        const g = this.groundY(w.x, w.y - 6);
        if (g !== null) w.y = Math.min(w.y, g - WORM_HALF_H);
        if (!w.grounded && prevVy > FALL_DMG_VY && !w.chute) {
          const dmg = Math.min(42, (prevVy - FALL_DMG_VY) / 13);
          this.emit({ e: 'sound', name: 'thud', x: Math.round(w.x) });
          this.damageWorm(w, dmg, 'fall');
          if (!w.alive) return;
        }
        w.vy = 0; w.grounded = true; w.chute = false;
        if (!(w.id === this.activeWorm && (this.keys.left || this.keys.right) && (this.phase === 'turn' || this.phase === 'retreat')))
          w.vx *= Math.max(0, 1 - 9 * dt);
        if (Math.abs(w.vx) < 4) w.vx = 0;
      } else if (w.vy < 0 && this.solid(w.x, w.y - WORM_HALF_H)) {
        w.vy = 0; w.y += 3;
      } else {
        w.grounded = this.solid(w.x, w.y + WORM_HALF_H + 4) && w.vy >= 0;
        if (w.grounded) { const g = this.groundY(w.x, w.y); if (g !== null) w.y = g - WORM_HALF_H; w.vy = 0; }
      }
    }
    w.speed = Math.hypot(w.x - w.lastX, w.y - w.lastY) / Math.max(dt, 0.001);
    if (w.y + 8 > this.waterY) { this.killWorm(w, 'water'); return; }
    // coleta de caixote
    for (const c of this.crates) {
      if (!c.dead && Math.hypot(c.x - w.x, c.y - w.y) < 38) { c.dead = true; this.pickup(w, c); }
    }
    this.crates = this.crates.filter((c) => !c.dead);
  }
  pickup(w, crate) {
    const team = this.teams[w.team];
    const px = Math.round(crate.x), py = Math.round(crate.y);
    if (crate.kind === 'health') {
      const healed = Math.min(50, w.maxHp - w.hp);
      w.hp = Math.min(w.maxHp, w.hp + 50);
      this.announce('+50 de vida!');
      this.emit({ e: 'pickup', team: w.team, kind: 'health', worm: w.id, x: px, y: py, amount: healed });
    } else if (crate.kind === 'parts') {
      team.parts += 3;
      this.announce('+3 peças para produzir');
      this.emit({ e: 'pickup', team: w.team, kind: 'parts', worm: w.id, x: px, y: py, amount: 3 });
    } else {
      const pool = Object.keys(this.scheme.inv).filter((id) => this.scheme.inv[id].crate && team.inv[id] >= 0);
      const wid = pool[Math.floor(this.rng() * pool.length)] || 'grenade';
      team.inv[wid] = (team.inv[wid] || 0) + 1;
      this.announce(`Caixote: ${WEAPONS[wid].name}!`);
      this.emit({ e: 'pickup', team: w.team, kind: 'weapon', weapon: wid, worm: w.id, x: px, y: py, amount: 1 });
    }
    this.emit({ e: 'sound', name: 'pickup', x: Math.round(w.x) });
  }

  stepVehicle(v, dt) {
    if (v.dead) return;
    v.runCd -= dt; v.boostCd -= dt;
    const driven = v.driver >= 0 && this.phase !== 'over' &&
      this.worms.some((w) => w.id === v.driver && w.team === this.turnTeam) &&
      (this.phase === 'turn' || this.phase === 'retreat');
    if (v.kind === 'heli') {
      if (v.driver >= 0) { v.vx *= (1 - 0.9 * dt); v.vy *= (1 - 1.4 * dt); if (!driven) v.vy += 26 * dt; }
      else v.vy += GRAVITY * 0.75 * dt;
      v.vx = clamp(v.vx, -300, 300); v.vy = clamp(v.vy, -260, 340);
      v.angle = clamp(v.vx * 0.0011, -0.32, 0.32);
    } else {
      v.vy += GRAVITY * dt;
      if (v.grounded && !driven) v.vx *= Math.max(0, 1 - (v.kind === 'car' ? 0.7 : 4) * dt);
      if (v.kind === 'car') v.vx = clamp(v.vx, -430, 430);
      v.angle = v.grounded ? v.angle * (1 - 6 * dt) : v.angle + clamp(v.vx, -300, 300) * 0.0016 * dt * 8;
    }
    // horizontal
    const nx = clamp(v.x + v.vx * dt, 40, WORLD_W - 40);
    if (this.solid(nx + Math.sign(v.vx) * v.w / 2, v.y) && v.kind !== 'heli') {
      const g = this.groundY(nx + Math.sign(v.vx) * v.w / 2, v.y - v.h / 2 - 26);
      if (v.grounded && g !== null && g <= v.y + v.h / 2 + 6) { v.x = nx; v.y = g - v.h / 2; }
      else v.vx = v.kind === 'car' && Math.abs(v.vx) > 200 ? -v.vx * 0.45 : 0;
    } else v.x = nx;
    // vertical / pouso
    const prevVy = v.vy;
    v.y += v.vy * dt;
    const gl = this.groundY(v.x - v.w / 3, v.y - 4);
    const gr = this.groundY(v.x + v.w / 3, v.y - 4);
    const g = Math.min(gl ?? 1e9, gr ?? 1e9);
    if (g < 1e8 && v.y + v.h / 2 >= g && v.vy >= 0) {
      v.y = g - v.h / 2;
      if (!v.grounded && prevVy > 430) {
        this.damageVehicle(v, (prevVy - 430) / 9, -1, v.x, v.y + 40, 0.4);
        const driver = this.worms.find((w) => w.id === v.driver);
        if (driver && v.kind !== 'mech') this.damageWorm(driver, Math.min(24, (prevVy - 430) / 16), 'fall');
        this.emit({ e: 'sound', name: 'thud', x: Math.round(v.x) });
      }
      if (v.kind === 'car' && prevVy > 300) { v.vy = -prevVy * 0.42; v.grounded = false; } // física exagerada controlada
      else { v.vy = 0; v.grounded = true; }
      if (gl !== null && gr !== null && v.kind !== 'heli')
        v.angle = clamp(Math.atan2(gr - gl, (v.w * 2) / 3), -0.5, 0.5);
    } else v.grounded = false;
    if (v.y > this.waterY - 6) {
      this.emit({ e: 'splash', x: Math.round(v.x), y: Math.round(this.waterY) });
      const driver = this.worms.find((w) => w.id === v.driver);
      v.dead = true; v.hp = 0; v.driver = -1;
      if (driver) { driver.vehicleId = -1; this.killWorm(driver, 'water'); }
      return;
    }
    // atropelamento
    if (Math.abs(v.vx) > 215 && v.runCd <= 0) {
      for (const w of this.worms) {
        if (!w.alive || w.id === v.driver || w.vehicleId >= 0) continue;
        if (Math.abs(w.x - v.x) < v.w / 2 + 12 && Math.abs(w.y - v.y) < v.h / 2 + 16) {
          v.runCd = 0.8;
          w.vx = Math.sign(v.vx) * 340; w.vy = -300; w.grounded = false;
          this.damageWorm(w, 30, 'vehicle', v.driver >= 0 ? this.worms.find((x) => x.id === v.driver)?.team ?? -1 : -1);
        }
      }
    }
  }

  stepProj(p, dt) {
    if (p.dead) return;
    if (p.delay > 0) { p.delay -= dt; return; }
    p.age += dt;
    if (p.kind === 'bullet') { p.ttl -= dt; if (p.ttl <= 0) p.dead = true; return; }
    if (p.animal) return this.stepAnimal(p, dt);
    if (p.fuse !== null && p.fuse !== undefined) {
      p.fuse -= dt;
      if (p.fuse <= 0) return this.explodeProj(p);
    }
    p.ttl -= dt;
    if (p.ttl <= 0) return this.explodeProj(p);
    const st = this.projStats(p.kind);
    if (p.kind === 'homing' && p.target) {
      const dx = p.target.x - p.x, dy = p.target.y - p.y, d = Math.hypot(dx, dy) || 1;
      const speed = Math.max(430, Math.hypot(p.vx, p.vy));
      p.vx += ((dx / d) * speed - p.vx) * Math.min(1, 3.4 * dt);
      p.vy += ((dy / d) * speed - p.vy) * Math.min(1, 3.4 * dt);
      if (d < 26) return this.explodeProj(p);
    } else if (p.kind === 'bunker') {
      p.vy = Math.min(p.vy + 900 * dt, 640);
      if (this.solid(p.x, p.y)) {
        if (!p.entered || (this.tickCount & 1) === 0)
          this.emit({ e: 'drill', x: Math.round(p.x), y: Math.round(p.y) });
        p.entered = true;
        this.destroyCircle(p.x, p.y, 27);
        p.vy = 300;
        if (p.y >= (p.target?.y ?? p.y)) return this.explodeProj(p);
      } else if (p.entered && p.y > (p.target?.y ?? 0) - 30) return this.explodeProj(p);
    } else {
      p.vy += PROJ_GRAVITY * dt;
      p.vx += this.wind * WIND_ACCEL * (st.wind || 0) * dt;
    }
    // integração com subpassos (sem atravessar terreno/minhoca)
    const dist = Math.hypot(p.vx, p.vy) * dt;
    const steps = Math.max(1, Math.ceil(dist / 7));
    for (let s = 0; s < steps && !p.dead; s++) {
      p.x += (p.vx * dt) / steps; p.y += (p.vy * dt) / steps;
      p.angle = Math.atan2(p.vy, p.vx);
      if (p.y > this.waterY) {
        this.emit({ e: 'splash', x: Math.round(p.x), y: Math.round(this.waterY) });
        p.dead = true; return;
      }
      if (p.x < 4 || p.x > WORLD_W - 4) {
        if (p.bounce) { p.vx = -p.vx * p.bounce; p.x = clamp(p.x, 6, WORLD_W - 6); }
        else return this.explodeProj(p);
      }
      // minhoca / veículo / sentinela
      if (p.age > 0.14 && p.kind !== 'dynamite' && !(p.bounce && p.fuse !== null && p.fuse !== undefined)) {
        for (const w of this.worms) {
          if (!w.alive || w.vehicleId >= 0) continue;
          if (w.id === p.owner && p.age < 0.45) continue;
          if (Math.hypot(w.x - p.x, w.y - p.y) < 18) return this.explodeProj(p);
        }
        for (const v of this.vehicles) {
          if (!v.dead && Math.abs(v.x - p.x) < v.w / 2 && Math.abs(v.y - p.y) < v.h / 2) return this.explodeProj(p);
        }
      }
      if (this.solid(p.x, p.y)) {
        if (p.kind === 'bunker') continue;               // perfura (tratado acima)
        if (p.bounce && p.fuse !== null && p.fuse !== undefined) {
          // normal estimada por amostras
          let nx = 0, ny = 0;
          if (this.solid(p.x + 7, p.y)) nx -= 1;
          if (this.solid(p.x - 7, p.y)) nx += 1;
          if (this.solid(p.x, p.y + 7)) ny -= 1;
          if (this.solid(p.x, p.y - 7)) ny += 1;
          const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
          const dot = p.vx * nx + p.vy * ny;
          p.vx = (p.vx - 2 * dot * nx) * p.bounce;
          p.vy = (p.vy - 2 * dot * ny) * p.bounce;
          p.x += nx * 8; p.y += ny * 8;
          this.emit({ e: 'bounce', kind: p.kind, x: Math.round(p.x), y: Math.round(p.y),
                      speed: Math.round(Math.hypot(p.vx, p.vy)) });
          if (Math.hypot(p.vx, p.vy) < 70) { p.vx *= 0.6; p.vy = Math.min(p.vy, 0); }
          return; // um quique por tick basta
        }
        return this.explodeProj(p);
      }
    }
    if (p.kind === 'dynamite') { p.vx = 0; p.vy = 0; const g = this.groundY(p.x, p.y - 10); if (g !== null && g - p.y < 60) p.y = g - 8; }
  }

  stepAnimal(p, dt) {
    const st = WEAPONS[p.kind];
    p.fuse -= dt;
    if (p.fuse <= 0) return this.explodeAnimal(p);
    if (p.y > this.waterY) {
      this.emit({ e: 'splash', x: Math.round(p.x), y: Math.round(this.waterY) });
      p.dead = true; return;
    }
    if (p.kind === 'rocketsheep') {
      if (this.keys.left) p.angle -= 2.3 * dt;
      if (this.keys.right) p.angle += 2.3 * dt;
      p.vx += Math.cos(p.angle) * 760 * dt;
      p.vy += Math.sin(p.angle) * 760 * dt + PROJ_GRAVITY * 0.35 * dt;
      p.vx += this.wind * WIND_ACCEL * 0.3 * dt;
    } else if (p.control) { // supercarneiro / drone
      p.vx *= (1 - 1.1 * dt); p.vy *= (1 - 1.1 * dt);
      p.vy += (p.kind === 'drone' ? 60 : 130) * dt;
      p.vx = clamp(p.vx, -430, 430); p.vy = clamp(p.vy, -430, 430);
      p.angle = Math.atan2(p.vy, p.vx);
      if (p.kind === 'drone') {
        p.zapCd -= dt;
        if (p.zapCd <= 0) for (const w of this.worms) {
          if (w.alive && w.team !== p.team && Math.hypot(w.x - p.x, w.y - p.y) < 105) {
            p.zapCd = 0.85;
            this.emit({ e: 'sound', name: 'zap', x: Math.round(w.x) });
            this.emit({ e: 'zap', x1: Math.round(p.x), y1: Math.round(p.y + 8),
                        x2: Math.round(w.x), y2: Math.round(w.y - 12) });
            this.damageWorm(w, 7, 'electric', p.team);
            break;
          }
        }
      }
    } else if (p.kind === 'lacaios') {
      // criaturinha autônoma: pula aleatório pelo terreno (pode cair na água,
      // como no vídeo); não detona por contato, só no fim do temporizador.
      p.vy += GRAVITY * dt;
      p.hopT = (p.hopT ?? 0.3) - dt;
      if (p.vy >= 0 && this.solid(p.x, p.y + 14)) {
        p.vx *= Math.max(0, 1 - 8 * dt);
        if (p.hopT <= 0) {
          p.vy = -(270 + this.rng() * 235);
          p.vx = (this.rng() * 2 - 1) * 185;
          p.hopT = 0.22 + this.rng() * 0.55;
          this.emit({ e: 'hop', kind: 'lacaios', x: Math.round(p.x), y: Math.round(p.y + 12) });
          if (this.rng() < 0.35) this.emit({ e: 'sound', name: 'lacaio-hop', x: Math.round(p.x) });
        }
      }
      p.angle = clamp(p.vx * 0.0012, -0.3, 0.3);
    } else if (p.kind === 'turkey') {
      p.vy += GRAVITY * 0.62 * dt;
      if (p.vy > 130) p.vy = -330;                     // bate as asas
      p.angle = Math.atan2(p.vy, p.vx);
    } else { // terrestres: carneiros e velhinha
      p.vy += GRAVITY * dt;
      const dir = Math.sign(p.vx) || 1;
      const speed = st.slow ? 42 : 80;
      if (this.solid(p.x + dir * 20, p.y - 4) && this.solid(p.x + dir * 20, p.y - 34)) p.vx = -dir * speed;
      else p.vx = dir * speed;
      p.angle = 0;
      if (p.kind === 'firesheep') {
        p.trailCd -= dt;
        if (p.trailCd <= 0) { p.trailCd = 0.3; this.fires.push({ x: p.x, y: p.y + 8, r: 26, until: this.time + 3.5 }); }
      }
      if (p.kind === 'oldlady') for (const w of this.worms)
        if (w.alive && w.team !== p.team && Math.hypot(w.x - p.x, w.y - p.y) < 80) w.poisonT = Math.max(w.poisonT, 6);
    }
    const steps = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7));
    for (let s = 0; s < steps; s++) {
      p.x += (p.vx * dt) / steps; p.y += (p.vy * dt) / steps;
      if (p.x < 16 || p.x > WORLD_W - 16) { p.vx = -p.vx; p.x = clamp(p.x, 16, WORLD_W - 16); }
      if (!p.fly && !p.control) {
        if (p.vy >= 0 && this.solid(p.x, p.y + 14)) {
          const g = this.groundY(p.x, p.y - 4);
          if (g !== null) p.y = g - 14;
          p.vy = 0;
        }
      } else if (this.solid(p.x, p.y)) {
        if (p.kind === 'drone' && Math.hypot(p.vx, p.vy) < 260) { p.vx *= -0.4; p.vy *= -0.4; p.x -= p.vx * dt * 2; p.y -= p.vy * dt * 2; }
        else return this.explodeAnimal(p);
      }
      // contato com minhoca inimiga detona (terrestres/peru; lacaios não)
      if (p.age > 0.5 && !p.control && p.kind !== 'lacaios') for (const w of this.worms) {
        if (w.alive && w.team !== p.team && w.vehicleId < 0 && Math.hypot(w.x - p.x, w.y - p.y) < 30)
          return this.explodeAnimal(p);
      }
    }
    p.age += dt;
  }

  stepMines(dt) {
    for (const m of this.mines) {
      if (m.dead) continue;
      m.age += dt; m.armT -= dt;
      if (m.triggerT < 9) {
        m.triggerT -= dt;
        if (m.triggerT <= 0) {
          m.dead = true;
          this.explode(m.x, m.y, { damage: WEAPONS.mine.damage, radius: WEAPONS.mine.radius, push: 1.1, team: m.team, kind: 'mine' });
          continue;
        }
      }
      if (m.armT > 0 || m.triggerT < 9) continue;
      for (const w of this.worms) {
        if (!w.alive || w.vehicleId >= 0) continue;
        if (w.id === m.owner && m.age < 2.5) continue;
        if (Math.hypot(w.x - m.x, w.y - m.y) < 50 && w.speed > 26) {
          m.triggerT = 0.32;
          this.emit({ e: 'sound', name: 'mine', x: Math.round(m.x) });
          break;
        }
      }
    }
    this.mines = this.mines.filter((m) => !m.dead);
  }
  stepTurrets(dt) {
    const w = this.active();
    for (const t of this.turrets) {
      if (t.hp <= 0) continue;
      t.cd -= dt;
      if (t.flashT > 0) t.flashT -= dt;
      // mira cosmética: acompanha o inimigo da vez no alcance, senão varre
      if (w && w.alive && t.team !== this.turnTeam &&
          Math.hypot(w.x - t.x, w.y - t.y) < 520) {
        const want = Math.atan2(w.y - (t.y - 10), w.x - t.x);
        let da = want - t.aim;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        t.aim += clamp(da, -3.2 * dt, 3.2 * dt);
      } else t.aim = -0.5 + Math.sin(this.time * 1.4 + t.id) * 0.45;
      if (t.cd > 0 || !w || !w.alive || this.phase !== 'turn' && this.phase !== 'retreat') continue;
      if (t.team === this.turnTeam) continue;
      const d = Math.hypot(w.x - t.x, w.y - t.y);
      if (d > 440 || w.speed < 24) continue;              // só inimigo em movimento
      if (!this.los(t.x, t.y - 10, w.x, w.y)) continue;
      t.cd = 0.72;
      const a = Math.atan2(w.y - (t.y - 10), w.x - t.x);
      t.aim = a; t.flashT = 0.12;
      this.emit({ e: 'tracer', kind: 'turret', x1: Math.round(t.x + Math.cos(a) * 34),
                  y1: Math.round(t.y - 10 + Math.sin(a) * 34),
                  x2: Math.round(w.x), y2: Math.round(w.y), hit: 'worm' });
      this.emit({ e: 'sound', name: 'turret', x: Math.round(t.x) });
      if (w.vehicleId >= 0) {
        const v = this.vehicles.find((v) => v.id === w.vehicleId);
        if (v) this.damageVehicle(v, WEAPONS.turret.damage, t.team, t.x, t.y, 0.2);
      } else {
        w.vx += Math.cos(a) * 60; w.grounded = false;
        this.damageWorm(w, WEAPONS.turret.damage, 'turret', t.team);
      }
    }
    this.turrets = this.turrets.filter((t) => t.hp > 0);
  }
  stepCrates(dt) {
    for (const c of this.crates) {
      if (c.landed) continue;
      c.vy = Math.min(c.vy + 300 * dt, 125);
      c.y += c.vy * dt;
      if (c.y > this.waterY - 10) { c.dead = true; this.emit({ e: 'splash', x: Math.round(c.x), y: Math.round(this.waterY) }); continue; }
      if (this.solid(c.x, c.y + 14)) {
        const g = this.groundY(c.x, c.y - 6);
        if (g !== null) c.y = g - 14;
        c.landed = true;
        this.emit({ e: 'crateland', kind: c.kind, x: Math.round(c.x), y: Math.round(c.y) });
      }
    }
    this.crates = this.crates.filter((c) => !c.dead);
  }

  // ---------- snapshot ----------
  snapshot(full = false) {
    const team = this.teams[this.turnTeam];
    const snap = {
      tick: this.tickCount, phase: this.phase, turnTeam: this.turnTeam,
      activeWorm: this.activeWorm,
      turnTime: Math.max(0, Math.ceil(this.turnTime * 10) / 10),
      roundTime: Math.max(0, Math.round(this.roundTime)),
      round: this.round, wind: this.wind, waterY: Math.round(this.waterY),
      suddenDeath: this.suddenDeath,
      selected: team ? team.selected : 'bazooka',
      aim: team ? Math.round(team.aim * 100) / 100 : 0,
      manning: this.manning,
      dig: this.digT > 0 && this.active() ? (() => { const dw = this.active();
        return [Math.round(dw.x), Math.round(dw.y), Math.round(this.digDir * 100) / 100,
                Math.round(this.digT * 10) / 10]; })() : null,
      worms: this.worms.map((w) => {
        let flags = 0;
        if (this.buildingAt(w.x, w.y)) flags |= FLAG_BUILDING;
        if (w.vehicleId >= 0) flags |= FLAG_VEHICLE;
        if (w.poisonT > 0) flags |= FLAG_POISON;
        if (w.fireT > 0) flags |= FLAG_FIRE;
        if (w.chute) flags |= FLAG_CHUTE;
        if (w.jetT > 0) flags |= FLAG_JETPACK;
        if (w.rope) flags |= FLAG_ROPE;
        return [w.id, w.team, Math.round(w.x), Math.round(w.y), Math.round(w.vx), Math.round(w.vy),
                Math.max(0, Math.round(w.hp)), w.alive ? 1 : 0, w.facing, flags,
                w.rope ? Math.round(w.rope.x) : 0, w.rope ? Math.round(w.rope.y) : 0,
                Math.round(Math.max(0, w.jetT) * 10) / 10, w.grounded ? 1 : 0];
      }),
      projs: this.projs.filter((p) => !(p.delay > 0)).map((p) =>
        [p.id, p.kind, Math.round(p.x), Math.round(p.y), Math.round(p.vx), Math.round(p.vy),
         Math.round(p.angle * 100) / 100,
         (p.fuse === null || p.fuse === undefined) ? -1 : Math.round(Math.max(0, p.fuse) * 10) / 10]),
      vehicles: this.vehicles.filter((v) => !v.dead).map((v) =>
        [v.id, v.kind, Math.round(v.x), Math.round(v.y), Math.round(v.vx), Math.round(v.vy),
         Math.max(0, Math.round(v.hp)), v.driver, v.facing,
         Math.round((v.angle || 0) * 100) / 100, v.maxHp, v.grounded ? 1 : 0]),
      crates: this.crates.map((c) => [c.id, c.kind, Math.round(c.x), Math.round(c.y), c.landed ? 1 : 0, Math.round(c.vy || 0)]),
      mines: this.mines.map((m) => [m.id, Math.round(m.x), Math.round(m.y), m.armT <= 0 ? 1 : 0, m.triggerT < 9 ? Math.round(m.triggerT * 100) / 100 : -1]),
      turrets: this.turrets.map((t) => [t.id, Math.round(t.x), Math.round(t.y), Math.max(0, Math.round(t.hp)), t.team, Math.round((t.aim || 0) * 100) / 100, t.flashT > 0 ? 1 : 0]),
      girders: this.girders.map((g) => [g.x, g.y, g.angle]),
      fires: this.fires.map((f) => [Math.round(f.x), Math.round(f.y), Math.round(f.r)]),
      teams: this.teams.map((t, i) => {
        const ws = this.worms.filter((w) => w.team === i && w.alive);
        return {
          id: t.id, hp: ws.reduce((s, w) => s + Math.max(0, w.hp), 0), worms: ws.length,
          parts: t.parts, inv: { ...t.inv }, pending: { ...t.pending },
          selected: t.selected, connected: t.connected,
        };
      }),
    };
    if (full) snap.destroyed = this.destroyed;
    return snap;
  }
}
