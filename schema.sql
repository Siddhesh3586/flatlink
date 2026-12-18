-- FlatLink — Supabase PostgreSQL schema (Phase 1 migration)
-- Run in Supabase SQL editor. RLS: agents access only their own rows.

create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'agent' check (role in ('super_admin','agent','builder')),
  full_name text, business_name text, whatsapp_number text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.pricing_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, price_inr int not null, property_limit int,
  features jsonb not null default '[]', created_at timestamptz not null default now()
);
insert into public.pricing_plans (name, price_inr, property_limit) values
  ('Free',0,2),('Starter',299,20),('Professional',699,100),('Business',1499,null)
on conflict (name) do nothing;

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.profiles(id) on delete cascade,
  agent_phone text, source_message_id text unique,
  slug text not null unique, title text not null, description text,
  property_type text, listing_type text check (listing_type in ('Sale','Rent')),
  price bigint, location text, city text, state text, address text,
  bedrooms numeric, bathrooms int, balconies int,
  carpet_area int, built_up_area int, floor int, total_floors int,
  furnishing text, parking boolean default false,
  amenities text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','published','sold','rented','archived')),
  views int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index properties_agent_idx on public.properties(agent_id);
create index properties_status_idx on public.properties(status);

create table public.property_images (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  url text not null, sort_order int not null default 0, is_cover boolean default false,
  created_at timestamptz not null default now()
);

create table public.whatsapp_integrations (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.profiles(id) on delete cascade,
  phone_number_id text, business_account_id text, status text default 'setup_required',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.whatsapp_messages (
  id text primary key,               -- Meta message id: duplicate-webhook protection
  from_number text, type text, body text, media_id text,
  status text default 'received', created_at timestamptz not null default now()
);

create table public.processing_jobs (
  id uuid primary key default gen_random_uuid(),
  message_id text references public.whatsapp_messages(id),
  status text default 'queued', error text, attempts int default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete cascade,
  agent_id uuid references public.profiles(id) on delete cascade,
  customer_name text, phone text, message text,
  status text default 'new' check (status in ('new','contacted','interested','converted','closed')),
  created_at timestamptz not null default now()
);
create index leads_agent_idx on public.leads(agent_id);

create table public.property_analytics (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete cascade,
  event text check (event in ('view','whatsapp_click','call_click','share_click')),
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.profiles(id) on delete cascade,
  plan_id uuid references public.pricing_plans(id),
  status text default 'active', current_period_end timestamptz,
  razorpay_subscription_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.profiles(id),
  razorpay_payment_id text unique, amount_inr int, status text,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid, action text, entity text, entity_id text, meta jsonb,
  created_at timestamptz not null default now()
);

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.property_images enable row level security;
alter table public.leads enable row level security;
alter table public.subscriptions enable row level security;
alter table public.whatsapp_integrations enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "agents manage own properties" on public.properties
  for all using (auth.uid() = agent_id) with check (auth.uid() = agent_id);
create policy "public reads published properties" on public.properties
  for select using (status = 'published');
create policy "agents manage own images" on public.property_images
  for all using (exists (select 1 from public.properties p where p.id = property_id and p.agent_id = auth.uid()));
create policy "public reads images of published" on public.property_images
  for select using (exists (select 1 from public.properties p where p.id = property_id and p.status = 'published'));
create policy "agents see own leads" on public.leads
  for select using (auth.uid() = agent_id);
create policy "anyone can enquire" on public.leads
  for insert with check (true);
create policy "own subscription" on public.subscriptions
  for select using (auth.uid() = agent_id);
create policy "own whatsapp integration" on public.whatsapp_integrations
  for all using (auth.uid() = agent_id) with check (auth.uid() = agent_id);

-- Storage: create bucket 'property-images' (public read) in Supabase dashboard,
-- then restrict writes to authenticated owners via storage policies.
