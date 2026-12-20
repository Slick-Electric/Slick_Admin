import React, { useMemo, useState } from 'react';
import { ArrowLeft, Edit3, Eye, PlugZap, Plus, Search, Trash2 } from 'lucide-react';
import type { AssetStatus, Battery, Charger, ComponentAssignment, Driver, Vehicle } from '../../types';
import { api } from '../../services/api';
import { getChargerAssignmentInfo } from '../../utils/assignments';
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

interface ChargersTabProps {
  navSeq?: number;
  chargers: Charger[];
  vehicles: Vehicle[];
  batteries: Battery[];
  assignments: ComponentAssignment[];
  drivers?: Driver[];
  onRefresh: () => Promise<void>;
}

type Mode = 'list' | 'create' | 'edit' | 'detail';

const REQUIRED_CHARGER_PHOTOS = [
  { key: 'front', label: 'Charger Front Photograph' },
  { key: 'label', label: 'Charger Label / Specification Sticker Photograph' },
] as const;

export const ChargersTab: React.FC<ChargersTabProps> = ({
  navSeq = 0,
  chargers,
  vehicles,
  batteries,
  assignments,
  drivers = [],
  onRefresh,
}) => {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = sessionStorage.getItem('slick_chargers_tab_mode');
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
      sessionStorage.setItem('slick_chargers_tab_mode', mode);
    }
  }, [mode]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Charger | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form fields
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [identificationNumber, setIdentificationNumber] = useState('');
  const [outputVoltage, setOutputVoltage] = useState('');
  const [outputCurrent, setOutputCurrent] = useState('');
  const [wattage, setWattage] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [warrantyExpiryDate, setWarrantyExpiryDate] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [status, setStatus] = useState<AssetStatus>('Available');

  const [stagedMedia, setStagedMedia] = useState<Record<string, StagedMediaItem[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ label: string; pct: number } | null>(null);

  const selectedCharger = useMemo(
    () => chargers.find((c) => c.id === selectedId) || null,
    [chargers, selectedId]
  );

  const filteredChargers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chargers.filter((c) => {
      const { effectiveStatus, assignedDriver, assignedVehicle } = getChargerAssignmentInfo(
        c,
        drivers,
        vehicles,
        assignments
      );
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        c.slickChargerId.toLowerCase().includes(q) ||
        c.brand.toLowerCase().includes(q) ||
        c.model.toLowerCase().includes(q) ||
        c.serialNumber.toLowerCase().includes(q) ||
        (c.identificationNumber || '').toLowerCase().includes(q) ||
        (assignedDriver?.fullName || '').toLowerCase().includes(q) ||
        (assignedDriver?.slickDriverId || '').toLowerCase().includes(q) ||
        (assignedVehicle?.registrationNumber || '').toLowerCase().includes(q)
      );
    });
  }, [chargers, drivers, vehicles, assignments, search, statusFilter]);

  const resetForm = () => {
    setBrand('');
    setModel('');
    setSerialNumber('');
    setIdentificationNumber('');
    setOutputVoltage('');
    setOutputCurrent('');
    setWattage('');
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

  const openEdit = (c: Charger) => {
    setSelectedId(c.id);
    setBrand(c.brand);
    setModel(c.model);
    setSerialNumber(c.serialNumber);
    setIdentificationNumber(c.identificationNumber || '');
    setOutputVoltage(c.outputVoltage || '');
    setOutputCurrent(c.outputCurrent || '');
    setWattage(c.wattage || '');
    setPurchaseDate(c.purchaseDate || '');
    setWarrantyExpiryDate(c.warrantyExpiryDate || '');
    setAdditionalNotes(c.additionalNotes || '');
    setStatus(c.status);

    const grouped: Record<string, StagedMediaItem[]> = {};
    for (const m of c.media || []) {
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

    if (!brand.trim() || !model.trim() || !serialNumber.trim()) {
      setFormError('Charger Brand, Charger Model, and Serial Number are required.');
      return;
    }

    const normSerial = serialNumber.trim().toUpperCase();
    const normIdent = identificationNumber.trim().toUpperCase();
    const editingId = mode === 'edit' ? selectedId : null;

    if (chargers.some((c) => c.id !== editingId && c.serialNumber.toUpperCase() === normSerial)) {
      setFormError(`Duplicate Charger Serial Number: ${normSerial} already exists.`);
      return;
    }
    if (
      normIdent &&
      chargers.some(
        (c) => c.id !== editingId && (c.identificationNumber || '').toUpperCase() === normIdent
      )
    ) {
      setFormError(`Duplicate Charger Identification Number: ${normIdent} already exists.`);
      return;
    }

    setSaving(true);
    try {
      const payload: Partial<Charger> = {
        brand: brand.trim(),
        model: model.trim(),
        serialNumber: normSerial,
        identificationNumber: normIdent,
        outputVoltage: outputVoltage.trim(),
        outputCurrent: outputCurrent.trim(),
        wattage: wattage.trim(),
        purchaseDate,
        warrantyExpiryDate,
        additionalNotes: additionalNotes.trim(),
        status: mode === 'edit' ? status : 'Available',
      };

      const saved =
        mode === 'edit' && selectedId
          ? await api.updateCharger(selectedId, payload)
          : await api.createCharger(payload);

      const allPending: StagedMediaItem[] = [];
      for (const list of Object.values(stagedMedia)) allPending.push(...list);
      await uploadStagedItems(allPending, 'charger', saved.id, (label, pct) => {
        setUploadStatus({ label, pct });
      });

      await onRefresh();
      setSelectedId(saved.id);
      setMode('detail');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save charger');
    } finally {
      setSaving(false);
      setUploadStatus(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteCharger(deleteTarget.id);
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
  if (mode === 'detail' && selectedCharger) {
    const {
      effectiveStatus,
      assignedDriver,
      assignedVehicle,
      assignmentDate,
    } = getChargerAssignmentInfo(selectedCharger, drivers, vehicles, assignments);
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
                  {selectedCharger.slickChargerId}
                </span>
                <StatusBadge status={effectiveStatus} />
              </div>
              <h2 className="text-xl font-bold text-slate-950 mt-0.5">
                {selectedCharger.brand} {selectedCharger.model}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(selectedCharger)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-950 hover:border-[#C8F23A]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Charger
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(selectedCharger)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>

        <AssetAssignmentBanner
          assetLabel="Charger"
          effectiveStatus={effectiveStatus}
          assignedDriver={assignedDriver}
          assignedVehicle={assignedVehicle}
          assignmentDate={assignmentDate}
        />

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-sm font-bold text-slate-950 mb-4">
            Charger Identification &amp; Technical Specifications
          </h3>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <dt className="text-slate-400">Serial Number</dt>
              <dd className="text-slate-950 font-mono font-semibold mt-0.5">
                {selectedCharger.serialNumber}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Identification No.</dt>
              <dd className="text-slate-700 font-mono mt-0.5">
                {selectedCharger.identificationNumber || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Output Voltage</dt>
              <dd className="text-slate-950 mt-0.5">{selectedCharger.outputVoltage || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Output Current</dt>
              <dd className="text-slate-950 mt-0.5">{selectedCharger.outputCurrent || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Wattage</dt>
              <dd className="text-slate-950 mt-0.5">{selectedCharger.wattage || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Purchase Date</dt>
              <dd className="text-slate-700 mt-0.5">{formatDate(selectedCharger.purchaseDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Warranty Expiry</dt>
              <dd className="text-slate-700 mt-0.5">
                {formatDate(selectedCharger.warrantyExpiryDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Notes</dt>
              <dd className="text-slate-600 mt-0.5">{selectedCharger.additionalNotes || '—'}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">
            Vehicle Assignment &amp; History
          </h3>
          <ComponentAssignmentPanel
            mode="charger"
            charger={selectedCharger}
            vehicles={vehicles}
            batteries={batteries}
            chargers={chargers}
            assignments={assignments}
            drivers={drivers}
            onChanged={onRefresh}
          />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5">
          <h3 className="text-base font-bold text-slate-950 mb-4">Charger Photos &amp; Videos</h3>
          <MediaGallery
            media={selectedCharger.media || []}
            onDeleteMedia={async (mid) => {
              await api.deleteMedia(mid);
              await onRefresh();
            }}
            titlePrefix="Charger"
          />
        </div>

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Charger"
          description={`Are you sure you want to delete ${deleteTarget?.slickChargerId} (${deleteTarget?.serialNumber})?`}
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
              {mode === 'edit' ? `Edit Charger ${selectedCharger?.slickChargerId}` : 'Add New Charger'}
            </h2>
            <p className="text-xs text-slate-500">
              Register charger technical specifications and inspection photos/videos.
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
            1. Charger Information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <FieldLabel label="Charger Brand" required />
              <Input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Slick Power"
                required
              />
            </div>
            <div>
              <FieldLabel label="Charger Model" required />
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. SP-67V-10A"
                required
              />
            </div>
            <div>
              <FieldLabel label="Serial Number" required />
              <Input
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value.toUpperCase())}
                placeholder="Unique serial number"
                required
              />
            </div>
            <div>
              <FieldLabel label="Charger Identification Number" hint="Optional" />
              <Input
                value={identificationNumber}
                onChange={(e) => setIdentificationNumber(e.target.value.toUpperCase())}
                placeholder="Internal hub tag ID"
              />
            </div>
            <div>
              <FieldLabel label="Output Voltage" hint="Optional" />
              <Input
                value={outputVoltage}
                onChange={(e) => setOutputVoltage(e.target.value)}
                placeholder="e.g. 67.2V"
              />
            </div>
            <div>
              <FieldLabel label="Output Current" hint="Optional" />
              <Input
                value={outputCurrent}
                onChange={(e) => setOutputCurrent(e.target.value)}
                placeholder="e.g. 10A"
              />
            </div>
            <div>
              <FieldLabel label="Wattage" hint="Optional" />
              <Input
                value={wattage}
                onChange={(e) => setWattage(e.target.value)}
                placeholder="e.g. 672W"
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
                <FieldLabel label="Charger Status" />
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
                placeholder="Cable condition, connector type, or notes..."
              />
            </div>
          </div>
        </div>

        {/* Charger Media */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-6">
          <h3 className="text-sm font-bold text-[#3F6212] uppercase tracking-wider">
            2. Charger Media – Photos &amp; Videos (Optional)
          </h3>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Photos Section (Optional)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {REQUIRED_CHARGER_PHOTOS.map((slot) => (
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
                label="Charger Back Photograph"
                acceptKind="image"
                items={stagedMedia['back'] || []}
                onAddFiles={(files) => addSlotFiles('back', files, false)}
                onRemoveItem={(lid) => removeSlotItem('back', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('back', lid, f)}
              />
              <SlotDropzone
                label="Charger Side Photograph"
                acceptKind="image"
                items={stagedMedia['side'] || []}
                onAddFiles={(files) => addSlotFiles('side', files, false)}
                onRemoveItem={(lid) => removeSlotItem('side', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('side', lid, f)}
              />
              <SlotDropzone
                label="Charger Connector Photograph"
                acceptKind="image"
                items={stagedMedia['connector'] || []}
                onAddFiles={(files) => addSlotFiles('connector', files, false)}
                onRemoveItem={(lid) => removeSlotItem('connector', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('connector', lid, f)}
              />
              <SlotDropzone
                label="Additional Charger Photographs"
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
                label="Charger Working Condition Video"
                acceptKind="video"
                items={stagedMedia['working_video'] || []}
                onAddFiles={(files) => addSlotFiles('working_video', files, false)}
                onRemoveItem={(lid) => removeSlotItem('working_video', lid)}
                onReplaceItem={(lid, f) => replaceSlotItem('working_video', lid, f)}
              />
              <SlotDropzone
                label="Additional Charger Videos"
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
              ? 'Saving Charger...'
              : mode === 'edit'
              ? 'Save Changes'
              : 'Create Charger'}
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
          <h1 className="text-2xl font-bold text-slate-950">Chargers</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage all chargers registered under Slick Electric.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Charger
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-white shadow-2xs p-4">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Charger ID, brand, model, serial number..."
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
      </div>

      {filteredChargers.length === 0 ? (
        <EmptyState
          icon={<PlugZap className="w-6 h-6" />}
          title="No chargers found"
          description="Register a Slick Electric charger independently or clear your filters."
          actionLabel="+ Add Charger"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Charger ID</th>
                  <th className="py-3.5 px-4 font-semibold">Brand</th>
                  <th className="py-3.5 px-4 font-semibold">Model</th>
                  <th className="py-3.5 px-4 font-semibold">Serial Number</th>
                  <th className="py-3.5 px-4 font-semibold">Output Voltage</th>
                  <th className="py-3.5 px-4 font-semibold">Output Current</th>
                  <th className="py-3.5 px-4 font-semibold">Wattage</th>
                  <th className="py-3.5 px-4 font-semibold">Charger Status</th>
                  <th className="py-3.5 px-4 font-semibold">Assigned To</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredChargers.map((c) => {
                  const { effectiveStatus, assignedDriver, assignedVehicle } =
                    getChargerAssignmentInfo(c, drivers, vehicles, assignments);
                  return (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setMode('detail');
                    }}
                    className="hover:bg-slate-50/70 cursor-pointer"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-[#3F6212]">
                      {c.slickChargerId}
                    </td>
                    <td className="py-3.5 px-4 text-slate-950 font-medium">{c.brand}</td>
                    <td className="py-3.5 px-4 text-slate-700">{c.model}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">{c.serialNumber}</td>
                    <td className="py-3.5 px-4 text-slate-600">{c.outputVoltage || '—'}</td>
                    <td className="py-3.5 px-4 text-slate-600">{c.outputCurrent || '—'}</td>
                    <td className="py-3.5 px-4 text-slate-600">{c.wattage || '—'}</td>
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
                            setSelectedId(c.id);
                            setMode('detail');
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-slate-100"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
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
        title="Delete Charger"
        description={`Are you sure you want to delete ${deleteTarget?.slickChargerId} (${deleteTarget?.serialNumber})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
