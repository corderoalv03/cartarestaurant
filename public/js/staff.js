const $ = (s) => document.querySelector(s);
const role = document.body.dataset.role; // cocina | mesero | caja
const KEY = 'pin_' + role;
const money = (n) => '$' + Number(n).toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hora = (iso) => new Date(iso).toLocaleTimeString('es-PA', { hour: '2-digit', minute: '2-digit' });
const hace = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 1 ? 'ahora' : `hace ${m} min`; };
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
const MOTIVO = { pedir: 'Quiere pedir con el mesero', ayuda: 'Te llama a la mesa', cuenta: 'Pide la cuenta', cobro: 'Quiere pagar en caja' };

let pin = sessionStorage.getItem(KEY) || '';
let orders = [], dishes = [], calls = [];
let tab = { cocina: 'pedidos', mesero: 'llamados', caja: 'cobrar' }[role];
const STATIC = new Set(['tomar', 'ingredientes']); // pestañas con formularios: no se redibujan solas
const seenO = new Set(), seenC = new Set(); let first = true;
let draft = [], takeInfo = { mesa: '', nombre: '' }, takeCall = null;
const MOTIVOS_ANULAR = ['Sin ingredientes', 'Se acabó el plato', 'Error en la orden', 'Cliente lo canceló'];
const fail = (e) => UI.alert({ message: e.message });

async function api(path, opt = {}) {
  const r = await fetch(path, { ...opt, headers: { 'Content-Type': 'application/json', 'x-staff-pin': pin } });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path.includes('/login')) throw new Error('PIN incorrecto');
  if (r.status === 401) { logout(); throw new Error('Sesión expirada'); }
  if (!r.ok) throw new Error(d.error || 'Error');
  return d;
}
function logout() { sessionStorage.removeItem(KEY); pin = ''; $('#app').hidden = true; $('#gate').hidden = false; clearInterval(start.t); }
let lastAlert = 0;
function avisoSustituir(c) {
  const sug = c.sugerencias || [];
  return UI.dialog({
    title: `Mesa ${c.mesa}: plato no disponible`, tone: 'question', icon: 'question', wide: true, cancelValue: null,
    message: `Cocina no puede preparar ${c.plato}. La web sugiere estas alternativas por ingredientes y tipo de plato:`,
    render(body, finish) {
      const list = document.createElement('div'); list.className = 'sug-list';
      if (!sug.length) list.innerHTML = '<p class="sub">No hay platos parecidos disponibles en este momento.</p>';
      sug.forEach((s) => {
        const row = document.createElement('div'); row.className = 'sug'; row.style.gridTemplateColumns = '1fr auto';
        row.innerHTML = `<div><strong>${esc(s.nombre)}</strong><span class="pr">${money(s.precio)}</span></div><button type="button" class="ui-btn primary">Ofrecer</button>`;
        row.querySelector('button').onclick = () => finish({ sug: s.id });
        list.appendChild(row);
      });
      body.appendChild(list);
    },
    actions: [{ label: 'Después', value: null }, { label: 'Tomar pedido de la mesa', kind: 'primary', value: { sug: null }, autofocus: !sug.length }]
  }).then((r) => { if (r) tomarDesdeLlamado(c, r.sug); });
}
function alertaMesero() { beep(); setTimeout(beep, 260); setTimeout(beep, 520); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
function beep() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.setValueAtTime(.15, a.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .5); o.start(); o.stop(a.currentTime + .5);
  } catch {}
}

