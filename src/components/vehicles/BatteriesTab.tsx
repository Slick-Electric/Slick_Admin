import React, { useMemo, useState } from 'react';
import { ArrowLeft, BatteryCharging, Edit3, Eye, Plus, Search, Trash2 } from 'lucide-react';
import type { AssetStatus, Battery, Charger, ComponentAssignment, Driver, Vehicle } from '../../types';
import { api } from '../../services/api';
import { getBatteryAssignmentInfo } from '../../utils/assignments';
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

interface BatteriesTabProps {
  navSeq?: number;
  batteries: Battery[];
  vehicles: Vehicle[];
  chargers: Charger[];
  assignments: ComponentAssignment[];
  drivers?: Driver[];
  onRefresh: () => Promise<void>;
}

type Mode = 'list' | 'create' | 'edit' | 'detail';

const REQUIRED_BATTERY_PHOTOS = [
  { key: 'front', label: 'Battery Front Photograph' },
  { key: 'label', label: 'Battery Label / Specification Sticker Photograph' },
] as const;

export const BatteriesTab: React.FC<BatteriesTabProps> = ({
  navSeq = 0,
  batteries,
  vehicles,
  chargers,
  assignments,
  drivers = [],
  onRefresh,
}) => {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = sessionStorage.getItem('slick_batteries_tab_mode');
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
      sessionStorage.setItem('slick_batteries_tab_mode', mode);
    }
  }, [mode]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [chemistryFilter, setChemistryFilter] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Battery | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form fields
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [identificationNumber, setIdentificationNumber] = useState('');
  const [bmsMacAddress, setBmsMacAddress] = useState('');
  const [voltage, setVoltage] = useState('');
  const [capacityAh, setCapacityAh] = useState('');
  const [chemistry, setChemistry] = useState('');
  const [manufacturingDate, setManufacturingDate] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [warrantyExpiryDate, setWarrantyExpiryDate] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [status, setStatus] = useState<AssetStatus>('Available');

  const [stagedMedia, setStagedMedia] = useState<Record<string, StagedMediaItem[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ label: string; pct: number } | null>(null);

  const selectedBattery = useMemo(
    () => batteries.find((b) => b.id === selectedId) || null,
    [batteries, selectedId]
  );

  const chemistries = useMemo(
    () => Array.from(new Set(batteries.map((b) => b.chemistry).filter(Boolean))) as string[],
    [batteries]
  );

  const filteredBatteries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batteries.filter((b) => {
      const { effectiveStatus, assignedDriver, assignedVehicle } = getBatteryAssignmentInfo(
        b,
        drivers,
        vehicles,
        assignments
      );
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;
      if (chemistryFilter !== 'ALL' && b.chemistry !== chemistryFilter) return false;
      if (!q) return true;
      return (
        b.slickBatteryId.toLowerCase().includes(q) ||
        b.brand.toLowerCase().includes(q) ||
        b.model.toLowerCase().includes(q) ||
        b.serialNumber.toLowerCase().includes(q) ||
        (b.identificationNumber || '').toLowerCase().includes(q) ||
        (b.bmsMacAddress || '').toLowerCase().includes(q) ||
        (assignedDriver?.fullName || '').toLowerCase().includes(q) ||
        (assignedDriver?.slickDriverId || '').toLowerCase().includes(q) ||
        (assignedVehicle?.registrationNumber || '').toLowerCase().includes(q)
      );
    });
  }, [batteries, drivers, vehicles, assignments, search, statusFilter, chemistryFilter]);

  const resetForm = () => {
    setBrand('');
    setModel('');
    setSerialNumber('');
    setIdentificationNumber('');
    setBmsMacAddress('');
    setVoltage('');
    setCapacityAh('');
    setChemistry('');
    setManufacturingDate('');
    setPurchaseDate('');
    setWarrantyExpiryDate('');
    setAdditionalNotes('');
    setStatus('Available');
    setStagedMedia({});
    setFormError(null);
    setUploadStatus(null);
  };

  const openCreate = () => {
    resetForm();
    setSelectedId(null);
    setMode('create');
  };

  const openEdit = (b: Battery) => {
    setSelectedId(b.id);
    setBrand(b.brand);
    setModel(b.model);
    setSerialNumber(b.serialNumber);
    setIdentificationNumber(b.identificationNumber || '');
    setBmsMacAddress(b.bmsMacAddress || '');
    setVoltage(b.voltage || '');
    setCapacityAh(b.capacityAh || '');
    setChemistry(b.chemistry || '');
    setManufacturingDate(b.manufacturingDate || '');
    setPurchaseDate(b.purchaseDate || '');
    setWarrantyExpiryDate(b.warrantyExpiryDate || '');
    setAdditionalNotes(b.additionalNotes || '');
    setStatus(b.status);

    const grouped: Record<string, StagedMediaItem[]> = {};
    for (const m of b.media || []) {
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
      mediaType: file.type.startsWith('video/') ? 'video' : 'image',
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
        // Ignore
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

    if (!brand.trim() || !model.trim() || !serialNumber.trim() || !bmsMacAddress.trim()) {
      setFormError(
        'Battery Brand, Model, Serial Number, and BLE Number (JBD BMS MAC) are required.'
      );
      return;
    }

    const normSerial = serialNumber.trim().toUpperCase();
    const normIdent = identificationNumber.trim().toUpperCase();
    const normBle = bmsMacAddress.trim().toUpperCase();
    const editingId = mode === 'edit' ? selectedId : null;

    if (batteries.some((b) => b.id !== editingId && b.serialNumber.toUpperCase() === normSerial)) {
      setFormError(`Duplicate Battery Serial Number: ${normSerial} already exists.`);
      return;
    }
    if (
      batteries.some((b) => b.id !== editingId && (b.bmsMacAddress || '').toUpperCase() === normBle)
    ) {
      setFormError(`Duplicate BLE Number: ${normBle} is already assigned to another battery.`);
      return;
    }
    if (
      normIdent &&
      batteries.some(
        (b) => b.id !== editingId && (b.identificationNumber || '').toUpperCase() === normIdent
      )
    ) {
      setFormError(`Duplicate Battery Identification Number: ${normIdent} already exists.`);
      return;
    }

    setSaving(true);
    try {
      const payload: Partial<Battery> = {
        brand: brand.trim(),
        model: model.trim(),
        serialNumber: normSerial,
        identificationNumber: normIdent,
        bmsMacAddress: normBle,
        voltage: voltage.trim(),
        capacityAh: capacityAh.trim(),
        chemistry: chemistry.trim(),
        manufacturingDate,
        purchaseDate,
        warrantyExpiryDate,
        additionalNotes: additionalNotes.trim(),
        status: mode === 'edit' ? status : 'Available',
      };

      const saved =
        mode === 'edit' && selectedId
          ? await api.updateBattery(selectedId, payload)
          : await api.createBattery(payload);

      const allPending: StagedMediaItem[] = [];
      for (const list of Object.values(stagedMedia)) allPending.push(...list);
      await uploadStagedItems(allPending, 'battery', saved.id, (label, pct) => {
        setUploadStatus({ label, pct });
      });

      await onRefresh();
      setSelectedId(saved.id);
      setMode('detail');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save battery');
    } finally {
      setSaving(false);
      setUploadStatus(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteBattery(deleteTarget.id);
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

  // ========================================================================
  // DETAIL VIEW
  // ========================================================================
  if (mode === 'detail' && selectedBattery) {
    const {
      effectiveStatus,
      assignedDriver,
      assignedVehicle,
      assignmentDate,
    } = getBatteryAssignmentInfo(selectedBattery, drivers, vehicles, assignments);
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
                  {selectedBattery.slickBatteryId}
                </span>
                <StatusBadge status={effectiveStatus} />
              </div>
              <h2 className="text-xl font-bold text-slate-950 mt-0.5">
                {selectedBattery.brand} {selectedBattery.model}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(selectedBattery)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-950 hover:border-[#C8F23A]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Battery
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(selectedBattery)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>

        <AssetAssignmentBanner
          assetLabel="Battery"
          effectiveStatus={effectiveStatus}
          assignedDriver={assignedDriver}
          assignedVehicle={assignedVehicle}
          assignmentDate={assignmentDate}
        />

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-sm font-bold text-slate-950 mb-4">
            Battery Identification &amp; Technical Specifications
          </h3>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <dt className="text-slate-400">Serial Number</dt>
              <dd className="text-slate-950 font-mono font-semibold mt-0.5">
                {selectedBattery.serialNumber}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Identification No.</dt>
              <dd className="text-slate-700 font-mono mt-0.5">
                {selectedBattery.identificationNumber || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">BLE Number (BMS MAC)</dt>
              <dd className="text-[#3F6212] font-mono font-semibold mt-0.5">
                {selectedBattery.bmsMacAddress || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Voltage / Capacity</dt>
              <dd className="text-slate-950 mt-0.5">
                {selectedBattery.voltage || '—'} /{' '}
                {selectedBattery.capacityAh ? `${selectedBattery.capacityAh} Ah` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Chemistry</dt>
              <dd className="text-slate-950 mt-0.5">{selectedBattery.chemistry || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Manufacturing Date</dt>
              <dd className="text-slate-700 mt-0.5">
                {formatDate(selectedBattery.manufacturingDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Purchase / Warranty</dt>
              <dd className="text-slate-700 mt-0.5">
                {formatDate(selectedBattery.purchaseDate)} →{' '}
                {formatDate(selectedBattery.warrantyExpiryDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Notes</dt>
              <dd className="text-slate-600 mt-0.5">{selectedBattery.additionalNotes || '—'}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">
            Vehicle Assignment &amp; History
          </h3>
          <ComponentAssignmentPanel
            mode="battery"
            battery={selectedBattery}
            vehicles={vehicles}
            batteries={batteries}
            chargers={chargers}
            assignments={assignments}
            drivers={drivers}
            onChanged={onRefresh}
          />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">Battery Photos &amp; Videos</h3>
          <MediaGallery
            media={selectedBattery.media || []}
            onDeleteMedia={async (mid) => {
              await api.deleteMedia(mid);
              await onRefresh();
            }}
            titlePrefix="Battery"
          />
        </div>

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Battery"
          description={`Are you sure you want to delete ${deleteTarget?.slickBatteryId} (${deleteTarget?.serialNumber})?`}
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
              {mode === 'edit' ? `Edit Battery ${selectedBattery?.slickBatteryId}` : 'Add New Battery'}
            </h2>
            <p className="text-xs text-slate-500">
              Register battery technical details, BLE number for driver auto-connect, and inspection media.
            </p>
          </div>
        </div>

        {formError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {formError}
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
            1. Battery Information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <FieldLabel label="Battery Brand" required />
              <Input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Slick Energy (JBD)"
                required
              />
            </div>
            <div>
              <FieldLabel label="Battery Model" required />
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. JBD-16S-60V-45Ah"
                required
              />
            </div>
            <div>
              <FieldLabel label="Battery Serial Number" required />
              <Input
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value.toUpperCase())}
                placeholder="Unique serial number"
                required
              />
            </div>
            <div>
              <FieldLabel label="Battery Identification Number" hint="Optional" />
              <Input
                value={identificationNumber}
                onChange={(e) => setIdentificationNumber(e.target.value.toUpperCase())}
                placeholder="Internal pack ID"
              />
            </div>
            <div>
              <FieldLabel
                label="BLE Number (JBD BMS MAC)"
                hint="Auto-connects in Driver app"
                required
              />
              <Input
                value={bmsMacAddress}
                onChange={(e) => setBmsMacAddress(e.target.value.toUpperCase())}
                placeholder="e.g. A5:C2:3A:54:48:02"
                required
              />
            </div>
            <div>
              <FieldLabel label="Voltage" hint="Optional" />
              <Input
                value={voltage}
                onChange={(e) => setVoltage(e.target.value)}
                placeholder="e.g. 60V"
              />
            </div>
            <div>
              <FieldLabel label="Capacity (Ah)" hint="Optional" />
              <Input
                value={capacityAh}
                onChange={(e) => setCapacityAh(e.target.value)}
                placeholder="e.g. 45"
              />
            </div>
            <div>
              <FieldLabel label="Battery Chemistry" hint="Optional" />
              <Select value={chemistry} onChange={(e) => setChemistry(e.target.value)}>
                <option value="">Select chemistry...</option>
                <option value="LFP">LFP (LiFePO4)</option>
                <option value="NMC">NMC</option>
                <option value="NCA">NCA</option>
                <option value="LTO">LTO</option>
                <option value="Other">Other</option>
              </Select>
            </div>
            <div>
              <FieldLabel label="Manufacturing Date" hint="Optional" />
              <Input
                type="date"
                value={manufacturingDate}
                onChange={(e) => setManufacturingDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Purchase Date" hint="Optional" />
              <Input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Warranty Expiry Date" hint="Optional" />
              <Input
                type="date"
                value={warrantyExpiryDate}
                onChange={(e) => setWarrantyExpiryDate(e.target.value)}
              />
            </div>
            {mode === 'edit' && (
              <div>
                <FieldLabel label="Battery Status" />
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AssetStatus)}
                >
                  {ASSET_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="sm:col-span-2 lg:col-span-3">
              <FieldLabel label="Additional Notes" hint="Optional" />
              <Textarea
                rows={2}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="BMS firmware notes, cell configuration, casing remarks..."
              />
            </div>
          </div>
        </div>

        {/* Battery Media */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-6">
          <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
            2. Battery Media – Photos &amp; Videos (Optional)
          </h3>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Photos Section (Optional)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {REQUIRED_BATTERY_PHOTOS.map((slot) => (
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
              <SlotDropzone
                label="Battery Back Photograph"
                acceptKind="image"
                items={stagedMedia['back'] || []}
                onAddFiles={(files) => addSlotFiles('back', files, false)}
                onRemoveItem={(lid) => removeSlotItem('back', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('back', lid, f)}
              />
              <SlotDropzone
                label="Battery Side Photograph"
                acceptKind="image"
                items={stagedMedia['side'] || []}
                onAddFiles={(files) => addSlotFiles('side', files, false)}
                onRemoveItem={(lid) => removeSlotItem('side', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('side', lid, f)}
              />
              <SlotDropzone
                label="Battery Connector Photograph"
                acceptKind="image"
                items={stagedMedia['connector'] || []}
                onAddFiles={(files) => addSlotFiles('connector', files, false)}
                onRemoveItem={(lid) => removeSlotItem('connector', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('connector', lid, f)}
              />
              <SlotDropzone
                label="Battery Port Photograph"
                acceptKind="image"
                items={stagedMedia['port'] || []}
                onAddFiles={(files) => addSlotFiles('port', files, false)}
                onRemoveItem={(lid) => removeSlotItem('port', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('port', lid, f)}
              />
              <SlotDropzone
                label="Additional Battery Photographs"
                acceptKind="image"
                multiple
                items={stagedMedia['extra_photo'] || []}
                onAddFiles={(files) => addSlotFiles('extra_photo', files, true)}
                onRemoveItem={(lid) => removeSlotItem('extra_photo', lid)}
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Videos Section
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <SlotDropzone
                label="Battery Working Condition Video"
                acceptKind="video"
                items={stagedMedia['working_video'] || []}
                onAddFiles={(files) => addSlotFiles('working_video', files, false)}
                onRemoveItem={(lid) => removeSlotItem('working_video', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('working_video', lid, f)}
              />
              <SlotDropzone
                label="Additional Battery Videos"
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
              ? 'Saving Battery...'
              : mode === 'edit'
              ? 'Save Changes'
              : 'Create Battery'}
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
          <h1 className="text-2xl font-bold text-slate-950">Batteries</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage all batteries registered under Slick Electric.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Battery
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-2xl border border-slate-200 bg-white shadow-2xs p-4">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Battery ID, brand, model, serial, BMS MAC..."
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
        <Select value={chemistryFilter} onChange={(e) => setChemistryFilter(e.target.value)}>
          <option value="ALL">All Chemistries</option>
          {chemistries.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </Select>
      </div>

      {filteredBatteries.length === 0 ? (
        <EmptyState
          icon={<BatteryCharging className="w-6 h-6" />}
          title="No batteries found"
          description="Register a Slick Electric battery pack independently or clear your filters."
          actionLabel="+ Add Battery"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Battery ID</th>
                  <th className="py-3.5 px-4 font-semibold">Brand</th>
                  <th className="py-3.5 px-4 font-semibold">Model</th>
                  <th className="py-3.5 px-4 font-semibold">Serial Number</th>
                  <th className="py-3.5 px-4 font-semibold">BLE Number</th>
                  <th className="py-3.5 px-4 font-semibold">Voltage</th>
                  <th className="py-3.5 px-4 font-semibold">Capacity</th>
                  <th className="py-3.5 px-4 font-semibold">Chemistry</th>
                  <th className="py-3.5 px-4 font-semibold">Battery Status</th>
                  <th className="py-3.5 px-4 font-semibold">Assigned To</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBatteries.map((b) => {
                  const { effectiveStatus, assignedDriver, assignedVehicle } =
                    getBatteryAssignmentInfo(b, drivers, vehicles, assignments);
                  return (
                  <tr
                    key={b.id}
                    onClick={() => {
                      setSelectedId(b.id);
                      setMode('detail');
                    }}
                    className="hover:bg-slate-50/70 cursor-pointer"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-[#3F6212]">
                      {b.slickBatteryId}
                    </td>
                    <td className="py-3.5 px-4 text-slate-950 font-medium">{b.brand}</td>
                    <td className="py-3.5 px-4 text-slate-700">{b.model}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">{b.serialNumber}</td>
                    <td className="py-3.5 px-4 font-mono text-[#3F6212] font-semibold">
                      {b.bmsMacAddress || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">{b.voltage || '—'}</td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {b.capacityAh ? `${b.capacityAh} Ah` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">{b.chemistry || '—'}</td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={effectiveStatus} />
                    </td>
                    <td className="py-3.5 px-4">
                      {assignedDriver ? (
                        <div>
                          <div className="font-semibold text-slate-900">{assignedDriver.fullName}</div>
                          <div className="text-[11px] font-mono text-[#3F6212]">
                            {assignedDriver.slickDriverId}
                            {assignedVehicle ? ` • ${assignedVehicle.slickVehicleId}` : ''}
                          </div>
                        </div>
                      ) : assignedVehicle ? (
                        <div>
                          <div className="font-semibold text-slate-900">
                            {assignedVehicle.slickVehicleId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {assignedVehicle.registrationNumber}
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
                            setSelectedId(b.id);
                            setMode('detail');
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-slate-100"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(b)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(b)}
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
        title="Delete Battery"
        description={`Are you sure you want to delete ${deleteTarget?.slickBatteryId} (${deleteTarget?.serialNumber})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
