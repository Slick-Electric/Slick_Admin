import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Driver, PlanFrequency, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import {
  WEEKDAY_NAMES,
  calculateDriverSubscription,
  computePlanPriceBreakdown,
  formatReadableDate,
  getCycleScheduleLabel,
  isTestDriver,
} from '../../utils/billing';
import { FieldLabel, Input, Select, StatusBadge, Textarea } from '../ui/Common';

interface SubscriptionPlansTabProps {
  plans: SubscriptionPlan[];
  drivers: Driver[];
  onRefresh: () => Promise<void>;
}

interface PlanFormState {
  id?: string;
  name: string;
  frequency: PlanFrequency;
  customCycleDays: string;
  baseAmountInr: string;
  gstEnabled: boolean;
  gstPercent: string;
  cycleStartDayOfWeek: number;
  cycleEndDayOfWeek: number;
  cycleStartDayOfMonth: number;
  cycleEndDayOfMonth: number;
  dailyStartTime: string;
  dailyEndTime: string;
  gracePeriodHours: string;
  penaltyType: 'percentage' | 'fixed';
  penaltyValue: string;
  penaltyFrequency: 'one_time' | 'per_day';
  description: string;
  isActive: boolean;
}

const EMPTY_FORM: PlanFormState = {
  name: '',
  frequency: 'weekly',
  customCycleDays: '15',
  baseAmountInr: '1200',
  gstEnabled: true,
  gstPercent: '18',
  cycleStartDayOfWeek: 1, // Monday
  cycleEndDayOfWeek: 6, // Saturday
  cycleStartDayOfMonth: 1,
  cycleEndDayOfMonth: 0, // Month end
  dailyStartTime: '06:00',
  dailyEndTime: '23:59',
  gracePeriodHours: '24',
  penaltyType: 'percentage',
  penaltyValue: '10',
  penaltyFrequency: 'one_time',
  description: '',
  isActive: true,
};