async function load(force) {
  try {
    [orders, dishes, calls] = await Promise.all([api('/api/staff/orders'), api('/api/staff/menu'), api('/api/staff/calls')]);
    const fo = orders.filter((o) => !seenO.has(o.id)), fc = calls.filter((c) => !seenC.has(c.id));
    fo.forEach((o) => seenO.add(o.id)); fc.forEach((c) => seenC.add(c.id));
    if (!first && role === 'cocina' && fo.length) beep();
    if (role === 'mesero' && calls.length && (fc.length || Date.now() - lastAlert > 10000)) { alertaMesero(); lastAlert = Date.now(); }
    else if (!first && role === 'caja' && fc.length) beep();
    if (!first && role === 'mesero') fc.filter((c) => c.motivo === 'sustituir').forEach((c) => avisoSustituir(c));
    first = false;
    if (force || !STATIC.has(tab)) render(new Set(fo.map((o) => o.id)));
    else badges();
  } catch {}
}
async function patch(id, body) { try { await api('/api/staff/orders/' + id, { method: 'PATCH', body: JSON.stringify(body) }); load(true); } catch (e) { fail(e); } }

const quitarHtml = (it) => (it.quitar?.length ? `<br><span class="sin">Sin: ${esc(it.quitar.join(', '))}</span>` : '');
function itemsHtml(o, canVoid, hideVoided) {
  return `<ul>${o.items.map((it, i) => ({ it, i })).filter(({ it }) => !(hideVoided && it.anulado)).map(({ it, i }) => `
    <li class="${it.anulado ? 'gone' : ''}">
      <span>${it.qty} × ${esc(it.nombre)}${quitarHtml(it)}${it.nota ? ` <em>(${esc(it.nota)})</em>` : ''}${it.anulado ? `<br><span class="why">Anulado: ${esc(it.motivo)}</span>` : ''}</span>
      ${canVoid && !it.anulado ? `<button class="btn warn" data-void="${i}">Anular</button>` : `<span>${money((it.precio + (it.extra || 0)) * it.qty)}</span>`}
    </li>`).join('')}</ul>`;
}
const head = (o) => `<div class="row" style="justify-content:space-between"><span class="t">Mesa ${esc(o.mesa)}${o.nombre ? ' · ' + esc(o.nombre) : ''}</span><span class="m">#${o.id} · ${hora(o.createdAt)}${o.origen === 'mesero' ? ' · mesero' : ''}</span></div>`;

function badges() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const set = (t, n) => { const b = document.querySelector(`[data-tab="${t}"]`); if (!b) return; b.querySelector('.cnt')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="cnt">${n}</span>`); };
  set('llamados', calls.length);
  set('entregar', orders.filter((o) => o.estado === 'listo').length);
  set('pedidos', orders.filter((o) => ['nuevo', 'preparando', 'listo'].includes(o.estado)).length);
  set('cobrar', groups().filter((g) => g.pendiente > 0).length);
}

/* ---------- Cocina ---------- */
function cocinaCard(o, isNew) {
  const next = { nuevo: ['preparando', 'Empezar'], preparando: ['listo', 'Listo'] }[o.estado]; // la entrega la marca el mesero
  const c = el(`<article class="card ${isNew ? 'new' : ''}">${head(o)}${itemsHtml(o, true)}
    <div class="row">${next ? `<button class="btn go" data-next="${next[0]}">${next[1]}</button>` : ''}<button class="btn warn" data-cancel>Cancelar pedido</button>${o.estado === 'listo' ? '<span class="sub">Esperando al mesero</span>' : ''}</div></article>`);
  c.querySelectorAll('[data-void]').forEach((b) => b.onclick = async () => {
    const it = o.items[+b.dataset.void];
    const m = await UI.prompt({
      title: `Anular ${it.nombre}`, message: 'La web avisará al mesero y le propondrá al cliente platos parecidos que estén disponibles.',
      label: 'Motivo', value: 'Sin ingredientes', options: MOTIVOS_ANULAR, confirmText: 'Anular plato', tone: 'danger'
    });
    if (m !== null) patch(o.id, { anularItem: +b.dataset.void, motivo: m });
  });
  c.querySelector('[data-next]')?.addEventListener('click', (e) => patch(o.id, { estado: e.target.dataset.next }));
  c.querySelector('[data-cancel]').onclick = async () => {
    const m = await UI.prompt({ title: `Cancelar el pedido #${o.id}`, message: `Mesa ${o.mesa}. Se cancelarán todos los platos del pedido.`, label: 'Motivo', value: 'Sin ingredientes', options: MOTIVOS_ANULAR, confirmText: 'Cancelar pedido', tone: 'danger' });
    if (m !== null) patch(o.id, { estado: 'cancelado', motivo: m });
  };
  return c;
}

