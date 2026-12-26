import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  Edit3,
  IndianRupee,
  Mail,
  RefreshCw,
  Save,
  Search,
  SkipForward,
  Wallet,
  X,
} from 'lucide-react';
import type { DepositSettings, Driver, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import { FieldLabel, Input, Select, StatusBadge, Textarea, formatDate } from '../ui/Common';
import { BillingCyclesTab, buildWeekWindows } from './BillingCyclesTab';
import { SubscriptionPlansTab } from './SubscriptionPlansTab';

interface FixedDepositViewProps {
  settings: DepositSettings;
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
  onRefresh: () => Promise<void>;
}

export const FixedDepositView: React.FC<FixedDepositViewProps> = ({
  settings,
  drivers,
  subscriptionPlans,
  onRefresh,
}) => {
  const [billingTab, setBillingTab] = useState<'deposit' | 'cycles' | 'plans'>('deposit');
  const [selectedCycleWeek, setSelectedCycleWeek] = useState<number | null>(null);
  const [isEditingDeposit, setIsEditingDeposit] = useState(false);

  const [amountInput, setAmountInput] = useState(String(settings.fixedAmountInr ?? 5000));
  const [titleInput, setTitleInput] = useState(
    settings.title || 'Slick Electric Security Deposit'
  );
  const [upiInput, setUpiInput] = useState(settings.upiId || '');
  const [instructionsInput, setInstructionsInput] = useState(settings.instructions || '');
  const [requireBeforeAssign, setRequireBeforeAssign] = useState(
    settings.requireBeforeAssignment
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [payModalDriver, setPayModalDriver] = useState<Driver | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [linkModalDriver, setLinkModalDriver] = useState<Driver | null>(null);
  const [linkEmail, setLinkEmail] = useState('');
  const [ledgerMsg, setLedgerMsg] = useState<string | null>(null);

  React.useEffect(() => {
    setAmountInput(String(settings.fixedAmountInr ?? 5000));
    setTitleInput(settings.title || 'Slick Electric Security Deposit');
    setUpiInput(settings.upiId || '');
    setInstructionsInput(settings.instructions || '');
    setRequireBeforeAssign(settings.requireBeforeAssignment);
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      await api.updateDepositSettings({
        fixedAmountInr: Number(amountInput || 0),
        title: titleInput.trim() || 'Slick Electric Security Deposit',
        upiId: upiInput.trim(),
        instructions: instructionsInput.trim(),
        requireBeforeAssignment: requireBeforeAssign,
      });
      await onRefresh();
      setIsEditingDeposit(false);
      setSettingsMsg('Security deposit settings saved.');
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Failed to save deposit settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDepositAction = async (
    driver: Driver,
    action: 'pay' | 'skip' | 'refund' | 'reset',
    extra?: { paymentMethod?: string; transactionRef?: string }
  ) => {
    setBusyId(driver.id);
    try {
      await api.updateDriverDeposit(driver.id, {
        action,
        amountInr: driver.depositAmountInr ?? settings.fixedAmountInr,
        paymentMethod: extra?.paymentMethod,
        transactionRef: extra?.transactionRef,
      });
      setPayModalDriver(null);
      setTransactionRef('');
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleSendPaymentLink = async (driver: Driver, emailOverride?: string) => {
    const emailToUse = (emailOverride ?? driver.email ?? '').trim();
    if (!emailToUse) {
      setLinkModalDriver(driver);
      setLinkEmail('');
      return;
    }
    setBusyId(driver.id);
    setLedgerMsg(null);
    try {
      const amt = Number(driver.depositAmountInr ?? settings.fixedAmountInr ?? 2000);
      const res = await api.sendDepositPaymentLink({
        driverId: driver.id,
        driverName: driver.fullName,
        driverEmail: emailToUse,
        driverPhone: driver.mobileNumber,
        amountInr: amt,
      });
      setLinkModalDriver(null);
      setLedgerMsg(res.message);
      await onRefresh();
    } catch (err) {
      setLedgerMsg(err instanceof Error ? err.message : 'Failed to send payment link');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncRazorpay = async (driver: Driver) => {
    setBusyId(driver.id);
    setLedgerMsg(null);
    try {
      const res = await api.syncRazorpayStatus({
        driverId: driver.id,
        paymentLinkId: driver.razorpayPaymentLinkId || '',
      });
      setLedgerMsg(
        res.paid
          ? `Payment verified for ${driver.fullName}! Deposit marked Paid.`
          : `Razorpay status for ${driver.fullName}: ${res.status}`
      );
      await onRefresh();
    } catch (err) {
      setLedgerMsg(err instanceof Error ? err.message : 'Failed to check Razorpay status');
    } finally {
      setBusyId(null);
    }
  };

  const billingDrivers = useMemo(
    () => drivers.filter((d) => Boolean(d.subscription)),
    [drivers]
  );

  const cycleWeeks = useMemo(() => buildWeekWindows(drivers), [drivers]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return billingDrivers.filter((d) => {
      const st = d.depositStatus || 'Pending';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q) ||
        d.applicationId.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q)
      );
    });
  }, [billingDrivers, search, statusFilter]);

  const paidDrivers = billingDrivers.filter((d) => d.depositStatus === 'Paid');
  const totalCollected = paidDrivers.reduce(
    (sum, d) => sum + Number(d.depositAmountInr ?? settings.fixedAmountInr),
    0
  );
  const pendingCount = billingDrivers.filter((d) => (d.depositStatus || 'Pending') === 'Pending').length;
  const skippedCount = billingDrivers.filter((d) => d.depositStatus === 'Skipped').length;

  const handleCancelDepositEdit = () => {
    setAmountInput(String(settings.fixedAmountInr ?? 5000));
    setTitleInput(settings.title || 'Slick Electric Security Deposit');
    setUpiInput(settings.upiId || '');
    setInstructionsInput(settings.instructions || '');
    setRequireBeforeAssign(settings.requireBeforeAssignment);
    setIsEditingDeposit(false);
    setSettingsMsg(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Billing</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage security deposit setup and Daily / Weekly / Monthly driver subscription plans.
          </p>
        </div>

        {/* Billing Sub-Tabs: Security Deposit | Billing Cycles | Subscription Plans */}
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 self-start">
          <button
            type="button"
            onClick={() => setBillingTab('deposit')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              billingTab === 'deposit'
                ? 'bg-[#C8F23A] text-slate-950'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <IndianRupee className="w-3.5 h-3.5" />
            Security Deposit
          </button>
          <button
            type="button"
            onClick={() => setBillingTab('cycles')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              billingTab === 'cycles'
                ? 'bg-[#C8F23A] text-slate-950'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Billing Cycles
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                billingTab === 'cycles'
                  ? 'bg-slate-950 text-[#C8F23A]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {cycleWeeks.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setBillingTab('plans')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              billingTab === 'plans'
                ? 'bg-[#C8F23A] text-slate-950'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Subscription Plans
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                billingTab === 'plans'
                  ? 'bg-slate-950 text-[#C8F23A]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {subscriptionPlans.length}
            </span>
          </button>
        </div>
      </div>

      {billingTab === 'cycles' ? (
        <BillingCyclesTab
          drivers={drivers}
          subscriptionPlans={subscriptionPlans}
          initialWeekIndex={selectedCycleWeek}
          onRefresh={onRefresh}
        />
      ) : billingTab === 'plans' ? (
        <SubscriptionPlansTab
          plans={subscriptionPlans}
          drivers={drivers}
          onRefresh={onRefresh}
        />
      ) : (
        <>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Configured Deposit</span>
            <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <IndianRupee className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            ₹{Number(settings.fixedAmountInr || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {settings.requireBeforeAssignment
              ? 'Required before vehicle assignment'
              : 'Optional before vehicle assignment'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Collected</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">
            ₹{totalCollected.toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            From {paidDrivers.length} paid driver(s)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending Payment</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
              <CreditCard className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{pendingCount}</p>
          <p className="text-xs text-slate-500 mt-1.5">Awaiting deposit or skip</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Skipped Deposits</span>
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
              <SkipForward className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-950 mt-3">{skippedCount}</p>
          <p className="text-xs text-slate-500 mt-1.5">Allowed to proceed without deposit</p>
        </div>
      </div>

      {/* Quick Billing Cycles Card inside Billing */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ECFCCB] flex items-center justify-center text-[#3F6212]">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-950">Billing Cycle Overview</h3>
              <p className="text-xs text-slate-500">
                Select Week 1, Week 2, Week 3… to inspect expected collections, paid drivers, and reasons for unpaid bills.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedCycleWeek(null);
              setBillingTab('cycles');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#b8e427] text-slate-950 text-xs font-bold self-start sm:self-auto"
          >
            Open Billing Cycles →
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {cycleWeeks.map((w) => (
            <button
              key={w.index}
              type="button"
              onClick={() => {
                setSelectedCycleWeek(w.index);
                setBillingTab('cycles');
              }}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                w.isCurrent
                  ? 'border-slate-950 bg-slate-950 text-[#C8F23A]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {w.label}
              <span className={`ml-1.5 font-medium ${w.isCurrent ? 'text-slate-300' : 'text-slate-500'}`}>
                ({w.startYmd.slice(5)} → {w.endYmd.slice(5)})
              </span>
              {w.isCurrent && (
                <span className="ml-2 rounded-full bg-[#C8F23A] px-1.5 py-0.5 text-[9px] font-extrabold text-slate-950">
                  NOW
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Security Deposit Setup (Read-Only by default; Edit button unlocks fields) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-950">Security Deposit Setup</h2>
            <p className="text-xs text-slate-500">
              {isEditingDeposit
                ? 'Update the refundable security deposit amount and payment instructions.'
                : 'View current security deposit setup. Click Edit to modify.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {settingsMsg && (
              <span className="text-xs font-semibold text-[#3F6212] bg-[#ECFCCB] px-3 py-1 rounded-full">
                {settingsMsg}
              </span>
            )}
            {!isEditingDeposit && (
              <button
                type="button"
                onClick={() => {
                  setSettingsMsg(null);
                  setIsEditingDeposit(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:border-slate-900 text-slate-900 text-xs font-bold transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
          </div>
        </div>

        {!isEditingDeposit ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Deposit Amount
              </span>
              <span className="text-lg font-extrabold text-slate-950 mt-0.5 block">
                ₹{Number(settings.fixedAmountInr || 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Deposit Title
              </span>
              <span className="text-xs font-bold text-slate-900 mt-1 block">
                {settings.title || 'Slick Electric Security Deposit'}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Payment UPI ID
              </span>
              <span className="text-xs font-mono font-semibold text-slate-900 mt-1 block">
                {settings.upiId || '—'}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Assignment Gate
              </span>
              <span className="text-xs font-bold text-slate-900 mt-1 block">
                {settings.requireBeforeAssignment
                  ? 'Required before vehicle assignment'
                  : 'Optional before assignment'}
              </span>
            </div>
            {settings.instructions && (
              <div className="sm:col-span-2 lg:col-span-4 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Instructions: </span>
                {settings.instructions}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <FieldLabel label="Fixed Deposit Amount (₹ INR)" required />
                <Input
                  type="number"
                  min={0}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="e.g. 5000"
                  required
                />
              </div>
              <div>
                <FieldLabel label="Deposit Title" />
                <Input
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Slick Electric Security Deposit"
                />
              </div>
              <div>
                <FieldLabel label="Payment UPI ID" hint="Shown after onboarding" />
                <Input
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value)}
                  placeholder="e.g. slickelectric@okaxis"
                />
              </div>
              <div className="sm:col-span-3">
                <FieldLabel label="Payment Instructions" />
                <Textarea
                  rows={2}
                  value={instructionsInput}
                  onChange={(e) => setInstructionsInput(e.target.value)}
                  placeholder="Refundable security deposit required to assign a fleet vehicle..."
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireBeforeAssign}
                  onChange={(e) => setRequireBeforeAssign(e.target.checked)}
                  className="accent-[#65A30D] w-4 h-4"
                />
                Require deposit payment (or Skip override) before assigning a vehicle to a driver
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCancelDepositEdit}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingSettings ? 'Saving...' : 'Save Deposit Setup'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Driver Deposit Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        {ledgerMsg && (
          <div className="rounded-xl bg-[#F7FEE7] border border-[#BEF264] px-4 py-2.5 text-xs font-semibold text-[#3F6212]">
            {ledgerMsg}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-950">Driver Deposit Status &amp; Ledger</h2>
          <div className="flex flex-col sm:flex-row gap-2 sm:w-auto w-full">
            <div className="relative min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search driver name, ID, mobile..."
                className="pl-9 py-2"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-44 py-2"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Paid">Paid</option>
              <option value="Skipped">Skipped</option>
              <option value="Refunded">Refunded</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-3 px-4 font-semibold">Driver</th>
                <th className="py-3 px-4 font-semibold">Amount (₹)</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Method / Ref</th>
                <th className="py-3 px-4 font-semibold">Paid Date</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDrivers.map((d) => {
                const st = d.depositStatus || 'Pending';
                const amt = d.depositAmountInr ?? settings.fixedAmountInr;
                return (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-950">{d.fullName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {d.slickDriverId} • {d.mobileNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      ₹{Number(amt).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={st} />
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {d.depositPaymentMethod ? (
                        <div>
                          <span className="font-medium text-slate-900">{d.depositPaymentMethod}</span>
                          {d.depositTransactionRef && (
                            <span className="block font-mono text-[11px] text-slate-500">
                              {d.depositTransactionRef}
                            </span>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{formatDate(d.depositPaidAt)}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {st !== 'Paid' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleSendPaymentLink(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-950 text-[#C8F23A] font-bold hover:bg-slate-800"
                              title="Create Razorpay Payment Link & email driver"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Send Pay Email
                            </button>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleSyncRazorpay(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:border-slate-900"
                              title="Check Razorpay Payment Status"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Sync
                            </button>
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
                          </>
                        )}
                        {st === 'Pending' && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleDepositAction(d, 'skip')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:border-slate-900"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            Skip
                          </button>
                        )}
                        {st === 'Paid' && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleDepositAction(d, 'refund')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-950 font-semibold"
                          >
                            Refund
                          </button>
                        )}
                        {st === 'Skipped' && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleDepositAction(d, 'reset')}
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
              {filteredDrivers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No drivers match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Email Prompt Modal when sending Razorpay link to a driver without stored email */}
      {linkModalDriver && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLinkModalDriver(null)}
        >
          <div
            className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-950">
              Send Razorpay Deposit Link — {linkModalDriver.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Enter the driver&apos;s email address to send the ₹
              {Number(linkModalDriver.depositAmountInr ?? settings.fixedAmountInr).toLocaleString('en-IN')}{' '}
              Razorpay payment link from <code>verification@slickelectric.in</code>.
            </p>
            <div>
              <FieldLabel label="Driver Email" required />
              <Input
                type="email"
                value={linkEmail}
                onChange={(e) => setLinkEmail(e.target.value)}
                placeholder="driver@email.com"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLinkModalDriver(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === linkModalDriver.id || !linkEmail.trim()}
                onClick={() => void handleSendPaymentLink(linkModalDriver, linkEmail)}
                className="px-4 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                {busyId === linkModalDriver.id ? 'Sending...' : 'Send Payment Email'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Deposit Payment Modal */}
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
              Record Security Deposit — {payModalDriver.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Amount:{' '}
              <strong className="text-slate-950">
                ₹{Number(payModalDriver.depositAmountInr ?? settings.fixedAmountInr).toLocaleString('en-IN')}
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
                  void handleDepositAction(payModalDriver, 'pay', {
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
        </>
      )}
    </div>
  );
};
