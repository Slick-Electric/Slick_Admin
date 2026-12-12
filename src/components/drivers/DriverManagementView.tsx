import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BatteryCharging,
  Bike,
  Briefcase,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  Mail,
  MapPin,
  Pencil,
  PlugZap,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
  Wallet,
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
  ZoneOutAlertRecord,
  ZoneRecord,
} from '../../types';
import { api } from '../../services/api';
import { formatReadableDate } from '../../utils/billing';
import {
  ConfirmModal,
  EmptyState,
  Input,
  Select,
  StatusBadge,
  formatDate,
} from '../ui/Common';
import { DriverEditView } from './DriverEditView';
import { DriverOnboardingFlow } from './DriverOnboardingFlow';
import { ZoneMapPreview } from '../zones/ZoneMapPreview';

interface DriverManagementViewProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  zones?: ZoneRecord[];
  zoneAlerts?: ZoneOutAlertRecord[];
  onResolveZoneAlert?: (id: string) => Promise<void>;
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

const ReadField: React.FC<{ label: string; value: React.ReactNode }> = ({
  label,
  value,
}) => (
  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
    <span className="text-[11px] font-medium text-slate-400 block">{label}</span>
    <div className="text-xs font-semibold text-slate-900 mt-0.5 break-words">
      {value}
    </div>
  </div>
);

