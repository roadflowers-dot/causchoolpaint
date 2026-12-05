import {
  CELL, GW, GH, WORLD_W, WORLD_H, TEAM_COLORS, TEAM_DARK, TEAM_NAMES, PLAYER_R, MAX_HP, MAX_INK,
  TEAM_SIZE, RESPAWN_MS, INVULN_MS, NET_HZ, BASE_SPEED, WEAPONS, BOT_NAMES, PRACTICE_MS,
} from './constants.js';
import { MAP, cellIdx, isWallPx, moveCircle, randomSpawn } from './map.js';
import { Paint } from './paint.js';
import { BotBrain } from './bots.js';
import { Input } from './input.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;
function angLerp(a, b, f) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * f;
}
function turnToward(a, b, max) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + clamp(d, -max, max);
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- 정적 배경(바닥, 벽) 미리 그리기 ----------
let FLOOR = null, WALLS = null;
function prerender() {
  if (FLOOR) return;
  FLOOR = document.createElement('canvas');
  FLOOR.width = WORLD_W; FLOOR.height = WORLD_H;
  let c = FLOOR.getContext('2d');
  c.fillStyle = '#ece7dc';
  c.fillRect(0, 0, WORLD_W, WORLD_H);
  c.fillStyle = '#e3ddcf';
  for (let j = 0; j < GH; j += 2)
    for (let i = (j / 2) % 2 ? 2 : 0; i < GW; i += 4) c.fillRect(i * CELL, j * CELL, CELL * 2, CELL * 2);
  // 스폰 지역 표시
  for (const t of [1, 2]) {
    const s = MAP.spawns[t];
    c.strokeStyle = TEAM_DARK[t];
    c.globalAlpha = 0.35;
    c.lineWidth = 4;
    c.setLineDash([10, 8]);
    c.beginPath(); c.arc(s.x, s.y, 70, 0, TAU); c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
  }

  WALLS = document.createElement('canvas');
  WALLS.width = WORLD_W; WALLS.height = WORLD_H;
  c = WALLS.getContext('2d');
  const W = MAP.wall;
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      if (!W[j * GW + i]) continue;
      const x = i * CELL, y = j * CELL;
      c.fillStyle = '#41465a';
      c.fillRect(x, y, CELL, CELL);
      if (j > 0 && !W[(j - 1) * GW + i]) { c.fillStyle = '#6b7290'; c.fillRect(x, y, CELL, 5); }
      if (j < GH - 1 && !W[(j + 1) * GW + i]) { c.fillStyle = '#2a2e3c'; c.fillRect(x, y + CELL - 4, CELL, 4); }
    }
  }
}

export class Game {
  /**
   * opts: { canvas, hud, mode: 'practice'|'online', net, me: {id, name, w}, difficulty, join, onEnd, onPhase }
   */
  constructor(opts) {
    prerender();
    this.opts = opts;
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.hud = opts.hud;
    this.mode = opts.mode;
    this.net = opts.net || null;
    this.meId = opts.me.id;
    this.difficulty = opts.difficulty || 'normal';
    this.paint = new Paint();
    this.entities = new Map();
    this.brains = new Map();
    this.shots = [];
    this.fx = [];
    this.killfeed = [];
    this.input = new Input(this.canvas);
    this.cam = { x: 0, y: 0, scale: 1, vw: 0, vh: 0 };
    this.isHost = this.mode === 'practice';
    this.myPainted = 0;
    this.phase = 'countdown';
    this.lastSend = 0;
    this.lastManage = 0;
    this.lastPaintSync = 0;
    this.lastHud = 0;
    this.finished = false;
    this.endHandled = false;
    this.centerMsg = null;
    this.usedNames = new Set();
    this.lastTs = performance.now();
    this.destroyed = false;
    this.timeouts = [];

    // 양 팀 스폰 지역을 미리 칠해 둔다
    for (const t of [1, 2]) this.paint.splat(MAP.spawns[t].x, MAP.spawns[t].y, 62, t, t * 7);

    const me = this.makeEntity(this.meId, { name: opts.me.name, team: 1, w: opts.me.w, local: true });
    this.me = me;
    this.entities.set(me.id, me);

    if (this.mode === 'practice') this.setupPractice();
    else this.setupOnline(opts.join);

    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
  }

