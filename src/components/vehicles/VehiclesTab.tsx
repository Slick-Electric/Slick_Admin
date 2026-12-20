import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bike,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  AssetStatus,
  Battery,
  Charger,
  ComponentAssignment,
  Driver,
  Vehicle,
} from '../../types';
import { api } from '../../services/api';
import { getVehicleAssignmentInfo } from '../../utils/assignments';
import { AssetAssignmentBanner } from './AssetAssignmentBanner';
import {
  ASSET_STATUSES,
  ConfirmModal,
  EmptyState,
  FieldLabel,
  Input,
  Select,
  StatusBadge,
  Textarea,
  formatDate,
} from '../ui/Common';
import {
  MediaGallery,
  SlotDropzone,
  StagedMediaItem,
  uploadStagedItems,
} from '../ui/MediaUploader';
import { ComponentAssignmentPanel } from './AssignmentPanel';

interface VehiclesTabProps {
  navSeq?: number;
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  assignments: ComponentAssignment[];
  drivers?: Driver[];
  onRefresh: () => Promise<void>;
}

type Mode = 'list' | 'create' | 'edit' | 'detail';

const MANDATORY_PHOTO_SLOTS = [
  { key: 'front', label: 'Front Photograph' },
  { key: 'rear', label: 'Rear Photograph' },
  { key: 'left', label: 'Left Side Photograph' },
  { key: 'right', label: 'Right Side Photograph' },
  { key: 'odometer', label: 'Odometer Photograph' },
] as const;

