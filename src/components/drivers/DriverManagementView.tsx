import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  Mail,
  MapPin,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  Battery,
  Charger,
  DepositSettings,
  DocumentVerificationStatus,
  Driver,
  DriverApplicationStatus,
  DriverDocType,
  SubscriptionPlan,
  Vehicle,
} from '../../types';
import { api } from '../../services/api';
import {
  ConfirmModal,
  EmptyState,
  FieldLabel,
  Input,
  Select,
  StatusBadge,
  formatDate,
} from '../ui/Common';
import { DriverOnboardingFlow } from './DriverOnboardingFlow';
import { DriverSubscriptionSection } from './DriverSubscriptionSection';

interface DriverManagementViewProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  depositSettings: DepositSettings;
  subscriptionPlans: SubscriptionPlan[];
  initialOnboardingOpen?: boolean;
  onConsumeOnboardingFlag?: () => void;
  onRefresh: () => Promise<void>;
}

const APP_STATUSES: DriverApplicationStatus[] = [
  'Registration Completed',
  'Documents Verification Pending',
  'Admin Approval Pending',
  'Vehicle Assignment Pending',
  'Active',
  'Rejected',
];

const DOC_STATUSES: DocumentVerificationStatus[] = [
  'Not Uploaded',
  'Uploaded',
  'Under Verification',
  'Verified',
  'Rejected',
];

const DOC_LABELS: Record<DriverDocType, string> = {
  aadhaar_card: 'Aadhaar Card',
  pan_card: 'PAN Card',
  address_proof: 'Address Proof',
  driving_licence: 'Driving Licence',
  profile_selfie: 'Profile Selfie',
  delivery_company_id: 'Delivery Company ID Card',
};

