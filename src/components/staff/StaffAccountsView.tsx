import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { StaffAccount } from '../../types';
import { api } from '../../services/api';
import { EmptyState, Input, Select } from '../ui/Common';

const STAFF_ROLES = [
  'Field Staff',
  'Hub Manager',
  'Service Technician',
  'Onboarding Coordinator',
  'Operations Support',
  'Fleet Inspector',
] as const;

interface StaffAccountsViewProps {
  staffAccounts: StaffAccount[];
  onRefresh: () => Promise<void>;
}

export const StaffAccountsView: React.FC<StaffAccountsViewProps> = ({
  staffAccounts,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffAccount | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<string>('Field Staff');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staffAccounts.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.role.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q)
      );
    });
  }, [staffAccounts, search, statusFilter]);

  const activeCount = staffAccounts.filter((s) => s.status === 'Active').length;
  const inactiveCount = staffAccounts.length - activeCount;

  const openCreate = () => {
    setEditing(null);
    setName('');
    setEmail('');
    setPhone('');
    setRole('Field Staff');
    setStatus('Active');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (staff: StaffAccount) => {
    setEditing(staff);
    setName(staff.name);
    setEmail(staff.email);
    setPhone(staff.phone || '');
    setRole(staff.role || 'Field Staff');
    setStatus(staff.status);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName) {
      setError('Please enter the staff member name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateStaffAccount(editing.id, {
          name: trimmedName,
          email: trimmedEmail,
          phone: phone.trim(),
          role,
          status,
        });
        setNotice(`Updated staff account for ${trimmedName}.`);
      } else {
        await api.createStaffAccount({
          name: trimmedName,
          email: trimmedEmail,
          phone: phone.trim(),
          role,
          status,
        });
        setNotice(
          `Created staff account for ${trimmedEmail}. They can now sign in to the Slick Staff app with Email OTP.`
        );
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save staff account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (staff: StaffAccount) => {
    setBusyId(staff.id);
    setError(null);
    setNotice(null);
    try {
      const nextStatus = staff.status === 'Active' ? 'Inactive' : 'Active';
      await api.updateStaffAccount(staff.id, { status: nextStatus });
      setNotice(
        nextStatus === 'Active'
          ? `${staff.name} is now Active and can log in via Email OTP.`
          : `${staff.name} is now Inactive and blocked from logging in.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (staff: StaffAccount) => {
    if (!window.confirm(`Delete staff account "${staff.name}" (${staff.email})? They will no longer be able to sign in.`)) {
      return;
    }
    setBusyId(staff.id);
    setError(null);
    setNotice(null);
    try {
      await api.deleteStaffAccount(staff.id);
      setNotice(`Removed staff account for ${staff.email}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete staff account.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-950">Staff Accounts</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Create and manage authorized staff emails for the Slick Staff mobile &amp; web app.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#b8e427] text-slate-950 text-sm font-bold transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Staff Account
        </button>
      </div>

      {/* Info Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        <div className="text-xs text-emerald-900 leading-relaxed">
          <strong>Email OTP Access Control:</strong> Only <strong>Active</strong> staff emails created here can receive a login OTP and sign in to the <strong>Slick Staff</strong> app. Deactivating or deleting an account immediately blocks future logins.
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Staff</p>
          <p className="text-2xl font-extrabold text-slate-950 mt-1">{staffAccounts.length}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Active</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{activeCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Inactive</p>
          <p className="text-2xl font-extrabold text-slate-500 mt-1">{inactiveCount}</p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && !modalOpen && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, role, or phone..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
          />
        </div>
        <div className="flex items-center gap-2">
          {(['all', 'Active', 'Inactive'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                statusFilter === tab
                  ? 'bg-slate-950 text-white border-slate-950'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab === 'all' ? 'All' : tab}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Mail className="w-7 h-7" />}
            title={staffAccounts.length === 0 ? 'No staff accounts yet' : 'No matching staff accounts'}
            description={
              staffAccounts.length === 0
                ? 'Add your first staff member email so they can log in to the Slick Staff app with Email OTP.'
                : 'Try clearing your search or status filter.'
            }
            actionLabel={staffAccounts.length === 0 ? 'Add Staff Account' : undefined}
            onAction={staffAccounts.length === 0 ? openCreate : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Email (OTP Login)</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((staff) => (
                  <tr key={staff.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-slate-950">{staff.name}</p>
                      {staff.phone && (
                        <p className="text-xs text-slate-500 mt-0.5">{staff.phone}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                      {staff.email}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                        {staff.role}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                          staff.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            staff.status === 'Active' ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {staff.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500">
                      {staff.lastLoginAt
                        ? new Date(staff.lastLoginAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Never'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === staff.id}
                          onClick={() => handleToggleStatus(staff)}
                          title={staff.status === 'Active' ? 'Disable login' : 'Enable login'}
                          className={`p-2 rounded-lg border text-xs font-semibold transition-colors ${
                            staff.status === 'Active'
                              ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {staff.status === 'Active' ? (
                            <UserX className="w-3.5 h-3.5" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === staff.id}
                          onClick={() => openEdit(staff)}
                          title="Edit staff"
                          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === staff.id}
                          onClick={() => handleDelete(staff)}
                          title="Delete staff"
                          className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-950">
                  {editing ? 'Edit Staff Account' : 'Add Staff Account'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Staff will sign in to the Slick Staff app using this email and a 6-digit Email OTP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Karthik Raja"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Email Address (for OTP Login)
                </label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. staff@slickelectric.in"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Phone Number (Optional)
                </label>
                <Input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Role</label>
                <Select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                >
                  <option value="Active">Active (Can log in)</option>
                  <option value="Inactive">Inactive (Login blocked)</option>
                </Select>
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#b8e427] text-slate-950 text-xs font-bold disabled:opacity-60"
              >
                {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                {editing ? 'Save Changes' : 'Create Staff Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
