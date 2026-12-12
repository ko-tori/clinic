-- ============================================================================
-- Clinic Feedback Submissions Migration
--
-- Adds public.clinic_feedback table for general clinic feedback submitted via
-- the Clinic Extras -> Feedback form, plus a safe SECURITY DEFINER RPC for
-- public/authenticated submissions and admin-only RLS for reading & managing.
-- ============================================================================

create table if not exists public.clinic_feedback (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'general'
    check (category in ('general', 'drills', 'format', 'website', 'other')),
  rating smallint
    check (rating is null or (rating >= 1 and rating <= 5)),
  message text not null
    check (length(trim(message)) > 0 and length(message) <= 4000),
  submitter_name text,
  player_phone text references public.players(phone) on delete set null,
  is_anonymous boolean not null default false,
  is_reviewed boolean not null default false,
  reviewed_at timestamptz,
  reviewed_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists idx_clinic_feedback_created_at
  on public.clinic_feedback (created_at desc);

create index if not exists idx_clinic_feedback_reviewed_created
  on public.clinic_feedback (is_reviewed, created_at desc);

create index if not exists idx_clinic_feedback_player_phone
  on public.clinic_feedback (player_phone);

alter table public.clinic_feedback enable row level security;

-- Admin-only read, update, and delete; no direct client INSERT (use RPC)
drop policy if exists "clinic_admins_all_feedback" on public.clinic_feedback;
create policy "clinic_admins_all_feedback" on public.clinic_feedback
  for all to authenticated
  using (public.is_clinic_admin())
  with check (public.is_clinic_admin());

revoke all on table public.clinic_feedback from public, anon;
grant select, update, delete on table public.clinic_feedback to authenticated;

-- Public & authenticated submission RPC
create or replace function public.submit_clinic_feedback(
  p_message text,
  p_category text default 'general',
  p_rating integer default null,
  p_submitter_name text default null,
  p_is_anonymous boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text;
  v_category text;
  v_rating smallint;
  v_is_anonymous boolean;
  v_name text;
  v_phone text;
  v_id uuid;
begin
  v_message := trim(coalesce(p_message, ''));
  if length(v_message) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Please enter your feedback before submitting.');
  end if;
  if length(v_message) > 4000 then
    return jsonb_build_object('ok', false, 'error', 'Feedback must be 4,000 characters or fewer.');
  end if;

  v_category := lower(trim(coalesce(p_category, 'general')));
  if v_category not in ('general', 'drills', 'format', 'website', 'other') then
    v_category := 'general';
  end if;

  if p_rating is not null then
    if p_rating < 1 or p_rating > 5 then
      return jsonb_build_object('ok', false, 'error', 'Rating must be between 1 and 5.');
    end if;
    v_rating := p_rating::smallint;
  else
    v_rating := null;
  end if;

  v_is_anonymous := coalesce(p_is_anonymous, false);

  if v_is_anonymous then
    v_name := null;
    v_phone := null;
  else
    v_name := nullif(left(trim(coalesce(p_submitter_name, '')), 120), '');
    v_phone := public.get_authenticated_player_phone();

    -- If signed in and no name passed, fill from players table
    if v_name is null and v_phone is not null then
      select nullif(trim(p.name), '') into v_name
      from public.players p
      where p.phone = v_phone;
    end if;

    -- Treat empty name + not logged in as anonymous
    if v_name is null and v_phone is null then
      v_is_anonymous := true;
    end if;
  end if;

  insert into public.clinic_feedback (
    category,
    rating,
    message,
    submitter_name,
    player_phone,
    is_anonymous
  ) values (
    v_category,
    v_rating,
    v_message,
    v_name,
    v_phone,
    v_is_anonymous
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_id
  );
end;
$$;

revoke execute on function public.submit_clinic_feedback(text, text, integer, text, boolean) from public;
grant execute on function public.submit_clinic_feedback(text, text, integer, text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