function platosTab(main) {
  const g = el('<div class="dishes"></div>');
  dishes.forEach((d) => {
    const c = el(`<div class="dish ${d.disponible ? '' : 'off'}"><div><strong>${esc(d.nombre)}</strong><br><span class="sub">${d.disponible ? 'Disponible' : 'Agotado: no aparece para pedir'}</span></div><button class="btn ${d.disponible ? 'warn' : 'go'}">${d.disponible ? 'Marcar agotado' : 'Volver a activar'}</button></div>`);
    c.querySelector('button').onclick = async () => { await api('/api/staff/platos/' + d.id, { method: 'POST', body: JSON.stringify({ agotado: d.disponible }) }); load(true); };
    g.appendChild(c);
  });
  main.appendChild(g);
}

/* ---------- Mesero ---------- */
function tomarDesdeLlamado(c, addId) {
  takeInfo = { mesa: c.mesa, nombre: c.nombre || '' }; takeCall = c.id;
  if (addId) { const d = dishes.find((x) => x.id === addId); if (d?.disponible) draft.push({ id: d.id, quitar: [], qty: c.cantidad || 1 }); }
  tab = 'tomar'; render(new Set());
}
async function atendido(c) { try { await api('/api/staff/calls/' + c.id, { method: 'PATCH' }); load(true); } catch (e) { fail(e); } }

function llamadosTab(main) {
  if (!calls.length) return main.appendChild(el('<p class="empty">Nadie está llamando.</p>'));
  calls.forEach((c) => {
    const quien = `Mesa ${esc(c.mesa)}${c.nombre ? ' · ' + esc(c.nombre) : ''}`;
    let d;
    if (c.motivo === 'sustituir') {
      d = el(`<article class="card"><div class="row" style="justify-content:space-between"><span class="t">${quien}</span><span class="m">${hace(c.createdAt)}</span></div>
        <p style="margin:0"><strong>${esc(c.plato)}</strong> no está disponible. Alternativas sugeridas:</p>
        <div class="row" data-sug>${(c.sugerencias || []).map((s) => `<button class="btn" data-id="${esc(s.id)}">${esc(s.nombre)} · ${money(s.precio)}</button>`).join('') || '<span class="sub">Sin opciones parecidas disponibles</span>'}</div>
        <div class="row"><button class="btn go" data-take>Tomar pedido de la mesa</button><button class="btn" data-ok>Atendido</button></div></article>`);
      d.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => tomarDesdeLlamado(c, b.dataset.id)));
      d.querySelector('[data-take]').onclick = () => tomarDesdeLlamado(c);
    } else {
      const puede = ['ayuda', 'pedir'].includes(c.motivo);
      d = el(`<article class="card call"><div><span class="t">${quien}</span><br><span>${MOTIVO[c.motivo] || c.motivo}</span> <span class="m">· ${hace(c.createdAt)}</span></div>
        <div class="row">${puede ? '<button class="btn go" data-take>Tomar pedido</button>' : ''}<button class="btn" data-ok>Atendido</button></div></article>`);
      d.querySelector('[data-take]')?.addEventListener('click', () => tomarDesdeLlamado(c));
    }
    d.querySelector('[data-ok]').onclick = () => atendido(c);
    main.appendChild(d);
  });
}
function entregarTab(main) {
  const list = orders.filter((o) => o.estado === 'listo');
  if (!list.length) return main.appendChild(el('<p class="empty">No hay pedidos listos para llevar.</p>'));
  const grid = el('<div class="cols"></div>');
  list.forEach((o) => {
    const c = el(`<article class="card">${head(o)}${itemsHtml(o, false, true)}<button class="btn go">Entregado a la mesa</button></article>`);
    c.querySelector('button').onclick = () => patch(o.id, { estado: 'entregado' });
    grid.appendChild(c);
  });
  main.appendChild(grid);
}

