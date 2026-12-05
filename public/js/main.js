import { initFirebase } from './firebase.js';
import { Game } from './game.js';
import { OnlineNet } from './net.js';
import { WEAPONS, TEAM_COLORS, TEAM_NAMES } from './constants.js';

const $ = (id) => document.getElementById(id);
const WEAPON_ICONS = ['🔫', '🎯', '💨', '💥', '💣'];

const state = {
  fb: null,
  user: null,          // { uid, name, google, offline }
  weapon: Number(localStorage.getItem('weapon') || 0) || 0,
  game: null,
  net: null,
  lastMode: 'practice',
  matching: false,
};

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === id);
}
function overlay(id, on) { $(id).classList.toggle('active', on); }

function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
}

function defaultName(user) {
  const saved = cleanName(localStorage.getItem('nick'));
  if (saved) return saved;
  if (user.google && user.displayName) return cleanName(user.displayName);
  return '방문자' + String(Math.floor(Math.random() * 9000) + 1000);
}

// ---------- 로그인 ----------
async function boot() {
  state.fb = await initFirebase();
  const fb = state.fb;
  if (!fb.ok) {
    $('btn-google').disabled = true;
    $('login-msg').textContent = '온라인 서버에 연결할 수 없어 봇 연습만 가능합니다.';
    show('screen-login');
    return;
  }
  fb.A.onAuthStateChanged(fb.auth, (u) => {
    if (state.game) return; // 게임 중엔 화면 전환하지 않음
    if (u) {
      setUser({ uid: u.uid, google: !u.isAnonymous, offline: false, displayName: u.displayName });
    } else if (!state.user || !state.user.offline) {
      state.user = null;
      show('screen-login');
    }
  });
}

$('btn-google').onclick = async () => {
  const fb = state.fb;
  if (!fb || !fb.ok) return;
  $('login-msg').textContent = '';
  const provider = new fb.A.GoogleAuthProvider();
  try {
    await fb.A.signInWithPopup(fb.auth, provider);
  } catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
      await fb.A.signInWithRedirect(fb.auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
      $('login-msg').textContent = '로그인 실패: ' + (e.code || e.message);
    }
  }
};

$('btn-guest').onclick = async () => {
  const fb = state.fb;
  $('login-msg').textContent = '';
  if (fb && fb.ok) {
    try {
      await fb.A.signInAnonymously(fb.auth);
      return;
    } catch (e) {
      console.warn(e);
      $('login-msg').textContent = '방문자 온라인 접속이 막혀 있어 봇 연습만 가능합니다.';
    }
  }
  setUser({ uid: 'local-' + Math.random().toString(36).slice(2, 10), google: false, offline: true });
};

$('btn-logout').onclick = async () => {
  const fb = state.fb;
  const wasOffline = state.user && state.user.offline;
  state.user = null;
  if (fb && fb.ok && !wasOffline) await fb.A.signOut(fb.auth);
  show('screen-login');
};

function setUser(u) {
  u.name = defaultName(u);
  state.user = u;
  $('nick').value = u.name;
  $('user-label').textContent = u.google ? `👤 ${u.displayName || 'Google 사용자'}` : u.offline ? '👤 방문자 (오프라인)' : '👤 방문자';
  const canOnline = !u.offline && state.fb && state.fb.ok && !!state.fb.db;
  $('btn-online').disabled = !canOnline;
  $('online-msg').textContent = canOnline ? '' : '온라인 대전은 서버 연결 시에만 가능합니다.';
  show('screen-menu');
  loadLeaderboard();
}

// ---------- 메뉴 ----------
function renderWeapons() {
  const box = $('weapons');
  box.replaceChildren();
  WEAPONS.forEach((w, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'weapon' + (i === state.weapon ? ' sel' : '');
    const ico = document.createElement('span'); ico.className = 'ico'; ico.textContent = WEAPON_ICONS[i] || '🎨';
    const name = document.createElement('b'); name.textContent = w.name;
    const desc = document.createElement('small'); desc.textContent = w.desc;
    b.append(ico, name, desc);
    b.onclick = () => { state.weapon = i; localStorage.setItem('weapon', String(i)); renderWeapons(); };
    box.append(b);
  });
}
renderWeapons();

$('nick').addEventListener('change', () => {
  const n = cleanName($('nick').value);
  if (n) { localStorage.setItem('nick', n); if (state.user) state.user.name = n; }
  $('nick').value = n || (state.user ? state.user.name : '');
});

async function loadLeaderboard() {
  const el = $('leaderboard');
  const fb = state.fb;
  if (!fb || !fb.ok || !fb.db) { el.innerHTML = '<li class="muted">오프라인 상태</li>'; return; }
  try {
    const D = fb.D;
    const snap = await D.get(D.query(D.ref(fb.db, 'lb'), D.orderByChild('p'), D.limitToLast(10)));
    const rows = [];
    snap.forEach((c) => { rows.push({ uid: c.key, ...c.val() }); });
    rows.sort((a, b) => b.p - a.p);
    el.replaceChildren();
    if (!rows.length) { el.innerHTML = '<li class="muted">아직 기록이 없어요. 첫 번째 주인공이 되어 보세요!</li>'; return; }
    for (const r of rows) {
      const li = document.createElement('li');
      if (state.user && r.uid === state.user.uid) li.className = 'mine';
      const n = document.createElement('span'); n.textContent = r.n;
      const s = document.createElement('span'); s.className = 'sc'; s.textContent = `${r.p.toLocaleString()}점 · ${r.w}승/${r.g}판`;
      li.append(n, s);
      el.append(li);
    }
  } catch (e) {
    console.warn(e);
    el.innerHTML = '<li class="muted">랭킹을 불러오지 못했습니다.</li>';
  }
}

