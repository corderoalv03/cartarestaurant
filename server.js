const express = require('express');
const path = require('path');
const { restaurante, platos, menus } = require('./lib/menu');
const store = require('./lib/store');

const app = express();
app.use(express.json({ limit: '20kb' }));

const PIN = process.env.STAFF_PIN || '1234';
const ADMIN = process.env.ADMIN_PIN || '4321';
const ESTADOS = ['nuevo', 'preparando', 'listo', 'entregado', 'cancelado'];
const MOTIVOS = ['ayuda', 'pedir', 'cuenta', 'cobro'];

// nivel 1 = cocina/mesero, nivel 2 = administrador (caja)
const nivel = (req) => { const p = req.get('x-staff-pin'); return p && p === ADMIN ? 2 : p && p === PIN ? 1 : 0; };
const need = (n) => (req, res, next) => (nivel(req) >= n ? next() : res.status(401).json({ error: 'PIN incorrecto' }));
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.status) return res.status(e.status).json({ error: e.message });
  console.error(e); res.status(500).json({ error: 'Error del servidor' });
});

const rid = () => Math.random().toString(36).slice(2, 6).toUpperCase() + Date.now().toString(36).slice(-2).toUpperCase();
const calc = (o) => +o.items.filter((i) => !i.anulado).reduce((s, i) => s + (i.precio + (i.extra || 0)) * i.qty, 0).toFixed(2);
const okMesa = (m) => /^\d{1,3}$/.test(String(m ?? '').trim());
const okSesion = (s) => typeof s === 'string' && /^[\w-]{6,64}$/.test(s);

/* ---------- Menú con reglas de ingredientes ---------- */
async function menuPublico() {
  const ag = new Set(await store.getAgotados());
  const cfg = await store.getSetting('ingredientes', {});
  return platos.map((p) => ({
    ...p,
    disponible: !ag.has(p.id),
    ingredientes: p.ingredientes.map((n) => {
      const c = cfg[`${p.id}|${n}`] || {};
      return { nombre: n, quitable: c.quitable !== false, costo: +c.costo || 0 };
    })
  }));
}

function buildLines(items, menu) {
  if (!Array.isArray(items) || !items.length || items.length > 40) throw fail(400, 'Agrega al menos un plato.');
  return items.map((it) => {
    const p = menu.find((x) => x.id === it.id);
    if (!p) throw fail(400, 'Plato no encontrado.');
    if (!p.disponible) throw fail(409, `${p.nombre} se agotó. Quítalo del pedido.`);
    const quitar = [...new Set((Array.isArray(it.quitar) ? it.quitar : []).map(String))];
    let extra = 0;
    for (const n of quitar) {
      const g = p.ingredientes.find((x) => x.nombre === n);
      if (!g || !g.quitable) throw fail(409, `No se puede quitar ${n} de ${p.nombre}.`);
      extra += g.costo;
    }
    return {
      id: p.id, nombre: p.nombre, precio: p.precio, extra: +extra.toFixed(2), quitar,
      qty: Math.min(20, Math.max(1, parseInt(it.qty, 10) || 1)),
      nota: String(it.nota || '').slice(0, 120), anulado: false
    };
  });
}

async function crearPedido({ sesion, mesa, nombre, items, origen }) {
  if (!okMesa(mesa)) throw fail(400, 'La mesa debe ser un número.');
  mesa = String(mesa).trim();
  const lines = buildLines(items, await menuPublico());
  const o = {
    id: rid(), sesion, mesa: String(mesa).slice(0, 20), nombre: String(nombre || '').slice(0, 40),
    items: lines, total: 0, metodo: '', pago: 'pendiente', estado: 'nuevo', yappyRef: '',
    pideCobro: false, origen, createdAt: new Date().toISOString()
  };
  o.total = calc(o);
  await store.saveOrder(o);
  return o;
}

async function crearLlamado({ sesion, mesa, nombre, motivo, extra = {} }) {
  const abierto = (await store.listCalls()).find((c) => c.sesion === sesion && c.motivo === motivo && c.estado === 'pendiente' && (c.ref || '') === (extra.ref || ''));
  if (abierto) return abierto;
  const c = { id: rid(), sesion, mesa: String(mesa || '').slice(0, 20), nombre: String(nombre || '').slice(0, 40), motivo, estado: 'pendiente', createdAt: new Date().toISOString(), ...extra };
  await store.saveCall(c);
  return c;
}

