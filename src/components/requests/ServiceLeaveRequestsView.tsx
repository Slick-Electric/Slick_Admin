import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  DriverRequestKind,
  DriverRequestRecord,
  DriverRequestStatus,
} from '../../types';
import { api } from '../../services/api';
import {
  ConfirmModal,
  EmptyState,
  Input,
  Select,
  StatusBadge,
  formatDate,
} from '../ui/Common';

interface ServiceLeaveRequestsViewProps {
  requests: DriverRequestRecord[];
  onRefresh: () => Promise<void>;
}

function formatYmd(ymd?: string): string {
  if (!ymd) return '—';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getLeaveDaysCount(fromDate?: string, toDate?: string): number | null {
  if (!fromDate) return null;
  const f = new Date(fromDate.slice(0, 10));
  const t = new Date((toDate || fromDate).slice(0, 10));
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return null;
  const diff = Math.round((t.getTime() - f.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return diff > 0 ? diff : 1;
}

export const ServiceLeaveRequestsView: React.FC<ServiceLeaveRequestsViewProps> = ({
  requests,
  onRefresh,
}) => {
  const [kindTab, setKindTab] = useState<'all' | DriverRequestKind>('all');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DriverRequestStatus>('ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DriverRequestRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const pendingLeaveCount = useMemo(
    () => requests.filter((r) => r.kind === 'leave' && r.status === 'Pending').length,
    [requests]
  );
  const pendingServiceCount = useMemo(
    () => requests.filter((r) => r.kind === 'service' && r.status === 'Pending').length,
    [requests]
  );
  const totalLeaveCount = useMemo(
    () => requests.filter((r) => r.kind === 'leave').length,
    [requests]
  );
  const totalServiceCount = useMemo(
    () => requests.filter((r) => r.kind === 'service').length,
    [requests]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (kindTab !== 'all' && r.kind !== kindTab) return false;
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.driverName.toLowerCase().includes(q) ||
        r.driverPhone.toLowerCase().includes(q) ||
        (r.slickDriverId || '').toLowerCase().includes(q) ||
        (r.vehicleRegNo || '').toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        (r.details || '').toLowerCase().includes(q)
      );
    });
  }, [requests, kindTab, statusFilter, search]);

  const handleStatusUpdate = async (
    reqItem: DriverRequestRecord,
    nextStatus: DriverRequestStatus
  ) => {
    setBusyId(reqItem.id);
    setActionError(null);
    try {
      const note =
        remarkDrafts[reqItem.id] !== undefined
          ? remarkDrafts[reqItem.id]
          : reqItem.adminNote;
      await api.updateDriverRequest(reqItem.id, {
        status: nextStatus,
        adminNote: note,
      });
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update request status'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDriverRequest(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to delete request'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">
            Service &amp; Leave Requests
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Review driver vehicle service tickets and approve or reject driver leave requests.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-900 text-xs font-bold text-slate-800 shrink-0"
        >
          <RefreshCw className="w-4 h-4 text-[#4D7C0F]" />
          Refresh Requests
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Total Requests</span>
          <p className="text-2xl font-extrabold text-slate-950 mt-2">
            {requests.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {pendingLeaveCount + pendingServiceCount} pending action
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Leave Requests</span>
            <Calendar className="w-4 h-4 text-[#4D7C0F]" />
          </div>
          <p className="text-2xl font-extrabold text-slate-950 mt-2">
            {totalLeaveCount}
          </p>
          <p className="text-xs text-amber-700 font-semibold mt-1">
            {pendingLeaveCount} pending approval
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Service Requests</span>
            <Wrench className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-950 mt-2">
            {totalServiceCount}
          </p>
          <p className="text-xs text-amber-700 font-semibold mt-1">
            {pendingServiceCount} pending review
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Approved / Completed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-950 mt-2">
            {
              requests.filter(
                (r) => r.status === 'Approved' || r.status === 'Completed'
              ).length
            }
          </p>
          <p className="text-xs text-slate-500 mt-1">Synced live to driver app</p>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => setKindTab('all')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                kindTab === 'all'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              All ({requests.length})
            </button>
            <button
              type="button"
              onClick={() => setKindTab('leave')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                kindTab === 'leave'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Leave Requests ({totalLeaveCount})
            </button>
            <button
              type="button"
              onClick={() => setKindTab('service')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                kindTab === 'service'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Service Requests ({totalServiceCount})
            </button>
          </div>

          <div className="flex flex-1 sm:flex-initial items-center gap-2.5 min-w-[260px]">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search driver, phone, issue..."
                className="pl-9"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | DriverRequestStatus)
              }
              className="w-40"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Approved">Approved</option>
              <option value="Completed">Completed</option>
              <option value="Rejected">Rejected</option>
            </Select>
          </div>
        </div>

        {actionError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
            {actionError}
          </div>
        )}

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-6 h-6" />}
            title="No service or leave requests yet"
            description="When drivers raise a Service Request or Leave Request from the Slick Driver mobile app, it appears here for your approval."
          />
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => {
              const isBusy = busyId === item.id;
              const daysCount =
                item.kind === 'leave'
                  ? getLeaveDaysCount(item.fromDate, item.toDate)
                  : null;
              const draftNote =
                remarkDrafts[item.id] !== undefined
                  ? remarkDrafts[item.id]
                  : item.adminNote || '';

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            item.kind === 'leave'
                              ? 'bg-purple-50 text-purple-700 border border-purple-200'
                              : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}
                        >
                          {item.kind === 'leave' ? (
                            <Calendar className="w-3 h-3" />
                          ) : (
                            <Wrench className="w-3 h-3" />
                          )}
                          {item.kind === 'leave' ? 'Leave Request' : 'Service Request'}
                        </span>
                        <StatusBadge status={item.status} />
                        {item.slickDriverId && (
                          <span className="text-[11px] font-mono font-bold text-[#3F6212] bg-[#ECFCCB] px-2 py-0.5 rounded-full">
                            {item.slickDriverId}
                          </span>
                        )}
                        <span className="text-xs text-slate-400">
                          Requested {formatDate(item.createdAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                        <h3 className="text-base font-bold text-slate-950">
                          {item.title}
                        </h3>
                        <span className="text-xs font-semibold text-slate-700">
                          Driver: {item.driverName} ({item.driverPhone})
                        </span>
                        {item.vehicleRegNo && (
                          <span className="text-xs font-mono text-slate-500">
                            Vehicle: {item.vehicleRegNo}
                          </span>
                        )}
                      </div>

                      {item.kind === 'leave' && item.fromDate && (
                        <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                          <Calendar className="w-3.5 h-3.5 text-[#4D7C0F]" />
                          <span className="font-semibold text-slate-900">
                            {formatYmd(item.fromDate)}
                            {item.toDate && item.toDate !== item.fromDate
                              ? ` → ${formatYmd(item.toDate)}`
                              : ''}
                          </span>
                          {daysCount && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px]">
                              {daysCount} {daysCount === 1 ? 'day' : 'days'}
                            </span>
                          )}
                        </div>
                      )}

                      {item.details && (
                        <p className="text-xs text-slate-600 bg-white rounded-xl border border-slate-200 px-3 py-2">
                          {item.details}
                        </p>
                      )}
                    </div>

                    {/* Admin Remark + Action Controls */}
                    <div className="w-full lg:w-[340px] shrink-0 space-y-2.5">
                      <Input
                        value={draftNote}
                        onChange={(e) =>
                          setRemarkDrafts((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional admin note for driver..."
                        className="text-xs"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        {item.kind === 'leave' ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Approved'}
                              onClick={() => void handleStatusUpdate(item, 'Approved')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve Leave
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Rejected'}
                              onClick={() => void handleStatusUpdate(item, 'Rejected')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-bold disabled:opacity-45"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'In Progress'}
                              onClick={() =>
                                void handleStatusUpdate(item, 'In Progress')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-bold disabled:opacity-45"
                            >
                              In Progress
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Completed'}
                              onClick={() =>
                                void handleStatusUpdate(item, 'Completed')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Mark Done
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Rejected'}
                              onClick={() => void handleStatusUpdate(item, 'Rejected')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-bold disabled:opacity-45"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(item)}
                          className="ml-auto p-2 rounded-xl border border-slate-200 bg-white hover:border-red-300 text-slate-500 hover:text-red-600"
                          title="Delete request"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Request"
        description={`Delete this ${deleteTarget?.kind || ''} request from ${
          deleteTarget?.driverName || 'driver'
        }?`}
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
