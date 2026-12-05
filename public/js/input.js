// 키보드/마우스 + 모바일 가상 조이스틱 입력
const STICK_R = 60;

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false, seen: false };
    this.left = null;   // 이동 스틱 {id, ox, oy, x, y}
    this.right = null;  // 조준/발사 스틱
    this.isTouch = false;
    this.handlers = [];

    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.handlers.push([target, type, fn, opts]);
    };
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    on(window, 'keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      this.keys.add(e.code);
      if (/Arrow|Space/.test(e.code)) e.preventDefault();
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.mouse.down = false; });
    on(canvas, 'mousemove', (e) => { Object.assign(this.mouse, pos(e)); this.mouse.seen = true; });
    on(canvas, 'mousedown', (e) => {
      if (e.button !== 0) return;
      Object.assign(this.mouse, pos(e)); this.mouse.down = true; this.mouse.seen = true; this.isTouch = false;
    });
    on(window, 'mouseup', () => { this.mouse.down = false; });
    on(canvas, 'contextmenu', (e) => e.preventDefault());

    const touchStart = (e) => {
      e.preventDefault();
      this.isTouch = true;
      const r = canvas.getBoundingClientRect();
      for (const t of e.changedTouches) {
        const x = t.clientX - r.left, y = t.clientY - r.top;
        const stick = { id: t.identifier, ox: x, oy: y, x, y };
        if (x < r.width / 2) { if (!this.left) this.left = stick; }
        else if (!this.right) this.right = stick;
      }
    };
    const touchMove = (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      for (const t of e.changedTouches) {
        const s = this.left?.id === t.identifier ? this.left : this.right?.id === t.identifier ? this.right : null;
        if (s) { s.x = t.clientX - r.left; s.y = t.clientY - r.top; }
      }
    };
    const touchEnd = (e) => {
      for (const t of e.changedTouches) {
        if (this.left?.id === t.identifier) this.left = null;
        if (this.right?.id === t.identifier) this.right = null;
      }
    };
    on(canvas, 'touchstart', touchStart, { passive: false });
    on(canvas, 'touchmove', touchMove, { passive: false });
    on(canvas, 'touchend', touchEnd);
    on(canvas, 'touchcancel', touchEnd);
  }

  static stickVec(s) {
    let dx = s.x - s.ox, dy = s.y - s.oy;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) { dx = (dx / l) * STICK_R; dy = (dy / l) * STICK_R; }
    return { dx, dy, l: Math.min(l, STICK_R) };
  }

  // cam: {x, y, scale} - 화면 좌표 변환용
  read(me, cam) {
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    let aim = null, fire = false;
    if (this.left) {
      const v = Input.stickVec(this.left);
      if (v.l > 6) { mx = v.dx / STICK_R; my = v.dy / STICK_R; }
    }
    if (this.right) {
      const v = Input.stickVec(this.right);
      if (v.l > 8) aim = Math.atan2(v.dy, v.dx);
      fire = v.l > STICK_R * 0.35;
    } else if (this.mouse.seen && !this.isTouch) {
      const sx = (me.x - cam.x) * cam.scale, sy = (me.y - cam.y) * cam.scale;
      aim = Math.atan2(this.mouse.y - sy, this.mouse.x - sx);
      fire = this.mouse.down || k.has('Space');
    } else {
      fire = k.has('Space');
    }
    return { mx, my, aim, fire };
  }

  drawSticks(ctx) {
    if (!this.isTouch) return;
    const draw = (s, label, color) => {
      const ox = s ? s.ox : null, oy = s ? s.oy : null;
      if (!s) return;
      const v = Input.stickVec(s);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(ox + v.dx, oy + v.dy, 26, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    };
    draw(this.left, '이동', '#ffffff');
    draw(this.right, '발사', '#ff4d8d');
  }

  destroy() {
    for (const [t, type, fn, opts] of this.handlers) t.removeEventListener(type, fn, opts);
    this.handlers = [];
  }
}
