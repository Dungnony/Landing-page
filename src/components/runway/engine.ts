/**
 * Bộ chuyển động của vòng trưng bày "runway" (không phụ thuộc React).
 * - Desktop (≥750px): vòng 3D ("ring"), lò xo tới hạn K=95, mờ theo chiều sâu.
 * - Điện thoại: hàng chéo ("classic"), mỗi thẻ có lò xo riêng, thẻ phía sau theo sau chậm hơn.
 * React chỉ dựng DOM tĩnh; engine đặt transform/opacity/filter trực tiếp để không render lại mỗi khung hình.
 */
export type EngineCallbacks = {
  /** Sản phẩm đang đứng trước thay đổi (đã chuẩn hóa 0..n-1). */
  onIndex: (index: number) => void;
  /** Bấm vào thẻ đang đứng trước: mở xem nhanh. */
  onOpen: () => void;
  /** Lần đầu vòng trưng bày hiện trên màn hình. */
  onFirstVisible: () => void;
  /** Khách vừa kéo/vuốt/cuộn ngang: khởi động lại đồng hồ tự chạy. */
  onInteract: () => void;
};

export type Engine = {
  next: () => void;
  prev: () => void;
  go: (index: number) => void;
  frontFigure: () => HTMLElement | null;
  isBusy: () => boolean;
  destroy: () => void;
};

type Body = {
  el: HTMLElement;
  hit: HTMLButtonElement | null;
  a: number;
  w: number;
  // trạng thái hàng chéo
  x: number;
  v: number;
  g: number;
  goal: number;
  trip: boolean;
  from: number;
  init: boolean;
  blur: number;
};

const K = 95;
const C = 2 * Math.sqrt(K);
const START = 1.15;
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (v: number, m: number) => ((v % m) + m) % m;

