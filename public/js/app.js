import { createWheel } from '/js/wheel.js';
import { TRACE, TRACE_VIEWBOX } from '/js/logo-trace.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const money = (n) => '$' + Number(n).toFixed(2);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (v) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, v)));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let menu = { restaurante: {}, menus: [], platos: [] };
let menuId = null, mountToken = 0, wheel = null, current = 0;
let sesion = JSON.parse(localStorage.getItem('sesion') || 'null'); // { id, mesa, nombre }
let cart = [];            // [{ id, quitar:[], qty }]
let cuenta = [];          // pedidos enviados de esta sesión
const lastEstado = {};
let pollTimer = 0;

async function api(path, opt) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opt });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Algo salió mal');
  return data;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
const plato = (id) => menu.platos.find((p) => p.id === id);
const visible = () => menu.platos.filter((p) => p.menu === menuId);
const unit = (p, quitar) => p.precio + p.ingredientes.filter((i) => quitar.includes(i.nombre)).reduce((s, i) => s + i.costo, 0);
const keyOf = (id, quitar) => id + '|' + [...quitar].sort().join(',');
function hueOf(id) { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
function hasAlpha(img) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data, a = (px, py) => d[(py * 16 + px) * 4 + 3];
    return a(0, 0) < 200 || a(15, 0) < 200 || a(0, 15) < 200 || a(15, 15) < 200;
  } catch { return false; }
}

/* ---------- Inicio (loader): se traza la silueta → se rellena → entra la carta ---------- */
function runLoader(nombre) {
  return new Promise((resolve) => {
    const loader = $('#loader'), fill = $('#logoFill'), stage = $('.logo-stage');
    loader.setAttribute('aria-label', `Cargando ${nombre}`);
    const finish = () => { loader.style.opacity = 0; setTimeout(() => { loader.remove(); resolve(); }, 450); };
    if (reduced) { fill.style.opacity = 1; setTimeout(finish, 700); return; }

    // contornos vectorizados del logo: cada uno se dibuja con stroke-dashoffset, como en la referencia
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', TRACE_VIEWBOX); svg.setAttribute('class', 'logo-layer outline'); svg.setAttribute('aria-hidden', 'true');
    const paths = TRACE.map((t) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', t.d); p.setAttribute('stroke-width', t.w); svg.appendChild(p);
      return { p, delay: t.delay, L: 0 };
    });
    stage.insertBefore(svg, fill);
    paths.forEach((o) => { o.L = o.p.getTotalLength(); o.p.style.strokeDasharray = o.L; o.p.style.strokeDashoffset = o.L; });

    let t0 = null, stop = false, raf;
    $('#skip').onclick = () => { stop = true; cancelAnimationFrame(raf); finish(); };
    const tick = (now) => {
      if (stop) return;
      t0 ??= now; const t = now - t0;
      paths.forEach((o) => { o.p.style.strokeDashoffset = o.L * (1 - ease((t - o.delay) / 2650)); });   // 2650 ms por contorno, escalonados
      const c = ease((t - 3100) / 700);                                                                   // 3100 ms: el trazo cede al logo con color
      svg.style.opacity = 1 - c; fill.style.opacity = c; fill.style.transform = `scale(${(1.03 - 0.03 * c).toFixed(4)})`;
      if (t > 3800) fill.style.filter = `drop-shadow(0 0 ${(20 + 8 * Math.sin((t - 3800) / 260)).toFixed(1)}px rgba(40,110,255,.5))`;
      if (t < 4600) raf = requestAnimationFrame(tick); else finish();
    };
    (fill.decode ? fill.decode().catch(() => {}) : Promise.resolve()).then(() => { raf = requestAnimationFrame(tick); });
  });
}

