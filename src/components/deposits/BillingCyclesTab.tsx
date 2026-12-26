import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  IndianRupee,
  PieChart,
  RefreshCw,
  Search,
  Users,
  XCircle,
} from 'lucide-react';
import type { Driver, RazorpayPaymentItem, SubscriptionPlan } from '../../types';
import {
  addDaysYmd,
  computeGraceEndsIso,
  computePenaltyAmount,
  diffDaysInclusive,
  formatDateYmd,
  isTestDriver,
  parseYmd,
  round2,
  todayYmd,
} from '../../utils/billing';

export interface WeekWindow {
  index: number; // 1-based ("Week 1", "Week 2", ...)
  label: string;
  startYmd: string; // Sunday
  endYmd: string; // Saturday
  isCurrent: boolean;
  isPast: boolean;
}

export interface DriverWeekRow {
  driver: Driver;
  stage: 'paid' | 'duplicate' | 'pending' | 'overdue';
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

export interface DriverOverallCycleSummary {
  totalCollectedInr: number;
  weeksCompleted: number;
  totalOnboardedWeeks: number;
  currentWeekPaid: boolean;
  currentWeekLabel: string;
  currentWeekExpectedInr: number;
}

interface BillingCyclesTabProps {
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
  razorpayItems: RazorpayPaymentItem[];
  razorpayLoading: boolean;
  razorpayError: string | null;
  razorpayMode?: string;
  onSyncAll: () => Promise<void>;
}

const WEEK_COLORS = [
  '#84CC16', // Lime (Week 1)
  '#0F172A', // Slate 950 (Week 2)
  '#10B981', // Emerald (Week 3)
  '#3B82F6', // Blue (Week 4)
  '#F59E0B', // Amber (Week 5)
  '#8B5CF6', // Violet (Week 6)
];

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

function getDailyRate(
  driver: Driver,
  plans: SubscriptionPlan[]
): { dailyBase: number; gstPercent: number; graceHours: number } {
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
  if (p.amountInr === 2500 || p.amountInr === 5000 || p.amountInr === 1) return false;
  return false;
}

/**
 * Builds Week 1..N up through the current Sun->Sat week based on real (non-test) billing drivers.
 */
export function buildWeekWindows(drivers: Driver[]): WeekWindow[] {
  const today = todayYmd();
  const currentSun = getSundayStartYmd(today);

  let earliest = currentSun;
  for (const d of drivers) {
    if (isTestDriver(d)) continue;
    const sub = d.subscription;
    if (!sub) continue;
    const cand = [sub.assignedDate, sub.cycleStartDate].filter(Boolean).sort()[0];
    if (cand && cand < earliest) earliest = cand;
  }

  const startSun = getSundayStartYmd(earliest);
  const weeks: WeekWindow[] = [];
  let cursor = startSun;
  let idx = 1;
  while (cursor <= currentSun && idx <= 26) {
    const endYmd = addDaysYmd(cursor, 6);
    weeks.push({
      index: idx,
      label: `Week ${idx}`,
      startYmd: cursor,
      endYmd,
      isCurrent: today >= cursor && today <= endYmd,
      isPast: today > endYmd,
    });
    cursor = addDaysYmd(cursor, 7);
    idx += 1;
  }
  return weeks;
}

/**
 * Computes per-week rows containing ONLY drivers who were already onboarded into billing
 * by that week's end date (non-onboarded & test users are omitted cleanly).
 */
export function computeCycleBreakdown(
  drivers: Driver[],
  subscriptionPlans: SubscriptionPlan[],
  razorpayItems: RazorpayPaymentItem[],
  weeks: WeekWindow[]
): Map<number, DriverWeekRow[]> {
  const map = new Map<number, DriverWeekRow[]>();
  const now = new Date();
  const today = todayYmd();

  const realBillingDrivers = drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription));

  const capturedByDriver = new Map<string, RazorpayPaymentItem[]>();
  const failedByDriver = new Map<string, RazorpayPaymentItem[]>();
  const driverById = new Map<string, Driver>();
  const driverByPhone = new Map<string, Driver>();

  for (const d of realBillingDrivers) {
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

  for (const w of weeks) map.set(w.index, []);

  for (const d of realBillingDrivers) {
    const sub = d.subscription!;
    const joinedYmd = (sub.assignedDate || sub.cycleStartDate || '').slice(0, 10);
    const { dailyBase, gstPercent, graceHours } = getDailyRate(d, subscriptionPlans);
    const drvCaptured = [...(capturedByDriver.get(d.id) || [])];
    const drvFailed = failedByDriver.get(d.id) || [];

    const weekPayments = new Map<number, RazorpayPaymentItem[]>();
    for (const w of weeks) weekPayments.set(w.index, []);

    const usedPaymentIds = new Set<string>();
    const eligibleWeeks = weeks.filter((w) => w.endYmd >= joinedYmd);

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

    const remaining = drvCaptured.filter((p) => !usedPaymentIds.has(p.id));
    for (const p of remaining) {
      const payYmd = formatDateYmd(new Date(p.createdAtIso));
      let target = eligibleWeeks.find(
        (w) => w.startYmd <= payYmd && (weekPayments.get(w.index)?.length || 0) === 0
      );
      if (!target) {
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
      // Omit drivers not yet onboarded in this week
      if (joinedYmd > w.endYmd) continue;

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
      const rzpPaidSum = round2(
        pays.reduce((s, p) => s + Math.max(0, p.amountInr - p.refundedInr), 0)
      );
      const paidBySub = isActiveSubWeek && sub.paymentStatus === 'Paid';
      const paidInr = pays.length > 0 ? rzpPaidSum : paidBySub ? expectedInr : 0;

      const failedCount = drvFailed.filter((fp) => {
        const fy = formatDateYmd(new Date(fp.createdAtIso));
        return fy >= w.startYmd && fy <= addDaysYmd(w.endYmd, 1);
      }).length;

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
        reason = `Paid ×${pays.length} (${pays
          .map((p) => `${fmtInr(p.amountInr)} • ${p.id}`)
          .join(' & ')})`;
        subReason = `Check Razorpay — ${fmtInr(Math.max(0, paidInr - expectedInr))} extra`;
      } else if (pays.length === 1) {
        stage = 'paid';
        const p = pays[0];
        reason = `Paid via Razorpay ${p.method || 'online'} • ${p.id} (${fmtIstDateTime(p.createdAtIso)})`;
        if (deducted.length > 0) {
          subReason = `${deducted.length} day(s) deducted: ${deducted.map(fmtShort).join(', ')}`;
        } else if (joinedYmd > w.startYmd) {
          subReason = `Joined ${fmtShort(joinedYmd)} (${activeDays}/7 days)`;
        }
      } else if (paidBySub) {
        stage = 'paid';
        reason = `Marked Paid in Admin (${sub.paymentMethod || 'Manual'})`;
        if (deducted.length > 0) {
          subReason = `${deducted.length} day(s) deducted: ${deducted.map(fmtShort).join(', ')}`;
        }
      } else if (isActiveSubWeek && sub.paymentStatus === 'Overdue') {
        stage = 'overdue';
        const penAmt = Math.max(Number(sub.penaltyAmountInr || 0), penaltyInfo.penaltyAmountInr);
        reason = `Not paid • Overdue +${fmtInr(penAmt)} penalty`;
        subReason =
          failedCount > 0
            ? `${failedCount} failed Razorpay attempt(s)`
            : 'Grace period expired with no payment';
      } else if (!isActiveSubWeek && w.isPast) {
        stage = penaltyInfo.isOverdue ? 'overdue' : 'pending';
        reason = `Not paid for ${fmtShort(w.startYmd)}–${fmtShort(w.endYmd)}`;
        subReason =
          sub.cycleStartDate > w.endYmd
            ? `Cycle rolled to ${fmtShort(sub.cycleStartDate)}–${fmtShort(sub.cycleEndDate)}`
            : failedCount > 0
              ? `${failedCount} failed Razorpay attempt(s)`
              : 'No captured payment found';
      } else {
        stage = 'pending';
        reason =
          !isActiveSubWeek && sub.cycleEndDate < w.startYmd
            ? `Not paid this week • Still on ${fmtShort(sub.cycleStartDate)}–${fmtShort(sub.cycleEndDate)} cycle`
            : `Not paid yet • Due ${fmtShort(w.endYmd)}${today === w.endYmd ? ' (Today)' : ''}`;
        const notes: string[] = [];
        if (deducted.length > 0) {
          notes.push(`${deducted.length} day(s) deducted: ${deducted.map(fmtShort).join(', ')}`);
        }
        if (failedCount > 0) {
          notes.push(`${failedCount} failed Razorpay attempt(s)`);
        }
        subReason = notes.join(' • ') || 'Awaiting payment from driver';
      }

      const penaltyInr =
        stage === 'overdue'
          ? Math.max(
              isActiveSubWeek ? Number(sub.penaltyAmountInr || 0) : 0,
              penaltyInfo.penaltyAmountInr
            )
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

export function getDriverBillingSummaryMap(
  drivers: Driver[],
  subscriptionPlans: SubscriptionPlan[],
  razorpayItems: RazorpayPaymentItem[]
): Map<string, DriverOverallCycleSummary> {
  const weeks = buildWeekWindows(drivers);
  const breakdown = computeCycleBreakdown(drivers, subscriptionPlans, razorpayItems, weeks);
  const currentWeek = weeks.find((w) => w.isCurrent) || weeks[weeks.length - 1];
  const summaryMap = new Map<string, DriverOverallCycleSummary>();

  for (const w of weeks) {
    for (const row of breakdown.get(w.index) || []) {
      const prev = summaryMap.get(row.driver.id) || {
        totalCollectedInr: 0,
        weeksCompleted: 0,
        totalOnboardedWeeks: 0,
        currentWeekPaid: false,
        currentWeekLabel: currentWeek?.label || 'This week',
        currentWeekExpectedInr: 0,
      };
      const isPaid = row.stage === 'paid' || row.stage === 'duplicate';
      prev.totalCollectedInr = round2(prev.totalCollectedInr + row.paidInr);
      prev.totalOnboardedWeeks += 1;
      if (isPaid) prev.weeksCompleted += 1;
      if (currentWeek && w.index === currentWeek.index) {
        prev.currentWeekPaid = isPaid;
        prev.currentWeekExpectedInr = row.expectedInr;
      }
      summaryMap.set(row.driver.id, prev);
    }
  }

  return summaryMap;
}

interface PieSlice {
  weekIndex: number;
  label: string;
  dateRange: string;
  value: number;
  driverCount: number;
  paidCount: number;
  collectedInr: number;
  color: string;
  pct: number;
}

const SvgWeekPieChart: React.FC<{
  slices: PieSlice[];
  metric: 'amount' | 'drivers';
  selectedWeekIdx: number;
  onSelectWeek: (idx: number) => void;
}> = ({ slices, metric, selectedWeekIdx, onSelectWeek }) => {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const cx = 100;
  const cy = 100;
  const r = 82;
  const innerR = 48;

  let startAngle = -Math.PI / 2;
  const paths = slices.map((slice) => {
    const frac = total > 0 ? slice.value / total : 0;
    const sweep = frac * Math.PI * 2;
    const endAngle = startAngle + sweep;

    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);

    const ix1 = cx + innerR * Math.cos(endAngle);
    const iy1 = cy + innerR * Math.sin(endAngle);
    const ix2 = cx + innerR * Math.cos(startAngle);
    const iy2 = cy + innerR * Math.sin(startAngle);

    const largeArc = sweep > Math.PI ? 1 : 0;
    const d =
      frac >= 0.9999
        ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} L ${cx - 0.01} ${cy - innerR} A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR} Z`
        : `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;

    startAngle = endAngle;
    return { slice, d };
  });

  const centerMain =
    metric === 'amount'
      ? fmtInr(total).replace('.00', '')
      : `${slices.length} Weeks`;
  const centerSub = metric === 'amount' ? 'Total Collected' : 'Across Cycles';

  return (
    <div className="flex flex-col md:flex-row items-center gap-6">
      <div className="relative w-48 h-48 shrink-0">
        <svg viewBox="0 0 200 200" className="w-full h-full">
          {total <= 0 ? (
            <circle cx={cx} cy={cy} r={r} fill="#F1F5F9" />
          ) : (
            paths.map(({ slice, d }) => {
              const active = slice.weekIndex === selectedWeekIdx;
              return (
                <path
                  key={slice.weekIndex}
                  d={d}
                  fill={slice.color}
                  stroke="#FFFFFF"
                  strokeWidth={active ? 3 : 2}
                  opacity={active ? 1 : 0.82}
                  className="cursor-pointer transition-opacity hover:opacity-100"
                  onClick={() => onSelectWeek(slice.weekIndex)}
                />
              );
            })
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className="text-sm font-extrabold text-slate-950 leading-tight">{centerMain}</span>
          <span className="text-[10px] font-semibold text-slate-500 mt-0.5">{centerSub}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        {slices.map((s) => {
          const active = s.weekIndex === selectedWeekIdx;
          return (
            <button
              key={s.weekIndex}
              type="button"
              onClick={() => onSelectWeek(s.weekIndex)}
              className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                active
                  ? 'border-slate-950 bg-slate-50 shadow-2xs'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-950">{s.label}</span>
                    <span className="text-[11px] text-slate-500 truncate">{s.dateRange}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {s.driverCount} driver(s) onboarded • {s.paidCount} paid
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs font-extrabold text-slate-950">{fmtInr(s.collectedInr)}</p>
                <p className="text-[10px] font-bold text-slate-500">{s.pct}%</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const BillingCyclesTab: React.FC<BillingCyclesTabProps> = ({
  drivers,
  subscriptionPlans,
  razorpayItems,
  razorpayLoading,
  razorpayError,
  razorpayMode,
  onSyncAll,
}) => {
  const weeks = useMemo(() => buildWeekWindows(drivers), [drivers]);
  const defaultWeek = useMemo(() => {
    const cur = weeks.find((w) => w.isCurrent);
    return cur ? cur.index : weeks[weeks.length - 1]?.index || 1;
  }, [weeks]);

  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(defaultWeek);
  const [pieMetric, setPieMetric] = useState<'amount' | 'drivers'>('amount');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [search, setSearch] = useState('');

  const breakdownMap = useMemo(
    () => computeCycleBreakdown(drivers, subscriptionPlans, razorpayItems, weeks),
    [drivers, subscriptionPlans, razorpayItems, weeks]
  );

  const summarizeWeek = (idx: number) => {
    const rows = breakdownMap.get(idx) || [];
    const expected = round2(rows.reduce((s, r) => s + r.expectedInr, 0));
    const collected = round2(rows.reduce((s, r) => s + r.paidInr, 0));
    const balance = round2(rows.reduce((s, r) => s + r.balanceInr, 0));
    const paidCount = rows.filter((r) => r.stage === 'paid' || r.stage === 'duplicate').length;
    const unpaidCount = rows.filter((r) => r.stage === 'pending' || r.stage === 'overdue').length;
    return {
      rows,
      onboardedCount: rows.length,
      expected,
      collected,
      balance,
      paidCount,
      unpaidCount,
    };
  };

  // Dashboard overall stats across all weeks
  const dashboardTotals = useMemo(() => {
    let totalCollected = 0;
    let totalExpected = 0;
    let totalBalance = 0;
    for (const w of weeks) {
      const st = summarizeWeek(w.index);
      totalCollected = round2(totalCollected + st.collected);
      totalExpected = round2(totalExpected + st.expected);
      totalBalance = round2(totalBalance + st.balance);
    }
    const activeDrivers = drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription)).length;
    return { totalCollected, totalExpected, totalBalance, activeDrivers };
  }, [weeks, breakdownMap, drivers]);

  const pieSlices = useMemo<PieSlice[]>(() => {
    const raw = weeks.map((w, i) => {
      const st = summarizeWeek(w.index);
      return {
        weekIndex: w.index,
        label: w.label,
        dateRange: `${fmtShort(w.startYmd)} – ${fmtShort(w.endYmd)}`,
        value: pieMetric === 'amount' ? st.collected : st.onboardedCount,
        driverCount: st.onboardedCount,
        paidCount: st.paidCount,
        collectedInr: st.collected,
        color: WEEK_COLORS[i % WEEK_COLORS.length],
        pct: 0,
      };
    });
    const sum = raw.reduce((s, x) => s + x.value, 0);
    return raw.map((x) => ({
      ...x,
      pct: sum > 0 ? Math.round((x.value / sum) * 100) : 0,
    }));
  }, [weeks, breakdownMap, pieMetric]);

  const selectedWeek = weeks.find((w) => w.index === selectedWeekIdx) || weeks[0];
  const selStats = selectedWeek ? summarizeWeek(selectedWeek.index) : null;

  const filteredRows = useMemo(() => {
    if (!selStats) return [];
    const q = search.trim().toLowerCase();
    return selStats.rows.filter((r) => {
      const isPaid = r.stage === 'paid' || r.stage === 'duplicate';
      if (statusFilter === 'paid' && !isPaid) return false;
      if (statusFilter === 'unpaid' && isPaid) return false;
      if (!q) return true;
      return (
        r.driver.fullName.toLowerCase().includes(q) ||
        r.driver.slickDriverId.toLowerCase().includes(q) ||
        r.driver.mobileNumber.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q)
      );
    });
  }, [selStats, statusFilter, search]);

  return (
    <div className="space-y-6">
      {/* Top Dashboard Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Weeks</span>
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-2">{weeks.length} Weeks</p>
          <p className="text-xs text-slate-500 mt-1">
            {weeks[0] ? `${fmtShort(weeks[0].startYmd)} → ${fmtShortWithYear(weeks[weeks.length - 1].endYmd)}` : '—'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700">Total Collected</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-emerald-700 mt-2">
            {fmtInr(dashboardTotals.totalCollected)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Out of {fmtInr(dashboardTotals.totalExpected)} expected
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700">Pending to Collect</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-amber-700 mt-2">
            {fmtInr(dashboardTotals.totalBalance)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across all weeks</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Billing Drivers</span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-2">
            {dashboardTotals.activeDrivers} Drivers
          </p>
          <p className="text-xs text-slate-500 mt-1">Testing user excluded</p>
        </div>
      </div>

      {/* Pie Chart Dashboard Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <PieChart className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-950">Weekly Collection &amp; Driver Share</h2>
              <p className="text-xs text-slate-500">
                Click any slice or week below to inspect drivers onboarded in that week.
                {razorpayMode ? (
                  <span className="ml-2 inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    Razorpay {razorpayMode.toUpperCase()}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setPieMetric('amount')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  pieMetric === 'amount'
                    ? 'bg-slate-950 text-[#C8F23A]'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                By Amount (₹)
              </button>
              <button
                type="button"
                onClick={() => setPieMetric('drivers')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  pieMetric === 'drivers'
                    ? 'bg-slate-950 text-[#C8F23A]'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                By Drivers
              </button>
            </div>

            <button
              type="button"
              onClick={() => void onSyncAll()}
              disabled={razorpayLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${razorpayLoading ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </div>

        {razorpayError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {razorpayError}
          </div>
        )}

        <SvgWeekPieChart
          slices={pieSlices}
          metric={pieMetric}
          selectedWeekIdx={selectedWeekIdx}
          onSelectWeek={setSelectedWeekIdx}
        />
      </div>

      {/* Bottom Week Tabs (Week 1 | Week 2 | Week 3 ...) + Selected Week Driver Breakdown */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {weeks.map((w, i) => {
              const st = summarizeWeek(w.index);
              const active = selectedWeek?.index === w.index;
              return (
                <button
                  key={w.index}
                  type="button"
                  onClick={() => setSelectedWeekIdx(w.index)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                    active
                      ? 'border-slate-950 bg-slate-950 text-[#C8F23A]'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: WEEK_COLORS[i % WEEK_COLORS.length] }}
                  />
                  <span>{w.label}</span>
                  <span className={`font-medium ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    ({fmtShort(w.startYmd)} – {fmtShort(w.endYmd)})
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                      active ? 'bg-white/15 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    {st.paidCount}/{st.onboardedCount}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedWeek && selStats && (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-950">
                  {selectedWeek.label} ({fmtShort(selectedWeek.startYmd)} – {fmtShortWithYear(selectedWeek.endYmd)}):
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 font-bold text-slate-800">
                  {selStats.onboardedCount} Onboarded
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 font-bold text-emerald-700">
                  {selStats.paidCount} Paid ({fmtInr(selStats.collected)})
                </span>
                {selStats.unpaidCount > 0 ? (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-red-50 border border-red-200 font-bold text-red-700">
                    {selStats.unpaidCount} Not Paid ({fmtInr(selStats.balance)})
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#ECFCCB] font-bold text-[#3F6212]">
                    All Onboarded Drivers Paid
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {([
                  ['all', `All (${selStats.onboardedCount})`],
                  ['paid', `Paid (${selStats.paidCount})`],
                  ['unpaid', `Not Paid (${selStats.unpaidCount})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      statusFilter === key
                        ? 'bg-slate-950 text-white border-slate-950'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <div className="relative w-48">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter driver..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
                  />
                </div>
              </div>
            </div>
          )}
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
                <th className="py-3 px-4">Payment / Unpaid Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                    No onboarded drivers match this filter for {selectedWeek?.label}.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isPaid = row.stage === 'paid' || row.stage === 'duplicate';
                  const badgeCls =
                    row.stage === 'paid'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : row.stage === 'duplicate'
                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                        : row.stage === 'overdue'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200';
                  const badgeLabel =
                    row.stage === 'paid'
                      ? 'Paid'
                      : row.stage === 'duplicate'
                        ? `Paid ×${row.payments.length}`
                        : row.stage === 'overdue'
                          ? 'Overdue'
                          : 'Not Paid';
                  return (
                    <tr key={row.driver.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-950">{row.driver.fullName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {row.driver.slickDriverId} • {row.driver.mobileNumber}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-700">
                        {row.activeDays}/{row.totalDays}
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs font-bold text-slate-900">
                        {fmtInr(row.expectedInr)}
                        {row.penaltyInr > 0 && (
                          <p className="text-[10px] font-semibold text-red-600">
                            +{fmtInr(row.penaltyInr)} pen
                          </p>
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right text-xs font-extrabold ${
                          isPaid ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {row.paidInr > 0 ? fmtInr(row.paidInr) : '₹0.00'}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeCls}`}
                        >
                          {row.stage === 'overdue' ? (
                            <XCircle className="w-3 h-3" />
                          ) : isPaid ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {badgeLabel}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <p
                          className={`text-xs font-semibold ${
                            isPaid ? 'text-slate-800' : 'text-red-700'
                          }`}
                        >
                          {row.reason}
                        </p>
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
    </div>
  );
};