  now() {
    return this.net ? this.net.now() : Date.now();
  }

  later(fn, ms) {
    this.timeouts.push(setTimeout(fn, ms));
  }

  makeEntity(id, o) {
    return {
      id, name: o.name || '???', team: o.team || 1, w: o.w ?? 0, isBot: !!o.isBot, local: !!o.local,
      x: o.x ?? MAP.spawns[o.team || 1].x, y: o.y ?? MAP.spawns[o.team || 1].y, a: (o.team === 2 ? Math.PI : 0),
      vx: 0, vy: 0, hp: MAX_HP, ink: MAX_INK, alive: true, kills: 0, deaths: 0,
      respawnAt: 0, inv: 0, lastDmg: -1e9, lastFire: -1e9, nextShot: 0, seq: 0,
      outShots: [], buf: [], lastSeq: -1, j: o.j ?? Infinity, lastHitBy: null, flash: 0,
    };
  }

  pickBotName() {
    const free = BOT_NAMES.filter((n) => !this.usedNames.has(n));
    const n = free.length ? free[(Math.random() * free.length) | 0] : '봇' + ((Math.random() * 100) | 0);
    this.usedNames.add(n);
    return '🤖' + n;
  }

  addBot(team) {
    const id = 'bot_' + Math.random().toString(36).slice(2, 8);
    const e = this.makeEntity(id, { name: this.pickBotName(), team, w: (Math.random() * WEAPONS.length) | 0, isBot: true, local: true });
    this.respawn(e, this.now());
    e.inv = 0;
    this.entities.set(id, e);
    this.brains.set(id, new BotBrain(this.difficulty));
    return e;
  }

  // ---------- 연습 모드 ----------
  setupPractice() {
    const now = this.now();
    this.startAt = now + 3500;
    this.endAt = this.startAt + PRACTICE_MS;
    this.me.team = 1;
    this.respawn(this.me, now);
    this.me.inv = 0;
    for (let i = 0; i < TEAM_SIZE - 1; i++) this.addBot(1);
    for (let i = 0; i < TEAM_SIZE; i++) this.addBot(2);
  }

  // ---------- 온라인 모드 ----------
  setupOnline(join) {
    this.startAt = join.startAt;
    this.endAt = join.endAt;
    this.me.team = join.team;
    this.respawn(this.me, this.now());
    if (join.paint) this.paint.fromBase64(join.paint);
    const net = this.net;
    net.on('entity', (id, d, kind) => this.onEntityData(id, d, kind));
    net.on('remove', (id) => { this.entities.delete(id); this.brains.delete(id); });
    net.on('meta', (m) => this.onMeta(m));
    net.on('event', (ev) => this.handleEvent(ev));
    net.listen();
  }

  onMeta(m) {
    if (!m) return;
    if (m.s) this.startAt = m.s;
    if (m.e) this.endAt = m.e;
    if (m.r && this.endHandled) this.finish(m.r);
  }