export const DriverManagementView: React.FC<DriverManagementViewProps> = ({
  drivers,
  vehicles,
  batteries,
  chargers,
  depositSettings,
  subscriptionPlans,
  initialOnboardingOpen = false,
  onConsumeOnboardingFlag,
  onRefresh,
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'onboarding' | 'detail'>(() => {
    if (initialOnboardingOpen) return 'onboarding';
    const saved = sessionStorage.getItem('slick_driver_view_mode');
    return saved === 'onboarding' ? 'onboarding' : 'list';
  });

  React.useEffect(() => {
    if (viewMode !== 'detail') {
      sessionStorage.setItem('slick_driver_view_mode', viewMode);
    }
  }, [viewMode]);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [depositActionMsg, setDepositActionMsg] = useState<string | null>(null);
  const [driverEmailInput, setDriverEmailInput] = useState('');
  const [showEmailPrompt, setShowEmailPrompt] = useState(false);
  const [mapUrlInput, setMapUrlInput] = useState('');
  const [savingMapUrl, setSavingMapUrl] = useState(false);
  const [mapSaveMsg, setMapSaveMsg] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mime?: string } | null>(
    null
  );

  React.useEffect(() => {
    if (initialOnboardingOpen) {
      setViewMode('onboarding');
      onConsumeOnboardingFlag?.();
    }
  }, [initialOnboardingOpen, onConsumeOnboardingFlag]);

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.id === selectedDriverId) || null,
    [drivers, selectedDriverId]
  );

  React.useEffect(() => {
    setMapUrlInput(selectedDriver?.liveMapUrl || '');
    setMapSaveMsg(null);
  }, [selectedDriver?.id, selectedDriver?.liveMapUrl]);

  const companies = useMemo(
    () =>
      Array.from(
        new Set(
          drivers
            .map((d) => (d.deliveryCompany === 'Other' ? d.otherCompanyName : d.deliveryCompany))
            .filter(Boolean)
        )
      ) as string[],
    [drivers]
  );

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (statusFilter !== 'ALL' && d.applicationStatus !== statusFilter) return false;
      const comp = d.deliveryCompany === 'Other' ? d.otherCompanyName : d.deliveryCompany;
      if (companyFilter !== 'ALL' && comp !== companyFilter) return false;
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.slickDriverId.toLowerCase().includes(q) ||
        d.applicationId.toLowerCase().includes(q) ||
        d.mobileNumber.toLowerCase().includes(q) ||
        (d.workingCity || d.city || '').toLowerCase().includes(q)
      );
    });
  }, [drivers, search, statusFilter, companyFilter]);

  const handleUpdateDriverStatus = async (driver: Driver, applicationStatus: DriverApplicationStatus) => {
    setBusy(true);
    try {
      await api.updateDriver(driver.id, { applicationStatus });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDocStatus = async (
    driver: Driver,
    docType: DriverDocType,
    verificationStatus: DocumentVerificationStatus
  ) => {
    setBusy(true);
    try {
      const updatedDocs = {
        ...driver.documents,
        [docType]: {
          ...driver.documents[docType],
          verificationStatus,
        },
      };
      await api.updateDriver(driver.id, { documents: updatedDocs });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAssignFleetToDriver = async (
    driver: Driver,
    vehicleId: string,
    batteryId: string,
    chargerId: string
  ) => {
    setBusy(true);
    try {
      await api.updateDriver(driver.id, {
        assignedVehicleId: vehicleId || undefined,
        assignedBatteryId: batteryId || undefined,
        assignedChargerId: chargerId || undefined,
        applicationStatus:
          vehicleId && driver.applicationStatus === 'Vehicle Assignment Pending'
            ? 'Active'
            : driver.applicationStatus,
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDriver(deleteTarget.id);
      setDeleteTarget(null);
      if (selectedDriverId === deleteTarget.id) {
        setSelectedDriverId(null);
        setViewMode('list');
      }
      await onRefresh();
    } finally {
      setDeleting(false);
    }
  };

  if (viewMode === 'onboarding') {
    return (
      <DriverOnboardingFlow
        depositSettings={depositSettings}
        subscriptionPlans={subscriptionPlans}
        onClose={() => setViewMode('list')}
        onSubmitted={async (created) => {
          await onRefresh();
          setSelectedDriverId(created.id);
        }}
        onRefresh={onRefresh}
      />
    );
  }

  // ========================================================================
  // DRIVER DETAIL & JBD SMART BMS APP SYNC PAGE
  // ========================================================================
  if (viewMode === 'detail' && selectedDriver) {
    const assignedVehicle = vehicles.find((v) => v.id === selectedDriver.assignedVehicleId);
    const assignedBattery = batteries.find((b) => b.id === selectedDriver.assignedBatteryId);
    const assignedCharger = chargers.find((c) => c.id === selectedDriver.assignedChargerId);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-950"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold text-[#3F6212]">
                  {selectedDriver.slickDriverId}
                </span>
                <span className="text-xs font-mono text-slate-500">
                  ({selectedDriver.applicationId})
                </span>
                <StatusBadge status={selectedDriver.applicationStatus} />
              </div>
              <h2 className="text-xl font-bold text-slate-950 mt-0.5">{selectedDriver.fullName}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Select
              value={selectedDriver.applicationStatus}
              disabled={busy}
              onChange={(e) =>
                void handleUpdateDriverStatus(
                  selectedDriver,
                  e.target.value as DriverApplicationStatus
                )
              }
              className="w-auto min-w-[220px]"
            >
              {APP_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setDeleteTarget(selectedDriver)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>

        {/* JBD Smart BMS App Sync Card */}
        <div className="rounded-2xl border border-[#BEF264] bg-[#F7FEE7] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#C8F23A] text-slate-950 flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-950">
                  Slick Electric (JBD Smart BMS) App Sync &amp; Fleet Assignment
                </h3>
                <p className="text-xs text-slate-500">
                  Assigning a bike &amp; JBD battery updates the rider&apos;s Profile &amp; BMS target MAC in the mobile app.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3F6212]">
              <CheckCircle2 className="w-4 h-4" />
              Synced {formatDate(selectedDriver.lastAppSyncAt || selectedDriver.updatedAt)}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            {/* Deposit Payment Gate before Vehicle Assignment */}
            {(() => {
              const depStatus = selectedDriver.depositStatus || 'Pending';
              const depAmt = Number(
                selectedDriver.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000
              );
              const blockedByDeposit =
                depositSettings.requireBeforeAssignment && depStatus === 'Pending';

              return (
                <>
                  <div className="md:col-span-3 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <StatusBadge status={depStatus} />
                        <div className="text-xs">
                          <span className="font-bold text-slate-950">
                            Security Deposit: ₹{depAmt.toLocaleString('en-IN')}
                          </span>
                          <span className="text-slate-500 ml-2">
                            {blockedByDeposit
                              ? 'Send Razorpay link to activate driver & assign vehicle, or skip.'
                              : depStatus === 'Paid'
                              ? `Paid via ${selectedDriver.depositPaymentMethod || 'Razorpay'}${
                                  selectedDriver.depositTransactionRef
                                    ? ` (${selectedDriver.depositTransactionRef})`
                                    : ''
                                }`
                              : 'Deposit skipped — vehicle assignment unlocked.'}
                          </span>
                        </div>
                      </div>
                      {depStatus === 'Pending' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const email = (selectedDriver.email || driverEmailInput || '').trim();
                              if (!email) {
                                setShowEmailPrompt(true);
                                return;
                              }
                              setBusy(true);
                              setDepositActionMsg(null);
                              try {
                                const res = await api.sendDepositPaymentLink({
                                  driverId: selectedDriver.id,
                                  driverName: selectedDriver.fullName,
                                  driverEmail: email,
                                  driverPhone: selectedDriver.mobileNumber,
                                  amountInr: depAmt,
                                });
                                setShowEmailPrompt(false);
                                setDepositActionMsg(`${res.message} — Link: ${res.shortUrl}`);
                                await onRefresh();
                              } catch (err) {
                                setDepositActionMsg(
                                  err instanceof Error ? err.message : 'Failed to send deposit email'
                                );
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Activate &amp; Email Pay Link (₹{depAmt.toLocaleString('en-IN')})
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setDepositActionMsg(null);
                              try {
                                const res = await api.syncRazorpayStatus({
                                  driverId: selectedDriver.id,
                                  paymentLinkId: selectedDriver.razorpayPaymentLinkId || '',
                                });
                                setDepositActionMsg(
                                  res.paid
                                    ? 'Payment verified via Razorpay! Deposit marked Paid.'
                                    : `Razorpay payment status: ${res.status}`
                                );
                                await onRefresh();
                              } catch (err) {
                                setDepositActionMsg(
                                  err instanceof Error ? err.message : 'Unable to check Razorpay status'
                                );
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:border-slate-900"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Check Payment
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await api.updateDriverDeposit(selectedDriver.id, {
                                  action: 'pay',
                                  amountInr: depAmt,
                                  paymentMethod: 'UPI',
                                });
                                await onRefresh();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold"
                          >
                            Mark Paid
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await api.updateDriverDeposit(selectedDriver.id, {
                                  action: 'skip',
                                  amountInr: depAmt,
                                });
                                await onRefresh();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold hover:border-slate-900"
                          >
                            Skip Deposit
                          </button>
                        </div>
                      )}
                    </div>

                    {showEmailPrompt && !selectedDriver.email && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
                        <Input
                          type="email"
                          value={driverEmailInput}
                          onChange={(e) => setDriverEmailInput(e.target.value)}
                          placeholder="Enter driver email to send Razorpay payment link"
                        />
                        <button
                          type="button"
                          disabled={busy || !driverEmailInput.trim()}
                          onClick={async () => {
                            setBusy(true);
                            setDepositActionMsg(null);
                            try {
                              const res = await api.sendDepositPaymentLink({
                                driverId: selectedDriver.id,
                                driverName: selectedDriver.fullName,
                                driverEmail: driverEmailInput.trim(),
                                driverPhone: selectedDriver.mobileNumber,
                                amountInr: depAmt,
                              });
                              setShowEmailPrompt(false);
                              setDepositActionMsg(`${res.message} — Link: ${res.shortUrl}`);
                              await onRefresh();
                            } catch (err) {
                              setDepositActionMsg(
                                err instanceof Error ? err.message : 'Failed to send deposit email'
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="shrink-0 px-4 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-50"
                        >
                          Send Email Link
                        </button>
                      </div>
                    )}

                    {depositActionMsg && (
                      <p className="text-xs font-medium text-[#3F6212] bg-[#F7FEE7] border border-[#BEF264] rounded-lg px-3 py-2 break-all">
                        {depositActionMsg}
                      </p>
                    )}
                  </div>

                  <div>
                    <FieldLabel
                      label="Assigned Vehicle"
                      hint={blockedByDeposit ? 'Pay or skip deposit first' : undefined}
                    />
                    <Select
                      value={selectedDriver.assignedVehicleId || ''}
                      disabled={busy || blockedByDeposit}
                      onChange={(e) =>
                        void handleAssignFleetToDriver(
                          selectedDriver,
                          e.target.value,
                          selectedDriver.assignedBatteryId || '',
                          selectedDriver.assignedChargerId || ''
                        )
                      }
                    >
                      <option value="">Unassigned</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                        </option>
                      ))}
                    </Select>
                  </div>
                </>
              );
            })()}
            <div>
              <FieldLabel label="Assigned Battery (JBD BMS)" />
              <Select
                value={selectedDriver.assignedBatteryId || ''}
                disabled={busy}
                onChange={(e) =>
                  void handleAssignFleetToDriver(
                    selectedDriver,
                    selectedDriver.assignedVehicleId || '',
                    e.target.value,
                    selectedDriver.assignedChargerId || ''
                  )
                }
              >
                <option value="">Unassigned</option>
                {batteries.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.slickBatteryId} — {b.serialNumber}{' '}
                    {b.bmsMacAddress ? `[${b.bmsMacAddress}]` : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel label="Assigned Charger" />
              <Select
                value={selectedDriver.assignedChargerId || ''}
                disabled={busy}
                onChange={(e) =>
                  void handleAssignFleetToDriver(
                    selectedDriver,
                    selectedDriver.assignedVehicleId || '',
                    selectedDriver.assignedBatteryId || '',
                    e.target.value
                  )
                }
              >
                <option value="">Unassigned</option>
                {chargers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.slickChargerId} — {c.serialNumber}
                  </option>
                ))}
              </Select>
            </div>

            <DriverSubscriptionSection
              driver={selectedDriver}
              plans={subscriptionPlans}
              onRefresh={onRefresh}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-400">App Owner / Mobile</span>
              <p className="text-slate-950 font-semibold mt-0.5">
                {selectedDriver.fullName} • {selectedDriver.mobileNumber}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-400">Synced Vehicle Plate</span>
              <p className="text-slate-950 font-semibold mt-0.5">
                {assignedVehicle
                  ? `${assignedVehicle.brand} ${assignedVehicle.model} (${assignedVehicle.registrationNumber})`
                  : 'None assigned'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-400">Synced JBD BMS MAC</span>
              <p className="text-[#3F6212] font-mono font-semibold mt-0.5">
                {assignedBattery?.bmsMacAddress || assignedBattery?.serialNumber || 'None paired'}
              </p>
              {assignedCharger && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Charger: {assignedCharger.slickChargerId}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Live Driver Map Link & Embedded Live Map */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#3F6212]" />
                Live Driver Map &amp; GPS Tracking Link
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Paste this driver&apos;s Ajjas / live GPS map link. It renders here and syncs directly to their Slick Driver app upon login.
              </p>
            </div>
            {selectedDriver.liveMapUrl && (
              <a
                href={selectedDriver.liveMapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3F6212] hover:underline shrink-0"
              >
                Open Map in New Tab
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <Input
              value={mapUrlInput}
              onChange={(e) => {
                setMapUrlInput(e.target.value);
                setMapSaveMsg(null);
              }}
              placeholder="https://community.ajjas.com/tlshared/?tkn=..."
            />
            <button
              type="button"
              disabled={savingMapUrl}
              onClick={async () => {
                setSavingMapUrl(true);
                setMapSaveMsg(null);
                try {
                  await api.updateDriver(selectedDriver.id, {
                    liveMapUrl: mapUrlInput.trim(),
                  });
                  await onRefresh();
                  setMapSaveMsg('Live map link saved & synced to Slick Driver app.');
                } catch (err) {
                  setMapSaveMsg(
                    err instanceof Error ? err.message : 'Failed to save map link'
                  );
                } finally {
                  setSavingMapUrl(false);
                }
              }}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingMapUrl ? 'Saving...' : 'Save Map Link'}
            </button>
          </div>

          {mapSaveMsg && (
            <p className="text-xs font-semibold text-[#3F6212] bg-[#F7FEE7] border border-[#BEF264] rounded-lg px-3 py-2">
              {mapSaveMsg}
            </p>
          )}

          {selectedDriver.liveMapUrl ? (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-80">
              <iframe
                src={selectedDriver.liveMapUrl}
                title={`Live Map - ${selectedDriver.fullName}`}
                className="w-full h-full border-0"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
              No live map link assigned yet. Paste an Ajjas tracking URL above and click Save Map Link.
            </div>
          )}
        </div>

        {/* Driver Onboarding Profile Details */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950">Personal &amp; Address Information</h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-slate-400">Mobile (+91)</dt>
              <dd className="text-slate-950 font-semibold">
                {selectedDriver.mobileNumber}{' '}
                {selectedDriver.otpVerified && (
                  <span className="text-[#3F6212] ml-1">✓ OTP Verified</span>
                )}
              </dd>
              <dt className="text-slate-400">Email</dt>
              <dd className="text-slate-950 font-semibold">
                {selectedDriver.email || '—'}{' '}
                {selectedDriver.emailVerified && (
                  <span className="text-[#3F6212] ml-1">✓ Verified</span>
                )}
              </dd>
              <dt className="text-slate-400">Alternate Mobile</dt>
              <dd className="text-slate-700">{selectedDriver.alternateMobile || '—'}</dd>
              <dt className="text-slate-400">DOB / Gender</dt>
              <dd className="text-slate-700">
                {formatDate(selectedDriver.dateOfBirth)} • {selectedDriver.gender || '—'}
              </dd>
              <dt className="text-slate-400">Residential Address</dt>
              <dd className="text-slate-700">
                {selectedDriver.residentialAddress || '—'} ({selectedDriver.city || '—'},{' '}
                {selectedDriver.state || '—'} {selectedDriver.pinCode || ''})
              </dd>
              <dt className="text-slate-400">Emergency Contact</dt>
              <dd className="text-slate-700">
                {selectedDriver.emergencyContactName || '—'} (
                {selectedDriver.emergencyContactNumber || '—'})
              </dd>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950">
              Employment, Location &amp; Delivery Work
            </h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-slate-400">Delivery Company</dt>
              <dd className="text-slate-950 font-semibold">
                {selectedDriver.deliveryCompany === 'Other'
                  ? selectedDriver.otherCompanyName
                  : selectedDriver.deliveryCompany || selectedDriver.currentlyWorking || '—'}
              </dd>
              <dt className="text-slate-400">Partner ID / Role</dt>
              <dd className="text-slate-700">
                {selectedDriver.employeePartnerId || '—'} • {selectedDriver.jobRole || '—'}
              </dd>
              <dt className="text-slate-400">Working Hub</dt>
              <dd className="text-slate-700">
                {selectedDriver.hubName || '—'} ({selectedDriver.workingCity || '—'},{' '}
                {selectedDriver.workingState || '—'})
              </dd>
              <dt className="text-slate-400">Work Type / Shift</dt>
              <dd className="text-slate-700">
                {selectedDriver.deliveryWorkType || '—'} • {selectedDriver.preferredShift || '—'}
              </dd>
              <dt className="text-slate-400">Driving Licence</dt>
              <dd className="text-slate-700">
                {selectedDriver.hasValidDl ? selectedDriver.dlNumber || 'Valid DL' : 'No Valid DL'} •{' '}
                {selectedDriver.currentVehicleType || '—'}
              </dd>
            </dl>
          </div>
        </div>

        {/* KYC Documents Verification Console */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
            <h3 className="text-base font-bold text-slate-950">KYC &amp; Document Verification</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(Object.keys(DOC_LABELS) as DriverDocType[]).map((docKey) => {
              const doc = selectedDriver.documents?.[docKey];
              return (
                <div
                  key={docKey}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-950">{DOC_LABELS[docKey]}</p>
                      <p className="text-xs text-slate-400">
                        {doc?.originalFilename || 'No file uploaded'}
                      </p>
                    </div>
                    <StatusBadge status={doc?.verificationStatus || 'Not Uploaded'} />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <div className="flex items-center gap-1.5">
                      {doc?.url && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: DOC_LABELS[docKey],
                                url: doc.url!,
                                mime: doc.mimeType,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:text-slate-950"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Preview
                          </button>
                          <a
                            href={`${doc.url}&download=1`}
                            download={doc.originalFilename}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:text-[#3F6212]"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </>
                      )}
                    </div>

                    <Select
                      value={doc?.verificationStatus || 'Not Uploaded'}
                      disabled={busy}
                      onChange={(e) =>
                        void handleUpdateDocStatus(
                          selectedDriver,
                          docKey,
                          e.target.value as DocumentVerificationStatus
                        )
                      }
                      className="w-auto text-xs py-1.5"
                    >
                      {DOC_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {previewDoc && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
            onClick={() => setPreviewDoc(null)}
          >
            <div
              className="max-w-3xl w-full rounded-2xl bg-white border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                <p className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#3F6212]" />
                  {previewDoc.title}
                </p>
                <button
                  onClick={() => setPreviewDoc(null)}
                  className="p-1 text-slate-500 hover:text-slate-950"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 bg-black flex items-center justify-center max-h-[75vh]">
                {previewDoc.mime?.startsWith('image/') ? (
                  <img
                    src={previewDoc.url}
                    alt={previewDoc.title}
                    className="max-h-[68vh] object-contain rounded-lg"
                  />
                ) : (
                  <iframe
                    src={previewDoc.url}
                    title={previewDoc.title}
                    className="w-full h-[65vh] rounded-lg bg-white"
                  />
                )}
              </div>
            </div>
          </div>
        )}

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Driver"
          description={`Are you sure you want to delete driver ${deleteTarget?.fullName} (${deleteTarget?.slickDriverId})?`}
          loading={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    );
  }

  // ========================================================================
  // DRIVER LISTING CONSOLE
  // ========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Driver Management</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Onboard delivery partners, verify KYC documents, assign vehicles/batteries, and sync live with the JBD Smart BMS app.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setViewMode('onboarding')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold transition-colors shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          New Driver Onboarding
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl border border-slate-200 bg-white shadow-2xs p-4">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search driver name, ID, application ID, mobile, city..."
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Application Statuses</option>
          {APP_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
          <option value="ALL">All Delivery Companies</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>

      {filteredDrivers.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title="No drivers registered"
          description="Launch the 7-step mobile-first New Driver Onboarding flow to register a delivery partner and sync them with the JBD Smart BMS app."
          actionLabel="+ New Driver Onboarding"
          onAction={() => setViewMode('onboarding')}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Driver &amp; App ID</th>
                  <th className="py-3.5 px-4 font-semibold">Full Name &amp; Mobile</th>
                  <th className="py-3.5 px-4 font-semibold">Company &amp; Hub</th>
                  <th className="py-3.5 px-4 font-semibold">Assigned Vehicle / BMS</th>
                  <th className="py-3.5 px-4 font-semibold">KYC Verified</th>
                  <th className="py-3.5 px-4 font-semibold">Deposit</th>
                  <th className="py-3.5 px-4 font-semibold">Subscription</th>
                  <th className="py-3.5 px-4 font-semibold">Application Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDrivers.map((d) => {
                  const veh = vehicles.find((v) => v.id === d.assignedVehicleId);
                  const bat = batteries.find((b) => b.id === d.assignedBatteryId);
                  const docs = Object.values(d.documents || {});
                  const verifiedCount = docs.filter((x) => x.verificationStatus === 'Verified').length;

                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-[#3F6212]">
                          {d.slickDriverId}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {d.applicationId}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-950">{d.fullName}</div>
                        <div className="text-slate-500">{d.mobileNumber}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-700 font-medium">
                          {d.deliveryCompany === 'Other'
                            ? d.otherCompanyName
                            : d.deliveryCompany || d.currentlyWorking || '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {d.workingCity || d.city || '—'} {d.hubName ? `• ${d.hubName}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {veh ? (
                          <div>
                            <div className="text-slate-950 font-medium">{veh.registrationNumber}</div>
                            <div className="text-[11px] font-mono text-[#3F6212]">
                              {bat?.bmsMacAddress || bat?.slickBatteryId || 'No BMS'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 inline-flex items-center gap-1">
                            <Link2 className="w-3 h-3" /> Unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">
                        {verifiedCount} / {docs.length || 6} Verified
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={d.depositStatus || 'Pending'} />
                      </td>
                      <td className="py-3.5 px-4">
                        {d.subscription ? (
                          <div className="space-y-1">
                            <div className="font-semibold text-slate-900">
                              {d.subscription.planName}
                            </div>
                            <StatusBadge status={d.subscription.paymentStatus} />
                          </div>
                        ) : (
                          <span className="text-slate-400">No Plan</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={d.applicationStatus} />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDriverId(d.id);
                              setViewMode('detail');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-slate-100"
                            title="View / Verify / Assign"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(d)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-100"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Driver"
        description={`Are you sure you want to delete driver ${deleteTarget?.fullName} (${deleteTarget?.slickDriverId})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
