import React, { useState } from 'react';
import { History, Link2, RefreshCw, Unlink } from 'lucide-react';
import type { Battery, Charger, ComponentAssignment, Driver, Vehicle } from '../../types';
import { api } from '../../services/api';
import { Select, StatusBadge, formatDate } from '../ui/Common';

interface ComponentAssignmentPanelProps {
  mode: 'vehicle' | 'battery' | 'charger';
  vehicle?: Vehicle;
  battery?: Battery;
  charger?: Charger;
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  assignments: ComponentAssignment[];
  drivers?: Driver[];
  onChanged: () => Promise<void>;
}

export const ComponentAssignmentPanel: React.FC<ComponentAssignmentPanelProps> = ({
  mode,
  vehicle,
  battery,
  charger,
  vehicles,
  batteries,
  chargers,
  assignments,
  drivers = [],
  onChanged,
}) => {
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedBatteryId, setSelectedBatteryId] = useState('');
  const [selectedChargerId, setSelectedChargerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAssign = async (componentType: 'battery' | 'charger', componentId: string, vehicleId: string) => {
    if (!componentId || !vehicleId) return;
    setBusy(true);
    setError(null);
    try {
      await api.assignComponent({ componentType, componentId, vehicleId });
      setSelectedVehicleId('');
      setSelectedBatteryId('');
      setSelectedChargerId('');
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Assignment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (componentType: 'battery' | 'charger', componentId: string, vehicleId?: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.removeComponent({ componentType, componentId, vehicleId });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Removal failed');
    } finally {
      setBusy(false);
    }
  };

  const relevantHistory = assignments.filter((a) => {
    if (mode === 'vehicle' && vehicle) return a.vehicleId === vehicle.id || a.previousVehicleId === vehicle.id;
    if (mode === 'battery' && battery) return a.componentType === 'battery' && a.componentId === battery.id;
    if (mode === 'charger' && charger) return a.componentType === 'charger' && a.componentId === charger.id;
    return false;
  });

  const activeBatteryAsg =
    mode === 'vehicle' && vehicle
      ? assignments.find((a) => a.componentType === 'battery' && a.vehicleId === vehicle.id && a.assignmentStatus === 'Active')
      : mode === 'battery' && battery
      ? assignments.find((a) => a.componentType === 'battery' && a.componentId === battery.id && a.assignmentStatus === 'Active')
      : undefined;

  const activeChargerAsg =
    mode === 'vehicle' && vehicle
      ? assignments.find((a) => a.componentType === 'charger' && a.vehicleId === vehicle.id && a.assignmentStatus === 'Active')
      : mode === 'charger' && charger
      ? assignments.find((a) => a.componentType === 'charger' && a.componentId === charger.id && a.assignmentStatus === 'Active')
      : undefined;

  const getVehicleLabel = (id?: string) => {
    if (!id) return '—';
    const v = vehicles.find((item) => item.id === id);
    return v ? `${v.slickVehicleId} (${v.registrationNumber})` : id;
  };

  const getComponentLabel = (type: 'battery' | 'charger', id: string) => {
    if (type === 'battery') {
      const b = batteries.find((item) => item.id === id);
      return b ? `${b.slickBatteryId} • ${b.serialNumber}` : id;
    }
    const c = chargers.find((item) => item.id === id);
    return c ? `${c.slickChargerId} • ${c.serialNumber}` : id;
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {mode === 'vehicle' && vehicle && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Assigned Battery Card */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-slate-900">Assigned Battery</h4>
              <StatusBadge status={activeBatteryAsg ? 'Assigned' : 'Available'} />
            </div>
            {activeBatteryAsg ? (
              <div className="space-y-2">
                {(() => {
                  const bat = batteries.find((b) => b.id === activeBatteryAsg.componentId);
                  return (
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-semibold text-slate-900">
                        {bat?.slickBatteryId} — {bat?.brand} {bat?.model}
                      </p>
                      <p>Serial: {bat?.serialNumber}</p>
                      {bat?.bmsMacAddress && (
                        <p className="text-[#3F6212] font-mono font-semibold">
                          JBD BMS MAC: {bat.bmsMacAddress}
                        </p>
                      )}
                      <p className="text-slate-500">Assigned: {formatDate(activeBatteryAsg.assignmentDate)}</p>
                    </div>
                  );
                })()}
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemove('battery', activeBatteryAsg.componentId, vehicle.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Remove Battery
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 mb-3">No battery currently linked to this vehicle.</p>
            )}

            <div className="mt-3 pt-3 border-t border-slate-200 flex gap-2">
              <Select
                value={selectedBatteryId}
                onChange={(e) => setSelectedBatteryId(e.target.value)}
              >
                <option value="">
                  {activeBatteryAsg ? 'Replace with battery...' : 'Assign a battery...'}
                </option>
                {batteries
                  .filter((b) => b.id !== activeBatteryAsg?.componentId && b.status !== 'Inactive')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.slickBatteryId} — {b.serialNumber} ({b.status})
                    </option>
                  ))}
              </Select>
              <button
                type="button"
                disabled={busy || !selectedBatteryId}
                onClick={() => handleAssign('battery', selectedBatteryId, vehicle.id)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-40"
              >
                {activeBatteryAsg ? <RefreshCw className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                {activeBatteryAsg ? 'Replace' : 'Assign'}
              </button>
            </div>
          </div>

          {/* Assigned Charger Card */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-slate-900">Assigned Charger</h4>
              <StatusBadge status={activeChargerAsg ? 'Assigned' : 'Available'} />
            </div>
            {activeChargerAsg ? (
              <div className="space-y-2">
                {(() => {
                  const chg = chargers.find((c) => c.id === activeChargerAsg.componentId);
                  return (
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-semibold text-slate-900">
                        {chg?.slickChargerId} — {chg?.brand} {chg?.model}
                      </p>
                      <p>Serial: {chg?.serialNumber}</p>
                      <p className="text-slate-500">Assigned: {formatDate(activeChargerAsg.assignmentDate)}</p>
                    </div>
                  );
                })()}
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemove('charger', activeChargerAsg.componentId, vehicle.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Remove Charger
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 mb-3">No charger currently linked to this vehicle.</p>
            )}

            <div className="mt-3 pt-3 border-t border-slate-200 flex gap-2">
              <Select
                value={selectedChargerId}
                onChange={(e) => setSelectedChargerId(e.target.value)}
              >
                <option value="">
                  {activeChargerAsg ? 'Replace with charger...' : 'Assign a charger...'}
                </option>
                {chargers
                  .filter((c) => c.id !== activeChargerAsg?.componentId && c.status !== 'Inactive')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.slickChargerId} — {c.serialNumber} ({c.status})
                    </option>
                  ))}
              </Select>
              <button
                type="button"
                disabled={busy || !selectedChargerId}
                onClick={() => handleAssign('charger', selectedChargerId, vehicle.id)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-40"
              >
                {activeChargerAsg ? <RefreshCw className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                {activeChargerAsg ? 'Replace' : 'Assign'}
              </button>
            </div>
          </div>
        </div>
      )}

      {(mode === 'battery' || mode === 'charger') && (() => {
        const activeAsg = mode === 'battery' ? activeBatteryAsg : activeChargerAsg;
        const compId = mode === 'battery' ? battery?.id : charger?.id;
        const directDriver = compId
          ? drivers.find((d) =>
              mode === 'battery'
                ? d.assignedBatteryId === compId
                : d.assignedChargerId === compId
            ) || null
          : null;
        const vehicleDriver = activeAsg
          ? drivers.find((d) => d.assignedVehicleId === activeAsg.vehicleId) || null
          : null;
        const ownerDriver = directDriver || vehicleDriver;

        return (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Current Vehicle &amp; Driver Assignment</h4>
              {activeAsg ? (
                <div className="text-xs text-slate-600 mt-1 space-y-0.5">
                  <p>
                    Assigned to vehicle{' '}
                    <span className="font-semibold text-[#3F6212]">
                      {getVehicleLabel(activeAsg.vehicleId)}
                    </span>{' '}
                    since {formatDate(activeAsg.assignmentDate)}
                  </p>
                  {ownerDriver && (
                    <p>
                      Driver:{' '}
                      <span className="font-semibold text-slate-900">
                        {ownerDriver.fullName} ({ownerDriver.slickDriverId})
                      </span>
                    </p>
                  )}
                </div>
              ) : ownerDriver ? (
                <p className="text-xs text-slate-600 mt-1">
                  Assigned directly to driver{' '}
                  <span className="font-semibold text-[#3F6212]">
                    {ownerDriver.fullName} ({ownerDriver.slickDriverId})
                  </span>
                </p>
              ) : (
                <p className="text-xs text-slate-500 mt-1">Currently unassigned (Available).</p>
              )}
            </div>

            {((mode === 'battery' && activeBatteryAsg && battery) ||
              (mode === 'charger' && activeChargerAsg && charger)) && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleRemove(
                    mode,
                    mode === 'battery' ? battery!.id : charger!.id,
                    mode === 'battery' ? activeBatteryAsg?.vehicleId : activeChargerAsg?.vehicleId
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
              >
                <Unlink className="w-3.5 h-3.5" />
                Remove from Vehicle
              </button>
            )}
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row gap-2.5">
            <Select
              value={selectedVehicleId}
              onChange={(e) => setSelectedVehicleId(e.target.value)}
            >
              <option value="">
                {activeAsg
                  ? 'Reassign / Replace onto another vehicle...'
                  : 'Assign to a vehicle...'}
              </option>
              {vehicles
                .filter((v) => v.id !== activeAsg?.vehicleId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                  </option>
                ))}
            </Select>
            <button
              type="button"
              disabled={busy || !selectedVehicleId}
              onClick={() =>
                handleAssign(
                  mode,
                  mode === 'battery' ? battery!.id : charger!.id,
                  selectedVehicleId
                )
              }
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-40"
            >
              <Link2 className="w-3.5 h-3.5" />
              {activeAsg ? 'Reassign Vehicle' : 'Assign to Vehicle'}
            </button>
          </div>
        </div>
        );
      })()}

      {/* Assignment History */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex items-center gap-2 mb-3">
          <History className="w-4 h-4 text-[#4D7C0F]" />
          <h4 className="text-sm font-bold text-slate-900">Assignment History</h4>
        </div>

        {relevantHistory.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No assignment history recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  {mode === 'vehicle' && <th className="py-2 pr-4 font-semibold">Component</th>}
                  <th className="py-2 pr-4 font-semibold">Assigned Vehicle</th>
                  <th className="py-2 pr-4 font-semibold">Previously Assigned Vehicle</th>
                  <th className="py-2 pr-4 font-semibold">Assignment Date</th>
                  <th className="py-2 pr-4 font-semibold">Replacement Date</th>
                  <th className="py-2 pr-4 font-semibold">Removal Date</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {relevantHistory.map((row) => (
                  <tr key={row.id}>
                    {mode === 'vehicle' && (
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        <span className="uppercase text-[10px] font-bold text-[#3F6212] mr-1.5">
                          {row.componentType}
                        </span>
                        {getComponentLabel(row.componentType, row.componentId)}
                      </td>
                    )}
                    <td className="py-2.5 pr-4 text-slate-800">{getVehicleLabel(row.vehicleId)}</td>
                    <td className="py-2.5 pr-4 text-slate-500">
                      {getVehicleLabel(row.previousVehicleId)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">{formatDate(row.assignmentDate)}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{formatDate(row.replacementDate)}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{formatDate(row.removalDate)}</td>
                    <td className="py-2.5">
                      <StatusBadge status={row.assignmentStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
