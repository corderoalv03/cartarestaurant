// Capa de datos: Supabase si hay variables de entorno; si no, memoria (se pierde al reiniciar).
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_KEY;
const useSb = Boolean(URL_ && KEY);

async function sb(path, opt = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    ...opt,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(opt.headers || {}) }
  });
  if (!r.ok) throw new Error(await r.text());
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const UPSERT = { Prefer: 'resolution=merge-duplicates,return=minimal' };

const mem = (globalThis.__cartaStore2 ||= {
  orders: new Map(), calls: new Map(), agotados: new Set(), settings: new Map()
});

// "orders" y "calls" guardan documentos JSON con id y createdAt
async function saveDoc(table, d) {
  if (!useSb) { mem[table].set(d.id, d); return; }
  await sb(table, { method: 'POST', headers: UPSERT, body: JSON.stringify({ id: d.id, data: d, created_at: d.createdAt }) });
}
async function getDoc(table, id) {
  if (!useSb) return mem[table].get(id) || null;
  const r = await sb(`${table}?id=eq.${encodeURIComponent(id)}&select=data`);
  return r[0]?.data || null;
}
async function listDocs(table) {
  if (!useSb) return [...mem[table].values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (await sb(`${table}?select=data&order=created_at.desc&limit=300`)).map((r) => r.data);
}

module.exports = {
  mode: useSb ? 'supabase' : 'memoria',
  saveOrder: (o) => saveDoc('orders', o), getOrder: (id) => getDoc('orders', id), listOrders: () => listDocs('orders'),
  saveCall: (c) => saveDoc('calls', c), getCall: (id) => getDoc('calls', id), listCalls: () => listDocs('calls'),

  async getAgotados() {
    if (!useSb) return [...mem.agotados];
    return (await sb('availability?agotado=eq.true&select=id')).map((r) => r.id);
  },
  async setAgotado(id, agotado) {
    if (!useSb) { agotado ? mem.agotados.add(id) : mem.agotados.delete(id); return; }
    await sb('availability', { method: 'POST', headers: UPSERT, body: JSON.stringify({ id, agotado }) });
  },
  async getSetting(key, def) {
    if (!useSb) return mem.settings.has(key) ? mem.settings.get(key) : def;
    const r = await sb(`settings?key=eq.${encodeURIComponent(key)}&select=value`);
    return r[0] ? r[0].value : def;
  },
  async setSetting(key, value) {
    if (!useSb) { mem.settings.set(key, value); return; }
    await sb('settings', { method: 'POST', headers: UPSERT, body: JSON.stringify({ key, value }) });
  }
};
