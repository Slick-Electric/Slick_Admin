import React from 'react';
import { BatteryCharging, Bike, PlugZap } from 'lucide-react';
import type { Battery, Charger, ComponentAssignment, Driver, Vehicle } from '../../types';
import { VehiclesTab } from './VehiclesTab';
import { ChargersTab } from './ChargersTab';
import { BatteriesTab } from './BatteriesTab';

export type VehicleManagementTab = 'vehicles' | 'chargers' | 'batteries';

interface VehicleManagementViewProps {
  activeTab: VehicleManagementTab;
  onTabChange: (tab: VehicleManagementTab) => void;
  vehicles: Vehicle[];
  chargers: Charger[];
  batteries: Battery[];
  assignments: ComponentAssignment[];
  drivers?: Driver[];
  onRefresh: () => Promise<void>;
}

const TABS: Array<{
  key: VehicleManagementTab;
  label: string;
  icon: React.ReactNode;
}> = [
  { key: 'vehicles', label: 'Vehicles', icon: <Bike className="w-4 h-4" /> },
  { key: 'chargers', label: 'Chargers', icon: <PlugZap className="w-4 h-4" /> },
  { key: 'batteries', label: 'Batteries', icon: <BatteryCharging className="w-4 h-4" /> },
];

export const VehicleManagementView: React.FC<VehicleManagementViewProps> = ({
  activeTab,
  onTabChange,
  vehicles,
  chargers,
  batteries,
  assignments,
  drivers = [],
  onRefresh,
}) => {
  const counts: Record<VehicleManagementTab, number> = {
    vehicles: vehicles.length,
    chargers: chargers.length,
    batteries: batteries.length,
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">Vehicle Management</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Independent registration and lifecycle management for Vehicles, Chargers, and Batteries.
        </p>
      </div>

      {/* Three Clear Horizontal Tabs */}
      <div className="border-b border-slate-200">
        <div className="flex items-center gap-2 overflow-x-auto pb-px">
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => onTabChange(t.key)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-slate-950 text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    active ? 'bg-[#C8F23A] text-slate-950' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {counts[t.key]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Independent Tab Content */}
      {activeTab === 'vehicles' && (
        <VehiclesTab
          vehicles={vehicles}
          batteries={batteries}
          chargers={chargers}
          assignments={assignments}
          drivers={drivers}
          onRefresh={onRefresh}
        />
      )}
      {activeTab === 'chargers' && (
        <ChargersTab
          chargers={chargers}
          vehicles={vehicles}
          batteries={batteries}
          assignments={assignments}
          drivers={drivers}
          onRefresh={onRefresh}
        />
      )}
      {activeTab === 'batteries' && (
        <BatteriesTab
          batteries={batteries}
          vehicles={vehicles}
          chargers={chargers}
          assignments={assignments}
          drivers={drivers}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
};
