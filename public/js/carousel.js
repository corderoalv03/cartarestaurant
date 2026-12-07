// Cinta curva de platos: todas las cartas viven sobre la MISMA superficie en el espacio del mundo.
// Solo cambia su posición horizontal; la curvatura es estática (sin rebotes ni deformación por velocidad).
import * as THREE from 'three';

const ARROW_R = 0.06;
const FOV = 53.4, CAM_Z = 41.18, GAP_PX = 20, RADIUS_PX = 20;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (v, t) => { const h = t / 2; return ((((v + h) % t) + t) % t) - h; }; // → [-t/2, t/2)

/* ---------- Superficie (idéntica en el shader y en JS para alinear las zonas de toque) ---------- */
const VERT = /* glsl */ `
uniform float uHalfW; uniform float uFlip; uniform float uW;
varying vec2 vUv; varying vec3 vN; varying float vDepth;
const float PI = 3.14159265358979;
float surfZ(float x) {                                    // profundidad de la superficie en x (sin inclinación)
  float q = (x / uHalfW) * 1.15 - 0.2;
  float sh = sin(PI * q) * exp(-q * q);
  float s = clamp(x / uHalfW, -1.0, 1.0);
  return -uHalfW * 0.2 * sh - 0.12 * uHalfW * s * (1.5 - 0.5 * s * s);
}
void main() {
  vUv = uv;
  float cx = modelMatrix[3].x;
  float x = cx + position.x * max(abs(cos(uFlip * PI)), 0.0001);   // giro: el plato se comprime y muestra el reverso
  float y = position.y;
  float q = (x / uHalfW) * 1.15 - 0.2;
  float g = exp(-q * q);
  float sh = sin(PI * q) * g;
  float D = uHalfW * 0.2;
  float dsh = (PI * cos(PI * q) - 2.0 * q * sin(PI * q)) * g;
  float ang = -0.16 * dsh / PI;
  float y2 = y * cos(ang);
  float z2 = y * sin(ang) - D * sh;
  float s = clamp(x / uHalfW, -1.0, 1.0);
  z2 += -0.12 * uHalfW * s * (1.5 - 0.5 * s * s);
  float dz = -D * dsh * (1.15 / uHalfW);
  if (abs(x / uHalfW) < 1.0) dz += -0.12 * (1.5 - 1.5 * s * s);
  vec3 nCurved = normalize(vec3(-dz, 0.0, 1.0));
  // La carta del centro se ve PLANA y de frente; la curva aparece a medida que se aleja del centro
  float curve = smoothstep(0.12, 1.05, abs(cx) / uW);
  vec3 P = mix(vec3(x, y, surfZ(cx)), vec3(x, y2, z2), curve);
  vN = normalize(mix(vec3(0.0, 0.0, 1.0), nCurved, curve));
  vDepth = -P.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap; uniform sampler2D uBack;
uniform vec2 uSize; uniform float uRadius, uFlip, uOpacity, uSold, uHalfW;
uniform vec3 uBg;
varying vec2 vUv; varying vec3 vN; varying float vDepth;
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  vec2 b = uSize * 0.5 - vec2(uRadius);
  float d = length(max(abs(p) - b, 0.0)) - uRadius;
  float a = 1.0 - smoothstep(-0.75, 0.75, d);
  if (a < 0.01) discard;
  vec3 c = (uFlip > 0.5) ? texture2D(uBack, vUv).rgb : texture2D(uMap, vUv).rgb;
  float gray = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(gray) * 0.8 + 0.12, uSold * 0.85);
  float edge = 1.0 - smoothstep(0.0, 1.6, -d);
  if (uFlip > 0.5) c = mix(c, vec3(0.14, 0.2, 0.17), edge * 0.18);   // contorno fino al mostrar ingredientes
  vec3 L = normalize(vec3(-0.4, 0.5, 1.0));
  c *= 0.94 + 0.12 * max(dot(vN, L), 0.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  c += pow(max(dot(vN, H), 0.0), 48.0) * 0.35 * 0.18;
  c = mix(c, uBg, clamp(vDepth / (uHalfW * 0.5), 0.0, 1.0) * 0.42);   // lo lejano se funde con el fondo
  gl_FragColor = vec4(c, a * uOpacity);
  #include <colorspace_fragment>
}`;

