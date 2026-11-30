-- =====================================================================
-- CAMPUS PULSE — schema.sql (версия 1, ДО миграции status)
-- Выполнить целиком в Supabase Dashboard -> SQL Editor.
-- =====================================================================

-- ---------- Таблицы ----------
create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  creator_id  uuid not null default auth.uid()
              references auth.users (id) on delete cascade,
  title       text not null,
  description text not null,
  category    text not null,
  starts_at   timestamptz not null,
  location    text not null,
  cover_style text not null default 'blue',
  created_at  timestamptz not null default now(),
  constraint events_title_len    check (char_length(title) between 5 and 80),
  constraint events_desc_len     check (char_length(description) between 15 and 600),
  constraint events_location_len check (char_length(location) between 2 and 120),
  constraint events_category_check
    check (category in ('Учёба','Спорт','Музыка','Технологии','Кино','Отдых')),
  constraint events_cover_check
    check (cover_style in ('blue','green','orange','purple','pink','dark'))
);

create table if not exists public.event_members (
  event_id  uuid not null references public.events (id) on delete cascade,
  user_id   uuid not null default auth.uid()
            references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  -- составной PK: одна пара (событие, пользователь) = максимум одна строка
  primary key (event_id, user_id)
);

create index if not exists events_starts_at_idx on public.events (starts_at);
create index if not exists events_creator_idx   on public.events (creator_id);
create index if not exists event_members_user_idx on public.event_members (user_id);

-- ---------- Триггер: дата события не в прошлом ----------
create or replace function public.events_validate_time()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.starts_at <= now() then
    raise exception 'Дата события должна быть в будущем';
  end if;
  if tg_op = 'UPDATE' and new.starts_at is distinct from old.starts_at
     and new.starts_at <= now() then
    raise exception 'Дата события должна быть в будущем';
  end if;
  return new;
end $$;

drop trigger if exists events_validate_time on public.events;
create trigger events_validate_time
  before insert or update on public.events
  for each row execute function public.events_validate_time();

-- ---------- Триггер: проверка записи на уровне БД ----------
-- SECURITY DEFINER: функция видит событие, даже если RLS скрыл его от пользователя.
create or replace function public.event_members_validate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_starts timestamptz;
begin
  select starts_at into v_starts from public.events where id = new.event_id;
  if not found then
    raise exception 'Событие не найдено';
  end if;
  if v_starts <= now() then
    raise exception 'Нельзя записаться на прошедшее событие';
  end if;
  return new;
end $$;

drop trigger if exists event_members_validate on public.event_members;
create trigger event_members_validate
  before insert on public.event_members
  for each row execute function public.event_members_validate();

-- ---------- Счётчики участников (без раскрытия персональных данных) ----------
create or replace function public.get_member_counts()
returns table (event_id uuid, members_count bigint)
language sql stable security definer set search_path = '' as $$
  select m.event_id, count(*)::bigint
  from public.event_members m
  join public.events e on e.id = m.event_id
  group by m.event_id;
$$;

revoke execute on function public.get_member_counts() from public;
grant  execute on function public.get_member_counts() to anon, authenticated;

-- ---------- RLS ----------
alter table public.events        enable row level security;
alter table public.event_members enable row level security;

-- ---------- GRANT: минимум прав ----------
revoke all on public.events        from anon, authenticated;
revoke all on public.event_members from anon, authenticated;

grant select on public.events to anon, authenticated;
grant insert, delete on public.events to authenticated;
-- UPDATE только по перечисленным колонкам: id и creator_id изменить нельзя
grant update (title, description, category, starts_at, location, cover_style)
  on public.events to authenticated;

grant select, insert, delete on public.event_members to authenticated;
-- UPDATE на event_members не выдан вообще

-- ---------- Политики events ----------
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select to anon, authenticated using (true);

drop policy if exists events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated
  with check (creator_id = (select auth.uid()));

drop policy if exists events_update on public.events;
create policy events_update on public.events
  for update to authenticated
  using      (creator_id = (select auth.uid()))
  with check (creator_id = (select auth.uid()));

drop policy if exists events_delete on public.events;
create policy events_delete on public.events
  for delete to authenticated
  using (creator_id = (select auth.uid()));

-- ---------- Политики event_members ----------
-- Пользователь видит и меняет только СВОИ записи.
drop policy if exists members_select on public.event_members;
create policy members_select on public.event_members
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists members_insert on public.event_members;
create policy members_insert on public.event_members
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists members_delete on public.event_members;
create policy members_delete on public.event_members
  for delete to authenticated using (user_id = (select auth.uid()));
