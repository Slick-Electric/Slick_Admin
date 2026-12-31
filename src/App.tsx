import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BatteryCharging, Bell, Bike, Briefcase, Calendar, CheckCircle2, ChevronDown, ClipboardList, CreditCard, Database, Download, FileText, IndianRupee, Layers, LayoutDashboard, LogOut, MapPin, Menu, PanelLeftClose, PanelLeftOpen, PlugZap, RefreshCw, Settings, ShieldCheck, Smartphone, Upload, User, Users, Wallet, X } from 'lucide-react';
import type {
  AppReleaseConfig,
  Battery,
  Charger,
  ClientAccount,
  ClientIssueReport,
  ComponentAssignment,
  DepositSettings,
  Driver,
  DriverRequestRecord,
  StaffAccount,
  SubscriptionPlan,
  TermsSettings,
  Vehicle,
  ZoneOutAlertRecord,
  ZoneRecord,
} from './types';
import { api } from './services/api';
import { isSupabaseConfigured } from './lib/supabase';
import { SupabaseSchemaMissingError } from './services/supabaseRepository';
import schemaSql from '../supabase/migrations/001_slick_admin_schema.sql?raw';
import upgradeSql from '../supabase/migrations/002_email_and_deposit.sql?raw';
import billingSql from '../supabase/migrations/003_billing_and_subscriptions.sql?raw';
import { DashboardView } from './components/dashboard/DashboardView';
import { PaymentDeductionView } from './components/deposits/PaymentDeductionView';
import {
  ADMIN_AUTH_STORAGE_KEY,
  AdminLoginScreen,
} from './components/auth/AdminLoginScreen';
import { VehiclesTab } from './components/vehicles/VehiclesTab';
import { BatteriesTab } from './components/vehicles/BatteriesTab';
import { ChargersTab } from './components/vehicles/ChargersTab';
import { DriverManagementView } from './components/drivers/DriverManagementView';
import { ClientManagementView } from './components/clients/ClientManagementView';
import { BillingManagementView } from './components/deposits/BillingManagementView';
import { FixedDepositView } from './components/deposits/FixedDepositView';
import { SubscriptionPlansTab } from './components/deposits/SubscriptionPlansTab';
import { TermsSettingsView } from './components/terms/TermsSettingsView';
import { ServiceLeaveRequestsView } from './components/requests/ServiceLeaveRequestsView';
import { StaffAccountsView } from './components/staff/StaffAccountsView';
import { ZoneManagementView } from './components/zones/ZoneManagementView';
import { ZoneAlertsView } from './components/zones/ZoneAlertsView';

type SidebarSection =
  | 'dashboard'
  | 'deposits'
  | 'security-deposit'
  | 'subscriptions'
  | 'deductions'
  | 'vehicles'
  | 'batteries'
  | 'chargers'
  | 'drivers'
  | 'clients'
  | 'zones'
  | 'zone-alerts'
  | 'requests'
  | 'staff'
  | 'terms'
  | 'settings';

