-- ============================================================================
-- Enrich notification_dispatch_log with full push notification history details
-- ============================================================================

alter table public.notification_dispatch_log
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists session_id uuid,
  add column if not exists session_title text,
  add column if not exists session_date text,
  add column if not exists player_phone text,
  add column if not exists failed_count integer not null default 0,
  add column if not exists removed_stale integer not null default 0,
  add column if not exists trigger_source text not null default 'admin',
  add column if not exists triggered_by text,
  add column if not exists recipients jsonb not null default '[]'::jsonb;

create index if not exists idx_notification_dispatch_log_created_at
  on public.notification_dispatch_log(created_at desc);

create index if not exists idx_notification_dispatch_log_event_type
  on public.notification_dispatch_log(event_type, created_at desc);