/* ---------- Mesa y nombre ---------- */
function applySesion() {
  const on = Boolean(sesion);
  $('#welcome').hidden = on;
  $('#bell').hidden = !on; $('#whoBtn').hidden = !on;
  if (on) { $('#whoMesa').textContent = sesion.mesa; $('#whoName').textContent = sesion.nombre; }
}
$('#welcomeForm input[name=mesa]').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, ''); });
$('#welcomeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const mesa = String(f.get('mesa')).replace(/\D/g, '').slice(0, 3);
  if (!mesa) return;
  sesion = { id: crypto.randomUUID(), mesa, nombre: String(f.get('nombre')).trim() };
  localStorage.setItem('sesion', JSON.stringify(sesion));
  const w = $('#welcome'); w.classList.add('leaving');
  setTimeout(() => { applySesion(); w.classList.remove('leaving'); }, reduced ? 0 : 350);
  startPolling(); if (!wheel) mountWheel();
});
$('#whoBtn').addEventListener('click', async () => {
  const pend = cuenta.some((o) => o.pago !== 'pagado' && o.estado !== 'cancelado');
  const ok = await UI.confirm({
    title: '¿Cambiar de mesa?',
    message: pend ? 'Tienes pedidos sin pagar. Si cambias de mesa, ya no verás esta cuenta aquí.' : 'Podrás ingresar otro número de mesa o nombre.',
    confirmText: 'Cambiar', tone: pend ? 'danger' : 'question'
  });
  if (!ok) return;
  sesion = null; localStorage.removeItem('sesion'); cart = []; cuenta = []; clearTimeout(pollTimer);
  renderCart(); renderCuenta(); closeDrawer(true); applySesion();
});

/* ---------- Ruleta de platos ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const preload = (src) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = () => r(); im.src = src; });
const gradientOf = (id) => { const h = hueOf(id); return `linear-gradient(135deg,hsl(${h} 55% 78%),hsl(${(h + 40) % 360} 60% 60%))`; };
const availabilityMap = () => Object.fromEntries(menu.platos.map((p) => [p.id, p.disponible]));

function renderTabs() {
  const nav = $('#menuTabs'); nav.innerHTML = '';
  nav.hidden = menu.menus.length < 2;
  menu.menus.filter((m) => menu.platos.some((p) => p.menu === m.id)).forEach((m) => {
    const b = document.createElement('button');
    b.type = 'button'; b.role = 'tab'; b.textContent = m.nombre; b.setAttribute('aria-selected', m.id === menuId);
    b.onclick = () => switchMenu(m.id);
    nav.appendChild(b);
    if (m.id === menuId) requestAnimationFrame(() => b.scrollIntoView({ inline: 'center', block: 'nearest' }));
  });
}
async function switchMenu(id) {
  if (id === menuId) return;
  menuId = id; renderTabs();
  $('#wheel').classList.add('fading'); $('.info').classList.add('fading');   // se desvanecen la ruleta y la información…
  await sleep(reduced ? 0 : 220);
  await mountWheel();                                   // …y entra la nueva
}
async function mountWheel() {
  const token = ++mountToken;
  wheel?.dispose(); wheel = null;
  const list = visible();
  await Promise.race([Promise.all(list.map((p) => preload(p.imagen))), sleep(900)]);   // fotos listas: sin parpadeos
  if (token !== mountToken) return;
  current = 0; paintDish(false);
  wheel = createWheel($('#wheel'), list, {
    onChange: (i) => { current = i; paintDish(true); },
    onOpen: (i) => openDetail(list[i].id)
  });
  wheel.setAvailability(availabilityMap());
  requestAnimationFrame(() => { $('#wheel').classList.remove('fading'); $('.info').classList.remove('fading'); });   // …y entran juntas
}
function paintDish(animate) {
  const p = visible()[current]; if (!p) return;
  $('#iCat').textContent = p.categoria;
  $('#iName').textContent = p.nombre;
  $('#iDesc').textContent = p.descripcion;
  $('#iChips').innerHTML = '<strong>Lleva:</strong> ' + p.ingredientes.map((n) => `<span>${esc(n.nombre)}</span>`).join('');
  $('#iPrice').innerHTML = p.disponible ? money(p.precio) : '<span class="sold">Agotado hoy</span>';
  const add = $('#addBtn'); add.disabled = !p.disponible; add.textContent = p.disponible ? 'Agregar al pedido' : 'No disponible';
  if (animate && !reduced) { const el = $('.info-text'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } // entra suave, sin parpadeo
}
function updateAvailability() {                         // cambios de disponibilidad sin redibujar
  wheel?.setAvailability(availabilityMap()); paintDish(false);
  if ($('#detail').open) $('#dAdd').disabled = !plato(detId)?.disponible;
}

$('#prev').addEventListener('click', () => wheel?.go(-1));
$('#next').addEventListener('click', () => wheel?.go(1));
$('#addBtn').addEventListener('click', () => { const p = visible()[current]; if (p) addLine(p.id); });
$('#detBtn').addEventListener('click', () => { const p = visible()[current]; if (p) openDetail(p.id); });

function addLine(id, quitar = [], qty = 1) {
  const p = plato(id);
  if (!p?.disponible) return toast('Ese plato se agotó.');
  const k = keyOf(id, quitar), line = cart.find((l) => keyOf(l.id, l.quitar) === k);
  line ? (line.qty += qty) : cart.push({ id, quitar: [...quitar], qty });
  renderCart(); toast(`${p.nombre} agregado`);
  const b = $('#cartCount'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
}

async function refreshMenu() {
  try {
    menu = await api('/api/menu');
    const before = cart.length;
    cart = cart.filter((l) => plato(l.id)?.disponible);
    if (cart.length < before) toast('Un plato de tu pedido se agotó y se quitó.');
    cart.forEach((l) => { const p = plato(l.id); l.quitar = l.quitar.filter((n) => p.ingredientes.find((i) => i.nombre === n)?.quitable); });
    updateAvailability(); renderCart();
  } catch { /* reintenta */ }
}

