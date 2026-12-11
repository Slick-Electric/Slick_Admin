import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Save } from 'lucide-react';
import type { TermsSettings } from '../../types';
import { api } from '../../services/api';
import { FieldLabel, Input, formatDate } from '../ui/Common';

interface TermsSettingsViewProps {
  terms: TermsSettings;
  onRefresh: () => Promise<void>;
}

export const TermsSettingsView: React.FC<TermsSettingsViewProps> = ({
  terms,
  onRefresh,
}) => {
  const [title, setTitle] = useState(terms.title || 'Slick Driver Terms & Conditions');
  const [content, setContent] = useState(terms.content || '');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setTitle(terms.title || 'Slick Driver Terms & Conditions');
    setContent(terms.content || '');
  }, [terms]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      setErrorMsg('Terms & Conditions content cannot be empty.');
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await api.updateTermsSettings({
        title: title.trim() || 'Slick Driver Terms & Conditions',
        content: content.trim(),
      });
      await onRefresh();
      setStatusMsg('Terms & Conditions updated. All drivers will see this latest content.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save Terms & Conditions'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">
            Terms &amp; Conditions
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage the Terms &amp; Conditions shown to drivers after OTP verification and in their Profile screen.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 bg-white border border-slate-200 rounded-xl px-3.5 py-2 shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#3F6212]" />
          Last updated: {formatDate(terms.updatedAt)}
        </span>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] px-4 py-3 text-xs font-semibold text-[#3F6212]">
          {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Editor */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs"
        >
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#3F6212]" />
            <h2 className="text-sm font-bold text-slate-950">
              Edit Terms &amp; Conditions
            </h2>
          </div>

          <div>
            <FieldLabel label="Document Title" />
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Slick Driver Terms & Conditions"
            />
          </div>

          <div>
            <FieldLabel
              label="Terms & Conditions Content"
              hint="Shown in Slick Driver app"
            />
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={14}
              placeholder="Enter terms & conditions text for Slick drivers..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 leading-relaxed"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Terms & Conditions'}
            </button>
          </div>
        </form>

        {/* Live Driver App Preview */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-950">
              Driver App Preview
            </h2>
            <span className="text-[11px] font-semibold text-[#3F6212] bg-[#ECFCCB] px-2.5 py-1 rounded-full">
              Mobile View
            </span>
          </div>

          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-3 max-h-[420px] overflow-y-auto">
            <h3 className="text-base font-extrabold text-slate-950">
              {title || 'Slick Driver Terms & Conditions'}
            </h3>
            <div className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">
              {content || 'No content added yet.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
