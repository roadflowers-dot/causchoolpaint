import { CELL, GW, GH, WORLD_W, WORLD_H, TEAM_COLORS } from './constants.js';
import { MAP } from './map.js';

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 바닥 페인트: 보기 좋은 원형 얼룩은 캔버스에, 점수 계산은 칸(grid) 단위로
export class Paint {
  constructor() {
    this.grid = new Uint8Array(GW * GH);
    this.counts = [0, 0, 0];
    this.canvas = document.createElement('canvas');
    this.canvas.width = WORLD_W;
    this.canvas.height = WORLD_H;
    this.ctx = this.canvas.getContext('2d');
  }

  reset() {
    this.grid.fill(0);
    this.counts = [0, 0, 0];
    this.ctx.clearRect(0, 0, WORLD_W, WORLD_H);
  }

  splat(x, y, r, team, seed = 1) {
    const ctx = this.ctx;
    const rand = rng(seed);
    ctx.fillStyle = TEAM_COLORS[team];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    const n = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU;
      const d = r * (0.75 + rand() * 0.55);
      const rr = r * (0.18 + rand() * 0.22);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, 0, TAU);
      ctx.fill();
    }
    let changed = 0;
    const rr2 = (r + CELL * 0.25) ** 2;
    const i0 = Math.max(0, Math.floor((x - r) / CELL)), i1 = Math.min(GW - 1, Math.floor((x + r) / CELL));
    const j0 = Math.max(0, Math.floor((y - r) / CELL)), j1 = Math.min(GH - 1, Math.floor((y + r) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * GW + i;
        if (MAP.wall[k]) continue;
        const dx = (i + 0.5) * CELL - x, dy = (j + 0.5) * CELL - y;
        if (dx * dx + dy * dy > rr2) continue;
        const old = this.grid[k];
        if (old !== team) {
          this.counts[old]--;
          this.counts[team]++;
          this.grid[k] = team;
          changed++;
        }
      }
    }
    return changed;
  }

  toBase64() {
    let s = '';
    for (let i = 0; i < this.grid.length; i++) s += String.fromCharCode(this.grid[i]);
    return btoa(s);
  }

  fromBase64(b64) {
    try {
      const s = atob(b64);
      if (s.length !== this.grid.length) return false;
      this.reset();
      const ctx = this.ctx;
      for (let k = 0; k < s.length; k++) {
        const t = s.charCodeAt(k);
        if (t !== 1 && t !== 2) continue;
        this.grid[k] = t;
        this.counts[t]++;
        ctx.fillStyle = TEAM_COLORS[t];
        const i = k % GW, j = (k / GW) | 0;
        ctx.fillRect(i * CELL - 2, j * CELL - 2, CELL + 4, CELL + 4);
      }
      return true;
    } catch {
      return false;
    }
  }
}
