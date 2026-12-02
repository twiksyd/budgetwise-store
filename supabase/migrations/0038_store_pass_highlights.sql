create table public.store_pass_highlights (
  gamepass_id uuid primary key references public.gamepasses(id) on delete cascade,
  mode text not null check (mode in ('new','best-value','standard'))
);
alter table public.store_pass_highlights enable row level security;
revoke all on public.store_pass_highlights from public, anon, authenticated;
grant select on public.store_pass_highlights to anon, authenticated;
grant select, insert, update, delete on public.store_pass_highlights to service_role;
create policy "Visible product highlights" on public.store_pass_highlights for select to anon, authenticated
using (exists (select 1 from public.store_gamepasses p where p.id = gamepass_id));
