import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BatteryCharging,
  Bike,
  Briefcase,
  Check,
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
  Unlink,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Battery,
  Charger,
  ComponentAssignment,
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
import {
  getAssignableBatteriesForDriver,
  getAssignableChargersForDriver,
  getAssignableVehiclesForDriver,
  resolveDriverAssignedAssets,
} from '../../utils/assignments';
import {
  ALL_KYC_DOC_TYPES,
  getKycApprovalProgress,
  isDocUploaded,
  isDriverKycApproved,
} from '../../utils/kyc';
import {
  calculateDriverSubscription,
  formatReadableDate,
  todayYmd,
} from '../../utils/billing';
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
import { PlanPreviewSelector } from './DriverSubscriptionSection';
import { ZoneMapPreview } from '../zones/ZoneMapPreview';

interface DriverManagementViewProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  assignments?: ComponentAssignment[];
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
  assignments = [],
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
  const [driverStageTab, setDriverStageTab] = useState<'onboarding' | 'billing'>('onboarding');
  const [convertTarget, setConvertTarget] = useState<Driver | null>(null);
  const [convertPlanId, setConvertPlanId] = useState<string>('');
  const [convertStartMode, setConvertStartMode] = useState<'today' | 'custom'>('today');
  const [convertCustomDate, setConvertCustomDate] = useState<string>(() => todayYmd());
  const [convertProration, setConvertProration] = useState<'prorated' | 'full_cycle'>('prorated');
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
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
  const [assetError, setAssetError] = useState<string | null>(null);
  const [kycBusyKey, setKycBusyKey] = useState<string | null>(null);
  const [kycActionError, setKycActionError] = useState<string | null>(null);
  const [rejectingDocKey, setRejectingDocKey] = useState<DriverDocType | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState('');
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
    setAssetError(null);
    setKycBusyKey(null);
    setKycActionError(null);
    setRejectingDocKey(null);
    setRejectReasonDraft('');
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

  const onboardingDrivers = useMemo(
    () => drivers.filter((d) => !d.subscription),
    [drivers]
  );
  const billingDrivers = useMemo(
    () => drivers.filter((d) => Boolean(d.subscription)),
    [drivers]
  );

  const openConvertToBilling = (d: Driver) => {
    const active = subscriptionPlans.filter((p) => p.isActive !== false);
    setConvertTarget(d);
    setConvertPlanId(active[0]?.id || subscriptionPlans[0]?.id || '');
    setConvertStartMode('today');
    setConvertCustomDate(todayYmd());
    setConvertProration('prorated');
    setConvertError(null);
  };

  const handleConfirmConvertToBilling = async () => {
    if (!convertTarget) return;
    const plan = subscriptionPlans.find((p) => p.id === convertPlanId);
    if (!plan) {
      setConvertError('Please select a subscription plan to start billing.');
      return;
    }
    setConverting(true);
    setConvertError(null);
    try {
      const builtSub = calculateDriverSubscription({
        plan,
        startDateMode: convertStartMode,
        startDate: convertStartMode === 'custom' ? convertCustomDate : todayYmd(),
        prorationMode: convertProration,
      });
      await api.assignDriverSubscription(convertTarget.id, {
        subscription: builtSub,
        mobileNumber: convertTarget.mobileNumber,
      });
      const convertedName = convertTarget.fullName;
      setConvertTarget(null);
      setDriverStageTab('billing');
      setSavedBanner(
        `${convertedName} converted to Billing Driver (${plan.name}). Billing cycle started from ${formatReadableDate(builtSub.cycleStartDate)}.`
      );
      await onRefresh();
    } catch (err) {
      setConvertError(
        err instanceof Error ? err.message : 'Failed to convert driver to billing.'
      );
    } finally {
      setConverting(false);
    }
  };

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseList =
      driverStageTab === 'onboarding' ? onboardingDrivers : billingDrivers;
    return baseList.filter((d) => {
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
  }, [driverStageTab, onboardingDrivers, billingDrivers, search, statusFilter, companyFilter]);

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
          drivers={drivers}
          vehicles={vehicles}
          batteries={batteries}
          chargers={chargers}
          assignments={assignments}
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
    const {
      vehicle: assignedVehicle,
      batteries: assignedBatteries,
      battery: assignedBattery,
      batteryLinkedViaVehicle,
      charger: assignedCharger,
      chargerLinkedViaVehicle,
    } = resolveDriverAssignedAssets(
      selectedDriver,
      vehicles,
      batteries,
      chargers,
      assignments
    );
    const assignableVehicles = getAssignableVehiclesForDriver(
      selectedDriver,
      drivers,
      vehicles
    );
    const assignableBatteries = getAssignableBatteriesForDriver(
      selectedDriver,
      drivers,
      batteries,
      assignments
    );
    const assignableChargers = getAssignableChargersForDriver(
      selectedDriver,
      drivers,
      chargers,
      assignments
    );

    const removeBatteryFromDriver = async (batteryId: string) => {
      setAssetBusy(true);
      setAssetError(null);
      try {
        if (selectedDriver.assignedVehicleId) {
          const activeVehBat = assignments.find(
            (a) =>
              a.componentType === 'battery' &&
              a.componentId === batteryId &&
              a.vehicleId === selectedDriver.assignedVehicleId &&
              a.assignmentStatus === 'Active'
          );
          if (activeVehBat) {
            await api.removeComponent({
              componentType: 'battery',
              componentId: batteryId,
              vehicleId: selectedDriver.assignedVehicleId,
            });
          }
        }
        if (selectedDriver.assignedBatteryId === batteryId || !selectedDriver.assignedBatteryId) {
          await api.updateDriver(selectedDriver.id, { assignedBatteryId: null });
        }
        setEditingAsset(null);
        setSavedBanner('Assigned battery removed.');
        await onRefresh();
      } catch (err) {
        setAssetError(err instanceof Error ? err.message : 'Failed to remove battery');
      } finally {
        setAssetBusy(false);
      }
    };

    const removeChargerFromDriver = async (chargerId: string) => {
      setAssetBusy(true);
      setAssetError(null);
      try {
        if (selectedDriver.assignedVehicleId) {
          const activeVehChg = assignments.find(
            (a) =>
              a.componentType === 'charger' &&
              a.componentId === chargerId &&
              a.vehicleId === selectedDriver.assignedVehicleId &&
              a.assignmentStatus === 'Active'
          );
          if (activeVehChg) {
            await api.removeComponent({
              componentType: 'charger',
              componentId: chargerId,
              vehicleId: selectedDriver.assignedVehicleId,
            });
          }
        }
        if (selectedDriver.assignedChargerId === chargerId || !selectedDriver.assignedChargerId) {
          await api.updateDriver(selectedDriver.id, { assignedChargerId: null });
        }
        setEditingAsset(null);
        setSavedBanner('Assigned charger removed.');
        await onRefresh();
      } catch (err) {
        setAssetError(err instanceof Error ? err.message : 'Failed to remove charger');
      } finally {
        setAssetBusy(false);
      }
    };

    const removeVehicleFromDriver = async () => {
      setAssetBusy(true);
      setAssetError(null);
      try {
        await api.updateDriver(selectedDriver.id, { assignedVehicleId: null });
        setEditingAsset(null);
        setSavedBanner('Assigned vehicle removed.');
        await onRefresh();
      } catch (err) {
        setAssetError(err instanceof Error ? err.message : 'Failed to remove vehicle');
      } finally {
        setAssetBusy(false);
      }
    };
    const depStatus = selectedDriver.depositStatus || 'Pending';
    const depAmt = Number(
      selectedDriver.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000
    );
    const sub = selectedDriver.subscription || null;
    const kycProgress = getKycApprovalProgress(selectedDriver);
    const kycApproved = kycProgress.allApproved;

    const handleUpdateKycDocs = async (
      busyKey: string,
      nextDocs: Driver['documents'],
      singleDocLabel?: string
    ) => {
      setKycBusyKey(busyKey);
      setKycActionError(null);
      try {
        const wasApproved = isDriverKycApproved(selectedDriver);
        const nextProgress = getKycApprovalProgress({
          ...selectedDriver,
          documents: nextDocs,
        });
        let nextAppStatus = selectedDriver.applicationStatus;
        if (nextProgress.allApproved) {
          nextAppStatus = selectedDriver.assignedVehicleId
            ? 'Active'
            : 'Vehicle Assignment Pending';
        } else if (
          selectedDriver.applicationStatus === 'Registration Completed' ||
          selectedDriver.applicationStatus === 'Vehicle Assignment Pending' ||
          selectedDriver.applicationStatus === 'Admin Approval Pending'
        ) {
          nextAppStatus = 'Documents Verification Pending';
        }

        await api.updateDriver(selectedDriver.id, {
          documents: nextDocs,
          applicationStatus: nextAppStatus,
        });

        let bannerMsg = singleDocLabel
          ? `${singleDocLabel} status updated.`
          : 'KYC documents updated.';

        if (!wasApproved && nextProgress.allApproved) {
          try {
            const emailRes = await api.sendKycApprovedEmails(selectedDriver.id, {
              driverName: selectedDriver.fullName,
              driverEmail: selectedDriver.email || '',
              driverPhone: selectedDriver.mobileNumber,
              slickDriverId: selectedDriver.slickDriverId,
              applicationId: selectedDriver.applicationId,
              depositStatus: depStatus,
              depositAmountInr: depAmt,
            });
            bannerMsg = `All required KYC documents approved! Status changed to "${nextAppStatus}". ${emailRes.message}`;
            if (emailRes.warnings && emailRes.warnings.length > 0) {
              setKycActionError(`Email notice: ${emailRes.warnings.join('; ')}`);
            }
          } catch (emailErr) {
            bannerMsg = `All required KYC documents approved! Status changed to "${nextAppStatus}".`;
            setKycActionError(
              emailErr instanceof Error
                ? `Documents approved, but failed to send email: ${emailErr.message}`
                : 'Documents approved, but failed to send email.'
            );
          }
        } else if (nextProgress.allApproved) {
          bannerMsg = `All required KYC documents approved! Status: "${nextAppStatus}".`;
        }

        setRejectingDocKey(null);
        setRejectReasonDraft('');
        setSavedBanner(bannerMsg);
        await onRefresh();
      } catch (err) {
        setKycActionError(
          err instanceof Error ? err.message : 'Failed to update document status'
        );
      } finally {
        setKycBusyKey(null);
      }
    };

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
      {
        key: 'profile',
        label: 'Profile & KYC',
        icon: <ShieldCheck className="w-4 h-4" />,
        dot: !kycApproved,
      },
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
            {!kycApproved && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900">
                    <p className="font-bold">
                      KYC Document Approval Required Before Fleet Assignment
                    </p>
                    <p className="text-amber-800 mt-0.5">
                      {kycProgress.verifiedCount} of {kycProgress.requiredCount} required KYC documents are verified. Approve all uploaded documents first to assign a vehicle, battery, or charger.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailTab('profile')}
                  className="px-3.5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-bold shrink-0"
                >
                  Review &amp; Approve KYC →
                </button>
              </div>
            )}
            {assetError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex items-center justify-between">
                <span>{assetError}</span>
                <button
                  type="button"
                  onClick={() => setAssetError(null)}
                  className="text-red-500 hover:text-red-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Assigned Vehicle Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        Assigned Vehicle
                      </span>
                      {assignedVehicle && <StatusBadge status={assignedVehicle.status} />}
                    </div>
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
                        {assignableVehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                          </option>
                        ))}
                      </Select>
                      {assignableVehicles.length === 0 && (
                        <p className="text-[11px] text-amber-700">
                          No unassigned vehicles available.
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            if (!assetDraftId) {
                              await removeVehicleFromDriver();
                              return;
                            }
                            setAssetBusy(true);
                            setAssetError(null);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedVehicleId: assetDraftId,
                                applicationStatus:
                                  selectedDriver.applicationStatus ===
                                    'Vehicle Assignment Pending'
                                    ? 'Active'
                                    : selectedDriver.applicationStatus,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned vehicle updated.');
                              await onRefresh();
                            } catch (err) {
                              setAssetError(
                                err instanceof Error ? err.message : 'Failed to update vehicle'
                              );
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
                    <div className="space-y-2">
                      <div>
                        <p className="text-base font-extrabold text-slate-950">
                          {assignedVehicle.slickVehicleId}
                        </p>
                        <p className="text-xs font-semibold text-slate-700">
                          {assignedVehicle.brand} {assignedVehicle.model}
                          {assignedVehicle.variant ? ` ${assignedVehicle.variant}` : ''}
                        </p>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-slate-50 p-3 text-[11px]">
                        <div>
                          <dt className="text-slate-400">Registration</dt>
                          <dd className="font-mono font-bold text-slate-900">
                            {assignedVehicle.registrationNumber}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Year / Colour</dt>
                          <dd className="font-medium text-slate-800">
                            {assignedVehicle.manufacturingYear}
                            {assignedVehicle.colour ? ` • ${assignedVehicle.colour}` : ''}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Chassis No.</dt>
                          <dd className="font-mono text-slate-700 truncate" title={assignedVehicle.chassisNumber}>
                            {assignedVehicle.chassisNumber || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Engine No.</dt>
                          <dd className="font-mono text-slate-700 truncate" title={assignedVehicle.engineNumber}>
                            {assignedVehicle.engineNumber || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Fuel / Odometer</dt>
                          <dd className="text-slate-800 font-medium">
                            {assignedVehicle.fuelType} •{' '}
                            {assignedVehicle.currentOdometerKm.toLocaleString('en-IN')} km
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">GPS / Insurance</dt>
                          <dd className="text-slate-800 font-medium">
                            {assignedVehicle.isGpsInstalled ? 'GPS On' : 'No GPS'} •{' '}
                            {assignedVehicle.hasInsurance ? 'Insured' : 'Uninsured'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No vehicle assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'vehicle' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={assetBusy || !kycApproved}
                      onClick={() => {
                        setAssetError(null);
                        setAssetDraftId(selectedDriver.assignedVehicleId || '');
                        setEditingAsset('vehicle');
                      }}
                      title={!kycApproved ? 'Approve all required KYC documents first' : undefined}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        assignedVehicle
                          ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                          : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                      }`}
                    >
                      {!kycApproved
                        ? 'Approve KYC to Assign'
                        : assignedVehicle
                          ? 'Change Vehicle'
                          : '+ Assign Vehicle'}
                    </button>
                    {assignedVehicle && (
                      <button
                        type="button"
                        disabled={assetBusy}
                        onClick={() => void removeVehicleFromDriver()}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 disabled:opacity-50"
                        title="Remove vehicle without assigning a new one"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Assigned Battery Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        {assignedBatteries.length > 1
                          ? `Assigned Batteries (${assignedBatteries.length})`
                          : 'Assigned Battery (BMS)'}
                      </span>
                      {assignedBattery && <StatusBadge status={assignedBattery.status} />}
                    </div>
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
                        {assignableBatteries.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.slickBatteryId} — {b.serialNumber}{' '}
                            {b.bmsMacAddress ? `[${b.bmsMacAddress}]` : ''}
                          </option>
                        ))}
                      </Select>
                      {assignableBatteries.length === 0 && (
                        <p className="text-[11px] text-amber-700">
                          No unassigned batteries available.
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            if (!assetDraftId) {
                              if (assignedBattery) {
                                await removeBatteryFromDriver(assignedBattery.id);
                              } else {
                                setEditingAsset(null);
                              }
                              return;
                            }
                            setAssetBusy(true);
                            setAssetError(null);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedBatteryId: assetDraftId,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned battery updated.');
                              await onRefresh();
                            } catch (err) {
                              setAssetError(
                                err instanceof Error ? err.message : 'Failed to update battery'
                              );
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
                  ) : assignedBatteries.length > 0 ? (
                    <div className="space-y-2.5">
                      {assignedBatteries.map((bat) => (
                        <div
                          key={bat.id}
                          className="rounded-xl bg-slate-50 p-3 space-y-2 border border-slate-100"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-extrabold text-slate-950">
                                {bat.slickBatteryId}
                              </p>
                              <p className="text-xs font-semibold text-slate-700">
                                {bat.brand} {bat.model}
                              </p>
                            </div>
                            {assignedBatteries.length > 1 && (
                              <button
                                type="button"
                                disabled={assetBusy}
                                onClick={() => void removeBatteryFromDriver(bat.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 text-[11px] font-bold hover:bg-red-100 disabled:opacity-50"
                              >
                                <Unlink className="w-3 h-3" />
                                Remove
                              </button>
                            )}
                          </div>
                          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                            <div>
                              <dt className="text-slate-400">Serial Number</dt>
                              <dd className="font-mono font-semibold text-slate-800">
                                {bat.serialNumber}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-400">BLE MAC (BMS)</dt>
                              <dd className="font-mono font-bold text-[#3F6212] truncate" title={bat.bmsMacAddress}>
                                {bat.bmsMacAddress || 'No BLE MAC'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-400">Voltage / Capacity</dt>
                              <dd className="text-slate-800 font-medium">
                                {bat.voltage || '—'} / {bat.capacityAh ? `${bat.capacityAh} Ah` : '—'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-400">Chemistry</dt>
                              <dd className="text-slate-800 font-medium">
                                {bat.chemistry || '—'}
                              </dd>
                            </div>
                          </dl>
                          {batteryLinkedViaVehicle && bat.id === assignedBattery?.id && (
                            <p className="text-[10px] font-semibold text-[#3F6212]">
                              Linked via assigned vehicle ({assignedVehicle?.slickVehicleId})
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No battery assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'battery' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={assetBusy || !kycApproved}
                      onClick={() => {
                        setAssetError(null);
                        setAssetDraftId(
                          selectedDriver.assignedBatteryId || assignedBattery?.id || ''
                        );
                        setEditingAsset('battery');
                      }}
                      title={!kycApproved ? 'Approve all required KYC documents first' : undefined}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        assignedBattery
                          ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                          : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                      }`}
                    >
                      {!kycApproved
                        ? 'Approve KYC to Assign'
                        : assignedBattery
                          ? 'Change Battery'
                          : '+ Assign Battery'}
                    </button>
                    {assignedBattery && (
                      <button
                        type="button"
                        disabled={assetBusy}
                        onClick={() => void removeBatteryFromDriver(assignedBattery.id)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 disabled:opacity-50"
                        title="Remove battery without assigning a new one"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Assigned Charger Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        Assigned Charger
                      </span>
                      {assignedCharger && <StatusBadge status={assignedCharger.status} />}
                    </div>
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
                        {assignableChargers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.slickChargerId} — {c.serialNumber}
                          </option>
                        ))}
                      </Select>
                      {assignableChargers.length === 0 && (
                        <p className="text-[11px] text-amber-700">
                          No unassigned chargers available.
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={assetBusy}
                          onClick={async () => {
                            if (!assetDraftId) {
                              if (assignedCharger) {
                                await removeChargerFromDriver(assignedCharger.id);
                              } else {
                                setEditingAsset(null);
                              }
                              return;
                            }
                            setAssetBusy(true);
                            setAssetError(null);
                            try {
                              await api.updateDriver(selectedDriver.id, {
                                assignedChargerId: assetDraftId,
                              });
                              setEditingAsset(null);
                              setSavedBanner('Assigned charger updated.');
                              await onRefresh();
                            } catch (err) {
                              setAssetError(
                                err instanceof Error ? err.message : 'Failed to update charger'
                              );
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
                    <div className="space-y-2">
                      <div>
                        <p className="text-base font-extrabold text-slate-950">
                          {assignedCharger.slickChargerId}
                        </p>
                        <p className="text-xs font-semibold text-slate-700">
                          {assignedCharger.brand || 'Slick'}{' '}
                          {assignedCharger.model || 'Charger'}
                        </p>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-slate-50 p-3 text-[11px]">
                        <div>
                          <dt className="text-slate-400">Serial Number</dt>
                          <dd className="font-mono font-semibold text-slate-800">
                            {assignedCharger.serialNumber}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Wattage</dt>
                          <dd className="text-slate-800 font-medium">
                            {assignedCharger.wattage || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Output Voltage</dt>
                          <dd className="text-slate-800 font-medium">
                            {assignedCharger.outputVoltage || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Output Current</dt>
                          <dd className="text-slate-800 font-medium">
                            {assignedCharger.outputCurrent || '—'}
                          </dd>
                        </div>
                      </dl>
                      {chargerLinkedViaVehicle && (
                        <p className="text-[10px] font-semibold text-[#3F6212]">
                          Linked via assigned vehicle ({assignedVehicle?.slickVehicleId})
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-slate-400 pt-1">
                      No charger assigned yet.
                    </p>
                  )}
                </div>

                {editingAsset !== 'charger' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={assetBusy || !kycApproved}
                      onClick={() => {
                        setAssetError(null);
                        setAssetDraftId(
                          selectedDriver.assignedChargerId || assignedCharger?.id || ''
                        );
                        setEditingAsset('charger');
                      }}
                      title={!kycApproved ? 'Approve all required KYC documents first' : undefined}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        assignedCharger
                          ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-900'
                          : 'bg-[#C8F23A] hover:bg-[#bef024] text-slate-950'
                      }`}
                    >
                      {!kycApproved
                        ? 'Approve KYC to Assign'
                        : assignedCharger
                          ? 'Change Charger'
                          : '+ Assign Charger'}
                    </button>
                    {assignedCharger && (
                      <button
                        type="button"
                        disabled={assetBusy}
                        onClick={() => void removeChargerFromDriver(assignedCharger.id)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 disabled:opacity-50"
                        title="Remove charger without assigning a new one"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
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
              <div className="rounded-xl bg-slate-50 px-4 py-6 text-center space-y-3">
                <p className="text-xs text-slate-600">
                  This driver is still in <strong>Onboarding</strong> — no billing has started yet.
                  Approve their KYC documents, then click below to convert them to a Billing Driver.
                </p>
                <button
                  type="button"
                  onClick={() => openConvertToBilling(selectedDriver)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-extrabold"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  Make Billing Driver
                </button>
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
              {/* Step 1: Personal & Address Information */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Personal &amp; Address Information
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField label="Full Name" value={selectedDriver.fullName || '—'} />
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
                    label="Date of Birth"
                    value={selectedDriver.dateOfBirth ? formatDate(selectedDriver.dateOfBirth) : '—'}
                  />
                  <ReadField
                    label="Gender"
                    value={selectedDriver.gender || '—'}
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Residential Address"
                      value={selectedDriver.residentialAddress || '—'}
                    />
                  </div>
                  <ReadField label="PIN Code" value={selectedDriver.pinCode || '—'} />
                  <ReadField
                    label="City / State"
                    value={`${selectedDriver.city || '—'}, ${selectedDriver.state || '—'}`}
                  />
                  <ReadField
                    label="Emergency Contact Name"
                    value={selectedDriver.emergencyContactName || '—'}
                  />
                  <ReadField
                    label="Emergency Contact Number"
                    value={selectedDriver.emergencyContactNumber || '—'}
                  />
                </div>
              </div>

              {/* Step 2: Employment Information */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Employment Information
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField
                    label="Currently Working"
                    value={selectedDriver.currentlyWorking || '—'}
                  />
                  <ReadField
                    label="Delivery Company"
                    value={
                      selectedDriver.deliveryCompany === 'Other'
                        ? `Other (${selectedDriver.otherCompanyName || '—'})`
                        : selectedDriver.deliveryCompany || '—'
                    }
                  />
                  <ReadField
                    label="Employee / Partner ID"
                    value={selectedDriver.employeePartnerId || '—'}
                  />
                  <ReadField
                    label="Employment Type"
                    value={selectedDriver.employmentType || '—'}
                  />
                  <ReadField
                    label="Job Role"
                    value={selectedDriver.jobRole || '—'}
                  />
                  <ReadField
                    label="Working Since"
                    value={selectedDriver.workingSince || '—'}
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Total Delivery Experience"
                      value={selectedDriver.totalDeliveryExperience || '—'}
                    />
                  </div>
                </div>
              </div>

              {/* Step 3: Working Location Details */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Working Location Details
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField
                    label="Working PIN Code"
                    value={selectedDriver.workingPinCode || '—'}
                  />
                  <ReadField
                    label="Working City / State"
                    value={`${selectedDriver.workingCity || '—'}, ${selectedDriver.workingState || '—'}`}
                  />
                  <ReadField
                    label="Company / Delivery Hub Name"
                    value={selectedDriver.hubName || '—'}
                  />
                  <ReadField
                    label="Hub / Branch ID"
                    value={selectedDriver.hubBranchId || '—'}
                  />
                  <ReadField
                    label="Hub Contact Number"
                    value={selectedDriver.hubContactNumber || '—'}
                  />
                  <ReadField
                    label="Working Area / Locality"
                    value={selectedDriver.workingAreaLocality || '—'}
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Hub Address"
                      value={selectedDriver.hubAddress || '—'}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Preferred Delivery Area"
                      value={selectedDriver.preferredDeliveryArea || '—'}
                    />
                  </div>
                </div>
              </div>

              {/* Step 4 & 5: Delivery Work & Driving Details */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <Bike className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    Delivery Work &amp; Driving Details
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <ReadField
                    label="Delivery Work Type"
                    value={selectedDriver.deliveryWorkType || '—'}
                  />
                  <ReadField
                    label="Preferred Working Shift"
                    value={selectedDriver.preferredShift || '—'}
                  />
                  <ReadField
                    label="Avg Daily Riding Distance"
                    value={
                      selectedDriver.avgDailyDistanceKm !== '' &&
                      selectedDriver.avgDailyDistanceKm !== undefined
                        ? `${selectedDriver.avgDailyDistanceKm} km/day`
                        : '—'
                    }
                  />
                  <ReadField
                    label="Avg Working Hours / Days"
                    value={`${
                      selectedDriver.avgWorkingHours !== '' &&
                      selectedDriver.avgWorkingHours !== undefined
                        ? `${selectedDriver.avgWorkingHours} hrs/day`
                        : '—'
                    } • ${
                      selectedDriver.workingDaysPerWeek !== '' &&
                      selectedDriver.workingDaysPerWeek !== undefined
                        ? `${selectedDriver.workingDaysPerWeek} days/wk`
                        : '—'
                    }`}
                  />
                  <ReadField
                    label="Driving Experience"
                    value={selectedDriver.drivingExperience || '—'}
                  />
                  <ReadField
                    label="Current Vehicle Type"
                    value={selectedDriver.currentVehicleType || '—'}
                  />
                  <ReadField
                    label="Valid Driving Licence"
                    value={
                      selectedDriver.hasValidDl
                        ? `Yes • ${selectedDriver.dlNumber || 'Number not entered'}`
                        : 'No Valid DL'
                    }
                  />
                  <ReadField
                    label="Licence Expiry Date"
                    value={
                      selectedDriver.hasValidDl && selectedDriver.dlExpiryDate
                        ? formatDate(selectedDriver.dlExpiryDate)
                        : '—'
                    }
                  />
                  <div className="sm:col-span-2">
                    <ReadField
                      label="Terms & Privacy Consent"
                      value={`Terms: ${selectedDriver.acceptedTerms ? 'Accepted ✓' : 'Pending'} • Privacy: ${
                        selectedDriver.acceptedPrivacy ? 'Accepted ✓' : 'Pending'
                      }`}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    KYC &amp; Document Verification
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      kycApproved
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {kycApproved
                      ? 'All Required Documents Approved ✓'
                      : `${kycProgress.verifiedCount} / ${kycProgress.requiredCount} Required Verified`}
                  </span>
                </div>

                {ALL_KYC_DOC_TYPES.some((k) => {
                  const d = selectedDriver.documents?.[k];
                  return isDocUploaded(d) && d?.verificationStatus !== 'Verified';
                }) && (
                  <button
                    type="button"
                    disabled={kycBusyKey !== null}
                    onClick={() => {
                      const nextDocs = { ...selectedDriver.documents };
                      for (const k of ALL_KYC_DOC_TYPES) {
                        const d = nextDocs[k];
                        if (isDocUploaded(d)) {
                          nextDocs[k] = {
                            ...d,
                            verificationStatus: 'Verified',
                            rejectionReason: undefined,
                          };
                        }
                      }
                      void handleUpdateKycDocs('all', nextDocs);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50 shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {kycBusyKey === 'all' ? 'Approving...' : 'Approve All Uploaded'}
                  </button>
                )}
              </div>

              {kycActionError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
                  {kycActionError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(DOC_LABELS) as DriverDocType[]).map((docKey) => {
                  const doc = selectedDriver.documents?.[docKey];
                  const uploaded = isDocUploaded(doc);
                  const isRequired = kycProgress.requiredKeys.includes(docKey);
                  const isVerified = doc?.verificationStatus === 'Verified';
                  const isRejected = doc?.verificationStatus === 'Rejected';
                  const isRejectingThis = rejectingDocKey === docKey;
                  const busyThis = kycBusyKey === docKey || kycBusyKey === 'all';

                  return (
                    <div
                      key={docKey}
                      className="rounded-xl border border-slate-200/70 bg-slate-50 p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-slate-950">
                              {DOC_LABELS[docKey]}
                            </p>
                            {isRequired && (
                              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                Required
                              </span>
                            )}
                            <StatusBadge
                              status={doc?.verificationStatus || 'Not Uploaded'}
                            />
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-1">
                            {doc?.originalFilename || 'No file uploaded'}
                          </p>
                          {isRejected && doc?.rejectionReason && (
                            <p className="text-[11px] font-semibold text-red-600 mt-1">
                              Rejected reason: {doc.rejectionReason}
                            </p>
                          )}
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
                              title="Download document"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        )}
                      </div>

                      {uploaded && (
                        <div className="pt-2 border-t border-slate-200/80 space-y-2">
                          {isRejectingThis ? (
                            <div className="flex flex-col sm:flex-row gap-2">
                              <Input
                                value={rejectReasonDraft}
                                onChange={(e) => setRejectReasonDraft(e.target.value)}
                                placeholder="Reason for rejection (optional)"
                                className="text-xs"
                              />
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busyThis}
                                  onClick={() => {
                                    const nextDocs = {
                                      ...selectedDriver.documents,
                                      [docKey]: {
                                        ...doc,
                                        verificationStatus: 'Rejected' as DocumentVerificationStatus,
                                        rejectionReason: rejectReasonDraft.trim() || undefined,
                                      },
                                    };
                                    void handleUpdateKycDocs(
                                      docKey,
                                      nextDocs,
                                      DOC_LABELS[docKey]
                                    );
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
                                >
                                  {busyThis ? 'Saving...' : 'Confirm Reject'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyThis}
                                  onClick={() => {
                                    setRejectingDocKey(null);
                                    setRejectReasonDraft('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 flex-wrap">
                              {!isVerified && (
                                <button
                                  type="button"
                                  disabled={busyThis}
                                  onClick={() => {
                                    const nextDocs = {
                                      ...selectedDriver.documents,
                                      [docKey]: {
                                        ...doc,
                                        verificationStatus: 'Verified' as DocumentVerificationStatus,
                                        rejectionReason: undefined,
                                      },
                                    };
                                    void handleUpdateKycDocs(
                                      docKey,
                                      nextDocs,
                                      DOC_LABELS[docKey]
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  {busyThis ? 'Approving...' : 'Approve'}
                                </button>
                              )}
                              {!isRejected && (
                                <button
                                  type="button"
                                  disabled={busyThis}
                                  onClick={() => {
                                    setRejectingDocKey(docKey);
                                    setRejectReasonDraft(doc?.rejectionReason || '');
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-50"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                              )}
                            </div>
                          )}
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

      {/* Separate Tabs: Onboarding Drivers (No Billing) vs Billing Drivers */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setDriverStageTab('onboarding')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold border transition-colors ${
            driverStageTab === 'onboarding'
              ? 'bg-[#C8F23A] border-[#C8F23A] text-slate-950'
              : 'bg-white border-slate-200 text-slate-600 hover:border-slate-900 hover:text-slate-950'
          }`}
        >
          <UserPlus className="w-4 h-4" />
          Onboarding Drivers
          <span className="px-2 py-0.5 rounded-full bg-slate-950/10 text-[11px] font-bold">
            {onboardingDrivers.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setDriverStageTab('billing')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold border transition-colors ${
            driverStageTab === 'billing'
              ? 'bg-[#C8F23A] border-[#C8F23A] text-slate-950'
              : 'bg-white border-slate-200 text-slate-600 hover:border-slate-900 hover:text-slate-950'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          Billing Drivers
          <span className="px-2 py-0.5 rounded-full bg-slate-950/10 text-[11px] font-bold">
            {billingDrivers.length}
          </span>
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
          title={
            driverStageTab === 'onboarding'
              ? 'No onboarding drivers pending conversion'
              : 'No billing drivers yet'
          }
          description={
            driverStageTab === 'onboarding'
              ? 'New drivers created through Onboarding appear here with no billing started until you approve documents and convert them.'
              : 'Approve a driver in Onboarding Drivers and click "Make Billing Driver" to start their billing.'
          }
          actionLabel={
            driverStageTab === 'onboarding' ? '+ New Driver Onboarding' : 'View Onboarding Drivers'
          }
          onAction={() =>
            driverStageTab === 'onboarding'
              ? setViewMode('onboarding')
              : setDriverStageTab('onboarding')
          }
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
                  const {
                    vehicle: veh,
                    battery: bat,
                    charger: chg,
                  } = resolveDriverAssignedAssets(
                    d,
                    vehicles,
                    batteries,
                    chargers,
                    assignments
                  );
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
                        {veh || bat || chg ? (
                          <div className="space-y-0.5">
                            {veh && (
                              <div className="text-slate-950 font-medium">
                                {veh.registrationNumber}{' '}
                                <span className="text-[11px] text-slate-400 font-mono">
                                  ({veh.slickVehicleId})
                                </span>
                              </div>
                            )}
                            {bat && (
                              <div className="text-[11px] font-mono text-[#3F6212]">
                                {bat.slickBatteryId}
                                {bat.bmsMacAddress ? ` • ${bat.bmsMacAddress}` : ''}
                              </div>
                            )}
                            {chg && (
                              <div className="text-[11px] font-mono text-slate-500">
                                {chg.slickChargerId}
                              </div>
                            )}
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
                        <div className="flex items-center justify-end gap-1.5">
                          {!d.subscription && (
                            <button
                              type="button"
                              onClick={() => openConvertToBilling(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-[11px] font-extrabold whitespace-nowrap"
                              title="Assign plan and start billing"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Make Billing Driver
                            </button>
                          )}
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

      {convertTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          onClick={() => !converting && setConvertTarget(null)}
        >
          <div
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-950">
                  Make Billing Driver
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {convertTarget.fullName} ({convertTarget.slickDriverId}) •{' '}
                  {convertTarget.mobileNumber}
                </p>
              </div>
              <button
                type="button"
                disabled={converting}
                onClick={() => setConvertTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const prog = getKycApprovalProgress(convertTarget);
              return !isDriverKycApproved(convertTarget) ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    KYC Documents: <strong>{prog.verifiedCount} / {prog.requiredCount} Verified</strong>.
                    You can still convert now or approve documents first in Edit Driver.
                  </span>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  All KYC documents approved ({prog.verifiedCount} / {prog.requiredCount} Verified). Ready to start billing!
                </div>
              );
            })()}

            <PlanPreviewSelector
              plans={subscriptionPlans}
              selectedPlanId={convertPlanId}
              onSelectPlanId={setConvertPlanId}
              startDateMode={convertStartMode}
              onStartDateModeChange={setConvertStartMode}
              customStartDate={convertCustomDate}
              onCustomStartDateChange={setConvertCustomDate}
              prorationMode={convertProration}
              onProrationModeChange={setConvertProration}
            />

            {convertError && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {convertError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={converting}
                onClick={() => setConvertTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={converting || !convertPlanId}
                onClick={() => void handleConfirmConvertToBilling()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-extrabold disabled:opacity-50"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {converting ? 'Starting Billing...' : 'Convert & Start Billing'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