/* ---------- Detalle del plato ---------- */
let detId = null, detSel = new Set();
const dlg = () => $('#detail');
function closeDetail() {
  const d = dlg(); if (!d.open) return;
  const end = () => { d.classList.remove('closing'); d.close(); document.body.classList.remove('lock'); };
  if (reduced) return end();
  d.classList.add('closing'); setTimeout(end, 190);
}
function openDetail(id) {
  const p = plato(id); if (!p) return;
  detId = p.id; detSel = new Set();
  const im = $('#dImg'), media = im.parentElement;
  media.style.background = gradientOf(p.id); $('#dPh').textContent = p.nombre; $('#dPh').hidden = false;
  im.classList.remove('ok'); im.onload = () => { im.classList.add('ok'); $('#dPh').hidden = true; }; im.onerror = () => im.removeAttribute('src');
  im.alt = p.nombre; im.src = p.imagen;
  $('#dCat').textContent = p.categoria; $('#dName').textContent = p.nombre; $('#dDesc').textContent = p.descripcion;
  const ul = $('#dIng'); ul.innerHTML = '';
  p.ingredientes.forEach((ing) => {
    const li = document.createElement('li');
    if (ing.quitable) {
      li.innerHTML = `<label><input type="checkbox"> <span>Sin ${esc(ing.nombre.toLowerCase())}</span></label>${ing.costo > 0 ? `<span class="cost">+${money(ing.costo)}</span>` : ''}`;
      li.querySelector('input').onchange = (e) => { e.target.checked ? detSel.add(ing.nombre) : detSel.delete(ing.nombre); li.classList.toggle('off', e.target.checked); updDetail(); };
    } else {
      li.innerHTML = `<span>${esc(ing.nombre)}</span><span class="fixed">Incluido</span>`;
    }
    ul.appendChild(li);
  });
  const any = p.ingredientes.some((x) => x.quitable);
  $('#dNote').textContent = any ? 'Marca lo que no quieres. Algunos cambios pueden tener costo.' : 'Este plato se prepara tal como está en la carta.';
  $('#dAdd').disabled = !p.disponible; $('#dAdd').textContent = p.disponible ? 'Agregar al pedido' : 'No disponible';
  updDetail();
  dlg().scrollTop = 0; document.body.classList.add('lock');
  dlg().showModal();
}
function updDetail() {
  const p = plato(detId); if (!p) return;
  $('#dPrice').textContent = money(unit(p, [...detSel]));
}
$('#dAdd').addEventListener('click', () => { addLine(detId, [...detSel]); closeDetail(); });
$('#dClose').addEventListener('click', closeDetail);
dlg().addEventListener('cancel', (e) => { e.preventDefault(); closeDetail(); });   // Esc