function renderDraft() {
  const box = $('#draftList'); if (!box) return;
  box.innerHTML = '';
  let total = 0;
  draft.forEach((l) => {
    const d = dishes.find((x) => x.id === l.id); if (!d) return;
    const u = d.precio + d.ingredientes.filter((i) => l.quitar.includes(i.nombre)).reduce((s, i) => s + i.costo, 0);
    total += u * l.qty;
    const li = el(`<li><span>${l.qty} × ${esc(d.nombre)}${l.quitar.length ? `<br><span class="sin">Sin: ${esc(l.quitar.join(', '))}</span>` : ''}</span><span class="row"><button class="btn">−</button><button class="btn">+</button></span></li>`);
    const [m, p] = li.querySelectorAll('button');
    m.onclick = () => { l.qty > 1 ? l.qty-- : draft.splice(draft.indexOf(l), 1); renderDraft(); };
    p.onclick = () => { l.qty++; renderDraft(); };
    box.appendChild(li);
  });
  $('#draftTotal').textContent = money(total);
  $('#sendDraft').disabled = !draft.length;
}
function addDraft(id, quitar) {
  const k = [...quitar].sort().join(',');
  const l = draft.find((x) => x.id === id && [...x.quitar].sort().join(',') === k);
  l ? l.qty++ : draft.push({ id, quitar: [...quitar], qty: 1 });
  renderDraft();
}
function customize(d) {
  const dlg = $('#custom'); $('#cuName').textContent = d.nombre;
  const box = $('#cuList'); box.innerHTML = '';
  d.ingredientes.forEach((i) => {
    box.insertAdjacentHTML('beforeend', i.quitable
      ? `<label class="chk"><input type="checkbox" value="${esc(i.nombre)}"> Sin ${esc(i.nombre.toLowerCase())}${i.costo ? ` <strong>(+${money(i.costo)})</strong>` : ''}</label>`
      : `<p class="chk sub">${esc(i.nombre)}: no se puede quitar</p>`);
  });
  $('#cuAdd').onclick = () => { addDraft(d.id, [...box.querySelectorAll('input:checked')].map((x) => x.value)); dlg.close(); };
  dlg.showModal();
}
function tomarTab(main) {
  const w = el(`<div class="take"><div>
      ${takeCall ? `<p class="sub">Atendiendo el llamado de la mesa ${esc(takeInfo.mesa)}${takeInfo.nombre ? ' · ' + esc(takeInfo.nombre) : ''}. Al enviar, el llamado se marca como atendido.</p>` : ''}
      <div class="fields"><input id="tMesa" class="inp" placeholder="N.º de mesa" maxlength="3" inputmode="numeric" pattern="[0-9]*" value="${esc(takeInfo.mesa)}"><input id="tNombre" class="inp" placeholder="Nombre (opcional)" maxlength="40" value="${esc(takeInfo.nombre)}"></div>
      <div class="dishes" id="tDishes"></div></div>
      <aside class="draft"><h2>Pedido de la mesa</h2><ul id="draftList" class="plain"></ul><p class="row" style="justify-content:space-between"><span>Total</span><strong id="draftTotal">$0.00</strong></p><p id="tErr" class="err" role="alert"></p><button id="sendDraft" class="btn go" disabled>Enviar a cocina</button></aside></div>`);
  main.appendChild(w);
  const g = w.querySelector('#tDishes');
  dishes.filter((d) => d.disponible).forEach((d) => {
    const c = el(`<div class="dish"><div><strong>${esc(d.nombre)}</strong><br><span class="sub">${money(d.precio)}</span></div><div class="acts"><button class="btn go" data-a>Agregar</button>${d.ingredientes.some((i) => i.quitable) ? '<button class="btn" data-c>Personalizar</button>' : ''}</div></div>`);
    c.querySelector('[data-a]').onclick = () => addDraft(d.id, []);
    c.querySelector('[data-c]')?.addEventListener('click', () => customize(d));
    g.appendChild(c);
  });
  w.querySelector('#tMesa').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); takeInfo.mesa = e.target.value; };
  w.querySelector('#tNombre').oninput = (e) => (takeInfo.nombre = e.target.value);
  w.querySelector('#sendDraft').onclick = async () => {
    $('#tErr').textContent = '';
    try {
      await api('/api/staff/orders', { method: 'POST', body: JSON.stringify({ mesa: takeInfo.mesa, nombre: takeInfo.nombre, items: draft.map((l) => ({ id: l.id, qty: l.qty, quitar: l.quitar })) }) });
      if (takeCall) { try { await api('/api/staff/calls/' + takeCall, { method: 'PATCH' }); } catch {} }
      draft = []; takeInfo = { mesa: '', nombre: '' }; takeCall = null; tab = 'llamados'; load(true);
    } catch (e) { $('#tErr').textContent = e.message; }
  };
  renderDraft();
}

