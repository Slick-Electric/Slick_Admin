import type {
  AssetStatus,
  Battery,
  Charger,
  ComponentAssignment,
  Driver,
  Vehicle,
} from '../types';

export interface DriverAssignedAssets {
  vehicle: Vehicle | null;
  batteries: Battery[];
  battery: Battery | null;
  batteryLinkedViaVehicle: boolean;
  charger: Charger | null;
  chargerLinkedViaVehicle: boolean;
}

/**
 * Resolves the vehicle, battery(s), and charger assigned to a driver,
 * including components linked via their assigned vehicle when not directly set.
 */
export function resolveDriverAssignedAssets(
  driver: Driver,
  vehicles: Vehicle[],
  batteries: Battery[],
  chargers: Charger[],
  assignments: ComponentAssignment[]
): DriverAssignedAssets {
  const vehicle = driver.assignedVehicleId
    ? vehicles.find((v) => v.id === driver.assignedVehicleId) || null
    : null;

  const directBattery = driver.assignedBatteryId
    ? batteries.find((b) => b.id === driver.assignedBatteryId) || null
    : null;

  const vehicleBatteryAsgs = vehicle
    ? assignments.filter(
        (a) =>
          a.componentType === 'battery' &&
          a.vehicleId === vehicle.id &&
          a.assignmentStatus === 'Active'
      )
    : [];

  const batteryMap = new Map<string, Battery>();
  if (directBattery) batteryMap.set(directBattery.id, directBattery);
  for (const asg of vehicleBatteryAsgs) {
    const found = batteries.find((b) => b.id === asg.componentId);
    if (found) batteryMap.set(found.id, found);
  }
  const resolvedBatteries = Array.from(batteryMap.values());
  const battery = directBattery || resolvedBatteries[0] || null;
  const batteryLinkedViaVehicle = !directBattery && Boolean(battery);

  const directCharger = driver.assignedChargerId
    ? chargers.find((c) => c.id === driver.assignedChargerId) || null
    : null;

  const vehicleChargerAsg = vehicle
    ? assignments.find(
        (a) =>
          a.componentType === 'charger' &&
          a.vehicleId === vehicle.id &&
          a.assignmentStatus === 'Active'
      )
    : undefined;

  const vehicleCharger = vehicleChargerAsg
    ? chargers.find((c) => c.id === vehicleChargerAsg.componentId) || null
    : null;

  const charger = directCharger || vehicleCharger || null;
  const chargerLinkedViaVehicle = !directCharger && Boolean(charger);

  return {
    vehicle,
    batteries: resolvedBatteries,
    battery,
    batteryLinkedViaVehicle,
    charger,
    chargerLinkedViaVehicle,
  };
}

/**
 * Returns vehicles available to assign to `driver`, excluding any vehicle
 * already assigned to another driver (or marked Assigned elsewhere).
 */
export function getAssignableVehiclesForDriver(
  driver: Driver,
  drivers: Driver[],
  vehicles: Vehicle[]
): Vehicle[] {
  const takenByOther = new Set(
    drivers
      .filter((d) => d.id !== driver.id && d.assignedVehicleId)
      .map((d) => d.assignedVehicleId as string)
  );
  return vehicles.filter((v) => {
    if (v.id === driver.assignedVehicleId) return true;
    if (takenByOther.has(v.id)) return false;
    if (v.status === 'Assigned') return false;
    return true;
  });
}

/**
 * Returns batteries available to assign to `driver`, excluding any battery
 * already assigned to another driver (directly or via another driver's vehicle).
 */
export function getAssignableBatteriesForDriver(
  driver: Driver,
  drivers: Driver[],
  batteries: Battery[],
  assignments: ComponentAssignment[]
): Battery[] {
  const takenByOtherDriver = new Set(
    drivers
      .filter((d) => d.id !== driver.id && d.assignedBatteryId)
      .map((d) => d.assignedBatteryId as string)
  );
  const otherDriverVehicles = new Set(
    drivers
      .filter((d) => d.id !== driver.id && d.assignedVehicleId)
      .map((d) => d.assignedVehicleId as string)
  );
  const takenOnOtherVehicle = new Set(
    assignments
      .filter(
        (a) =>
          a.componentType === 'battery' &&
          a.assignmentStatus === 'Active' &&
          (otherDriverVehicles.has(a.vehicleId) || a.vehicleId !== driver.assignedVehicleId)
      )
      .map((a) => a.componentId)
  );

  const currentVehicleBatIds = new Set(
    driver.assignedVehicleId
      ? assignments
          .filter(
            (a) =>
              a.componentType === 'battery' &&
              a.assignmentStatus === 'Active' &&
              a.vehicleId === driver.assignedVehicleId
          )
          .map((a) => a.componentId)
      : []
  );

  return batteries.filter((b) => {
    if (b.id === driver.assignedBatteryId || currentVehicleBatIds.has(b.id)) return true;
    if (takenByOtherDriver.has(b.id)) return false;
    if (takenOnOtherVehicle.has(b.id)) return false;
    if (b.status === 'Assigned') return false;
    return true;
  });
}

/**
 * Returns chargers available to assign to `driver`, excluding any charger
 * already assigned to another driver (directly or via another driver's vehicle).
 */