  onEntityData(id, d, kind) {
    if (!d) return;
    if (id === this.meId) {
      if (typeof d.j === 'number') this.me.j = d.j;
      return;
    }
    let e = this.entities.get(id);
    const isBot = kind === 'b';
    if (!e) {
      e = this.makeEntity(id, { name: d.n, team: d.tm, w: d.w, isBot, x: d.x, y: d.y });
      e.j = isBot ? null : (typeof d.j === 'number' ? d.j : Infinity);
      e.alive = !!d.al;
      if (isBot) this.usedNames.add(String(d.n || '').replace('🤖', ''));
      this.entities.set(id, e);
      if (isBot && this.isHost) {
        this.takeOverBot(e, d);
        return;
      }
    }
    if (e.local) return; // 내가 조종 중인 봇
    if (!isBot && typeof d.j === 'number') e.j = d.j;
    e.name = String(d.n || '???').slice(0, 16);
    e.team = d.tm === 2 ? 2 : 1;
    e.w = WEAPONS[d.w] ? d.w : 0;
    e.hp = d.hp ?? MAX_HP;
    e.kills = d.k || 0;
    e.deaths = d.d || 0;
    e.seq = d.q || 0;
    const now = this.now();
    e.inv = d.iv ? now + d.iv : 0;
    const wasAlive = e.alive;
    e.alive = !!d.al;
    if (wasAlive && !e.alive) this.deathSplat(e);
    if (!wasAlive && e.alive) e.buf = [];
    if (typeof d.t === 'number') {
      e.buf.push({ t: d.t, x: d.x, y: d.y, a: d.a || 0 });
      if (e.buf.length > 30) e.buf.shift();
    }
    if (Array.isArray(d.s) && this.phase !== 'ended') {
      const list = d.s.filter(Boolean).sort((p, q) => p[0] - q[0]);
      for (const rec of list) {
        if (rec[0] <= e.lastSeq) continue;
        e.lastSeq = rec[0];
        if (now - rec[5] > 1500) continue;
        this.addShot(e.id, e.team, rec);
      }
    }
  }

  takeOverBot(e, d) {
    e.local = true;
    e.isBot = true;
    if (d) {
      e.x = d.x ?? e.x; e.y = d.y ?? e.y;
      e.kills = d.k || 0; e.deaths = d.d || 0; e.seq = (d.q || 0) + 1;
      e.hp = d.hp ?? MAX_HP;
    } else {
      e.seq = Math.max(e.seq, e.lastSeq + 1);
    }
    e.buf = [];
    if (!e.alive) e.respawnAt = this.now() + RESPAWN_MS;
    this.brains.set(e.id, new BotBrain(this.difficulty));
  }

  updateHost() {
    if (this.mode === 'practice') return;
    let best = null;
    for (const e of this.entities.values()) {
      if (e.isBot || typeof e.j !== 'number' || !isFinite(e.j)) continue;
      if (!best || e.j < best.j || (e.j === best.j && e.id < best.id)) best = e;
    }
    const host = !!best && best.id === this.meId;
    if (host === this.isHost) return;
    this.isHost = host;
    for (const e of this.entities.values()) {
      if (!e.isBot) continue;
      if (host) this.takeOverBot(e, null);
      else { e.local = false; e.buf = []; this.brains.delete(e.id); }
    }
  }

  manageBots() {
    const humans = [0, 0, 0], bots = [0, 0, 0];
    for (const e of this.entities.values()) (e.isBot ? bots : humans)[e.team]++;
    for (const t of [1, 2]) {
      const want = Math.max(0, TEAM_SIZE - humans[t]);
      while (bots[t] < want) { this.addBot(t); bots[t]++; }
      if (bots[t] > want) {
        for (const e of this.entities.values()) {
          if (e.isBot && e.team === t) {
            this.entities.delete(e.id);
            this.brains.delete(e.id);
            if (this.net) this.net.removeBot(e.id);
            break;
          }
        }
      }
    }
  }

  // ---------- 전투 ----------
  respawn(e, now) {
    const p = randomSpawn(e.team);
    e.x = p.x; e.y = p.y;
    e.hp = MAX_HP; e.ink = MAX_INK; e.alive = true;
    e.inv = now + INVULN_MS;
    e.a = e.team === 1 ? 0 : Math.PI;
    e.buf = [];
  }

  fire(e, now) {
    const W = WEAPONS[e.w];
    for (let p = 0; p < W.pellets; p++) {
      const a = e.a + (Math.random() - 0.5) * W.spread;
      const rec = [e.seq++, r1(e.x), r1(e.y), Math.round(a * 1000) / 1000, e.w, Math.round(now)];
      e.outShots.push(rec);
      this.addShot(e.id, e.team, rec);
    }
  }