// Sugerencias automáticas: platos disponibles parecidos por ingredientes, categoría y menú
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function similares(p, menu, max = 3) {
  const A = new Set(p.ingredientes.map((i) => norm(i.nombre)));
  return menu
    .filter((d) => d.id !== p.id && d.disponible)
    .map((d) => {
      const B = new Set(d.ingredientes.map((i) => norm(i.nombre)));
      const inter = [...A].filter((x) => B.has(x)).length;
      const uni = new Set([...A, ...B]).size || 1;
      return { d, score: (inter / uni) * 3 + (d.categoria === p.categoria ? 1.5 : 0) + (d.menu === p.menu ? 1 : 0) };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.d);
}
const pedidosDe = async (sesion) => (await store.listOrders()).filter((o) => o.sesion === sesion);

/* ---------- Público (cliente) ---------- */
app.get('/api/menu', wrap(async (req, res) => {
  res.json({ restaurante, menus, platos: await menuPublico(), almacenamiento: store.mode });
}));

app.post('/api/orders', wrap(async (req, res) => {
  const { sesion, mesa, nombre, items } = req.body || {};
  if (!okSesion(sesion)) throw fail(400, 'Sesión inválida. Vuelve a ingresar tu mesa.');
  res.status(201).json(await crearPedido({ sesion, mesa, nombre, items, origen: 'cliente' }));
}));

app.get('/api/cuenta/:sesion', wrap(async (req, res) => {
  if (!okSesion(req.params.sesion)) throw fail(400, 'Sesión inválida');
  res.json((await pedidosDe(req.params.sesion)).reverse());
}));

app.post('/api/cuenta/:sesion/pagar', wrap(async (req, res) => {
  const sesion = req.params.sesion;
  if (!okSesion(sesion)) throw fail(400, 'Sesión inválida');
  const { metodo, referencia } = req.body || {};
  const todos = await pedidosDe(sesion);
  const due = todos.filter((o) => o.pago === 'pendiente' && o.estado !== 'cancelado' && !o.pideCobro);
  if (!due.length) throw fail(400, 'No hay nada por pagar.');
  const ref = String(referencia || '').trim().slice(0, 40);
  if (metodo === 'yappy' && !ref) throw fail(400, 'Escribe el número de confirmación de Yappy.');
  for (const o of due) {
    if (metodo === 'yappy') { o.metodo = 'yappy'; o.yappyRef = ref; o.pago = 'verificar'; }
    else { o.metodo = 'caja'; o.pideCobro = true; }
    await store.saveOrder(o);
  }
  if (metodo !== 'yappy') await crearLlamado({ sesion, mesa: due[0].mesa, nombre: due[0].nombre, motivo: 'cobro' });
  res.json((await pedidosDe(sesion)).reverse());
}));

// El cliente consulta si su llamado sigue pendiente
app.get('/api/calls/:sesion', wrap(async (req, res) => {
  if (!okSesion(req.params.sesion)) throw fail(400, 'Sesión inválida');
  res.json((await store.listCalls()).filter((c) => c.sesion === req.params.sesion && c.estado === 'pendiente'));
}));

app.post('/api/calls', wrap(async (req, res) => {
  const { sesion, mesa, nombre, motivo } = req.body || {};
  if (!okSesion(sesion) || !MOTIVOS.includes(motivo) || !okMesa(mesa)) throw fail(400, 'Datos incompletos.');
  res.status(201).json(await crearLlamado({ sesion, mesa, nombre, motivo }));
}));

/* ---------- Personal ---------- */
app.post('/api/staff/login', (req, res) => {
  const want = (req.body || {}).role === 'admin' ? 2 : 1;
  nivel(req) >= want ? res.json({ ok: true, nivel: nivel(req) }) : res.status(401).json({ error: 'PIN incorrecto' });
});

app.get('/api/staff/orders', need(1), wrap(async (req, res) => res.json(await store.listOrders())));
app.get('/api/staff/menu', need(1), wrap(async (req, res) => res.json(await menuPublico())));
app.get('/api/staff/calls', need(1), wrap(async (req, res) => res.json((await store.listCalls()).filter((c) => c.estado === 'pendiente').reverse())));

app.patch('/api/staff/calls/:id', need(1), wrap(async (req, res) => {
  const c = await store.getCall(req.params.id);
  if (!c) throw fail(404, 'Llamado no encontrado');
  c.estado = 'atendida'; c.atendidaAt = new Date().toISOString();
  await store.saveCall(c); res.json(c);
}));

// El mesero toma un pedido manual
app.post('/api/staff/orders', need(1), wrap(async (req, res) => {
  const { mesa, nombre, items } = req.body || {};
  const sesion = `mesa-${String(mesa || '').toLowerCase().replace(/[^\w-]/g, '') || 'x'}-${new Date().toISOString().slice(0, 10)}`;
  res.status(201).json(await crearPedido({ sesion, mesa, nombre, items, origen: 'mesero' }));
}));

app.post('/api/staff/platos/:id', need(1), wrap(async (req, res) => {
  if (!platos.some((p) => p.id === req.params.id)) throw fail(404, 'Plato no encontrado');
  await store.setAgotado(req.params.id, Boolean((req.body || {}).agotado));
  res.json({ ok: true });
}));

app.patch('/api/staff/orders/:id', need(1), wrap(async (req, res) => {
  const o = await store.getOrder(req.params.id);
  if (!o) throw fail(404, 'Pedido no encontrado');
  const { estado, pago, anularItem, motivo } = req.body || {};
  const why = String(motivo || 'Sin ingredientes').slice(0, 80);
  const antes = o.items.map((i) => i.anulado);
  if (estado) {
    if (!ESTADOS.includes(estado)) throw fail(400, 'Estado inválido');
    if (estado === 'entregado' && o.estado !== 'listo') throw fail(409, 'Solo se entrega un pedido que ya está listo.');
    o.estado = estado;
    if (estado === 'cancelado') o.items.forEach((i) => { if (!i.anulado) { i.anulado = true; i.motivo = why; } });
  }
  if (pago) {
    if (nivel(req) < 2) throw fail(401, 'Solo caja puede cambiar pagos');
    if (!['pendiente', 'verificar', 'pagado'].includes(pago)) throw fail(400, 'Pago inválido');
    o.pago = pago;
  }
  if (Number.isInteger(anularItem) && o.items[anularItem] && !o.items[anularItem].anulado) {
    o.items[anularItem].anulado = true; o.items[anularItem].motivo = why;
    if (o.items.every((i) => i.anulado)) o.estado = 'cancelado';
  }
  o.total = calc(o);
  o.reembolsoPendiente = o.pago === 'pagado' && o.items.some((i) => i.anulado);
  o.updatedAt = new Date().toISOString();

  // Lo que cocina anula no lo decide cocina: la web propone alternativas y avisa al mesero y al cliente
  const nuevos = o.items.map((it, i) => ({ it, i })).filter(({ it, i }) => it.anulado && !antes[i]);
  if (nuevos.length) {
    const menu = await menuPublico();
    nuevos.forEach(({ it }) => { const p = menu.find((x) => x.id === it.id); it.sugerencias = p ? similares(p, menu).map((d) => d.id) : []; });
    const sug = [...new Set(nuevos.flatMap(({ it }) => it.sugerencias))].slice(0, 4)
      .map((id) => { const d = menu.find((x) => x.id === id); return { id: d.id, nombre: d.nombre, precio: d.precio }; });
    await crearLlamado({
      sesion: o.sesion, mesa: o.mesa, nombre: o.nombre, motivo: 'sustituir',
      extra: { ref: `${o.id}:${nuevos.map((n) => n.i).join(',')}`, pedidoId: o.id, plato: nuevos.map((n) => n.it.nombre).join(', '), cantidad: nuevos[0].it.qty, sugerencias: sug }
    });
  }
  await store.saveOrder(o);
  res.json(o);
}));

/* ---------- Administrador (caja) ---------- */
// Confirma o rechaza el pago de toda la cuenta de una mesa/sesión
app.post('/api/staff/cuenta/:sesion/pago', need(2), wrap(async (req, res) => {
  const { pago } = req.body || {};
  if (!['pagado', 'pendiente'].includes(pago)) throw fail(400, 'Pago inválido');
  const orders = await pedidosDe(req.params.sesion);
  for (const o of orders) {
    if (o.estado === 'cancelado') continue;
    if (pago === 'pagado' && o.pago !== 'pagado') { o.pago = 'pagado'; o.pideCobro = false; await store.saveOrder(o); }
    if (pago === 'pendiente' && o.pago === 'verificar') { o.pago = 'pendiente'; o.yappyRef = ''; o.pideCobro = false; await store.saveOrder(o); }
  }
  if (pago === 'pagado') {
    for (const c of await store.listCalls())
      if (c.sesion === req.params.sesion && c.estado === 'pendiente' && ['cobro', 'cuenta'].includes(c.motivo)) { c.estado = 'atendida'; await store.saveCall(c); }
  }
  res.json((await pedidosDe(req.params.sesion)).reverse());
}));

// Reglas por ingrediente: si el cliente puede quitarlo y cuánto cuesta
app.post('/api/staff/ingredientes', need(2), wrap(async (req, res) => {
  const { platoId, ingrediente, quitable, costo } = req.body || {};
  const p = platos.find((x) => x.id === platoId);
  if (!p || !p.ingredientes.includes(ingrediente)) throw fail(404, 'Ingrediente no encontrado');
  const cfg = await store.getSetting('ingredientes', {});
  cfg[`${platoId}|${ingrediente}`] = { quitable: Boolean(quitable), costo: Math.min(50, Math.max(0, +costo || 0)) };
  await store.setSetting('ingredientes', cfg);
  res.json({ ok: true });
}));

/* ---------- Local: sirve /public (en Vercel lo sirve la plataforma) ---------- */
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Carta lista en http://localhost:${port}  (datos: ${store.mode})`));
}
module.exports = app;
