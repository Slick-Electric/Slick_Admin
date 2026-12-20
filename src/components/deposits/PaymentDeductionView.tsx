import React, { useMemo, useState } from 'react';
import {
  CalendarX2,
  Check,
  CheckCircle2,
  IndianRupee,
  RefreshCw,
  Search,
  Users,
  Wrench,
} from 'lucide-react';
import type { Driver, DriverSubscription, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import {
  addDaysYmd,
  computeGraceEndsIso,
  computePenaltyAmount,
  parseYmd,
  round2,
} from '../../utils/billing';
import { EmptyState, Input, Select, StatusBadge } from '../ui/Common';

const DEDUCTION_REASONS = [
  'Driver on Leave',
  'Vehicle Under Service',
  'Battery / Charger Issue',
  'Hub Closed / Holiday',
  'Other',
] as const;

interface PaymentDeductionViewProps {
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
  onRefresh: () => Promise<void>;
}

function listDatesInRange(startYmd: string, endYmd: string): string[] {
  if (!startYmd || !endYmd) return [];
  const out: string[] = [];
  let cur = startYmd.slice(0, 10);
  const end = endYmd.slice(0, 10);
  let guard = 0;
  while (cur <= end && guard < 45) {
    out.push(cur);
    cur = addDaysYmd(cur, 1);
    guard += 1;
  }
  return out;
}

function formatDayChip(ymd: string): { dow: string; day: string; mon: string } {
  const dt = parseYmd(ymd);
  return {
    dow: dt.toLocaleDateString('en-IN', { weekday: 'short' }),
    day: String(dt.getDate()).padStart(2, '0'),
    mon: dt.toLocaleDateString('en-IN', { month: 'short' }),
  };
}

function formatShortYmd(ymd?: string): string {
  if (!ymd) return '—';
  const dt = parseYmd(ymd.slice(0, 10));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildNextWeekPreview(sub: DriverSubscription): DriverSubscription {
  const totalDays = Math.max(1, Number(sub.cycleTotalDays || 7));
  const nextStart = addDaysYmd(sub.cycleEndDate, 1);
  const nextEnd = addDaysYmd(nextStart, totalDays - 1);
  const prevActive = Math.max(1, Number(sub.activeDays || totalDays));
  const fullBase =
    sub.isProrated && prevActive < totalDays
      ? round2((Number(sub.baseAmountInr || 0) / prevActive) * totalDays)
      : round2(Number(sub.baseAmountInr || 0));
  const gstAmount = sub.gstEnabled
    ? round2((fullBase * Number(sub.gstPercent || 0)) / 100)
    : 0;
  const total = round2(fullBase + gstAmount);
  const graceEndsAt = computeGraceEndsIso(nextEnd, sub.gracePeriodHours || 0);
  return {
    ...sub,
    cycleStartDate: nextStart,
    cycleEndDate: nextEnd,
    activeDays: totalDays,
    cycleTotalDays: totalDays,
    isProrated: false,
    baseAmountInr: fullBase,
    gstAmountInr: gstAmount,
    totalAmountInr: total,
    graceEndsAt,
    penaltyAmountInr: 0,
    finalPayableInr: total,
    paymentStatus: 'Pending',
    paymentMethod: undefined,
    transactionRef: undefined,
    paidAt: undefined,
    deductedDates: [],
    deductionNote: undefined,
    updatedAt: new Date().toISOString(),
  };
}

export const PaymentDeductionView: React.FC<PaymentDeductionViewProps> = ({
  drivers,
  subscriptionPlans,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>([]);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [reason, setReason] = useState<string>('Driver on Leave');
  const [customNote, setCustomNote] = useState('');
  const [rollPaidToNext, setRollPaidToNext] = useState<boolean>(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const driversWithSub = useMemo(
    () => drivers.filter((d) => Boolean(d.subscription)),
    [drivers]
  );

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return driversWithSub.filter((d) => {
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q)
      );
    });
  }, [driversWithSub, search]);

  const selectedDrivers = useMemo(
    () => driversWithSub.filter((d) => selectedDriverIds.includes(d.id)),
    [driversWithSub, selectedDriverIds]
  );

  const getEffectiveSub = (d: Driver): DriverSubscription | null => {
    if (!d.subscription) return null;
    if (
      rollPaidToNext &&
      (d.subscription.paymentStatus === 'Paid' ||
        d.subscription.paymentStatus === 'Waived')
    ) {
      return buildNextWeekPreview(d.subscription);
    }
    return d.subscription;
  };

  // Union of all dates in the selected drivers' active billing cycles
  const availableCycleDates = useMemo(() => {
    const set = new Set<string>();
    for (const d of selectedDrivers) {
      const sub = getEffectiveSub(d);
      if (!sub) continue;
      for (const dt of listDatesInRange(sub.cycleStartDate, sub.cycleEndDate)) {
        set.add(dt);
      }
    }
    return Array.from(set).sort();
  }, [selectedDrivers, rollPaidToNext]);

  const anySelectedPaid = useMemo(
    () =>
      selectedDrivers.some(
        (d) =>
          d.subscription?.paymentStatus === 'Paid' ||
          d.subscription?.paymentStatus === 'Waived'
      ),
    [selectedDrivers]
  );

  const toggleDriver = (id: string) => {
    setError(null);
    setSuccessMsg(null);
    setSelectedDriverIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      // When selecting a single driver for the first time, pre-load any already-deducted dates
      if (next.length === 1) {
        const drv = driversWithSub.find((d) => d.id === next[0]);
        if (drv?.subscription?.deductedDates?.length) {
          setSelectedDates(drv.subscription.deductedDates);
        }
      }
      return next;
    });
  };

  const toggleDate = (ymd: string) => {
    setError(null);
    setSuccessMsg(null);
    setSelectedDates((prev) =>
      prev.includes(ymd)
        ? prev.filter((d) => d !== ymd)
        : [...prev, ymd].sort()
    );
  };

  const computeDriverDeduction = (drv: Driver) => {
    const effective = getEffectiveSub(drv);
    if (!effective) return null;

    const cycleDates = listDatesInRange(
      effective.cycleStartDate,
      effective.cycleEndDate
    );
    const totalCycleDays = Math.max(
      1,
      Number(effective.cycleTotalDays || cycleDates.length || 1)
    );
    const plan = subscriptionPlans.find((p) => p.id === effective.planId);
    const prevActive = Math.max(1, Number(effective.activeDays || cycleDates.length || 1));
    const fullBase = plan
      ? round2(Number(plan.baseAmountInr || 0))
      : effective.isProrated
        ? round2((Number(effective.baseAmountInr || 0) / prevActive) * totalCycleDays)
        : round2(Number(effective.baseAmountInr || 0));

    const perDayBase = fullBase / totalCycleDays;
    const deductedInCycle = selectedDates.filter((dt) => cycleDates.includes(dt));
    const newActiveDays = Math.max(0, cycleDates.length - deductedInCycle.length);
    const newBase = round2(perDayBase * newActiveDays);
    const gstEnabled = Boolean(effective.gstEnabled);
    const gstPercent = gstEnabled ? Number(effective.gstPercent || 0) : 0;
    const newGst = gstEnabled ? round2((newBase * gstPercent) / 100) : 0;
    const newTotal = round2(newBase + newGst);

    const oldTotal = round2(Number(effective.totalAmountInr || 0));
    const penaltyEval = computePenaltyAmount(
      newTotal,
      effective,
      effective.graceEndsAt,
      effective.paymentStatus === 'Paid' || effective.paymentStatus === 'Waived'
        ? 'Pending'
        : effective.paymentStatus
    );
    const resolvedStatus: DriverSubscription['paymentStatus'] =
      effective.paymentStatus === 'Paid' || effective.paymentStatus === 'Waived'
        ? effective.paymentStatus
        : penaltyEval.isOverdue
          ? 'Overdue'
          : 'Pending';
    const newFinal = round2(newTotal + penaltyEval.penaltyAmountInr);
    const diff = round2(Number(effective.finalPayableInr || oldTotal) - newFinal);

    return {
      driver: drv,
      effective,
      cycleDates,
      deductedInCycle,
      oldActiveDays: Number(effective.activeDays || cycleDates.length),
      newActiveDays,
      totalCycleDays,
      oldFinal: round2(Number(effective.finalPayableInr || oldTotal)),
      newBase,
      newGst,
      newTotal,
      newPenalty: penaltyEval.penaltyAmountInr,
      newFinal,
      diff,
      resolvedStatus,
    };
  };

  const previews = useMemo(
    () =>
      selectedDrivers
        .map(computeDriverDeduction)
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [selectedDrivers, selectedDates, rollPaidToNext, subscriptionPlans]
  );

  const handleApplyDeductions = async () => {
    if (selectedDrivers.length === 0) {
      setError('Please select at least one driver.');
      return;
    }
    if (availableCycleDates.length === 0) {
      setError('Selected driver(s) do not have valid cycle dates.');
      return;
    }
    const noteText =
      customNote.trim()
        ? `${reason}: ${customNote.trim()}`
        : reason;

    setApplying(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ts = new Date().toISOString();
      let updatedCount = 0;
      for (const p of previews) {
        if (
          (p.driver.subscription?.paymentStatus === 'Paid' ||
            p.driver.subscription?.paymentStatus === 'Waived') &&
          !rollPaidToNext
        ) {
          continue;
        }
        const updatedSub: DriverSubscription = {
          ...p.effective,
          activeDays: p.newActiveDays,
          isProrated: p.newActiveDays < p.totalCycleDays,
          baseAmountInr: p.newBase,
          gstAmountInr: p.newGst,
          totalAmountInr: p.newTotal,
          penaltyAmountInr: p.newPenalty,
          finalPayableInr: p.newFinal,
          paymentStatus: p.resolvedStatus,
          deductedDates: p.deductedInCycle,
          deductionNote: p.deductedInCycle.length > 0 ? noteText : undefined,
          updatedAt: ts,
        };
        await api.updateDriver(p.driver.id, { subscription: updatedSub });
        updatedCount += 1;
      }

      if (updatedCount === 0) {
        setError(
          'Selected driver cycle is already Paid. Enable "Apply to next cycle" above or choose an unpaid driver.'
        );
      } else {
        await onRefresh();
        setSuccessMsg(
          `Updated billing for ${updatedCount} ${updatedCount === 1 ? 'driver' : 'drivers'} (${selectedDates.length} no-bill ${selectedDates.length === 1 ? 'day' : 'days'}). Synced live to Supabase & driver app.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply payment deduction.'
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950 flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-[#C8F23A] text-slate-950 inline-flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </span>
            Payment Deduction (No-Bill Days)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Select one or multiple drivers, pick any leave or vehicle-service dates inside their current billing cycle, and deduct those days automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-900 text-xs font-bold text-slate-800 shrink-0"
        >
          <RefreshCw className="w-4 h-4 text-[#4D7C0F]" />
          Refresh Drivers
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Step 1: Select Single / Multiple Drivers */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-950 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#4D7C0F]" />
              1. Select Driver(s)
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[11px] font-bold">
                {selectedDriverIds.length} selected
              </span>
            </h2>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <button
                type="button"
                onClick={() =>
                  setSelectedDriverIds(filteredDrivers.map((d) => d.id))
                }
                className="text-[#4D7C0F] hover:underline"
              >
                Select All
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedDriverIds([]);
                  setSelectedDates([]);
                }}
                className="text-slate-500 hover:text-slate-900"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, SLK-DRV..."
              className="pl-9 text-xs"
            />
          </div>

          {filteredDrivers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-5 h-5" />}
              title="No drivers with active plans"
              description="Assign a subscription plan to a driver first to apply payment deductions."
            />
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filteredDrivers.map((drv) => {
                const sub = drv.subscription!;
                const checked = selectedDriverIds.includes(drv.id);
                return (
                  <button
                    key={drv.id}
                    type="button"
                    onClick={() => toggleDriver(drv.id)}
                    className={`w-full text-left rounded-xl border p-3 transition-all flex items-start gap-3 ${
                      checked
                        ? 'border-slate-950 bg-[#F7FEE7]'
                        : 'border-slate-200 bg-white hover:border-slate-400'
                    }`}
                  >
                    <div
                      className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-slate-950 border-slate-950 text-[#C8F23A]'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-950 truncate">
                          {drv.fullName}
                        </span>
                        <StatusBadge status={sub.paymentStatus} />
                      </div>
                      <p className="text-[11px] font-mono text-slate-500">
                        {drv.slickDriverId} • {drv.mobileNumber}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-700">
                        {formatShortYmd(sub.cycleStartDate)} –{' '}
                        {formatShortYmd(sub.cycleEndDate)} • {sub.activeDays}/
                        {sub.cycleTotalDays}d •{' '}
                        <span className="font-extrabold">
                          ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
                        </span>
                      </p>
                      {sub.deductedDates && sub.deductedDates.length > 0 && (
                        <p className="text-[10.5px] font-bold text-amber-700">
                          No-bill: {sub.deductedDates.map(formatShortYmd).join(', ')}
                          {sub.deductionNote ? ` (${sub.deductionNote})` : ''}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Step 2 & 3: Pick No-Bill Dates + Live Preview */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-950 flex items-center gap-1.5">
                <CalendarX2 className="w-4 h-4 text-red-600" />
                2. Select No-Bill Dates (Leave / Under Service)
              </h2>
              {selectedDates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDates([])}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-950"
                >
                  Clear dates ({selectedDates.length})
                </button>
              )}
            </div>

            {anySelectedPaid && (
              <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rollPaidToNext}
                  onChange={(e) => {
                    setRollPaidToNext(e.target.checked);
                    setSelectedDates([]);
                  }}
                  className="mt-0.5 rounded border-amber-400"
                />
                <span>
                  <strong>One or more selected drivers already Paid their last cycle.</strong>{' '}
                  Check this to apply the deduction to their <strong>next week&apos;s billing cycle</strong> instead.
                </span>
              </label>
            )}

            {selectedDrivers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
                Select one or more drivers on the left to view their current billing cycle dates.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {availableCycleDates.map((ymd) => {
                    const chip = formatDayChip(ymd);
                    const active = selectedDates.includes(ymd);
                    return (
                      <button
                        key={ymd}
                        type="button"
                        onClick={() => toggleDate(ymd)}
                        className={`min-w-[78px] rounded-xl border px-3 py-2.5 text-center transition-all ${
                          active
                            ? 'bg-red-600 border-red-600 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-200 text-slate-900 hover:border-slate-900'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-bold uppercase ${
                            active ? 'text-red-100' : 'text-slate-500'
                          }`}
                        >
                          {chip.dow}
                        </div>
                        <div className="text-base font-extrabold leading-tight">
                          {chip.day}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            active ? 'text-red-100' : 'text-slate-500'
                          }`}
                        >
                          {chip.mon}
                        </div>
                        {active && (
                          <div className="mt-1 text-[9px] font-extrabold uppercase tracking-wider bg-white/20 rounded-full px-1.5 py-0.5">
                            No Bill
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Reason
                    </label>
                    <Select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="text-xs"
                    >
                      {DEDUCTION_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Note (Optional)
                    </label>
                    <Input
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="e.g. Brake repair at hub..."
                      className="text-xs"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Step 3: Live Calculation Preview & Apply */}
          {previews.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-950 flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-[#4D7C0F]" />
                  3. Billing Deduction Preview
                </h2>
                <span className="text-xs font-bold text-slate-500">
                  {selectedDates.length} day{selectedDates.length === 1 ? '' : 's'} marked No-Bill
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">Driver</th>
                      <th className="py-2 pr-3">Cycle</th>
                      <th className="py-2 pr-3">Billable Days</th>
                      <th className="py-2 pr-3 text-right">Current Bill</th>
                      <th className="py-2 pr-3 text-right">Deducted</th>
                      <th className="py-2 text-right">New Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previews.map((p) => {
                      const blockedPaid =
                        (p.driver.subscription?.paymentStatus === 'Paid' ||
                          p.driver.subscription?.paymentStatus === 'Waived') &&
                        !rollPaidToNext;
                      return (
                        <tr key={p.driver.id} className={blockedPaid ? 'opacity-50' : ''}>
                          <td className="py-2.5 pr-3">
                            <p className="font-bold text-slate-950">{p.driver.fullName}</p>
                            <p className="text-[10.5px] font-mono text-slate-500">
                              {p.driver.slickDriverId}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap">
                            {formatShortYmd(p.effective.cycleStartDate)} –{' '}
                            {formatShortYmd(p.effective.cycleEndDate)}
                          </td>
                          <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                            {p.oldActiveDays}d →{' '}
                            <span className="text-slate-950 font-extrabold">
                              {p.newActiveDays}d
                            </span>
                            {p.deductedInCycle.length > 0 && (
                              <span className="ml-1 text-[10.5px] text-red-600 font-bold">
                                (−{p.deductedInCycle.length}d)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-slate-600 whitespace-nowrap">
                            ₹{p.oldFinal.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold text-red-600 whitespace-nowrap">
                            {p.diff > 0 ? `−₹${p.diff.toLocaleString('en-IN')}` : '₹0'}
                          </td>
                          <td className="py-2.5 text-right font-extrabold text-slate-950 whitespace-nowrap">
                            ₹{p.newFinal.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApplyDeductions()}
                className="w-full rounded-xl bg-[#C8F23A] hover:bg-[#bef024] disabled:opacity-50 py-3 text-sm font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <IndianRupee className="w-4 h-4" />
                {applying
                  ? 'Updating Bills...'
                  : `Apply Deduction to ${previews.length} ${previews.length === 1 ? 'Driver' : 'Drivers'}`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