/* ---------- Pedido ---------- */
function renderCart() {
  const list = $('#cartList'); list.innerHTML = '';
  let total = 0, count = 0;
  cart.forEach((l) => {
    const p = plato(l.id); if (!p) return;
    const u = unit(p, l.quitar); total += u * l.qty; count += l.qty;
    const li = document.createElement('li');
    li.innerHTML = `<span class="name"></span><span class="qty"><button type="button" aria-label="Quitar uno">−</button><span>${l.qty}</span><button type="button" aria-label="Agregar uno">+</button></span><span class="sub">${money(u)} c/u</span>${l.quitar.length ? '<span class="sin"></span>' : ''}`;
    li.querySelector('.name').textContent = p.nombre;
    if (l.quitar.length) li.querySelector('.sin').textContent = 'Sin: ' + l.quitar.join(', ').toLowerCase();
    const [minus, plus] = li.querySelectorAll('button');
    minus.onclick = () => { l.qty > 1 ? l.qty-- : cart.splice(cart.indexOf(l), 1); renderCart(); };
    plus.onclick = () => { l.qty++; renderCart(); };
    list.appendChild(li);
  });
  $('#cartTotal').textContent = money(total);
  $('#cartCount').textContent = count;
  $('#cartEmpty').hidden = count > 0;
  $('#cartFoot').hidden = count === 0;
}

$('#sendBtn').addEventListener('click', async () => {
  const err = $('#formError'); err.textContent = '';
  $('#sendBtn').disabled = true;
  try {
    await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ sesion: sesion.id, mesa: sesion.mesa, nombre: sesion.nombre, items: cart.map((l) => ({ id: l.id, qty: l.qty, quitar: l.quitar })) })
    });
    cart = []; renderCart(); await loadCuenta(); setTab('cuenta'); toast('Pedido enviado a cocina');
  } catch (ex) { err.textContent = ex.message; refreshMenu(); }
  $('#sendBtn').disabled = false;
});

/* ---------- Cuenta ---------- */
const ESTADO = { nuevo: 'Recibido', preparando: 'En cocina', listo: 'Listo, ya te lo llevamos', entregado: 'Entregado', cancelado: 'Cancelado' };
async function loadCuenta() {
  if (!sesion) return;
  try {
    cuenta = await api('/api/cuenta/' + sesion.id);
    try { const cl = await api('/api/calls/' + sesion.id); setLlamando(cl.some((c) => c.motivo === 'ayuda')); } catch {}
    cuenta.forEach((o) => { if (lastEstado[o.id] && lastEstado[o.id] !== o.estado && o.estado === 'listo') toast(`Tu pedido #${o.id} está listo`); lastEstado[o.id] = o.estado; });
    renderCuenta();
    avisarNoDisponibles();
  } catch {}
}
function renderCuenta() {
  const box = $('#cuOrders'); box.innerHTML = '';
  const vivos = cuenta.filter((o) => o.estado !== 'cancelado');
  const total = vivos.reduce((s, o) => s + o.total, 0);
  const due = vivos.filter((o) => o.pago !== 'pagado').reduce((s, o) => s + o.total, 0);
  cuenta.forEach((o) => {
    const d = document.createElement('div'); d.className = 'ord';
    d.innerHTML = `<header><span>Pedido #${o.id}</span><span class="st ${o.estado === 'cancelado' ? 'x' : ''}">${ESTADO[o.estado]}${o.pago === 'pagado' ? ' · Pagado' : ''}</span></header><ul>${o.items.map((it) =>
      `<li class="${it.anulado ? 'gone' : ''}"><span>${it.qty} × ${esc(it.nombre)}${it.quitar?.length ? `<br><small>Sin: ${esc(it.quitar.join(', ').toLowerCase())}</small>` : ''}${it.anulado ? '<br><small class="error">No disponible</small>' : ''}</span><span>${money((it.precio + (it.extra || 0)) * it.qty)}</span></li>`).join('')}</ul>`;
    box.appendChild(d);
  });
  $('#cuEmpty').hidden = cuenta.length > 0;
  $('#cuFoot').hidden = cuenta.length === 0;
  $('#cuTotal').textContent = money(total); $('#cuDue').textContent = money(due);
  const payable = vivos.filter((o) => o.pago === 'pendiente' && !o.pideCobro);
  const msgs = [];
  if (vivos.some((o) => o.pago === 'verificar')) msgs.push('Recibimos tu comprobante de Yappy. Caja lo está confirmando.');
  if (vivos.some((o) => o.pago === 'pendiente' && o.pideCobro)) msgs.push('Avisamos a caja: te cobrarán en la mesa.');
  if (vivos.length && due === 0) msgs.push('Cuenta pagada. ¡Gracias por venir!');
  $('#cuMsg').textContent = msgs.join(' ');
  $('#payBtn').hidden = payable.length === 0;
  if (!payable.length) $('#payBox').hidden = true;
  const b = $('#cuBadge'); const n = vivos.filter((o) => o.estado === 'listo').length; b.hidden = !n; b.textContent = n;
}

