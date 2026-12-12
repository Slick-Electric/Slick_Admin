import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Driver,
  ZoneOutAlertRecord,
  ZonePinArea,
  ZoneRecord,
} from '../../types';
import { api } from '../../services/api';
import {
  ConfirmModal,
  EmptyState,
  FieldLabel,
  Input,
  StatusBadge,
  formatDate,
} from '../ui/Common';
import { ZoneMapPreview } from './ZoneMapPreview';

interface ZoneManagementViewProps {
  zones: ZoneRecord[];
  drivers: Driver[];
  zoneAssignments: Record<string, string | string[]>;
  zoneAlerts?: ZoneOutAlertRecord[];
  onResolveZoneAlert?: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

type Mode = 'list' | 'create' | 'edit' | 'detail';

export const ZoneManagementView: React.FC<ZoneManagementViewProps> = ({
  zones,
  drivers,
  zoneAssignments,
  zoneAlerts = [],
  onResolveZoneAlert,
  onRefresh,
}) => {
  const [mode, setMode] = useState<Mode>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Create / Edit state
  const [zoneName, setZoneName] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [previewArea, setPreviewArea] = useState<ZonePinArea | null>(null);
  const [areas, setAreas] = useState<ZonePinArea[]>([]);
  const [lookingUp, setLookingUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ZoneRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedId) || null,
    [zones, selectedId]
  );

