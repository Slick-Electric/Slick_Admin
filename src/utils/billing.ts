import type {
  Driver,
  DriverSubscription,
  PlanFrequency,
  SubscriptionPlan,
} from '../types';

/**
 * SLK-DRV-0001 ("Slick") is a dedicated internal testing account:
 * no security deposit collected and excluded from all billing cycles.
 */
export function isTestDriver(driver: Pick<Driver, 'slickDriverId' | 'fullName' | 'mobileNumber'>): boolean {
  const id = (driver.slickDriverId || '').trim().toUpperCase();
  const phone10 = (driver.mobileNumber || '').replace(/\D/g, '').slice(-10);
  const name = (driver.fullName || '').trim().toLowerCase();
  return id === 'SLK-DRV-0001' || phone10 === '8637618642' || name === 'slick';
}

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayYmd(): string {
  return formatDateYmd(new Date());
}

export function parseYmd(ymd: string): Date {
  const [yStr, mStr, dStr] = (ymd || '').split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const d = Number(dStr) || 1;
  return new Date(y, m - 1, d);
}

export function addDaysYmd(ymd: string, days: number): string {
  const dt = parseYmd(ymd);
  dt.setDate(dt.getDate() + days);
  return formatDateYmd(dt);
}

export function diffDaysInclusive(startYmd: string, endYmd: string): number {
  const s = parseYmd(startYmd);
  const e = parseYmd(endYmd);
  const ms = e.getTime() - s.getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)) + 1);
}

