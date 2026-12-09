import React from 'react';
import {
  Activity,
  BatteryCharging,
  Bike,
  CheckCircle2,
  PlugZap,
  RefreshCw,
  Smartphone,
  UserPlus,
  Users,
} from 'lucide-react';
import type { Battery, Charger, Driver, Vehicle } from '../../types';
import { StatusBadge, formatDate } from '../ui/Common';

interface DashboardViewProps {
  vehicles: Vehicle[];
  chargers: Charger[];
  batteries: Battery[];
  drivers: Driver[];
  onNavigate: (section: 'vehicles' | 'drivers', options?: { tab?: 'vehicles' | 'chargers' | 'batteries'; openOnboarding?: boolean }) => void;
  onRefresh: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  vehicles,
  chargers,
  batteries,
  drivers,
  onNavigate,
  onRefresh,
}) => {
  const vehAvailable = vehicles.filter((v) => v.status === 'Available').length;
  const vehAssigned = vehicles.filter((v) => v.status === 'Assigned').length;
  const vehMaint = vehicles.filter((v) => v.status === 'Under Maintenance').length;

  const batAssigned = batteries.filter((b) => b.status === 'Assigned').length;
  const chgAssigned = chargers.filter((c) => c.status === 'Assigned').length;

  const drvActive = drivers.filter((d) => d.applicationStatus === 'Active').length;
  const drvPending = drivers.filter(
    (d) =>
      d.applicationStatus !== 'Active' &&
      d.applicationStatus !== 'Rejected' &&
      d.applicationStatus !== 'Draft'
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3F6212] bg-[#ECFCCB] px-2.5 py-1 rounded-full">
            <Activity className="w-3.5 h-3.5" />
            Slick Electric Operations
          </span>
          <h1 className="text-2xl font-bold text-slate-950 mt-2">Fleet &amp; Driver Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time overview of petrol bikes, JBD Smart BMS batteries, chargers, and synced riders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-slate-900 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#4D7C0F]" />
            Refresh Sync
          </button>
          <button
            type="button"
            onClick={() => onNavigate('vehicles', { tab: 'vehicles' })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 hover:border-slate-900 transition-colors"
          >
            <Bike className="w-4 h-4 text-[#4D7C0F]" />
            Manage Fleet
          </button>
          <button
            type="button"
            onClick={() => onNavigate('drivers', { openOnboarding: true })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold transition-colors shadow-xs"
          >
            <UserPlus className="w-4 h-4" />
            New Driver Onboarding
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Fleet Vehicles</span>
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <Bike className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{vehicles.length}</p>
          <p className="text-xs text-slate-500 mt-2">
            <span className="text-[#3F6212] font-semibold">{vehAvailable} Available</span> •{' '}
            {vehAssigned} Assigned • {vehMaint} Maint.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">JBD Smart Batteries</span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 flex items-center justify-center text-sky-600">
              <BatteryCharging className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{batteries.length}</p>
          <p className="text-xs text-slate-500 mt-2">
            <span className="text-sky-700 font-semibold">{batAssigned} Assigned</span> •{' '}
            {batteries.length - batAssigned} Unassigned
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Fleet Chargers</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
              <PlugZap className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{chargers.length}</p>
          <p className="text-xs text-slate-500 mt-2">
            <span className="text-amber-700 font-semibold">{chgAssigned} Assigned</span> •{' '}
            {chargers.length - chgAssigned} Available
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Registered Drivers</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{drivers.length}</p>
          <p className="text-xs text-slate-500 mt-2">
            <span className="text-emerald-700 font-semibold">{drvActive} Active</span> •{' '}
            {drvPending} In Review
          </p>
        </div>
      </div>

      {/* Sync Status & Recent Drivers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#4D7C0F]" />
                Slick Electric (JBD Smart BMS) Synced Drivers
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Drivers created or updated here automatically sync their profile, status, vehicle, and BMS MAC with the mobile app.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('drivers')}
              className="text-xs font-bold text-[#3F6212] hover:underline"
            >
              View all drivers →
            </button>
          </div>

          {drivers.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No drivers registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Driver</th>
                    <th className="py-2.5 pr-4 font-semibold">Company / Hub</th>
                    <th className="py-2.5 pr-4 font-semibold">Assigned Vehicle &amp; BMS</th>
                    <th className="py-2.5 pr-4 font-semibold">Status</th>
                    <th className="py-2.5 font-semibold">App Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drivers.slice(0, 6).map((drv) => {
                    const veh = vehicles.find((v) => v.id === drv.assignedVehicleId);
                    const bat = batteries.find((b) => b.id === drv.assignedBatteryId);
                    return (
                      <tr key={drv.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-slate-950">{drv.fullName}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {drv.slickDriverId} • {drv.mobileNumber}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="text-xs text-slate-800 font-medium">
                            {drv.deliveryCompany === 'Other'
                              ? drv.otherCompanyName
                              : drv.deliveryCompany || 'Independent'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {drv.workingCity || drv.city || '—'}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          {veh ? (
                            <div>
                              <div className="text-xs font-semibold text-slate-900">
                                {veh.registrationNumber} ({veh.brand} {veh.model})
                              </div>
                              <div className="text-[11px] text-[#3F6212] font-mono">
                                {bat?.bmsMacAddress ? `BMS: ${bat.bmsMacAddress}` : 'No BMS MAC'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Not assigned</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={drv.applicationStatus} />
                        </td>
                        <td className="py-3 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {formatDate(drv.lastAppSyncAt || drv.updatedAt)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Quick Asset Breakdown */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between shadow-2xs">
          <div>
            <h2 className="text-base font-bold text-slate-950">Quick Asset Access</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Jump directly to independent Vehicle, Charger, or Battery registries.
            </p>

            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={() => onNavigate('vehicles', { tab: 'vehicles' })}
                className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-900 transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <Bike className="w-5 h-5 text-[#3F6212]" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Vehicles Registry</p>
                    <p className="text-xs text-slate-500">{vehicles.length} petrol fleet bikes</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#3F6212]">Open →</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('vehicles', { tab: 'chargers' })}
                className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-900 transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <PlugZap className="w-5 h-5 text-amber-600" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Chargers Registry</p>
                    <p className="text-xs text-slate-500">{chargers.length} registered chargers</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#3F6212]">Open →</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('vehicles', { tab: 'batteries' })}
                className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-900 transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <BatteryCharging className="w-5 h-5 text-sky-600" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Batteries Registry</p>
                    <p className="text-xs text-slate-500">{batteries.length} JBD smart packs</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#3F6212]">Open →</span>
              </button>
            </div>
          </div>

          <div className="mt-5 p-3.5 rounded-xl bg-[#F7FEE7] border border-[#D9F99D]">
            <p className="text-xs font-bold text-[#3F6212]">JBD Smart BMS Sync Active</p>
            <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
              Mobile app riders authenticating by phone automatically pull their assigned bike, battery MAC address, and KYC status.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
