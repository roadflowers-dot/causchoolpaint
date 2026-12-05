import { CELL, GW, GH, WORLD_W, WORLD_H } from './constants.js';

// 왼쪽 위 절반의 장애물 [x, y, w, h] (칸 단위). 180도 회전 대칭으로 복사해 양 팀 공정성 보장
const OBSTACLES = [
  [10, 6, 2, 12], [10, 34, 2, 12],
  [18, 22, 8, 2], [18, 28, 8, 2],
  [24, 8, 10, 3], [24, 41, 10, 3],
  [33, 14, 3, 6], [33, 32, 3, 6],
  [37, 23, 6, 6],
  [38, 5, 4, 5],
  [16, 14, 3, 3], [16, 35, 3, 3],
];

function build() {
  const wall = new Uint8Array(GW * GH);
  const fill = (x, y, w, h) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++)
        if (i >= 0 && j >= 0 && i < GW && j < GH) wall[j * GW + i] = 1;
  };
  fill(0, 0, GW, 1); fill(0, GH - 1, GW, 1); fill(0, 0, 1, GH); fill(GW - 1, 0, 1, GH);
  for (const [x, y, w, h] of OBSTACLES) {
    fill(x, y, w, h);
    fill(GW - x - w, GH - y - h, w, h);
  }
  // 봇이 걸어다닐 수 있는 칸: 벽이 아니고 주변 8칸에도 벽이 없는 칸
  const walk = new Uint8Array(GW * GH);
  const walkList = [];
  let paintable = 0;
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      const k = j * GW + i;
      if (wall[k]) continue;
      paintable++;
      let ok = true;
      for (let dj = -1; dj <= 1 && ok; dj++)
        for (let di = -1; di <= 1; di++)
          if (wall[(j + dj) * GW + (i + di)]) { ok = false; break; }
      if (ok) { walk[k] = 1; walkList.push(k); }
    }
  }
  const spawns = {
    1: { x: 4.5 * CELL, y: WORLD_H / 2 },
    2: { x: WORLD_W - 4.5 * CELL, y: WORLD_H / 2 },
  };
  return { wall, walk, walkList, paintable, spawns };
}

export const MAP = build();

export function cellIdx(x, y) {
  const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
  if (i < 0 || j < 0 || i >= GW || j >= GH) return -1;
  return j * GW + i;
}

export function isWallPx(x, y) {
  const k = cellIdx(x, y);
  return k < 0 || MAP.wall[k] === 1;
}

export function collides(x, y, r) {
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      if (i < 0 || j < 0 || i >= GW || j >= GH) return true;
      if (!MAP.wall[j * GW + i]) continue;
      const cx = Math.max(i * CELL, Math.min(x, (i + 1) * CELL));
      const cy = Math.max(j * CELL, Math.min(y, (j + 1) * CELL));
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

// 축별로 나눠 이동해서 벽을 따라 미끄러지게 함
export function moveCircle(e, dx, dy, r) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 3));
  const sx = dx / steps, sy = dy / steps;
  for (let s = 0; s < steps; s++) {
    if (sx && !collides(e.x + sx, e.y, r)) e.x += sx;
    if (sy && !collides(e.x, e.y + sy, r)) e.y += sy;
  }
}

export function lineOfSight(x0, y0, x1, y1, r = 0) {
  const dx = x1 - x0, dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  const n = Math.ceil(d / 8);
  for (let s = 1; s < n; s++) {
    const x = x0 + (dx * s) / n, y = y0 + (dy * s) / n;
    if (r > 0 ? collides(x, y, r) : isWallPx(x, y)) return false;
  }
  return true;
}

export function randomSpawn(team) {
  const c = MAP.spawns[team];
  for (let t = 0; t < 30; t++) {
    const x = c.x + (Math.random() - 0.5) * 3 * CELL;
    const y = c.y + (Math.random() - 0.5) * 8 * CELL;
    if (!collides(x, y, 15)) return { x, y };
  }
  return { x: c.x, y: c.y };
}

// 8방향 BFS 길찾기. 결과는 월드 좌표 경유점 배열
const prev = new Int32Array(GW * GH);
const queue = new Int32Array(GW * GH);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export function findPath(x, y, goal) {
  const start = cellIdx(x, y);
  if (start < 0 || goal < 0) return [];
  prev.fill(-2);
  let h = 0, t = 0;
  queue[t++] = start; prev[start] = -1;
  const W = MAP.walk;
  while (h < t) {
    const k = queue[h++];
    if (k === goal) break;
    const i = k % GW, j = (k / GW) | 0;
    for (const [di, dj] of DIRS) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      const nk = nj * GW + ni;
      if (prev[nk] !== -2 || !W[nk]) continue;
      if (di && dj && (!W[j * GW + ni] || !W[nj * GW + i])) continue;
      prev[nk] = k;
      queue[t++] = nk;
    }
  }
  if (prev[goal] === -2) return [];
  const path = [];
  for (let k = goal; k !== start && k !== -1; k = prev[k]) {
    path.push({ x: (k % GW + 0.5) * CELL, y: (((k / GW) | 0) + 0.5) * CELL });
  }
  return path.reverse();
}
