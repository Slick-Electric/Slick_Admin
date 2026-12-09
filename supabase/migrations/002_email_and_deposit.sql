-- ============================================================================
-- Incremental Upgrade Migration: Email Verification & Fixed Deposit Module
-- Safe to run on an existing Slick Admin Supabase database.
-- ============================================================================

alter table public.drivers
  add column if not exists email text,
  add column if not exists email_verified boolean not null default false,
  add column if not exists deposit_amount_inr numeric(12, 2) default 0,
  add column if not exists deposit_status text not null default 'Pending',
  add column if not exists deposit_payment_method text,
  add column if not exists deposit_transaction_ref text,
  add column if not exists deposit_paid_at timestamptz,
  add column if not exists deposit_notes text,
  add column if not exists live_map_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'drivers_deposit_status_check'
  ) then
    alter table public.drivers
      add constraint drivers_deposit_status_check
      check (deposit_status in ('Pending', 'Paid', 'Skipped', 'Refunded'));
  end if;
end $$;

create table if not exists public.deposit_settings (
  id text primary key default 'default',
  fixed_amount_inr numeric(12, 2) not null default 5000,
  title text not null default 'Slick Electric Security Deposit',
  upi_id text,
  instructions text,
  require_before_assignment boolean not null default true,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_deposit_settings_updated_at on public.deposit_settings;
create trigger trg_deposit_settings_updated_at
before update on public.deposit_settings
for each row execute function public.set_updated_at();

insert into public.deposit_settings (id, fixed_amount_inr, title, upi_id, instructions, require_before_assignment)
values (
  'default',
  5000,
  'Slick Electric Security Deposit',
  'slickelectric@okaxis',
  'Refundable security deposit required before fleet vehicle handover.',
  true
)
on conflict (id) do nothing;

alter table public.deposit_settings enable row level security;

drop policy if exists "Slick access on deposit_settings" on public.deposit_settings;
create policy "Slick access on deposit_settings"
  on public.deposit_settings for all to anon, authenticated using (true) with check (true);
