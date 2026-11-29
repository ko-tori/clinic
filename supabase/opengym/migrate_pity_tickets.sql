-- ============================================================================
-- Migration: Pity Ticket System (+5 customizable on loss, -1 on win)
-- + Historical Lottery Losses & Current Extra Tickets from Overall Attendance
-- Historical lottery misses (magenta cells): 38
-- Players with remaining extra tickets: 9
-- Safe to re-run (idempotent).
-- ============================================================================

begin;

-- 1. Add extra_tickets to player profiles and pity_tickets_gain to sessions
alter table public.opengym_player_profiles
  add column if not exists extra_tickets integer not null default 0 check (extra_tickets >= 0);

alter table public.opengym_sessions
  add column if not exists pity_tickets_gain integer not null default 5 check (pity_tickets_gain >= 0);

-- 2. Import historical lottery misses (magenta "Didn't make lottery" cells) as waitlisted signups
insert into public.opengym_signups (session_id, group_id, player_phone, status)
values
  ('451228af-48f7-5a30-bcad-da97c209fb2f'::uuid, 'd6318048-4b2c-56ef-81df-e40e3713d771'::uuid, '6303452250', 'waitlisted'),
  ('07f8e988-9e17-5296-bdfc-ad62715a08c6'::uuid, '30f70f5a-1fd1-5ff6-bb4a-64218cec5020'::uuid, '6303452250', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '7733798772', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '3129180572', 'waitlisted'),
  ('07f8e988-9e17-5296-bdfc-ad62715a08c6'::uuid, '30f70f5a-1fd1-5ff6-bb4a-64218cec5020'::uuid, '3125323898', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '9493227806', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '2623521889', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '3127214191', 'waitlisted'),
  ('eed95bec-47d5-5be7-b3bd-9005f73bf59b'::uuid, 'b0564ccb-3a15-5844-ae18-ab802c184079'::uuid, '3127300332', 'waitlisted'),
  ('1fc70cfd-9944-5585-a28f-bf59e87a021b'::uuid, '313e9585-1569-59ca-93b2-5b3918b5758e'::uuid, '3128821828', 'waitlisted'),
  ('cf5165ce-3c29-5fdf-bc5b-487a648e5638'::uuid, '1a3a86b8-994e-58a1-aef0-5f597a1b7b3e'::uuid, '3128821828', 'waitlisted'),
  ('6de8cd0e-0540-522c-b342-4207a750de83'::uuid, 'a96b2df4-3eb0-5ea6-8f05-76514a9fa9b8'::uuid, '3128821828', 'waitlisted'),
  ('0617000e-544d-5b89-9005-76570f8976a5'::uuid, '2d160d07-8b9e-5d44-aeab-6f5fe335c6b3'::uuid, '3128821828', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '9565026743', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '2247754753', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '2622320942', 'waitlisted'),
  ('451228af-48f7-5a30-bcad-da97c209fb2f'::uuid, 'd6318048-4b2c-56ef-81df-e40e3713d771'::uuid, '6305127809', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '6305127809', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '3145663221', 'waitlisted'),
  ('cabe0d24-74ad-5cb2-a7c5-80a27167f24b'::uuid, 'c895203c-1afe-59c1-9d55-e4ba808969dd'::uuid, '7088386267', 'waitlisted'),
  ('aa70e37b-2b56-5c16-9d2d-8f2812611083'::uuid, 'ca7541a5-2e5a-57e0-9e96-fc56d779fe6b'::uuid, '3127991777', 'waitlisted'),
  ('aba07334-916a-544d-baf6-07047283241e'::uuid, '8bf26267-aab0-5953-a50d-54e84a9bb8ce'::uuid, '6177844412', 'waitlisted'),
  ('cf5165ce-3c29-5fdf-bc5b-487a648e5638'::uuid, '1a3a86b8-994e-58a1-aef0-5f597a1b7b3e'::uuid, '9172168124', 'waitlisted'),
  ('6de8cd0e-0540-522c-b342-4207a750de83'::uuid, 'a96b2df4-3eb0-5ea6-8f05-76514a9fa9b8'::uuid, '9172168124', 'waitlisted'),
  ('8764b8bc-64ef-52db-ba13-f81b158db9fb'::uuid, 'c1b6ddc7-c82d-54c7-958f-278fff57bc76'::uuid, '9172168124', 'waitlisted'),
  ('40fd87a0-e503-55ed-a1f1-3b5af6fd74aa'::uuid, 'fecfb84e-afba-5177-8e3f-757c9eb3dc29'::uuid, '9172168124', 'waitlisted'),
  ('0617000e-544d-5b89-9005-76570f8976a5'::uuid, '2d160d07-8b9e-5d44-aeab-6f5fe335c6b3'::uuid, '9172168124', 'waitlisted'),
  ('cf5165ce-3c29-5fdf-bc5b-487a648e5638'::uuid, '1a3a86b8-994e-58a1-aef0-5f597a1b7b3e'::uuid, '3124936628', 'waitlisted'),
  ('6de8cd0e-0540-522c-b342-4207a750de83'::uuid, 'a96b2df4-3eb0-5ea6-8f05-76514a9fa9b8'::uuid, '3124936628', 'waitlisted'),
  ('8764b8bc-64ef-52db-ba13-f81b158db9fb'::uuid, 'c1b6ddc7-c82d-54c7-958f-278fff57bc76'::uuid, '3124936628', 'waitlisted'),
  ('40fd87a0-e503-55ed-a1f1-3b5af6fd74aa'::uuid, 'fecfb84e-afba-5177-8e3f-757c9eb3dc29'::uuid, '3124936628', 'waitlisted'),
  ('0617000e-544d-5b89-9005-76570f8976a5'::uuid, '2d160d07-8b9e-5d44-aeab-6f5fe335c6b3'::uuid, '3124936628', 'waitlisted'),
  ('1fc70cfd-9944-5585-a28f-bf59e87a021b'::uuid, '313e9585-1569-59ca-93b2-5b3918b5758e'::uuid, '9783933137', 'waitlisted'),
  ('cf5165ce-3c29-5fdf-bc5b-487a648e5638'::uuid, '1a3a86b8-994e-58a1-aef0-5f597a1b7b3e'::uuid, '9783933137', 'waitlisted'),
  ('6de8cd0e-0540-522c-b342-4207a750de83'::uuid, 'a96b2df4-3eb0-5ea6-8f05-76514a9fa9b8'::uuid, '9783933137', 'waitlisted'),
  ('8764b8bc-64ef-52db-ba13-f81b158db9fb'::uuid, 'c1b6ddc7-c82d-54c7-958f-278fff57bc76'::uuid, '9783933137', 'waitlisted'),
  ('40fd87a0-e503-55ed-a1f1-3b5af6fd74aa'::uuid, 'fecfb84e-afba-5177-8e3f-757c9eb3dc29'::uuid, '9783933137', 'waitlisted'),
  ('0617000e-544d-5b89-9005-76570f8976a5'::uuid, '2d160d07-8b9e-5d44-aeab-6f5fe335c6b3'::uuid, '9783933137', 'waitlisted')
on conflict (session_id, player_phone) do nothing;

-- 3. Reset and set current extra_tickets (+5 per miss, -1 per win or excused drop; Yufei/Weiland/Wei/Claire at 0)
update public.opengym_player_profiles set extra_tickets = 0, updated_at = now() where extra_tickets <> 0;
update public.opengym_player_profiles set extra_tickets = 5, updated_at = now() where player_phone = '3127991777'; -- Steven Hui
update public.opengym_player_profiles set extra_tickets = 3, updated_at = now() where player_phone = '9493227806'; -- Cameron Lee
update public.opengym_player_profiles set extra_tickets = 3, updated_at = now() where player_phone = '2247754753'; -- Kevin Jin
update public.opengym_player_profiles set extra_tickets = 2, updated_at = now() where player_phone = '9565026743'; -- Jose Ramirez
update public.opengym_player_profiles set extra_tickets = 2, updated_at = now() where player_phone = '6177844412'; -- Tung Truong

commit;

notify pgrst, 'reload schema';