  addShot(owner, team, rec) {
    const [seq, x, y, a, w, t] = rec;
    const W = WEAPONS[w];
    if (!W) return;
    this.shots.push({
      owner, team, seq, x0: x, y0: y, x, y, cos: Math.cos(a), sin: Math.sin(a), w, t0: t,
      dist: 0, nextTrail: W.trailEvery, done: false, seed: hashStr(owner + ':' + seq),
    });
  }

  stepShot(s, now) {
    const W = WEAPONS[s.w];
    const target = Math.min(W.range, (W.speed * Math.max(0, now - s.t0)) / 1000);
    while (s.dist < target && !s.done) {
      const nd = Math.min(target, s.dist + 8);
      const nx = s.x0 + s.cos * nd, ny = s.y0 + s.sin * nd;
      if (isWallPx(nx, ny)) {
        this.splat(s.x, s.y, W.splatR * 0.8, s.team, s.owner, s.seed);
        s.done = true;
        return;
      }
      s.x = nx; s.y = ny; s.dist = nd;
      const hit = this.hitTest(s, W, now);
      if (hit) {
        this.splat(s.x, s.y, W.splatR * 0.6, s.team, s.owner, s.seed);
        this.burst(s.x, s.y, s.team, 6);
        if (hit.local) this.damage(hit, W.dmg, s.owner, now);
        else hit.flash = now + 120;
        s.done = true;
        return;
      }
      if (s.dist >= s.nextTrail) {
        s.nextTrail += W.trailEvery;
        this.splat(s.x, s.y, W.trailR, s.team, s.owner, s.seed + s.dist);
      }
    }
    if (s.dist >= W.range) {
      this.splat(s.x, s.y, W.splatR, s.team, s.owner, s.seed + 99);
      s.done = true;
    }
  }

  hitTest(s, W, now) {
    const rr = PLAYER_R + W.bulletR;
    for (const e of this.entities.values()) {
      if (!e.alive || e.team === s.team || e.inv > now) continue;
      const dx = e.x - s.x, dy = e.y - s.y;
      if (dx * dx + dy * dy < rr * rr) return e;
    }
    return null;
  }

  splat(x, y, r, team, owner, seed) {
    const changed = this.paint.splat(x, y, r, team, seed);
    if (owner === this.meId) this.myPainted += changed;
  }