  const getDriverZoneIds = (d: Driver): string[] => {
    const toList = (v?: string | string[] | null): string[] => {
      if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean);
      const s = String(v || '').trim();
      return s ? [s] : [];
    };
    const cleanPhone = d.mobileNumber.replace(/\D/g, '').slice(-10);
    return Array.from(
      new Set([
        ...toList(zoneAssignments[d.id]),
        ...(cleanPhone ? toList(zoneAssignments[`phone:${cleanPhone}`]) : []),
        ...(d.assignedZoneIds || []),
        ...(d.assignedZoneId ? [d.assignedZoneId] : []),
      ])
    );
  };

  const countAssignedDrivers = (zoneId: string) => {
    const matchedIds = new Set<string>();
    for (const d of drivers) {
      if (getDriverZoneIds(d).includes(zoneId)) matchedIds.add(d.id);
    }
    return matchedIds.size;
  };

  const filteredZones = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return zones;
    return zones.filter(
      (z) =>
        z.name.toLowerCase().includes(q) ||
        z.code.toLowerCase().includes(q) ||
        (z.city || '').toLowerCase().includes(q) ||
        (z.state || '').toLowerCase().includes(q) ||
        (z.pincodes || []).some((p) => p.includes(q))
    );
  }, [zones, search]);

  const openCreate = () => {
    setSelectedId(null);
    setZoneName('');
    setPinDraft('');
    setPreviewArea(null);
    setAreas([]);
    setFormError(null);
    setMode('create');
  };

  const openEdit = (z: ZoneRecord) => {
    setSelectedId(z.id);
    setZoneName(z.name);
    setPinDraft('');
    setPreviewArea(null);
    setAreas(z.areas || []);
    setFormError(null);
    setMode('edit');
  };

  const handlePinInput = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setPinDraft(clean);
    setFormError(null);
    if (clean.length < 6) {
      setPreviewArea(null);
      return;
    }

    setLookingUp(true);
    try {
      const area = await api.lookupZonePinArea(clean);
      setPreviewArea(area);
      if (!zoneName.trim() && area.city) {
        setZoneName(`${area.city} Zone`);
      }
    } catch (err) {
      setPreviewArea(null);
      setFormError(
        err instanceof Error ? err.message : 'Unable to fetch PIN code map boundary'
      );
    } finally {
      setLookingUp(false);
    }
  };

  const handleAddPreviewPin = () => {
    if (!previewArea) return;
    if (areas.some((a) => a.pinCode === previewArea.pinCode)) {
      setFormError(`PIN ${previewArea.pinCode} is already added to this zone.`);
      return;
    }
    setAreas((prev) => [...prev, previewArea]);
    setPinDraft('');
    setPreviewArea(null);
    setFormError(null);
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let finalAreas = [...areas];
    if (previewArea && !finalAreas.some((a) => a.pinCode === previewArea.pinCode)) {
      finalAreas.push(previewArea);
    }

    if (!zoneName.trim()) {
      setFormError('Zone name is required.');
      return;
    }
    if (finalAreas.length === 0) {
      setFormError('Enter and preview a 6-digit PIN code first.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'edit' && selectedId) {
        await api.updateZone(selectedId, {
          name: zoneName.trim(),
          city: finalAreas[0]?.city,
          state: finalAreas[0]?.state,
          areas: finalAreas,
        });
      } else {
        await api.createZone({
          name: zoneName.trim(),
          city: finalAreas[0]?.city,
          state: finalAreas[0]?.state,
          areas: finalAreas,
        });
      }
      await onRefresh();
      setMode('list');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save zone');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteZone(deleteTarget.id);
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

  // Combined preview areas for map (already-added + currently entered PIN preview)
  const mapPreviewAreas = useMemo(() => {
    if (!previewArea) return areas;
    if (areas.some((a) => a.pinCode === previewArea.pinCode)) return areas;
    return [...areas, previewArea];
  }, [areas, previewArea]);

  // ========================================================================
  // DETAIL VIEW
  // ========================================================================
  if (mode === 'detail' && selectedZone) {
    const assignedDrivers = drivers.filter((d) =>
      getDriverZoneIds(d).includes(selectedZone.id)
    );

    return (
      <div className="space-y-5">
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
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#3F6212]">
                  {selectedZone.code}
                </span>
                <StatusBadge status={selectedZone.isActive ? 'Active' : 'Inactive'} />
              </div>
              <h1 className="text-xl font-bold text-slate-950 mt-0.5">
                {selectedZone.name}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(selectedZone)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-slate-900"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Zone
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(selectedZone)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-950">
                Zone Area Map (Selected PIN Codes Highlighted)
              </h2>
              <p className="text-xs text-slate-500">
                {selectedZone.city || '—'}, {selectedZone.state || 'India'} • PIN Codes:{' '}
                <span className="font-mono font-bold text-slate-800">
                  {selectedZone.pincodes.join(', ')}
                </span>
              </p>
            </div>
          </div>

          <ZoneMapPreview areas={selectedZone.areas || []} height={420} />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
          <h3 className="text-sm font-bold text-slate-950">
            Assigned Drivers ({assignedDrivers.length})
          </h3>
          {assignedDrivers.length === 0 ? (
            <p className="text-xs text-slate-500">
              No drivers assigned to this zone yet. Open Driver Management to assign a driver to this zone.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {assignedDrivers.map((d) => (
                <div
                  key={d.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-bold text-slate-950">{d.fullName}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {d.slickDriverId} • {d.mobileNumber}
                    </p>
                  </div>
                  <StatusBadge status={d.applicationStatus} />
                </div>
              ))}
            </div>
          )}
        </div>

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Zone"
          description={`Delete zone ${deleteTarget?.name} (${deleteTarget?.pincodes.join(', ')})? Drivers assigned to it will be unassigned.`}
          loading={deleting}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    );
  }

  // ========================================================================
  // CREATE / EDIT SINGLE FLOW (Enter PIN Code -> Preview Full Map with Grey Unselected -> Create Zone)
  // ========================================================================
  if (mode === 'create' || mode === 'edit') {
    return (
      <form onSubmit={(e) => void handleSaveZone(e)} className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-950"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-slate-950">
                {mode === 'edit' ? `Edit Zone ${selectedZone?.code}` : 'Create Zone'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter a 6-digit PIN code to preview its live zone area on the full map (unselected areas appear in grey), then create the zone.
              </p>
            </div>
          </div>
        </div>

        {formError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Left Panel: Zone Info & PIN Input */}
          <div className="lg:col-span-1 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div>
              <FieldLabel label="Zone Name" required />
              <Input
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                placeholder="e.g. Tiruvannamalai Central"
                required
              />
            </div>

            <div>
              <FieldLabel
                label="Enter PIN Code"
                hint="6-digit Indian PIN"
                required={areas.length === 0}
              />
              <div className="flex gap-2">
                <Input
                  value={pinDraft}
                  onChange={(e) => void handlePinInput(e.target.value)}
                  placeholder="e.g. 606601"
                  inputMode="numeric"
                  maxLength={6}
                />
                {previewArea && (
                  <button
                    type="button"
                    onClick={handleAddPreviewPin}
                    className="shrink-0 inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add PIN
                  </button>
                )}
              </div>
              {lookingUp && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3F6212]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Loading PIN code boundary on map...
                </p>
              )}
            </div>

            {previewArea && (
              <div className="rounded-xl border border-[#BEF264] bg-[#F7FEE7] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3F6212]">
                    Previewing PIN {previewArea.pinCode}
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-[#4D7C0F]" />
                </div>
                <p className="text-xs text-slate-700 font-medium">
                  {previewArea.city}, {previewArea.state}
                </p>
                <p className="text-[11px] text-slate-500">
                  Highlighted brightly on map; click Add PIN to include multiple PINs or click Create Zone directly.
                </p>
              </div>
            )}

            {/* Added PIN Codes Chips */}
            <div className="space-y-2 pt-1">
              <span className="text-xs font-semibold text-slate-600 block">
                Included PIN Codes ({mapPreviewAreas.length})
              </span>
              {areas.length === 0 && !previewArea ? (
                <p className="text-xs text-slate-400">
                  No PIN codes added yet. Type a 6-digit PIN above to preview it.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {areas.map((a) => (
                    <span
                      key={a.pinCode}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ECFCCB] border border-[#BEF264] text-xs font-bold text-[#3F6212]"
                    >
                      <MapPin className="w-3 h-3" />
                      {a.pinCode}
                      <button
                        type="button"
                        onClick={() =>
                          setAreas((prev) =>
                            prev.filter((item) => item.pinCode !== a.pinCode)
                          )
                        }
                        className="ml-0.5 text-slate-600 hover:text-red-600"
                        title="Remove PIN"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || lookingUp || mapPreviewAreas.length === 0}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
              >
                {saving
                  ? 'Saving Zone...'
                  : mode === 'edit'
                  ? 'Save Zone'
                  : 'Create Zone'}
              </button>
            </div>
          </div>

          {/* Right Panel: Full Map Preview (Selected PIN clear, Unselected greyed) */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950">
                  Live PIN Code Map Preview
                </h2>
                <p className="text-xs text-slate-500">
                  Selected PIN area stays brightly highlighted; all unselected areas on the map are shaded grey.
                </p>
              </div>
            </div>

            <ZoneMapPreview areas={mapPreviewAreas} height={470} />
          </div>
        </div>
      </form>
    );
  }

  // ========================================================================
  // LIST VIEW
  // ========================================================================
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Zone Management</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Create PIN code operating zones and assign them to Slick drivers.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-sm font-bold transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Zone
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search zone name, code, city, or 6-digit PIN..."
            className="pl-10"
          />
        </div>
      </div>

      {zoneAlerts.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-white shadow-2xs overflow-hidden">
          <div className="px-4 py-3 bg-red-50 border-b border-red-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-red-600" />
              <h2 className="text-sm font-bold text-red-900">
                Driver Zone-Out Alerts ({zoneAlerts.filter((a) => a.status === 'Active').length} Active)
              </h2>
            </div>
            <span className="text-[11px] text-red-700 font-medium">
              Logged automatically when a driver exits assigned PIN boundaries
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Date &amp; Time</th>
                  <th className="py-2.5 px-4 font-semibold">Driver</th>
                  <th className="py-2.5 px-4 font-semibold">Vehicle</th>
                  <th className="py-2.5 px-4 font-semibold">Allowed Zones</th>
                  <th className="py-2.5 px-4 font-semibold">GPS Location</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {zoneAlerts.slice(0, 20).map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                      {new Date(a.triggeredAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-950">{a.driverName}</p>
                      <p className="text-[11px] text-slate-500">
                        {a.driverPhone}
                        {a.slickDriverId ? ` • ${a.slickDriverId}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">
                      {a.vehicleRegNo || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <p className="font-semibold">
                        {a.zoneNames.join(', ') || '—'}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        PINs: {a.pincodes.join(', ') || '—'}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                      {a.lat.toFixed(5)}, {a.lng.toFixed(5)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          a.status === 'Active'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {a.status === 'Active' && onResolveZoneAlert ? (
                        <button
                          type="button"
                          onClick={() => void onResolveZoneAlert(a.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                        >
                          Resolve
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {a.resolvedAt
                            ? new Date(a.resolvedAt).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Closed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {filteredZones.length === 0 ? (
        <EmptyState
          icon={<MapPin className="w-6 h-6" />}
          title="No zones created yet"
          description="Create an operating zone by entering a 6-digit PIN code and previewing its highlighted boundary on the map."
          actionLabel="+ Create Zone"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">Zone ID</th>
                  <th className="py-3.5 px-4 font-semibold">Zone Name</th>
                  <th className="py-3.5 px-4 font-semibold">PIN Codes</th>
                  <th className="py-3.5 px-4 font-semibold">City / State</th>
                  <th className="py-3.5 px-4 font-semibold">Drivers</th>
                  <th className="py-3.5 px-4 font-semibold">Created</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredZones.map((z) => (
                  <tr key={z.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#3F6212]">
                      {z.code}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-slate-950">
                      {z.name}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {(z.pincodes || []).map((p) => (
                          <span
                            key={p}
                            className="px-2 py-0.5 rounded-full bg-[#ECFCCB] text-[#3F6212] font-mono font-bold text-[11px]"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {[z.city, z.state].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-800">
                      {countAssignedDrivers(z.id)} driver(s)
                    </td>
                    <td className="py-3.5 px-4 text-slate-500">
                      {formatDate(z.createdAt)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(z.id);
                            setMode('detail');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Map
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(z)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:border-slate-900 text-slate-600"
                          title="Edit zone"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(z)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:border-red-300 text-slate-500 hover:text-red-600"
                          title="Delete zone"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Zone"
        description={`Delete zone "${deleteTarget?.name}"?`}
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
