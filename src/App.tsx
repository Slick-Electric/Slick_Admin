import React, { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  Database,
  IndianRupee,
  LayoutDashboard,
  Menu,
  Smartphone,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type {
  Battery,
  Charger,
  ComponentAssignment,
  DepositSettings,
  Driver,
  SubscriptionPlan,
  Vehicle,
} from './types';
import { api } from './services/api';
import { isSupabaseConfigured } from './lib/supabase';
import { SupabaseSchemaMissingError } from './services/supabaseRepository';
import schemaSql from '../supabase/migrations/001_slick_admin_schema.sql?raw';
import upgradeSql from '../supabase/migrations/002_email_and_deposit.sql?raw';
import billingSql from '../supabase/migrations/003_billing_and_subscriptions.sql?raw';
import { DashboardView } from './components/dashboard/DashboardView';
import {
  VehicleManagementTab,
  VehicleManagementView,
} from './components/vehicles/VehicleManagementView';
import { DriverManagementView } from './components/drivers/DriverManagementView';
import { FixedDepositView } from './components/deposits/FixedDepositView';

type SidebarSection = 'dashboard' | 'vehicles' | 'drivers' | 'deposits';

export function App() {
  const [section, setSection] = useState<SidebarSection>(() => {
    const saved = sessionStorage.getItem('slick_active_section');
    return saved === 'vehicles' || saved === 'drivers' || saved === 'deposits' || saved === 'dashboard'
      ? saved
      : 'dashboard';
  });
  const [vehicleTab, setVehicleTab] = useState<VehicleManagementTab>(() => {
    const saved = sessionStorage.getItem('slick_vehicle_tab');
    return saved === 'chargers' || saved === 'batteries' || saved === 'vehicles'
      ? saved
      : 'vehicles';
  });

  useEffect(() => {
    sessionStorage.setItem('slick_active_section', section);
  }, [section]);

  useEffect(() => {
    sessionStorage.setItem('slick_vehicle_tab', vehicleTab);
  }, [vehicleTab]);
  const [openDriverOnboarding, setOpenDriverOnboarding] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [supabaseModalOpen, setSupabaseModalOpen] = useState(false);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [chargers, setChargers] = useState<Charger[]>([]);
  const [batteries, setBatteries] = useState<Battery[]>([]);
  const [assignments, setAssignments] = useState<ComponentAssignment[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([]);
  const [depositSettings, setDepositSettings] = useState<DepositSettings>({
    id: 'default',
    fixedAmountInr: 5000,
    title: 'Slick Electric Security Deposit',
    upiId: 'slickelectric@okaxis',
    instructions: 'Refundable security deposit required to assign a fleet vehicle (or skip if approved).',
    requireBeforeAssignment: true,
    updatedAt: new Date().toISOString(),
  });
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const refreshAll = useCallback(async () => {
    try {
      setApiError(null);
      setSchemaMissing(false);
      const [v, c, b, a, d, dep, plans] = await Promise.all([
        api.getVehicles(),
        api.getChargers(),
        api.getBatteries(),
        api.getAssignments(),
        api.getDrivers(),
        api.getDepositSettings(),
        api.getSubscriptionPlans().catch(() => [] as SubscriptionPlan[]),
      ]);
      setVehicles(v);
      setChargers(c);
      setBatteries(b);
      setAssignments(a);
      setDrivers(d);
      setDepositSettings(dep);
      setSubscriptionPlans(plans);
    } catch (err) {
      if (err instanceof SupabaseSchemaMissingError) {
        setSchemaMissing(true);
      } else {
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to reach Slick Admin backend.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const navItems: Array<{
    key: SidebarSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      key: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      key: 'vehicles',
      label: 'Vehicle Management',
      icon: <Bike className="w-4 h-4" />,
      badge: vehicles.length + chargers.length + batteries.length,
    },
    {
      key: 'drivers',
      label: 'Driver Management',
      icon: <Users className="w-4 h-4" />,
      badge: drivers.length,
    },
    {
      key: 'deposits',
      label: 'Billing',
      icon: <IndianRupee className="w-4 h-4" />,
      badge:
        drivers.filter(
          (d) =>
            (d.depositStatus || 'Pending') === 'Pending' ||
            d.subscription?.paymentStatus === 'Pending' ||
            d.subscription?.paymentStatus === 'Overdue'
        ).length || undefined,
    },
  ];

  const supabaseActive = isSupabaseConfigured();

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full justify-between bg-white">
      <div>
        {/* Brand */}
        <div className="px-5 py-6 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#111827] text-[#C8F23A] flex items-center justify-center shadow-sm">
              <Zap className="w-5 h-5 fill-[#C8F23A]" />
            </div>
            <div>
              <span className="text-base font-extrabold tracking-tight text-slate-950 block leading-none">
                SLICK <span className="bg-[#C8F23A] px-1.5 py-0.5 rounded-md text-slate-950">ADMIN</span>
              </span>
              <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                Slick Electric Fleet OS
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation: Dashboard, Vehicle Management, Driver Management */}
        <nav className="p-3.5 space-y-1.5">
          {navItems.map((item) => {
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSection(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-[#C8F23A] text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      active ? 'bg-slate-950 text-[#C8F23A]' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Sync & Database Status */}
      <div className="p-3.5 space-y-2.5 border-t border-slate-200">
        <div className="rounded-xl bg-[#F7FEE7] border border-[#D9F99D] p-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#3F6212]">
            <Smartphone className="w-3.5 h-3.5" />
            JBD Smart BMS Sync
          </div>
          <p className="text-[11px] text-slate-600 mt-1">
            Sync endpoint ready on <code className="text-slate-900 font-semibold">/api/sync/driver</code>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSupabaseModalOpen(true)}
          className="w-full rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-900 p-3 text-left transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Database className="w-3.5 h-3.5 text-[#4D7C0F]" />
              {supabaseActive ? 'Supabase Connected' : 'Local Persistent DB'}
            </span>
            <span className="w-2 h-2 rounded-full bg-[#65A30D]" />
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {supabaseActive ? 'Using Supabase Postgres + Storage' : 'Click for Supabase SQL setup'}
          </p>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 backdrop-blur-xs flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-72 bg-white border-r border-slate-200 h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900"
              aria-label="Open Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-extrabold text-slate-950">
              SLICK <span className="bg-[#C8F23A] px-1.5 py-0.5 rounded text-slate-950">ADMIN</span>
            </span>
          </div>
          <span className="text-xs font-semibold text-slate-500 capitalize">
            {section === 'deposits' ? 'Billing' : section}
          </span>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {schemaMissing && (
            <div className="mb-5 rounded-2xl border border-[#BEF264] bg-[#F7FEE7] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-[#3F6212]">
                  Supabase Connected — Create Tables to Finish Setup
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Connected to <code>https://iumkeauihechqvndhdde.supabase.co</code>, but the 12 Slick Admin tables have not been created yet.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(schemaSql);
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 2500);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold"
                >
                  {copiedSql ? 'Copied SQL ✓' : 'Copy Migration SQL'}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold"
                >
                  Verify Tables
                </button>
              </div>
            </div>
          )}

          {apiError && (
            <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-4">
              <p className="text-xs sm:text-sm text-red-700">{apiError}</p>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-xs font-semibold text-white shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-24">
              <div className="flex items-center gap-3 text-sm text-slate-500">
                <span className="w-4 h-4 rounded-full border-2 border-slate-900 border-t-transparent animate-spin" />
                Loading Slick Electric operations...
              </div>
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <DashboardView
                  vehicles={vehicles}
                  chargers={chargers}
                  batteries={batteries}
                  drivers={drivers}
                  onRefresh={() => void refreshAll()}
                  onNavigate={(target, opts) => {
                    setSection(target);
                    if (opts?.tab) setVehicleTab(opts.tab);
                    if (opts?.openOnboarding) setOpenDriverOnboarding(true);
                  }}
                />
              )}

              {section === 'vehicles' && (
                <VehicleManagementView
                  activeTab={vehicleTab}
                  onTabChange={setVehicleTab}
                  vehicles={vehicles}
                  chargers={chargers}
                  batteries={batteries}
                  assignments={assignments}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'drivers' && (
                <DriverManagementView
                  drivers={drivers}
                  vehicles={vehicles}
                  batteries={batteries}
                  chargers={chargers}
                  depositSettings={depositSettings}
                  subscriptionPlans={subscriptionPlans}
                  initialOnboardingOpen={openDriverOnboarding}
                  onConsumeOnboardingFlag={() => setOpenDriverOnboarding(false)}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'deposits' && (
                <FixedDepositView
                  settings={depositSettings}
                  drivers={drivers}
                  subscriptionPlans={subscriptionPlans}
                  onRefresh={refreshAll}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Supabase Setup Modal */}
      {supabaseModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSupabaseModalOpen(false)}
        >
          <div
            className="max-w-lg w-full rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Database className="w-4 h-4 text-[#4D7C0F]" />
                Supabase Schema &amp; Storage Setup
              </h3>
              <button
                type="button"
                onClick={() => setSupabaseModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your complete PostgreSQL schema (all 12 tables: <code>vehicles</code>,{' '}
              <code>vehicle_gps</code>, <code>vehicle_insurance</code>, <code>vehicle_media</code>,{' '}
              <code>chargers</code>, <code>charger_media</code>, <code>batteries</code>,{' '}
              <code>battery_media</code>, <code>battery_assignments</code>,{' '}
              <code>charger_assignments</code>, <code>drivers</code>, <code>driver_documents</code>)
              plus private Storage buckets &amp; RLS policies are ready at:
            </p>
            <pre className="rounded-xl bg-slate-950 p-3 text-[11px] font-mono text-[#C8F23A] overflow-x-auto">
              supabase/migrations/002_email_and_deposit.sql
            </pre>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(upgradeSql);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2500);
                }}
                className="px-4 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold"
              >
                {copiedSql ? 'Copied Upgrade SQL ✓' : 'Copy Upgrade SQL (002)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(billingSql);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2500);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-xs font-semibold"
              >
                Copy Billing SQL (003)
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(schemaSql);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2500);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 text-xs font-semibold"
              >
                Copy Full SQL (001)
              </button>
              <a
                href="https://supabase.com/dashboard/project/iumkeauihechqvndhdde/sql/new"
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900 text-xs font-semibold hover:border-slate-900"
              >
                Open Supabase SQL Editor →
              </a>
              <button
                type="button"
                onClick={() => {
                  setSupabaseModalOpen(false);
                  void refreshAll();
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold"
              >
                Verify Connection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
