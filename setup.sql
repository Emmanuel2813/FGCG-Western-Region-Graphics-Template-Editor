-- Run in Supabase: SQL Editor > New query > paste all > Run.
-- Safe to run on a new project, on top of the earlier version of this script, or again later.

create table if not exists public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  role text not null check (role in ('owner','admin','editor','viewer')),
  created_at timestamptz not null default now()
);
create table if not exists public.templates (
  id uuid primary key, name text not null, design jsonb not null, updated_at timestamptz not null default now()
);
alter table public.templates add column if not exists listed boolean not null default false;
create table if not exists public.records (
  id uuid primary key,
  template_id uuid not null,
  template_name text not null check (char_length(template_name) <= 200),
  answers jsonb not null check (pg_column_size(answers) <= 20000),
  design_path text not null check (char_length(design_path) <= 200),
  created_at timestamptz not null default now()
);

-- Remove the earlier rules. Earlier admins become owners.
drop policy if exists "anyone reads templates" on public.templates;
drop policy if exists "admin adds templates" on public.templates;
drop policy if exists "admin edits templates" on public.templates;
drop policy if exists "admin removes templates" on public.templates;
drop policy if exists "anyone adds a record" on public.records;
drop policy if exists "admin reads records" on public.records;
drop policy if exists "admin removes records" on public.records;
drop policy if exists "admin uploads template files" on storage.objects;
drop policy if exists "anyone uploads record files" on storage.objects;
drop policy if exists "admin reads record files" on storage.objects;
drop policy if exists "admin removes record files" on storage.objects;
do $$ begin
  if to_regclass('public.admins') is not null then
    insert into public.staff (user_id, email, role)
      select u.id, u.email, 'owner' from public.admins a join auth.users u on u.id = a.user_id on conflict do nothing;
    drop function if exists public.is_admin();
    drop table public.admins;
  end if;
end $$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as
$$ select coalesce((select role from public.staff where user_id = auth.uid()), '') $$;

-- A shared link opens exactly one template, without letting visitors list the others.
create or replace function public.get_template(tid uuid) returns setof public.templates
language sql stable security definer set search_path = '' as
$$ select * from public.templates where id = tid $$;

create or replace function public.template_exists(tid uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.templates where id = tid) $$;

-- Managing people. Owners manage everyone; admins manage editors and viewers only.
create or replace function public.check_staff_change(old_role text, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare me text := public.my_role();
begin
  if me = 'owner' then return; end if;
  if me = 'admin' and coalesce(old_role, 'viewer') in ('editor','viewer') and coalesce(new_role, 'viewer') in ('editor','viewer') then return; end if;
  raise exception 'You do not have permission to do that.';
end $$;

create or replace function public.add_staff(p_email text, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  perform public.check_staff_change(null, p_role);
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'No account exists for that email.'; end if;
  if exists (select 1 from public.staff where user_id = uid) then raise exception 'That person is already on the team.'; end if;
  insert into public.staff (user_id, email, name, role) values (uid, lower(p_email), p_name, p_role);
end $$;

create or replace function public.update_staff(p_user uuid, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  lock table public.staff in share row exclusive mode;
  select role into old from public.staff where user_id = p_user;
  if old is null then raise exception 'That person is not on the team.'; end if;
  perform public.check_staff_change(old, p_role);
  if old = 'owner' and p_role <> 'owner' and (select count(*) from public.staff where role = 'owner') < 2 then
    raise exception 'There must always be at least one owner.'; end if;
  update public.staff set name = p_name, role = p_role where user_id = p_user;
end $$;

create or replace function public.remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  lock table public.staff in share row exclusive mode;
  select role into old from public.staff where user_id = p_user;
  if old is null then return; end if;
  perform public.check_staff_change(old, null);
  if old = 'owner' and (select count(*) from public.staff where role = 'owner') < 2 then
    raise exception 'There must always be at least one owner.'; end if;
  delete from public.staff where user_id = p_user;
end $$;

revoke execute on function public.check_staff_change(text, text) from public, anon, authenticated;

alter table public.staff enable row level security;
alter table public.templates enable row level security;
alter table public.records enable row level security;

drop policy if exists "see team" on public.staff;
create policy "see team" on public.staff for select using (user_id = auth.uid() or public.my_role() in ('owner','admin'));

drop policy if exists "read templates" on public.templates;
drop policy if exists "add templates" on public.templates;
drop policy if exists "edit templates" on public.templates;
drop policy if exists "remove templates" on public.templates;
create policy "read templates" on public.templates for select using (listed or public.my_role() <> '');
create policy "add templates" on public.templates for insert with check (public.my_role() in ('owner','admin','editor'));
create policy "edit templates" on public.templates for update
  using (public.my_role() in ('owner','admin','editor')) with check (public.my_role() in ('owner','admin','editor'));
create policy "remove templates" on public.templates for delete using (public.my_role() in ('owner','admin'));

drop policy if exists "add record" on public.records;
drop policy if exists "read records" on public.records;
drop policy if exists "remove records" on public.records;
create policy "add record" on public.records for insert with check (public.template_exists(template_id));
create policy "read records" on public.records for select using (public.my_role() in ('owner','admin','viewer'));
create policy "remove records" on public.records for delete using (public.my_role() in ('owner','admin'));

grant select on public.templates to anon, authenticated;
grant insert, update, delete on public.templates to authenticated;
grant insert on public.records to anon, authenticated;
grant select, delete on public.records to authenticated;
grant select on public.staff to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('templates', 'templates', true,  15728640, array['image/png','image/jpeg','image/webp','image/svg+xml']),
  ('records',   'records',   false,  8388608, array['image/png','image/jpeg'])
  on conflict (id) do nothing;

drop policy if exists "staff upload template files" on storage.objects;
drop policy if exists "upload record files" on storage.objects;
drop policy if exists "read record files" on storage.objects;
drop policy if exists "remove record files" on storage.objects;
create policy "staff upload template files" on storage.objects for insert
  with check (bucket_id = 'templates' and public.my_role() in ('owner','admin','editor'));
create policy "upload record files" on storage.objects for insert with check (bucket_id = 'records');
create policy "read record files" on storage.objects for select
  using (bucket_id = 'records' and public.my_role() in ('owner','admin','viewer'));
create policy "remove record files" on storage.objects for delete
  using (bucket_id = 'records' and public.my_role() in ('owner','admin'));
