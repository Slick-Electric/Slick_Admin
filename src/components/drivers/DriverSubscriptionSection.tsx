import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, CreditCard, RefreshCw } from 'lucide-react';
import type { Driver, DriverSubscription, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import {
  calculateDriverSubscription,
  formatReadableDate,
  getCycleScheduleLabel,
  todayYmd,
} from '../../utils/billing';
import { FieldLabel, Input, Select, StatusBadge } from '../ui/Common';

interface PlanPreviewSelectorProps {
  plans: SubscriptionPlan[];
  selectedPlanId: string;
  onSelectPlanId: (planId: string) => void;
  startDateMode: 'today' | 'custom';
  onStartDateModeChange: (mode: 'today' | 'custom') => void;
  customStartDate: string;
  onCustomStartDateChange: (date: string) => void;
  prorationMode: 'prorated' | 'full_cycle';
  onProrationModeChange: (mode: 'prorated' | 'full_cycle') => void;
  allowSkipOption?: boolean;
}

export const PlanPreviewSelector: React.FC<PlanPreviewSelectorProps> = ({
  plans,
  selectedPlanId,
  onSelectPlanId,
  startDateMode,
  onStartDateModeChange,
  customStartDate,
  onCustomStartDateChange,
  prorationMode,
  onProrationModeChange,
  allowSkipOption = false,
}) => {
  const activePlans = useMemo(
    () => plans.filter((p) => p.isActive !== false),
    [plans]
  );

  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.id === selectedPlanId) || null,
    [activePlans, selectedPlanId]
  );

  const previewSub = useMemo(() => {
    if (!selectedPlan) return null;
    return calculateDriverSubscription({
      plan: selectedPlan,
      startDateMode,
      startDate: startDateMode === 'custom' ? customStartDate : todayYmd(),
      prorationMode,
    });
  }, [selectedPlan, startDateMode, customStartDate, prorationMode]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-3">
          <FieldLabel
            label="Select Subscription Plan"
            hint={activePlans.length === 0 ? 'Create plans in Billing → Subscription Plans' : undefined}
          />
          <Select
            value={selectedPlanId}
            onChange={(e) => onSelectPlanId(e.target.value)}
          >
            {allowSkipOption && <option value="">Assign Later (No Plan Selected)</option>}
            {!allowSkipOption && <option value="">-- Choose a Subscription Plan --</option>}
            {activePlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {getCycleScheduleLabel(p)} (₹{p.baseAmountInr.toLocaleString('en-IN')}
                {p.gstEnabled ? ` + ${p.gstPercent}% GST` : ''})
              </option>
            ))}
          </Select>
        </div>

        {selectedPlan && (
          <>
            <div>
              <FieldLabel label="Start Date" />
              <Select
                value={startDateMode}
                onChange={(e) =>
                  onStartDateModeChange(e.target.value as 'today' | 'custom')
                }
              >
                <option value="today">Start Today ({todayYmd()})</option>
                <option value="custom">Custom Start Date</option>
              </Select>
            </div>

            {startDateMode === 'custom' ? (
              <div>
                <FieldLabel label="Choose Start Date" />
                <Input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => onCustomStartDateChange(e.target.value)}
                />
              </div>
            ) : (
              <div>
                <FieldLabel label="Cycle Billing Mode" />
                <Select
                  value={prorationMode}
                  onChange={(e) =>
                    onProrationModeChange(e.target.value as 'prorated' | 'full_cycle')
                  }
                >
                  <option value="prorated">Prorated (Remaining Cycle)</option>
                  <option value="full_cycle">Full Cycle Charge</option>
                </Select>
              </div>
            )}

            {startDateMode === 'custom' && (
              <div>
                <FieldLabel label="Cycle Billing Mode" />
                <Select
                  value={prorationMode}
                  onChange={(e) =>
                    onProrationModeChange(e.target.value as 'prorated' | 'full_cycle')
                  }
                >
                  <option value="prorated">Prorated (Remaining Cycle)</option>
                  <option value="full_cycle">Full Cycle Charge</option>
                </Select>
              </div>
            )}
          </>
        )}
      </div>

      {previewSub && (
        <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] p-3.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#3F6212] inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              {previewSub.cycleScheduleLabel}
            </span>
            <span className="text-sm font-extrabold text-slate-950">
              Payable: ₹{previewSub.finalPayableInr.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-700">
            <div>
              <span className="text-slate-500 block">Cycle Dates</span>
              <span className="font-semibold">
                {formatReadableDate(previewSub.cycleStartDate)} →{' '}
                {formatReadableDate(previewSub.cycleEndDate)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Active Days</span>
              <span className="font-semibold">
                {previewSub.activeDays} / {previewSub.cycleTotalDays} day(s)
                {previewSub.isProrated ? ' (Prorated)' : ''}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Base + GST</span>
              <span className="font-semibold">
                ₹{previewSub.baseAmountInr.toLocaleString('en-IN')}
                {previewSub.gstEnabled
                  ? ` + ₹${previewSub.gstAmountInr.toLocaleString('en-IN')} (${previewSub.gstPercent}%)`
                  : ' (No GST)'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Grace &amp; Late Fee</span>
              <span className="font-semibold">
                {previewSub.gracePeriodHours}h grace
                {previewSub.penaltyValue > 0
                  ? ` • ${previewSub.penaltyType === 'percentage' ? `${previewSub.penaltyValue}%` : `₹${previewSub.penaltyValue}`}`
                  : ''}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface DriverSubscriptionSectionProps {
  driver: Driver;
  plans: SubscriptionPlan[];
  onRefresh: () => Promise<void>;
}

export const DriverSubscriptionSection: React.FC<DriverSubscriptionSectionProps> = ({
  driver,
  plans,
  onRefresh,
}) => {
  const activePlans = useMemo(
    () => plans.filter((p) => p.isActive !== false),
    [plans]
  );

  const [changingPlan, setChangingPlan] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState(
    driver.subscription?.planId || activePlans[0]?.id || ''
  );
  const [startDateMode, setStartDateMode] = useState<'today' | 'custom'>('today');
  const [customStartDate, setCustomStartDate] = useState(todayYmd());
  const [prorationMode, setProrationMode] = useState<'prorated' | 'full_cycle'>('prorated');
  const [payMethod, setPayMethod] = useState('UPI');
  const [payRef, setPayRef] = useState('');
  const [showPayBox, setShowPayBox] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const sub: DriverSubscription | null = driver.subscription || null;

  const handleAssignPlan = async () => {
    const plan = activePlans.find((p) => p.id === selectedPlanId);
    if (!plan) return;
    setBusy(true);
    setMsg(null);
    try {
      const built = calculateDriverSubscription({
        plan,
        startDateMode,
        startDate: startDateMode === 'custom' ? customStartDate : todayYmd(),
        prorationMode,
      });
      await api.assignDriverSubscription(driver.id, {
        subscription: built,
        mobileNumber: driver.mobileNumber,
      });
      setChangingPlan(false);
      setMsg(`Assigned "${plan.name}" to ${driver.fullName}.`);
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to assign subscription plan');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePlan = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.assignDriverSubscription(driver.id, {
        subscription: null,
        mobileNumber: driver.mobileNumber,
      });
      setMsg('Subscription plan removed.');
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to remove subscription plan');
    } finally {
      setBusy(false);
    }
  };

  const handlePaymentAction = async (action: 'pay' | 'waive' | 'reset') => {
    setBusy(true);
    setMsg(null);
    try {
      await api.updateDriverSubscriptionPayment(driver.id, {
        action,
        mobileNumber: driver.mobileNumber,
        paymentMethod: action === 'pay' ? payMethod : undefined,
        transactionRef: action === 'pay' ? payRef : undefined,
      });
      setShowPayBox(false);
      setPayRef('');
      setMsg(
        action === 'pay'
          ? 'Subscription cycle marked as Paid.'
          : action === 'waive'
            ? 'Subscription cycle waived.'
            : 'Subscription status reset to Pending.'
      );
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to update payment status');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="md:col-span-3 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
            <CreditCard className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-950">
              Driver Subscription Plan &amp; Payment
            </h4>
            <p className="text-[11px] text-slate-500">
              Select a Daily / Weekly / Monthly plan for this driver so they can pay per cycle.
            </p>
          </div>
        </div>
        {sub && !changingPlan && (
          <div className="flex items-center gap-2">
            <StatusBadge status={sub.paymentStatus} />
            <button
              type="button"
              onClick={() => {
                setSelectedPlanId(sub.planId);
                setChangingPlan(true);
              }}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-900"
            >
              Change Plan
            </button>
          </div>
        )}
      </div>

      {msg && (
        <p className="text-xs font-medium text-[#3F6212] bg-[#F7FEE7] border border-[#BEF264] rounded-lg px-3 py-2">
          {msg}
        </p>
      )}

      {sub && !changingPlan ? (
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-[11px] text-slate-500 block">Plan Name</span>
              <span className="font-bold text-slate-950">{sub.planName}</span>
              <span className="block text-[11px] text-slate-500">
                {sub.cycleScheduleLabel || sub.frequency}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Cycle Period</span>
              <span className="font-semibold text-slate-900">
                {formatReadableDate(sub.cycleStartDate)} → {formatReadableDate(sub.cycleEndDate)}
              </span>
              <span className="block text-[11px] text-slate-500">
                {sub.activeDays} / {sub.cycleTotalDays} day(s)
                {sub.isProrated ? ' • Prorated' : ''}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Cycle Amount</span>
              <span className="text-sm font-extrabold text-slate-950">
                ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
              </span>
              <span className="block text-[11px] text-slate-500">
                Base ₹{sub.baseAmountInr}
                {sub.gstEnabled ? ` + ${sub.gstPercent}% GST` : ''}
                {sub.penaltyAmountInr > 0 ? ` + ₹${sub.penaltyAmountInr} fee` : ''}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Payment Info</span>
              <span className="font-semibold text-slate-900">
                {sub.paymentStatus === 'Paid'
                  ? `${sub.paymentMethod || 'Paid'}${sub.transactionRef ? ` (${sub.transactionRef})` : ''}`
                  : sub.paymentStatus}
              </span>
              {sub.paidAt && (
                <span className="block text-[11px] text-slate-500">
                  Paid {formatReadableDate(sub.paidAt.slice(0, 10))}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(sub.paymentStatus === 'Pending' || sub.paymentStatus === 'Overdue') && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowPayBox((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold hover:bg-[#bef024]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Collect / Mark Paid (₹{sub.finalPayableInr.toLocaleString('en-IN')})
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePaymentAction('waive')}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:border-slate-900"
                  >
                    Waive Cycle
                  </button>
                </>
              )}
              {(sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePaymentAction('reset')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:border-slate-900"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Start New / Reset Pending
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemovePlan()}
              className="text-xs font-semibold text-red-600 hover:underline"
            >
              Remove Plan
            </button>
          </div>

          {showPayBox && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <FieldLabel label="Payment Method" />
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash at Hub</option>
                  <option value="Bank Transfer">Bank Transfer / IMPS</option>
                  <option value="Online Link">Online Payment Link</option>
                </Select>
              </div>
              <div>
                <FieldLabel label="UTR / Reference" hint="Optional" />
                <Input
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Transaction Ref"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePaymentAction('pay')}
                className="py-2.5 px-4 rounded-xl bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Confirm Payment'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <PlanPreviewSelector
            plans={plans}
            selectedPlanId={selectedPlanId}
            onSelectPlanId={setSelectedPlanId}
            startDateMode={startDateMode}
            onStartDateModeChange={setStartDateMode}
            customStartDate={customStartDate}
            onCustomStartDateChange={setCustomStartDate}
            prorationMode={prorationMode}
            onProrationModeChange={setProrationMode}
          />
          <div className="flex items-center justify-end gap-2">
            {changingPlan && (
              <button
                type="button"
                onClick={() => setChangingPlan(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busy || !selectedPlanId}
              onClick={() => void handleAssignPlan()}
              className="px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              {busy ? 'Assigning...' : sub ? 'Update Subscription Plan' : 'Assign Subscription Plan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
