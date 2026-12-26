import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  IndianRupee,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import type { Driver, RazorpayPaymentItem, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import {
  addDaysYmd,
  computeGraceEndsIso,
  computePenaltyAmount,
  diffDaysInclusive,
  formatDateYmd,
  parseYmd,
  round2,
  todayYmd,
} from '../../utils/billing';

interface WeekWindow {
  index: number; // 1-based ("Week 1", "Week 2", ...)
  label: string;
  startYmd: string; // Sunday
  endYmd: string; // Saturday
  isCurrent: boolean;
  isPast: boolean;
  isFuture: boolean;
}

interface DriverWeekRow {
  driver: Driver;
  stage: 'paid' | 'duplicate' | 'pending' | 'overdue' | 'not_joined' | 'onboarding' | 'upcoming';
  activeDays: number;
  totalDays: number;
  expectedInr: number;
  paidInr: number;
  penaltyInr: number;
  balanceInr: number;
  payments: RazorpayPaymentItem[];
  failedCount: number;
  reason: string;
  subReason?: string;
}

interface BillingCyclesTabProps {
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
  initialWeekIndex?: number | null;
  onRefresh: () => Promise<void>;
}

const norm10 = (raw = ''): string => raw.replace(/\D/g, '').slice(-10);

function getSundayStartYmd(ymd: string): string {
  const dt = parseYmd(ymd);
  dt.setDate(dt.getDate() - dt.getDay());
  return formatDateYmd(dt);
}

function fmtShort(ymd: string): string {
  const dt = parseYmd(ymd);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function fmtShortWithYear(ymd: string): string {
  const dt = parseYmd(ymd);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtIstDateTime(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtInr(n: number): string {
  return `₹${round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getDailyRate(driver: Driver, plans: SubscriptionPlan[]): { dailyBase: number; gstPercent: number; graceHours: number } {
  const sub = driver.subscription;
  if (sub) {
    const active = Math.max(1, Number(sub.activeDays || sub.cycleTotalDays || 7));
    const dailyBase = sub.baseAmountInr > 0 ? Number(sub.baseAmountInr) / active : 99;
    return {
      dailyBase,
      gstPercent: sub.gstEnabled ? Number(sub.gstPercent || 0) : 0,
      graceHours: Number(sub.gracePeriodHours ?? 24),
    };
  }
  const firstWeekly = plans.find((p) => p.frequency === 'weekly') || plans[0];
  if (firstWeekly) {
    return {
      dailyBase: Number(firstWeekly.baseAmountInr || 693) / 7,
      gstPercent: firstWeekly.gstEnabled ? Number(firstWeekly.gstPercent || 0) : 0,
      graceHours: Number(firstWeekly.gracePeriodHours ?? 24),
    };
  }
  return { dailyBase: 99, gstPercent: 5, graceHours: 24 };
}

function isSubscriptionPayment(p: RazorpayPaymentItem): boolean {
  if (p.notes?.kind === 'subscription') return true;
  if (/subscription/i.test(p.description || '')) return true;
  // Exclude obvious deposit payments
  if (p.amountInr === 2500 || p.amountInr === 5000 || p.amountInr === 1) return false;
  return false;
}

export function buildWeekWindows(drivers: Driver[]): WeekWindow[] {
  const today = todayYmd();
  const currentSun = getSundayStartYmd(today);

  let earliest = currentSun;
  for (const d of drivers) {
    const sub = d.subscription;
    if (!sub) continue;
    const cand = [sub.assignedDate, sub.cycleStartDate].filter(Boolean).sort()[0];
    if (cand && cand < earliest) earliest = cand;
  }

  const startSun = getSundayStartYmd(earliest);
  const lastSun = addDaysYmd(currentSun, 7); // Include next week preview

  const weeks: WeekWindow[] = [];
  let cursor = startSun;
  let idx = 1;
  while (cursor <= lastSun && idx <= 24) {
    const endYmd = addDaysYmd(cursor, 6);
    weeks.push({
      index: idx,
      label: `Week ${idx}`,
      startYmd: cursor,
      endYmd,
      isCurrent: today >= cursor && today <= endYmd,
      isPast: today > endYmd,
      isFuture: today < cursor,
    });
    cursor = addDaysYmd(cursor, 7);
    idx += 1;
  }
  return weeks;
}

export function computeCycleBreakdown(
  drivers: Driver[],
  subscriptionPlans: SubscriptionPlan[],
  razorpayItems: RazorpayPaymentItem[],
  weeks: WeekWindow[]
): Map<number, DriverWeekRow[]> {
  const map = new Map<number, DriverWeekRow[]>();
  const now = new Date();
  const today = todayYmd();

  // Group captured & failed Razorpay subscription payments by driver ID / phone
  const capturedByDriver = new Map<string, RazorpayPaymentItem[]>();
  const failedByDriver = new Map<string, RazorpayPaymentItem[]>();
  const driverById = new Map<string, Driver>();
  const driverByPhone = new Map<string, Driver>();

  for (const d of drivers) {
    driverById.set(d.id, d);
    const p10 = norm10(d.mobileNumber);
    if (p10) driverByPhone.set(p10, d);
  }

  const sortedItems = [...razorpayItems].sort(
    (a, b) => new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime()
  );

  for (const p of sortedItems) {
    if (!isSubscriptionPayment(p)) continue;
    const drv =
      (p.notes?.driver_id && driverById.get(String(p.notes.driver_id))) ||
      driverByPhone.get(norm10(p.contact || '')) ||
      driverByPhone.get(norm10(p.notes?.mobile_number || '')) ||
      null;
    if (!drv) continue;

    if (p.status === 'captured') {
      const arr = capturedByDriver.get(drv.id) || [];
      arr.push(p);
      capturedByDriver.set(drv.id, arr);
    } else if (p.status === 'failed') {
      const arr = failedByDriver.get(drv.id) || [];
      arr.push(p);
      failedByDriver.set(drv.id, arr);
    }
  }

  // Initialize rows map
  for (const w of weeks) map.set(w.index, []);

  for (const d of drivers) {
    const sub = d.subscription;

    // Onboarding driver — not on billing yet
    if (!sub) {
      for (const w of weeks) {
        map.get(w.index)!.push({
          driver: d,
          stage: 'onboarding',
          activeDays: 0,
          totalDays: 7,
          expectedInr: 0,
          paidInr: 0,
          penaltyInr: 0,
          balanceInr: 0,
          payments: [],
          failedCount: 0,
          reason: 'Onboarding — billing not started yet',
          subReason: 'Convert via Drivers → Make Billing Driver',
        });
      }
      continue;
    }

    const joinedYmd = (sub.assignedDate || sub.cycleStartDate || '').slice(0, 10);
    const { dailyBase, gstPercent, graceHours } = getDailyRate(d, subscriptionPlans);
    const drvCaptured = [...(capturedByDriver.get(d.id) || [])];
    const drvFailed = failedByDriver.get(d.id) || [];

    // Pin payments to weeks smartly:
    const weekPayments = new Map<number, RazorpayPaymentItem[]>();
    for (const w of weeks) weekPayments.set(w.index, []);

    const usedPaymentIds = new Set<string>();
    const eligibleWeeks = weeks.filter((w) => w.endYmd >= joinedYmd);

    // 1. If driver has a Paid current subscription ref in Supabase, pin that exact ref to its cycle week
    if (sub.paymentStatus === 'Paid' && sub.transactionRef) {
      const subWeek = weeks.find(
        (w) => sub.cycleStartDate >= w.startYmd && sub.cycleStartDate <= w.endYmd
      );
      const exactPay = drvCaptured.find((p) => p.id === sub.transactionRef);
      if (subWeek && exactPay) {
        weekPayments.get(subWeek.index)!.push(exactPay);
        usedPaymentIds.add(exactPay.id);
      }
    }

    // 2. Assign remaining captured payments chronologically to eligible weeks:
    //    - A payment made on Sunday morning right after a past week ended usually pays the previous week if unpaid.
    //    - If all earlier eligible weeks already have a payment, attach to the week matching payment date (or flag duplicate).
    const remaining = drvCaptured.filter((p) => !usedPaymentIds.has(p.id));
    for (const p of remaining) {
      const payYmd = formatDateYmd(new Date(p.createdAtIso));
      // First look for an unpaid eligible week whose endYmd is <= payYmd (covers paying on Saturday or Sunday morning for that week)
      let target = eligibleWeeks.find(
        (w) => w.startYmd <= payYmd && (weekPayments.get(w.index)?.length || 0) === 0
      );
      if (!target) {
        // Otherwise match the week containing the payment date (shows duplicate if already paid!)
        target =
          weeks.find((w) => payYmd >= w.startYmd && payYmd <= w.endYmd) ||
          eligibleWeeks[0] ||
          weeks[0];
      }
      if (target) {
        weekPayments.get(target.index)!.push(p);
        usedPaymentIds.add(p.id);
      }
    }

    for (const w of weeks) {
      // Driver had not joined yet during this week
      if (joinedYmd > w.endYmd) {
        map.get(w.index)!.push({
          driver: d,
          stage: 'not_joined',
          activeDays: 0,
          totalDays: 7,
          expectedInr: 0,
          paidInr: 0,
          penaltyInr: 0,
          balanceInr: 0,
          payments: [],
          failedCount: 0,
          reason: `Not joined yet (started ${fmtShortWithYear(joinedYmd)})`,
        });
        continue;
      }

      const isActiveSubWeek =
        sub.cycleStartDate >= w.startYmd && sub.cycleStartDate <= w.endYmd;
      const effStart = joinedYmd > w.startYmd ? joinedYmd : w.startYmd;
      const rawDays = diffDaysInclusive(effStart, w.endYmd);
      const deducted = isActiveSubWeek ? sub.deductedDates || [] : [];
      const activeDays = isActiveSubWeek
        ? Math.max(0, Number(sub.activeDays ?? rawDays - deducted.length))
        : rawDays;

      const baseAmt = isActiveSubWeek
        ? Number(sub.baseAmountInr || 0)
        : round2(dailyBase * activeDays);
      const gstAmt = isActiveSubWeek
        ? Number(sub.gstAmountInr || 0)
        : round2((baseAmt * gstPercent) / 100);
      const expectedInr = isActiveSubWeek
        ? Number(sub.totalAmountInr || round2(baseAmt + gstAmt))
        : round2(baseAmt + gstAmt);

      const pays = weekPayments.get(w.index) || [];
      const rzpPaidSum = round2(pays.reduce((s, p) => s + Math.max(0, p.amountInr - p.refundedInr), 0));
      const paidBySub = isActiveSubWeek && sub.paymentStatus === 'Paid';
      const paidInr = pays.length > 0 ? rzpPaidSum : paidBySub ? expectedInr : 0;

      const failedCount = drvFailed.filter((fp) => {
        const fy = formatDateYmd(new Date(fp.createdAtIso));
        return fy >= w.startYmd && fy <= addDaysYmd(w.endYmd, 1);
      }).length;

      // Determine penalty & stage
      const graceEndsIso = isActiveSubWeek
        ? sub.graceEndsAt
        : computeGraceEndsIso(w.endYmd, graceHours);
      const penaltyInfo = computePenaltyAmount(
        expectedInr,
        sub,
        graceEndsIso,
        paidInr > 0 ? 'Paid' : 'Pending',
        now
      );

      let stage: DriverWeekRow['stage'];
      let reason = '';
      let subReason: string | undefined;

      if (pays.length > 1) {
        stage = 'duplicate';
        reason = `Duplicate payment (×${pays.length}): ${pays
          .map((p) => `${fmtInr(p.amountInr)} (${p.id})`)
          .join(' & ')}`;
        subReason = `Check Razorpay — ${fmtInr(Math.max(0, paidInr - expectedInr))} extra captured`;
      } else if (pays.length === 1) {
        stage = 'paid';
        const p = pays[0];
        reason = `Paid via Razorpay ${p.method || 'online'} • ${p.id} (${fmtIstDateTime(p.createdAtIso)})`;
        if (deducted.length > 0) {
          subReason = `${deducted.length} leave/service day(s) deducted: ${deducted.map(fmtShort).join(', ')}`;
        } else if (joinedYmd > w.startYmd) {
          subReason = `Prorated (${activeDays}/7 days — joined ${fmtShort(joinedYmd)})`;
        }
      } else if (paidBySub) {
        stage = 'paid';
        reason = `Marked Paid in Admin (${sub.paymentMethod || 'Manual'}${sub.transactionRef ? ` • ${sub.transactionRef}` : ''})`;
        if (deducted.length > 0) {
          subReason = `${deducted.length} day(s) deducted: ${deducted.map(fmtShort).join(', ')}`;
        }
      } else if (w.isFuture) {
        stage = 'upcoming';
        reason = `Upcoming cycle (starts ${fmtShort(w.startYmd)})`;
      } else if (isActiveSubWeek && sub.paymentStatus === 'Overdue') {
        stage = 'overdue';
        const penAmt = Math.max(Number(sub.penaltyAmountInr || 0), penaltyInfo.penaltyAmountInr);
        reason = `Unpaid & Overdue • Penalty ${fmtInr(penAmt)}${penaltyInfo.overdueDays > 0 ? ` (${penaltyInfo.overdueDays}d late)` : ''}`;
        subReason = failedCount > 0 ? `${failedCount} failed Razorpay attempt(s)` : 'Grace period expired — no captured payment';
      } else if (!isActiveSubWeek && w.isPast) {
        stage = penaltyInfo.isOverdue ? 'overdue' : 'pending';
        reason = `Unpaid for ${fmtShort(w.startYmd)}–${fmtShort(w.endYmd)}`;
        subReason =
          sub.cycleStartDate > w.endYmd
            ? `Supabase already moved to ${fmtShort(sub.cycleStartDate)}–${fmtShort(sub.cycleEndDate)}`
            : failedCount > 0
              ? `${failedCount} failed Razorpay attempt(s)`
              : 'No captured payment found for this week';
      } else if (w.isCurrent) {
        stage = 'pending';
        reason =
          !isActiveSubWeek && sub.cycleEndDate < w.startYmd
            ? `Unpaid • Still on last week cycle (${fmtShort(sub.cycleStartDate)}–${fmtShort(sub.cycleEndDate)})`
            : `Not paid yet • Due ${fmtShort(w.endYmd)}${today === w.endYmd ? ' (Today)' : ''}`;
        const notes: string[] = [];
        if (deducted.length > 0) notes.push(`${deducted.length} day(s) deducted: ${deducted.map(fmtShort).join(', ')}`);
        if (failedCount > 0) notes.push(`${failedCount} failed Razorpay attempt(s)`);
        subReason = notes.join(' • ') || 'Payment pending from driver';
      } else {
        stage = 'pending';
        reason = `Pending payment for ${fmtShort(w.startYmd)}–${fmtShort(w.endYmd)}`;
      }

      const penaltyInr =
        stage === 'overdue'
          ? Math.max(isActiveSubWeek ? Number(sub.penaltyAmountInr || 0) : 0, penaltyInfo.penaltyAmountInr)
          : 0;
      const balanceInr = paidInr > 0 ? 0 : round2(expectedInr + penaltyInr);

      map.get(w.index)!.push({
        driver: d,
        stage,
        activeDays,
        totalDays: 7,
        expectedInr,
        paidInr,
        penaltyInr,
        balanceInr,
        payments: pays,
        failedCount,
        reason,
        subReason,
      });
    }
  }

  return map;
}

export const BillingCyclesTab: React.FC<BillingCyclesTabProps> = ({
  drivers,
  subscriptionPlans,
  initialWeekIndex,
  onRefresh,
}) => {
  const weeks = useMemo(() => buildWeekWindows(drivers), [drivers]);
  const defaultWeek = useMemo(() => {
    const cur = weeks.find((w) => w.isCurrent);
    return cur ? cur.index : weeks[weeks.length - 1]?.index || 1;
  }, [weeks]);

  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(initialWeekIndex || defaultWeek);
  const [stageFilter, setStageFilter] = useState<'all' | 'paid' | 'unpaid' | 'overdue' | 'other'>('all');
  const [search, setSearch] = useState('');
  const [rzpItems, setRzpItems] = useState<RazorpayPaymentItem[]>([]);
  const [rzpLoading, setRzpLoading] = useState(false);
  const [rzpError, setRzpError] = useState<string | null>(null);
  const [rzpMode, setRzpMode] = useState<string | undefined>();

  useEffect(() => {
    if (initialWeekIndex) setSelectedWeekIdx(initialWeekIndex);
  }, [initialWeekIndex]);

  const fetchRazorpay = useCallback(async () => {
    setRzpLoading(true);
    setRzpError(null);
    try {
      const res = await api.getRazorpayPaymentHistory();
      setRzpItems(res.items || []);
      setRzpMode(res.mode);
    } catch (err) {
      setRzpError(
        err instanceof Error
          ? `${err.message} (showing Supabase records only)`
          : 'Razorpay sync unavailable (showing Supabase records only).'
      );
    } finally {
      setRzpLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchRazorpay();
  }, [fetchRazorpay]);

  const breakdownMap = useMemo(
    () => computeCycleBreakdown(drivers, subscriptionPlans, rzpItems, weeks),
    [drivers, subscriptionPlans, rzpItems, weeks]
  );

  const summarizeWeek = (idx: number) => {
    const rows = breakdownMap.get(idx) || [];
    const billable = rows.filter((r) => r.stage !== 'onboarding' && r.stage !== 'not_joined');
    const expected = round2(billable.reduce((s, r) => s + r.expectedInr, 0));
    const collected = round2(billable.reduce((s, r) => s + r.paidInr, 0));
    const pendingBalance = round2(billable.reduce((s, r) => s + r.balanceInr, 0));
    const paidCount = billable.filter((r) => r.stage === 'paid' || r.stage === 'duplicate').length;
    const unpaidCount = billable.filter((r) => r.stage === 'pending' || r.stage === 'overdue').length;
    const overdueCount = billable.filter((r) => r.stage === 'overdue').length;
    const duplicateCount = billable.filter((r) => r.stage === 'duplicate').length;
    return {
      rows,
      billableCount: billable.length,
      expected,
      collected,
      pendingBalance,
      paidCount,
      unpaidCount,
      overdueCount,
      duplicateCount,
      pct: expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0,
    };
  };

  const selectedWeek = weeks.find((w) => w.index === selectedWeekIdx) || weeks[0];
  const prevWeek = selectedWeek ? weeks.find((w) => w.index === selectedWeek.index - 1) : undefined;
  const selStats = selectedWeek ? summarizeWeek(selectedWeek.index) : null;
  const prevStats = prevWeek ? summarizeWeek(prevWeek.index) : null;

  const filteredRows = useMemo(() => {
    if (!selStats) return [];
    const q = search.trim().toLowerCase();
    return selStats.rows.filter((r) => {
      if (stageFilter === 'paid' && r.stage !== 'paid' && r.stage !== 'duplicate') return false;
      if (stageFilter === 'unpaid' && r.stage !== 'pending' && r.stage !== 'overdue') return false;
      if (stageFilter === 'overdue' && r.stage !== 'overdue') return false;
      if (
        stageFilter === 'other' &&
        r.stage !== 'onboarding' &&
        r.stage !== 'not_joined' &&
        r.stage !== 'upcoming'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.driver.fullName.toLowerCase().includes(q) ||
        r.driver.slickDriverId.toLowerCase().includes(q) ||
        r.driver.mobileNumber.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q)
      );
    });
  }, [selStats, stageFilter, search]);

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-950">Weekly Billing Cycles</h2>
            <p className="text-xs text-slate-500">
              Click any week below to see expected collection, paid drivers, pending dues, and reasons.
              {rzpMode ? (
                <span className="ml-1.5 inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Razorpay {rzpMode.toUpperCase()} Synced
                </span>
              ) : null}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void onRefresh();
            void fetchRazorpay();
          }}
          disabled={rzpLoading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${rzpLoading ? 'animate-spin' : ''}`} />
          Sync Razorpay
        </button>
      </div>

      {rzpError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {rzpError}
        </div>
      )}

      {/* Clickable Week Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {weeks.map((w) => {
          const st = summarizeWeek(w.index);
          const active = selectedWeek?.index === w.index;
          return (
            <button
              key={w.index}
              type="button"
              onClick={() => setSelectedWeekIdx(w.index)}
              className={`text-left rounded-2xl border p-4 transition-all ${
                active
                  ? 'border-slate-950 bg-slate-950 text-white shadow-md'
                  : 'border-slate-200 bg-white hover:border-slate-300 text-slate-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold">{w.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    w.isCurrent
                      ? active
                        ? 'bg-[#C8F23A] text-slate-950'
                        : 'bg-[#ECFCCB] text-[#3F6212]'
                      : w.isFuture
                        ? active
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-slate-100 text-slate-600'
                        : active
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {w.isCurrent ? 'Current' : w.isFuture ? 'Upcoming' : 'Past'}
                </span>
              </div>
              <p className={`text-[11px] mt-0.5 ${active ? 'text-slate-400' : 'text-slate-500'}`}>
                {fmtShort(w.startYmd)} – {fmtShortWithYear(w.endYmd)}
              </p>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className={`text-lg font-extrabold ${active ? 'text-[#C8F23A]' : 'text-slate-950'}`}>
                  {fmtInr(st.collected)}
                </span>
                <span className={`text-[11px] font-semibold ${active ? 'text-slate-400' : 'text-slate-500'}`}>
                  of {fmtInr(st.expected)}
                </span>
              </div>

              <div className={`mt-2 h-1.5 w-full rounded-full overflow-hidden ${active ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <div
                  className={`h-full rounded-full ${active ? 'bg-[#C8F23A]' : 'bg-emerald-500'}`}
                  style={{ width: `${st.pct}%` }}
                />
              </div>

              <div className={`mt-2 flex items-center justify-between text-[11px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                <span>{st.paidCount}/{st.billableCount} paid</span>
                {st.unpaidCount > 0 ? (
                  <span className={active ? 'text-amber-300 font-bold' : 'text-amber-700 font-bold'}>
                    {st.unpaidCount} unpaid
                  </span>
                ) : st.billableCount > 0 ? (
                  <span className={active ? 'text-emerald-300 font-bold' : 'text-emerald-700 font-bold'}>
                    All cleared
                  </span>
                ) : (
                  <span>—</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Week KPIs */}
      {selectedWeek && selStats && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">
                  Expected ({selectedWeek.label})
                </span>
                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
                  <IndianRupee className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-slate-950 mt-2">
                {fmtInr(selStats.expected)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                From {selStats.billableCount} active billing driver(s)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-700">Collected</span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-emerald-700 mt-2">
                {fmtInr(selStats.collected)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {selStats.pct}% collected • {selStats.paidCount} paid
                {selStats.duplicateCount > 0 ? ` (${selStats.duplicateCount} duplicate!)` : ''}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-700">Remaining to Get</span>
                <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-700">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-amber-700 mt-2">
                {fmtInr(selStats.pendingBalance)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {selStats.unpaidCount} unpaid driver(s)
                {selStats.overdueCount > 0 ? ` • ${selStats.overdueCount} overdue` : ''}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">
                  {prevWeek ? `Last Week (${prevWeek.label})` : 'Previous Week'}
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-slate-950 mt-2">
                {prevStats ? fmtInr(prevStats.collected) : '—'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {prevWeek && prevStats
                  ? `of ${fmtInr(prevStats.expected)} (${prevStats.paidCount}/${prevStats.billableCount} paid)`
                  : 'First billing week'}
              </p>
            </div>
          </div>

          {/* Filters + Search */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row gap-3 md:items-center justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['all', `All (${selStats.rows.length})`],
                  ['paid', `Paid (${selStats.paidCount})`],
                  ['unpaid', `Unpaid (${selStats.unpaidCount})`],
                  ['overdue', `Overdue (${selStats.overdueCount})`],
                  ['other', 'Not Joined / Onboarding'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStageFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                      stageFilter === key
                        ? 'bg-slate-950 text-white border-slate-950'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search driver, ID, or reason..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Driver</th>
                    <th className="py-3 px-4">Days</th>
                    <th className="py-3 px-4 text-right">Expected</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Reason / Payment Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                        <Users className="w-6 h-6 mx-auto text-slate-300 mb-2" />
                        No drivers match this filter for {selectedWeek.label}.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const badgeCls =
                        row.stage === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : row.stage === 'duplicate'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : row.stage === 'overdue'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : row.stage === 'pending'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200';
                      const badgeLabel =
                        row.stage === 'paid'
                          ? 'Paid'
                          : row.stage === 'duplicate'
                            ? `Paid ×${row.payments.length}`
                            : row.stage === 'overdue'
                              ? 'Overdue'
                              : row.stage === 'pending'
                                ? 'Pending'
                                : row.stage === 'upcoming'
                                  ? 'Upcoming'
                                  : row.stage === 'not_joined'
                                    ? 'Not Joined'
                                    : 'Onboarding';
                      return (
                        <tr key={row.driver.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4">
                            <p className="font-bold text-slate-950">{row.driver.fullName}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {row.driver.slickDriverId} • {row.driver.mobileNumber}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold text-slate-700">
                            {row.stage === 'onboarding' || row.stage === 'not_joined'
                              ? '—'
                              : `${row.activeDays}/${row.totalDays}`}
                          </td>
                          <td className="py-3.5 px-4 text-right text-xs font-bold text-slate-900">
                            {row.expectedInr > 0 ? fmtInr(row.expectedInr) : '—'}
                            {row.penaltyInr > 0 && (
                              <p className="text-[10px] font-semibold text-red-600">
                                +{fmtInr(row.penaltyInr)} pen
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right text-xs font-extrabold text-emerald-700">
                            {row.paidInr > 0 ? fmtInr(row.paidInr) : '₹0.00'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeCls}`}
                            >
                              {row.stage === 'overdue' && <XCircle className="w-3 h-3" />}
                              {row.stage === 'paid' && <CheckCircle2 className="w-3 h-3" />}
                              {row.stage === 'pending' && <Clock className="w-3 h-3" />}
                              {badgeLabel}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 max-w-md">
                            <p className="text-xs font-semibold text-slate-800">{row.reason}</p>
                            {row.subReason && (
                              <p className="text-[11px] text-slate-500 mt-0.5">{row.subReason}</p>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