/* ---- Plato no disponible: la web propone alternativas ---- */
const avisados = new Set(JSON.parse(localStorage.getItem('avisados') || '[]'));
function avisarNoDisponibles() {
  cuenta.forEach((o) => o.items.forEach((it, idx) => {
    const key = `${o.id}:${idx}`;
    if (!it.anulado || !Array.isArray(it.sugerencias) || avisados.has(key)) return;
    avisados.add(key); localStorage.setItem('avisados', JSON.stringify([...avisados].slice(-100)));
    const sugs = it.sugerencias.map(plato).filter((p) => p?.disponible);
    UI.dialog({
      title: `${it.nombre} ya no está disponible`,
      message: sugs.length ? 'Lo sentimos. Estas opciones se parecen y están disponibles ahora:' : 'Lo sentimos. Por ahora no tenemos una opción parecida a la vista; el mesero puede ayudarte.',
      tone: 'question', icon: 'question', wide: true, cancelValue: false,
      render(body, finish) {
        if (!sugs.length) return;
        const list = document.createElement('div'); list.className = 'sug-list';
        sugs.forEach((p) => {
          const row = document.createElement('div'); row.className = 'sug';
          const h = hueOf(p.id);
          row.innerHTML = `<div class="th" style="background:linear-gradient(135deg,hsl(${h} 55% 80%),hsl(${(h + 40) % 360} 60% 62%))"><img alt="" src="${esc(p.imagen)}"></div><div><strong>${esc(p.nombre)}</strong><span class="pr">${money(p.precio)} · ${esc(p.categoria)}</span></div><button type="button" class="ui-btn primary">Agregar</button>`;
          const img = row.querySelector('img');
          img.onerror = () => img.remove();
          img.onload = () => img.classList.toggle('contain', hasAlpha(img));
          row.querySelector('button').onclick = () => { addLine(p.id, [], it.qty); finish('added'); };
          list.appendChild(row);
        });
        body.appendChild(list);
      },
      actions: sugs.length ? [{ label: 'No, gracias', value: false }] : [{ label: 'Cerrar', value: false }, { label: 'Llamar al mesero', kind: 'primary', value: 'call', autofocus: true }]
    }).then((r) => {
      if (r === 'added') { toast('Agregado a tu pedido. Revísalo y envíalo.'); }
      if (r === 'call') $('#bell').click();
    });
  }));
}

