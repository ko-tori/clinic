-- Support ranked preferred positions (1st, 2nd, 3rd, ... choice) on public.players
-- Keeps preferred_position synced to preferred_positions[1] for backward compatibility

alter table public.players
  add column if not exists preferred_positions text[] not null default '{}'::text[];

update public.players
set preferred_positions = array[preferred_position]
where preferred_position is not null
  and cardinality(preferred_positions) = 0;

create or replace function public.update_my_preferred_positions(p_positions text[])
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_phone text;
  v_allowed text[] := array[
    'Setter',
    'Outside Hitter',
    'Opposite',
    'Middle Blocker',
    'Libero / DS'
  ];
  v_raw text;
  v_clean text[] := '{}'::text[];
  v_primary text := null;
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'You must be logged in to update your preferred positions.');
  end if;

  if p_positions is not null then
    foreach v_raw in array p_positions loop
      v_raw := nullif(trim(coalesce(v_raw, '')), '');
      if v_raw is null or lower(v_raw) = 'no preference' then
        continue;
      end if;
      if not (v_raw = any(v_allowed)) then
        return jsonb_build_object('ok', false, 'error', 'Invalid preferred position: ' || v_raw);
      end if;
      if not (v_raw = any(v_clean)) then
        v_clean := array_append(v_clean, v_raw);
      end if;
    end loop;
  end if;

  if cardinality(v_clean) > 0 then
    v_primary := v_clean[1];
  end if;

  insert into public.players (phone, name, skill_level, preferred_position, preferred_positions)
  values (v_phone, '', 'Beginner', v_primary, v_clean)
  on conflict (phone) do update
    set preferred_position = excluded.preferred_position,
        preferred_positions = excluded.preferred_positions,
        updated_at = now();

  insert into public.clinic_player_profiles (player_phone)
  values (v_phone)
  on conflict (player_phone) do nothing;

  return jsonb_build_object(
    'ok', true,
    'preferred_position', v_primary,
    'preferred_positions', v_clean
  );
end;
$function$;

create or replace function public.update_my_preferred_position(p_position text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_pos text := nullif(trim(coalesce(p_position, '')), '');
begin
  if v_pos is null or lower(v_pos) = 'no preference' then
    return public.update_my_preferred_positions('{}'::text[]);
  end if;
  return public.update_my_preferred_positions(array[v_pos]);
end;
$function$;

grant execute on function public.update_my_preferred_positions(text[]) to authenticated;
