-- Run this SQL in your Supabase SQL Editor to create the tables for AMC Client Vista

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  amc_start_date timestamptz,
  amc_end_date timestamptz,
  total_hours double precision not null default 0,
  status text not null default 'ACTIVE',
  contact_email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  date timestamptz not null default now(),
  description text not null,
  duration_mins integer not null default 45,
  source text not null default 'MANUAL',
  month_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_client_date on public.tasks(client_id, date desc);

create table if not exists public.app_settings (
  id text primary key default 'default',
  google_sheet_url text not null default 'https://docs.google.com/spreadsheets/d/1f3IaKA_YWMmb-s9odPX-nd4Tcdtj72qmZYemqXBUKz4/edit?pli=1&gid=259177022#gid=259177022',
  google_doc_url text not null default 'https://docs.google.com/document/d/1wRYMtYx9ijhAIftOJ59ooLXMX9ydYK0TIlbghLBT9gU/edit?tab=t.0',
  default_task_mins integer not null default 45,
  alert_email text not null default '',
  alert_window_days integer not null default 5,
  last_sheet_sync_at timestamptz,
  last_maintenance_at timestamptz,
  daily_notes_draft text not null default '',
  updated_at timestamptz not null default now()
);
