-- Ejecuta esto en Supabase > SQL Editor
create table if not exists orders (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists calls (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists availability (
  id text primary key,
  agotado boolean not null default false
);
create table if not exists settings (
  key text primary key,
  value jsonb not null
);
-- Usa la clave service_role en SUPABASE_KEY (solo en el servidor, nunca en el navegador).
alter table orders enable row level security;
alter table calls enable row level security;
alter table availability enable row level security;
alter table settings enable row level security;
