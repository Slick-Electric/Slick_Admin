import React from 'react';
import { Bike, CheckCircle2, Phone, UserCheck } from 'lucide-react';
import type { AssetStatus, Driver, Vehicle } from '../../types';
import { StatusBadge, formatDate } from '../ui/Common';

interface AssetAssignmentBannerProps {
  assetLabel: 'Vehicle' | 'Battery' | 'Charger';
  effectiveStatus: AssetStatus;
  assignedDriver: Driver | null;
  assignedVehicle?: Vehicle | null;
  assignmentDate?: string;
}

export const AssetAssignmentBanner: React.FC<AssetAssignmentBannerProps> = ({
  assetLabel,
  effectiveStatus,
  assignedDriver,
  assignedVehicle,
  assignmentDate,
}) => {
  const isAssigned = Boolean(assignedDriver || assignedVehicle || effectiveStatus === 'Assigned');

  return (
    <div
      className={`rounded-2xl border p-5 shadow-2xs ${
        isAssigned
          ? 'border-[#BEF264] bg-[#F7FEE7]/70'
          : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isAssigned
                ? 'bg-[#C8F23A] text-slate-950'
                : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {isAssigned ? (
              <UserCheck className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-950">
                {assetLabel} Assignment Status
              </h3>
              <StatusBadge status={effectiveStatus} />
            </div>
            {!isAssigned && (
              <p className="text-xs text-slate-500 mt-0.5">
                {effectiveStatus === 'Available'
                  ? `Available — Not currently assigned to any driver${
                      assetLabel === 'Vehicle' ? '' : ' or vehicle'
                    }.`
                  : `Currently marked ${effectiveStatus} and not assigned to any driver.`}
              </p>
            )}
            {isAssigned && !assignedDriver && !assignedVehicle && (
              <p className="text-xs text-slate-600 mt-0.5">
                Marked Assigned. No linked driver or vehicle record found.
              </p>
            )}
          </div>
        </div>
        {assignmentDate && (
          <span className="text-xs font-medium text-slate-500">
            Assigned on {formatDate(assignmentDate)}
          </span>
        )}
      </div>

      {isAssigned && (assignedDriver || assignedVehicle) && (
        <div className="mt-4 pt-4 border-t border-slate-200/80 grid grid-cols-1 md:grid-cols-2 gap-3">
          {assignedDriver && (
            <div className="rounded-xl bg-white border border-slate-200/80 p-3.5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#ECFCCB] text-[#3F6212] font-extrabold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                {assignedDriver.profilePhotoUrl ? (
                  <img
                    src={assignedDriver.profilePhotoUrl}
                    alt={assignedDriver.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  assignedDriver.fullName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    Assigned Driver
                  </span>
                  <span className="text-[11px] font-mono font-bold text-[#3F6212]">
                    {assignedDriver.slickDriverId}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-950 truncate">
                  {assignedDriver.fullName}
                </p>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    {assignedDriver.mobileNumber}
                  </span>
                  {(assignedDriver.hubName || assignedDriver.workingCity || assignedDriver.city) && (
                    <span>
                      {assignedDriver.hubName ||
                        assignedDriver.workingCity ||
                        assignedDriver.city}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {assignedVehicle && assetLabel !== 'Vehicle' && (
            <div className="rounded-xl bg-white border border-slate-200/80 p-3.5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <Bike className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    Linked Vehicle
                  </span>
                  <span className="text-[11px] font-mono font-bold text-[#3F6212]">
                    {assignedVehicle.slickVehicleId}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-950 truncate">
                  {assignedVehicle.registrationNumber}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {assignedVehicle.brand} {assignedVehicle.model}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
