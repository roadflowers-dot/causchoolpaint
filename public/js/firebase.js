// Firebase SDK를 동적으로 불러온다. 실패하면 오프라인(봇 연습) 모드로만 동작
const SDK = 'https://www.gstatic.com/firebasejs/12.6.0';

async function loadConfig() {
  try {
    const r = await fetch('/__/firebase/init.json', { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
      const c = await r.json();
      if (c && c.apiKey) return c;
    }
  } catch { /* 로컬 실행 */ }
  const m = await import('./firebase-config.js');
  return m.firebaseConfig && m.firebaseConfig.apiKey ? m.firebaseConfig : null;
}

export async function initFirebase() {
  try {
    const config = await loadConfig();
    if (!config) return { ok: false, reason: 'Firebase 설정이 없습니다' };
    const [appM, authM, dbM] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-database.js`),
    ]);
    const app = appM.initializeApp(config);
    const auth = authM.getAuth(app);
    const db = config.databaseURL ? dbM.getDatabase(app) : null;
    // 로컬 에뮬레이터 테스트용: ?emu=1
    if (new URLSearchParams(location.search).has('emu')) {
      authM.connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true });
      if (db) dbM.connectDatabaseEmulator(db, location.hostname, 9000);
    }
    return { ok: true, app, auth, db, A: authM, D: dbM };
  } catch (err) {
    console.warn('Firebase 초기화 실패', err);
    return { ok: false, reason: String(err && err.message || err) };
  }
}