export const SubscriptionPlansTab: React.FC<SubscriptionPlansTabProps> = ({
  plans,
  drivers,
  onRefresh,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<PlanFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [payModalDriver, setPayModalDriver] = useState<Driver | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (plan: SubscriptionPlan) => {
    setForm({
      id: plan.id,
      name: plan.name,
      frequency: plan.frequency,
      customCycleDays: String(plan.customCycleDays ?? 15),
      baseAmountInr: String(plan.baseAmountInr ?? 0),
      gstEnabled: Boolean(plan.gstEnabled),
      gstPercent: String(plan.gstPercent ?? 18),
      cycleStartDayOfWeek: plan.cycleStartDayOfWeek ?? 1,
      cycleEndDayOfWeek: plan.cycleEndDayOfWeek ?? 6,
      cycleStartDayOfMonth: plan.cycleStartDayOfMonth ?? 1,
      cycleEndDayOfMonth: plan.cycleEndDayOfMonth ?? 0,
      dailyStartTime: plan.dailyStartTime || '06:00',
      dailyEndTime: plan.dailyEndTime || '23:59',
      gracePeriodHours: String(plan.gracePeriodHours ?? 24),
      penaltyType: plan.penaltyType || 'percentage',
      penaltyValue: String(plan.penaltyValue ?? 0),
      penaltyFrequency: plan.penaltyFrequency || 'one_time',
      description: plan.description || '',
      isActive: plan.isActive !== false,
    });
    setMsg(null);
    setModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      const payload: Partial<SubscriptionPlan> = {
        name: form.name.trim(),
        frequency: form.frequency,
        customCycleDays:
          form.frequency === 'custom' ? Math.max(1, Number(form.customCycleDays || 15)) : undefined,
        baseAmountInr: Math.max(0, Number(form.baseAmountInr || 0)),
        gstEnabled: form.gstEnabled,
        gstPercent: form.gstEnabled ? Math.max(0, Number(form.gstPercent || 0)) : 0,
        cycleStartDayOfWeek: form.frequency === 'weekly' ? form.cycleStartDayOfWeek : undefined,
        cycleEndDayOfWeek: form.frequency === 'weekly' ? form.cycleEndDayOfWeek : undefined,
        cycleStartDayOfMonth: form.frequency === 'monthly' ? form.cycleStartDayOfMonth : undefined,
        cycleEndDayOfMonth: form.frequency === 'monthly' ? form.cycleEndDayOfMonth : undefined,
        dailyStartTime: form.frequency === 'daily' ? form.dailyStartTime : undefined,
        dailyEndTime: form.frequency === 'daily' ? form.dailyEndTime : undefined,
        gracePeriodHours: Math.max(0, Number(form.gracePeriodHours || 0)),
        penaltyType: form.penaltyType,
        penaltyValue: Math.max(0, Number(form.penaltyValue || 0)),
        penaltyFrequency: form.penaltyFrequency,
        description: form.description.trim(),
        isActive: form.isActive,
      };
      if (form.id) {
        const updatedPlan = await api.updateSubscriptionPlan(form.id, payload);
        const affectedDrivers = drivers.filter(
          (d) =>
            d.subscription?.planId === form.id &&
            (d.subscription?.paymentStatus === 'Pending' ||
              d.subscription?.paymentStatus === 'Overdue')
        );
        if (affectedDrivers.length > 0) {
          await Promise.all(
            affectedDrivers.map((d) => {
              const prevSub = d.subscription!;
              const recalculated = calculateDriverSubscription({
                plan: updatedPlan,
                startDate: prevSub.cycleStartDate,
                startDateMode: prevSub.startDateMode || 'custom',
                prorationMode: prevSub.prorationMode || 'prorated',
                paymentStatus: prevSub.paymentStatus,
              });
              recalculated.assignedDate = prevSub.assignedDate || recalculated.cycleStartDate;
              return api.assignDriverSubscription(d.id, {
                subscription: recalculated,
                mobileNumber: d.mobileNumber,
              });
            })
          );
        }
        setMsg(
          affectedDrivers.length > 0
            ? `Updated plan "${payload.name}" and recalculated ${affectedDrivers.length} pending driver billing(s).`
            : `Updated plan "${payload.name}".`
        );
      } else {
        await api.createSubscriptionPlan(payload);
        setMsg(`Created plan "${payload.name}".`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to save subscription plan');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async (plan: SubscriptionPlan) => {
    setBusyId(plan.id);
    setMsg(null);
    try {
      await api.deleteSubscriptionPlan(plan.id);
      setMsg(`Deleted plan "${plan.name}".`);
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to delete plan');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubscriptionPayment = async (
    driver: Driver,
    action: 'pay' | 'waive' | 'reset',
    extra?: { paymentMethod?: string; transactionRef?: string }
  ) => {
    setBusyId(driver.id);
    setMsg(null);
    try {
      await api.updateDriverSubscriptionPayment(driver.id, {
        action,
        mobileNumber: driver.mobileNumber,
        paymentMethod: extra?.paymentMethod,
        transactionRef: extra?.transactionRef,
      });
      setPayModalDriver(null);
      setTransactionRef('');
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to update subscription payment');
    } finally {
      setBusyId(null);
    }
  };

  const previewPricing = useMemo(() => {
    const base = Math.max(0, Number(form.baseAmountInr || 0));
    const gstPct = form.gstEnabled ? Math.max(0, Number(form.gstPercent || 0)) : 0;
    const gstAmt = Math.round(((base * gstPct) / 100 + Number.EPSILON) * 100) / 100;
    return {
      base,
      gstAmt,
      total: Math.round((base + gstAmt + Number.EPSILON) * 100) / 100,
    };
  }, [form.baseAmountInr, form.gstEnabled, form.gstPercent]);

  const subscribedDrivers = useMemo(
    () => drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription)),
    [drivers]
  );

  const filteredSubscribed = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscribedDrivers.filter((d) => {
      const st = d.subscription?.paymentStatus || 'Pending';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q) ||
        (d.subscription?.planName || '').toLowerCase().includes(q)
      );
    });
  }, [subscribedDrivers, search, statusFilter]);

  const paidSubs = subscribedDrivers.filter((d) => d.subscription?.paymentStatus === 'Paid');
  const pendingOrOverdueCount = subscribedDrivers.filter(
    (d) =>
      d.subscription?.paymentStatus === 'Pending' ||
      d.subscription?.paymentStatus === 'Overdue'
  ).length;
  const totalSubRevenue = paidSubs.reduce(
    (sum, d) => sum + Number(d.subscription?.finalPayableInr || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">Subscriptions</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Track drivers enrolled in each subscription plan and manage Daily, Weekly, or Monthly billing rules.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Active Plans</span>
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <Calendar className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            {plans.filter((p) => p.isActive !== false).length}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Daily, Weekly, Monthly &amp; Custom cycles
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Subscribed Drivers</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            {subscribedDrivers.length}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Drivers assigned to a billing cycle
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Collected Revenue</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            ₹{totalSubRevenue.toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            From {paidSubs.length} paid cycle(s)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Due / Overdue</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
              <ShieldAlert className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            {pendingOrOverdueCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Awaiting subscription payment</p>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-[#F7FEE7] border border-[#BEF264] px-4 py-2.5 text-xs font-semibold text-[#3F6212]">
          {msg}
        </div>
      )}

      {/* Plans Header + Grid */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950">Subscription Plans</h2>
            <p className="text-xs text-slate-500">
              Configure Daily, Weekly (start &amp; payment day), or Monthly (start &amp; end date) billing plans.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create Plan
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((plan) => {
            const breakdown = computePlanPriceBreakdown(plan);
            const scheduleLabel = getCycleScheduleLabel(plan);
            const planDriverCount = subscribedDrivers.filter(
              (d) => d.subscription?.planId === plan.id
            ).length;
            return (
              <div
                key={plan.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-md bg-[#ECFCCB] text-[#3F6212] text-[10px] font-bold uppercase tracking-wider">
                        {plan.frequency}
                      </span>
                      <h3 className="text-sm font-bold text-slate-950 mt-1.5">
                        {plan.name}
                      </h3>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          plan.isActive !== false
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {plan.isActive !== false ? 'Active' : 'Inactive'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-950 text-[#C8F23A] text-[10px] font-bold">
                        {planDriverCount} {planDriverCount === 1 ? 'Driver' : 'Drivers'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-950">
                      ₹{breakdown.totalAmount.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      (Base ₹{breakdown.base.toLocaleString('en-IN')}
                      {breakdown.gstEnabled ? ` + ${breakdown.gstPercent}% GST` : ''})
                    </span>
                  </div>

                  <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Cycle Schedule</span>
                      <span className="font-semibold text-slate-900">{scheduleLabel}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Grace Window</span>
                      <span className="font-semibold text-slate-900">{plan.gracePeriodHours}h</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Late Fee</span>
                      <span className="font-semibold text-slate-900">
                        {plan.penaltyValue > 0
                          ? `${plan.penaltyType === 'percentage' ? `${plan.penaltyValue}%` : `₹${plan.penaltyValue}`} (${plan.penaltyFrequency === 'per_day' ? 'per day' : 'one-time'})`
                          : 'None'}
                      </span>
                    </div>
                  </div>

                  {plan.description && (
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {plan.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => openEditModal(plan)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-slate-900"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === plan.id}
                    onClick={() => void handleDeletePlan(plan)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}

          {plans.length === 0 && (
            <div className="md:col-span-2 xl:col-span-3 py-10 text-center text-xs text-slate-400">
              No subscription plans created yet. Click &ldquo;Create Plan&rdquo; to add Daily, Weekly, or Monthly billing plans.
            </div>
          )}
        </div>
      </div>

      {/* Driver Subscription Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Driver Subscription Cycles &amp; Payments
            </h2>
            <p className="text-xs text-slate-500">
              Assign plans from Driver Management or during Driver Onboarding. Track cycle payments below.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 sm:w-auto w-full">
            <div className="relative min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search driver or plan..."
                className="pl-9 py-2"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-40 py-2"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue</option>
              <option value="Waived">Waived</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-3 px-4 font-semibold">Driver</th>
                <th className="py-3 px-4 font-semibold">Plan</th>
                <th className="py-3 px-4 font-semibold">Cycle Window</th>
                <th className="py-3 px-4 font-semibold">Payable (₹)</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubscribed.map((d) => {
                const sub = d.subscription!;
                return (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-950">{d.fullName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {d.slickDriverId} • {d.mobileNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{sub.planName}</div>
                      <div className="text-[11px] text-slate-500">
                        {sub.cycleScheduleLabel || sub.frequency}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div>
                        {formatReadableDate(sub.cycleStartDate)} → {formatReadableDate(sub.cycleEndDate)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {sub.activeDays} day(s)
                        {sub.isProrated ? ' (Prorated)' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
                      {sub.penaltyAmountInr > 0 && (
                        <span className="block text-[10px] font-normal text-red-600">
                          Includes ₹{sub.penaltyAmountInr} late fee
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={sub.paymentStatus} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {(sub.paymentStatus === 'Pending' || sub.paymentStatus === 'Overdue') && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => {
                                setPayModalDriver(d);
                                setPaymentMethod('UPI');
                                setTransactionRef('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 font-bold hover:bg-[#bef024]"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleSubscriptionPayment(d, 'waive')}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:border-slate-900"
                            >
                              Waive
                            </button>
                          </>
                        )}
                        {(sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived') && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleSubscriptionPayment(d, 'reset')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-950 font-semibold"
                          >
                            Reset Pending
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredSubscribed.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No drivers have an assigned subscription matching your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Plan Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSavePlan}
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950">
                {form.id ? 'Edit Subscription Plan' : 'Create Subscription Plan'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel label="Plan Name" required />
                <Input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Weekly Standard (Mon–Sat)"
                  required
                />
              </div>
              <div>
                <FieldLabel label="Billing Cycle Frequency" required />
                <Select
                  value={form.frequency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, frequency: e.target.value as PlanFrequency }))
                  }
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="custom">Custom Days</option>
                </Select>
              </div>
            </div>

            {/* Dynamic Cycle Start & End/Payment Date Controls */}
            <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] p-4 space-y-3">
              <p className="text-xs font-bold text-[#3F6212]">
                Cycle Start &amp; Payment Schedule ({form.frequency.toUpperCase()})
              </p>

              {form.frequency === 'weekly' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel label="Week Cycle Starts On" hint="e.g. Monday" />
                    <Select
                      value={String(form.cycleStartDayOfWeek)}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          cycleStartDayOfWeek: Number(e.target.value),
                        }))
                      }
                    >
                      {WEEKDAY_NAMES.map((day, idx) => (
                        <option key={day} value={idx}>
                          {day}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel label="Payment / Cycle Ends On" hint="e.g. Saturday" />
                    <Select
                      value={String(form.cycleEndDayOfWeek)}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          cycleEndDayOfWeek: Number(e.target.value),
                        }))
                      }
                    >
                      {WEEKDAY_NAMES.map((day, idx) => (
                        <option key={day} value={idx}>
                          {day}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              )}

              {form.frequency === 'monthly' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel label="Monthly Cycle Start Date" hint="Day 1 – Day 28" />
                    <Select
                      value={String(form.cycleStartDayOfMonth)}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          cycleStartDayOfMonth: Number(e.target.value),
                        }))
                      }
                    >
                      {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          Day {d} of Month
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel label="Payment / Cycle End Date" />
                    <Select
                      value={String(form.cycleEndDayOfMonth)}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          cycleEndDayOfMonth: Number(e.target.value),
                        }))
                      }
                    >
                      <option value="0">Last Day of Month (Month End)</option>
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          Day {d} of Month
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              )}

              {form.frequency === 'daily' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel label="Daily Start Time" />
                    <Input
                      type="time"
                      value={form.dailyStartTime}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, dailyStartTime: e.target.value }))
                      }
                    />
                  </div>
                  <div>
                    <FieldLabel label="Daily End / Payment Time" />
                    <Input
                      type="time"
                      value={form.dailyEndTime}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, dailyEndTime: e.target.value }))
                      }
                    />
                  </div>
                </div>
              )}

              {form.frequency === 'custom' && (
                <div>
                  <FieldLabel label="Custom Cycle Length (Days)" />
                  <Input
                    type="number"
                    min={1}
                    value={form.customCycleDays}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, customCycleDays: e.target.value }))
                    }
                  />
                </div>
              )}
            </div>

            {/* Pricing & GST */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <FieldLabel label="Base Amount (₹ INR)" required />
                <Input
                  type="number"
                  min={0}
                  value={form.baseAmountInr}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, baseAmountInr: e.target.value }))
                  }
                  required
                />
              </div>
              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.gstEnabled}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, gstEnabled: e.target.checked }))
                    }
                    className="accent-[#65A30D] w-4 h-4"
                  />
                  Apply GST (%)
                </label>
                <Input
                  type="number"
                  min={0}
                  disabled={!form.gstEnabled}
                  value={form.gstPercent}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, gstPercent: e.target.value }))
                  }
                />
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs">
                <span className="text-slate-500 block">Total per Cycle</span>
                <span className="text-base font-extrabold text-slate-950">
                  ₹{previewPricing.total.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* Grace & Penalty */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <FieldLabel label="Grace Period (Hours)" />
                <Input
                  type="number"
                  min={0}
                  value={form.gracePeriodHours}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, gracePeriodHours: e.target.value }))
                  }
                />
              </div>
              <div>
                <FieldLabel label="Late Fee Type" />
                <Select
                  value={form.penaltyType}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      penaltyType: e.target.value as 'percentage' | 'fixed',
                    }))
                  }
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed (₹)</option>
                </Select>
              </div>
              <div>
                <FieldLabel label="Late Fee Value" />
                <Input
                  type="number"
                  min={0}
                  value={form.penaltyValue}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, penaltyValue: e.target.value }))
                  }
                />
              </div>
              <div>
                <FieldLabel label="Fee Frequency" />
                <Select
                  value={form.penaltyFrequency}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      penaltyFrequency: e.target.value as 'one_time' | 'per_day',
                    }))
                  }
                >
                  <option value="one_time">One-time</option>
                  <option value="per_day">Per Day</option>
                </Select>
              </div>
            </div>

            <div>
              <FieldLabel label="Description / Terms" hint="Optional" />
              <Textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Notes about payment cycle, off-days, or late fee..."
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="accent-[#65A30D] w-4 h-4"
                />
                Plan is active &amp; selectable for drivers
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : form.id ? 'Save Plan' : 'Create Plan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Record Subscription Payment Modal */}
      {payModalDriver && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPayModalDriver(null)}
        >
          <div
            className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-950">
              Record Subscription Payment — {payModalDriver.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Plan: <strong className="text-slate-950">{payModalDriver.subscription?.planName}</strong>
              {' · '}Payable:{' '}
              <strong className="text-slate-950">
                ₹{Number(payModalDriver.subscription?.finalPayableInr || 0).toLocaleString('en-IN')}
              </strong>
            </p>
            <div>
              <FieldLabel label="Payment Method" />
              <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer / IMPS</option>
                <option value="Online Link">Online Payment Link</option>
              </Select>
            </div>
            <div>
              <FieldLabel label="Transaction / UTR Reference" hint="Optional" />
              <Input
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="e.g. UPI Ref / Receipt No."
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModalDriver(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === payModalDriver.id}
                onClick={() =>
                  void handleSubscriptionPayment(payModalDriver, 'pay', {
                    paymentMethod,
                    transactionRef,
                  })
                }
                className="px-4 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold"
              >
                {busyId === payModalDriver.id ? 'Saving...' : 'Confirm Payment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