export const DriverManagementView: React.FC<DriverManagementViewProps> = ({
  drivers,
  vehicles,
  batteries,
  chargers,
  zones = [],
  zoneAlerts = [],
  onResolveZoneAlert,
  depositSettings,
  subscriptionPlans,
  initialOnboardingOpen = false,
  onConsumeOnboardingFlag,
  onRefresh,
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'onboarding' | 'detail' | 'edit'>(() => {
    if (initialOnboardingOpen) return 'onboarding';
    const saved = sessionStorage.getItem('slick_driver_view_mode');
    return saved === 'onboarding' ? 'onboarding' : 'list';
  });

  React.useEffect(() => {
    if (viewMode !== 'detail' && viewMode !== 'edit') {
      sessionStorage.setItem('slick_driver_view_mode', viewMode);
    }
  }, [viewMode]);

  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<
    'vehicle' | 'subscription' | 'deposit' | 'profile'
  >('vehicle');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectMode, setCollectMode] = useState<'cash' | 'online'>('cash');
  const [cashRef, setCashRef] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [onlineEmail, setOnlineEmail] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [syncingDeposit, setSyncingDeposit] = useState(false);
  const [depositMsg, setDepositMsg] = useState<string | null>(null);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [lastPaymentLinkId, setLastPaymentLinkId] = useState('');
  const [lastPaymentLinkDriverId, setLastPaymentLinkDriverId] = useState('');
  const [lastPaymentLinkUrl, setLastPaymentLinkUrl] = useState('');
  const [editingAsset, setEditingAsset] = useState<
    'vehicle' | 'battery' | 'charger' | null
  >(null);
  const [assetDraftId, setAssetDraftId] = useState('');
  const [assetBusy, setAssetBusy] = useState(false);
  const [mapConnecting, setMapConnecting] = useState(false);
  const [mapDraftUrl, setMapDraftUrl] = useState('');
  const [mapBusy, setMapBusy] = useState(false);
  const [editingZone, setEditingZone] = useState(false);
  const [zoneDraftIds, setZoneDraftIds] = useState<string[]>([]);
  const [zoneBusy, setZoneBusy] = useState(false);
  const [showZoneMap, setShowZoneMap] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    url: string;
    mime?: string;
  } | null>(null);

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
    setCollectOpen(false);
    setCollectMode('cash');
    setCashRef('');
    setCashNotes('');
    setOnlineEmail(selectedDriver?.email || '');
    setDepositMsg(null);
    setDepositError(null);
    setLastPaymentLinkId(selectedDriver?.razorpayPaymentLinkId || '');
    setLastPaymentLinkDriverId(selectedDriver?.id || '');
    setLastPaymentLinkUrl(selectedDriver?.razorpayPaymentLinkUrl || '');
    setEditingAsset(null);
    setAssetDraftId('');
    setMapConnecting(false);
    setMapDraftUrl(selectedDriver?.liveMapUrl || '');
    setEditingZone(false);
    setZoneDraftIds(
      selectedDriver?.assignedZones && selectedDriver.assignedZones.length > 0
        ? selectedDriver.assignedZones.map((z) => z.id)
        : selectedDriver?.assignedZone?.id
          ? [selectedDriver.assignedZone.id]
          : selectedDriver?.assignedZoneIds ||
            (selectedDriver?.assignedZoneId ? [selectedDriver.assignedZoneId] : [])
    );
    setShowZoneMap(false);
  }, [selectedDriver?.id, selectedDriver?.email, selectedDriver?.razorpayPaymentLinkId, selectedDriver?.razorpayPaymentLinkUrl, selectedDriver?.liveMapUrl, selectedDriver?.assignedZone?.id, selectedDriver?.assignedZoneId, selectedDriver?.assignedZoneIds]);

  const syncDepositFromRazorpay = React.useCallback(
    async (silent = false) => {
      if (!selectedDriver) return;
      if (!silent) {
        setSyncingDeposit(true);
        setDepositError(null);
      }
      try {
        const scopedPaymentLinkId =
          lastPaymentLinkDriverId === selectedDriver.id ? lastPaymentLinkId : '';
        const res = await api.syncRazorpayStatus({
          driverId: selectedDriver.id,
          paymentLinkId: scopedPaymentLinkId,
        });
        if (res.paid) {
          setDepositMsg(
            `Payment verified via Razorpay (${res.paymentId || 'Paid'})! Security Deposit marked Paid.`
          );
          setCollectOpen(false);
          await onRefresh();
        } else if (!silent) {
          setDepositMsg(
            `Current Razorpay status: ${res.status}. Customer has not completed payment yet.`
          );
          await onRefresh();
        }
      } catch (err) {
        if (!silent) {
          setDepositError(
            err instanceof Error
              ? err.message
              : 'Unable to check payment status'
          );
        }
      } finally {
        if (!silent) setSyncingDeposit(false);
      }
    },
    [selectedDriver, lastPaymentLinkId, lastPaymentLinkDriverId, onRefresh]
  );

  React.useEffect(() => {
    const depStatus = selectedDriver?.depositStatus || 'Pending';
    if (viewMode !== 'detail' || detailTab !== 'deposit' || !selectedDriver || depStatus !== 'Pending') {
      return;
    }
    void syncDepositFromRazorpay(true);
    const timer = setInterval(() => {
      void syncDepositFromRazorpay(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [viewMode, detailTab, selectedDriver?.id, selectedDriver?.depositStatus, syncDepositFromRazorpay]);

  const companies = useMemo(
    () =>
      Array.from(
        new Set(
          drivers
            .map((d) =>
              d.deliveryCompany === 'Other' ? d.otherCompanyName : d.deliveryCompany
            )
            .filter(Boolean)
        )
      ) as string[],
    [drivers]
  );

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (statusFilter !== 'ALL' && d.applicationStatus !== statusFilter) return false;
      const comp =
        d.deliveryCompany === 'Other' ? d.otherCompanyName : d.deliveryCompany;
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

  const docPreviewModal = previewDoc && (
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
  );

  if (viewMode === 'onboarding') {
    return (
      <DriverOnboardingFlow
        existingDrivers={drivers}
        depositSettings={depositSettings}
        subscriptionPlans={subscriptionPlans}
        onClose={() => setViewMode('list')}
        onSubmitted={async (created) => {
          await onRefresh();
          setSelectedDriverId(created.id);
          setViewMode('detail');
        }}
        onRefresh={onRefresh}
      />
    );
  }

  // ========================================================================
  // DEDICATED EDIT DRIVER PAGE
  // ========================================================================
  if (viewMode === 'edit' && selectedDriver) {
    return (
      <>
        <DriverEditView
          driver={selectedDriver}
          vehicles={vehicles}
          batteries={batteries}
          chargers={chargers}
          depositSettings={depositSettings}
          subscriptionPlans={subscriptionPlans}
          appStatuses={APP_STATUSES}
          docStatuses={DOC_STATUSES}
          docLabels={DOC_LABELS}
          onPreviewDoc={setPreviewDoc}
          onCancel={() => setViewMode('detail')}
          onSaved={async () => {
            await onRefresh();
            setSavedBanner('Driver details updated & synced.');
            setViewMode('detail');
          }}
          onRefresh={onRefresh}
        />
        {docPreviewModal}
      </>
    );
  }

  // ========================================================================
  // DRIVER READ-ONLY DETAIL PAGE
  // ========================================================================
  if (viewMode === 'detail' && selectedDriver) {
    const assignedVehicle = vehicles.find(
      (v) => v.id === selectedDriver.assignedVehicleId
    );
    const assignedBattery = batteries.find(
      (b) => b.id === selectedDriver.assignedBatteryId
    );
    const assignedCharger = chargers.find(
      (c) => c.id === selectedDriver.assignedChargerId
    );
    const depStatus = selectedDriver.depositStatus || 'Pending';
    const depAmt = Number(
      selectedDriver.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000
    );
    const sub = selectedDriver.subscription || null;
    const companyLabel =
      selectedDriver.deliveryCompany === 'Other'
        ? selectedDriver.otherCompanyName || '—'
        : selectedDriver.deliveryCompany || selectedDriver.currentlyWorking || '—';

    const tabs: Array<{
      key: 'vehicle' | 'subscription' | 'deposit' | 'profile';
      label: string;
      icon: React.ReactNode;
      dot?: boolean;
    }> = [
      { key: 'vehicle', label: 'Vehicle & Map', icon: <Bike className="w-4 h-4" /> },
      {
        key: 'subscription',
        label: 'Subscription',
        icon: <CreditCard className="w-4 h-4" />,
        dot: sub?.paymentStatus === 'Pending' || sub?.paymentStatus === 'Overdue',
      },
      {
        key: 'deposit',
        label: 'Security Deposit',
        icon: <Wallet className="w-4 h-4" />,
        dot: depStatus === 'Pending',
      },
      { key: 'profile', label: 'Profile & KYC', icon: <ShieldCheck className="w-4 h-4" /> },
    ];

    return (
      <div className="space-y-5">
        {/* TOP HEADER + BASIC DETAILS CARD */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => {
                  setSavedBanner(null);
                  setViewMode('list');
                }}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-950"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              <div className="w-12 h-12 rounded-2xl bg-[#ECFCCB] text-[#3F6212] font-extrabold text-base flex items-center justify-center shrink-0 overflow-hidden">
                {selectedDriver.profilePhotoUrl ? (
                  <img
                    src={selectedDriver.profilePhotoUrl}
                    alt={selectedDriver.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  selectedDriver.fullName.slice(0, 2).toUpperCase()
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-bold text-[#3F6212]">
                    {selectedDriver.slickDriverId}
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    ({selectedDriver.applicationId})
                  </span>
                  <StatusBadge status={selectedDriver.applicationStatus} />
                </div>
                <div className="flex items-center gap-3 flex-wrap mt-0.5">
                  <h2 className="text-xl font-bold text-slate-950">
                    {selectedDriver.fullName}
                  </h2>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#3F6212]" />
                    Synced{' '}
                    {formatDate(
                      selectedDriver.lastAppSyncAt || selectedDriver.updatedAt
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSavedBanner(null);
                  setViewMode('edit');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Driver
              </button>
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

          {/* Basic Details Strip (Read-Only) */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1 border-t border-slate-100">
            <ReadField
              label="Mobile Number"
              value={
                <span>
                  {selectedDriver.mobileNumber}{' '}
                  {selectedDriver.otpVerified && (
                    <span className="text-[#3F6212] ml-1">✓</span>
                  )}
                </span>
              }
            />
            <ReadField
              label="Registered Email"
              value={
                <span>
                  {selectedDriver.email || '—'}{' '}
                  {selectedDriver.emailVerified && (
                    <span className="text-[#3F6212] ml-1">✓</span>
                  )}
                </span>
              }
            />
            <ReadField
              label="City & Hub"
              value={
                selectedDriver.hubName
                  ? `${selectedDriver.hubName} (${selectedDriver.workingCity || selectedDriver.city || '—'})`
                  : selectedDriver.workingCity || selectedDriver.city || '—'
              }
            />
            <ReadField
              label="Delivery Company"
              value={`${companyLabel}${
                selectedDriver.jobRole ? ` • ${selectedDriver.jobRole}` : ''
              }`}
            />
          </div>
          {(() => {
            const driverZones =
              selectedDriver.assignedZones && selectedDriver.assignedZones.length > 0
                ? selectedDriver.assignedZones
                : selectedDriver.assignedZone
                  ? [selectedDriver.assignedZone]
                  : [];
            if (driverZones.length === 0) return null;
            const allPins = Array.from(
              new Set(driverZones.flatMap((z) => z.pincodes || []))
            );
            return (
              <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#3F6212]" />
                  <span className="font-semibold text-slate-600">
                    {driverZones.length > 1 ? 'Assigned Zones:' : 'Assigned Zone:'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {driverZones.map((z) => (
                      <span
                        key={z.id}
                        className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-900 font-bold text-[11px]"
                      >
                        {z.name}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {allPins.map((pin) => (
                      <span
                        key={pin}
                        className="px-2 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] font-mono font-bold text-[11px]"
                      >
                        {pin}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="text-[11px] text-slate-500">
                  {Array.from(
                    new Set(
                      driverZones
                        .map((z) => [z.city, z.state].filter(Boolean).join(', '))
                        .filter(Boolean)
                    )
                  ).join(' • ')}
                </span>
              </div>
            );
          })()}
        </div>

        {savedBanner && (
          <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] px-4 py-3 text-xs font-semibold text-[#3F6212] flex items-center justify-between">
            <span>{savedBanner}</span>
            <button
              type="button"
              onClick={() => setSavedBanner(null)}
              className="text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* SEGMENTED TABS BAR */}
        <div className="rounded-2xl bg-white border border-slate-200 p-1.5 flex flex-wrap gap-1.5 shadow-2xs">
          {tabs.map((t) => {
            const active = detailTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setDetailTab(t.key)}
                className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#C8F23A] text-slate-950'
                    : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.dot && (
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                )}
              </button>
            );
          })}
        </div>

        {/* ================================================================ */}
        {/* TAB 1: VEHICLE & MAP                                             */}
        {/* ================================================================ */}
        {detailTab === 'vehicle' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Assigned Vehicle Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Assigned Vehicle
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                      <Bike className="w-4 h-4" />
                    </div>
                  </div>
                  {editingAsset === 'vehicle' ? (
                    <div className="space-y-2 pt-1">
                      <Select
                        value={assetDraftId}
                        onChange={(e) => setAssetDraftId(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                          </option>
                        ))}
                      </Select>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            setAssetBusy(true);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedVehicleId: assetDraftId || undefined,
                                applicationStatus:
                                  assetDraftId &&
                                  selectedDriver.applicationStatus ===
                                    'Vehicle Assignment Pending'
                                    ? 'Active'
                                    : selectedDriver.applicationStatus,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned vehicle updated.');
                              await onRefresh();
                            } finally {
                              setAssetBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold hover:bg-[#bef024] disabled:opacity-50"
                        >
                          {assetBusy ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={() => setEditingAsset(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : assignedVehicle ? (
                    <>
                      <p className="text-base font-extrabold text-slate-950">
                        {assignedVehicle.slickVehicleId}
                      </p>
                      <p className="text-xs font-semibold text-slate-700">
                        {assignedVehicle.brand} {assignedVehicle.model}
                        {assignedVehicle.variant ? ` ${assignedVehicle.variant}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        Reg:{' '}
                        <span className="font-mono font-bold text-slate-800">
                          {assignedVehicle.registrationNumber}
                        </span>
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No vehicle assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'vehicle' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAssetDraftId(selectedDriver.assignedVehicleId || '');
                      setEditingAsset('vehicle');
                    }}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition-colors ${
                      assignedVehicle
                        ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                        : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                    }`}
                  >
                    {assignedVehicle ? 'Change Vehicle' : '+ Assign Vehicle'}
                  </button>
                )}
              </div>

              {/* Assigned Battery Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Assigned Battery (BMS)
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                      <BatteryCharging className="w-4 h-4" />
                    </div>
                  </div>
                  {editingAsset === 'battery' ? (
                    <div className="space-y-2 pt-1">
                      <Select
                        value={assetDraftId}
                        onChange={(e) => setAssetDraftId(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {batteries.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.slickBatteryId} — {b.serialNumber}{' '}
                            {b.bmsMacAddress ? `[${b.bmsMacAddress}]` : ''}
                          </option>
                        ))}
                      </Select>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            setAssetBusy(true);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedBatteryId: assetDraftId || undefined,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned battery updated.');
                              await onRefresh();
                            } finally {
                              setAssetBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold hover:bg-[#bef024] disabled:opacity-50"
                        >
                          {assetBusy ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={() => setEditingAsset(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : assignedBattery ? (
                    <>
                      <p className="text-base font-extrabold text-slate-950">
                        {assignedBattery.slickBatteryId}
                      </p>
                      <p className="text-xs font-mono font-bold text-[#3F6212]">
                        {assignedBattery.bmsMacAddress || 'No BLE MAC'}
                      </p>
                      <p className="text-xs text-slate-500">
                        SN: {assignedBattery.serialNumber}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No battery assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'battery' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAssetDraftId(selectedDriver.assignedBatteryId || '');
                      setEditingAsset('battery');
                    }}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition-colors ${
                      assignedBattery
                        ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                        : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                    }`}
                  >
                    {assignedBattery ? 'Change Battery' : '+ Assign Battery'}
                  </button>
                )}
              </div>

              {/* Assigned Charger Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Assigned Charger
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                      <PlugZap className="w-4 h-4" />
                    </div>
                  </div>
                  {editingAsset === 'charger' ? (
                    <div className="space-y-2 pt-1">
                      <Select
                        value={assetDraftId}
                        onChange={(e) => setAssetDraftId(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {chargers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.slickChargerId} — {c.serialNumber}
                          </option>
                        ))}
                      </Select>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            setAssetBusy(true);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedChargerId: assetDraftId || undefined,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned charger updated.');
                              await onRefresh();
                            } finally {
                              setAssetBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold hover:bg-[#bef024] disabled:opacity-50"
                        >
                          {assetBusy ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={() => setEditingAsset(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : assignedCharger ? (
                    <>
                      <p className="text-base font-extrabold text-slate-950">
                        {assignedCharger.slickChargerId}
                      </p>
                      <p className="text-xs font-semibold text-slate-700">
                        {assignedCharger.brand || 'Slick'}{' '}
                        {assignedCharger.model || 'Charger'}
                      </p>
                      <p className="text-xs text-slate-500">
                        SN: {assignedCharger.serialNumber}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No charger assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'charger' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAssetDraftId(selectedDriver.assignedChargerId || '');
                      setEditingAsset('charger');
                    }}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition-colors ${
                      assignedCharger
                        ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                        : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                    }`}
                  >
                    {assignedCharger ? 'Change Charger' : '+ Assign Charger'}
                  </button>
                )}
              </div>
            </div>

            {/* Assigned Operating Zones Card (Multi-Zone Support + Live Boundary Map) */}
            {(() => {
              const driverZones =
                selectedDriver.assignedZones && selectedDriver.assignedZones.length > 0
                  ? selectedDriver.assignedZones
                  : selectedDriver.assignedZone
                    ? [selectedDriver.assignedZone]
                    : [];
              const combinedAreas = driverZones.flatMap((z) => z.areas || []);
              const draftSelectedZones = zones.filter((z) => zoneDraftIds.includes(z.id));
              const draftAreas = draftSelectedZones.flatMap((z) => z.areas || []);

              return (
                <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#3F6212]" />
                        Assigned Operating Zones
                        {driverZones.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] text-[11px] font-bold">
                            {driverZones.length} {driverZones.length === 1 ? 'Zone' : 'Zones'}
                          </span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {driverZones.length > 0
                          ? driverZones
                              .map((z) => `${z.name} (${z.code} • PINs: ${z.pincodes.join(', ')})`)
                              .join('  |  ')
                          : 'Assign one or multiple PIN-code zones created in Zones so this driver sees them in Profile & Homepage.'}
                      </p>
                    </div>

                    {!editingZone && (
                      <div className="flex items-center gap-2 shrink-0">
                        {driverZones.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowZoneMap((prev) => !prev)}
                            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:border-slate-900 text-xs font-semibold text-slate-700"
                          >
                            {showZoneMap ? 'Hide Zone Map' : 'View Zone Map'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setZoneDraftIds(driverZones.map((z) => z.id));
                            setEditingZone(true);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                            driverZones.length > 0
                              ? 'border border-slate-200 bg-white hover:border-slate-900 text-slate-800'
                              : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                          }`}
                        >
                          {driverZones.length > 0 ? 'Manage Zones' : '+ Assign Zones'}
                        </button>
                      </div>
                    )}
                  </div>

                  {editingZone && (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-600">
                          Select one or multiple zones ({zoneDraftIds.length} selected)
                        </span>
                        <div className="flex items-center gap-2">
                          {zones.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setZoneDraftIds(zones.map((z) => z.id))}
                              className="text-[11px] font-semibold text-[#3F6212] hover:underline"
                            >
                              Select All
                            </button>
                          )}
                          {zoneDraftIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setZoneDraftIds([])}
                              className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                            >
                              Clear All
                            </button>
                          )}
                        </div>
                      </div>

                      {zones.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                          No zones created yet. Create zones first in the <strong>Zones</strong> menu.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {zones.map((z) => {
                            const checked = zoneDraftIds.includes(z.id);
                            return (
                              <button
                                key={z.id}
                                type="button"
                                onClick={() =>
                                  setZoneDraftIds((prev) =>
                                    prev.includes(z.id)
                                      ? prev.filter((id) => id !== z.id)
                                      : [...prev, z.id]
                                  )
                                }
                                className={`text-left rounded-xl border px-3 py-2.5 transition-all flex items-start gap-2.5 ${
                                  checked
                                    ? 'border-[#84CC16] bg-[#F7FEE7] ring-1 ring-[#C8F23A]'
                                    : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                              >
                                <span
                                  className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                    checked
                                      ? 'bg-[#C8F23A] border-[#65A30D] text-slate-950'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <CheckCircle2 className="w-3 h-3" />}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-slate-950 truncate">
                                      {z.name}
                                    </span>
                                    <span className="text-[10px] font-mono text-[#3F6212] shrink-0">
                                      {z.code}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                    PINs: {z.pincodes.join(', ')}
                                    {z.city ? ` • ${z.city}` : ''}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {draftAreas.length > 0 && (
                        <ZoneMapPreview areas={draftAreas} height={260} />
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={zoneBusy}
                          onClick={async () => {
                            setZoneBusy(true);
                            try {
                              await api.assignDriverZone(selectedDriver.id, {
                                zoneIds: zoneDraftIds,
                                mobileNumber: selectedDriver.mobileNumber,
                              });
                              setEditingZone(false);
                              setSavedBanner(
                                zoneDraftIds.length > 0
                                  ? `${zoneDraftIds.length} operating zone${zoneDraftIds.length === 1 ? '' : 's'} assigned & synced to Slick Driver app.`
                                  : 'All assigned zones cleared.'
                              );
                              await onRefresh();
                            } finally {
                              setZoneBusy(false);
                            }
                          }}
                          className="px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
                        >
                          {zoneBusy
                            ? 'Saving...'
                            : `Save ${zoneDraftIds.length === 0 ? 'Zones' : `${zoneDraftIds.length} Zone${zoneDraftIds.length === 1 ? '' : 's'}`}`}
                        </button>
                        <button
                          type="button"
                          disabled={zoneBusy}
                          onClick={() => setEditingZone(false)}
                          className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {!editingZone && showZoneMap && combinedAreas.length > 0 && (
                    <ZoneMapPreview areas={combinedAreas} height={280} />
                  )}

                  {(() => {
                    const cleanDrvPhone = selectedDriver.mobileNumber.replace(/\D/g, '').slice(-10);
                    const drvAlerts = zoneAlerts.filter(
                      (a) =>
                        a.driverId === selectedDriver.id ||
                        (cleanDrvPhone &&
                          a.driverPhone.replace(/\D/g, '').slice(-10) === cleanDrvPhone)
                    );
                    if (drvAlerts.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <p className="text-xs font-bold text-red-700">
                          Zone-Out Alerts ({drvAlerts.filter((a) => a.status === 'Active').length} Active)
                        </p>
                        {drvAlerts.slice(0, 5).map((a) => (
                          <div
                            key={a.id}
                            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                              a.status === 'Active'
                                ? 'border-red-200 bg-red-50'
                                : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div>
                              <p className="font-semibold text-slate-900">
                                {a.status === 'Active' ? 'Active Breach' : 'Resolved'} •{' '}
                                {new Date(a.triggeredAt).toLocaleString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </p>
                              <p className="text-[11px] text-slate-600">
                                {a.message} ({a.lat.toFixed(4)}, {a.lng.toFixed(4)})
                              </p>
                            </div>
                            {a.status === 'Active' && onResolveZoneAlert && (
                              <button
                                type="button"
                                onClick={() => void onResolveZoneAlert(a.id)}
                                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0"
                              >
                                Resolve
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {/* Live Driver Map (Read-Only + Compact Connect Map Action) */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#3F6212]" />
                  Live Driver Map &amp; GPS Tracking
                </h3>
                <div className="flex items-center gap-2.5 shrink-0">
                  {selectedDriver.liveMapUrl && !mapConnecting && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMapDraftUrl(selectedDriver.liveMapUrl || '');
                          setMapConnecting(true);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:border-slate-900"
                      >
                        Change Link
                      </button>
                      <a
                        href={selectedDriver.liveMapUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3F6212] hover:underline"
                      >
                        Open Map in New Tab
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </>
                  )}
                </div>
              </div>

              {mapConnecting ? (
                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <Input
                    value={mapDraftUrl}
                    onChange={(e) => setMapDraftUrl(e.target.value)}
                    placeholder="Paste Ajjas / live GPS map link (https://...)"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={mapBusy}
                      onClick={async () => {
                        setMapBusy(true);
                        try {
                          await api.updateDriver(selectedDriver.id, {
                            liveMapUrl: mapDraftUrl.trim(),
                          });
                          setMapConnecting(false);
                          setSavedBanner('Live GPS map link saved & synced.');
                          await onRefresh();
                        } finally {
                          setMapBusy(false);
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      {mapBusy ? 'Saving...' : 'Save Map'}
                    </button>
                    <button
                      type="button"
                      disabled={mapBusy}
                      onClick={() => setMapConnecting(false)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : selectedDriver.liveMapUrl ? (
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-80">
                  <iframe
                    src={selectedDriver.liveMapUrl}
                    title={`Live Map - ${selectedDriver.fullName}`}
                    className="w-full h-full border-0"
                    allowFullScreen
                  />
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    No live GPS tracking map connected yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMapDraftUrl('');
                      setMapConnecting(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold shrink-0"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Connect Map
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 2: SUBSCRIPTION                                              */}
        {/* ================================================================ */}
        {detailTab === 'subscription' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    Subscription Plan &amp; Billing
                  </h3>
                  <p className="text-xs text-slate-500">
                    Current active subscription cycle synced with Slick Driver app.
                  </p>
                </div>
              </div>
              {sub && <StatusBadge status={sub.paymentStatus} />}
            </div>

            {sub ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <ReadField
                  label="Subscription Plan"
                  value={
                    <>
                      <span>{sub.planName}</span>
                      <span className="block text-[11px] font-normal text-slate-500">
                        {sub.cycleScheduleLabel || sub.frequency}
                      </span>
                    </>
                  }
                />
                <ReadField
                  label="Cycle Period"
                  value={
                    <>
                      <span>
                        {formatReadableDate(sub.cycleStartDate)} →{' '}
                        {formatReadableDate(sub.cycleEndDate)}
                      </span>
                      <span className="block text-[11px] font-normal text-slate-500">
                        {sub.activeDays} / {sub.cycleTotalDays} day(s)
                        {sub.isProrated ? ' • Prorated' : ''}
                      </span>
                    </>
                  }
                />
                <ReadField
                  label="Cycle Amount"
                  value={
                    <>
                      <span className="text-sm font-extrabold text-slate-950">
                        ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
                      </span>
                      <span className="block text-[11px] font-normal text-slate-500">
                        Base ₹{sub.baseAmountInr}
                        {sub.gstEnabled ? ` + ${sub.gstPercent}% GST` : ''}
                        {sub.penaltyAmountInr > 0
                          ? ` + ₹${sub.penaltyAmountInr} fee`
                          : ''}
                      </span>
                    </>
                  }
                />
                <ReadField
                  label="Grace Period"
                  value={`${sub.gracePeriodHours || 0} hours`}
                />
                <ReadField
                  label="Penalty Rule"
                  value={
                    sub.penaltyValue && sub.penaltyValue > 0
                      ? sub.penaltyType === 'percentage'
                        ? `${sub.penaltyValue}% (${sub.penaltyFrequency === 'per_day' ? 'per day' : 'one-time'})`
                        : `₹${sub.penaltyValue} (${sub.penaltyFrequency === 'per_day' ? 'per day' : 'one-time'})`
                      : 'None'
                  }
                />
                <ReadField
                  label="Payment Status"
                  value={
                    <>
                      <span>
                        {sub.paymentStatus === 'Paid'
                          ? `${sub.paymentMethod || 'Paid'}${
                              sub.transactionRef ? ` (${sub.transactionRef})` : ''
                            }`
                          : sub.paymentStatus}
                      </span>
                      {sub.paidAt && (
                        <span className="block text-[11px] font-normal text-slate-500">
                          Paid {formatReadableDate(sub.paidAt.slice(0, 10))}
                        </span>
                      )}
                    </>
                  }
                />
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                No subscription plan assigned yet. Click{' '}
                <strong>Edit Driver</strong> to assign a plan.
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 3: SECURITY DEPOSIT (With Collect -> Cash / Online Email)    */}
        {/* ================================================================ */}
        {detailTab === 'deposit' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#ECFCCB] text-[#3F6212] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-950">
                      Security Deposit
                    </h3>
                    <StatusBadge status={depStatus} />
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {depStatus === 'Paid'
                      ? `Collected via ${selectedDriver.depositPaymentMethod || 'Razorpay'}${
                          selectedDriver.depositTransactionRef
                            ? ` • Ref: ${selectedDriver.depositTransactionRef}`
                            : ''
                        }`
                      : depStatus === 'Skipped'
                      ? 'Deposit skipped by admin.'
                      : 'Collect deposit in Cash or send an Online payment link to the customer email.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="text-right mr-1">
                  <span className="text-[11px] font-medium text-slate-400 block">
                    Deposit Amount
                  </span>
                  <span className="text-lg font-extrabold text-slate-950">
                    ₹{depAmt.toLocaleString('en-IN')}
                  </span>
                </div>
                {depStatus === 'Pending' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={depositBusy || syncingDeposit}
                      onClick={() => void syncDepositFromRazorpay(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-900 text-slate-800 text-xs font-bold transition-colors disabled:opacity-50"
                      title="Check Razorpay for completed payments"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingDeposit ? 'animate-spin' : ''}`} />
                      {syncingDeposit ? 'Checking...' : 'Check Status'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlineEmail(selectedDriver.email || '');
                        setDepositError(null);
                        setCollectOpen((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold transition-colors"
                    >
                      <Wallet className="w-4 h-4" />
                      Collect Deposit
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Payment Link Status / Messages */}
            {depositMsg && (
              <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] px-4 py-3 text-xs font-semibold text-[#3F6212] space-y-1.5">
                <p>{depositMsg}</p>
                {lastPaymentLinkUrl && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <a
                      href={lastPaymentLinkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-bold underline"
                    >
                      Open Payment Link
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      disabled={depositBusy || syncingDeposit}
                      onClick={() => void syncDepositFromRazorpay(false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 text-xs font-bold hover:border-slate-900 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingDeposit ? 'animate-spin' : ''}`} />
                      Check Payment Status
                    </button>
                  </div>
                )}
              </div>
            )}

            {depositError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                {depositError}
              </div>
            )}

            {/* Collect Deposit Panel: Cash or Online */}
            {collectOpen && depStatus === 'Pending' && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-950">
                      Choose Payment Type
                    </h4>
                    <p className="text-xs text-slate-500">
                      Collect ₹{depAmt.toLocaleString('en-IN')} in Cash or email a Razorpay payment link.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCollectMode('cash');
                        setDepositError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                        collectMode === 'cash'
                          ? 'bg-[#C8F23A] text-slate-950'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCollectMode('online');
                        setDepositError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                        collectMode === 'online'
                          ? 'bg-[#C8F23A] text-slate-950'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Online (Email Link)
                    </button>
                  </div>
                </div>

                {collectMode === 'cash' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Receipt / Reference (Optional)
                      </span>
                      <Input
                        value={cashRef}
                        onChange={(e) => setCashRef(e.target.value)}
                        placeholder="e.g. Receipt #104"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Notes (Optional)
                      </span>
                      <Input
                        value={cashNotes}
                        onChange={(e) => setCashNotes(e.target.value)}
                        placeholder="Collected at hub"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={depositBusy}
                      onClick={async () => {
                        setDepositBusy(true);
                        setDepositError(null);
                        try {
                          await api.updateDriverDeposit(selectedDriver.id, {
                            action: 'pay',
                            amountInr: depAmt,
                            paymentMethod: 'Cash',
                            transactionRef: cashRef.trim() || undefined,
                            notes: cashNotes.trim() || 'Cash collected at hub',
                          });
                          setCollectOpen(false);
                          setDepositMsg(
                            `Cash deposit ₹${depAmt.toLocaleString('en-IN')} collected and marked Paid.`
                          );
                          await onRefresh();
                        } catch (err) {
                          setDepositError(
                            err instanceof Error
                              ? err.message
                              : 'Failed to mark cash deposit paid'
                          );
                        } finally {
                          setDepositBusy(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {depositBusy
                        ? 'Recording...'
                        : `Confirm Cash ₹${depAmt.toLocaleString('en-IN')}`}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Customer Registered Email
                      </span>
                      <Input
                        type="email"
                        value={onlineEmail}
                        onChange={(e) => setOnlineEmail(e.target.value)}
                        placeholder="customer@email.com"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={depositBusy || !onlineEmail.trim()}
                      onClick={async () => {
                        setDepositBusy(true);
                        setDepositError(null);
                        setDepositMsg(null);
                        try {
                          const res = await api.sendDepositPaymentLink({
                            driverId: selectedDriver.id,
                            driverName: selectedDriver.fullName,
                            driverEmail: onlineEmail.trim(),
                            driverPhone: selectedDriver.mobileNumber,
                            amountInr: depAmt,
                          });
                          setLastPaymentLinkId(res.paymentLinkId);
                          setLastPaymentLinkDriverId(selectedDriver.id);
                          setLastPaymentLinkUrl(res.shortUrl);
                          setDepositMsg(
                            `Payment email sent to ${onlineEmail.trim()}! Customer can click the link in their email to pay ₹${depAmt.toLocaleString('en-IN')}.`
                          );
                          await onRefresh();
                        } catch (err) {
                          setDepositError(
                            err instanceof Error
                              ? err.message
                              : 'Failed to send Razorpay payment email'
                          );
                        } finally {
                          setDepositBusy(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {depositBusy ? 'Sending Email...' : 'Send Payment Email'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Deposit Summary Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <ReadField label="Status" value={depStatus} />
              <ReadField
                label="Amount"
                value={`₹${depAmt.toLocaleString('en-IN')}`}
              />
              <ReadField
                label="Payment Method"
                value={selectedDriver.depositPaymentMethod || '—'}
              />
              <ReadField
                label="Paid On"
                value={
                  selectedDriver.depositPaidAt
                    ? formatDate(selectedDriver.depositPaidAt)
                    : '—'
                }
              />
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 4: PROFILE & KYC                                             */}
        {/* ================================================================ */}
        {detailTab === 'profile' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Personal &amp; Address Information
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField
                    label="Mobile (+91)"
                    value={
                      <span>
                        {selectedDriver.mobileNumber}{' '}
                        {selectedDriver.otpVerified && (
                          <span className="text-[#3F6212] ml-1">✓ Verified</span>
                        )}
                      </span>
                    }
                  />
                  <ReadField
                    label="Email"
                    value={
                      <span>
                        {selectedDriver.email || '—'}{' '}
                        {selectedDriver.emailVerified && (
                          <span className="text-[#3F6212] ml-1">✓ Verified</span>
                        )}
                      </span>
                    }
                  />
                  <ReadField
                    label="Alternate Mobile"
                    value={selectedDriver.alternateMobile || '—'}
                  />
                  <ReadField
                    label="DOB / Gender"
                    value={`${formatDate(selectedDriver.dateOfBirth)} • ${
                      selectedDriver.gender || '—'
                    }`}
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Residential Address"
                      value={`${selectedDriver.residentialAddress || '—'} (${
                        selectedDriver.city || '—'
                      }, ${selectedDriver.state || '—'} ${
                        selectedDriver.pinCode || ''
                      })`}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Emergency Contact"
                      value={`${selectedDriver.emergencyContactName || '—'} (${
                        selectedDriver.emergencyContactNumber || '—'
                      })`}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Employment, Location &amp; Delivery Work
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField
                    label="Delivery Company"
                    value={companyLabel}
                  />
                  <ReadField
                    label="Partner ID / Role"
                    value={`${selectedDriver.employeePartnerId || '—'} • ${
                      selectedDriver.jobRole || '—'
                    }`}
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Working Hub"
                      value={`${selectedDriver.hubName || '—'} (${
                        selectedDriver.workingCity || '—'
                      }, ${selectedDriver.workingState || '—'})`}
                    />
                  </div>
                  <ReadField
                    label="Work Type / Shift"
                    value={`${selectedDriver.deliveryWorkType || '—'} • ${
                      selectedDriver.preferredShift || '—'
                    }`}
                  />
                  <ReadField
                    label="Driving Licence"
                    value={`${
                      selectedDriver.hasValidDl
                        ? selectedDriver.dlNumber || 'Valid DL'
                        : 'No Valid DL'
                    } • ${selectedDriver.currentVehicleType || '—'}`}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
                <h3 className="text-sm font-bold text-slate-950">
                  KYC &amp; Document Verification
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(DOC_LABELS) as DriverDocType[]).map((docKey) => {
                  const doc = selectedDriver.documents?.[docKey];
                  return (
                    <div
                      key={docKey}
                      className="rounded-xl bg-slate-50 p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-slate-950">
                            {DOC_LABELS[docKey]}
                          </p>
                          <StatusBadge
                            status={doc?.verificationStatus || 'Not Uploaded'}
                          />
                        </div>
                        <p className="text-xs text-slate-400 truncate mt-1">
                          {doc?.originalFilename || 'No file uploaded'}
                        </p>
                      </div>

                      {doc?.url && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: DOC_LABELS[docKey],
                                url: doc.url!,
                                mime: doc.mimeType,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:text-slate-950"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Preview
                          </button>
                          <a
                            href={`${doc.url}&download=1`}
                            download={doc.originalFilename}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:text-[#3F6212]"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {docPreviewModal}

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
                  const verifiedCount = docs.filter(
                    (x) => x.verificationStatus === 'Verified'
                  ).length;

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
                          {d.workingCity || d.city || '—'}{' '}
                          {d.hubName ? `• ${d.hubName}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {veh ? (
                          <div>
                            <div className="text-slate-950 font-medium">
                              {veh.registrationNumber}
                            </div>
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
                              setSavedBanner(null);
                              setViewMode('detail');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-slate-100"
                            title="View Driver Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDriverId(d.id);
                              setSavedBanner(null);
                              setViewMode('edit');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100"
                            title="Edit Driver"
                          >
                            <Pencil className="w-4 h-4" />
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