export function App() {
  const [isAuthed, setIsAuthed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ADMIN_AUTH_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [section, setSection] = useState<SidebarSection>(() => {
    const saved = sessionStorage.getItem('slick_active_section');
    return saved === 'vehicles' ||
      saved === 'batteries' ||
      saved === 'chargers' ||
      saved === 'drivers' ||
      saved === 'clients' ||
      saved === 'zones' ||
      saved === 'zone-alerts' ||
      saved === 'requests' ||
      saved === 'staff' ||
      saved === 'deposits' ||
      saved === 'security-deposit' ||
      saved === 'subscriptions' ||
      saved === 'deductions' ||
      saved === 'terms' ||
      saved === 'settings' ||
      saved === 'dashboard'
      ? saved
      : 'dashboard';
  });
  const [assetMenuOpen, setAssetMenuOpen] = useState<boolean>(true);
  const [zoneMenuOpen, setZoneMenuOpen] = useState<boolean>(true);
  const [assetNavSeq, setAssetNavSeq] = useState(0);

  useEffect(() => {
    sessionStorage.setItem('slick_active_section', section);
    if (section === 'vehicles' || section === 'batteries' || section === 'chargers') {
      setAssetMenuOpen(true);
    }
    if (section === 'zones' || section === 'zone-alerts') {
      setZoneMenuOpen(true);
    }
  }, [section]);
  const [openDriverOnboarding, setOpenDriverOnboarding] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return sessionStorage.getItem('slick_sidebar_collapsed') === 'true';
  });
  const [supabaseModalOpen, setSupabaseModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);

  const handleLogoutAdmin = () => {
    try {
      localStorage.removeItem(ADMIN_AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    setAdminMenuOpen(false);
    setNotificationsOpen(false);
    setIsAuthed(false);
  };

  useEffect(() => {
    sessionStorage.setItem('slick_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [chargers, setChargers] = useState<Charger[]>([]);
  const [batteries, setBatteries] = useState<Battery[]>([]);
  const [assignments, setAssignments] = useState<ComponentAssignment[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [zoneAssignments, setZoneAssignments] = useState<Record<string, string | string[]>>({});
  const [zoneAlerts, setZoneAlerts] = useState<ZoneOutAlertRecord[]>([]);
  const [appRelease, setAppRelease] = useState<AppReleaseConfig>({
    versionName: '1.0.0',
    versionCode: 1,
    apkUrl: '',
    releaseNotes: '',
    mandatory: true,
  });
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [apkUploading, setApkUploading] = useState(false);
  const [releaseNotice, setReleaseNotice] = useState<string | null>(null);
  const [driverRequests, setDriverRequests] = useState<DriverRequestRecord[]>([]);
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [clients, setClients] = useState<ClientAccount[]>([]);
  const [clientIssues, setClientIssues] = useState<ClientIssueReport[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([]);
  const [termsSettings, setTermsSettings] = useState<TermsSettings>({
    id: 'terms_conditions',
    title: 'Slick Driver Terms & Conditions',
    content: '',
    updatedAt: new Date().toISOString(),
  });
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
      await Promise.race([
        api.reconcileRazorpayDeposits().catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      const [v, c, b, a, d, dep, plans, terms, reqs, zoneStore, zAlerts, staffList, clientList, clientIssueList] = await Promise.all([
        api.getVehicles(),
        api.getChargers(),
        api.getBatteries(),
        api.getAssignments(),
        api.getDrivers(),
        api.getDepositSettings(),
        api.getSubscriptionPlans().catch(() => [] as SubscriptionPlan[]),
        api.getTermsSettings().catch(() => ({
          id: 'terms_conditions',
          title: 'Slick Driver Terms & Conditions',
          content: '',
          updatedAt: new Date().toISOString(),
        })),
        api.getDriverRequests().catch(() => [] as DriverRequestRecord[]),
        api.getZonesStore().catch(() => ({
          zones: [] as ZoneRecord[],
          assignments: {} as Record<string, string | string[]>,
        })),
        api.getZoneAlerts().catch(() => [] as ZoneOutAlertRecord[]),
        api.getStaffAccounts().catch(() => [] as StaffAccount[]),
        api.getClients().catch(() => [] as ClientAccount[]),
        api.getClientIssues().catch(() => [] as ClientIssueReport[]),
      ]);
      const toZoneIdList = (val?: string | string[] | null): string[] => {
        if (Array.isArray(val)) return val.map((x) => String(x || '').trim()).filter(Boolean);
        const s = String(val || '').trim();
        return s ? [s] : [];
      };
      const zList = zoneStore.zones || [];
      const zAssign = zoneStore.assignments || {};
      const zonesById = new Map(zList.map((z) => [z.id, z]));
      const hydratedDrivers = d.map((drv) => {
        const cleanPhone = drv.mobileNumber.replace(/\D/g, '').slice(-10);
        const idsFromStore = Array.from(
          new Set([
            ...toZoneIdList(zAssign[drv.id]),
            ...(cleanPhone ? toZoneIdList(zAssign[`phone:${cleanPhone}`]) : []),
          ])
        );
        const fallbackIds =
          idsFromStore.length > 0
            ? idsFromStore
            : Array.from(
                new Set([
                  ...(drv.assignedZoneIds || []),
                  ...(drv.assignedZoneId ? [drv.assignedZoneId] : []),
                ])
              );
        const matchedZones = fallbackIds
          .map((id) => zonesById.get(id))
          .filter((z): z is ZoneRecord => Boolean(z));
        return {
          ...drv,
          assignedZoneId: matchedZones[0]?.id,
          assignedZone: matchedZones[0] || null,
          assignedZoneIds: matchedZones.map((z) => z.id),
          assignedZones: matchedZones,
        };
      });
      setVehicles(v);
      setChargers(c);
      setBatteries(b);
      setAssignments(a);
      setDrivers(hydratedDrivers);
      setZones(zList);
      setZoneAssignments(zAssign);
      setZoneAlerts(zAlerts);
      setDepositSettings(dep);
      setSubscriptionPlans(plans);
      setTermsSettings(terms);
      setDriverRequests(reqs);
      setStaffAccounts(staffList);
      setClients(clientList);
      setClientIssues(clientIssueList);
      setAppRelease(
        (await api.getAppRelease().catch(() => null)) || {
          versionName: '1.0.0',
          versionCode: 1,
          apkUrl: '',
          releaseNotes: '',
          mandatory: true,
        }
      );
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
    if (!isAuthed) return;
    void refreshAll();
  }, [isAuthed, refreshAll]);

  useEffect(() => {
    if (!isAuthed) return;
    const timer = setInterval(() => {
      void api.getZoneAlerts().then(setZoneAlerts).catch(() => undefined);
    }, 20000);
    return () => clearInterval(timer);
  }, [isAuthed]);

  const handleResolveZoneAlert = async (alertId: string) => {
    await api.resolveZoneAlert(alertId);
    setZoneAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId
          ? { ...a, status: 'Resolved', resolvedAt: new Date().toISOString() }
          : a
      )
    );
  };

  type SidebarItem = {
    key: SidebarSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  };

  const assetSubItems: SidebarItem[] = [
    {
      key: 'vehicles',
      label: 'Vehicles',
      icon: <Bike className="w-4 h-4" />,
    },
    {
      key: 'batteries',
      label: 'Batteries',
      icon: <BatteryCharging className="w-4 h-4" />,
    },
    {
      key: 'chargers',
      label: 'Chargers',
      icon: <PlugZap className="w-4 h-4" />,
    },
  ];

  const isAssetSection =
    section === 'vehicles' || section === 'batteries' || section === 'chargers';

  const supabaseActive = isSupabaseConfigured();

  const notifications = React.useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      targetSection: SidebarSection;
    }> = [];
    for (const za of zoneAlerts) {
      if (za.status === 'Active') {
        const dtLabel = za.triggeredAt
          ? new Date(za.triggeredAt).toLocaleString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';
        items.push({
          id: `za-${za.id}`,
          title: `Zone Out Alert — ${za.driverName}`,
          detail: `${za.zoneNames.join(', ') || 'Outside Zone'} • ${dtLabel}`,
          targetSection: 'zone-alerts',
        });
      }
    }
    for (const d of drivers) {
      if ((d.depositStatus || 'Pending') === 'Pending') {
        items.push({
          id: `dep-${d.id}`,
          title: `Security Deposit Pending — ${d.fullName}`,
          detail: `${d.slickDriverId} • ₹${Number(
            d.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000
          ).toLocaleString('en-IN')}`,
          targetSection: 'drivers',
        });
      }
      if (
        d.subscription?.paymentStatus === 'Pending' ||
        d.subscription?.paymentStatus === 'Overdue'
      ) {
        items.push({
          id: `sub-${d.id}`,
          title: `Subscription ${d.subscription.paymentStatus} — ${d.fullName}`,
          detail: `${d.subscription.planName} • ₹${Number(
            d.subscription.finalPayableInr || 0
          ).toLocaleString('en-IN')}`,
          targetSection: 'deposits',
        });
      }
    }
    for (const req of driverRequests) {
      if (req.status === 'Pending') {
        items.push({
          id: `req-${req.id}`,
          title: `${req.kind === 'leave' ? 'Leave Request' : 'Service Request'} — ${req.driverName}`,
          detail:
            req.kind === 'leave' && req.fromDate
              ? `${req.title} • ${req.fromDate}${req.toDate && req.toDate !== req.fromDate ? ` → ${req.toDate}` : ''}`
              : req.title,
          targetSection: 'requests',
        });
      }
    }
    return items;
  }, [drivers, driverRequests, zoneAlerts, depositSettings.fixedAmountInr]);

  const activeZoneAlertsCount = React.useMemo(
    () => zoneAlerts.filter((a) => a.status === 'Active').length,
    [zoneAlerts]
  );

  const zoneSubItems: SidebarItem[] = [
    {
      key: 'zones',
      label: 'Zones',
      icon: <MapPin className="w-4 h-4" />,
    },
    {
      key: 'zone-alerts',
      label: 'Alerts',
      icon: <AlertTriangle className="w-4 h-4" />,
      badge: activeZoneAlertsCount,
    },
  ];

  const isZoneSection = section === 'zones' || section === 'zone-alerts';

  const sectionLabel =
    section === 'dashboard'
      ? 'Dashboard'
      : section === 'deposits'
        ? 'Billing'
        : section === 'security-deposit'
          ? 'Security Deposit'
          : section === 'subscriptions'
            ? 'Subscriptions'
            : section === 'deductions'
          ? 'Payment Deduction'
        : section === 'vehicles'
          ? 'Asset Management • Vehicles'
          : section === 'batteries'
            ? 'Asset Management • Batteries'
            : section === 'chargers'
              ? 'Asset Management • Chargers'
              : section === 'drivers'
                ? 'Driver Management'
                : section === 'clients'
                  ? 'Client Management'
                  : section === 'zones'
                  ? 'Zone Management'
                  : section === 'zone-alerts'
                    ? 'Zones • Alerts'
                    : section === 'requests'
                      ? 'Service & Leave Requests'
                      : section === 'staff'
                        ? 'Staff Accounts'
                        : section === 'terms'
                          ? 'Terms & Conditions'
                          : 'Settings';

  const navigateSidebar = (target: SidebarSection) => {
    if (target === 'vehicles' || target === 'batteries' || target === 'chargers') {
      sessionStorage.removeItem(`slick_${target}_tab_mode`);
      setAssetMenuOpen(true);
      setAssetNavSeq((n) => n + 1);
    }
    if (target === 'zones' || target === 'zone-alerts') {
      setZoneMenuOpen(true);
    }
    setSection(target);
    setMobileMenuOpen(false);
  };

  const renderNavButton = (
    item: SidebarItem,
    isCollapsed: boolean,
    isSubItem = false
  ) => {
    const active = section === item.key;
    return (
      <button
        key={item.key}
        type="button"
        title={isSubItem ? `Asset Management • ${item.label}` : item.label}
        onClick={() => navigateSidebar(item.key)}
        className={`relative w-full flex items-center ${
          isCollapsed
            ? 'justify-center px-2 py-2.5'
            : isSubItem
              ? 'justify-between px-3 py-2'
              : 'justify-between px-3 py-2'
        } rounded-xl text-[13px] transition-all ${
          active
            ? 'bg-[#F7FEE7] text-slate-950 font-bold'
            : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-950'
        }`}
      >
        {active && (
          <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#84CC16]" />
        )}
        <span
          className={`flex items-center ${
            isCollapsed ? 'justify-center' : 'gap-2.5'
          }`}
        >
          <span className={active ? 'text-[#4D7C0F]' : ''}>{item.icon}</span>
          {!isCollapsed && <span>{item.label}</span>}
        </span>
        {!isCollapsed && item.badge !== undefined && item.badge > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold leading-none">
            {item.badge}
          </span>
        )}
        {isCollapsed && item.badge !== undefined && item.badge > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-600" />
        )}
      </button>
    );
  };

  const renderSidebarContent = (isCollapsed = false) => (
    <div className="flex flex-col h-full justify-between bg-white">
      <div className="overflow-y-auto no-scrollbar">
        {/* Brand Logo & Collapse Toggle */}
        <div
          className={`py-3 border-b border-slate-100 flex items-center ${
            isCollapsed ? 'px-3 justify-center' : 'px-4 justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateSidebar('dashboard')}
            className="flex items-center focus:outline-none"
            title="Slick Dashboard"
          >
            {isCollapsed ? (
              <img
                src="/slick-icon.png"
                alt="Slick"
                className="w-10 h-10 rounded-full object-cover"
              />
            ) : (
              <img
                src="/slick-brand-logo.png"
                alt="Slick"
                className="h-11 w-auto max-w-[160px] object-contain"
              />
            )}
          </button>

          {!isCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
              title="Collapse sidebar to icons"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation: Dashboard -> Billing -> Asset Management (Vehicles, Batteries, Chargers) -> Driver Management -> Terms */}
        <nav className={`${isCollapsed ? 'p-2.5' : 'p-3'} space-y-1`}>
          {renderNavButton(
            {
              key: 'dashboard',
              label: 'Dashboard',
              icon: <LayoutDashboard className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'deposits',
              label: 'Billing',
              icon: <IndianRupee className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'security-deposit',
              label: 'Security Deposit',
              icon: <Wallet className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'subscriptions',
              label: 'Subscriptions',
              icon: <Calendar className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {isCollapsed ? (
            <div className="pt-1 pb-1 my-1 border-y border-slate-100 space-y-1">
              {assetSubItems.map((sub) => renderNavButton(sub, true, true))}
            </div>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setAssetMenuOpen((prev) => !prev)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] transition-all ${
                  isAssetSection
                    ? 'text-slate-950 font-bold bg-slate-50'
                    : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={isAssetSection ? 'text-[#4D7C0F]' : ''}>
                    <Layers className="w-4 h-4" />
                  </span>
                  <span>Asset Management</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    assetMenuOpen ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>

              {assetMenuOpen && (
                <div className="ml-4 pl-2.5 border-l border-slate-200 space-y-0.5">
                  {assetSubItems.map((sub) => renderNavButton(sub, false, true))}
                </div>
              )}
            </div>
          )}

          {renderNavButton(
            {
              key: 'drivers',
              label: 'Driver Management',
              icon: <Users className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'clients',
              label: 'Client',
              icon: <Briefcase className="w-4 h-4" />,
              badge: clientIssues.filter((i) => i.status !== 'Resolved').length || undefined,
            },
            isCollapsed
          )}

          {isCollapsed ? (
            <div className="pt-1 pb-1 my-1 border-y border-slate-100 space-y-1">
              {zoneSubItems.map((sub) => renderNavButton(sub, true, true))}
            </div>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setZoneMenuOpen((prev) => !prev)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] transition-all ${
                  isZoneSection
                    ? 'text-slate-950 font-bold bg-slate-50'
                    : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={isZoneSection ? 'text-[#4D7C0F]' : ''}>
                    <MapPin className="w-4 h-4" />
                  </span>
                  <span>Zones</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {!zoneMenuOpen && activeZoneAlertsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold leading-none">
                      {activeZoneAlertsCount}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      zoneMenuOpen ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </span>
              </button>

              {zoneMenuOpen && (
                <div className="ml-4 pl-2.5 border-l border-slate-200 space-y-0.5">
                  {zoneSubItems.map((sub) => renderNavButton(sub, false, true))}
                </div>
              )}
            </div>
          )}

          {renderNavButton(
            {
              key: 'requests',
              label: 'Service & Leave',
              icon: <ClipboardList className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'staff',
              label: 'Staff Accounts',
              icon: <ShieldCheck className="w-4 h-4" />,
            },
            isCollapsed
          )}

          {renderNavButton(
            {
              key: 'terms',
              label: 'Terms & Conditions',
              icon: <FileText className="w-4 h-4" />,
            },
            isCollapsed
          )}
        </nav>
      </div>

      {/* Bottom Settings Menu & Expand Toggle */}
      <div
        className={`${
          isCollapsed ? 'p-2.5' : 'p-3'
        } border-t border-slate-100 space-y-1`}
      >
        {isCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            className="hidden lg:flex w-full items-center justify-center p-2.5 rounded-xl text-slate-500 hover:bg-slate-50 hover:text-slate-950 transition-colors"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          title="Settings"
          onClick={() => {
            setSection('settings');
            setMobileMenuOpen(false);
          }}
          className={`relative w-full flex items-center ${
            isCollapsed
              ? 'justify-center px-2 py-2'
              : 'justify-between px-3 py-2'
          } rounded-xl text-[13px] transition-all ${
            section === 'settings'
              ? 'bg-[#F7FEE7] text-slate-950 font-bold'
              : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-950'
          }`}
        >
          {section === 'settings' && (
            <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#84CC16]" />
          )}
          <span
            className={`flex items-center ${
              isCollapsed ? 'justify-center' : 'gap-2.5'
            }`}
          >
            <span className={section === 'settings' ? 'text-[#4D7C0F]' : ''}>
              <Settings className="w-4 h-4" />
            </span>
            {!isCollapsed && <span>Settings</span>}
          </span>
          {!isCollapsed && <span className="w-2 h-2 rounded-full bg-[#65A30D]" />}
        </button>
      </div>
    </div>
  );

  if (!isAuthed) {
    return <AdminLoginScreen onAuthenticated={() => setIsAuthed(true)} />;
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 backdrop-blur-xs flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-72 max-w-[82vw] bg-white border-r border-slate-200 h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Fixed Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900"
              aria-label="Open Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <img
              src="/slick-brand-logo.png"
              alt="Slick"
              className="lg:hidden h-6 w-auto object-contain"
            />
            <h1 className="hidden sm:block text-sm font-bold text-slate-900">
              {sectionLabel}
            </h1>
          </div>

          {/* Right Side: Payment Deduction CTA, Notifications & Logged-in User */}
          <div className="flex items-center gap-2.5 relative">
            <button
              type="button"
              title="Payment Deduction (No-Bill Leave / Service Days)"
              onClick={() => setSection('deductions')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                section === 'deductions'
                  ? 'bg-[#C8F23A] border-[#C8F23A] text-slate-950'
                  : 'bg-[#F7FEE7] border-[#D9F99D] text-[#3F6212] hover:bg-[#C8F23A] hover:text-slate-950'
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Deduction</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setAdminMenuOpen(false);
              }}
              className="relative p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C8F23A] text-slate-950 text-[10px] font-extrabold flex items-center justify-center border border-white">
                  {notifications.length}
                </span>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setAdminMenuOpen((prev) => !prev);
                  setNotificationsOpen(false);
                }}
                className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors"
              >
                <div className="w-7 h-7 rounded-lg bg-[#C8F23A] text-slate-950 flex items-center justify-center">
                  <User className="w-4 h-4" />
                </div>
                <div className="text-left hidden sm:block">
                  <span className="text-xs font-bold text-slate-900 block leading-tight">
                    Slick Admin
                  </span>
                  <span className="text-[10px] text-slate-500 block leading-tight">
                    Logged in
                  </span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {adminMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAdminMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-12 w-52 rounded-2xl border border-slate-200 bg-white shadow-xl p-1.5 z-50">
                    <div className="px-3 py-2 border-b border-slate-100 mb-1">
                      <p className="text-xs font-bold text-slate-950">Slick Admin</p>
                      <p className="text-[10px] text-slate-500">Administrator Session</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSection('settings');
                        setAdminMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors"
                    >
                      <User className="w-3.5 h-3.5 text-slate-500" />
                      Go to Profile
                    </button>
                    <button
                      type="button"
                      onClick={handleLogoutAdmin}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Logout
                    </button>
                  </div>
                </>
              )}
            </div>

            {notificationsOpen && (
              <div className="absolute right-0 top-12 w-80 rounded-2xl border border-slate-200 bg-white shadow-xl p-3 space-y-2 z-50">
                <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-950">
                    Notifications ({notifications.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen(false)}
                    className="text-slate-400 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    All caught up — no pending alerts.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-1.5">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setSection(n.targetSection);
                          setNotificationsOpen(false);
                        }}
                        className="w-full text-left rounded-xl bg-slate-50 hover:bg-[#F7FEE7] p-2.5 transition-colors"
                      >
                        <p className="text-xs font-bold text-slate-900">
                          {n.title}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {n.detail}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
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
                    if (opts?.tab) {
                      navigateSidebar(opts.tab);
                    } else {
                      navigateSidebar(target);
                    }
                    if (opts?.openOnboarding) setOpenDriverOnboarding(true);
                  }}
                />
              )}

              {section === 'vehicles' && (
                <VehiclesTab
                  navSeq={assetNavSeq}
                  vehicles={vehicles}
                  batteries={batteries}
                  chargers={chargers}
                  assignments={assignments}
                  drivers={drivers}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'batteries' && (
                <BatteriesTab
                  navSeq={assetNavSeq}
                  batteries={batteries}
                  vehicles={vehicles}
                  chargers={chargers}
                  assignments={assignments}
                  drivers={drivers}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'chargers' && (
                <ChargersTab
                  navSeq={assetNavSeq}
                  chargers={chargers}
                  vehicles={vehicles}
                  batteries={batteries}
                  assignments={assignments}
                  drivers={drivers}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'drivers' && (
                <DriverManagementView
                  drivers={drivers}
                  vehicles={vehicles}
                  batteries={batteries}
                  chargers={chargers}
                  assignments={assignments}
                  zones={zones}
                  zoneAlerts={zoneAlerts}
                  onResolveZoneAlert={handleResolveZoneAlert}
                  depositSettings={depositSettings}
                  subscriptionPlans={subscriptionPlans}
                  initialOnboardingOpen={openDriverOnboarding}
                  onConsumeOnboardingFlag={() => setOpenDriverOnboarding(false)}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'clients' && (
                <ClientManagementView
                  clients={clients}
                  clientIssues={clientIssues}
                  vehicles={vehicles}
                  batteries={batteries}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'zones' && (
                <ZoneManagementView
                  zones={zones}
                  drivers={drivers}
                  zoneAssignments={zoneAssignments}
                  zoneAlerts={zoneAlerts}
                  onResolveZoneAlert={handleResolveZoneAlert}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'zone-alerts' && (
                <ZoneAlertsView
                  zoneAlerts={zoneAlerts}
                  onResolveZoneAlert={handleResolveZoneAlert}
                  onRefresh={refreshAll}
                  onOpenZones={() => navigateSidebar('zones')}
                />
              )}

              {section === 'requests' && (
                <ServiceLeaveRequestsView
                  requests={driverRequests}
                  drivers={drivers}
                  subscriptionPlans={subscriptionPlans}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'staff' && (
                <StaffAccountsView
                  staffAccounts={staffAccounts}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'deductions' && (
                <PaymentDeductionView
                  drivers={drivers}
                  subscriptionPlans={subscriptionPlans}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'deposits' && (
                <BillingManagementView
                  drivers={drivers}
                  subscriptionPlans={subscriptionPlans}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'security-deposit' && (
                <FixedDepositView
                  settings={depositSettings}
                  drivers={drivers}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'subscriptions' && (
                <SubscriptionPlansTab
                  plans={subscriptionPlans}
                  drivers={drivers}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'terms' && (
                <TermsSettingsView
                  terms={termsSettings}
                  onRefresh={refreshAll}
                />
              )}

              {section === 'settings' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-bold text-slate-950">
                        Settings &amp; Connections
                      </h2>
                      <p className="text-sm text-slate-500 mt-0.5">
                        Manage JBD Smart BMS → Slick Driver sync, database connection, and payment integrations.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshAll()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold shrink-0"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Refresh Connections
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* JBD Smart BMS -> Slick Driver Connection */}
                    <div className="rounded-2xl border border-[#BEF264] bg-[#F7FEE7] p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-[#C8F23A] text-slate-950 flex items-center justify-center">
                            <Smartphone className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-slate-950">
                              JBD Smart BMS → Slick Driver Sync
                            </h3>
                            <p className="text-xs text-slate-600">
                              Live mobile app synchronization
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white text-[#3F6212] text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Connected
                        </span>
                      </div>
                      <div className="rounded-xl bg-white p-3.5 text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Sync Endpoint</span>
                          <code className="font-mono font-bold text-slate-900">
                            /api/sync/driver
                          </code>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Synced Drivers</span>
                          <span className="font-bold text-slate-950">
                            {drivers.length}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Paired Batteries</span>
                          <span className="font-bold text-slate-950">
                            {batteries.filter((b) => Boolean(b.bmsMacAddress)).length} / {batteries.length}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Supabase & Storage Connection */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                            <Database className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-slate-950">
                              {supabaseActive ? 'Supabase Connected' : 'Local Persistent DB'}
                            </h3>
                            <p className="text-xs text-slate-500">
                              {supabaseActive
                                ? 'Using Supabase Postgres + Storage'
                                : 'Using local JSON database'}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-xs font-bold">
                          <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                          Active
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3.5 text-xs space-y-2">
                        <p className="text-slate-600">
                          Manage database schema migrations and storage buckets for driver KYC and vehicle media.
                        </p>
                        <button
                          type="button"
                          onClick={() => setSupabaseModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 hover:border-slate-900"
                        >
                          <Database className="w-3.5 h-3.5 text-[#3F6212]" />
                          View Supabase Schema &amp; Setup
                        </button>
                      </div>
                    </div>

                    {/* Driver App Direct Updates & Older Version Blocker */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs md:col-span-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                            <Download className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-slate-950">
                              Slick Driver App Updates (Direct In-App Push)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Publish a new APK version so older installed apps show a full-screen white update blocker (&ldquo;Your new version is available. Please download it&rdquo;) and update in-place without uninstalling.
                            </p>
                          </div>
                        </div>
                        {appRelease.apkUrl ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-xs font-bold shrink-0">
                            Published: v{appRelease.versionName} (Build {appRelease.versionCode})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold shrink-0">
                            No Update Published
                          </span>
                        )}
                      </div>

                      {releaseNotice && (
                        <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] px-3.5 py-2.5 text-xs font-semibold text-[#3F6212]">
                          {releaseNotice}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            New Version Name
                          </label>
                          <input
                            type="text"
                            value={appRelease.versionName}
                            onChange={(e) =>
                              setAppRelease((prev) => ({
                                ...prev,
                                versionName: e.target.value,
                              }))
                            }
                            placeholder="e.g. 1.0.1"
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            New Version Code (Integer &gt; old build)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={appRelease.versionCode}
                            onChange={(e) =>
                              setAppRelease((prev) => ({
                                ...prev,
                                versionCode: Math.max(1, Number(e.target.value || 1)),
                              }))
                            }
                            placeholder="e.g. 2"
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-900"
                          />
                        </div>
                      </div>

                      <div className="text-xs space-y-1.5">
                        <label className="block font-semibold text-slate-700">
                          Direct APK Download URL (GitHub Release / Cloud HTTPS or Upload Below)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="url"
                            value={appRelease.apkUrl}
                            onChange={(e) =>
                              setAppRelease((prev) => ({
                                ...prev,
                                apkUrl: e.target.value,
                              }))
                            }
                            placeholder="https://github.com/.../releases/download/v1.0.1/Slick-Driver.apk"
                            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-900"
                          />
                          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:border-slate-900 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{apkUploading ? 'Uploading APK...' : 'Upload .apk'}</span>
                            <input
                              type="file"
                              accept=".apk,application/vnd.android.package-archive"
                              className="hidden"
                              disabled={apkUploading}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setApkUploading(true);
                                setReleaseNotice(null);
                                try {
                                  const uploaded = await api.uploadAppReleaseApk(file);
                                  setAppRelease((prev) => ({
                                    ...prev,
                                    apkUrl: uploaded.downloadUrl,
                                  }));
                                  setReleaseNotice(
                                    `Uploaded ${uploaded.fileName}. Click "Publish Update" below to activate it for drivers.`
                                  );
                                } catch (err) {
                                  setReleaseNotice(
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to upload APK file.'
                                  );
                                } finally {
                                  setApkUploading(false);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <div className="text-xs">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Release Notes / Message Shown to Drivers
                        </label>
                        <textarea
                          rows={2}
                          value={appRelease.releaseNotes || ''}
                          onChange={(e) =>
                            setAppRelease((prev) => ({
                              ...prev,
                              releaseNotes: e.target.value,
                            }))
                          }
                          placeholder="e.g. New features & performance improvements. Please download and update."
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-slate-900"
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={appRelease.mandatory !== false}
                            onChange={(e) =>
                              setAppRelease((prev) => ({
                                ...prev,
                                mandatory: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 accent-[#65A30D]"
                          />
                          <span>
                            Block older app versions until updated (Full-screen white prompt)
                          </span>
                        </label>

                        <div className="flex items-center gap-2">
                          {appRelease.apkUrl && (
                            <button
                              type="button"
                              disabled={releaseBusy}
                              onClick={async () => {
                                setReleaseBusy(true);
                                setReleaseNotice(null);
                                try {
                                  const cleared = await api.publishAppRelease({
                                    versionName: '1.0.0',
                                    versionCode: 1,
                                    apkUrl: '',
                                    releaseNotes: '',
                                    mandatory: true,
                                  });
                                  setAppRelease(cleared);
                                  setReleaseNotice('Cleared published update blocker.');
                                } finally {
                                  setReleaseBusy(false);
                                }
                              }}
                              className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold"
                            >
                              Unblock / Clear
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={releaseBusy || !appRelease.apkUrl.trim()}
                            onClick={async () => {
                              setReleaseBusy(true);
                              setReleaseNotice(null);
                              try {
                                const saved = await api.publishAppRelease(appRelease);
                                setAppRelease(saved);
                                setReleaseNotice(
                                  `Published v${saved.versionName} (Build ${saved.versionCode}). Older apps will now prompt drivers to download directly.`
                                );
                              } finally {
                                setReleaseBusy(false);
                              }
                            }}
                            className="px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                          >
                            {releaseBusy ? 'Publishing...' : 'Publish Update'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Razorpay & Payment Sync */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-2xs md:col-span-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                            <CreditCard className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-slate-950">
                              Razorpay Payment Gateway &amp; Subscription Sync
                            </h3>
                            <p className="text-xs text-slate-500">
                              Connected for Security Deposit email payment links and Slick Driver Wallet subscriptions.
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Configured
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Native-App Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]"
      >
        {([
          { key: 'dashboard', label: 'Home', icon: LayoutDashboard },
          { key: 'deposits', label: 'Billing', icon: IndianRupee },
          { key: 'drivers', label: 'Drivers', icon: Users },
          { key: 'vehicles', label: 'Vehicles', icon: Bike },
        ] as const).map((tab) => {
          const IconComp = tab.icon;
          const active = section === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                navigateSidebar(tab.key);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
                active ? 'text-slate-950 font-extrabold' : 'text-slate-500 font-medium'
              }`}
            >
              <div
                className={`px-3 py-1 rounded-full transition-colors ${
                  active ? 'bg-[#C8F23A] text-slate-950' : ''
                }`}
              >
                <IconComp className="w-4 h-4" />
              </div>
              <span className="text-[10px] mt-0.5 leading-none">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`relative flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
            mobileMenuOpen ||
            !(['dashboard', 'deposits', 'drivers', 'vehicles'] as string[]).includes(section)
              ? 'text-slate-950 font-extrabold'
              : 'text-slate-500 font-medium'
          }`}
        >
          <div
            className={`relative px-3 py-1 rounded-full ${
              !(['dashboard', 'deposits', 'drivers', 'vehicles'] as string[]).includes(section)
                ? 'bg-[#C8F23A] text-slate-950'
                : ''
            }`}
          >
            <Menu className="w-4 h-4" />
            {(activeZoneAlertsCount > 0 || notifications.length > 0) && (
              <span className="absolute top-0.5 right-2 w-2 h-2 rounded-full bg-red-600" />
            )}
          </div>
          <span className="text-[10px] mt-0.5 leading-none">More</span>
        </button>
      </nav>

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
