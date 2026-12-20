import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Mic,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Wrench,
  X,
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

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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
  const [scheduleDrafts, setScheduleDrafts] = useState<
    Record<
      string,
      {
        scheduledDate: string;
        scheduledTime: string;
        assignedAgentName: string;
        assignedAgentPhone: string;
      }
    >
  >({});
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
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
  const pendingIssueCount = useMemo(
    () => requests.filter((r) => r.kind === 'issue' && r.status === 'Pending').length,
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
  const totalIssueCount = useMemo(
    () => requests.filter((r) => r.kind === 'issue').length,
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

  const getScheduleDraft = (item: DriverRequestRecord) =>
    scheduleDrafts[item.id] || {
      scheduledDate: item.scheduledDate || '',
      scheduledTime: item.scheduledTime || '',
      assignedAgentName: item.assignedAgentName || '',
      assignedAgentPhone: item.assignedAgentPhone || '',
    };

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
      const sched = getScheduleDraft(reqItem);
      if (nextStatus === 'Scheduled' && (!sched.scheduledDate || !sched.scheduledTime.trim())) {
        setActionError('Please enter both Service Date and Visit Time before scheduling.');
        setBusyId(null);
        return;
      }
      await api.updateDriverRequest(reqItem.id, {
        status: nextStatus,
        adminNote: note,
        ...(reqItem.kind === 'issue' || nextStatus === 'Scheduled'
          ? {
              scheduledDate: sched.scheduledDate || undefined,
              scheduledTime: sched.scheduledTime.trim() || undefined,
              assignedAgentName: sched.assignedAgentName.trim() || undefined,
              assignedAgentPhone: sched.assignedAgentPhone.trim() || undefined,
            }
          : {}),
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
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">
            Issues, Service &amp; Leave Requests
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Review driver issue tickets (photo &amp; voice note), schedule service visits with agents, and manage leave requests.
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
            {pendingLeaveCount + pendingServiceCount + pendingIssueCount} pending action
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Issue Tickets</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-950 mt-2">
            {totalIssueCount}
          </p>
          <p className="text-xs text-amber-700 font-semibold mt-1">
            {pendingIssueCount} pending review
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
              onClick={() => setKindTab('issue')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                kindTab === 'issue'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Issue Tickets ({totalIssueCount})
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
              <option value="Approved">Approved</option>
              <option value="Scheduled">Scheduled</option>
              <option value="In Progress">In Progress</option>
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
              const sched = getScheduleDraft(item);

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
                              : item.kind === 'issue'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}
                        >
                          {item.kind === 'leave' ? (
                            <Calendar className="w-3 h-3" />
                          ) : item.kind === 'issue' ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <Wrench className="w-3 h-3" />
                          )}
                          {item.kind === 'leave'
                            ? 'Leave Request'
                            : item.kind === 'issue'
                              ? 'Issue Ticket'
                              : 'Service Request'}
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

                      {item.issuePhotoUrl && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setPreviewPhoto(item.issuePhotoUrl || null)}
                            className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white"
                          >
                            <img
                              src={item.issuePhotoUrl}
                              alt={item.title}
                              className="h-32 w-48 object-cover transition-transform group-hover:scale-105"
                            />
                            <span className="absolute bottom-1.5 right-1.5 rounded-md bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              View Photo
                            </span>
                          </button>
                        </div>
                      )}

                      {item.voiceNoteUrl && (
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 space-y-1.5 max-w-md">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                            <Mic className="w-3.5 h-3.5 text-[#4D7C0F]" />
                            Voice Note
                            {item.voiceDurationSec
                              ? ` • ${formatDuration(item.voiceDurationSec)}`
                              : ''}
                          </div>
                          <audio
                            controls
                            preload="metadata"
                            src={item.voiceNoteUrl}
                            className="w-full h-9"
                          />
                        </div>
                      )}

                      {(item.scheduledDate || item.scheduledTime || item.assignedAgentName) && (
                        <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                          <span className="inline-flex items-center gap-1 font-bold">
                            <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                            Service Scheduled:
                          </span>
                          {(item.scheduledDate || item.scheduledTime) && (
                            <span className="font-semibold">
                              {formatYmd(item.scheduledDate)}
                              {item.scheduledTime ? ` • ${item.scheduledTime}` : ''}
                            </span>
                          )}
                          {item.assignedAgentName && (
                            <span className="font-semibold">
                              Agent: {item.assignedAgentName}
                              {item.assignedAgentPhone ? ` (${item.assignedAgentPhone})` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Admin Remark + Schedule Controls + Action Buttons */}
                    <div className="w-full lg:w-[380px] shrink-0 space-y-2.5">
                      {item.kind === 'issue' && (
                        <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                            Schedule Service &amp; Assign Agent
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <Input
                              type="date"
                              value={sched.scheduledDate}
                              onChange={(e) =>
                                setScheduleDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: { ...sched, scheduledDate: e.target.value },
                                }))
                              }
                              className="text-xs"
                            />
                            <Input
                              value={sched.scheduledTime}
                              onChange={(e) =>
                                setScheduleDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: { ...sched, scheduledTime: e.target.value },
                                }))
                              }
                              placeholder="Time (e.g. 10:30 AM)"
                              className="text-xs"
                            />
                            <Input
                              value={sched.assignedAgentName}
                              onChange={(e) =>
                                setScheduleDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: { ...sched, assignedAgentName: e.target.value },
                                }))
                              }
                              placeholder="Agent name"
                              className="text-xs"
                            />
                            <Input
                              value={sched.assignedAgentPhone}
                              onChange={(e) =>
                                setScheduleDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: { ...sched, assignedAgentPhone: e.target.value },
                                }))
                              }
                              placeholder="Agent phone"
                              className="text-xs"
                            />
                          </div>
                        </div>
                      )}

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
                        ) : item.kind === 'issue' ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Approved'}
                              onClick={() => void handleStatusUpdate(item, 'Approved')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold disabled:opacity-45"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleStatusUpdate(item, 'Scheduled')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              Schedule Service
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || item.status === 'Completed'}
                              onClick={() => void handleStatusUpdate(item, 'Completed')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold disabled:opacity-45"
                            >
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

      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="relative max-w-3xl max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute -top-3 -right-3 rounded-full bg-white p-1.5 text-slate-900 shadow-lg hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewPhoto}
              alt="Issue attachment"
              className="max-h-[82vh] w-auto rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
