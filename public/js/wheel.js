// Ruleta de platos: cada plato es un círculo plano. Al avanzar, el anterior retrocede y gira,
// y el siguiente se agranda (zoom) hasta quedar al frente. Sin deformaciones ni WebGL.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const POS = [0, 1.76, 2.9, 3.75, 4.42, 4.97];          // distancia al centro (en radios) de cada posición
const offset = (a) => { const i = Math.floor(a); if (i >= POS.length - 1) return POS[POS.length - 1] + (a - (POS.length - 1)) * 0.45; return POS[i] + (POS[i + 1] - POS[i]) * (a - i); };
const hueOf = (id) => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

export function createWheel(container, platos, { onChange, onOpen }) {
  const N = platos.length;
  const items = platos.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wheel-item'; b.tabIndex = i === 0 ? 0 : -1;
    const h = hueOf(p.id);
    b.style.background = `linear-gradient(135deg,hsl(${h} 55% 78%),hsl(${(h + 40) % 360} 60% 60%))`;
    b.setAttribute('aria-label', `${p.nombre}, ${p.categoria}, $${Number(p.precio).toFixed(2)}. Plato ${i + 1} de ${N}${p.disponible === false ? ', agotado' : ''}`);
    b.innerHTML = '<span class="ph"></span><img alt="" decoding="async" draggable="false">';
    b.querySelector('.ph').textContent = p.nombre;
    const img = b.querySelector('img');
    img.onload = () => { img.classList.add('ok'); b.querySelector('.ph')?.remove(); };
    img.onerror = () => img.remove();
    img.src = p.imagen;
    container.appendChild(b);
    return { p, b, i };
  });

  let D = 400, idx = 0, pos = 0, appear = 0, dragging = false, visible = true, disposed = false, raf = 0, last = performance.now();

  function size() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    D = clamp(Math.min(w * 0.74, h * 0.76), 170, 540);
    container.style.setProperty('--d', D + 'px');
    request();
  }

  function layout() {
    const r = D / 2;
    items.forEach(({ b, i }) => {
      const m = i - pos, a = Math.abs(m), sgn = m < 0 ? -1 : 1;
      const s = (1 / (1 + 0.72 * a)) * (0.92 + 0.08 * appear);                 // zoom: lo cercano crece, lo lejano se aleja
      const x = sgn * offset(a) * r;
      const y = r * 0.07 * Math.pow(Math.min(a, 3), 1.5);                       // retrocede un poco hacia abajo
      const rot = reduced() ? 0 : m * 45;                                       // gira como una rueda al avanzar
      const op = (a <= 1.2 ? 1 : clamp(1 - (a - 1.2) / 2.2, 0, 1)) * appear;
      b.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${s.toFixed(4)})`;
      b.style.opacity = op.toFixed(3);
      b.style.zIndex = String(100 - Math.round(a * 10));
      b.style.pointerEvents = op < 0.05 ? 'none' : 'auto';
    });
  }

  let shown = 0;
  function frame(now) {
    raf = 0; if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    appear = reduced() ? 1 : Math.min(1, appear + dt / 0.6);
    if (!dragging) pos = reduced() ? idx : pos + (idx - pos) * (1 - Math.exp(-9 * dt));
    if (Math.abs(idx - pos) < 0.0008) pos = idx;
    const cur = clamp(Math.round(pos), 0, N - 1);
    if (cur !== shown) { shown = cur; items.forEach((it) => { it.b.tabIndex = it.i === cur ? 0 : -1; it.b.setAttribute('aria-current', it.i === cur ? 'true' : 'false'); }); onChange?.(cur); }
    layout();
    if (dragging || appear < 1 || pos !== idx) request();
  }
  function request() { if (!raf && visible && !document.hidden && !disposed) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  /* ---------- navegación ---------- */
  const select = (i) => { idx = clamp(i, 0, N - 1); request(); };
  const go = (d) => select(Math.round(dragging ? pos : idx) + d);
  const focusCur = () => items[idx]?.b.focus({ preventScroll: true });

  container.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown') go(1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp') go(-1);
    else if (k === 'Home') select(0);
    else if (k === 'End') select(N - 1);
    else return;
    e.preventDefault(); focusCur();
  });

  let acc = 0, lastW = 0, lastStep = 0;
  const onWheel = (e) => {
    if (e.ctrlKey) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 0.3) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastW > 150) acc = 0;
    acc *= Math.exp(-(now - lastW) / 550); lastW = now;
    const c = clamp(d, -24, 24);
    acc = Math.sign(acc) === Math.sign(c) ? acc + c : c;
    if (Math.abs(acc) >= 24 && now - lastStep > 200) { go(acc > 0 ? 1 : -1); lastStep = now; acc = 0; }
  };
  container.addEventListener('wheel', onWheel, { passive: false });

  let drag = null, suppress = false;
  const onDown = (e) => { drag = { id: e.pointerId, x: e.clientX, p0: pos, moved: false, lx: e.clientX, lt: performance.now(), vx: 0 }; };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved) { if (Math.abs(dx) < 6) return; drag.moved = true; dragging = true; container.setPointerCapture?.(e.pointerId); container.classList.add('dragging'); }
    const now = performance.now(); if (now > drag.lt) drag.vx = (e.clientX - drag.lx) / (now - drag.lt);
    drag.lx = e.clientX; drag.lt = now;
    pos = clamp(drag.p0 - dx / (D * 0.88), 0, N - 1); request();
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; container.classList.remove('dragging');
    if (!d.moved) return;
    dragging = false; suppress = true; setTimeout(() => (suppress = false), 0);
    idx = clamp(Math.round(pos - (d.vx * 160) / (D * 0.88)), 0, N - 1); request();   // suelta y se acomoda (con inercia)
  };
  container.addEventListener('pointerdown', onDown); container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerup', onUp); container.addEventListener('pointercancel', onUp);

  items.forEach(({ b, i }) => b.addEventListener('click', () => {
    if (suppress) return;
    if (i === idx) onOpen?.(i); else { select(i); }
  }));

  const ro = new ResizeObserver(size); ro.observe(container);
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) request(); }, { threshold: 0 }); io.observe(container);
  const onVis = () => { if (!document.hidden) request(); }; document.addEventListener('visibilitychange', onVis);
  size(); items[0].b.setAttribute('aria-current', 'true'); request();

  return {
    go, select, index: () => idx,
    setAvailability(map) { items.forEach(({ b, p }) => b.classList.toggle('soldout', map[p.id] === false)); },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis); container.removeEventListener('wheel', onWheel);
      container.removeEventListener('pointerdown', onDown); container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp); container.removeEventListener('pointercancel', onUp);
      items.forEach(({ b }) => b.remove());
    }
  };
}
