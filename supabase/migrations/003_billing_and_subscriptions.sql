-- ============================================================================
-- Billing Management & Subscription Plans Migration
-- Safe to run on an existing Slick Admin Supabase database.
-- ============================================================================

create table if not exists public.subscription_plans (
  id text primary key,
  name text not null,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'custom')),
  custom_cycle_days integer,
  base_amount_inr numeric(12, 2) not null default 0,
  gst_enabled boolean not null default true,
  gst_percent numeric(5, 2) not null default 18,
  cycle_start_day_of_week integer,
  cycle_end_day_of_week integer,
  cycle_start_day_of_month integer,
  cycle_end_day_of_month integer,
  daily_start_time text,
  daily_end_time text,
  grace_period_hours integer not null default 24,
  penalty_type text not null default 'percentage' check (penalty_type in ('percentage', 'fixed')),
  penalty_value numeric(12, 2) not null default 0,
  penalty_frequency text not null default 'one_time' check (penalty_frequency in ('one_time', 'per_day')),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_subscription_plans_updated_at on public.subscription_plans;
create trigger trg_subscription_plans_updated_at
before update on public.subscription_plans
for each row execute function public.set_updated_at();

alter table public.drivers
  add column if not exists subscription jsonb;

alter table public.subscription_plans enable row level security;

drop policy if exists "Slick access on subscription_plans" on public.subscription_plans;
create policy "Slick access on subscription_plans"
  on public.subscription_plans for all to anon, authenticated using (true) with check (true);