function hudRefs() {
  return {
    timer: $('timer'), score1: $('score1'), score2: $('score2'), pct1: $('pct1'), pct2: $('pct2'),
    ink: $('ink'), inkWrap: $('ink-wrap'), hp: $('hp'), stats: $('stats'), weapon: $('weapon-name'),
    killfeed: $('killfeed'), center: $('hud-center'), respawn: $('respawn'),
  };
}

function currentName() {
  const n = cleanName($('nick').value) || state.user.name;
  state.user.name = n;
  localStorage.setItem('nick', n);
  return n;
}

// ---------- 게임 시작 ----------
function startPractice() {
  state.lastMode = 'practice';
  const name = currentName();
  show('screen-game');
  state.game = new Game({
    canvas: $('canvas'), hud: hudRefs(), mode: 'practice', net: null,
    me: { id: state.user.uid, name, w: state.weapon },
    difficulty: $('difficulty').value,
    onEnd: onGameEnd,
  });
}

async function startOnline() {
  state.lastMode = 'online';
  const fb = state.fb;
  const name = currentName();
  state.matching = true;
  $('matching-text').textContent = '상대를 찾는 중...';
  overlay('matching', true);
  const net = new OnlineNet(fb, state.user.uid);
  state.net = net;
  try {
    const join = await net.join({ n: name, w: state.weapon });
    if (!state.matching) { net.leave(); return; }
    state.matching = false;
    overlay('matching', false);
    show('screen-game');
    state.game = new Game({
      canvas: $('canvas'), hud: hudRefs(), mode: 'online', net,
      me: { id: state.user.uid, name, w: state.weapon },
      join, onEnd: onGameEnd,
    });
  } catch (e) {
    console.error(e);
    state.matching = false;
    net.leave();
    state.net = null;
    overlay('matching', false);
    $('online-msg').textContent = '온라인 접속 실패: ' + (e.code || e.message);
  }
}

$('btn-practice').onclick = startPractice;
$('btn-online').onclick = startOnline;
$('btn-cancel-match').onclick = () => {
  state.matching = false;
  overlay('matching', false);
  if (state.net) { state.net.leave(); state.net = null; }
};

function stopGame() {
  if (state.game) { state.game.destroy(); state.game = null; }
  if (state.net) { state.net.leave(); state.net = null; }
}

$('btn-exit').onclick = () => {
  if (!confirm('경기를 나가시겠어요?')) return;
  stopGame();
  show('screen-menu');
  loadLeaderboard();
};

// ---------- 결과 ----------
async function onGameEnd(r) {
  const won = r.winner === r.myTeam;
  const title = r.winner === 0 ? '🤝 무승부!' : won ? '🎉 승리!' : '😢 패배...';
  $('result-title').textContent = title;
  $('result-title').style.color = r.winner ? TEAM_COLORS[r.winner] : '#555';
  $('rb1').style.width = '0'; $('rb2').style.width = '0';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $('rb1').style.width = (r.pct[1] * 100).toFixed(1) + '%';
    $('rb2').style.width = (r.pct[2] * 100).toFixed(1) + '%';
  }));
  $('rp1').textContent = (r.pct[1] * 100).toFixed(1) + '%';
  $('rp2').textContent = (r.pct[2] * 100).toFixed(1) + '%';
  $('result-stats').textContent = `${TEAM_NAMES[r.myTeam]} 팀 · 처치 ${r.kills} · 데스 ${r.deaths} · 칠한 칸 ${r.painted}`;

  const tb = $('result-players');
  tb.replaceChildren();
  for (const p of r.players) {
    const tr = document.createElement('tr');
    if (p.me) tr.className = 'me';
    const td1 = document.createElement('td');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = TEAM_COLORS[p.team];
    td1.append(dot, document.createTextNode(p.name));
    const td2 = document.createElement('td'); td2.className = 'n'; td2.textContent = `${p.kills}킬 ${p.deaths}데스`;
    tr.append(td1, td2);
    tb.append(tr);
  }

  $('result-saved').textContent = '';
  overlay('result', true);
  if (r.mode === 'online' && state.user && state.user.google) {
    try {
      const fb = state.fb, D = fb.D;
      const name = state.user.name;
      await D.runTransaction(D.ref(fb.db, `lb/${state.user.uid}`), (cur) => ({
        n: name,
        p: ((cur && cur.p) || 0) + r.painted,
        g: ((cur && cur.g) || 0) + 1,
        w: ((cur && cur.w) || 0) + (won ? 1 : 0),
      }));
      $('result-saved').textContent = `랭킹에 +${r.painted}점이 기록되었습니다.`;
    } catch (e) {
      console.warn(e);
      $('result-saved').textContent = '기록 저장에 실패했습니다.';
    }
  } else if (r.mode === 'online') {
    $('result-saved').textContent = 'Google로 로그인하면 랭킹에 기록이 남아요!';
  }
}

$('btn-again').onclick = () => {
  overlay('result', false);
  const mode = state.lastMode;
  stopGame();
  if (mode === 'online' && !$('btn-online').disabled) startOnline();
  else startPractice();
};
$('btn-menu').onclick = () => {
  overlay('result', false);
  stopGame();
  show('screen-menu');
  loadLeaderboard();
};

window.addEventListener('beforeunload', () => { if (state.net) state.net.leave(); });

boot();