export function getAssignableChargersForDriver(
  driver: Driver,
  drivers: Driver[],
  chargers: Charger[],
  assignments: ComponentAssignment[]
): Charger[] {
  const takenByOtherDriver = new Set(
    drivers
      .filter((d) => d.id !== driver.id && d.assignedChargerId)
      .map((d) => d.assignedChargerId as string)
  );
  const otherDriverVehicles = new Set(
    drivers
      .filter((d) => d.id !== driver.id && d.assignedVehicleId)
      .map((d) => d.assignedVehicleId as string)
  );
  const takenOnOtherVehicle = new Set(
    assignments
      .filter(
        (a) =>
          a.componentType === 'charger' &&
          a.assignmentStatus === 'Active' &&
          (otherDriverVehicles.has(a.vehicleId) || a.vehicleId !== driver.assignedVehicleId)
      )
      .map((a) => a.componentId)
  );
  const currentVehicleChgIds = new Set(
    driver.assignedVehicleId
      ? assignments
          .filter(
            (a) =>
              a.componentType === 'charger' &&
              a.assignmentStatus === 'Active' &&
              a.vehicleId === driver.assignedVehicleId
          )
          .map((a) => a.componentId)
      : []
  );

  return chargers.filter((c) => {
    if (c.id === driver.assignedChargerId || currentVehicleChgIds.has(c.id)) return true;
    if (takenByOtherDriver.has(c.id)) return false;
    if (takenOnOtherVehicle.has(c.id)) return false;
    if (c.status === 'Assigned') return false;
    return true;
  });
}

export interface VehicleAssignmentInfo {
  effectiveStatus: AssetStatus;
  assignedDriver: Driver | null;
}

export function getVehicleAssignmentInfo(
  vehicle: Vehicle,
  drivers: Driver[]
): VehicleAssignmentInfo {
  const assignedDriver =
    drivers.find((d) => d.assignedVehicleId === vehicle.id) || null;
  const effectiveStatus: AssetStatus = assignedDriver
    ? 'Assigned'
    : vehicle.status === 'Assigned'
      ? 'Available'
      : vehicle.status;
  return { effectiveStatus, assignedDriver };
}

export interface ComponentOwnerInfo {
  effectiveStatus: AssetStatus;
  assignedDriver: Driver | null;
  assignedVehicle: Vehicle | null;
  assignmentDate?: string;
}

export function getBatteryAssignmentInfo(
  battery: Battery,
  drivers: Driver[],
  vehicles: Vehicle[],
  assignments: ComponentAssignment[]
): ComponentOwnerInfo {
  const activeAsg = assignments.find(
    (a) =>
      a.componentType === 'battery' &&
      a.componentId === battery.id &&
      a.assignmentStatus === 'Active'
  );
  const directDriver =
    drivers.find((d) => d.assignedBatteryId === battery.id) || null;
  const asgVehicle = activeAsg
    ? vehicles.find((v) => v.id === activeAsg.vehicleId) || null
    : null;
  const vehicleDriver = asgVehicle
    ? drivers.find((d) => d.assignedVehicleId === asgVehicle.id) || null
    : null;
  const assignedDriver = directDriver || vehicleDriver;
  const assignedVehicle =
    asgVehicle ||
    (directDriver?.assignedVehicleId
      ? vehicles.find((v) => v.id === directDriver.assignedVehicleId) || null
      : null);

  const isAssigned = Boolean(assignedDriver || asgVehicle);
  const effectiveStatus: AssetStatus = isAssigned
    ? 'Assigned'
    : battery.status === 'Assigned'
      ? 'Available'
      : battery.status;

  return {
    effectiveStatus,
    assignedDriver,
    assignedVehicle,
    assignmentDate: activeAsg?.assignmentDate,
  };
}

export function getChargerAssignmentInfo(
  charger: Charger,
  drivers: Driver[],
  vehicles: Vehicle[],
  assignments: ComponentAssignment[]
): ComponentOwnerInfo {
  const activeAsg = assignments.find(
    (a) =>
      a.componentType === 'charger' &&
      a.componentId === charger.id &&
      a.assignmentStatus === 'Active'
  );
  const directDriver =
    drivers.find((d) => d.assignedChargerId === charger.id) || null;
  const asgVehicle = activeAsg
    ? vehicles.find((v) => v.id === activeAsg.vehicleId) || null
    : null;
  const vehicleDriver = asgVehicle
    ? drivers.find((d) => d.assignedVehicleId === asgVehicle.id) || null
    : null;
  const assignedDriver = directDriver || vehicleDriver;
  const assignedVehicle =
    asgVehicle ||
    (directDriver?.assignedVehicleId
      ? vehicles.find((v) => v.id === directDriver.assignedVehicleId) || null
      : null);

  const isAssigned = Boolean(assignedDriver || asgVehicle);
  const effectiveStatus: AssetStatus = isAssigned
    ? 'Assigned'
    : charger.status === 'Assigned'
      ? 'Available'
      : charger.status;

  return {
    effectiveStatus,
    assignedDriver,
    assignedVehicle,
    assignmentDate: activeAsg?.assignmentDate,
  };
}
