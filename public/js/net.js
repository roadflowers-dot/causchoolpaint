import { MATCH_MS, COUNTDOWN_MS, MAX_HUMANS } from './constants.js';

// Firebase Realtime Database 를 이용한 온라인 대전 연결
// 구조: mm(매칭) / rooms/{id}/{c, meta, players, bots, paint, ev} / lb(랭킹)
export class OnlineNet {
  constructor(fb, uid) {
    this.fb = fb;
    this.D = fb.D;
    this.db = fb.db;
    this.uid = uid;
    this.offset = 0;
    this.unsubs = [];
    this.cb = {};
    this.closed = false;
  }

  now() { return Date.now() + this.offset; }
  on(name, fn) { this.cb[name] = fn; }
  emit(name, ...a) { if (!this.closed && this.cb[name]) this.cb[name](...a); }
  r(path) { return this.D.ref(this.db, path); }

  async join(profile) {
    const D = this.D;
    await new Promise((resolve) => {
      const u = D.onValue(this.r('.info/serverTimeOffset'), (s) => { this.offset = s.val() || 0; resolve(); });
      this.unsubs.push(u);
      setTimeout(resolve, 3000);
    });

    // 매칭: 진행 중인 방에 자리가 있고 60초 이상 남았으면 참가, 아니면 새 방
    const tx = await D.runTransaction(this.r('mm'), (cur) => {
      const now = this.now();
      if (cur && cur.id && now < cur.s + MATCH_MS - 60000 && (cur.h || 0) < MAX_HUMANS) {
        return { ...cur, h: (cur.h || 0) + 1 };
      }
      return { id: D.push(this.r('rooms')).key, s: now + COUNTDOWN_MS, h: 1 };
    });
    if (!tx.committed) throw new Error('매칭에 실패했습니다');
    const mm = tx.snapshot.val();
    this.roomId = mm.id;
    this.base = `rooms/${mm.id}`;
    const meta = { s: mm.s, e: mm.s + MATCH_MS };

    if (mm.h === 1) {
      await D.update(this.r(this.base), { c: D.serverTimestamp(), meta });
      this.cleanupOldRooms();
    } else {
      const m = await D.get(this.r(this.base + '/meta'));
      if (!m.exists()) await D.update(this.r(this.base + '/meta'), meta);
    }

    // 사람이 적은 팀으로 배정
    const ps = await D.get(this.r(this.base + '/players'));
    const cnt = [0, 0, 0];
    ps.forEach((c) => { const v = c.val(); if (v && (v.tm === 1 || v.tm === 2)) cnt[v.tm]++; });
    const team = cnt[1] < cnt[2] ? 1 : cnt[2] < cnt[1] ? 2 : (Math.random() < 0.5 ? 1 : 2);

    const paint = await D.get(this.r(this.base + '/paint'));

    this.myRef = this.r(`${this.base}/players/${this.uid}`);
    await D.onDisconnect(this.myRef).remove();
    await D.set(this.myRef, { ...profile, tm: team, j: D.serverTimestamp(), t: this.now(), al: 1, hp: 100, k: 0, d: 0, q: 0 });
    return { roomId: mm.id, team, startAt: meta.s, endAt: meta.e, paint: paint.val() && paint.val().g };
  }

  listen() {
    const D = this.D;
    for (const [path, kind] of [['players', 'p'], ['bots', 'b']]) {
      const ref = this.r(`${this.base}/${path}`);
      this.unsubs.push(D.onChildAdded(ref, (s) => this.emit('entity', s.key, s.val(), kind)));
      this.unsubs.push(D.onChildChanged(ref, (s) => this.emit('entity', s.key, s.val(), kind)));
      this.unsubs.push(D.onChildRemoved(ref, (s) => this.emit('remove', s.key, kind)));
    }
    this.unsubs.push(D.onValue(this.r(`${this.base}/meta`), (s) => this.emit('meta', s.val())));
    const evq = D.query(this.r(`${this.base}/ev`), D.orderByChild('t'), D.startAt(this.now() - 1000));
    this.unsubs.push(D.onChildAdded(evq, (s) => this.emit('event', s.val())));
  }

  sendPlayer(data) {
    if (this.closed) return;
    this.D.update(this.myRef, data).catch(() => {});
  }

  sendBots(obj) {
    if (this.closed) return;
    this.D.update(this.r(`${this.base}/bots`), obj).catch(() => {});
  }

  removeBot(id) {
    this.D.remove(this.r(`${this.base}/bots/${id}`)).catch(() => {});
  }

  pushEvent(ev) {
    this.D.push(this.r(`${this.base}/ev`), { ...ev, t: this.now() }).catch(() => {});
  }

  writePaint(g) {
    this.D.set(this.r(`${this.base}/paint`), { g, t: this.now() }).catch(() => {});
  }

  writeResult(r) {
    this.D.set(this.r(`${this.base}/meta/r`), r).catch(() => {});
  }

  // 30분 지난 방은 지워서 무료 용량을 아낀다
  async cleanupOldRooms() {
    try {
      const D = this.D;
      const q = D.query(this.r('rooms'), D.orderByChild('c'), D.endAt(this.now() - 30 * 60000), D.limitToFirst(20));
      const snap = await D.get(q);
      const jobs = [];
      snap.forEach((c) => { if (c.key !== this.roomId) jobs.push(D.remove(c.ref).catch(() => {})); });
      await Promise.all(jobs);
    } catch (e) {
      console.warn('old room cleanup failed', e);
    }
  }

  async leave() {
    this.closed = true;
    for (const u of this.unsubs) { try { u(); } catch { /* ignore */ } }
    this.unsubs = [];
    if (this.myRef) {
      try {
        await this.D.remove(this.myRef);
        await this.D.onDisconnect(this.myRef).cancel();
      } catch { /* ignore */ }
    }
  }
}