/* ---------- Imágenes y texturas pintadas (el texto y la flecha se deforman con la foto) ---------- */
function loadImage(src) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => res(im));
    im.onerror = () => res(null);
    im.src = src;
  });
}
function rr(x, x0, y0, w, h, r) {
  x.beginPath(); x.moveTo(x0 + r, y0);
  x.arcTo(x0 + w, y0, x0 + w, y0 + h, r); x.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
  x.arcTo(x0, y0 + h, x0, y0, r); x.arcTo(x0, y0, x0 + w, y0, r); x.closePath();
}
function wrapText(x, text, cx, y, maxW, lh) {
  let line = '';
  for (const w of text.split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (x.measureText(t).width > maxW && line) { x.fillText(line, cx, y); line = w; y += lh; } else line = t;
  }
  x.fillText(line, cx, y);
  return y;
}
const canvasOf = (W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
function toTexture(c, renderer) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
const hueOf = (id) => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

function frontCanvas(p, img, W, H) {
  const c = canvasOf(W, H), x = c.getContext('2d');
  if (img) {
    x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, W, H);
    const r = Math.max(W / img.width, H / img.height), dw = img.width * r, dh = img.height * r; // cover, sin deformar
    x.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    const h = hueOf(p.id), g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, `hsl(${h} 55% 80%)`); g.addColorStop(1, `hsl(${(h + 40) % 360} 60% 62%)`);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  const g2 = x.createLinearGradient(0, H * 0.56, 0, H);
  g2.addColorStop(0, 'rgba(10,18,15,0)'); g2.addColorStop(1, 'rgba(10,18,15,.74)');
  x.fillStyle = g2; x.fillRect(0, H * 0.56, W, H * 0.44);
  const pad = H * 0.055; x.textAlign = 'left'; x.fillStyle = '#fff';
  let fs = H * 0.066; const maxW = W - pad * 2 - H * 0.12;
  do { x.font = `700 ${fs}px "Bricolage Grotesque", sans-serif`; fs -= 2; } while (x.measureText(p.nombre).width > maxW && fs > H * 0.035);
  x.fillText(p.nombre, pad, H - pad - H * 0.058);
  x.font = `500 ${H * 0.034}px "DM Sans", sans-serif`; x.fillStyle = 'rgba(255,255,255,.88)';
  x.fillText(`${p.categoria} · $${Number(p.precio).toFixed(2)}`, pad, H - pad);
  // flecha de la esquina
  const ar = H * ARROW_R, ax = W - pad - ar, ay = pad + ar;
  x.fillStyle = 'rgba(255,255,255,.94)'; x.beginPath(); x.arc(ax, ay, ar, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#13211c'; x.lineWidth = ar * 0.16; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(ax - ar * 0.3, ay + ar * 0.3); x.lineTo(ax + ar * 0.3, ay - ar * 0.3);
  x.moveTo(ax - ar * 0.02, ay - ar * 0.3); x.lineTo(ax + ar * 0.3, ay - ar * 0.3); x.lineTo(ax + ar * 0.3, ay + ar * 0.02); x.stroke();
  return c;
}

function backCanvas(p, W, H) {
  const c = canvasOf(W, H), x = c.getContext('2d'), u = (H / 640) * 1.3, cx = W / 2;
  x.fillStyle = '#f1eee5'; x.fillRect(0, 0, W, H);
  x.textAlign = 'center';
  x.fillStyle = '#0f7b63'; x.font = `700 ${22 * u}px "DM Sans", sans-serif`; x.fillText(p.categoria, cx, 88 * u);
  x.fillStyle = '#13211c'; x.font = `700 ${46 * u}px "Bricolage Grotesque", sans-serif`;
  const ey = wrapText(x, p.nombre, cx, 150 * u, Math.min(W * 0.82, 560 * u), 52 * u);
  x.fillStyle = '#6b7a73'; x.font = `500 ${20 * u}px "DM Sans", sans-serif`; x.fillText('Ingredientes', cx, ey + 50 * u);
  x.font = `500 ${23 * u}px "DM Sans", sans-serif`;
  const padX = 16 * u, h = 40 * u, gap = 8 * u, maxW = Math.min(W - 80 * u, 640 * u), rows = []; let row = [], rw = 0;
  for (const ing of p.ingredientes) {
    const cw = x.measureText(ing.nombre).width + padX * 2, need = (row.length ? gap : 0) + cw;
    if (row.length && rw + need > maxW) { rows.push({ row, rw }); row = []; rw = 0; }
    rw += (row.length ? gap : 0) + cw; row.push({ n: ing.nombre, cw });
  }
  if (row.length) rows.push({ row, rw });
  let y = ey + 76 * u;
  for (const { row: r0, rw: w0 } of rows) {
    let px = cx - w0 / 2;
    for (const { n, cw } of r0) {
      x.fillStyle = '#dcefe8'; rr(x, px, y, cw, h, h / 2); x.fill();
      x.fillStyle = '#0a5d4a'; x.fillText(n, px + cw / 2, y + h * 0.68); px += cw + gap;
    }
    y += h + gap;
  }
  x.fillStyle = '#8a968f'; x.font = `500 ${19 * u}px "DM Sans", sans-serif`; x.fillText('Toca para ver detalles', cx, H - 30 * u);
  return c;
}

/* ---------- Componente ---------- */
export async function createCarousel(container, platos, { onChange, onDetail, onFlip, onFallback }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { onFallback?.(); return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  container.appendChild(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFallback?.(); });

  try { await Promise.all([document.fonts.load('700 40px "Bricolage Grotesque"'), document.fonts.load('500 24px "DM Sans"'), document.fonts.ready]); } catch {}
  const imgs = await Promise.all(platos.map((p) => loadImage(p.imagen)));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 2000);
  camera.position.set(0, 0, CAM_Z);
  const ribbon = new THREE.Group(); scene.add(ribbon);
  const U = { halfW: { value: 1 }, bg: { value: new THREE.Color('#f5f7f4') } };

  // Una carta por plato (el ancho sale de la proporción de su foto)
  const cards = platos.map((p, i) => {
    const img = imgs[i], aspect = img ? img.width / img.height : 1;
    const H = 900, W = clamp(Math.round(H * aspect), 700, 1600), Hb = 640, Wb = Math.round(Hb * aspect);
    const tf = toTexture(frontCanvas(p, img, W, H), renderer), tb = toTexture(backCanvas(p, Math.max(Wb, 420), Hb), renderer);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true,
      uniforms: {
        uMap: { value: tf }, uBack: { value: tb }, uSize: { value: new THREE.Vector2(1, 1) }, uRadius: { value: RADIUS_PX },
        uFlip: { value: 0 }, uOpacity: { value: 0 }, uSold: { value: 0 }, uW: { value: 1 }, uHalfW: U.halfW, uBg: U.bg
      }
    });
    const padF = 0.055, arrow = { fx: (W - H * padF - H * ARROW_R) / W, fy: padF + ARROW_R, r: ARROW_R };
    return { p, aspect, arrow, tf, tb, mat, geo: null, w: 1, h: 1, center: 0, meshes: [], flip: 0, flipTarget: 0 };
  });
  const N = cards.length;

  /* ---------- Estado ---------- */
  let cw = 1, ch = 1, halfW = 1, halfH = 1, wupp = 1, total = 1, K = 1;
  let cur = 0, target = 0, sel = 0, appear = 0, running = true, visible = true, disposed = false, raf = 0, last = performance.now();

  const hits = cards.map((c, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rib-hit'; b.tabIndex = i === 0 ? 0 : -1;
    b.setAttribute('aria-label', `${c.p.nombre}, ${c.p.categoria}, $${Number(c.p.precio).toFixed(2)}. Plato ${i + 1} de ${N}${c.p.disponible === false ? ', agotado' : ''}`);
    b.addEventListener('click', (e) => { if (e.detail === 0) onDetail?.(i); }); // Enter/Espacio nativo; el ratón lo maneja el puntero
    container.appendChild(b); return b;
  });

  function layout() {
    cw = container.clientWidth || 1; ch = container.clientHeight || 1;
    renderer.setSize(cw, ch, false);
    camera.aspect = cw / ch; camera.updateProjectionMatrix();
    halfH = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * CAM_Z; halfW = halfH * camera.aspect; U.halfW.value = halfW;
    wupp = (2 * halfW) / cw;
    const keep = cards[sel]?.center ?? 0, keepIdx = sel;
    const baseH = 0.52 * 2 * halfH, gap = GAP_PX * wupp, cap = 0.88 * 2 * halfW;
    let acc = 0;
    cards.forEach((c) => {
      let w = baseH * c.aspect, h = baseH;
      if (w > cap) { h = (h * cap) / w; w = cap; }
      c.w = w; c.h = h; c.center = acc + w / 2; acc += w + gap;
      c.geo?.dispose(); c.geo = new THREE.PlaneGeometry(w, h, 64, 40);
      c.mat.uniforms.uSize.value.set(w / wupp, h / wupp); c.mat.uniforms.uW.value = w;
    });
    total = acc;
    const maxW = Math.max(...cards.map((c) => c.w));
    K = Math.max(1, Math.ceil((halfW + maxW) / total));
    cards.forEach((c) => {
      c.meshes.forEach((m) => ribbon.remove(m)); c.meshes = [];
      for (let k = -K; k <= K; k++) { const m = new THREE.Mesh(c.geo, c.mat); m.userData = { k }; m.frustumCulled = false; ribbon.add(m); c.meshes.push(m); }
    });
    cur = target = cards[keepIdx].center; // misma selección tras redimensionar
    requestDraw();
  }

  const relOf = (c) => wrap(c.center - cur, total);

  /* ---------- Geometría de la superficie en JS (para zonas de toque alineadas) ---------- */
  const surfZ = (x) => {
    const q = (x / halfW) * 1.15 - 0.2, sh = Math.sin(Math.PI * q) * Math.exp(-q * q), t = clamp(x / halfW, -1, 1);
    return -halfW * 0.2 * sh - 0.12 * halfW * t * (1.5 - 0.5 * t * t);
  };
  const curveAmt = (cx, w) => { const t = clamp((Math.abs(cx) / w - 0.12) / (1.05 - 0.12), 0, 1); return t * t * (3 - 2 * t); };
  function deform(x, y, cx, w) {
    const q = (x / halfW) * 1.15 - 0.2, g = Math.exp(-q * q), sh = Math.sin(Math.PI * q) * g, D = halfW * 0.2;
    const dsh = (Math.PI * Math.cos(Math.PI * q) - 2 * q * Math.sin(Math.PI * q)) * g, ang = (-0.16 * dsh) / Math.PI;
    let z = y * Math.sin(ang) - D * sh; const t = clamp(x / halfW, -1, 1);
    z += -0.12 * halfW * t * (1.5 - 0.5 * t * t);
    const k = curveAmt(cx, w), zf = surfZ(cx);
    return [x, y + (y * Math.cos(ang) - y) * k, zf + (z - zf) * k];
  }
  const v3 = new THREE.Vector3();
  function projectRect(c, xc) {
    const sx = Math.max(Math.abs(Math.cos(c.flip * Math.PI)), 0.05);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const pts = [];
    for (let t = 0; t <= 8; t++) {
      const u = (t / 8 - 0.5);
      pts.push([u * c.w, c.h / 2], [u * c.w, -c.h / 2], [-c.w / 2, u * c.h], [c.w / 2, u * c.h]);
    }
    for (const [lx, ly] of pts) {
      const [x, y, z] = deform(xc + lx * sx, ly, xc, c.w); v3.set(x, y, z).project(camera);
      const px = ((v3.x + 1) / 2) * cw, py = ((1 - v3.y) / 2) * ch;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    return { x0, y0, x1, y1 };
  }

  /* ---------- Bucle ---------- */
  function frame(now) {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const rd = reduced();
    cur = rd ? target : cur + (target - cur) * (1 - Math.exp(-7 * dt));
    if (Math.abs(target - cur) < 1e-4) cur = target;
    appear = rd ? 1 : Math.min(1, appear + dt / 0.7);

    // selección = la carta más cercana al centro
    let best = 0, bestD = 1e9;
    const order = cards.map((c, i) => { const d = Math.abs(relOf(c)); if (d < bestD) { bestD = d; best = i; } return { i, d }; }).sort((a, b) => a.d - b.d);
    if (best !== sel) {
      cards[sel].flipTarget = 0; sel = best;
      hits.forEach((b, i) => (b.tabIndex = i === sel ? 0 : -1));
      onFlip?.(false); onChange?.(sel);
    }

    let animating = Math.abs(target - cur) > 1e-4 || appear < 1;
    order.forEach(({ i }, rank) => {
      const c = cards[i], rel = relOf(c);
      c.flip = rd ? c.flipTarget : c.flip + (c.flipTarget - c.flip) * (1 - Math.exp(-dt * 9));
      if (Math.abs(c.flipTarget - c.flip) < 1e-3) c.flip = c.flipTarget; else animating = true;
      c.mat.uniforms.uFlip.value = c.flip;
      c.mat.uniforms.uOpacity.value = rd ? 1 : clamp(appear * 1.6 - rank * 0.1, 0, 1);
      c.meshes.forEach((m) => {
        const x = rel + m.userData.k * total;
        m.position.x = x; m.visible = Math.abs(x) - c.w / 2 < halfW * 1.2;
      });
    });
    renderer.render(scene, camera);
    placeHits();
    if (animating) requestDraw();
  }
  function requestDraw() { if (!raf && running && visible && !document.hidden && !disposed) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  function placeHits() {
    cards.forEach((c, i) => {
      const r = projectRect(c, relOf(c)), b = hits[i];
      b.style.transform = `translate(${r.x0}px,${r.y0}px)`; b.style.width = `${Math.max(0, r.x1 - r.x0)}px`; b.style.height = `${Math.max(0, r.y1 - r.y0)}px`;
      b.style.visibility = r.x1 < -50 || r.x0 > cw + 50 ? 'hidden' : 'visible';
    });
  }

  /* ---------- Navegación ---------- */
  const centerOn = (j) => { const c = cards[((j % N) + N) % N]; target = cur + relOf(c); requestDraw(); }; // camino más corto
  const idxAtTarget = () => { let bi = 0, bd = 1e9; cards.forEach((c, i) => { const d = Math.abs(wrap(c.center - target, total)); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const go = (d) => centerOn(idxAtTarget() + d);
  const nav = (j) => { j = ((j % N) + N) % N; centerOn(j); hits.forEach((b, i) => (b.tabIndex = i === j ? 0 : -1)); hits[j].focus({ preventScroll: true }); };
  const flip = () => { const c = cards[sel]; c.flipTarget = c.flipTarget ? 0 : 1; onFlip?.(c.flipTarget === 1); requestDraw(); };

  const onKey = (e) => {
    const k = e.key;
    if (k === 'ArrowRight') nav(idxAtTarget() + 1);
    else if (k === 'ArrowLeft') nav(idxAtTarget() - 1);
    else if (k === 'Home') nav(0);
    else if (k === 'End') nav(N - 1);
    else if (k === ' ') flip();
    else return;
    e.preventDefault();
  };
  container.addEventListener('keydown', onKey);

  const onWheel = (e) => {
    if (e.ctrlKey) return; // zoom / pellizco: no se toca
    e.preventDefault();
    const mode = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? ch : 1;
    const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * mode;
    target += d * 0.8 * wupp; requestDraw();
  };
  container.addEventListener('wheel', onWheel, { passive: false });

  // ¿Qué carta (y si la flecha ↗) hay bajo un punto? Usa la misma superficie deformada que se dibuja.
  function hitAt(px, py) {
    let pick = null;
    cards.forEach((c, i) => {
      const rel = relOf(c);
      for (let k = -K; k <= K; k++) {
        const xc = rel + k * total; if (Math.abs(xc) - c.w / 2 > halfW * 1.2) continue;
        const b = projectRect(c, xc);
        if (px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1 && (!pick || Math.abs(xc) < Math.abs(pick.xc))) {
          let arrow = false;
          if (c.flip < 0.5) {
            const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
            const ax = b.x0 + bw * c.arrow.fx, ay = b.y0 + bh * c.arrow.fy, rad = Math.max(bh * c.arrow.r * 1.8, 24);
            arrow = Math.hypot(px - ax, py - ay) <= rad;
          }
          pick = { i, xc, arrow };
        }
      }
    });
    return pick;
  }

  let drag = null, suppressClick = false;
  const onDown = (e) => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, t0: target, active: false, last: 0, lastT: 0 }; };
  const onMove = (e) => {
    if (!drag && e.pointerType === 'mouse') { const r = container.getBoundingClientRect(); container.style.cursor = hitAt(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : 'grab'; return; }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.hypot(dx, dy) <= 6) return;
      drag.active = true; container.setPointerCapture?.(e.pointerId); container.classList.add('dragging');
    }
    const along = Math.abs(dx) >= Math.abs(dy) ? dx : dy;           // gesto horizontal o vertical dominante
    const step = Math.abs(e.clientX - drag.px) >= Math.abs(e.clientY - drag.py) ? e.clientX - drag.px : e.clientY - drag.py;
    drag.px = e.clientX; drag.py = e.clientY; drag.last = step; drag.lastT = performance.now();
    target = drag.t0 - along * wupp; requestDraw();
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; container.classList.remove('dragging');
    if (d.active) {
      suppressClick = true; setTimeout(() => (suppressClick = false), 0);
      if (performance.now() - d.lastT < 100) target -= d.last * 6 * wupp; // lanzamiento
      requestDraw(); return;
    }
    // toque simple
    const r = container.getBoundingClientRect(), pick = hitAt(e.clientX - r.left, e.clientY - r.top);
    if (!pick || suppressClick) return;
    if (pick.i === sel && Math.abs(pick.xc) < cards[sel].w * 0.35) {
      if (pick.arrow) onDetail?.(sel);                             // la flecha ↗ abre los detalles
      else cards[sel].flipTarget ? onDetail?.(sel) : flip();       // el plato gira y muestra ingredientes
    } else { target = cur + pick.xc; requestDraw(); }              // centra la carta tocada (camino más corto)
  };
  const onCancel = () => { drag = null; container.classList.remove('dragging'); };
  container.addEventListener('pointerdown', onDown); container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerup', onUp); container.addEventListener('pointercancel', onCancel);

  /* ---------- Ciclo de vida ---------- */
  const ro = new ResizeObserver(layout); ro.observe(container);
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) requestDraw(); }, { threshold: 0 });
  io.observe(container);
  const onVis = () => { if (!document.hidden) requestDraw(); };
  document.addEventListener('visibilitychange', onVis);

  layout();

  return {
    go, flip, flipped: () => cards[sel].flipTarget === 1, select: (i) => centerOn(i),
    setAvailability(map) { cards.forEach((c) => { c.mat.uniforms.uSold.value = map[c.p.id] === false ? 1 : 0; }); requestDraw(); },
    pause() { running = false; }, resume() { running = true; requestDraw(); },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      container.removeEventListener('keydown', onKey); container.removeEventListener('wheel', onWheel);
      container.removeEventListener('pointerdown', onDown); container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp); container.removeEventListener('pointercancel', onCancel);
      hits.forEach((b) => b.remove());
      cards.forEach((c) => { c.geo?.dispose(); c.mat.dispose(); c.tf.dispose(); c.tb.dispose(); });
      renderer.dispose(); renderer.domElement.remove();
    }
  };
}
