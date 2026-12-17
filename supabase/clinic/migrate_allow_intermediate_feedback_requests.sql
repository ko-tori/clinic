-- Allow Intermediate players (as well as Beginners) to request coach feedback
-- via request_intermediate_promotion(p_note)

create or replace function public.request_intermediate_promotion(p_note text default ''::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_phone text;
  v_player record;
  v_existing record;
  v_created record;
  v_clean_note text := left(trim(coalesce(p_note, '')), 500);
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'You must be logged in to request coach feedback.');
  end if;

  select phone, name, skill_level
  into v_player
  from public.players
  where phone = v_phone;

  if v_player.phone is null or length(trim(coalesce(v_player.name, ''))) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Please set your full name before requesting coach feedback.');
  end if;

  select * into v_existing
  from public.clinic_promotion_requests
  where player_phone = v_phone
    and status = 'pending'
  limit 1;

  if v_existing.id is not null then
    return jsonb_build_object(
      'ok', true,
      'already_pending', true,
      'request', to_jsonb(v_existing)
    );
  end if;

  insert into public.clinic_promotion_requests (player_phone, status, player_note)
  values (v_phone, 'pending', v_clean_note)
  returning * into v_created;

  return jsonb_build_object(
    'ok', true,
    'already_pending', false,
    'request', to_jsonb(v_created)
  );
end;
$function$;