export const VehiclesTab: React.FC<VehiclesTabProps> = ({
  navSeq = 0,
  vehicles,
  batteries,
  chargers,
  assignments,
  drivers = [],
  onRefresh,
}) => {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = sessionStorage.getItem('slick_vehicles_tab_mode');
    return saved === 'create' ? 'create' : 'list';
  });
  const lastNavSeqRef = React.useRef(navSeq);
  React.useEffect(() => {
    if (navSeq !== lastNavSeqRef.current) {
      lastNavSeqRef.current = navSeq;
      setMode('list');
    }
  }, [navSeq]);
  React.useEffect(() => {
    if (mode === 'list' || mode === 'create') {
      sessionStorage.setItem('slick_vehicles_tab_mode', mode);
    }
  }, [mode]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [gpsFilter, setGpsFilter] = useState<string>('ALL');
  const [insFilter, setInsFilter] = useState<string>('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [regNo, setRegNo] = useState('');
  const [chassisNo, setChassisNo] = useState('');
  const [engineNo, setEngineNo] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [variant, setVariant] = useState('');
  const [mfgYear, setMfgYear] = useState('2025');
  const [colour, setColour] = useState('');
  const [fuelType, setFuelType] = useState('Battery');
  const [engineCc, setEngineCc] = useState('');
  const [vehicleStatus, setVehicleStatus] = useState<AssetStatus>('Available');

  // GPS
  const [isGpsInstalled, setIsGpsInstalled] = useState(false);
  const [gpsBrand, setGpsBrand] = useState('');
  const [gpsImei, setGpsImei] = useState('');
  const [gpsSim, setGpsSim] = useState('');
  const [gpsDate, setGpsDate] = useState('');

  // Insurance
  const [hasInsurance, setHasInsurance] = useState(false);
  const [insProvider, setInsProvider] = useState('');
  const [insPolicyNo, setInsPolicyNo] = useState('');
  const [insType, setInsType] = useState('Comprehensive');
  const [insStart, setInsStart] = useState('');
  const [insExpiry, setInsExpiry] = useState('');
  const [insDocItems, setInsDocItems] = useState<StagedMediaItem[]>([]);

  // Additional expandable info
  const [additionalExpanded, setAdditionalExpanded] = useState(true);
  const [purchaseDate, setPurchaseDate] = useState('');
  const [odometerKm, setOdometerKm] = useState('');
  const [lastServiceDate, setLastServiceDate] = useState('');
  const [pucNumber, setPucNumber] = useState('');
  const [pucExpiry, setPucExpiry] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  // Media slots
  const [stagedMedia, setStagedMedia] = useState<Record<string, StagedMediaItem[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ label: string; pct: number } | null>(null);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedId) || null,
    [vehicles, selectedId]
  );

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter((v) => {
      const { effectiveStatus, assignedDriver } = getVehicleAssignmentInfo(v, drivers);
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;
      if (gpsFilter === 'YES' && !v.isGpsInstalled) return false;
      if (gpsFilter === 'NO' && v.isGpsInstalled) return false;
      if (insFilter === 'YES' && !v.hasInsurance) return false;
      if (insFilter === 'NO' && v.hasInsurance) return false;
      if (!q) return true;
      return (
        v.slickVehicleId.toLowerCase().includes(q) ||
        v.registrationNumber.toLowerCase().includes(q) ||
        v.brand.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.chassisNumber.toLowerCase().includes(q) ||
        v.engineNumber.toLowerCase().includes(q) ||
        (assignedDriver?.fullName || '').toLowerCase().includes(q) ||
        (assignedDriver?.slickDriverId || '').toLowerCase().includes(q)
      );
    });
  }, [vehicles, drivers, search, statusFilter, gpsFilter, insFilter]);

  const resetForm = () => {
    setRegNo('');
    setChassisNo('');
    setEngineNo('');
    setBrand('');
    setModel('');
    setVariant('');
    setMfgYear(String(new Date().getFullYear()));
    setColour('');
    setFuelType('Battery');
    setEngineCc('');
    setVehicleStatus('Available');
    setIsGpsInstalled(false);
    setGpsBrand('');
    setGpsImei('');
    setGpsSim('');
    setGpsDate('');
    setHasInsurance(false);
    setInsProvider('');
    setInsPolicyNo('');
    setInsType('Comprehensive');
    setInsStart('');
    setInsExpiry('');
    setInsDocItems([]);
    setAdditionalExpanded(true);
    setPurchaseDate('');
    setOdometerKm('');
    setLastServiceDate('');
    setPucNumber('');
    setPucExpiry('');
    setAdditionalNotes('');
    setStagedMedia({});
    setFormError(null);
    setUploadStatus(null);
  };

  const openCreate = () => {
    resetForm();
    setSelectedId(null);
    setMode('create');
  };

  const openEdit = (v: Vehicle) => {
    setSelectedId(v.id);
    setRegNo(v.registrationNumber);
    setChassisNo(v.chassisNumber);
    setEngineNo(v.engineNumber);
    setBrand(v.brand);
    setModel(v.model);
    setVariant(v.variant || '');
    setMfgYear(String(v.manufacturingYear));
    setColour(v.colour || '');
    setFuelType(v.fuelType || 'Battery');
    setEngineCc(v.engineCapacityCc ? String(v.engineCapacityCc) : '');
    setVehicleStatus(v.status);

    setIsGpsInstalled(v.isGpsInstalled);
    setGpsBrand(v.gps?.gpsBrand || '');
    setGpsImei(v.gps?.deviceImei || '');
    setGpsSim(v.gps?.simNumber || '');
    setGpsDate(v.gps?.installationDate || '');

    setHasInsurance(v.hasInsurance);
    setInsProvider(v.insurance?.provider || '');
    setInsPolicyNo(v.insurance?.policyNumber || '');
    setInsType(v.insurance?.insuranceType || 'Comprehensive');
    setInsStart(v.insurance?.policyStartDate || '');
    setInsExpiry(v.insurance?.policyExpiryDate || '');
    setInsDocItems(
      v.insurance?.documentUrl
        ? [
            {
              localId: 'existing-ins-doc',
              slot: 'insurance_document',
              previewUrl: v.insurance.documentUrl,
              mediaType: 'document',
              originalFilename: v.insurance.documentFilename || 'Insurance Document',
              fileSizeBytes: 0,
              uploadedRecord: {
                id: 'existing-ins-doc',
                assetType: 'vehicle',
                assetId: v.id,
                slot: 'insurance_document',
                mediaType: 'document',
                originalFilename: v.insurance.documentFilename || 'Insurance Document',
                storagePath: v.insurance.documentPath || '',
                mimeType: 'application/pdf',
                fileSizeBytes: 0,
                uploadedAt: v.updatedAt,
                url: v.insurance.documentUrl,
              },
            },
          ]
        : []
    );

    setAdditionalExpanded(true);
    setPurchaseDate(v.purchaseDate);
    setOdometerKm(String(v.currentOdometerKm));
    setLastServiceDate(v.lastServiceDate || '');
    setPucNumber(v.pucCertificateNumber || '');
    setPucExpiry(v.pucExpiryDate || '');
    setAdditionalNotes(v.additionalNotes || '');

    const grouped: Record<string, StagedMediaItem[]> = {};
    for (const m of v.media || []) {
      if (!grouped[m.slot]) grouped[m.slot] = [];
      grouped[m.slot].push({
        localId: m.id,
        slot: m.slot,
        previewUrl: m.url || '',
        mediaType: m.mediaType,
        originalFilename: m.originalFilename,
        fileSizeBytes: m.fileSizeBytes,
        uploadedRecord: m,
      });
    }
    setStagedMedia(grouped);
    setFormError(null);
    setUploadStatus(null);
    setMode('edit');
  };

  const addSlotFiles = (slot: string, files: File[], multiple: boolean) => {
    const newItems: StagedMediaItem[] = files.map((file) => ({
      localId: `${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      slot,
      file,
      previewUrl: URL.createObjectURL(file),
      mediaType: file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('image/')
        ? 'image'
        : 'document',
      originalFilename: file.name,
      fileSizeBytes: file.size,
    }));
    setStagedMedia((prev) => ({
      ...prev,
      [slot]: multiple ? [...(prev[slot] || []), ...newItems] : newItems,
    }));
  };

  const removeSlotItem = async (slot: string, localId: string) => {
    const item = (stagedMedia[slot] || []).find((i) => i.localId === localId);
    if (item?.uploadedRecord && mode === 'edit') {
      try {
        await api.deleteMedia(item.uploadedRecord.id);
      } catch {
        // Ignore if already deleted
      }
    }
    setStagedMedia((prev) => ({
      ...prev,
      [slot]: (prev[slot] || []).filter((i) => i.localId !== localId),
    }));
  };

  const replaceSlotItem = async (slot: string, localId: string, file: File) => {
    await removeSlotItem(slot, localId);
    addSlotFiles(slot, [file], false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!regNo.trim() || !chassisNo.trim() || !engineNo.trim() || !brand.trim() || !model.trim() || !mfgYear.trim()) {
      setFormError('Please fill all mandatory Vehicle Identification fields.');
      return;
    }
    if (!purchaseDate || odometerKm === '') {
      setAdditionalExpanded(true);
      setFormError('Vehicle Purchase Date and Current Odometer Reading are mandatory.');
      return;
    }

    // Check duplicate registration/chassis/engine locally first
    const normReg = regNo.trim().toUpperCase();
    const normChassis = chassisNo.trim().toUpperCase();
    const normEngine = engineNo.trim().toUpperCase();
    const editingId = mode === 'edit' ? selectedId : null;

    if (vehicles.some((v) => v.id !== editingId && v.registrationNumber.toUpperCase() === normReg)) {
      setFormError(`Duplicate Registration Number: ${normReg} already exists.`);
      return;
    }
    if (vehicles.some((v) => v.id !== editingId && v.chassisNumber.toUpperCase() === normChassis)) {
      setFormError(`Duplicate Chassis Number: ${normChassis} already exists.`);
      return;
    }
    if (vehicles.some((v) => v.id !== editingId && v.engineNumber.toUpperCase() === normEngine)) {
      setFormError(`Duplicate Engine Number: ${normEngine} already exists.`);
      return;
    }

    // Photos and videos are optional for vehicles

    setSaving(true);
    try {
      const payload: Partial<Vehicle> = {
        registrationNumber: normReg,
        chassisNumber: normChassis,
        engineNumber: normEngine,
        brand: brand.trim(),
        model: model.trim(),
        variant: variant.trim(),
        manufacturingYear: Number(mfgYear),
        colour: colour.trim(),
        fuelType: fuelType || 'Battery',
        engineCapacityCc: engineCc ? Number(engineCc) : undefined,
        isGpsInstalled,
        gps: isGpsInstalled
          ? {
              gpsBrand: gpsBrand.trim(),
              deviceImei: gpsImei.trim(),
              simNumber: gpsSim.trim(),
              installationDate: gpsDate,
            }
          : undefined,
        hasInsurance,
        insurance: hasInsurance
          ? {
              provider: insProvider.trim(),
              policyNumber: insPolicyNo.trim(),
              insuranceType: insType,
              policyStartDate: insStart,
              policyExpiryDate: insExpiry,
            }
          : undefined,
        purchaseDate,
        currentOdometerKm: Number(odometerKm),
        lastServiceDate,
        pucCertificateNumber: pucNumber.trim(),
        pucExpiryDate: pucExpiry,
        additionalNotes: additionalNotes.trim(),
        status: mode === 'edit' ? vehicleStatus : 'Available',
      };

      const saved =
        mode === 'edit' && selectedId
          ? await api.updateVehicle(selectedId, payload)
          : await api.createVehicle(payload);

      // Upload staged media files linked to this vehicle ID
      const allPending: StagedMediaItem[] = [];
      for (const list of Object.values(stagedMedia)) {
        allPending.push(...list);
      }
      if (hasInsurance && insDocItems.length > 0) {
        allPending.push(...insDocItems);
      }
      await uploadStagedItems(allPending, 'vehicle', saved.id, (label, pct) => {
        setUploadStatus({ label, pct });
      });

      await onRefresh();
      setSelectedId(saved.id);
      setMode('detail');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save vehicle');
    } finally {
      setSaving(false);
      setUploadStatus(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteVehicle(deleteTarget.id);
      setDeleteTarget(null);
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setMode('list');
      }
      await onRefresh();
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    await api.deleteMedia(mediaId);
    await onRefresh();
  };

  // ========================================================================
  // DETAIL VIEW
  // ========================================================================
  if (mode === 'detail' && selectedVehicle) {
    const { effectiveStatus, assignedDriver } = getVehicleAssignmentInfo(
      selectedVehicle,
      drivers
    );
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-950"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-mono font-bold text-[#3F6212]">
                  {selectedVehicle.slickVehicleId}
                </span>
                <StatusBadge status={effectiveStatus} />
              </div>
              <h2 className="text-xl font-bold text-slate-950 mt-0.5">
                {selectedVehicle.registrationNumber} — {selectedVehicle.brand}{' '}
                {selectedVehicle.model}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(selectedVehicle)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-950 hover:border-[#C8F23A]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Vehicle
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(selectedVehicle)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>

        <AssetAssignmentBanner
          assetLabel="Vehicle"
          effectiveStatus={effectiveStatus}
          assignedDriver={assignedDriver}
        />

        {/* Detail Cards Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Identification */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
              <Bike className="w-4 h-4 text-[#3F6212]" />
              Vehicle Identification
            </h3>
            <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
              <dt className="text-slate-400">Registration No.</dt>
              <dd className="text-slate-950 font-semibold">{selectedVehicle.registrationNumber}</dd>
              <dt className="text-slate-400">Chassis Number</dt>
              <dd className="text-slate-700 font-mono">{selectedVehicle.chassisNumber}</dd>
              <dt className="text-slate-400">Engine Number</dt>
              <dd className="text-slate-700 font-mono">{selectedVehicle.engineNumber}</dd>
              <dt className="text-slate-400">Brand / Model</dt>
              <dd className="text-slate-950">
                {selectedVehicle.brand} {selectedVehicle.model}{' '}
                {selectedVehicle.variant ? `(${selectedVehicle.variant})` : ''}
              </dd>
              <dt className="text-slate-400">Year / Colour</dt>
              <dd className="text-slate-700">
                {selectedVehicle.manufacturingYear} • {selectedVehicle.colour || '—'}
              </dd>
              <dt className="text-slate-400">Fuel / Engine CC</dt>
              <dd className="text-slate-700">
                {selectedVehicle.fuelType}{' '}
                {selectedVehicle.engineCapacityCc ? `• ${selectedVehicle.engineCapacityCc} cc` : ''}
              </dd>
            </dl>
          </div>

          {/* GPS Information */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                <Wifi className="w-4 h-4 text-[#3F6212]" />
                GPS Information
              </h3>
              <StatusBadge status={selectedVehicle.isGpsInstalled ? 'Verified' : 'Inactive'} />
            </div>
            {selectedVehicle.isGpsInstalled && selectedVehicle.gps ? (
              <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
                <dt className="text-slate-400">GPS Brand</dt>
                <dd className="text-slate-950">{selectedVehicle.gps.gpsBrand || '—'}</dd>
                <dt className="text-slate-400">Device ID / IMEI</dt>
                <dd className="text-slate-700 font-mono">{selectedVehicle.gps.deviceImei || '—'}</dd>
                <dt className="text-slate-400">SIM Number</dt>
                <dd className="text-slate-700 font-mono">{selectedVehicle.gps.simNumber || '—'}</dd>
                <dt className="text-slate-400">Installed Date</dt>
                <dd className="text-slate-700">{formatDate(selectedVehicle.gps.installationDate)}</dd>
              </dl>
            ) : (
              <p className="text-xs text-slate-400 pt-2">No GPS tracker installed on this vehicle.</p>
            )}
          </div>

          {/* Insurance & Odometer */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
                Insurance &amp; Service
              </h3>
              <StatusBadge status={selectedVehicle.hasInsurance ? 'Verified' : 'Inactive'} />
            </div>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-slate-400">Odometer</dt>
              <dd className="text-slate-950 font-semibold">
                {selectedVehicle.currentOdometerKm.toLocaleString('en-IN')} km
              </dd>
              <dt className="text-slate-400">Purchase Date</dt>
              <dd className="text-slate-700">{formatDate(selectedVehicle.purchaseDate)}</dd>
              <dt className="text-slate-400">Last Service</dt>
              <dd className="text-slate-700">{formatDate(selectedVehicle.lastServiceDate)}</dd>
              <dt className="text-slate-400">PUC Cert / Expiry</dt>
              <dd className="text-slate-700">
                {selectedVehicle.pucCertificateNumber || '—'} ({formatDate(selectedVehicle.pucExpiryDate)})
              </dd>
              {selectedVehicle.hasInsurance && selectedVehicle.insurance && (
                <>
                  <dt className="text-slate-400">Insurer / Policy</dt>
                  <dd className="text-slate-950">
                    {selectedVehicle.insurance.provider} • {selectedVehicle.insurance.policyNumber}
                  </dd>
                  <dt className="text-slate-400">Policy Validity</dt>
                  <dd className="text-slate-700">
                    {formatDate(selectedVehicle.insurance.policyStartDate)} →{' '}
                    {formatDate(selectedVehicle.insurance.policyExpiryDate)}
                  </dd>
                </>
              )}
            </dl>
            {selectedVehicle.insurance?.documentUrl && (
              <a
                href={selectedVehicle.insurance.documentUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3F6212] hover:underline pt-1"
              >
                <FileText className="w-3.5 h-3.5" />
                View Insurance Document
              </a>
            )}
          </div>
        </div>

        {/* Component Assignment & History */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">
            Assigned Components (Battery &amp; Charger) &amp; History
          </h3>
          <ComponentAssignmentPanel
            mode="vehicle"
            vehicle={selectedVehicle}
            vehicles={vehicles}
            batteries={batteries}
            chargers={chargers}
            assignments={assignments}
            drivers={drivers}
            onChanged={onRefresh}
          />
        </div>

        {/* Vehicle Media Gallery */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">Vehicle Photos &amp; Videos</h3>
          <MediaGallery
            media={selectedVehicle.media || []}
            onDeleteMedia={handleDeleteMedia}
            titlePrefix="Vehicle"
          />
        </div>

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Vehicle"
          description={`Are you sure you want to delete ${deleteTarget?.slickVehicleId} (${deleteTarget?.registrationNumber})? Linked batteries and chargers will be unassigned safely without being deleted.`}
          loading={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    );
  }

  // ========================================================================
  // CREATE / EDIT FORM
  // ========================================================================
  if (mode === 'create' || mode === 'edit') {
    return (
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-950"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-xl font-bold text-slate-950">
                {mode === 'edit' ? `Edit Vehicle ${selectedVehicle?.slickVehicleId}` : 'Add New Vehicle'}
              </h2>
              <p className="text-xs text-slate-500">
                Register petrol bike details, optional GPS &amp; insurance, and mandatory inspection photos.
              </p>
            </div>
          </div>
        </div>

        {formError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {formError}
          </div>
        )}

        {/* Section 1: Vehicle Identification */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
            1. Vehicle Identification
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <FieldLabel label="Registration Number" required />
              <Input
                value={regNo}
                onChange={(e) => setRegNo(e.target.value.toUpperCase())}
                placeholder="e.g. KA01AB4821"
                required
              />
            </div>
            <div>
              <FieldLabel label="Chassis Number" required />
              <Input
                value={chassisNo}
                onChange={(e) => setChassisNo(e.target.value.toUpperCase())}
                placeholder="17-char Chassis / VIN"
                required
              />
            </div>
            <div>
              <FieldLabel label="Engine Number" required />
              <Input
                value={engineNo}
                onChange={(e) => setEngineNo(e.target.value.toUpperCase())}
                placeholder="Engine serial number"
                required
              />
            </div>
            <div>
              <FieldLabel label="Brand" required />
              <Input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Honda, TVS, Bajaj"
                required
              />
            </div>
            <div>
              <FieldLabel label="Model" required />
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. Activa 6G, Jupiter"
                required
              />
            </div>
            <div>
              <FieldLabel label="Variant" hint="Optional" />
              <Input
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
                placeholder="e.g. Deluxe / Drum / Disc"
              />
            </div>
            <div>
              <FieldLabel label="Manufacturing Year" required />
              <Input
                type="number"
                min={1995}
                max={2035}
                value={mfgYear}
                onChange={(e) => setMfgYear(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel label="Colour" hint="Optional" />
              <Input
                value={colour}
                onChange={(e) => setColour(e.target.value)}
                placeholder="e.g. Matte Black"
              />
            </div>
            <div>
              <FieldLabel label="Fuel Type" hint="Default: Battery" />
              <Select value={fuelType} onChange={(e) => setFuelType(e.target.value)}>
                <option value="Battery">Battery</option>
                <option value="Electric">Electric</option>
                <option value="Petrol">Petrol</option>
                <option value="CNG">CNG</option>
                <option value="Hybrid">Hybrid</option>
              </Select>
            </div>
            <div>
              <FieldLabel label="Engine Capacity (CC)" hint="Optional" />
              <Input
                type="number"
                value={engineCc}
                onChange={(e) => setEngineCc(e.target.value)}
                placeholder="e.g. 109"
              />
            </div>
            {mode === 'edit' && (
              <div>
                <FieldLabel label="Vehicle Status" />
                <Select
                  value={vehicleStatus}
                  onChange={(e) => setVehicleStatus(e.target.value as AssetStatus)}
                >
                  {ASSET_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
        </div>

        {/* Section 2: GPS Information */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
                2. GPS Information
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Is GPS installed?</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-50 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setIsGpsInstalled(true)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  isGpsInstalled ? 'bg-[#C8F23A] text-slate-950' : 'text-slate-500 hover:text-slate-950'
                }`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setIsGpsInstalled(false)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  !isGpsInstalled ? 'bg-slate-200 text-slate-950' : 'text-slate-500 hover:text-slate-950'
                }`}
              >
                No
              </button>
            </div>
          </div>

          {isGpsInstalled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-200">
              <div>
                <FieldLabel label="GPS Brand" />
                <Input
                  value={gpsBrand}
                  onChange={(e) => setGpsBrand(e.target.value)}
                  placeholder="e.g. Ajjas Pro"
                />
              </div>
              <div>
                <FieldLabel label="GPS Device ID / IMEI" />
                <Input
                  value={gpsImei}
                  onChange={(e) => setGpsImei(e.target.value)}
                  placeholder="15-digit IMEI"
                />
              </div>
              <div>
                <FieldLabel label="GPS SIM Number" />
                <Input
                  value={gpsSim}
                  onChange={(e) => setGpsSim(e.target.value)}
                  placeholder="SIM mobile number"
                />
              </div>
              <div>
                <FieldLabel label="Installation Date" />
                <Input type="date" value={gpsDate} onChange={(e) => setGpsDate(e.target.value)} />
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Insurance Information */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
                3. Insurance Information
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Does this vehicle have insurance?</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-50 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setHasInsurance(true)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  hasInsurance ? 'bg-[#C8F23A] text-slate-950' : 'text-slate-500 hover:text-slate-950'
                }`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setHasInsurance(false)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  !hasInsurance ? 'bg-slate-200 text-slate-950' : 'text-slate-500 hover:text-slate-950'
                }`}
              >
                No
              </button>
            </div>
          </div>

          {hasInsurance && (
            <div className="space-y-4 pt-2 border-t border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <FieldLabel label="Insurance Provider" />
                  <Input
                    value={insProvider}
                    onChange={(e) => setInsProvider(e.target.value)}
                    placeholder="e.g. ICICI Lombard"
                  />
                </div>
                <div>
                  <FieldLabel label="Policy Number" />
                  <Input
                    value={insPolicyNo}
                    onChange={(e) => setInsPolicyNo(e.target.value)}
                    placeholder="Policy number"
                  />
                </div>
                <div>
                  <FieldLabel label="Insurance Type" />
                  <Select value={insType} onChange={(e) => setInsType(e.target.value)}>
                    <option value="Comprehensive">Comprehensive</option>
                    <option value="Third Party">Third Party</option>
                    <option value="Zero Depreciation">Zero Depreciation</option>
                  </Select>
                </div>
                <div>
                  <FieldLabel label="Policy Start Date" />
                  <Input type="date" value={insStart} onChange={(e) => setInsStart(e.target.value)} />
                </div>
                <div>
                  <FieldLabel label="Policy Expiry Date" />
                  <Input
                    type="date"
                    value={insExpiry}
                    onChange={(e) => setInsExpiry(e.target.value)}
                  />
                </div>
              </div>
              <SlotDropzone
                label="Insurance Document Upload"
                acceptKind="document"
                items={insDocItems}
                onAddFiles={(files) =>
                  setInsDocItems([
                    {
                      localId: `ins-${Date.now()}`,
                      slot: 'insurance_document',
                      file: files[0],
                      previewUrl: URL.createObjectURL(files[0]),
                      mediaType: files[0].type.startsWith('image/') ? 'image' : 'document',
                      originalFilename: files[0].name,
                      fileSizeBytes: files[0].size,
                    },
                  ])
                }
                onRemoveItem={() => setInsDocItems([])}
              />
            </div>
          )}
        </div>

        {/* Section 4: Additional Vehicle Information (Expandable) */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <button
            type="button"
            onClick={() => setAdditionalExpanded((p) => !p)}
            className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70"
          >
            <div>
              <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
                4. Additional Vehicle Information
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Purchase date, current odometer reading, service &amp; PUC records.
              </p>
            </div>
            {additionalExpanded ? (
              <ChevronUp className="w-5 h-5 text-slate-500" />
            ) : (
              <ChevronDown className="w-5 h-5 text-slate-500" />
            )}
          </button>

          {additionalExpanded && (
            <div className="px-5 pb-5 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <FieldLabel label="Vehicle Purchase Date" required />
                <Input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel label="Current Odometer Reading (km)" required />
                <Input
                  type="number"
                  min={0}
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(e.target.value)}
                  placeholder="e.g. 4250"
                  required
                />
              </div>
              <div>
                <FieldLabel label="Last Service Date" hint="Optional" />
                <Input
                  type="date"
                  value={lastServiceDate}
                  onChange={(e) => setLastServiceDate(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel label="PUC Certificate Number" hint="Optional" />
                <Input
                  value={pucNumber}
                  onChange={(e) => setPucNumber(e.target.value)}
                  placeholder="PUC certificate ID"
                />
              </div>
              <div>
                <FieldLabel label="PUC Expiry Date" hint="Optional" />
                <Input
                  type="date"
                  value={pucExpiry}
                  onChange={(e) => setPucExpiry(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <FieldLabel label="Additional Notes" hint="Optional" />
                <Textarea
                  rows={2}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="Condition remarks, accessories, or hub notes..."
                />
              </div>
            </div>
          )}
        </div>

        {/* Section 5: Vehicle Media */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
              5. Vehicle Media (Optional)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Optional inspection photographs, 360° photos, damage photos, and videos.
            </p>
          </div>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
              Inspection Photographs (Optional)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {MANDATORY_PHOTO_SLOTS.map((slot) => (
                <SlotDropzone
                  key={slot.key}
                  label={slot.label}
                  acceptKind="image"
                  items={stagedMedia[slot.key] || []}
                  onAddFiles={(files) => addSlotFiles(slot.key, files, false)}
                  onRemoveItem={(lid) => removeSlotItem(slot.key, lid)}
                  onReplaceItem={(lid, f) => replaceSlotItem(slot.key, lid, f)}
                />
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
              Optional Photos &amp; Videos
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <SlotDropzone
                label="360-Degree Vehicle Photos"
                acceptKind="image"
                multiple
                items={stagedMedia['photo_360'] || []}
                onAddFiles={(files) => addSlotFiles('photo_360', files, true)}
                onRemoveItem={(lid) => removeSlotItem('photo_360', lid)}
              />
              <SlotDropzone
                label="360-Degree Vehicle Video"
                acceptKind="video"
                items={stagedMedia['video_360'] || []}
                onAddFiles={(files) => addSlotFiles('video_360', files, false)}
                onRemoveItem={(lid) => removeSlotItem('video_360', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('video_360', lid, f)}
              />
              <SlotDropzone
                label="Additional Damage Photos"
                acceptKind="image"
                multiple
                items={stagedMedia['damage'] || []}
                onAddFiles={(files) => addSlotFiles('damage', files, true)}
                onRemoveItem={(lid) => removeSlotItem('damage', lid)}
              />
              <SlotDropzone
                label="Additional Vehicle Videos"
                acceptKind="video"
                multiple
                items={stagedMedia['extra_video'] || []}
                onAddFiles={(files) => addSlotFiles('extra_video', files, true)}
                onRemoveItem={(lid) => removeSlotItem('extra_video', lid)}
              />
            </div>
          </div>
        </div>

        {uploadStatus && (
          <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[#3F6212] mb-1.5">
              <span>{uploadStatus.label}</span>
              <span>{uploadStatus.pct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-[#C8F23A] transition-all"
                style={{ width: `${uploadStatus.pct}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setMode('list')}
            className="px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold disabled:opacity-50"
          >
            {saving
              ? 'Saving Vehicle...'
              : mode === 'edit'
              ? 'Save Changes'
              : 'Create Vehicle'}
          </button>
        </div>
      </form>
    );
  }

  // ========================================================================
  // LISTING VIEW
  // ========================================================================
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Vehicles</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage all Slick Electric petrol bikes and fleet vehicle information.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Vehicle
        </button>
      </div>

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-2xl border border-slate-200 bg-white shadow-2xs p-4">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, reg no, brand, chassis, engine..."
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Statuses</option>
          {ASSET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select value={gpsFilter} onChange={(e) => setGpsFilter(e.target.value)}>
          <option value="ALL">GPS: All</option>
          <option value="YES">GPS Installed</option>
          <option value="NO">No GPS</option>
        </Select>
        <Select value={insFilter} onChange={(e) => setInsFilter(e.target.value)}>
          <option value="ALL">Insurance: All</option>
          <option value="YES">Insured</option>
          <option value="NO">Uninsured</option>
        </Select>
      </div>

      {filteredVehicles.length === 0 ? (
        <EmptyState
          icon={<Bike className="w-6 h-6" />}
          title="No vehicles match your view"
          description="Register a Slick Electric petrol fleet bike or clear your active search filters."
          actionLabel="+ Add Vehicle"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Vehicle ID</th>
                  <th className="py-3.5 px-4 font-semibold">Registration Number</th>
                  <th className="py-3.5 px-4 font-semibold">Brand &amp; Model</th>
                  <th className="py-3.5 px-4 font-semibold">Chassis Number</th>
                  <th className="py-3.5 px-4 font-semibold">Engine Number</th>
                  <th className="py-3.5 px-4 font-semibold">GPS Status</th>
                  <th className="py-3.5 px-4 font-semibold">Insurance Status</th>
                  <th className="py-3.5 px-4 font-semibold">Odometer Reading</th>
                  <th className="py-3.5 px-4 font-semibold">Vehicle Status</th>
                  <th className="py-3.5 px-4 font-semibold">Assigned To</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVehicles.map((v) => {
                  const { effectiveStatus, assignedDriver } = getVehicleAssignmentInfo(v, drivers);
                  return (
                  <tr
                    key={v.id}
                    onClick={() => {
                      setSelectedId(v.id);
                      setMode('detail');
                    }}
                    className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-[#3F6212]">
                      {v.slickVehicleId}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-950">
                      {v.registrationNumber}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      {v.brand} {v.model}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-500">{v.chassisNumber}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-500">{v.engineNumber}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          v.isGpsInstalled ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {v.isGpsInstalled ? 'Installed' : 'Not Installed'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          v.hasInsurance ? 'text-emerald-700' : 'text-amber-600'
                        }`}
                      >
                        {v.hasInsurance ? 'Insured' : 'Uninsured'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      {v.currentOdometerKm.toLocaleString('en-IN')} km
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={effectiveStatus} />
                    </td>
                    <td className="py-3.5 px-4">
                      {assignedDriver ? (
                        <div>
                          <div className="font-semibold text-slate-900">{assignedDriver.fullName}</div>
                          <div className="text-[11px] font-mono text-[#3F6212]">
                            {assignedDriver.slickDriverId}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Available</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(v.id);
                            setMode('detail');
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-slate-100"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(v)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(v)}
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
        title="Delete Vehicle"
        description={`Are you sure you want to delete ${deleteTarget?.slickVehicleId} (${deleteTarget?.registrationNumber})? Linked batteries and chargers will be unassigned safely without being deleted.`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