export function createEngine(root: HTMLElement, n: number, N: number, cb: EngineCallbacks): Engine {
  const stage = root.querySelector<HTMLElement>('[data-rw-stage]')!;
  const cursor = root.querySelector<HTMLElement>('[data-rw-cursor]');
  const single = N <= 1;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const bodies: Body[] = [...stage.querySelectorAll<HTMLElement>('[data-rw-model]')].map((el) => ({
    el,
    hit: el.querySelector<HTMLButtonElement>('[data-rw-go]'),
    a: Number(el.dataset.body),
    w: 0,
    x: 0,
    v: 0,
    g: 0,
    goal: 0,
    trip: false,
    from: 0,
    init: false,
    blur: -1,
  }));

  let mode: 'ring' | 'classic' = 'ring';
  let W = 0;
  let H = 0;
  let unit = 120;
  const start = reduce ? 0 : START;
  let target = 0;
  let cur = -start;
  let vel = 0;
  let index = 0;
  let dragging = false;
  let visible = false;
  let firstSeen = false;
  let raf = 0;
  let last = 0;

  /* ---------- Kích thước ---------- */
  function measure() {
    const phone = window.innerWidth < 750;
    mode = phone ? 'classic' : 'ring';
    root.dataset.mode = mode;
    // Hai cột (sân khấu + bảng) chỉ từ 1024px: khung cao đúng phần màn hình còn lại dưới header.
    if (window.innerWidth >= 1024) {
      const header = document.querySelector<HTMLElement>('.site-header');
      const banner = document.querySelector<HTMLElement>('[data-env-banner]');
      const top = (header?.offsetHeight ?? 0) + (banner?.offsetHeight ?? 0);
      root.style.setProperty('--rw-frame-h', `${Math.max(600, window.innerHeight - top)}px`);
    } else {
      root.style.removeProperty('--rw-frame-h');
    }
    const r = stage.getBoundingClientRect();
    W = r.width;
    H = r.height;
    // Thẻ sản phẩm vuông + chú thích 56px bên dưới.
    const cap = 56;
    const fig =
      mode === 'ring'
        ? clamp(Math.round(Math.min((H - 34 - 12) / 1.08 - cap, W * (single ? 0.5 : 0.42))), 160, 500)
        : clamp(Math.round(Math.min(H - 22 - 12 - cap, W * (single ? 0.8 : 0.6))), 150, 380);
    stage.style.setProperty('--rw-fig', `${fig}px`);
    root.style.setProperty('--rw-fs', mode === 'ring' ? '1.08' : '1');
    unit = mode === 'ring' ? Math.max(120, W * 0.3) : Math.max(90, W * 0.32 * 1.6);
    for (const b of bodies) {
      b.w = b.el.offsetWidth;
      if (!b.init) {
        b.init = true;
        b.goal = mod(b.a - target, N);
        b.x = b.g = b.goal + start;
      }
    }
    renderAll();
  }

  /* ---------- Đặt vị trí ---------- */
  function put(b: Body, x: number, bottom: number, scale: number, opacity: number, blur: number, z: number) {
    const half = (b.w * scale) / 2;
    if (x + half < -4 || x - half > W + 4) opacity = 0;
    const s = b.el.style;
    s.transform = `translate3d(${x.toFixed(2)}px, ${(-bottom).toFixed(2)}px, 0) translateX(-50%) scale(${scale.toFixed(4)})`;
    s.opacity = opacity.toFixed(3);
    s.zIndex = String(z);
    s.visibility = opacity < 0.01 ? 'hidden' : 'visible';
    s.pointerEvents = opacity < 0.5 ? 'none' : '';
    const bl = Math.round(blur * 10) / 10;
    if (bl !== b.blur) {
      b.blur = bl;
      s.filter = bl <= 0.05 ? '' : `blur(${bl}px)`;
    }
  }

  function renderRing() {
    const cx = W * 0.5;
    const R = W * (N >= 12 ? 0.62 : 0.55);
    const P = W * 1.65;
    const floor = H - 34;
    const horizon = H * 0.36;
    const step = TAU / N;
    const fs = 1.08;
    for (const b of bodies) {
      let phi = mod((b.a - cur) * step, TAU);
      if (phi > Math.PI) phi -= TAU;
      const z = R * (1 - Math.cos(phi));
      const persp = P / (P + z);
      const sl = Math.abs(phi) / step;
      const scale = persp * (1 + (fs - 1) * clamp(1 - sl, 0, 1));
      const x = cx + R * Math.sin(phi) * persp;
      const feet = horizon + (floor - horizon) * persp;
      const blur = sl <= 1 ? 1.8 * sl : Math.min(1.8 + (sl - 1) * 2, 6.5);
      const opacity = clamp((Math.cos(phi) + 0.55) / 0.3, 0, 1);
      put(b, x, H - feet, scale, opacity, blur, Math.round(scale * 1000));
    }
  }

  const CL = { ax: 0.3, ay: 22, sx: 0.32, sy: 22, sr: 0.76, ex: 0.55, d: 4 };
  function renderClassic() {
    for (const b of bodies) {
      let k = b.x;
      let e = -1;
      if (b.trip) {
        const span = Math.abs(b.goal - b.from) || 1;
        const u = clamp(Math.abs(b.x - b.from) / span, 0, 1);
        if (b.goal > b.from) {
          if (u < 0.5) e = 2 * u * 1.4;
          else k = b.goal + 2 * (1 - u);
        } else if (u < 0.5) k = b.from + 2 * u;
        else e = 2 * (1 - u) * 1.4;
      } else if (k < 0) e = Math.min(-k, 1.4);
      if (e >= 0) {
        put(b, W * (CL.ax - CL.ex * e), CL.ay - 22 * e, 1 + 0.14 * e, Math.max(0, 1 - 1.05 * e), 4 * Math.min(e, 1), 1100);
      } else {
        const op = k <= CL.d - 1 ? 1 - 0.13 * k : Math.max(0, 0.61 * (CL.d - k));
        put(b, W * (CL.ax + CL.sx * k), CL.ay + CL.sy * k, Math.pow(CL.sr, k), op, Math.min(0.9 * k, 3.2), 1000 - Math.round(10 * k));
      }
    }
  }

  function renderAll() {
    if (!W) return;
    if (single) {
      for (const b of bodies) put(b, W * 0.5, mode === 'ring' ? 34 : 22, 1, 1, 0, 1000);
      return;
    }
    if (mode === 'ring') renderRing();
    else renderClassic();
  }

  /* ---------- Vòng lặp khung hình ---------- */
  function stepRing(dt: number): boolean {
    if (reduce && !dragging) {
      cur = target;
      vel = 0;
      return true;
    }
    const h = dt / 3;
    for (let i = 0; i < 3; i++) {
      const acc = -K * (cur - target) - C * vel;
      vel += acc * h;
      cur += vel * h;
    }
    if (Math.abs(cur - target) <= 0.0005 && Math.abs(vel) <= 0.0005) {
      cur = target;
      vel = 0;
      return true;
    }
    return false;
  }

  function stepClassic(dt: number): boolean {
    let settled = true;
    for (const b of bodies) {
      const goal = mod(b.a - target, N);
      if (!b.init) {
        b.init = true;
        b.goal = goal;
        b.x = b.g = goal + start;
      }
      if (Math.abs(goal - b.goal) > N / 2) {
        b.trip = true;
        b.from = b.x;
      }
      b.goal = goal;
      if (reduce && !dragging) {
        b.x = b.g = goal;
        b.v = 0;
        b.trip = false;
        continue;
      }
      const tau = dragging ? 0.016 : b.trip ? 0.1 : 0.03 + 0.04 * Math.min(goal, 4);
      b.g += (goal - b.g) * (1 - Math.exp(-dt / tau));
      const h = dt / 3;
      for (let i = 0; i < 3; i++) {
        const acc = -K * (b.x - b.g) - C * b.v;
        b.v += acc * h;
        b.x += b.v * h;
      }
      if (b.trip && Math.abs(b.x - goal) < 0.02) b.trip = false;
      if (Math.abs(b.x - goal) < 0.0006 && Math.abs(b.v) < 0.0006 && Math.abs(b.g - goal) < 0.0006) {
        b.x = b.g = goal;
        b.v = 0;
        b.trip = false;
      } else settled = false;
    }
    return settled;
  }

  function frame(t: number) {
    raf = 0;
    const dt = last ? Math.min(0.034, (t - last) / 1000) : 1 / 60;
    last = t;
    const settled = mode === 'ring' ? stepRing(dt) : stepClassic(dt);
    renderAll();
    if (!settled || dragging) kick(false);
    else last = 0;
  }

  function kick(reset = true) {
    if (raf || !visible || document.hidden) return;
    if (reset) last = 0;
    raf = requestAnimationFrame(frame);
  }

  /* ---------- Điều hướng ---------- */
  function rankOf(b: Body): number {
    let k = mod(b.a - Math.round(target), N);
    if (k >= N / 2) k -= N;
    return k;
  }

  function updateAccess() {
    for (const b of bodies) {
      const k = rankOf(b);
      const on = k === 0 || Math.abs(k) <= (mode === 'ring' ? 2 : 3);
      // Mỗi sản phẩm chỉ có một thẻ nhận focus (bản sao không nhận).
      const reachable = on && b.a < n;
      if (b.hit) b.hit.tabIndex = reachable ? 0 : -1;
      if (reachable) b.el.removeAttribute('aria-hidden');
      else b.el.setAttribute('aria-hidden', 'true');
    }
  }

  function moveTo(T: number) {
    target = T;
    const i = mod(T, n);
    updateAccess();
    if (i !== index) {
      index = i;
      cb.onIndex(i);
    }
    kick();
  }

  const next = () => moveTo(Math.round(target) + 1);
  const prev = () => moveTo(Math.round(target) - 1);
  function go(i: number) {
    let d = mod(i - index, n);
    if (d > n / 2) d -= n;
    moveTo(Math.round(target) + d);
  }

  /* ---------- Kéo / vuốt ---------- */
  let down: { x: number; y: number; t: number; id: number; samples: { x: number; time: number }[]; type: string } | null = null;
  let suppressUntil = 0;

  function onDown(e: PointerEvent) {
    if (single || (e.pointerType === 'mouse' && e.button !== 0)) return;
    down = { x: e.clientX, y: e.clientY, t: target, id: e.pointerId, samples: [{ x: e.clientX, time: e.timeStamp }], type: e.pointerType };
  }
  function setDragging(v: boolean) {
    if (dragging === v) return;
    dragging = v;
    root.classList.toggle('is-dragging', v);
    cb.onInteract();
  }
  function onMove(e: PointerEvent) {
    if (fine && e.pointerType === 'mouse') moveCursor(e);
    if (!down || e.pointerId !== down.id) return;
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) return onUp(e);
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (!dragging) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        down = null;
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) {
        setDragging(true);
        try {
          stage.setPointerCapture(e.pointerId);
        } catch {
          /* bỏ qua */
        }
      } else return;
    }
    down.samples.push({ x: e.clientX, time: e.timeStamp });
    if (down.samples.length > 6) down.samples.shift();
    target = down.t - dx / unit;
    kick();
  }
  function onUp(e: PointerEvent) {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    if (!dragging) return;
    setDragging(false);
    suppressUntil = performance.now() + 60;
    const dx = e.clientX - d.x;
    const first = d.samples[0]!;
    const lastS = d.samples[d.samples.length - 1]!;
    const vx = lastS.time > first.time ? (lastS.x - first.x) / (lastS.time - first.time) : 0;
    const from = Math.round(d.t);
    if (mode === 'classic') {
      if (Math.abs(dx) > 30 || Math.abs(vx) > 0.3) moveTo(from - (dx > 0 ? 1 : -1));
      else moveTo(from);
      return;
    }
    let i = Math.round(target - (vx * 160) / unit);
    if (i === from && Math.abs(vx) > 0.3) i = from - Math.sign(vx);
    moveTo(clamp(i, from - 2, from + 2));
  }
  function onClickCapture(e: MouseEvent) {
    if (performance.now() < suppressUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function onClick(e: MouseEvent) {
    const hit = (e.target as Element).closest<HTMLElement>('[data-rw-go]');
    if (!hit) return;
    const b = bodies.find((x) => x.hit === hit);
    if (!b) return;
    const k = rankOf(b);
    if (k === 0) cb.onOpen();
    else moveTo(Math.round(target) + k);
  }

  /* ---------- Trackpad, bàn phím ---------- */
  let wheelAcc = 0;
  let wheelLock = 0;
  function onWheel(e: WheelEvent) {
    if (single || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (performance.now() < wheelLock) return;
    wheelAcc += e.deltaX;
    if (Math.abs(wheelAcc) > 45) {
      if (wheelAcc > 0) next();
      else prev();
      wheelAcc = 0;
      wheelLock = performance.now() + 520;
      cb.onInteract();
    }
  }
  function onKey(e: KeyboardEvent) {
    if (single || e.target !== stage) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      prev();
    }
  }

  /* ---------- Con trỏ "Kéo / Xem" ---------- */
  let cx = 0;
  let cy = 0;
  let tx = 0;
  let ty = 0;
  let cRaf = 0;
  let cOn = false;
  function cursorFrame() {
    cRaf = 0;
    const f = reduce ? 1 : 0.18;
    cx += (tx - cx) * f;
    cy += (ty - cy) * f;
    if (cursor) cursor.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    if (Math.abs(tx - cx) > 0.2 || Math.abs(ty - cy) > 0.2) cRaf = requestAnimationFrame(cursorFrame);
  }
  function moveCursor(e: PointerEvent) {
    if (!cursor) return;
    const r = stage.getBoundingClientRect();
    tx = e.clientX - r.left;
    ty = e.clientY - r.top;
    if (!cOn) {
      cOn = true;
      cx = tx;
      cy = ty;
      cursor.classList.add('is-on');
    }
    const hit = (e.target as Element).closest?.('[data-rw-go]');
    const b = hit ? bodies.find((x) => x.hit === hit) : null;
    const front = !!b && rankOf(b) === 0;
    cursor.classList.toggle('is-view', front && !dragging);
    cursor.classList.toggle('is-link', !!b && !front && !dragging);
    if (!cRaf) cRaf = requestAnimationFrame(cursorFrame);
  }
  function onLeave() {
    cOn = false;
    cursor?.classList.remove('is-on', 'is-view', 'is-link');
  }
  if (fine) root.classList.add('rw--cursor');
  else cursor?.remove();

  /* ---------- Hiển thị / kích thước ---------- */
  const io = new IntersectionObserver(
    ([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible) {
        if (!firstSeen) {
          firstSeen = true;
          cb.onFirstVisible();
        }
        kick();
      }
    },
    { threshold: 0 },
  );
  io.observe(root);
  const onVis = () => {
    if (!document.hidden) kick();
  };
  let resizeTimer = 0;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      measure();
      kick();
    }, 120);
  };
  const ro = new ResizeObserver(() => {
    const r = stage.getBoundingClientRect();
    if (Math.abs(r.width - W) > 1 || Math.abs(r.height - H) > 1) onResize();
  });
  ro.observe(stage);

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('pointerleave', onLeave);
  stage.addEventListener('click', onClickCapture, true);
  stage.addEventListener('click', onClick);
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('resize', onResize);

  measure();
  updateAccess();

  return {
    next,
    prev,
    go,
    frontFigure: () => bodies.find((b) => rankOf(b) === 0)?.el.querySelector<HTMLElement>('.rw__figure') ?? null,
    isBusy: () => dragging || !visible || document.hidden,
    destroy() {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(cRaf);
      window.clearTimeout(resizeTimer);
      io.disconnect();
      ro.disconnect();
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('click', onClickCapture, true);
      stage.removeEventListener('click', onClick);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
    },
  };
}
