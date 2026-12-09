-- ============================================================================
-- Slick Admin (Slick Electric) — Complete Supabase PostgreSQL Schema & Storage
-- Covers: Vehicle Management (Vehicles, Chargers, Batteries, GPS, Insurance,
--         Media, Component Assignments) & Driver Management / Onboarding +
--         JBD Smart BMS App Sync
-- ============================================================================

create extension if not exists "pgcrypto";

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ============================================================================
-- 1. VEHICLES & RELATED TABLES
-- ============================================================================
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  slick_vehicle_id text not null unique,
  registration_number text not null unique,
  chassis_number text not null unique,
  engine_number text not null unique,
  brand text not null,
  model text not null,
  variant text,
  manufacturing_year integer not null,
  colour text,
  fuel_type text not null default 'Petrol',
  engine_capacity_cc integer,
  is_gps_installed boolean not null default false,
  has_insurance boolean not null default false,
  purchase_date date not null,
  current_odometer_km numeric(12, 2) not null default 0,
  last_service_date date,
  puc_certificate_number text,
  puc_expiry_date date,
  additional_notes text,
  status text not null default 'Available'
    check (status in ('Available', 'Assigned', 'Under Maintenance', 'Inactive')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_vehicles_updated_at on public.vehicles;
create trigger trg_vehicles_updated_at
before update on public.vehicles
for each row execute function public.set_updated_at();

create table if not exists public.vehicle_gps (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null unique references public.vehicles(id) on delete cascade,
  gps_brand text,
  device_imei text,
  sim_number text,
  installation_date date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_vehicle_gps_updated_at on public.vehicle_gps;
create trigger trg_vehicle_gps_updated_at
before update on public.vehicle_gps
for each row execute function public.set_updated_at();

create table if not exists public.vehicle_insurance (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null unique references public.vehicles(id) on delete cascade,
  provider text,
  policy_number text,
  insurance_type text,
  policy_start_date date,
  policy_expiry_date date,
  document_path text,
  document_filename text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_vehicle_insurance_updated_at on public.vehicle_insurance;
create trigger trg_vehicle_insurance_updated_at
before update on public.vehicle_insurance
for each row execute function public.set_updated_at();

create table if not exists public.vehicle_media (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  slot text not null, -- front | rear | left | right | odometer | photo_360 | video_360 | damage | extra_video
  media_type text not null check (media_type in ('image', 'video', 'document')),
  original_filename text not null,
  storage_path text not null,
  mime_type text,
  file_size_bytes bigint,
  uploaded_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_vehicle_media_updated_at on public.vehicle_media;
create trigger trg_vehicle_media_updated_at
before update on public.vehicle_media
for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. CHARGERS & CHARGER MEDIA
-- ============================================================================
create table if not exists public.chargers (
  id uuid primary key default gen_random_uuid(),
  slick_charger_id text not null unique,
  brand text not null,
  model text not null,
  serial_number text not null unique,
  identification_number text unique,
  output_voltage text,
  output_current text,
  wattage text,
  purchase_date date,
  warranty_expiry_date date,
  additional_notes text,
  status text not null default 'Available'
    check (status in ('Available', 'Assigned', 'Under Maintenance', 'Inactive')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_chargers_updated_at on public.chargers;
create trigger trg_chargers_updated_at
before update on public.chargers
for each row execute function public.set_updated_at();

create table if not exists public.charger_media (
  id uuid primary key default gen_random_uuid(),
  charger_id uuid not null references public.chargers(id) on delete cascade,
  slot text not null, -- front | label | back | side | connector | extra_photo | working_video | extra_video
  media_type text not null check (media_type in ('image', 'video')),
  original_filename text not null,
  storage_path text not null,
  mime_type text,
  file_size_bytes bigint,
  uploaded_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_charger_media_updated_at on public.charger_media;
create trigger trg_charger_media_updated_at
before update on public.charger_media
for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. BATTERIES & BATTERY MEDIA
-- ============================================================================
create table if not exists public.batteries (
  id uuid primary key default gen_random_uuid(),
  slick_battery_id text not null unique,
  brand text not null,
  model text not null,
  serial_number text not null unique,
  identification_number text unique,
  bms_mac_address text, -- Optional MAC address for JBD Smart BMS app pairing
  voltage text,
  capacity_ah text,
  chemistry text,
  manufacturing_date date,
  purchase_date date,
  warranty_expiry_date date,
  additional_notes text,
  status text not null default 'Available'
    check (status in ('Available', 'Assigned', 'Under Maintenance', 'Inactive')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_batteries_updated_at on public.batteries;
create trigger trg_batteries_updated_at
before update on public.batteries
for each row execute function public.set_updated_at();

create table if not exists public.battery_media (
  id uuid primary key default gen_random_uuid(),
  battery_id uuid not null references public.batteries(id) on delete cascade,
  slot text not null, -- front | label | back | side | connector | port | extra_photo | working_video | extra_video
  media_type text not null check (media_type in ('image', 'video')),
  original_filename text not null,
  storage_path text not null,
  mime_type text,
  file_size_bytes bigint,
  uploaded_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_battery_media_updated_at on public.battery_media;
create trigger trg_battery_media_updated_at
before update on public.battery_media
for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. INDEPENDENT COMPONENT ASSIGNMENTS & HISTORY
-- ============================================================================
create table if not exists public.battery_assignments (
  id uuid primary key default gen_random_uuid(),
  battery_id uuid not null references public.batteries(id) on delete cascade,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  previous_vehicle_id uuid references public.vehicles(id) on delete set null,
  assignment_date timestamptz not null default timezone('utc', now()),
  replacement_date timestamptz,
  removal_date timestamptz,
  assignment_status text not null default 'Active'
    check (assignment_status in ('Active', 'Replaced', 'Removed')),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_battery_assignments_updated_at on public.battery_assignments;
create trigger trg_battery_assignments_updated_at
before update on public.battery_assignments
for each row execute function public.set_updated_at();

create table if not exists public.charger_assignments (
  id uuid primary key default gen_random_uuid(),
  charger_id uuid not null references public.chargers(id) on delete cascade,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  previous_vehicle_id uuid references public.vehicles(id) on delete set null,
  assignment_date timestamptz not null default timezone('utc', now()),
  replacement_date timestamptz,
  removal_date timestamptz,
  assignment_status text not null default 'Active'
    check (assignment_status in ('Active', 'Replaced', 'Removed')),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_charger_assignments_updated_at on public.charger_assignments;
create trigger trg_charger_assignments_updated_at
before update on public.charger_assignments
for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. DRIVERS, ONBOARDING, KYC DOCUMENTS & JBD SMART BMS SYNC
-- ============================================================================
create table if not exists public.drivers (
  id uuid primary key default gen_random_uuid(),
  slick_driver_id text not null unique,
  application_id text not null unique,

  -- Step 1: Personal Info
  full_name text not null,
  mobile_number text not null unique,
  otp_verified boolean not null default false,
  email text,
  email_verified boolean not null default false,
  alternate_mobile text,
  date_of_birth date,
  gender text,
  profile_photo_path text,
  residential_address text,
  pin_code text,
  state text,
  city text,
  emergency_contact_name text,
  emergency_contact_number text,

  -- Step 2: Employment Info
  currently_working text check (currently_working in ('Yes', 'No', 'Planning to Join')),
  delivery_company text,
  other_company_name text,
  employee_partner_id text,
  employment_type text,
  job_role text,
  working_since text,
  total_delivery_experience text,

  -- Step 3: Working Location
  working_pin_code text,
  working_state text,
  working_city text,
  hub_name text,
  hub_branch_id text,
  hub_address text,
  working_area_locality text,
  preferred_delivery_area text,
  hub_contact_number text,

  -- Step 4: Delivery Work Info
  delivery_work_type text,
  avg_daily_distance_km numeric(8, 2),
  avg_working_hours numeric(5, 2),
  working_days_per_week integer,
  preferred_shift text,

  -- Step 5: Driving & Vehicle Info
  driving_experience text,
  has_valid_dl boolean not null default false,
  dl_number text,
  dl_expiry_date date,
  current_vehicle_type text,

  -- Step 7 & Admin Status
  accepted_terms boolean not null default false,
  accepted_privacy boolean not null default false,
  application_status text not null default 'Registration Completed'
    check (application_status in (
      'Draft',
      'Registration Completed',
      'Documents Verification Pending',
      'Admin Approval Pending',
      'Vehicle Assignment Pending',
      'Active',
      'Rejected'
    )),
  deposit_amount_inr numeric(12, 2) default 0,
  deposit_status text not null default 'Pending'
    check (deposit_status in ('Pending', 'Paid', 'Skipped', 'Refunded')),
  deposit_payment_method text,
  deposit_transaction_ref text,
  deposit_paid_at timestamptz,
  deposit_notes text,
  live_map_url text,
  assigned_vehicle_id uuid references public.vehicles(id) on delete set null,
  assigned_battery_id uuid references public.batteries(id) on delete set null,
  assigned_charger_id uuid references public.chargers(id) on delete set null,
  last_app_sync_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_drivers_updated_at on public.drivers;
create trigger trg_drivers_updated_at
before update on public.drivers
for each row execute function public.set_updated_at();

create table if not exists public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  doc_type text not null
    check (doc_type in (
      'aadhaar_card',
      'pan_card',
      'address_proof',
      'driving_licence',
      'profile_selfie',
      'delivery_company_id'
    )),
  original_filename text,
  storage_path text,
  mime_type text,
  file_size_bytes bigint,
  verification_status text not null default 'Not Uploaded'
    check (verification_status in (
      'Not Uploaded',
      'Uploaded',
      'Under Verification',
      'Verified',
      'Rejected'
    )),
  rejection_reason text,
  uploaded_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (driver_id, doc_type)
);

drop trigger if exists trg_driver_documents_updated_at on public.driver_documents;
create trigger trg_driver_documents_updated_at
before update on public.driver_documents
for each row execute function public.set_updated_at();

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

-- ============================================================================
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
alter table public.vehicles enable row level security;
alter table public.vehicle_gps enable row level security;
alter table public.vehicle_insurance enable row level security;
alter table public.vehicle_media enable row level security;
alter table public.chargers enable row level security;
alter table public.charger_media enable row level security;
alter table public.batteries enable row level security;
alter table public.battery_media enable row level security;
alter table public.battery_assignments enable row level security;
alter table public.charger_assignments enable row level security;
alter table public.drivers enable row level security;
alter table public.driver_documents enable row level security;
alter table public.deposit_settings enable row level security;

-- Access policies for Slick Admin & JBD Smart BMS app sync
-- Note: In production with Supabase Auth, narrow these to `to authenticated` with admin/driver role claims.
drop policy if exists "Slick access on vehicles" on public.vehicles;
create policy "Slick access on vehicles"
  on public.vehicles for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on vehicle_gps" on public.vehicle_gps;
create policy "Slick access on vehicle_gps"
  on public.vehicle_gps for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on vehicle_insurance" on public.vehicle_insurance;
create policy "Slick access on vehicle_insurance"
  on public.vehicle_insurance for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on vehicle_media" on public.vehicle_media;
create policy "Slick access on vehicle_media"
  on public.vehicle_media for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on chargers" on public.chargers;
create policy "Slick access on chargers"
  on public.chargers for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on charger_media" on public.charger_media;
create policy "Slick access on charger_media"
  on public.charger_media for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on batteries" on public.batteries;
create policy "Slick access on batteries"
  on public.batteries for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on battery_media" on public.battery_media;
create policy "Slick access on battery_media"
  on public.battery_media for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on battery_assignments" on public.battery_assignments;
create policy "Slick access on battery_assignments"
  on public.battery_assignments for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on charger_assignments" on public.charger_assignments;
create policy "Slick access on charger_assignments"
  on public.charger_assignments for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on drivers" on public.drivers;
create policy "Slick access on drivers"
  on public.drivers for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on driver_documents" on public.driver_documents;
create policy "Slick access on driver_documents"
  on public.driver_documents for all to anon, authenticated using (true) with check (true);
drop policy if exists "Slick access on deposit_settings" on public.deposit_settings;
create policy "Slick access on deposit_settings"
  on public.deposit_settings for all to anon, authenticated using (true) with check (true);

-- ============================================================================
-- 7. PRIVATE SUPABASE STORAGE BUCKETS & POLICIES (No Public URLs)
-- ============================================================================
insert into storage.buckets (id, name, public)
values
  ('vehicle-media', 'vehicle-media', false),
  ('charger-media', 'charger-media', false),
  ('battery-media', 'battery-media', false),
  ('driver-documents', 'driver-documents', false)
on conflict (id) do nothing;

drop policy if exists "Slick storage access vehicle-media" on storage.objects;
create policy "Slick storage access vehicle-media"
  on storage.objects for all to anon, authenticated
  using (bucket_id = 'vehicle-media') with check (bucket_id = 'vehicle-media');

drop policy if exists "Slick storage access charger-media" on storage.objects;
create policy "Slick storage access charger-media"
  on storage.objects for all to anon, authenticated
  using (bucket_id = 'charger-media') with check (bucket_id = 'charger-media');

drop policy if exists "Slick storage access battery-media" on storage.objects;
create policy "Slick storage access battery-media"
  on storage.objects for all to anon, authenticated
  using (bucket_id = 'battery-media') with check (bucket_id = 'battery-media');

drop policy if exists "Slick storage access driver-documents" on storage.objects;
create policy "Slick storage access driver-documents"
  on storage.objects for all to anon, authenticated
  using (bucket_id = 'driver-documents') with check (bucket_id = 'driver-documents');
