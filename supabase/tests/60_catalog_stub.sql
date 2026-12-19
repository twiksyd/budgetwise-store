-- Local stand-ins for the XOB-owned catalog tables and the Store catalog
-- objects 0039 builds on. Column names, defaults and foreign keys mirror the
-- live schema (read from PostgREST's OpenAPI on 2026-12-19); load after
-- 00_supabase_stub.sql. Throwaway local databases only.

create table public.profiles (id uuid primary key);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  name text not null,
  category text,
  color text default '#22c55e',
  created_at timestamptz default now(),
  is_discounted boolean not null default false,
  icon_url text,
  sort_order integer not null default 0,
  aliases text[] not null default '{}',
  availability_status text not null default 'available'
);

create table public.gamepasses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  game_id uuid references public.games (id),
  name text not null,
  robux_amount integer not null,
  competitor_price numeric default 0,
  your_price numeric default 0,
  robux_rate numeric default 240,
  your_cost numeric default 0,
  profit numeric default 0,
  status text default 'Okay',
  suggested_lower_price numeric default 0,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  availability_status text not null default 'available',
  icon_url text,
  product_type text,
  section_order integer not null default 0
);

-- XOB order lines reference products; ON DELETE SET NULL is why a hard
-- delete would silently strip history.
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid,
  gamepass_id uuid references public.gamepasses (id) on delete set null,
  gamepass_name text not null,
  game_name text,
  robux_amount integer not null,
  selling_price numeric not null,
  cost numeric not null default 0,
  profit numeric not null default 0
);
alter table public.orders
  add constraint orders_gamepass_fk foreign key (gamepass_id) references public.gamepasses (id);

create table public.product_artwork_overrides (
  gamepass_id uuid primary key references public.gamepasses (id) on delete cascade,
  source text not null,
  icon_url text,
  game_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 0012 audit log + 0017's action list.
create table public.storefront_presentation_audit_log (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  admin_user_id uuid references auth.users (id) on delete set null,
  admin_email text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint storefront_presentation_audit_log_action_check check (
    action in (
      'update_game_order', 'update_featured_games', 'reset_game_order',
      'update_product_layout', 'reset_product_layout',
      'update_product_display_name', 'reset_product_display_name',
      'update_game_card_accent', 'reset_game_card_accent'
    )
  )
);
alter table public.storefront_presentation_audit_log enable row level security;

-- 0014 display names + the store_gamepasses view customers read.
create table public.store_product_display_names (
  gamepass_id uuid primary key references public.gamepasses (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  display_name text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create view public.store_gamepasses as
select gp.id, gp.game_id, gp.name, gp.robux_amount, gp.your_price as price,
       gp.availability_status, dn.display_name
from public.gamepasses gp
left join public.store_product_display_names dn on dn.gamepass_id = gp.id
where gp.is_active = true and gp.availability_status <> 'hidden';

revoke all on public.games, public.gamepasses, public.order_items from anon, authenticated;
grant select on public.store_gamepasses to anon;
