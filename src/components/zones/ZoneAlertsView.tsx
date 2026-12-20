import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { ZoneOutAlertRecord } from '../../types';
import { EmptyState, Input, Select } from '../ui/Common';

interface ZoneAlertsViewProps {
  zoneAlerts: ZoneOutAlertRecord[];
  onResolveZoneAlert: (alertId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenZones?: () => void;
}

export const ZoneAlertsView: React.FC<ZoneAlertsViewProps> = ({
  zoneAlerts,
  onResolveZoneAlert,
  onRefresh,
  onOpenZones,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Resolved'>('ALL');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const activeCount = useMemo(
    () => zoneAlerts.filter((a) => a.status === 'Active').length,
    [zoneAlerts]
  );
  const resolvedCount = useMemo(
    () => zoneAlerts.filter((a) => a.status === 'Resolved').length,
    [zoneAlerts]
  );

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return zoneAlerts.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.driverName.toLowerCase().includes(q) ||
        (a.slickDriverId || '').toLowerCase().includes(q) ||
        a.driverPhone.toLowerCase().includes(q) ||
        (a.vehicleRegNo || '').toLowerCase().includes(q) ||
        a.zoneNames.join(' ').toLowerCase().includes(q) ||
        a.pincodes.join(' ').toLowerCase().includes(q) ||
        a.message.toLowerCase().includes(q)
      );
    });
  }, [zoneAlerts, search, statusFilter]);

  const handleResolve = async (alertId: string) => {
    setResolvingId(alertId);
    try {
      await onResolveZoneAlert(alertId);
    } finally {
      setResolvingId(null);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Zone Alerts</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Driver boundary alerts triggered when a driver travels outside their assigned operating zones.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onOpenZones && (
            <button
              type="button"
              onClick={onOpenZones}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-400 text-slate-800 text-xs font-semibold transition-colors"
            >
              <MapPin className="w-4 h-4 text-[#3F6212]" />
              Manage Zones
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-xs font-bold transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Alerts
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wide text-red-600">
              Active Alerts
            </span>
            <p className="text-2xl font-extrabold text-red-900 mt-1">{activeCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
              Resolved Alerts
            </span>
            <p className="text-2xl font-extrabold text-emerald-950 mt-1">{resolvedCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Total Logged
            </span>
            <p className="text-2xl font-extrabold text-slate-950 mt-1">{zoneAlerts.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
            <MapPin className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-white shadow-2xs p-4">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search driver name, ID, phone, vehicle, zone, or PIN..."
            className="pl-10"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Resolved')}
        >
          <option value="ALL">All Statuses ({zoneAlerts.length})</option>
          <option value="Active">Active ({activeCount})</option>
          <option value="Resolved">Resolved ({resolvedCount})</option>
        </Select>
      </div>

      {/* Alerts Table */}
      {filteredAlerts.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="w-6 h-6" />}
          title="No zone alerts found"
          description={
            zoneAlerts.length === 0
              ? 'All drivers are operating within their assigned zone boundaries.'
              : 'No zone alerts match your current search or filter.'
          }
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Date &amp; Time</th>
                  <th className="py-3.5 px-4 font-semibold">Driver</th>
                  <th className="py-3.5 px-4 font-semibold">Vehicle</th>
                  <th className="py-3.5 px-4 font-semibold">Allowed Zones</th>
                  <th className="py-3.5 px-4 font-semibold">GPS Location</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAlerts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 text-slate-700 font-medium whitespace-nowrap">
                      {new Date(a.triggeredAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-slate-950">{a.driverName}</p>
                      <p className="text-[11px] text-slate-500">
                        {a.driverPhone}
                        {a.slickDriverId ? ` • ${a.slickDriverId}` : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-700">
                      {a.vehicleRegNo || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      <p className="font-semibold">{a.zoneNames.join(', ') || '—'}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        PINs: {a.pincodes.join(', ') || '—'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px]">
                      <a
                        href={`https://maps.google.com/?q=${a.lat},${a.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#3F6212] hover:underline font-semibold"
                      >
                        {a.lat.toFixed(5)}, {a.lng.toFixed(5)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          a.status === 'Active'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {a.status === 'Active' ? (
                        <button
                          type="button"
                          disabled={resolvingId === a.id}
                          onClick={() => void handleResolve(a.id)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {resolvingId === a.id ? 'Resolving...' : 'Resolve'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {a.resolvedAt
                            ? `Resolved ${new Date(a.resolvedAt).toLocaleDateString('en-IN')}`
                            : 'Resolved'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
