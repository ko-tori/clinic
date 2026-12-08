-- ============================================================================
-- Clinic Admin Audit Log Migration
--
-- Immutable, append-only audit log recording all actions performed by clinic
-- admins and session hosts in the Clinic Admin dashboard.
-- ============================================================================

create table if not exists public.clinic_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text,
  actor_email text,
  actor_phone text,
  actor_role text not null default 'admin' check (actor_role in ('admin', 'host')),
  category text not null check (category in ('session', 'signup', 'lottery', 'player', 'promotion', 'admin')),
  action text not null,
  target_type text,
  target_id text,
  target_label text,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_clinic_audit_logs_created_at
  on public.clinic_audit_logs (created_at desc);

create index if not exists idx_clinic_audit_logs_category_created
  on public.clinic_audit_logs (category, created_at desc);

create index if not exists idx_clinic_audit_logs_actor_user_id
  on public.clinic_audit_logs (actor_user_id);

alter table public.clinic_audit_logs enable row level security;

-- Read-only for full clinic admins; no direct client INSERT/UPDATE/DELETE
drop policy if exists "clinic_admins_read_audit_logs" on public.clinic_audit_logs;
create policy "clinic_admins_read_audit_logs" on public.clinic_audit_logs
  for select to authenticated
  using (public.is_clinic_admin());

grant select on table public.clinic_audit_logs to authenticated;

-- Server-side audit writer that resolves actor identity from the authenticated session
create or replace function public.log_clinic_audit_event(
  p_category text,
  p_action text,
  p_summary text,
  p_target_type text default null,
  p_target_id text default null,
  p_target_label text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean;
  v_is_host boolean;
  v_role text;
  v_auth_phone text;
  v_actor_name text;
  v_actor_email text;
  v_actor_phone text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  v_is_admin := public.is_clinic_admin();
  v_is_host := public.is_any_clinic_host();

  if not (v_is_admin or v_is_host) then
    return jsonb_build_object('ok', false, 'error', 'Not authorized.');
  end if;

  v_role := case when v_is_admin then 'admin' else 'host' end;
  v_auth_phone := public.get_authenticated_player_phone();

  if v_is_admin then
    select a.name, a.email, a.player_phone
    into v_actor_name, v_actor_email, v_actor_phone
    from public.clinic_admins a
    where a.user_id = v_uid
       or (v_auth_phone is not null and a.player_phone = v_auth_phone)
    order by (a.user_id = v_uid) desc
    limit 1;
  end if;

  if v_actor_phone is null then
    v_actor_phone := v_auth_phone;
  end if;

  if v_actor_email is null then
    select u.email into v_actor_email
    from auth.users u
    where u.id = v_uid;
  end if;

  if (v_actor_name is null or trim(v_actor_name) = '') and v_actor_phone is not null then
    select p.name into v_actor_name
    from public.players p
    where p.phone = v_actor_phone;
  end if;

  insert into public.clinic_audit_logs (
    actor_user_id,
    actor_name,
    actor_email,
    actor_phone,
    actor_role,
    category,
    action,
    target_type,
    target_id,
    target_label,
    summary,
    metadata
  ) values (
    v_uid,
    nullif(trim(coalesce(v_actor_name, '')), ''),
    nullif(trim(coalesce(v_actor_email, '')), ''),
    nullif(trim(coalesce(v_actor_phone, '')), ''),
    v_role,
    p_category,
    p_action,
    p_target_type,
    p_target_id,
    p_target_label,
    coalesce(nullif(trim(p_summary), ''), p_action),
    coalesce(p_metadata, '{}'::jsonb)
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.log_clinic_audit_event(text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_clinic_audit_event(text, text, text, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
