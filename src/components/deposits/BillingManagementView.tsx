import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  IndianRupee,
  Search,
  Users,
  X,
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
  index: number;
  monthWeekNum: number;
  monthYm: string;
  label: string;
  startYmd: string;
  endYmd: string;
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

function getOffsetYm(baseYm: string, offsetMonths: number): string {
  const [y, m] = baseYm.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + offsetMonths, 1);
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
  while (cursor <= currentSun && idx <= 52) {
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

const STAGE_STYLES: Record<
  DriverWeekRow['stage'],
  { cls: string; label: (count: number) => string }
> = {
  paid: {
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    label: () => 'Paid',
  },
  duplicate: {
    cls: 'bg-purple-50 text-purple-700 border-purple-200',
    label: (count) => `Paid ×${count}`,
  },
  overdue: {
    cls: 'bg-red-50 text-red-700 border-red-200',
    label: () => 'Overdue',
  },
  pending: {
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
    label: () => 'Not Paid',
  },
};

const StageBadge: React.FC<{ stage: DriverWeekRow['stage']; paymentCount: number }> = ({
  stage,
  paymentCount,
}) => {
  const isPaid = stage === 'paid' || stage === 'duplicate';
  const cfg = STAGE_STYLES[stage];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${cfg.cls}`}
    >
      {stage === 'overdue' ? (
        <XCircle className="w-3 h-3" />
      ) : isPaid ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : (
        <Clock className="w-3 h-3" />
      )}
      {cfg.label(paymentCount)}
    </span>
  );
};

export const BillingManagementView: React.FC<BillingManagementViewProps> = ({
  drivers,
  subscriptionPlans,
  onRefresh,
}) => {
  const today = todayYmd();
  const thisMonthYm = today.slice(0, 7);
  const lastMonthYm = getOffsetYm(thisMonthYm, -1);

  const monthOptions = useMemo(() => {
    const opts: Array<{ ym: string; label: string }> = [
      { ym: thisMonthYm, label: `This Month (${fmtMonthLabel(thisMonthYm)})` },
      { ym: lastMonthYm, label: `Last Month (${fmtMonthLabel(lastMonthYm)})` },
    ];
    for (let i = 2; i < 12; i += 1) {
      const ym = getOffsetYm(thisMonthYm, -i);
      opts.push({ ym, label: fmtMonthLabel(ym) });
    }
    return opts;
  }, [thisMonthYm, lastMonthYm]);

  const [selectedMonthYm, setSelectedMonthYm] = useState<string>(thisMonthYm);
  const [selectedWeekIndex, setSelectedWeekIndex] = useState<number | 'all'>('all');
  const [onlyThisWeek, setOnlyThisWeek] = useState<boolean>(false);
  const [collapsedWeeks, setCollapsedWeeks] = useState<Record<number, boolean>>({});
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [search, setSearch] = useState('');

  const [rzpItems, setRzpItems] = useState<RazorpayPaymentItem[]>([]);
  const [rzpError, setRzpError] = useState<string | null>(null);
  const [rzpMode, setRzpMode] = useState<string | undefined>();

  const fetchRazorpayHistory = useCallback(async () => {
    try {
      const res = await api.getRazorpayPaymentHistory();
      setRzpItems(res.items || []);
      setRzpMode(res.mode);
      setRzpError(null);
    } catch (err) {
      setRzpError(
        err instanceof Error
          ? `${err.message} (showing database records only)`
          : 'Razorpay live check unavailable (showing database records).'
      );
    }
  }, []);

  // Always auto-sync Razorpay & driver data automatically on mount, focus, and every 30s
  useEffect(() => {
    void fetchRazorpayHistory();
    const timer = setInterval(() => {
      void fetchRazorpayHistory();
      void onRefresh();
    }, 30000);
    const onFocus = () => {
      void fetchRazorpayHistory();
      void onRefresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchRazorpayHistory, onRefresh]);

  const allWeeks = useMemo(() => buildWeekWindows(drivers), [drivers]);
  const currentWeekObj = useMemo(
    () => allWeeks.find((w) => w.isCurrent) || allWeeks[allWeeks.length - 1] || null,
    [allWeeks]
  );

  const monthWeeks = useMemo(
    () => allWeeks.filter((w) => w.monthYm === selectedMonthYm),
    [allWeeks, selectedMonthYm]
  );

  const breakdownMap = useMemo(
    () => computeCycleBreakdown(drivers, subscriptionPlans, rzpItems, allWeeks),
    [drivers, subscriptionPlans, rzpItems, allWeeks]
  );

  const realBillingDrivers = useMemo(
    () => drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription)),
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

  // Scoped weeks (selected month, single selected week dropdown, or This Week quick filter)
  const scopedWeeks = useMemo(() => {
    if (onlyThisWeek && currentWeekObj) return [currentWeekObj];
    if (selectedWeekIndex !== 'all') {
      const match = monthWeeks.find((w) => w.index === selectedWeekIndex);
      if (match) return [match];
    }
    return monthWeeks;
  }, [onlyThisWeek, currentWeekObj, selectedWeekIndex, monthWeeks]);

  const scopeTotals = useMemo(() => {
    let collected = 0;
    let expected = 0;
    let balance = 0;
    let unpaidEntries = 0;
    for (const w of scopedWeeks) {
      for (const r of breakdownMap.get(w.index) || []) {
        collected = round2(collected + r.paidInr);
        expected = round2(expected + r.expectedInr);
        balance = round2(balance + r.balanceInr);
        if (r.stage === 'pending' || r.stage === 'overdue') unpaidEntries += 1;
      }
    }
    const pct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0;
    return { collected, expected, balance, unpaidEntries, pct };
  }, [scopedWeeks, breakdownMap]);

  // Full per-driver all-time cycles map (when clicking any driver, shows ALL their cycles, paid weeks, etc.)
  const driverAllCyclesMap = useMemo(() => {
    const map = new Map<
      string,
      {
        driver: Driver;
        cycles: DriverWeekRow[];
        totalCollected: number;
        totalPending: number;
        weeksPaid: number;
        totalWeeks: number;
        thisWeekPaid: boolean;
      }
    >();
    for (const d of realBillingDrivers) {
      const cycles: DriverWeekRow[] = [];
      for (const w of [...allWeeks].reverse()) {
        const match = (breakdownMap.get(w.index) || []).find((r) => r.driver.id === d.id);
        if (match) cycles.push(match);
      }
      const totalCollected = round2(cycles.reduce((s, c) => s + c.paidInr, 0));
      const totalPending = round2(cycles.reduce((s, c) => s + c.balanceInr, 0));
      const weeksPaid = cycles.filter(
        (c) => c.stage === 'paid' || c.stage === 'duplicate'
      ).length;
      const curRow = currentWeekObj
        ? cycles.find((c) => c.week.index === currentWeekObj.index)
        : undefined;
      map.set(d.id, {
        driver: d,
        cycles,
        totalCollected,
        totalPending,
        weeksPaid,
        totalWeeks: cycles.length,
        thisWeekPaid: Boolean(
          curRow && (curRow.stage === 'paid' || curRow.stage === 'duplicate')
        ),
      });
    }
    return map;
  }, [realBillingDrivers, allWeeks, breakdownMap, currentWeekObj]);

  // Matching driver pills for "Search by Driver -> Click Driver"
  const matchingDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return realBillingDrivers.filter((d) => {
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q)
      );
    });
  }, [realBillingDrivers, search]);

  const selectedDriverDetail = selectedDriverId
    ? driverAllCyclesMap.get(selectedDriverId) || null
    : null;

  // Weekly-wise grouped breakdown (newest week first) with week-level totals + filtered rows
  const weeklyGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const groups = [...scopedWeeks].reverse().map((week) => {
      const allRows = breakdownMap.get(week.index) || [];
      const paidCount = allRows.filter(
        (r) => r.stage === 'paid' || r.stage === 'duplicate'
      ).length;
      const collected = round2(allRows.reduce((s, r) => s + r.paidInr, 0));
      const expected = round2(allRows.reduce((s, r) => s + r.expectedInr, 0));
      const pending = round2(allRows.reduce((s, r) => s + r.balanceInr, 0));
      const pct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0;

      const filteredRows = allRows.filter((r) => {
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

      return {
        week,
        onboardedCount: allRows.length,
        paidCount,
        collected,
        expected,
        pending,
        pct,
        filteredRows,
      };
    });

    if (q || statusFilter !== 'all') {
      return groups.filter((g) => g.filteredRows.length > 0);
    }
    return groups;
  }, [scopedWeeks, breakdownMap, statusFilter, search]);

  const toggleWeekCollapse = (weekIndex: number) => {
    setCollapsedWeeks((prev) => ({
      ...prev,
      [weekIndex]: !prev[weekIndex],
    }));
  };

  return (
    <div className="space-y-6">
      {/* Clean Header: Title "Billing" + Month Dropdown + Week Dropdown + This Week Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">Billing</h1>
            {rzpMode && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Auto-Sync
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select billing month"
            value={selectedMonthYm}
            onChange={(e) => {
              setSelectedMonthYm(e.target.value);
              setSelectedWeekIndex('all');
              setOnlyThisWeek(false);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
          >
            {monthOptions.map((opt) => (
              <option key={opt.ym} value={opt.ym}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Select billing week"
            value={
              onlyThisWeek && currentWeekObj
                ? String(currentWeekObj.index)
                : String(selectedWeekIndex)
            }
            onChange={(e) => {
              const val = e.target.value;
              setSelectedDriverId(null);
              if (val === 'all') {
                setSelectedWeekIndex('all');
                setOnlyThisWeek(false);
              } else {
                const idx = Number(val);
                setSelectedWeekIndex(idx);
                setOnlyThisWeek(Boolean(currentWeekObj && idx === currentWeekObj.index));
              }
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
          >
            <option value="all">
              All Weeks ({monthWeeks.length})
            </option>
            {[...monthWeeks].reverse().map((w) => (
              <option key={w.index} value={String(w.index)}>
                {w.label} ({fmtShort(w.startYmd)} – {fmtShort(w.endYmd)})
                {w.isCurrent ? ' • This Week' : ''}
              </option>
            ))}
          </select>

          {currentWeekObj && (
            <button
              type="button"
              onClick={() => {
                setSelectedDriverId(null);
                if (!onlyThisWeek) {
                  setSelectedMonthYm(currentWeekObj.monthYm);
                  setSelectedWeekIndex(currentWeekObj.index);
                  setOnlyThisWeek(true);
                } else {
                  setSelectedWeekIndex('all');
                  setOnlyThisWeek(false);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                onlyThisWeek
                  ? 'bg-[#C8F23A] border-[#C8F23A] text-slate-950'
                  : 'bg-white border-slate-200 text-slate-800 hover:border-slate-950'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              {onlyThisWeek ? 'Showing This Week' : 'This Week'}
            </button>
          )}
        </div>
      </div>

      {rzpError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {rzpError}
        </div>
      )}

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              {onlyThisWeek
                ? 'Collected (This Week)'
                : scopedWeeks.length === 1
                  ? `Collected (${scopedWeeks[0].label})`
                  : `Collected (${fmtMonthLabel(selectedMonthYm).split(' ')[0]})`}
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
            {realBillingDrivers.length} Drivers
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Active on billing plans
          </p>
        </div>

        <div
          className={`rounded-2xl border p-5 shadow-2xs transition-colors ${
            onlyThisWeek
              ? 'border-slate-950 bg-slate-950 text-white'
              : 'border-slate-200 bg-white text-slate-950'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                onlyThisWeek ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              Paid This Week
            </span>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                onlyThisWeek
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'bg-[#ECFCCB] text-[#3F6212]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p
            className={`text-2xl font-extrabold mt-3 tabular-nums ${
              onlyThisWeek ? 'text-[#C8F23A]' : 'text-slate-950'
            }`}
          >
            {thisWeekStats.paid} / {thisWeekStats.onboarded} Paid
          </p>
          <div className="flex items-center justify-between gap-2 mt-1">
            <span
              className={`text-xs tabular-nums ${
                onlyThisWeek ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {currentWeekObj
                ? `${fmtShort(currentWeekObj.startYmd)}–${fmtShort(currentWeekObj.endYmd)} • ${fmtCompactInr(thisWeekStats.collected)}`
                : 'No active week'}
            </span>
            {currentWeekObj && !onlyThisWeek && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDriverId(null);
                  setSelectedMonthYm(currentWeekObj.monthYm);
                  setSelectedWeekIndex(currentWeekObj.index);
                  setOnlyThisWeek(true);
                }}
                className="text-[11px] font-bold text-slate-950 underline hover:text-emerald-700 shrink-0"
              >
                See This Week →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Card: Search by Driver -> Click Driver OR View Month/Week Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-4">
          {/* Search by Driver Bar + Status Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by driver name, ID, or mobile..."
                className="w-full pl-10 pr-8 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {!selectedDriverDetail && (
              <div className="flex flex-wrap items-center gap-2">
                {(onlyThisWeek || selectedWeekIndex !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWeekIndex('all');
                      setOnlyThisWeek(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#ECFCCB] text-[#3F6212] text-xs font-bold"
                  >
                    {scopedWeeks.length === 1 ? scopedWeeks[0].label : 'Filtered Week'}
                    <X className="w-3 h-3" />
                  </button>
                )}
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
              </div>
            )}
          </div>

          {/* Clickable Drivers Strip ("Click Driver to see all their weeks, paid count, and cycles") */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Click Driver:
            </span>
            {matchingDrivers.map((d) => {
              const info = driverAllCyclesMap.get(d.id);
              const active = selectedDriverId === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDriverId(active ? null : d.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                    active
                      ? 'border-slate-950 bg-slate-950 text-[#C8F23A] shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <span>{d.fullName}</span>
                  {info && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                        active
                          ? 'bg-white/15 text-white'
                          : info.thisWeekPaid
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {info.weeksPaid}w • {fmtCompactInr(info.totalCollected)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Either Focused Single Driver Full Cycle History OR Monthly Ledger Table */}
        {selectedDriverDetail ? (
          <div className="p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDriverId(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    All Drivers
                  </button>
                  <h2 className="text-lg font-extrabold text-slate-950">
                    {selectedDriverDetail.driver.fullName}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-mono text-slate-600">
                    {selectedDriverDetail.driver.slickDriverId}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {selectedDriverDetail.driver.mobileNumber} • Plan:{' '}
                  <strong>{selectedDriverDetail.driver.subscription?.planName || 'Weekly'}</strong>
                  {selectedDriverDetail.driver.subscription?.assignedDate && (
                    <> • Joined {fmtShortWithYear(selectedDriverDetail.driver.subscription.assignedDate)}</>
                  )}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Total Paid
                  </span>
                  <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                    {fmtInr(selectedDriverDetail.totalCollected)}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Weeks Paid
                  </span>
                  <span className="text-sm font-extrabold text-slate-950 tabular-nums">
                    {selectedDriverDetail.weeksPaid} / {selectedDriverDetail.totalWeeks}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Pending
                  </span>
                  <span className="text-sm font-extrabold text-amber-700 tabular-nums">
                    {fmtInr(selectedDriverDetail.totalPending)}
                  </span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Cycle</th>
                    <th className="py-3 px-4">Dates</th>
                    <th className="py-3 px-4">Days</th>
                    <th className="py-3 px-4 text-right">Expected</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Payment Details / Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {selectedDriverDetail.cycles.map((c) => {
                    const isPaid = c.stage === 'paid' || c.stage === 'duplicate';
                    return (
                      <tr key={c.week.index} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-bold text-xs text-slate-950 whitespace-nowrap">
                          Week {c.week.index}
                          {c.week.isCurrent && (
                            <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[9px] font-extrabold">
                              THIS WEEK
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {fmtShort(c.week.startYmd)} – {fmtShortWithYear(c.week.endYmd)}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 tabular-nums">
                          {c.activeDays}/{c.totalDays}
                        </td>
                        <td className="py-3.5 px-4 text-right text-xs font-bold text-slate-900 tabular-nums">
                          {fmtInr(c.expectedInr)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right text-xs font-extrabold tabular-nums ${
                            isPaid ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {c.paidInr > 0 ? fmtInr(c.paidInr) : '₹0.00'}
                        </td>
                        <td className="py-3.5 px-4">
                          <StageBadge stage={c.stage} paymentCount={c.payments.length} />
                        </td>
                        <td className="py-3.5 px-4">
                          <p
                            className={`text-xs font-semibold ${
                              isPaid ? 'text-slate-800' : 'text-red-700'
                            }`}
                          >
                            {c.reason}
                          </p>
                          {c.subReason && (
                            <p className="text-[11px] text-slate-500 mt-0.5">{c.subReason}</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : weeklyGroups.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs text-slate-400">
            {monthWeeks.length === 0
              ? `No billing cycles recorded in ${fmtMonthLabel(selectedMonthYm)}.`
              : 'No driver billing records match your search or filter.'}
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4 bg-slate-50/50">
            {weeklyGroups.map((group) => {
              const { week, onboardedCount, paidCount, collected, expected, pending, pct, filteredRows } =
                group;
              const isCollapsed = Boolean(collapsedWeeks[week.index]);
              const allCleared = onboardedCount > 0 && pending <= 0;

              return (
                <div
                  key={week.index}
                  className={`rounded-2xl border bg-white overflow-hidden transition-all ${
                    week.isCurrent ? 'border-slate-950/20 shadow-xs' : 'border-slate-200'
                  }`}
                >
                  {/* Weekly Card Header */}
                  <button
                    type="button"
                    onClick={() => toggleWeekCollapse(week.index)}
                    className="w-full text-left px-4 sm:px-5 py-4 bg-white hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            week.isCurrent
                              ? 'bg-[#C8F23A] text-slate-950'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-slate-950">
                              {week.label}
                            </span>
                            {week.isCurrent && (
                              <span className="px-2 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[10px] font-extrabold uppercase tracking-wide">
                                This Week
                              </span>
                            )}
                            <span className="text-xs font-medium text-slate-500">
                              {fmtShort(week.startYmd)} – {fmtShortWithYear(week.endYmd)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {onboardedCount} Onboarded Driver{onboardedCount === 1 ? '' : 's'} •{' '}
                            {pct}% collected
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-4 pl-11 lg:pl-0">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                            allCleared
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {allCleared ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {paidCount} / {onboardedCount} Paid
                        </span>

                        <div className="text-left sm:text-right">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Collected
                          </span>
                          <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                            {fmtInr(collected)}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {' '}
                            / {fmtInr(expected)}
                          </span>
                        </div>

                        {pending > 0 && (
                          <div className="text-left sm:text-right">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Pending
                            </span>
                            <span className="text-xs font-extrabold text-amber-700 tabular-nums">
                              {fmtInr(pending)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Subtle collection progress bar */}
                    <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          allCleared ? 'bg-emerald-500' : 'bg-[#C8F23A]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>

                  {!isCollapsed && (
                    <div className="border-t border-slate-100">
                      {/* Desktop Table View */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              <th className="py-2.5 px-4">Driver</th>
                              <th className="py-2.5 px-4">Days</th>
                              <th className="py-2.5 px-4 text-right">Expected</th>
                              <th className="py-2.5 px-4 text-right">Paid</th>
                              <th className="py-2.5 px-4">Status</th>
                              <th className="py-2.5 px-4">Payment Details / Reason</th>
                              <th className="py-2.5 px-3" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {filteredRows.map((row) => {
                              const isPaid = row.stage === 'paid' || row.stage === 'duplicate';
                              return (
                                <tr
                                  key={`${row.week.index}-${row.driver.id}`}
                                  onClick={() => setSelectedDriverId(row.driver.id)}
                                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                                >
                                  <td className="py-3 px-4">
                                    <p className="font-bold text-slate-950">{row.driver.fullName}</p>
                                    <p className="text-[11px] text-slate-500 font-mono">
                                      {row.driver.slickDriverId} • {row.driver.mobileNumber}
                                    </p>
                                  </td>
                                  <td className="py-3 px-4 text-xs font-semibold text-slate-700 tabular-nums">
                                    {row.activeDays}/{row.totalDays}
                                  </td>
                                  <td className="py-3 px-4 text-right text-xs font-bold text-slate-900 tabular-nums">
                                    {fmtInr(row.expectedInr)}
                                    {row.penaltyInr > 0 && (
                                      <p className="text-[10px] font-semibold text-red-600">
                                        +{fmtInr(row.penaltyInr)} pen
                                      </p>
                                    )}
                                  </td>
                                  <td
                                    className={`py-3 px-4 text-right text-xs font-extrabold tabular-nums ${
                                      isPaid ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {row.paidInr > 0 ? fmtInr(row.paidInr) : '₹0.00'}
                                  </td>
                                  <td className="py-3 px-4">
                                    <StageBadge stage={row.stage} paymentCount={row.payments.length} />
                                  </td>
                                  <td className="py-3 px-4 max-w-md">
                                    <p
                                      className={`text-xs font-semibold ${
                                        isPaid ? 'text-slate-800' : 'text-red-700'
                                      }`}
                                    >
                                      {row.reason}
                                    </p>
                                    {row.subReason && (
                                      <p className="text-[11px] text-slate-500 mt-0.5">
                                        {row.subReason}
                                      </p>
                                    )}
                                  </td>
                                  <td className="py-3 px-3 text-slate-400">
                                    <ChevronRight className="w-4 h-4" />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Card View */}
                      <div className="md:hidden divide-y divide-slate-100">
                        {filteredRows.map((row) => {
                          const isPaid = row.stage === 'paid' || row.stage === 'duplicate';
                          return (
                            <div
                              key={`m-${row.week.index}-${row.driver.id}`}
                              onClick={() => setSelectedDriverId(row.driver.id)}
                              className="p-4 active:bg-slate-50 space-y-2.5 cursor-pointer"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold text-slate-950">
                                    {row.driver.fullName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 font-mono">
                                    {row.driver.slickDriverId} • {row.activeDays}/{row.totalDays} days
                                  </p>
                                </div>
                                <StageBadge stage={row.stage} paymentCount={row.payments.length} />
                              </div>

                              <div className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-3 py-2">
                                <div>
                                  <span className="text-slate-400 font-semibold">Expected: </span>
                                  <span className="font-bold text-slate-900 tabular-nums">
                                    {fmtInr(row.expectedInr)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400 font-semibold">Paid: </span>
                                  <span
                                    className={`font-extrabold tabular-nums ${
                                      isPaid ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {row.paidInr > 0 ? fmtInr(row.paidInr) : '₹0.00'}
                                  </span>
                                </div>
                              </div>

                              <div>
                                <p
                                  className={`text-xs font-semibold ${
                                    isPaid ? 'text-slate-700' : 'text-red-700'
                                  }`}
                                >
                                  {row.reason}
                                </p>
                                {row.subReason && (
                                  <p className="text-[11px] text-slate-500 mt-0.5">{row.subReason}</p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
