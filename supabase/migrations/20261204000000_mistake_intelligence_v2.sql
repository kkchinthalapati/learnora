-- Phase 3: Mistake Intelligence Engine v2
--
-- Forward-only, additive, idempotent migration on top of 20261005010000_mistake_loop.sql:
-- 1. Widens misconceptions.error_type to distinguish memory, method, incomplete,
--    guess, and uncertain/needs-review alongside concept, misread, calculation, time.
-- 2. Adds misconceptions.reappeared_count (guarded by trigger) so resolved
--    misconceptions that return are tracked explicitly rather than silently
--    losing their prior resolution history.
-- 3. Adds tasks.misconception_id + partial unique index so scheduled check-backs
--    can be surfaced in Plan/Tasks idempotently without duplicate tasks.
--
-- Revert:
--   drop index if exists public.tasks_user_open_misconception_idx;
--   alter table public.tasks drop column if exists misconception_id;
--   alter table public.misconceptions drop column if exists reappeared_count;
--   (plus restore prior misconceptions_error_type_check & functions from 20261005010000_mistake_loop.sql)

alter table public.misconceptions
  add column if not exists reappeared_count integer not null default 0;

alter table public.misconceptions
  drop constraint if exists misconceptions_error_type_check;
alter table public.misconceptions
  add constraint misconceptions_error_type_check
  check (
    error_type is null
    or error_type in (
      'concept',
      'misread',
      'calculation',
      'time',
      'memory',
      'method',
      'incomplete',
      'guess',
      'uncertain'
    )
  );

alter table public.tasks
  add column if not exists misconception_id uuid references public.misconceptions(id) on delete set null;

create unique index if not exists tasks_user_open_misconception_idx
  on public.tasks (user_id, misconception_id)
  where misconception_id is not null and is_done = false;

create or replace function public.apply_misconception_observation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.misconceptions%rowtype;
  observed integer;
  corrected integer;
  eligible boolean;
begin
  select * into cur from public.misconceptions
  where id = new.misconception_id
  for update;
  if not found then
    return new;
  end if;

  select
    count(*) filter (where kind = 'evidence'),
    count(*) filter (where kind = 'correction')
    into observed, corrected
  from public.misconception_observations
  where misconception_id = new.misconception_id;

  if new.kind = 'evidence' then
    update public.misconceptions set
      times_observed = observed,
      times_corrected = corrected,
      last_seen_at = greatest(last_seen_at, new.occurred_at),
      status = 'open',
      resolved_at = null,
      repaired_at = null,
      retest_due_at = null,
      reappeared_count = case
        when cur.status = 'resolved' then cur.reappeared_count + 1
        else cur.reappeared_count
      end,
      excluded_question_keys = case
        when new.question_key is null
          or new.question_key = any(cur.excluded_question_keys)
        then cur.excluded_question_keys
        else array_append(cur.excluded_question_keys, new.question_key)
      end
    where id = new.misconception_id;

  elsif new.kind = 'repair' then
    update public.misconceptions set
      repaired_at = new.occurred_at,
      retest_due_at = case
        when cur.status = 'resolved' then null
        else greatest(coalesce(new.due_at, new.occurred_at),
                      new.occurred_at + interval '2 days')
      end,
      excluded_question_keys = case
        when new.question_key is null
          or new.question_key = any(cur.excluded_question_keys)
        then cur.excluded_question_keys
        else array_append(cur.excluded_question_keys, new.question_key)
      end
    where id = new.misconception_id;

  else
    eligible := cur.status <> 'resolved'
      and cur.repaired_at is not null
      and new.occurred_at >= cur.repaired_at + interval '2 days'
      and new.question_key is not null
      and not (new.question_key = any(cur.excluded_question_keys));

    update public.misconceptions set
      times_observed = observed,
      times_corrected = corrected,
      last_seen_at = greatest(last_seen_at, new.occurred_at),
      status = case
        when cur.status = 'resolved' then 'resolved'
        when eligible then 'resolved'
        else 'improving'
      end,
      resolved_at = case when eligible then new.occurred_at else cur.resolved_at end,
      retest_due_at = case when eligible then null else cur.retest_due_at end
    where id = new.misconception_id;
  end if;

  return new;
end;
$$;

create or replace function public.guard_misconception_loop_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'open';
    new.times_observed := 0;
    new.times_corrected := 0;
    new.reappeared_count := 0;
    new.resolved_at := null;
    new.repaired_at := null;
    new.retest_due_at := null;
    new.excluded_question_keys := '{}';
  else
    new.status := old.status;
    new.times_observed := old.times_observed;
    new.times_corrected := old.times_corrected;
    new.reappeared_count := old.reappeared_count;
    new.resolved_at := old.resolved_at;
    new.repaired_at := old.repaired_at;
    new.retest_due_at := old.retest_due_at;
    new.excluded_question_keys := old.excluded_question_keys;
  end if;
  return new;
end;
$$;

revoke all on function public.apply_misconception_observation() from public, anon, authenticated;
revoke all on function public.guard_misconception_loop_columns() from public, anon, authenticated;