export function formatReadableDate(ymd?: string): string {
  if (!ymd) return '—';
  const dt = parseYmd(ymd);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getCycleScheduleLabel(plan: SubscriptionPlan): string {
  if (plan.frequency === 'daily') {
    const start = plan.dailyStartTime || '06:00';
    const end = plan.dailyEndTime || '23:59';
    return `Daily (${start} → ${end})`;
  }
  if (plan.frequency === 'weekly') {
    const startDow = plan.cycleStartDayOfWeek ?? 1;
    const endDow = plan.cycleEndDayOfWeek ?? 6;
    return `Weekly (${WEEKDAY_SHORT[startDow]} → ${WEEKDAY_SHORT[endDow]})`;
  }
  if (plan.frequency === 'monthly') {
    const sDom = plan.cycleStartDayOfMonth ?? 1;
    const eDom = plan.cycleEndDayOfMonth ?? 0;
    const endLabel = eDom === 0 ? 'Month End' : `Day ${eDom}`;
    return `Monthly (Day ${sDom} → ${endLabel})`;
  }
  return `Custom (${plan.customCycleDays || 15} Days)`;
}

export function computePlanPriceBreakdown(plan: SubscriptionPlan, baseOverride?: number) {
  const base = round2(baseOverride ?? Number(plan.baseAmountInr || 0));
  const gstEnabled = Boolean(plan.gstEnabled);
  const gstPercent = gstEnabled ? Number(plan.gstPercent || 0) : 0;
  const gstAmount = gstEnabled ? round2((base * gstPercent) / 100) : 0;
  const totalAmount = round2(base + gstAmount);
  return { base, gstEnabled, gstPercent, gstAmount, totalAmount };
}

export function computeGraceEndsIso(cycleEndDate: string, gracePeriodHours: number): string {
  const endDt = parseYmd(cycleEndDate);
  // Cycle ends at 23:59:59 on cycleEndDate; add grace hours after that
  endDt.setHours(23, 59, 59, 999);
  const graceMs = Math.max(0, Number(gracePeriodHours || 0)) * 60 * 60 * 1000;
  return new Date(endDt.getTime() + graceMs).toISOString();
}

export function computePenaltyAmount(
  totalBeforePenalty: number,
  planOrSub: Pick<
    SubscriptionPlan,
    'penaltyType' | 'penaltyValue' | 'penaltyFrequency'
  >,
  graceEndsIso: string,
  paymentStatus: string,
  now = new Date()
): { isOverdue: boolean; penaltyAmountInr: number; overdueDays: number } {
  if (paymentStatus === 'Paid' || paymentStatus === 'Waived') {
    return { isOverdue: false, penaltyAmountInr: 0, overdueDays: 0 };
  }
  const graceEndMs = new Date(graceEndsIso).getTime();
  const nowMs = now.getTime();
  if (Number.isNaN(graceEndMs) || nowMs <= graceEndMs) {
    return { isOverdue: false, penaltyAmountInr: 0, overdueDays: 0 };
  }
  const overdueMs = nowMs - graceEndMs;
  const overdueDays = Math.max(1, Math.ceil(overdueMs / (1000 * 60 * 60 * 24)));
  const val = Math.max(0, Number(planOrSub.penaltyValue || 0));
  const singlePenalty =
    planOrSub.penaltyType === 'percentage'
      ? round2((totalBeforePenalty * val) / 100)
      : round2(val);
  const penaltyAmountInr =
    planOrSub.penaltyFrequency === 'per_day'
      ? round2(singlePenalty * overdueDays)
      : singlePenalty;
  return { isOverdue: true, penaltyAmountInr, overdueDays };
}

export function calculateDriverSubscription(params: {
  plan: SubscriptionPlan;
  startDate?: string;
  startDateMode?: 'today' | 'custom';
  prorationMode?: 'prorated' | 'full_cycle';
  paymentStatus?: 'Pending' | 'Paid' | 'Overdue' | 'Waived';
  paymentMethod?: string;
  transactionRef?: string;
  paidAt?: string;
}): DriverSubscription {
  const {
    plan,
    startDateMode = 'today',
    prorationMode = 'prorated',
    paymentStatus = 'Pending',
    paymentMethod,
    transactionRef,
    paidAt,
  } = params;

  const chosenStart =
    startDateMode === 'custom' && params.startDate ? params.startDate : todayYmd();

  let cycleStartDate = chosenStart;
  let cycleEndDate = chosenStart;
  let activeDays = 1;
  let cycleTotalDays = 1;
  let isProrated = false;

  if (plan.frequency === 'daily') {
    cycleStartDate = chosenStart;
    cycleEndDate = chosenStart;
    activeDays = 1;
    cycleTotalDays = 1;
  } else if (plan.frequency === 'weekly') {
    const startDow = plan.cycleStartDayOfWeek ?? 1; // Mon
    const endDow = plan.cycleEndDayOfWeek ?? 6; // Sat
    cycleTotalDays = ((endDow - startDow + 7) % 7) + 1;

    if (prorationMode === 'full_cycle') {
      cycleStartDate = chosenStart;
      cycleEndDate = addDaysYmd(chosenStart, cycleTotalDays - 1);
      activeDays = cycleTotalDays;
    } else {
      const startDt = parseYmd(chosenStart);
      const diffFromCycleStart = (startDt.getDay() - startDow + 7) % 7;
      let canonicalStart = addDaysYmd(chosenStart, -diffFromCycleStart);
      let canonicalEnd = addDaysYmd(canonicalStart, cycleTotalDays - 1);

      // If chosenStart falls in the off-day gap (e.g. Sunday on Mon-Sat plan), start next cycle
      if (chosenStart > canonicalEnd) {
        canonicalStart = addDaysYmd(canonicalStart, 7);
        canonicalEnd = addDaysYmd(canonicalEnd, 7);
        cycleStartDate = canonicalStart;
        cycleEndDate = canonicalEnd;
      } else {
        cycleStartDate = chosenStart;
        cycleEndDate = canonicalEnd;
      }

      activeDays = diffDaysInclusive(cycleStartDate, cycleEndDate);
      isProrated = activeDays < cycleTotalDays;
    }
  } else if (plan.frequency === 'monthly') {
    const sDom = Math.min(28, Math.max(1, plan.cycleStartDayOfMonth ?? 1));
    const eDom = plan.cycleEndDayOfMonth ?? 0; // 0 = end of month

    const startDt = parseYmd(chosenStart);
    const daysInMonth = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate();

    if (prorationMode === 'full_cycle') {
      cycleStartDate = chosenStart;
      const nextMonth = new Date(startDt.getFullYear(), startDt.getMonth() + 1, startDt.getDate() - 1);
      cycleEndDate = formatDateYmd(nextMonth);
      cycleTotalDays = diffDaysInclusive(cycleStartDate, cycleEndDate);
      activeDays = cycleTotalDays;
    } else {
      const y = startDt.getFullYear();
      const m0 = startDt.getMonth();
      const canonicalStart = formatDateYmd(new Date(y, m0, sDom));
      const endDay = eDom === 0 ? daysInMonth(y, m0) : Math.min(eDom, daysInMonth(y, m0));
      let canonicalEnd = formatDateYmd(new Date(y, m0, endDay));

      if (eDom !== 0 && endDay < sDom) {
        // Wraps into next month (e.g., 15th to 14th)
        const ny = m0 === 11 ? y + 1 : y;
        const nm0 = (m0 + 1) % 12;
        canonicalEnd = formatDateYmd(
          new Date(ny, nm0, Math.min(eDom, daysInMonth(ny, nm0)))
        );
      }

      let useStart = canonicalStart;
      let useEnd = canonicalEnd;
      if (chosenStart < canonicalStart) {
        // Before start day of current month -> belongs to previous month's cycle or upcoming
        useStart = canonicalStart;
        useEnd = canonicalEnd;
        cycleStartDate = canonicalStart;
        cycleEndDate = canonicalEnd;
      } else if (chosenStart > canonicalEnd) {
        const ny = m0 === 11 ? y + 1 : y;
        const nm0 = (m0 + 1) % 12;
        useStart = formatDateYmd(new Date(ny, nm0, sDom));
        const nextEndDay = eDom === 0 ? daysInMonth(ny, nm0) : Math.min(eDom, daysInMonth(ny, nm0));
        useEnd = formatDateYmd(new Date(ny, nm0, nextEndDay));
        cycleStartDate = useStart;
        cycleEndDate = useEnd;
      } else {
        cycleStartDate = chosenStart;
        cycleEndDate = canonicalEnd;
      }

      cycleTotalDays = diffDaysInclusive(useStart, useEnd);
      activeDays = diffDaysInclusive(cycleStartDate, cycleEndDate);
      isProrated = activeDays < cycleTotalDays;
    }
  } else {
    const customDays = Math.max(1, Number(plan.customCycleDays || 15));
    cycleTotalDays = customDays;
    activeDays = customDays;
    cycleStartDate = chosenStart;
    cycleEndDate = addDaysYmd(chosenStart, customDays - 1);
  }

  const fullBase = Number(plan.baseAmountInr || 0);
  const proratedBase = isProrated
    ? round2((fullBase * activeDays) / Math.max(1, cycleTotalDays))
    : round2(fullBase);

  const pricing = computePlanPriceBreakdown(plan, proratedBase);
  const graceEndsAt = computeGraceEndsIso(cycleEndDate, plan.gracePeriodHours);
  const penaltyEval = computePenaltyAmount(
    pricing.totalAmount,
    plan,
    graceEndsAt,
    paymentStatus
  );

  const resolvedStatus =
    paymentStatus === 'Pending' && penaltyEval.isOverdue ? 'Overdue' : paymentStatus;

  return {
    planId: plan.id,
    planName: plan.name,
    frequency: plan.frequency as PlanFrequency,
    startDateMode,
    prorationMode,
    assignedDate: todayYmd(),
    cycleStartDate,
    cycleEndDate,
    activeDays,
    cycleTotalDays,
    isProrated,
    baseAmountInr: pricing.base,
    gstEnabled: pricing.gstEnabled,
    gstPercent: pricing.gstPercent,
    gstAmountInr: pricing.gstAmount,
    totalAmountInr: pricing.totalAmount,
    gracePeriodHours: Number(plan.gracePeriodHours || 0),
    graceEndsAt,
    penaltyType: plan.penaltyType,
    penaltyValue: Number(plan.penaltyValue || 0),
    penaltyFrequency: plan.penaltyFrequency,
    penaltyAmountInr: penaltyEval.penaltyAmountInr,
    finalPayableInr: round2(pricing.totalAmount + penaltyEval.penaltyAmountInr),
    paymentStatus: resolvedStatus,
    paymentMethod,
    transactionRef,
    paidAt,
    cycleScheduleLabel: getCycleScheduleLabel(plan),
    updatedAt: new Date().toISOString(),
  };
}