/* ---------- Caja ---------- */
function groups() {
  const m = new Map();
  orders.forEach((o) => {
    if (!m.has(o.sesion)) m.set(o.sesion, { sesion: o.sesion, mesa: o.mesa, nombre: o.nombre, orders: [], pendiente: 0 });
    const g = m.get(o.sesion); g.orders.push(o);
    if (o.estado !== 'cancelado' && o.pago !== 'pagado') g.pendiente += o.total;
  });
  return [...m.values()];
}
async function pagoCuenta(g, pago) { try { await api(`/api/staff/cuenta/${g.sesion}/pago`, { method: 'POST', body: JSON.stringify({ pago }) }); load(true); } catch (e) { fail(e); } }

function cuentaCard(g) {
  const vivos = g.orders.filter((o) => o.estado !== 'cancelado');
  const total = vivos.reduce((s, o) => s + o.total, 0);
  const verif = vivos.filter((o) => o.pago === 'verificar'), refs = [...new Set(verif.map((o) => o.yappyRef))];
  const pideCobro = vivos.some((o) => o.pago === 'pendiente' && o.pideCobro);
  const refund = vivos.some((o) => o.reembolsoPendiente);
  const tags = [
    g.pendiente === 0 ? '<span class="tag ok">Pagada</span>' : '',
    verif.length ? '<span class="tag wait">Yappy por verificar</span>' : '',
    pideCobro ? '<span class="tag wait">Pide cobrar en mesa</span>' : ''
  ].join(' ');
  const c = el(`<article class="card group"><div class="row" style="justify-content:space-between"><span class="t">Mesa ${esc(g.mesa)}${g.nombre ? ' · ' + esc(g.nombre) : ''}</span>${tags}</div>
    <div class="lines">${g.orders.map((o) => `<div><span class="sub">#${o.id} · ${esc(o.estado)}</span>${itemsHtml(o, false)}</div>`).join('')}</div>
    <div class="row" style="justify-content:space-between"><strong>Total ${money(total)}</strong><span>Por cobrar <strong>${money(g.pendiente)}</strong></span></div>
    ${refs.length ? `<p class="m">Confirmación Yappy: <strong>${esc(refs.join(', '))}</strong></p>` : ''}
    ${refund ? '<p class="err">Hay platos anulados en un pedido ya pagado: devolver la diferencia.</p>' : ''}
    <div class="row">${g.pendiente > 0 ? '<button class="btn go" data-ok>Confirmar pago</button>' : ''}${verif.length ? '<button class="btn warn" data-no>Rechazar comprobante</button>' : ''}</div></article>`);
  c.querySelector('[data-ok]')?.addEventListener('click', () => pagoCuenta(g, 'pagado'));
  c.querySelector('[data-no]')?.addEventListener('click', () => pagoCuenta(g, 'pendiente'));
  return c;
}
function cajaTab(main) {
  const gs = groups();
  const today = new Date().toDateString();
  const cobrado = orders.filter((o) => o.pago === 'pagado' && o.estado !== 'cancelado' && new Date(o.createdAt).toDateString() === today).reduce((s, o) => s + o.total, 0);
  main.appendChild(el(`<div class="sum"><div>Cobrado hoy<strong>${money(cobrado)}</strong></div><div>Cuentas por cobrar<strong>${gs.filter((g) => g.pendiente > 0).length}</strong></div><div>Yappy por verificar<strong>${orders.filter((o) => o.pago === 'verificar').length}</strong></div></div>`));
  const list = gs.filter((g) => (tab === 'cobrar' ? g.pendiente > 0 : g.pendiente === 0));
  const grid = el('<div class="cols"></div>'); list.forEach((g) => grid.appendChild(cuentaCard(g)));
  main.appendChild(list.length ? grid : el('<p class="empty">Nada por aquí todavía.</p>'));
}

function ingredientesTab(main) {
  main.appendChild(el('<p class="sub">Define qué ingredientes puede quitar el cliente y cuánto se cobra por quitarlos. Si no cambias nada, todos se pueden quitar sin costo.</p>'));
  dishes.forEach((d) => {
    const det = el(`<details class="card"><summary>${esc(d.nombre)}</summary></details>`);
    d.ingredientes.forEach((i) => {
      const r = el(`<div class="ingrow"><span>${esc(i.nombre)}</span><label class="chk"><input type="checkbox" ${i.quitable ? 'checked' : ''}> Se puede quitar</label><input class="inp sm" type="number" min="0" max="50" step="0.05" value="${i.costo}" aria-label="Costo por quitar ${esc(i.nombre)}"><button class="btn">Guardar</button></div>`);
      r.querySelector('button').onclick = async (e) => {
        try {
          await api('/api/staff/ingredientes', { method: 'POST', body: JSON.stringify({ platoId: d.id, ingrediente: i.nombre, quitable: r.querySelector('input[type=checkbox]').checked, costo: +r.querySelector('input[type=number]').value }) });
          e.target.textContent = 'Guardado'; setTimeout(() => (e.target.textContent = 'Guardar'), 1200);
        } catch (ex) { fail(ex); }
      };
      det.appendChild(r);
    });
    main.appendChild(det);
  });
}

/* ---------- Render ---------- */
function render(newIds) {
  const main = $('#main'); main.innerHTML = '';
  badges();
  if (tab === 'platos') return platosTab(main);
  if (role === 'cocina') {
    const cols = el('<div class="cols"></div>');
    [['nuevo', 'Nuevos'], ['preparando', 'Preparando'], ['listo', 'Listos']].forEach(([k, label]) => {
      const list = orders.filter((o) => o.estado === k).reverse();
      const col = el(`<section class="col"><h2>${label} <span class="n">${list.length}</span></h2></section>`);
      list.forEach((o) => col.appendChild(cocinaCard(o, newIds.has(o.id))));
      if (!list.length) col.appendChild(el('<p class="empty">Sin pedidos.</p>'));
      cols.appendChild(col);
    });
    return main.appendChild(cols);
  }
  if (role === 'mesero') return tab === 'llamados' ? llamadosTab(main) : tab === 'entregar' ? entregarTab(main) : tomarTab(main);
  if (tab === 'ingredientes') return ingredientesTab(main);
  cajaTab(main);
}

document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(new Set()); });
$('#logout').onclick = logout;
$('#gate form').addEventListener('submit', async (e) => {
  e.preventDefault(); pin = $('#pin').value.trim();
  try { await api('/api/staff/login', { method: 'POST', body: JSON.stringify({ role: role === 'caja' ? 'admin' : 'staff' }) }); sessionStorage.setItem(KEY, pin); start(); }
  catch { $('#gateErr').textContent = 'PIN incorrecto.'; }
});
function start() { $('#gate').hidden = true; $('#app').hidden = false; first = true; load(true); clearInterval(start.t); start.t = setInterval(() => !document.hidden && load(), 3000); }
if (pin) api('/api/staff/login', { method: 'POST', body: JSON.stringify({ role: role === 'caja' ? 'admin' : 'staff' }) }).then(start).catch(() => {});