  damage(e, dmg, by, now) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.lastDmg = now;
    e.lastHitBy = by;
    e.flash = now + 120;
    if (e.hp <= 0) this.kill(e, by, now);
  }

  kill(e, by, now) {
    e.alive = false;
    e.hp = 0;
    e.deaths++;
    e.respawnAt = now + RESPAWN_MS;
    this.deathSplat(e);
    const killer = this.entities.get(by);
    const ev = {
      k: by, kn: killer ? killer.name : '???', kt: killer ? killer.team : 3 - e.team,
      v: e.id, vn: e.name, vt: e.team,
    };
    if (this.net) this.net.pushEvent(ev);
    else this.handleEvent(ev);
  }

  deathSplat(e) {
    const t = 3 - e.team;
    this.splat(e.x, e.y, 46, t, null, hashStr(e.id) + e.deaths);
    this.burst(e.x, e.y, e.team, 18);
  }

  handleEvent(ev) {
    if (!ev) return;
    const killer = this.entities.get(ev.k);
    if (killer && killer.local) killer.kills++;
    this.killfeed.push({ ...ev, at: performance.now() });
    if (this.killfeed.length > 5) this.killfeed.shift();
    this.renderKillfeed();
    if (ev.v === this.meId) this.showCenter(`${ev.kn}에게 당했다!`, 1800);
    else if (ev.k === this.meId) this.showCenter(`${ev.vn} 처치!`, 1000, 'small');
  }

  burst(x, y, team, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 60 + Math.random() * 160;
      this.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35 + Math.random() * 0.25, t: 0, r: 2 + Math.random() * 4, c: TEAM_COLORS[team] });
    }
  }

  // ---------- 메인 루프 ----------
  frame(ts) {
    if (this.destroyed) return;
    const dt = clamp((ts - this.lastTs) / 1000, 0, 0.05);
    this.lastTs = ts;
    const now = this.now();
    try {
      this.update(dt, now);
      this.render(now);
    } catch (err) {
      console.error(err);
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  update(dt, now) {
    this.updateHost();
    const phase = now < this.startAt ? 'countdown' : now < this.endAt ? 'play' : 'ended';
    this.phase = phase;
    if (phase === 'ended' && !this.endHandled) this.handleEnd(now);

    for (const e of this.entities.values()) {
      if (e.local) this.updateLocal(e, dt, now, phase);
      else this.interpolate(e, now);
    }

    if (phase !== 'ended') {
      for (const s of this.shots) this.stepShot(s, now);
      this.shots = this.shots.filter((s) => !s.done);
    } else {
      this.shots = [];
    }

    if (this.isHost && phase !== 'ended' && now - this.lastManage > 1000) {
      this.lastManage = now;
      if (this.mode === 'online') this.manageBots();
    }

    this.netTick(now);

    for (const p of this.fx) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy *= 0.9; }
    this.fx = this.fx.filter((p) => p.t < p.life);

    if (now - this.lastHud > 100) { this.lastHud = now; this.updateHud(now); }
  }

  updateLocal(e, dt, now, phase) {
    if (!e.alive) {
      if (phase !== 'ended' && now >= e.respawnAt) this.respawn(e, now);
      return;
    }
    let mx = 0, my = 0, fire = false;
    if (e.id === this.meId) {
      ({ mx, my, fire } = this.input.read());
    } else {
      const b = this.brains.get(e.id);
      if (b) ({ mx, my, fire } = b.think(e, this, dt, now));
    }
    if (phase !== 'play') { mx = 0; my = 0; fire = false; }
    // 정면 발사: 움직이는 방향으로 몸을 돌린다
    if (Math.hypot(mx, my) > 0.05) e.a = turnToward(e.a, Math.atan2(my, mx), 14 * dt);
    const W = WEAPONS[e.w];
    const k = cellIdx(e.x, e.y);
    const ground = k >= 0 ? this.paint.grid[k] : 0;
    const terrain = ground === e.team ? 1.2 : ground === 0 ? 1 : 0.6;
    const sp = BASE_SPEED * W.move * terrain * (fire ? 0.8 : 1);
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    const ox = e.x, oy = e.y;
    if (mx || my) moveCircle(e, mx * sp * dt, my * sp * dt, PLAYER_R);
    if (dt > 0) { e.vx = (e.x - ox) / dt; e.vy = (e.y - oy) / dt; }

    if (fire && now >= e.nextShot) {
      if (e.ink >= W.ink) {
        this.fire(e, now);
        e.ink -= W.ink;
        e.nextShot = now + W.rate;
        e.lastFire = now;
      } else if (e.id === this.meId) {
        this.lowInkAt = now;
      }
    }
    if (now - e.lastFire > 350) e.ink = Math.min(MAX_INK, e.ink + (ground === e.team ? 42 : 16) * dt);
    if (now - e.lastDmg > 2500) e.hp = Math.min(MAX_HP, e.hp + 25 * dt);
  }

  interpolate(e, now) {
    const b = e.buf;
    if (!b.length) return;
    const rt = now - 130;
    while (b.length >= 2 && b[1].t <= rt) b.shift();
    let x, y, a;
    if (b.length === 1 || rt <= b[0].t) {
      ({ x, y, a } = b[0]);
    } else {
      const p = b[0], q = b[1];
      const f = clamp((rt - p.t) / Math.max(1, q.t - p.t), 0, 1);
      x = p.x + (q.x - p.x) * f; y = p.y + (q.y - p.y) * f; a = angLerp(p.a, q.a, f);
      const span = Math.max(1, q.t - p.t) / 1000;
      e.vx = (q.x - p.x) / span; e.vy = (q.y - p.y) / span;
    }
    e.x = x; e.y = y; e.a = a;
  }

  serialize(e, now) {
    e.outShots = e.outShots.filter((s) => now - s[5] < 450);
    return {
      n: e.name, tm: e.team, w: e.w, x: Math.round(e.x), y: Math.round(e.y),
      a: Math.round(e.a * 100) / 100, hp: Math.round(Math.max(0, e.hp)), al: e.alive ? 1 : 0,
      k: e.kills, d: e.deaths, q: e.seq, iv: e.inv > now ? Math.round(e.inv - now) : 0,
      t: Math.round(now), s: e.outShots.length ? e.outShots : null,
    };
  }

  netTick(now) {
    if (!this.net || now - this.lastSend < 1000 / NET_HZ) return;
    this.lastSend = now;
    this.net.sendPlayer(this.serialize(this.me, now));
    if (this.isHost) {
      const bots = {};
      let any = false;
      for (const e of this.entities.values()) {
        if (e.isBot && e.local) { bots[e.id] = this.serialize(e, now); any = true; }
      }
      if (any) this.net.sendBots(bots);
      if (now - this.lastPaintSync > 6000 && this.phase === 'play') {
        this.lastPaintSync = now;
        this.net.writePaint(this.paint.toBase64());
      }
    }
  }

  // ---------- 경기 종료 ----------
  handleEnd(now) {
    this.endHandled = true;
    this.showCenter('경기 종료!', 3000);
    const local = { a: this.paint.counts[1], b: this.paint.counts[2], p: MAP.paintable };
    if (this.mode === 'practice') {
      this.later(() => this.finish(local), 1600);
      return;
    }
    if (this.isHost) {
      this.later(() => {
        this.net.writePaint(this.paint.toBase64());
        this.net.writeResult(local);
      }, 400);
    }
    // 방장 결과가 오지 않으면 내 화면 기준으로 결과 표시
    this.later(() => this.finish(local), 5000);
  }

  finish(r) {
    if (this.finished || !r || !r.p) return;
    this.finished = true;
    const winner = r.a > r.b ? 1 : r.b > r.a ? 2 : 0;
    const players = [...this.entities.values()]
      .map((e) => ({ name: e.name, team: e.team, kills: e.kills, deaths: e.deaths, me: e.id === this.meId, bot: e.isBot }))
      .sort((p, q) => q.kills - p.kills || p.deaths - q.deaths);
    const delay = this.mode === 'practice' ? 0 : 1200;
    this.later(() => {
      this.opts.onEnd && this.opts.onEnd({
        winner, myTeam: this.me.team, pct: [0, r.a / r.p, r.b / r.p],
        kills: this.me.kills, deaths: this.me.deaths, painted: this.myPainted,
        players, mode: this.mode,
      });
    }, delay);
  }

  // ---------- HUD ----------
  showCenter(text, ms, cls = '') {
    const el = this.hud.center;
    el.textContent = text;
    el.className = 'hud-center show ' + cls;
    clearTimeout(this.centerTimer);
    this.centerTimer = setTimeout(() => { el.className = 'hud-center'; }, ms);
  }

  renderKillfeed() {
    const el = this.hud.killfeed;
    el.replaceChildren();
    for (const k of this.killfeed) {
      const row = document.createElement('div');
      row.className = 'kf-row';
      const a = document.createElement('span');
      a.textContent = k.kn; a.style.color = TEAM_COLORS[k.kt] || '#fff';
      const mid = document.createElement('span');
      mid.textContent = ' 💥 ';
      const b = document.createElement('span');
      b.textContent = k.vn; b.style.color = TEAM_COLORS[k.vt] || '#fff';
      row.append(a, mid, b);
      el.append(row);
    }
  }

  updateHud(now) {
    const h = this.hud;
    let remain;
    if (this.phase === 'countdown') {
      const s = Math.ceil((this.startAt - now) / 1000);
      h.timer.textContent = '시작까지 ' + s;
      if (s <= 3 && s > 0 && this.lastCount !== s) { this.lastCount = s; this.showCenter(String(s), 900, 'big'); }
      if (s > 3 && this.lastCount !== 'wait') { this.lastCount = 'wait'; this.showCenter(this.mode === 'online' ? '다른 플레이어를 기다리는 중...' : '준비!', 4000, 'small'); }
    } else {
      if (this.lastCount && this.lastCount !== 'go' && this.phase === 'play') { this.lastCount = 'go'; this.showCenter('칠해라!', 900, 'big'); }
      remain = Math.max(0, this.endAt - now);
      const m = Math.floor(remain / 60000), s = Math.floor((remain % 60000) / 1000);
      h.timer.textContent = `${m}:${String(s).padStart(2, '0')}`;
      h.timer.classList.toggle('urgent', remain < 15000 && remain > 0);
    }
    const p1 = this.paint.counts[1] / MAP.paintable, p2 = this.paint.counts[2] / MAP.paintable;
    h.score1.style.width = (p1 * 100).toFixed(1) + '%';
    h.score2.style.width = (p2 * 100).toFixed(1) + '%';
    h.pct1.textContent = Math.round(p1 * 100) + '%';
    h.pct2.textContent = Math.round(p2 * 100) + '%';
    const me = this.me;
    h.ink.style.width = (me.ink / MAX_INK) * 100 + '%';
    h.ink.style.background = TEAM_COLORS[me.team];
    h.inkWrap.classList.toggle('low', !!this.lowInkAt && now - this.lowInkAt < 400);
    h.hp.style.width = (Math.max(0, me.hp) / MAX_HP) * 100 + '%';
    h.stats.textContent = `처치 ${me.kills} · 데스 ${me.deaths} · 칠한 칸 ${this.myPainted}`;
    h.weapon.textContent = WEAPONS[me.w].name;
    if (!me.alive && this.phase === 'play') {
      h.respawn.textContent = `부활까지 ${Math.max(0, (me.respawnAt - now) / 1000).toFixed(1)}초`;
      h.respawn.style.display = 'block';
    } else h.respawn.style.display = 'none';
    // 오래된 킬피드 정리
    const pn = performance.now();
    const before = this.killfeed.length;
    this.killfeed = this.killfeed.filter((k) => pn - k.at < 7000);
    if (this.killfeed.length !== before) this.renderKillfeed();
  }

  // ---------- 렌더링 ----------
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
  }

  updateCamera() {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight;
    const scale = Math.min(cw / 1000, ch / 600);
    const vw = cw / scale, vh = ch / scale;
    const fx = this.me.x, fy = this.me.y;
    const cx = vw >= WORLD_W ? (WORLD_W - vw) / 2 : clamp(fx - vw / 2, 0, WORLD_W - vw);
    const cy = vh >= WORLD_H ? (WORLD_H - vh) / 2 : clamp(fy - vh / 2, 0, WORLD_H - vh);
    Object.assign(this.cam, { x: cx, y: cy, scale, vw, vh });
  }

  render(now) {
    const ctx = this.ctx, dpr = this.dpr;
    if (this.canvas.width !== Math.round(this.canvas.clientWidth * dpr)) this.resize();
    this.updateCamera();
    const { x: cx, y: cy, scale } = this.cam;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#23263a';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const s = scale * dpr;
    ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

    ctx.drawImage(FLOOR, 0, 0);
    ctx.drawImage(this.paint.canvas, 0, 0);
    ctx.drawImage(WALLS, 0, 0);

    // 총알
    for (const sh of this.shots) {
      const W = WEAPONS[sh.w];
      if (sh.dist <= 0) continue;
      ctx.fillStyle = TEAM_COLORS[sh.team];
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(sh.x, sh.y, W.bulletR, 0, TAU); ctx.fill(); ctx.stroke();
    }

    // 플레이어
    const list = [...this.entities.values()].sort((p, q) => p.y - q.y);
    for (const e of list) if (e.alive) this.drawPlayer(ctx, e, now);

    for (const p of this.fx) {
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 화면 고정 요소
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawMinimap(ctx);
    this.input.drawSticks(ctx);
  }

  drawPlayer(ctx, e, now) {
    const blink = e.inv > now && Math.floor(now / 100) % 2 === 0;
    ctx.globalAlpha = blink ? 0.45 : 1;
    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + PLAYER_R * 0.8, PLAYER_R, PLAYER_R * 0.45, 0, 0, TAU); ctx.fill();
    // 총
    const W = WEAPONS[e.w];
    const gl = { blaster: 26, spray: 18, shotgun: 20, bomb: 18 }[W.key] || 22;
    const gw = { spray: 10, shotgun: 11, bomb: 13 }[W.key] || 7;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.a);
    ctx.fillStyle = '#2b2f3d';
    ctx.fillRect(4, -gw / 2, gl, gw);
    ctx.fillStyle = TEAM_COLORS[e.team];
    ctx.fillRect(gl - 2, -gw / 2 + 1.5, 5, gw - 3);
    ctx.restore();
    // 몸
    ctx.fillStyle = e.flash > now ? '#ffffff' : TEAM_COLORS[e.team];
    ctx.strokeStyle = e.id === this.meId ? '#ffe14d' : '#ffffff';
    ctx.lineWidth = e.id === this.meId ? 4 : 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, PLAYER_R, 0, TAU); ctx.fill(); ctx.stroke();
    // 눈
    const ex = Math.cos(e.a) * 4, ey = Math.sin(e.a) * 4;
    const px = -Math.sin(e.a) * 5, py = Math.cos(e.a) * 5;
    ctx.fillStyle = '#ffffff';
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.arc(e.x + ex + px * sgn, e.y + ey + py * sgn, 4, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#1b1d29';
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.arc(e.x + ex * 1.5 + px * sgn, e.y + ey * 1.5 + py * sgn, 2, 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
    // 이름
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(e.name, e.x, e.y - PLAYER_R - 8);
    ctx.fillStyle = e.id === this.meId ? '#ffe14d' : '#ffffff';
    ctx.fillText(e.name, e.x, e.y - PLAYER_R - 8);
    // 체력바
    if (e.hp < MAX_HP) {
      const w = 30, x = e.x - w / 2, y = e.y + PLAYER_R + 6;
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x, y, w, 4);
      ctx.fillStyle = e.hp > 40 ? '#4ade80' : '#f87171';
      ctx.fillRect(x, y, (w * Math.max(0, e.hp)) / MAX_HP, 4);
    }
  }

  drawMinimap(ctx) {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight;
    const mw = Math.min(200, cw * 0.28), mh = (mw * WORLD_H) / WORLD_W;
    const x = cw - mw - 12, y = ch - mh - 12;
    const k = mw / WORLD_W;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ece7dc';
    ctx.fillRect(x, y, mw, mh);
    ctx.drawImage(this.paint.canvas, x, y, mw, mh);
    ctx.drawImage(WALLS, x, y, mw, mh);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, mw, mh);
    // 시야 영역
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + this.cam.x * k, y + this.cam.y * k, this.cam.vw * k, this.cam.vh * k);
    // 같은 팀만 표시
    for (const e of this.entities.values()) {
      if (!e.alive || e.team !== this.me.team) continue;
      ctx.fillStyle = e.id === this.meId ? '#ffe14d' : TEAM_DARK[e.team];
      ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(x + e.x * k, y + e.y * k, e.id === this.meId ? 4 : 3, 0, TAU); ctx.fill(); ctx.stroke();
    }
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.input.destroy();
    clearTimeout(this.centerTimer);
    for (const t of this.timeouts) clearTimeout(t);
  }
}

export { TEAM_NAMES };
