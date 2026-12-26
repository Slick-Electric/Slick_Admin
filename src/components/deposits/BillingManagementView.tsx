import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  IndianRupee,
  RefreshCw,
  Search,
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
  isTestDriver,
  parseYmd,
  round2,
  todayYmd,
} from '../../utils/billing';

export interface WeekWindow {
  index: number; // 1-based overall ("Week 1", "Week 2", ...)
  monthWeekNum: number; // 1-based within its month
  monthYm: string; // YYYY-MM (based on Saturday cycleEndDate)
  label: string;
  startYmd: string; // Sunday
  endYmd: string; // Saturday
  isCurrent: boolean;
  isPast: boolean;
}

export interface DriverWeekRow {
  driver: Driver;
  week: WeekWindow;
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

interface BillingManagementViewProps {
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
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

function fmtMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function getPreviousYm(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 2, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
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
  return `₹${round2(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCompactInr(n: number): string {
  const val = round2(n);
  return `₹${val.toLocaleString('en-IN', {
    maximumFractionDigits: val % 1 === 0 ? 0 : 2,
  })}`;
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

function buildWeekWindows(drivers: Driver[]): WeekWindow[] {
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
  const rawWeeks: Array<Omit<WeekWindow, 'monthWeekNum'>> = [];
  let cursor = startSun;
  let idx = 1;
  while (cursor <= currentSun && idx <= 26) {
    const endYmd = addDaysYmd(cursor, 6);
    rawWeeks.push({
      index: idx,
      monthYm: endYmd.slice(0, 7),
      label: `Week ${idx}`,
      startYmd: cursor,
      endYmd,
      isCurrent: today >= cursor && today <= endYmd,
      isPast: today > endYmd,
    });
    cursor = addDaysYmd(cursor, 7);
    idx += 1;
  }

  const countsByMonth = new Map<string, number>();
  return rawWeeks.map((w) => {
    const nextNum = (countsByMonth.get(w.monthYm) || 0) + 1;
    countsByMonth.set(w.monthYm, nextNum);
    return {
      ...w,
      monthWeekNum: nextNum,
      label: `Week ${nextNum}`,
    };
  });
}

function computeCycleBreakdown(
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
        week: w,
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

interface WeekBarDatum {
  week: WeekWindow;
  collectedInr: number;
  expectedInr: number;
  balanceInr: number;
  onboardedCount: number;
  paidCount: number;
  unpaidCount: number;
}

const WeeklyBarChart: React.FC<{
  bars: WeekBarDatum[];
  selectedWeekIdx: number | 'all';
  onSelectWeek: (idx: number | 'all') => void;
}> = ({ bars, selectedWeekIdx, onSelectWeek }) => {
  const maxVal = useMemo(() => {
    const rawMax = Math.max(
      100,
      ...bars.map((b) => Math.max(b.expectedInr, b.collectedInr))
    );
    const step = rawMax > 5000 ? 1000 : 500;
    return Math.ceil((rawMax * 1.15) / step) * step;
  }, [bars]);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => round2(maxVal * f));

  if (bars.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-slate-400">
        No billing weeks in this month.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative pt-4">
        <div className="flex gap-3">
          {/* Y-Axis */}
          <div className="flex flex-col-reverse justify-between h-56 text-[10px] font-semibold text-slate-400 pb-1 select-none w-12 text-right pr-1 tabular-nums">
            {ticks.map((t) => (
              <span key={t}>
                {t >= 1000 ? `₹${(t / 1000).toFixed(t % 1000 === 0 ? 0 : 1)}k` : `₹${t}`}
              </span>
            ))}
          </div>

          {/* Plot Area */}
          <div className="relative flex-1 h-56 border-b border-slate-200 flex items-end justify-around gap-3 sm:gap-6 px-2 sm:px-6">
            {/* Horizontal grid lines */}
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              {ticks.slice(1).map((t) => (
                <div key={t} className="w-full border-t border-dashed border-slate-100" />
              ))}
              <div />
            </div>

            {bars.map((b) => {
              const expHeightPct = maxVal > 0 ? Math.max(4, (b.expectedInr / maxVal) * 100) : 0;
              const colHeightPct = maxVal > 0 ? (b.collectedInr / maxVal) * 100 : 0;
              const isSelected = selectedWeekIdx === b.week.index;
              const isDimmed = selectedWeekIdx !== 'all' && !isSelected;

              return (
                <button
                  key={b.week.index}
                  type="button"
                  onClick={() =>
                    onSelectWeek(selectedWeekIdx === b.week.index ? 'all' : b.week.index)
                  }
                  className={`group relative z-10 flex-1 max-w-[140px] h-full flex flex-col items-center justify-end focus:outline-none transition-opacity ${
                    isDimmed ? 'opacity-45 hover:opacity-85' : 'opacity-100'
                  }`}
                >
                  {/* Top Value Label */}
                  <div className="mb-1.5 text-center">
                    <span className="block text-[11px] sm:text-xs font-extrabold text-slate-950 tabular-nums">
                      {fmtCompactInr(b.collectedInr)}
                    </span>
                    <span className="block text-[10px] font-medium text-slate-400 tabular-nums">
                      of {fmtCompactInr(b.expectedInr)}
                    </span>
                  </div>

                  {/* Bar Track (Expected ghost + Collected fill) */}
                  <div className="w-full max-w-[64px] h-[168px] flex items-end justify-center gap-1.5">
                    {/* Collected Bar */}
                    <div
                      className={`flex-1 rounded-t-xl transition-all duration-300 relative overflow-hidden ${
                        b.week.isCurrent
                          ? 'bg-[#C8F23A] ring-2 ring-slate-950/15'
                          : isSelected
                            ? 'bg-slate-950'
                            : 'bg-slate-900 group-hover:bg-slate-800'
                      }`}
                      style={{ height: `${b.collectedInr > 0 ? Math.max(5, colHeightPct) : 2}%` }}
                      title={`${b.week.label}: Collected ${fmtInr(b.collectedInr)}`}
                    />
                    {/* Expected / Target Bar */}
                    <div
                      className="w-3 sm:w-3.5 rounded-t-lg bg-slate-200/80 transition-all duration-300"
                      style={{ height: `${expHeightPct}%` }}
                      title={`Expected: ${fmtInr(b.expectedInr)}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* X-Axis Week Labels & Paid Counts */}
        <div className="flex gap-3 mt-2.5">
          <div className="w-12" />
          <div className="flex-1 flex justify-around gap-3 sm:gap-6 px-2 sm:px-6">
            {bars.map((b) => {
              const isSelected = selectedWeekIdx === b.week.index;
              return (
                <button
                  key={b.week.index}
                  type="button"
                  onClick={() =>
                    onSelectWeek(selectedWeekIdx === b.week.index ? 'all' : b.week.index)
                  }
                  className={`flex-1 max-w-[140px] rounded-xl px-2 py-1.5 text-center transition-colors ${
                    isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="text-xs font-extrabold text-slate-950">{b.week.label}</span>
                    {b.week.isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[9px] font-extrabold">
                        NOW
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {fmtShort(b.week.startYmd)} – {fmtShort(b.week.endYmd)}
                  </p>
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      b.unpaidCount === 0
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {b.paidCount}/{b.onboardedCount} Paid
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const BillingManagementView: React.FC<BillingManagementViewProps> = ({
  drivers,
  subscriptionPlans,
  onRefresh,
}) => {
  const today = todayYmd();
  const thisMonthYm = today.slice(0, 7);
  const lastMonthYm = getPreviousYm(thisMonthYm);

  const [monthFilter, setMonthFilter] = useState<'this_month' | 'last_month'>('this_month');
  const [selectedWeekFilter, setSelectedWeekFilter] = useState<number | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [search, setSearch] = useState('');

  const [rzpItems, setRzpItems] = useState<RazorpayPaymentItem[]>([]);
  const [rzpLoading, setRzpLoading] = useState(false);
  const [rzpError, setRzpError] = useState<string | null>(null);
  const [rzpMode, setRzpMode] = useState<string | undefined>();

  const fetchRazorpayHistory = useCallback(async () => {
    setRzpLoading(true);
    setRzpError(null);
    try {
      const res = await api.getRazorpayPaymentHistory();
      setRzpItems(res.items || []);
      setRzpMode(res.mode);
    } catch (err) {
      setRzpError(
        err instanceof Error
          ? `${err.message} (showing database records only)`
          : 'Razorpay sync unavailable (showing database records only).'
      );
    } finally {
      setRzpLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchRazorpayHistory();
  }, [fetchRazorpayHistory]);

  const handleSyncAll = async () => {
    await Promise.all([onRefresh(), fetchRazorpayHistory()]);
  };

  const allWeeks = useMemo(() => buildWeekWindows(drivers), [drivers]);
  const currentWeekObj = useMemo(
    () => allWeeks.find((w) => w.isCurrent) || allWeeks[allWeeks.length - 1] || null,
    [allWeeks]
  );

  const targetYm = monthFilter === 'this_month' ? thisMonthYm : lastMonthYm;
  const monthWeeks = useMemo(
    () => allWeeks.filter((w) => w.monthYm === targetYm),
    [allWeeks, targetYm]
  );

  // Reset week selection cleanly when changing months (default to All Weeks in month, or Current Week if desired)
  useEffect(() => {
    if (
      selectedWeekFilter !== 'all' &&
      !monthWeeks.some((w) => w.index === selectedWeekFilter)
    ) {
      setSelectedWeekFilter('all');
    }
  }, [monthWeeks, selectedWeekFilter]);

  const breakdownMap = useMemo(
    () => computeCycleBreakdown(drivers, subscriptionPlans, rzpItems, allWeeks),
    [drivers, subscriptionPlans, rzpItems, allWeeks]
  );

  const monthBars = useMemo<WeekBarDatum[]>(() => {
    return monthWeeks.map((w) => {
      const rows = breakdownMap.get(w.index) || [];
      const paidCount = rows.filter((r) => r.stage === 'paid' || r.stage === 'duplicate').length;
      return {
        week: w,
        collectedInr: round2(rows.reduce((s, r) => s + r.paidInr, 0)),
        expectedInr: round2(rows.reduce((s, r) => s + r.expectedInr, 0)),
        balanceInr: round2(rows.reduce((s, r) => s + r.balanceInr, 0)),
        onboardedCount: rows.length,
        paidCount,
        unpaidCount: rows.length - paidCount,
      };
    });
  }, [monthWeeks, breakdownMap]);

  // Billing Drivers count (real, non-testing) + This Week Paid count
  const realBillingDriverCount = useMemo(
    () => drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription)).length,
    [drivers]
  );

  const thisWeekStats = useMemo(() => {
    if (!currentWeekObj) return { onboarded: 0, paid: 0, collected: 0, expected: 0 };
    const rows = breakdownMap.get(currentWeekObj.index) || [];
    const paid = rows.filter((r) => r.stage === 'paid' || r.stage === 'duplicate').length;
    return {
      onboarded: rows.length,
      paid,
      collected: round2(rows.reduce((s, r) => s + r.paidInr, 0)),
      expected: round2(rows.reduce((s, r) => s + r.expectedInr, 0)),
    };
  }, [currentWeekObj, breakdownMap]);

  // KPIs reflect Selected Week (if chosen) OR full Selected Month
  const activeBarSubset = useMemo(() => {
    if (selectedWeekFilter === 'all') return monthBars;
    return monthBars.filter((b) => b.week.index === selectedWeekFilter);
  }, [monthBars, selectedWeekFilter]);

  const scopeTotals = useMemo(() => {
    const collected = round2(activeBarSubset.reduce((s, b) => s + b.collectedInr, 0));
    const expected = round2(activeBarSubset.reduce((s, b) => s + b.expectedInr, 0));
    const balance = round2(activeBarSubset.reduce((s, b) => s + b.balanceInr, 0));
    const unpaidEntries = activeBarSubset.reduce((s, b) => s + b.unpaidCount, 0);
    const pct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0;
    return { collected, expected, balance, unpaidEntries, pct };
  }, [activeBarSubset]);

  // Rows displayed in table (when All Weeks selected -> show newest week first; when specific week -> show that week)
  const visibleRows = useMemo(() => {
    const targetWeeks =
      selectedWeekFilter === 'all'
        ? [...monthWeeks].reverse()
        : monthWeeks.filter((w) => w.index === selectedWeekFilter);

    const combined: DriverWeekRow[] = [];
    for (const w of targetWeeks) {
      combined.push(...(breakdownMap.get(w.index) || []));
    }
    const q = search.trim().toLowerCase();
    return combined.filter((r) => {
      const isPaid = r.stage === 'paid' || r.stage === 'duplicate';
      if (statusFilter === 'paid' && !isPaid) return false;
      if (statusFilter === 'unpaid' && isPaid) return false;
      if (!q) return true;
      return (
        r.driver.fullName.toLowerCase().includes(q) ||
        r.driver.slickDriverId.toLowerCase().includes(q) ||
        r.driver.mobileNumber.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.week.label.toLowerCase().includes(q)
      );
    });
  }, [monthWeeks, selectedWeekFilter, breakdownMap, statusFilter, search]);

  const selectedWeekObj =
    selectedWeekFilter === 'all'
      ? null
      : monthWeeks.find((w) => w.index === selectedWeekFilter) || null;

  const isViewingThisWeek =
    Boolean(currentWeekObj && selectedWeekFilter === currentWeekObj.index);

  return (
    <div className="space-y-6">
      {/* Unified Header + Month & Week Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">Billing</h1>
              {rzpMode && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Razorpay {rzpMode.toUpperCase()}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {fmtMonthLabel(targetYm)} • {monthWeeks.length}{' '}
              {monthWeeks.length === 1 ? 'Week' : 'Weeks'}
              {selectedWeekObj
                ? ` • Showing ${selectedWeekObj.label} (${fmtShort(selectedWeekObj.startYmd)} – ${fmtShortWithYear(selectedWeekObj.endYmd)})`
                : ' • Overview across all weeks'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Month Segmented Filter */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setMonthFilter('this_month');
                  setSelectedWeekFilter('all');
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  monthFilter === 'this_month'
                    ? 'bg-slate-950 text-[#C8F23A] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                This Month ({fmtShort(`${thisMonthYm}-01`).split(' ')[1]})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMonthFilter('last_month');
                  setSelectedWeekFilter('all');
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  monthFilter === 'last_month'
                    ? 'bg-slate-950 text-[#C8F23A] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Last Month ({fmtShort(`${lastMonthYm}-01`).split(' ')[1]})
              </button>
            </div>

            {/* Specific Week Select inside Filter Toolbar */}
            {monthWeeks.length > 0 && (
              <select
                aria-label="Select billing week"
                value={String(selectedWeekFilter)}
                onChange={(e) =>
                  setSelectedWeekFilter(
                    e.target.value === 'all' ? 'all' : Number(e.target.value)
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
              >
                <option value="all">All Weeks in {fmtShort(`${targetYm}-01`).split(' ')[1]}</option>
                {monthWeeks.map((w) => (
                  <option key={w.index} value={String(w.index)}>
                    {w.label} ({fmtShort(w.startYmd)} – {fmtShort(w.endYmd)})
                    {w.isCurrent ? ' • This Week' : ''}
                  </option>
                ))}
              </select>
            )}

            {/* Quick "This Week" Button */}
            {currentWeekObj && currentWeekObj.monthYm === targetYm && (
              <button
                type="button"
                onClick={() =>
                  setSelectedWeekFilter(isViewingThisWeek ? 'all' : currentWeekObj.index)
                }
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                  isViewingThisWeek
                    ? 'bg-[#C8F23A] border-[#C8F23A] text-slate-950'
                    : 'bg-white border-slate-200 text-slate-800 hover:border-slate-950'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                {isViewingThisWeek ? 'Showing This Week' : 'This Week'}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSyncAll()}
              disabled={rzpLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rzpLoading ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </div>

        {rzpError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {rzpError}
          </div>
        )}
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              {selectedWeekObj ? `Collected (${selectedWeekObj.label})` : `Collected (${fmtMonthLabel(targetYm).split(' ')[0]})`}
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-emerald-700 mt-3 tabular-nums">
            {fmtInr(scopeTotals.collected)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {scopeTotals.expected > 0
              ? `${scopeTotals.pct}% of ${fmtInr(scopeTotals.expected)} expected`
              : 'No billing due in this period'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending to Collect</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-amber-700 mt-3 tabular-nums">
            {fmtInr(scopeTotals.balance)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {scopeTotals.unpaidEntries > 0
              ? `${scopeTotals.unpaidEntries} unpaid bill(s) remaining`
              : 'All bills cleared'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Billing Drivers</span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-slate-950 mt-3 tabular-nums">
            {realBillingDriverCount} Drivers
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Active on billing plans (test user excluded)
          </p>
        </div>

        <div
          className={`rounded-2xl border p-5 shadow-2xs transition-colors ${
            isViewingThisWeek
              ? 'border-slate-950 bg-slate-950 text-white'
              : 'border-slate-200 bg-white text-slate-950'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                isViewingThisWeek ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              Paid This Week
            </span>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                isViewingThisWeek
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'bg-[#ECFCCB] text-[#3F6212]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p
            className={`text-2xl font-extrabold mt-3 tabular-nums ${
              isViewingThisWeek ? 'text-[#C8F23A]' : 'text-slate-950'
            }`}
          >
            {thisWeekStats.paid} / {thisWeekStats.onboarded} Paid
          </p>
          <div className="flex items-center justify-between gap-2 mt-1">
            <span
              className={`text-xs tabular-nums ${
                isViewingThisWeek ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {currentWeekObj
                ? `${fmtShort(currentWeekObj.startYmd)}–${fmtShort(currentWeekObj.endYmd)} • ${fmtCompactInr(thisWeekStats.collected)}`
                : 'No active week'}
            </span>
            {currentWeekObj && !isViewingThisWeek && (
              <button
                type="button"
                onClick={() => {
                  setMonthFilter('this_month');
                  setSelectedWeekFilter(currentWeekObj.index);
                }}
                className="text-[11px] font-bold text-slate-950 underline hover:text-emerald-700 shrink-0"
              >
                See This Week →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bar Chart Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Weekly Collection Chart ({fmtMonthLabel(targetYm)})
              </h2>
              <p className="text-xs text-slate-500">
                Click any week bar below to inspect that week&apos;s driver payments and unpaid reasons.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-slate-900" />
              Past Week Collected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-[#C8F23A] border border-slate-300" />
              This Week Collected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-slate-200" />
              Expected
            </span>
          </div>
        </div>

        <WeeklyBarChart
          bars={monthBars}
          selectedWeekIdx={selectedWeekFilter}
          onSelectWeek={setSelectedWeekFilter}
        />
      </div>

      {/* Bottom Weekly Driver Details Section */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3.5">
          {/* Separate Week Pills */}
          {monthWeeks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedWeekFilter('all')}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                  selectedWeekFilter === 'all'
                    ? 'border-slate-950 bg-slate-950 text-[#C8F23A]'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                All Weeks ({monthWeeks.length})
              </button>
              {monthWeeks.map((w) => {
                const st = monthBars.find((b) => b.week.index === w.index);
                const active = selectedWeekFilter === w.index;
                return (
                  <button
                    key={w.index}
                    type="button"
                    onClick={() => setSelectedWeekFilter(w.index)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                      active
                        ? 'border-slate-950 bg-slate-950 text-[#C8F23A]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>
                      {w.label}
                      {w.isCurrent ? ' (This Week)' : ''}
                    </span>
                    <span className={`font-medium ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                      {fmtShort(w.startYmd)}–{fmtShort(w.endYmd)}
                    </span>
                    {st && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                          active ? 'bg-white/15 text-white' : 'bg-white text-slate-700'
                        }`}
                      >
                        {st.paidCount}/{st.onboardedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Filter & Search Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-950">
                {selectedWeekObj
                  ? `${selectedWeekObj.label} Breakdown`
                  : `${fmtMonthLabel(targetYm)} Breakdown`}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-600 font-medium">
                {visibleRows.length} {visibleRows.length === 1 ? 'record' : 'records'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {([
                ['all', 'All'],
                ['paid', 'Paid'],
                ['unpaid', 'Not Paid'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    statusFilter === key
                      ? 'bg-slate-950 text-white border-slate-950'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search driver or reason..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Driver</th>
                {selectedWeekFilter === 'all' && <th className="py-3 px-4">Week</th>}
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4 text-right">Expected</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Payment / Unpaid Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={selectedWeekFilter === 'all' ? 7 : 6}
                    className="py-12 text-center text-xs text-slate-400"
                  >
                    {monthWeeks.length === 0
                      ? `No billing cycles recorded in ${fmtMonthLabel(targetYm)}.`
                      : 'No onboarded driver records match this filter.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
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
                    <tr key={`${row.week.index}-${row.driver.id}`} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-950">{row.driver.fullName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {row.driver.slickDriverId} • {row.driver.mobileNumber}
                        </p>
                      </td>
                      {selectedWeekFilter === 'all' && (
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            {row.week.label}
                            {row.week.isCurrent && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[9px] font-extrabold">
                                THIS WEEK
                              </span>
                            )}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {fmtShort(row.week.startYmd)} – {fmtShort(row.week.endYmd)}
                          </p>
                        </td>
                      )}
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 tabular-nums">
                        {row.activeDays}/{row.totalDays}
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs font-bold text-slate-900 tabular-nums">
                        {fmtInr(row.expectedInr)}
                        {row.penaltyInr > 0 && (
                          <p className="text-[10px] font-semibold text-red-600">
                            +{fmtInr(row.penaltyInr)} pen
                          </p>
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right text-xs font-extrabold tabular-nums ${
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
