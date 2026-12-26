import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, RefreshCw, Search, Users } from 'lucide-react';
import type { Driver, RazorpayPaymentItem, SubscriptionPlan } from '../../types';
import { api } from '../../services/api';
import { isTestDriver, round2 } from '../../utils/billing';
import {
  BillingCyclesTab,
  getDriverBillingSummaryMap,
} from './BillingCyclesTab';

interface BillingManagementViewProps {
  drivers: Driver[];
  subscriptionPlans: SubscriptionPlan[];
  onRefresh: () => Promise<void>;
}

export const BillingManagementView: React.FC<BillingManagementViewProps> = ({
  drivers,
  subscriptionPlans,
  onRefresh,
}) => {
  const [viewTab, setViewTab] = useState<'cycles' | 'drivers'>('cycles');
  const [driverSearch, setDriverSearch] = useState('');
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

  const realBillingDrivers = useMemo(
    () => drivers.filter((d) => !isTestDriver(d) && Boolean(d.subscription)),
    [drivers]
  );

  const summaryMap = useMemo(
    () => getDriverBillingSummaryMap(drivers, subscriptionPlans, rzpItems),
    [drivers, subscriptionPlans, rzpItems]
  );

  const filteredDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    return realBillingDrivers.filter((d) => {
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q)
      );
    });
  }, [realBillingDrivers, driverSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Billing</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Weekly collection dashboard, cycle-by-cycle breakdown, and driver payment history.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewTab('cycles')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                viewTab === 'cycles'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Weekly Dashboard &amp; Cycles
            </button>
            <button
              type="button"
              onClick={() => setViewTab('drivers')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                viewTab === 'drivers'
                  ? 'bg-[#C8F23A] text-slate-950'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Driver Summary
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                  viewTab === 'drivers'
                    ? 'bg-slate-950 text-[#C8F23A]'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {realBillingDrivers.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {viewTab === 'cycles' ? (
        <BillingCyclesTab
          drivers={drivers}
          subscriptionPlans={subscriptionPlans}
          razorpayItems={rzpItems}
          razorpayLoading={rzpLoading}
          razorpayError={rzpError}
          razorpayMode={rzpMode}
          onSyncAll={handleSyncAll}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950">Driver Billing Summary</h2>
              <p className="text-xs text-slate-500">
                Total amount collected per driver, completed weeks, and current week payment status (testing user excluded).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-60">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder="Search driver..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#C8F23A]"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSyncAll()}
                disabled={rzpLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rzpLoading ? 'animate-spin' : ''}`} />
                Sync
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Driver</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4 text-right">Total Collected</th>
                  <th className="py-3 px-4">Weeks Paid</th>
                  <th className="py-3 px-4">This Week Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                      No billing drivers match your search.
                    </td>
                  </tr>
                ) : (
                  filteredDrivers.map((d) => {
                    const sum = summaryMap.get(d.id);
                    return (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-slate-950">{d.fullName}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {d.slickDriverId} • {d.mobileNumber}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-700">
                          {d.subscription?.planName || 'Weekly'}
                        </td>
                        <td className="py-3.5 px-4 text-right text-sm font-extrabold text-emerald-700">
                          {sum
                            ? `₹${round2(sum.totalCollectedInr).toLocaleString('en-IN', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '₹0.00'}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-bold text-slate-900">
                          {sum
                            ? `${sum.weeksCompleted} ${sum.weeksCompleted === 1 ? 'week' : 'weeks'} completed`
                            : '0 weeks completed'}
                        </td>
                        <td className="py-3.5 px-4">
                          {sum?.currentWeekPaid ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 className="w-3 h-3" />
                              This week Paid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                              <Clock className="w-3 h-3" />
                              This week Not Paid
                              {sum && sum.currentWeekExpectedInr > 0
                                ? ` (₹${round2(sum.currentWeekExpectedInr).toLocaleString('en-IN')})`
                                : ''}
                            </span>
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
      )}
    </div>
  );
};
