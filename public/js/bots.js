import { WEAPONS, PLAYER_R, CELL, GW } from './constants.js';
import { MAP, findPath, lineOfSight } from './map.js';

const TAU = Math.PI * 2;
const DIFF = {
  easy:   { aimErr: 0.38, react: 700, view: 320 },
  normal: { aimErr: 0.18, react: 380, view: 400 },
  hard:   { aimErr: 0.07, react: 160, view: 470 },
};

// 간단한 봇 AI: 적이 보이면 싸우고, 아니면 아직 우리 색이 아닌 곳으로 가며 칠한다
export class BotBrain {
  constructor(difficulty = 'normal') {
    this.d = DIFF[difficulty] || DIFF.normal;
    this.path = [];
    this.pi = 0;
    this.goalUntil = 0;
    this.target = null;
    this.seenAt = 0;
    this.scanAt = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeUntil = 0;
    this.err = 0;
    this.retreatUntil = 0;
    this.wobble = Math.random() * 10;
    this.stuckCheckAt = 0;
    this.lastX = 0; this.lastY = 0;
    this.nudgeUntil = 0; this.nudgeA = 0;
  }

  findTarget(e, g, now) {
    let best = null, bd = this.d.view;
    for (const o of g.entities.values()) {
      if (!o.alive || o.team === e.team || o.inv > now) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d < bd && lineOfSight(e.x, e.y, o.x, o.y)) { best = o; bd = d; }
    }
    return best;
  }

  pickGoal(e, g, now) {
    let best = -1, bs = -1e9;
    const list = MAP.walkList;
    for (let n = 0; n < 16; n++) {
      const k = list[(Math.random() * list.length) | 0];
      const c = g.paint.grid[k];
      const cx = (k % GW + 0.5) * CELL, cy = (((k / GW) | 0) + 0.5) * CELL;
      const d = Math.hypot(cx - e.x, cy - e.y);
      let s = (c === e.team ? -2 : c === 0 ? 1.5 : 2.2) - d / 700 + Math.random() * 0.8;
      if (d < 120) s -= 3;
      if (s > bs) { bs = s; best = k; }
    }
    this.path = best >= 0 ? findPath(e.x, e.y, best) : [];
    this.pi = 0;
    this.goalUntil = now + 9000;
  }

  think(e, g, dt, now) {
    const W = WEAPONS[e.w];
    if (now - this.scanAt > 200) {
      this.scanAt = now;
      const t = this.findTarget(e, g, now);
      if (t && t !== this.target) this.seenAt = now;
      this.target = t;
    }
    let mx = 0, my = 0, aim = e.a, fire = false;
    const t = this.target && this.target.alive ? this.target : null;

    if (t) {
      const dx = t.x - e.x, dy = t.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const lead = (dist / W.speed) * 0.7;
      const ax = t.x + (t.vx || 0) * lead, ay = t.y + (t.vy || 0) * lead;
      this.err = Math.max(-1, Math.min(1, this.err + (Math.random() - 0.5) * dt * 5));
      // 사람과 같은 규칙: 몸이 향한 방향(=이동 방향)으로만 쏜다
      aim = Math.atan2(ay - e.y, ax - e.x) + this.err * this.d.aimErr;
      if (e.ink < W.ink * 2 + 3) this.retreatUntil = now + 1400;
      const retreating = now < this.retreatUntil;
      if (retreating) {
        if (now > this.strafeUntil) {
          this.strafe = -this.strafe;
          this.strafeUntil = now + 500 + Math.random() * 1000;
        }
        const away = aim + Math.PI + this.strafe * 0.6;
        mx = Math.cos(away); my = Math.sin(away);
      } else {
        // 멀면 다가가고, 사거리 안이면 천천히 조금씩 움직이며 몸을 돌린다
        const mag = dist > W.range * 0.7 ? 1 : 0.12;
        mx = Math.cos(aim) * mag; my = Math.sin(aim) * mag;
        let diff = aim - e.a;
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        fire = Math.abs(diff) < 0.35 && now - this.seenAt > this.d.react && dist < W.range + 30 && e.ink >= W.ink;
      }
      this.path = [];
    } else {
      if (this.pi >= this.path.length || now > this.goalUntil) this.pickGoal(e, g, now);
      if (this.pi + 1 < this.path.length) {
        const nx = this.path[this.pi + 1];
        if (lineOfSight(e.x, e.y, nx.x, nx.y, PLAYER_R)) this.pi++;
      }
      const wp = this.path[this.pi];
      if (wp) {
        const dx = wp.x - e.x, dy = wp.y - e.y, d = Math.hypot(dx, dy);
        if (d < 12) this.pi++;
        else { mx = dx / d; my = dy / d; }
      }
      if (mx || my) {
        // 칠하면서 가도록 살짝 지그재그
        const a = Math.atan2(my, mx) + Math.sin(now / 280 + this.wobble) * 0.45;
        mx = Math.cos(a); my = Math.sin(a);
      }
      if (e.ink < 20) this.retreatUntil = now + 1500;
      fire = e.ink > 30 && now > this.retreatUntil;
    }

    // 끼임 감지
    if (now - this.stuckCheckAt > 800) {
      const moved = Math.hypot(e.x - this.lastX, e.y - this.lastY);
      if ((mx || my) && moved < 6 && now > this.nudgeUntil) {
        this.path = []; this.pi = 0;
        this.nudgeUntil = now + 450;
        this.nudgeA = Math.random() * TAU;
      }
      this.stuckCheckAt = now; this.lastX = e.x; this.lastY = e.y;
    }
    if (now < this.nudgeUntil) { mx = Math.cos(this.nudgeA); my = Math.sin(this.nudgeA); }
    return { mx, my, fire };
  }
}
