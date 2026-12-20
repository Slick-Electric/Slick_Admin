import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { AssetStatus } from '../../types';

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  let cls = 'bg-slate-100 text-slate-700 border-slate-200';
  if (
    status === 'Available' ||
    status === 'Active' ||
    status === 'Verified' ||
    status === 'Paid' ||
    status === 'Approved' ||
    status === 'Completed'
  ) {
    cls = 'bg-[#ECFCCB] text-[#3F6212] border-[#BEF264]';
  } else if (
    status === 'Assigned' ||
    status === 'Under Verification' ||
    status === 'Registration Completed' ||
    status === 'In Progress' ||
    status === 'Scheduled'
  ) {
    cls = 'bg-sky-50 text-sky-700 border-sky-200';
  } else if (
    status === 'Under Maintenance' ||
    status === 'Uploaded' ||
    status === 'Pending' ||
    status === 'Documents Verification Pending' ||
    status === 'Admin Approval Pending' ||
    status === 'Vehicle Assignment Pending'
  ) {
    cls = 'bg-amber-50 text-amber-700 border-amber-200';
  } else if (status === 'Skipped' || status === 'Refunded') {
    cls = 'bg-slate-100 text-slate-700 border-slate-300';
  } else if (status === 'Inactive' || status === 'Rejected') {
    cls = 'bg-red-50 text-red-700 border-red-200';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cls}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
};

export const ASSET_STATUSES: AssetStatus[] = [
  'Available',
  'Assigned',
  'Under Maintenance',
  'Inactive',
];

export const FieldLabel: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
}> = ({ label, required, hint }) => (
  <div className="flex items-center justify-between mb-1.5">
    <label className="text-xs font-semibold text-slate-700">
      {label}
      {required && <span className="text-red-500 ml-1">*</span>}
    </label>
    {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
  </div>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => (
  <input
    {...props}
    className={`w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#C8F23A]/60 transition-colors ${className}`}
  />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <select
    {...props}
    className={`w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#C8F23A]/60 transition-colors ${className}`}
  >
    {children}
  </select>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => (
  <textarea
    {...props}
    className={`w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#C8F23A]/60 transition-colors ${className}`}
  />
);

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <p className="text-xs text-slate-500 mt-0.5">This action cannot be undone.</p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="text-slate-400 hover:text-slate-900 p-1 rounded-lg"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 mt-4 leading-relaxed">{description}</p>

        <div className="flex items-center justify-end gap-2.5 mt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-semibold text-white transition-colors disabled:opacity-50"
          >
            {loading ? 'Deleting...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center py-16 px-6 text-center rounded-2xl border border-dashed border-slate-300 bg-white">
    <div className="w-12 h-12 rounded-2xl bg-[#ECFCCB] border border-[#BEF264] flex items-center justify-center text-[#3F6212] mb-4">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-slate-900">{title}</h3>
    <p className="text-sm text-slate-500 mt-1 max-w-md">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-sm font-bold transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export function formatBytes(bytes?: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