$('#payBtn').addEventListener('click', () => {
  const y = menu.restaurante;
  const payable = cuenta.filter((o) => o.pago === 'pendiente' && o.estado !== 'cancelado' && !o.pideCobro).reduce((s, o) => s + o.total, 0);
  $('#yAmount').textContent = money(payable); $('#yName').textContent = y.yappyNombre; $('#yNumber').textContent = y.yappyNumero;
  $('#payBox').hidden = !$('#payBox').hidden;
});
$$('input[name=metodo]').forEach((r) => r.addEventListener('change', () => { $('#yappyBox').hidden = r.value !== 'yappy' || !r.checked; }));
$('#payConfirm').addEventListener('click', async () => {
  const metodo = document.querySelector('input[name=metodo]:checked').value;
  $('#payErr').textContent = '';
  try {
    cuenta = await api(`/api/cuenta/${sesion.id}/pagar`, { method: 'POST', body: JSON.stringify({ metodo, referencia: $('#yRef').value }) });
    renderCuenta(); $('#payBox').hidden = true; $('#yRef').value = '';
    toast(metodo === 'yappy' ? 'Comprobante enviado a caja' : 'Avisamos a caja');
  } catch (ex) { $('#payErr').textContent = ex.message; }
});

/* ---------- Drawer ---------- */
function setTab(t) {
  $$('[data-dtab]').forEach((b) => { b.classList.toggle('on', b.dataset.dtab === t); b.setAttribute('aria-selected', b.dataset.dtab === t); });
  $('#vPedido').hidden = t !== 'pedido'; $('#vCuenta').hidden = t !== 'cuenta';
  $('#dTitle').textContent = t === 'pedido' ? 'Tu pedido' : 'Tu cuenta';
  if (t === 'cuenta') loadCuenta();
}
function openDrawer(t) { setTab(t); $('#drawer').hidden = false; $('#scrim').hidden = false; $('#closeDrawer').focus(); }
function closeDrawer(noFocus) { $('#drawer').hidden = true; $('#scrim').hidden = true; if (!noFocus) $('#cartBtn').focus(); }
$$('[data-dtab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.dtab)));
$('#cartBtn').addEventListener('click', () => openDrawer('pedido'));
$('#closeDrawer').addEventListener('click', () => closeDrawer());
$('#scrim').addEventListener('click', () => closeDrawer());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#drawer').hidden) closeDrawer(); });

/* ---------- Llamar al mesero: un toque, sin opciones ---------- */
let llamando = false;
function setLlamando(on) {
  llamando = on;
  $('#bell').classList.toggle('called', on);
  $('#callStatus').hidden = !on;
}
$('#bell').addEventListener('click', async () => {
  if (llamando) return toast('Ya avisamos al mesero. Enseguida te atienden.');
  try {
    await api('/api/calls', { method: 'POST', body: JSON.stringify({ sesion: sesion.id, mesa: sesion.mesa, nombre: sesion.nombre, motivo: 'ayuda' }) });
    setLlamando(true); toast('Se mandó a llamar al mesero');
    const bell = $('#bell'); bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring');
  } catch (ex) { toast(ex.message); }
});

function startPolling() {
  clearTimeout(pollTimer);
  const tick = async () => { if (!sesion) return; if (!document.hidden) await loadCuenta(); pollTimer = setTimeout(tick, 5000); };
  tick();
}

/* ---------- Arranque ---------- */
async function boot() {
  try { menu = await api('/api/menu'); } catch { menu = { restaurante: { nombre: 'Carta' }, menus: [], platos: [] }; }
  const nombre = menu.restaurante.nombre || 'Carta';
  document.title = `${nombre} · Carta`; $('#brand').textContent = nombre; $('#wBrand').textContent = nombre;
  menuId = (menu.menus.find((m) => menu.platos.some((p) => p.menu === m.id)) || {}).id || null;
  applySesion(); renderTabs();
  const loaderDone = runLoader(nombre);
  const fotos = Promise.race([Promise.all(visible().map((p) => preload(p.imagen))), sleep(1800)]);   // se precargan durante el arranque
  await Promise.all([loaderDone, fotos]);
  document.body.classList.remove('booting');                                                          // recién ahora se muestra la carta
  renderCart();
  if (sesion) { startPolling(); await mountWheel(); } else $('#welcomeForm input').focus();
  setInterval(refreshMenu, 5000);
}
boot();
