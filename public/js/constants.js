// 게임 전역 상수
export const CELL = 20;            // 칸 크기(px)
export const GW = 80;              // 맵 가로 칸 수
export const GH = 52;              // 맵 세로 칸 수
export const WORLD_W = GW * CELL;
export const WORLD_H = GH * CELL;

export const TEAM_COLORS = ['#999999', '#2f7bff', '#ff8a1f'];
export const TEAM_DARK = ['#555555', '#1747a6', '#b85500'];
export const TEAM_NAMES = ['', '블루', '오렌지'];

export const PLAYER_R = 14;
export const MAX_HP = 100;
export const MAX_INK = 100;
export const TEAM_SIZE = 4;          // 팀당 인원 (모자라면 봇으로 채움)
export const MAX_HUMANS = 8;         // 방 하나에 들어올 수 있는 사람 수

export const MATCH_MS = 180000;      // 온라인 경기 시간 3분
export const PRACTICE_MS = 120000;   // 연습 경기 시간 2분
export const COUNTDOWN_MS = 8000;    // 온라인 시작 전 대기
export const RESPAWN_MS = 3000;
export const INVULN_MS = 1500;
export const NET_HZ = 10;            // 초당 전송 횟수
export const BASE_SPEED = 175;

// rate: ms, speed: px/s, range: px, spread: rad
export const WEAPONS = [
  {
    key: 'rifle', name: '페인트 소총', desc: '균형 잡힌 기본 무기',
    rate: 130, speed: 560, range: 300, dmg: 24, ink: 1.6, spread: 0.10, pellets: 1,
    splatR: 24, trailEvery: 42, trailR: 11, bulletR: 5, move: 1.0,
  },
  {
    key: 'blaster', name: '롱 블래스터', desc: '느리지만 멀리, 한 방이 강함',
    rate: 650, speed: 950, range: 600, dmg: 75, ink: 9, spread: 0.0, pellets: 1,
    splatR: 38, trailEvery: 30, trailR: 10, bulletR: 7, move: 0.92,
  },
  {
    key: 'spray', name: '스프레이건', desc: '짧은 사거리, 넓게 칠하기',
    rate: 90, speed: 430, range: 175, dmg: 11, ink: 1.5, spread: 0.45, pellets: 2,
    splatR: 20, trailEvery: 26, trailR: 12, bulletR: 4, move: 1.1,
  },
  {
    key: 'shotgun', name: '페인트 산탄총', desc: '한 번에 5발, 가까이서 강력',
    rate: 560, speed: 620, range: 230, dmg: 17, ink: 6, spread: 0.55, pellets: 5,
    splatR: 21, trailEvery: 38, trailR: 9, bulletR: 4, move: 1.0,
  },
  {
    key: 'bomb', name: '페인트 폭탄', desc: '느린 폭탄, 떨어진 곳을 크게 칠함',
    rate: 950, speed: 380, range: 340, dmg: 55, ink: 15, spread: 0.0, pellets: 1,
    splatR: 72, trailEvery: 55, trailR: 8, bulletR: 10, move: 0.95,
  },
];

export const BOT_NAMES = [
  '붓돌이', '물감왕', '팔레트', '크레파스', '수채화', '먹물이', '파스텔', '마카펜',
  '색연필', '물방울', '무지개', '캔버스', '롤러킹', '스케치', '포스터', '아크릴',
];
