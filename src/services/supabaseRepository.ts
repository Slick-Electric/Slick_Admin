import { getSupabaseClient, SUPABASE_BUCKETS } from '../lib/supabase';
import type {
  AppReleaseConfig,
  AssetStatus,
  Battery,
  Charger,
  ComponentAssignment,
  DepositSettings,
  DepositStatus,
  Driver,
  DriverDocType,
  DriverDocument,
  DriverRequestRecord,
  DriverRequestStatus,
  DriverSubscription,
  LeaveOdoStage,
  DriverUpdatePayload,
  MediaRecord,
  PlanFrequency,
  StaffAccount,
  SubscriptionPlan,
  SyncedDriverPayload,
  TermsSettings,
  Vehicle,
  ZoneOutAlertRecord,
  ZonePinArea,
  ZoneRecord,
} from '../types';
import { computePenaltyAmount, round2 } from '../utils/billing';
import { isDriverKycApproved } from '../utils/kyc';

export class SupabaseSchemaMissingError extends Error {
  constructor(message = 'Supabase tables are not created yet. Run 001_slick_admin_schema.sql in your Supabase SQL Editor.') {
    super(message);
    this.name = 'SupabaseSchemaMissingError';
  }
}

function assertSupabase() {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured in .env');
  return sb;
}

function handleSbError(error: { code?: string; message: string } | null): void {
  if (!error) return;
  if (error.code === 'PGRST205' || /relation .* does not exist/i.test(error.message)) {
    throw new SupabaseSchemaMissingError();
  }
  if (error.code === 'PGRST204' || error.message.includes('schema cache')) {
    throw new Error(
      `Supabase schema update needed (${error.message}). Run 002_email_and_deposit.sql and 003_billing_and_subscriptions.sql in your Supabase SQL Editor.`
    );
  }
  throw new Error(error.message);
}

async function createSignedUrl(bucket: string, storagePath?: string | null): Promise<string | undefined> {
  if (!storagePath) return undefined;
  const sb = assertSupabase();
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(storagePath, 3600);
  if (error || !data?.signedUrl) return undefined;
  return data.signedUrl;
}

async function generateNextCode(table: string, column: string, prefix: string): Promise<string> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from(table)
    .select(column)
    .order('created_at', { ascending: false })
    .limit(50);
  handleSbError(error);
  let maxNum = 0;
  for (const row of (data || []) as unknown as Record<string, string>[]) {
    const val = row[column] || '';
    const m = val.match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

function normalizePhone10(raw = ''): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

// ============================================================================
// MEDIA UPLOAD & DELETE (PRIVATE BUCKETS + SIGNED URLS)
// ============================================================================
export async function sbUploadMediaFile(
  file: File,
  assetType: 'vehicle' | 'charger' | 'battery' | 'driver',
  assetId: string,
  slot: string,
  onProgress?: (pct: number) => void
): Promise<MediaRecord> {
  const sb = assertSupabase();
  const bucket = SUPABASE_BUCKETS[assetType];
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${assetId}/${slot}-${Date.now()}-${safeName}`;

  const resolvedMime =
    file.type ||
    (/\.(mov|qt)$/i.test(file.name)
      ? 'video/quicktime'
      : /\.webm$/i.test(file.name)
        ? 'video/webm'
        : /\.mp4$/i.test(file.name)
          ? 'video/mp4'
          : 'application/octet-stream');

  onProgress?.(20);
  const { error: uploadErr } = await sb.storage.from(bucket).upload(storagePath, file, {
    contentType: resolvedMime,
    upsert: false,
  });
  if (uploadErr) {
    const msg = uploadErr.message || 'Upload failed';
    if (/maximum allowed size|too large|payload too large|entity too large/i.test(msg)) {
      throw new Error(
        `Supabase Storage rejected this ${(file.size / (1024 * 1024)).toFixed(1)} MB file (${msg}). Raise the limit in Supabase Dashboard → Storage → Settings (Pro plan), or compress the video below 50 MB on the Free plan.`
      );
    }
    throw new Error(msg);
  }
  onProgress?.(80);

  const mimeType = resolvedMime;
  const mediaType: MediaRecord['mediaType'] = mimeType.startsWith('video/')
    ? 'video'
    : mimeType.startsWith('image/')
    ? 'image'
    : 'document';

  const signedUrl = await createSignedUrl(bucket, storagePath);

  if (assetType === 'driver') {
    onProgress?.(100);
    return {
      id: `doc-${Date.now()}`,
      assetType: 'driver',
      assetId,
      slot,
      mediaType,
      originalFilename: file.name,
      storagePath,
      mimeType,
      fileSizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
      url: signedUrl,
    };
  }

  // If this is vehicle insurance document, attach to vehicle_insurance
  if (assetType === 'vehicle' && slot === 'insurance_document') {
    await sb
      .from('vehicle_insurance')
      .update({ document_path: storagePath, document_filename: file.name })
      .eq('vehicle_id', assetId);
  }

  const table =
    assetType === 'vehicle'
      ? 'vehicle_media'
      : assetType === 'charger'
      ? 'charger_media'
      : 'battery_media';
  const fkCol =
    assetType === 'vehicle' ? 'vehicle_id' : assetType === 'charger' ? 'charger_id' : 'battery_id';

  const { data: inserted, error: dbErr } = await sb
    .from(table)
    .insert({
      [fkCol]: assetId,
      slot,
      media_type: mediaType,
      original_filename: file.name,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size_bytes: file.size,
    })
    .select('*')
    .single();
  handleSbError(dbErr);
  onProgress?.(100);

  return {
    id: inserted.id,
    assetType,
    assetId,
    slot: inserted.slot,
    mediaType: inserted.media_type,
    originalFilename: inserted.original_filename,
    storagePath: inserted.storage_path,
    mimeType: inserted.mime_type,
    fileSizeBytes: Number(inserted.file_size_bytes || file.size),
    uploadedAt: inserted.uploaded_at,
    url: signedUrl,
  };
}

export async function sbDeleteMedia(mediaId: string): Promise<void> {
  const sb = assertSupabase();
  const configs: Array<{ table: string; bucket: string }> = [
    { table: 'vehicle_media', bucket: SUPABASE_BUCKETS.vehicle },
    { table: 'charger_media', bucket: SUPABASE_BUCKETS.charger },
    { table: 'battery_media', bucket: SUPABASE_BUCKETS.battery },
  ];

  for (const cfg of configs) {
    const { data } = await sb.from(cfg.table).select('id, storage_path').eq('id', mediaId).maybeSingle();
    if (data) {
      if (data.storage_path) {
        await sb.storage.from(cfg.bucket).remove([data.storage_path]);
      }
      const { error } = await sb.from(cfg.table).delete().eq('id', mediaId);
      handleSbError(error);
      return;
    }
  }
}

// ============================================================================
// VEHICLES
// ============================================================================
export async function sbGetVehicles(): Promise<Vehicle[]> {
  const sb = assertSupabase();
  const { data: rows, error } = await sb
    .from('vehicles')
    .select('*, vehicle_gps(*), vehicle_insurance(*), vehicle_media(*)')
    .order('created_at', { ascending: false });
  handleSbError(error);

  const result: Vehicle[] = [];
  for (const r of rows || []) {
    const gpsRow = Array.isArray(r.vehicle_gps) ? r.vehicle_gps[0] : r.vehicle_gps;
    const insRow = Array.isArray(r.vehicle_insurance) ? r.vehicle_insurance[0] : r.vehicle_insurance;
    const mediaRows = (r.vehicle_media || []) as Array<Record<string, unknown>>;

    const media: MediaRecord[] = [];
    for (const m of mediaRows) {
      if (m.slot === 'insurance_document') continue;
      media.push({
        id: String(m.id),
        assetType: 'vehicle',
        assetId: r.id,
        slot: String(m.slot),
        mediaType: m.media_type as MediaRecord['mediaType'],
        originalFilename: String(m.original_filename),
        storagePath: String(m.storage_path),
        mimeType: String(m.mime_type || ''),
        fileSizeBytes: Number(m.file_size_bytes || 0),
        uploadedAt: String(m.uploaded_at || r.created_at),
        url: await createSignedUrl(SUPABASE_BUCKETS.vehicle, String(m.storage_path)),
      });
    }

    let insDocUrl: string | undefined;
    if (insRow?.document_path) {
      insDocUrl = await createSignedUrl(SUPABASE_BUCKETS.vehicle, insRow.document_path);
    }

    result.push({
      id: r.id,
      slickVehicleId: r.slick_vehicle_id,
      registrationNumber: r.registration_number,
      chassisNumber: r.chassis_number,
      engineNumber: r.engine_number,
      brand: r.brand,
      model: r.model,
      variant: r.variant || '',
      manufacturingYear: r.manufacturing_year,
      colour: r.colour || '',
      fuelType: r.fuel_type || 'Battery',
      engineCapacityCc: r.engine_capacity_cc ?? undefined,
      isGpsInstalled: r.is_gps_installed,
      gps: gpsRow
        ? {
            gpsBrand: gpsRow.gps_brand || '',
            deviceImei: gpsRow.device_imei || '',
            simNumber: gpsRow.sim_number || '',
            installationDate: gpsRow.installation_date || '',
          }
        : undefined,
      hasInsurance: r.has_insurance,
      insurance: insRow
        ? {
            provider: insRow.provider || '',
            policyNumber: insRow.policy_number || '',
            insuranceType: insRow.insurance_type || '',
            policyStartDate: insRow.policy_start_date || '',
            policyExpiryDate: insRow.policy_expiry_date || '',
            documentPath: insRow.document_path || undefined,
            documentFilename: insRow.document_filename || undefined,
            documentUrl: insDocUrl,
          }
        : undefined,
      purchaseDate: r.purchase_date,
      currentOdometerKm: Number(r.current_odometer_km || 0),
      lastServiceDate: r.last_service_date || '',
      pucCertificateNumber: r.puc_certificate_number || '',
      pucExpiryDate: r.puc_expiry_date || '',
      additionalNotes: r.additional_notes || '',
      status: r.status as AssetStatus,
      media,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }
  return result;
}

export async function sbCreateVehicle(payload: Partial<Vehicle>): Promise<Vehicle> {
  const sb = assertSupabase();
  const slickVehicleId = await generateNextCode('vehicles', 'slick_vehicle_id', 'SLK-VEH');
  const { data: v, error } = await sb
    .from('vehicles')
    .insert({
      slick_vehicle_id: slickVehicleId,
      registration_number: String(payload.registrationNumber || '').toUpperCase(),
      chassis_number: String(payload.chassisNumber || '').toUpperCase(),
      engine_number: String(payload.engineNumber || '').toUpperCase(),
      brand: payload.brand,
      model: payload.model,
      variant: payload.variant || null,
      manufacturing_year: Number(payload.manufacturingYear),
      colour: payload.colour || null,
      fuel_type: payload.fuelType || 'Battery',
      engine_capacity_cc: payload.engineCapacityCc || null,
      is_gps_installed: Boolean(payload.isGpsInstalled),
      has_insurance: Boolean(payload.hasInsurance),
      purchase_date: payload.purchaseDate,
      current_odometer_km: Number(payload.currentOdometerKm || 0),
      last_service_date: payload.lastServiceDate || null,
      puc_certificate_number: payload.pucCertificateNumber || null,
      puc_expiry_date: payload.pucExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: 'Available',
    })
    .select('*')
    .single();
  handleSbError(error);

  if (payload.isGpsInstalled && payload.gps) {
    await sb.from('vehicle_gps').insert({
      vehicle_id: v.id,
      gps_brand: payload.gps.gpsBrand || null,
      device_imei: payload.gps.deviceImei || null,
      sim_number: payload.gps.simNumber || null,
      installation_date: payload.gps.installationDate || null,
    });
  }

  if (payload.hasInsurance && payload.insurance) {
    await sb.from('vehicle_insurance').insert({
      vehicle_id: v.id,
      provider: payload.insurance.provider || null,
      policy_number: payload.insurance.policyNumber || null,
      insurance_type: payload.insurance.insuranceType || null,
      policy_start_date: payload.insurance.policyStartDate || null,
      policy_expiry_date: payload.insurance.policyExpiryDate || null,
    });
  }

  const all = await sbGetVehicles();
  return all.find((item) => item.id === v.id)!;
}

export async function sbUpdateVehicle(id: string, payload: Partial<Vehicle>): Promise<Vehicle> {
  const sb = assertSupabase();
  const { error } = await sb
    .from('vehicles')
    .update({
      registration_number: payload.registrationNumber?.toUpperCase(),
      chassis_number: payload.chassisNumber?.toUpperCase(),
      engine_number: payload.engineNumber?.toUpperCase(),
      brand: payload.brand,
      model: payload.model,
      variant: payload.variant || null,
      manufacturing_year: payload.manufacturingYear ? Number(payload.manufacturingYear) : undefined,
      colour: payload.colour || null,
      fuel_type: payload.fuelType,
      engine_capacity_cc: payload.engineCapacityCc ?? null,
      is_gps_installed: payload.isGpsInstalled,
      has_insurance: payload.hasInsurance,
      purchase_date: payload.purchaseDate,
      current_odometer_km:
        payload.currentOdometerKm !== undefined ? Number(payload.currentOdometerKm) : undefined,
      last_service_date: payload.lastServiceDate || null,
      puc_certificate_number: payload.pucCertificateNumber || null,
      puc_expiry_date: payload.pucExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: payload.status,
    })
    .eq('id', id);
  handleSbError(error);

  if (payload.isGpsInstalled && payload.gps) {
    await sb.from('vehicle_gps').upsert(
      {
        vehicle_id: id,
        gps_brand: payload.gps.gpsBrand || null,
        device_imei: payload.gps.deviceImei || null,
        sim_number: payload.gps.simNumber || null,
        installation_date: payload.gps.installationDate || null,
      },
      { onConflict: 'vehicle_id' }
    );
  } else if (payload.isGpsInstalled === false) {
    await sb.from('vehicle_gps').delete().eq('vehicle_id', id);
  }

  if (payload.hasInsurance && payload.insurance) {
    await sb.from('vehicle_insurance').upsert(
      {
        vehicle_id: id,
        provider: payload.insurance.provider || null,
        policy_number: payload.insurance.policyNumber || null,
        insurance_type: payload.insurance.insuranceType || null,
        policy_start_date: payload.insurance.policyStartDate || null,
        policy_expiry_date: payload.insurance.policyExpiryDate || null,
      },
      { onConflict: 'vehicle_id' }
    );
  } else if (payload.hasInsurance === false) {
    await sb.from('vehicle_insurance').delete().eq('vehicle_id', id);
  }

  const all = await sbGetVehicles();
  return all.find((item) => item.id === id)!;
}

export async function sbDeleteVehicle(id: string): Promise<void> {
  const sb = assertSupabase();
  // Safely unlink active battery & charger assignments before deleting vehicle
  const { data: batAsgs } = await sb
    .from('battery_assignments')
    .select('id, battery_id')
    .eq('vehicle_id', id)
    .eq('assignment_status', 'Active');
  for (const a of batAsgs || []) {
    await sb
      .from('battery_assignments')
      .update({ assignment_status: 'Removed', removal_date: new Date().toISOString() })
      .eq('id', a.id);
    await sb.from('batteries').update({ status: 'Available' }).eq('id', a.battery_id);
  }

  const { data: chgAsgs } = await sb
    .from('charger_assignments')
    .select('id, charger_id')
    .eq('vehicle_id', id)
    .eq('assignment_status', 'Active');
  for (const a of chgAsgs || []) {
    await sb
      .from('charger_assignments')
      .update({ assignment_status: 'Removed', removal_date: new Date().toISOString() })
      .eq('id', a.id);
    await sb.from('chargers').update({ status: 'Available' }).eq('id', a.charger_id);
  }

  // Delete vehicle media from storage
  const { data: med } = await sb.from('vehicle_media').select('storage_path').eq('vehicle_id', id);
  const paths = (med || []).map((m) => m.storage_path).filter(Boolean);
  if (paths.length > 0) await sb.storage.from(SUPABASE_BUCKETS.vehicle).remove(paths);

  const { error } = await sb.from('vehicles').delete().eq('id', id);
  handleSbError(error);
}

// ============================================================================
// CHARGERS
// ============================================================================
export async function sbGetChargers(): Promise<Charger[]> {
  const sb = assertSupabase();
  const { data: rows, error } = await sb
    .from('chargers')
    .select('*, charger_media(*)')
    .order('created_at', { ascending: false });
  handleSbError(error);

  const result: Charger[] = [];
  for (const r of rows || []) {
    const media: MediaRecord[] = [];
    for (const m of (r.charger_media || []) as Array<Record<string, unknown>>) {
      media.push({
        id: String(m.id),
        assetType: 'charger',
        assetId: r.id,
        slot: String(m.slot),
        mediaType: m.media_type as MediaRecord['mediaType'],
        originalFilename: String(m.original_filename),
        storagePath: String(m.storage_path),
        mimeType: String(m.mime_type || ''),
        fileSizeBytes: Number(m.file_size_bytes || 0),
        uploadedAt: String(m.uploaded_at || r.created_at),
        url: await createSignedUrl(SUPABASE_BUCKETS.charger, String(m.storage_path)),
      });
    }
    result.push({
      id: r.id,
      slickChargerId: r.slick_charger_id,
      brand: r.brand,
      model: r.model,
      serialNumber: r.serial_number,
      identificationNumber: r.identification_number || '',
      outputVoltage: r.output_voltage || '',
      outputCurrent: r.output_current || '',
      wattage: r.wattage || '',
      purchaseDate: r.purchase_date || '',
      warrantyExpiryDate: r.warranty_expiry_date || '',
      additionalNotes: r.additional_notes || '',
      status: r.status as AssetStatus,
      media,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }
  return result;
}

export async function sbCreateCharger(payload: Partial<Charger>): Promise<Charger> {
  const sb = assertSupabase();
  const slickChargerId = await generateNextCode('chargers', 'slick_charger_id', 'SLK-CHG');
  const { data: c, error } = await sb
    .from('chargers')
    .insert({
      slick_charger_id: slickChargerId,
      brand: payload.brand,
      model: payload.model,
      serial_number: String(payload.serialNumber || '').toUpperCase(),
      identification_number: payload.identificationNumber ? payload.identificationNumber.toUpperCase() : null,
      output_voltage: payload.outputVoltage || null,
      output_current: payload.outputCurrent || null,
      wattage: payload.wattage || null,
      purchase_date: payload.purchaseDate || null,
      warranty_expiry_date: payload.warrantyExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: 'Available',
    })
    .select('*')
    .single();
  handleSbError(error);
  const all = await sbGetChargers();
  return all.find((item) => item.id === c.id)!;
}

export async function sbUpdateCharger(id: string, payload: Partial<Charger>): Promise<Charger> {
  const sb = assertSupabase();
  const { error } = await sb
    .from('chargers')
    .update({
      brand: payload.brand,
      model: payload.model,
      serial_number: payload.serialNumber?.toUpperCase(),
      identification_number: payload.identificationNumber ? payload.identificationNumber.toUpperCase() : null,
      output_voltage: payload.outputVoltage || null,
      output_current: payload.outputCurrent || null,
      wattage: payload.wattage || null,
      purchase_date: payload.purchaseDate || null,
      warranty_expiry_date: payload.warrantyExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: payload.status,
    })
    .eq('id', id);
  handleSbError(error);
  const all = await sbGetChargers();
  return all.find((item) => item.id === id)!;
}

export async function sbDeleteCharger(id: string): Promise<void> {
  const sb = assertSupabase();
  const { data: med } = await sb.from('charger_media').select('storage_path').eq('charger_id', id);
  const paths = (med || []).map((m) => m.storage_path).filter(Boolean);
  if (paths.length > 0) await sb.storage.from(SUPABASE_BUCKETS.charger).remove(paths);
  const { error } = await sb.from('chargers').delete().eq('id', id);
  handleSbError(error);
}

// ============================================================================
// BATTERIES
// ============================================================================
export async function sbGetBatteries(): Promise<Battery[]> {
  const sb = assertSupabase();
  const { data: rows, error } = await sb
    .from('batteries')
    .select('*, battery_media(*)')
    .order('created_at', { ascending: false });
  handleSbError(error);

  const result: Battery[] = [];
  for (const r of rows || []) {
    const media: MediaRecord[] = [];
    for (const m of (r.battery_media || []) as Array<Record<string, unknown>>) {
      media.push({
        id: String(m.id),
        assetType: 'battery',
        assetId: r.id,
        slot: String(m.slot),
        mediaType: m.media_type as MediaRecord['mediaType'],
        originalFilename: String(m.original_filename),
        storagePath: String(m.storage_path),
        mimeType: String(m.mime_type || ''),
        fileSizeBytes: Number(m.file_size_bytes || 0),
        uploadedAt: String(m.uploaded_at || r.created_at),
        url: await createSignedUrl(SUPABASE_BUCKETS.battery, String(m.storage_path)),
      });
    }
    result.push({
      id: r.id,
      slickBatteryId: r.slick_battery_id,
      brand: r.brand,
      model: r.model,
      serialNumber: r.serial_number,
      identificationNumber: r.identification_number || '',
      bmsMacAddress: r.bms_mac_address || '',
      voltage: r.voltage || '',
      capacityAh: r.capacity_ah || '',
      chemistry: r.chemistry || '',
      manufacturingDate: r.manufacturing_date || '',
      purchaseDate: r.purchase_date || '',
      warrantyExpiryDate: r.warranty_expiry_date || '',
      additionalNotes: r.additional_notes || '',
      status: r.status as AssetStatus,
      media,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }
  return result;
}

export async function sbCreateBattery(payload: Partial<Battery>): Promise<Battery> {
  const sb = assertSupabase();
  const slickBatteryId = await generateNextCode('batteries', 'slick_battery_id', 'SLK-BAT');
  const { data: b, error } = await sb
    .from('batteries')
    .insert({
      slick_battery_id: slickBatteryId,
      brand: payload.brand,
      model: payload.model,
      serial_number: String(payload.serialNumber || '').toUpperCase(),
      identification_number: payload.identificationNumber ? payload.identificationNumber.toUpperCase() : null,
      bms_mac_address: payload.bmsMacAddress ? payload.bmsMacAddress.toUpperCase() : null,
      voltage: payload.voltage || null,
      capacity_ah: payload.capacityAh || null,
      chemistry: payload.chemistry || null,
      manufacturing_date: payload.manufacturingDate || null,
      purchase_date: payload.purchaseDate || null,
      warranty_expiry_date: payload.warrantyExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: 'Available',
    })
    .select('*')
    .single();
  handleSbError(error);
  const all = await sbGetBatteries();
  return all.find((item) => item.id === b.id)!;
}

export async function sbUpdateBattery(id: string, payload: Partial<Battery>): Promise<Battery> {
  const sb = assertSupabase();
  const { error } = await sb
    .from('batteries')
    .update({
      brand: payload.brand,
      model: payload.model,
      serial_number: payload.serialNumber?.toUpperCase(),
      identification_number: payload.identificationNumber ? payload.identificationNumber.toUpperCase() : null,
      bms_mac_address: payload.bmsMacAddress ? payload.bmsMacAddress.toUpperCase() : null,
      voltage: payload.voltage || null,
      capacity_ah: payload.capacityAh || null,
      chemistry: payload.chemistry || null,
      manufacturing_date: payload.manufacturingDate || null,
      purchase_date: payload.purchaseDate || null,
      warranty_expiry_date: payload.warrantyExpiryDate || null,
      additional_notes: payload.additionalNotes || null,
      status: payload.status,
    })
    .eq('id', id);
  handleSbError(error);
  const all = await sbGetBatteries();
  return all.find((item) => item.id === id)!;
}

export async function sbDeleteBattery(id: string): Promise<void> {
  const sb = assertSupabase();
  const { data: med } = await sb.from('battery_media').select('storage_path').eq('battery_id', id);
  const paths = (med || []).map((m) => m.storage_path).filter(Boolean);
  if (paths.length > 0) await sb.storage.from(SUPABASE_BUCKETS.battery).remove(paths);
  const { error } = await sb.from('batteries').delete().eq('id', id);
  handleSbError(error);
}

// ============================================================================
// COMPONENT ASSIGNMENTS
// ============================================================================
export async function sbGetAssignments(): Promise<ComponentAssignment[]> {
  const sb = assertSupabase();
  const [{ data: batRows, error: e1 }, { data: chgRows, error: e2 }] = await Promise.all([
    sb.from('battery_assignments').select('*').order('created_at', { ascending: false }),
    sb.from('charger_assignments').select('*').order('created_at', { ascending: false }),
  ]);
  handleSbError(e1);
  handleSbError(e2);

  const list: ComponentAssignment[] = [
    ...(batRows || []).map((r) => ({
      id: r.id,
      componentType: 'battery' as const,
      componentId: r.battery_id,
      vehicleId: r.vehicle_id,
      previousVehicleId: r.previous_vehicle_id || undefined,
      assignmentDate: r.assignment_date,
      replacementDate: r.replacement_date || undefined,
      removalDate: r.removal_date || undefined,
      assignmentStatus: r.assignment_status,
      notes: r.notes || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
    ...(chgRows || []).map((r) => ({
      id: r.id,
      componentType: 'charger' as const,
      componentId: r.charger_id,
      vehicleId: r.vehicle_id,
      previousVehicleId: r.previous_vehicle_id || undefined,
      assignmentDate: r.assignment_date,
      replacementDate: r.replacement_date || undefined,
      removalDate: r.removal_date || undefined,
      assignmentStatus: r.assignment_status,
      notes: r.notes || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  ];

  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return list;
}

export async function sbAssignComponent(payload: {
  componentType: 'battery' | 'charger';
  componentId: string;
  vehicleId: string;
  notes?: string;
}): Promise<ComponentAssignment> {
  const sb = assertSupabase();
  const isBat = payload.componentType === 'battery';
  const asgTable = isBat ? 'battery_assignments' : 'charger_assignments';
  const compTable = isBat ? 'batteries' : 'chargers';
  const fkCol = isBat ? 'battery_id' : 'charger_id';
  const now = new Date().toISOString();

  // Close previous active assignment for this component
  const { data: prevCompAsg } = await sb
    .from(asgTable)
    .select('id, vehicle_id')
    .eq(fkCol, payload.componentId)
    .eq('assignment_status', 'Active')
    .maybeSingle();

  if (prevCompAsg) {
    await sb
      .from(asgTable)
      .update({ assignment_status: 'Replaced', replacement_date: now })
      .eq('id', prevCompAsg.id);
  }

  // Close previous active component on this vehicle
  const { data: prevVehAsg } = await sb
    .from(asgTable)
    .select(`id, ${fkCol}`)
    .eq('vehicle_id', payload.vehicleId)
    .eq('assignment_status', 'Active')
    .neq(fkCol, payload.componentId)
    .maybeSingle();

  if (prevVehAsg) {
    await sb
      .from(asgTable)
      .update({ assignment_status: 'Replaced', replacement_date: now })
      .eq('id', prevVehAsg.id);
    const oldCompId = (prevVehAsg as unknown as Record<string, string>)[fkCol];
    if (oldCompId) await sb.from(compTable).update({ status: 'Available' }).eq('id', oldCompId);
  }

  const { data: created, error } = await sb
    .from(asgTable)
    .insert({
      [fkCol]: payload.componentId,
      vehicle_id: payload.vehicleId,
      previous_vehicle_id: prevCompAsg?.vehicle_id || null,
      assignment_date: now,
      assignment_status: 'Active',
      notes: payload.notes || null,
    })
    .select('*')
    .single();
  handleSbError(error);

  await sb.from(compTable).update({ status: 'Assigned' }).eq('id', payload.componentId);

  // Sync driver assigned to this vehicle
  await sb
    .from('drivers')
    .update(
      isBat
        ? { assigned_battery_id: payload.componentId, last_app_sync_at: now }
        : { assigned_charger_id: payload.componentId, last_app_sync_at: now }
    )
    .eq('assigned_vehicle_id', payload.vehicleId);

  return {
    id: created.id,
    componentType: payload.componentType,
    componentId: payload.componentId,
    vehicleId: created.vehicle_id,
    previousVehicleId: created.previous_vehicle_id || undefined,
    assignmentDate: created.assignment_date,
    assignmentStatus: created.assignment_status,
    notes: created.notes || undefined,
    createdAt: created.created_at,
    updatedAt: created.updated_at,
  };
}

export async function sbRemoveComponent(payload: {
  componentType: 'battery' | 'charger';
  componentId: string;
  vehicleId?: string;
}): Promise<void> {
  const sb = assertSupabase();
  const isBat = payload.componentType === 'battery';
  const asgTable = isBat ? 'battery_assignments' : 'charger_assignments';
  const compTable = isBat ? 'batteries' : 'chargers';
  const fkCol = isBat ? 'battery_id' : 'charger_id';
  const now = new Date().toISOString();

  let q = sb
    .from(asgTable)
    .update({ assignment_status: 'Removed', removal_date: now })
    .eq(fkCol, payload.componentId)
    .eq('assignment_status', 'Active');
  if (payload.vehicleId) q = q.eq('vehicle_id', payload.vehicleId);
  await q;

  await sb.from(compTable).update({ status: 'Available' }).eq('id', payload.componentId);
  await sb
    .from('drivers')
    .update(isBat ? { assigned_battery_id: null, last_app_sync_at: now } : { assigned_charger_id: null, last_app_sync_at: now })
    .eq(isBat ? 'assigned_battery_id' : 'assigned_charger_id', payload.componentId);
}

// ============================================================================
// DRIVERS & JBD SMART BMS SYNC
// ============================================================================
const DOC_TYPES: DriverDocType[] = [
  'aadhaar_card',
  'pan_card',
  'address_proof',
  'driving_licence',
  'profile_selfie',
  'delivery_company_id',
];

async function hydrateDriverRow(r: Record<string, unknown>): Promise<Driver> {
  const docRows = (r.driver_documents || []) as Array<Record<string, unknown>>;
  const documents = {} as Record<DriverDocType, DriverDocument>;

  for (const dt of DOC_TYPES) {
    const found = docRows.find((d) => d.doc_type === dt);
    const sp = found?.storage_path ? String(found.storage_path) : undefined;
    documents[dt] = {
      id: found ? String(found.id) : `doc-${dt}`,
      driverId: String(r.id),
      docType: dt,
      originalFilename: found?.original_filename ? String(found.original_filename) : undefined,
      storagePath: sp,
      mimeType: found?.mime_type ? String(found.mime_type) : undefined,
      fileSizeBytes: found?.file_size_bytes ? Number(found.file_size_bytes) : undefined,
      url: sp ? await createSignedUrl(SUPABASE_BUCKETS.driver, sp) : undefined,
      verificationStatus: (found?.verification_status as DriverDocument['verificationStatus']) || 'Not Uploaded',
      rejectionReason: found?.rejection_reason ? String(found.rejection_reason) : undefined,
      uploadedAt: found?.uploaded_at ? String(found.uploaded_at) : undefined,
    };
  }

  const profilePhotoPath = r.profile_photo_path ? String(r.profile_photo_path) : undefined;
  const profilePhotoUrl =
    (profilePhotoPath
      ? await createSignedUrl(SUPABASE_BUCKETS.driver, profilePhotoPath)
      : undefined) || documents.profile_selfie?.url;

  return {
    id: String(r.id),
    slickDriverId: String(r.slick_driver_id),
    applicationId: String(r.application_id),
    fullName: String(r.full_name),
    mobileNumber: String(r.mobile_number),
    otpVerified: Boolean(r.otp_verified),
    email: r.email ? String(r.email) : '',
    emailVerified: Boolean(r.email_verified),
    alternateMobile: r.alternate_mobile ? String(r.alternate_mobile) : '',
    dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : '',
    gender: (r.gender as Driver['gender']) || '',
    profilePhotoPath,
    profilePhotoUrl,
    residentialAddress: r.residential_address ? String(r.residential_address) : '',
    pinCode: r.pin_code ? String(r.pin_code) : '',
    state: r.state ? String(r.state) : '',
    city: r.city ? String(r.city) : '',
    emergencyContactName: r.emergency_contact_name ? String(r.emergency_contact_name) : '',
    emergencyContactNumber: r.emergency_contact_number ? String(r.emergency_contact_number) : '',
    currentlyWorking: (r.currently_working as Driver['currentlyWorking']) || 'Yes',
    deliveryCompany: r.delivery_company ? String(r.delivery_company) : '',
    otherCompanyName: r.other_company_name ? String(r.other_company_name) : '',
    employeePartnerId: r.employee_partner_id ? String(r.employee_partner_id) : '',
    employmentType: (r.employment_type as Driver['employmentType']) || '',
    jobRole: (r.job_role as Driver['jobRole']) || '',
    workingSince: r.working_since ? String(r.working_since) : '',
    totalDeliveryExperience: r.total_delivery_experience ? String(r.total_delivery_experience) : '',
    workingPinCode: r.working_pin_code ? String(r.working_pin_code) : '',
    workingState: r.working_state ? String(r.working_state) : '',
    workingCity: r.working_city ? String(r.working_city) : '',
    hubName: r.hub_name ? String(r.hub_name) : '',
    hubBranchId: r.hub_branch_id ? String(r.hub_branch_id) : '',
    hubAddress: r.hub_address ? String(r.hub_address) : '',
    workingAreaLocality: r.working_area_locality ? String(r.working_area_locality) : '',
    preferredDeliveryArea: r.preferred_delivery_area ? String(r.preferred_delivery_area) : '',
    hubContactNumber: r.hub_contact_number ? String(r.hub_contact_number) : '',
    deliveryWorkType: (r.delivery_work_type as Driver['deliveryWorkType']) || '',
    avgDailyDistanceKm: r.avg_daily_distance_km !== null && r.avg_daily_distance_km !== undefined ? Number(r.avg_daily_distance_km) : '',
    avgWorkingHours: r.avg_working_hours !== null && r.avg_working_hours !== undefined ? Number(r.avg_working_hours) : '',
    workingDaysPerWeek: r.working_days_per_week !== null && r.working_days_per_week !== undefined ? Number(r.working_days_per_week) : '',
    preferredShift: (r.preferred_shift as Driver['preferredShift']) || '',
    drivingExperience: r.driving_experience ? String(r.driving_experience) : '',
    hasValidDl: Boolean(r.has_valid_dl),
    dlNumber: r.dl_number ? String(r.dl_number) : '',
    dlExpiryDate: r.dl_expiry_date ? String(r.dl_expiry_date) : '',
    currentVehicleType: (r.current_vehicle_type as Driver['currentVehicleType']) || '',
    documents,
    acceptedTerms: Boolean(r.accepted_terms),
    acceptedPrivacy: Boolean(r.accepted_privacy),
    applicationStatus: r.application_status as Driver['applicationStatus'],
    depositAmountInr:
      r.deposit_amount_inr !== null && r.deposit_amount_inr !== undefined
        ? Number(r.deposit_amount_inr)
        : 0,
    depositStatus: (r.deposit_status as DepositStatus) || 'Pending',
    depositPaymentMethod: r.deposit_payment_method ? String(r.deposit_payment_method) : '',
    depositTransactionRef: r.deposit_transaction_ref ? String(r.deposit_transaction_ref) : '',
    depositPaidAt: r.deposit_paid_at ? String(r.deposit_paid_at) : undefined,
    depositNotes: r.deposit_notes ? String(r.deposit_notes) : '',
    liveMapUrl: r.live_map_url ? String(r.live_map_url) : '',
    assignedVehicleId: r.assigned_vehicle_id ? String(r.assigned_vehicle_id) : undefined,
    assignedBatteryId: r.assigned_battery_id ? String(r.assigned_battery_id) : undefined,
    assignedChargerId: r.assigned_charger_id ? String(r.assigned_charger_id) : undefined,
    subscription: (r.subscription as Driver['subscription']) || null,
    lastAppSyncAt: r.last_app_sync_at ? String(r.last_app_sync_at) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function sbGetDrivers(): Promise<Driver[]> {
  const sb = assertSupabase();
  const { data: rows, error } = await sb
    .from('drivers')
    .select('*, driver_documents(*)')
    .order('created_at', { ascending: false });
  handleSbError(error);
  const res: Driver[] = [];
  for (const r of rows || []) {
    res.push(await hydrateDriverRow(r));
  }
  return res;
}

export async function sbCreateDriver(payload: Partial<Driver>): Promise<Driver> {
  const sb = assertSupabase();
  const cleanPhone = normalizePhone10(payload.mobileNumber || '');
  const formattedPhone = `+91 ${cleanPhone}`;
  const cleanEmail = (payload.email || '').trim().toLowerCase();

  if (cleanPhone.length === 10) {
    const { data: dupPhone, error: phoneErr } = await sb
      .from('drivers')
      .select('id, slick_driver_id, mobile_number')
      .ilike('mobile_number', `%${cleanPhone}`)
      .limit(1);
    handleSbError(phoneErr);
    if (dupPhone && dupPhone.length > 0) {
      throw new Error(
        `A driver with mobile ${formattedPhone} is already registered (${dupPhone[0].slick_driver_id}).`
      );
    }
  }

  if (cleanEmail) {
    const { data: dupEmail, error: emailErr } = await sb
      .from('drivers')
      .select('id, slick_driver_id, email')
      .ilike('email', cleanEmail)
      .limit(1);
    handleSbError(emailErr);
    if (dupEmail && dupEmail.length > 0) {
      throw new Error(
        `A driver with email ${cleanEmail} is already registered (${dupEmail[0].slick_driver_id}).`
      );
    }
  }

  const slickDriverId = await generateNextCode('drivers', 'slick_driver_id', 'SLK-DRV');
  const applicationId = await generateNextCode('drivers', 'application_id', 'SLK-APP-2026');
  const now = new Date().toISOString();

  const { data: d, error } = await sb
    .from('drivers')
    .insert({
      slick_driver_id: slickDriverId,
      application_id: applicationId,
      full_name: payload.fullName,
      mobile_number: formattedPhone,
      otp_verified: Boolean(payload.otpVerified),
      email: payload.email || null,
      email_verified: Boolean(payload.emailVerified),
      alternate_mobile: payload.alternateMobile || null,
      date_of_birth: payload.dateOfBirth || null,
      gender: payload.gender || null,
      profile_photo_path: payload.profilePhotoPath || null,
      residential_address: payload.residentialAddress || null,
      pin_code: payload.pinCode || null,
      state: payload.state || null,
      city: payload.city || null,
      emergency_contact_name: payload.emergencyContactName || null,
      emergency_contact_number: payload.emergencyContactNumber || null,
      currently_working: payload.currentlyWorking || null,
      delivery_company: payload.deliveryCompany || null,
      other_company_name: payload.otherCompanyName || null,
      employee_partner_id: payload.employeePartnerId || null,
      employment_type: payload.employmentType || null,
      job_role: payload.jobRole || null,
      working_since: payload.workingSince || null,
      total_delivery_experience: payload.totalDeliveryExperience || null,
      working_pin_code: payload.workingPinCode || null,
      working_state: payload.workingState || null,
      working_city: payload.workingCity || null,
      hub_name: payload.hubName || null,
      hub_branch_id: payload.hubBranchId || null,
      hub_address: payload.hubAddress || null,
      working_area_locality: payload.workingAreaLocality || null,
      preferred_delivery_area: payload.preferredDeliveryArea || null,
      hub_contact_number: payload.hubContactNumber || null,
      delivery_work_type: payload.deliveryWorkType || null,
      avg_daily_distance_km: payload.avgDailyDistanceKm === '' ? null : payload.avgDailyDistanceKm ?? null,
      avg_working_hours: payload.avgWorkingHours === '' ? null : payload.avgWorkingHours ?? null,
      working_days_per_week: payload.workingDaysPerWeek === '' ? null : payload.workingDaysPerWeek ?? null,
      preferred_shift: payload.preferredShift || null,
      driving_experience: payload.drivingExperience || null,
      has_valid_dl: Boolean(payload.hasValidDl),
      dl_number: payload.dlNumber || null,
      dl_expiry_date: payload.dlExpiryDate || null,
      current_vehicle_type: payload.currentVehicleType || null,
      accepted_terms: Boolean(payload.acceptedTerms),
      accepted_privacy: Boolean(payload.acceptedPrivacy),
      application_status: payload.applicationStatus || 'Registration Completed',
      deposit_amount_inr: payload.depositAmountInr ?? 5000,
      deposit_status: payload.depositStatus || 'Pending',
      subscription: payload.subscription ?? null,
      live_map_url: payload.liveMapUrl || null,
      last_app_sync_at: now,
    })
    .select('*')
    .single();
  handleSbError(error);

  const docRows = DOC_TYPES.map((dt) => {
    const doc = payload.documents?.[dt];
    return {
      driver_id: d.id,
      doc_type: dt,
      original_filename: doc?.originalFilename || null,
      storage_path: doc?.storagePath || null,
      mime_type: doc?.mimeType || null,
      file_size_bytes: doc?.fileSizeBytes || null,
      verification_status: doc?.storagePath ? doc.verificationStatus || 'Uploaded' : 'Not Uploaded',
      uploaded_at: doc?.storagePath ? doc.uploadedAt || now : null,
    };
  });
  await sb.from('driver_documents').insert(docRows);

  const all = await sbGetDrivers();
  return all.find((item) => item.id === d.id)!;
}

async function syncDriverAssignedAsset(opts: {
  sb: ReturnType<typeof assertSupabase>;
  driverId: string;
  label: string;
  driverCol: 'assigned_vehicle_id' | 'assigned_battery_id' | 'assigned_charger_id';
  assetTable: 'vehicles' | 'batteries' | 'chargers';
  asgTable?: 'battery_assignments' | 'charger_assignments';
  asgCol?: 'battery_id' | 'charger_id';
  prevId?: string | null;
  nextId: string | null;
}): Promise<void> {
  const { sb, driverId, label, driverCol, assetTable, asgTable, asgCol, prevId, nextId } = opts;
  if (nextId && nextId !== prevId) {
    const { data: conflict } = await sb
      .from('drivers')
      .select('id, full_name, slick_driver_id')
      .eq(driverCol, nextId)
      .neq('id', driverId)
      .limit(1)
      .maybeSingle();
    if (conflict) {
      throw new Error(
        `${label} is already assigned to ${conflict.full_name} (${conflict.slick_driver_id}).`
      );
    }
  }
  if (prevId && prevId !== nextId) {
    let stillHeld = false;
    if (asgTable && asgCol) {
      const { data: activeAsg } = await sb
        .from(asgTable)
        .select('id')
        .eq(asgCol, prevId)
        .eq('assignment_status', 'Active')
        .limit(1)
        .maybeSingle();
      if (activeAsg) stillHeld = true;
    }
    if (!stillHeld) {
      await sb.from(assetTable).update({ status: 'Available' }).eq('id', prevId).eq('status', 'Assigned');
    }
  }
  if (nextId) {
    await sb.from(assetTable).update({ status: 'Assigned' }).eq('id', nextId);
  }
}

export async function sbUpdateDriver(id: string, payload: DriverUpdatePayload): Promise<Driver> {
  const sb = assertSupabase();
  const now = new Date().toISOString();

  const { data: existing } = await sb
    .from('drivers')
    .select('assigned_vehicle_id, assigned_battery_id, assigned_charger_id, has_valid_dl, currently_working, driver_documents(*)')
    .eq('id', id)
    .single();

  const assigningNewVeh = Boolean(
    'assignedVehicleId' in payload &&
      payload.assignedVehicleId &&
      payload.assignedVehicleId !== (existing?.assigned_vehicle_id ? String(existing.assigned_vehicle_id) : '')
  );
  const assigningNewBat = Boolean(
    'assignedBatteryId' in payload &&
      payload.assignedBatteryId &&
      payload.assignedBatteryId !== (existing?.assigned_battery_id ? String(existing.assigned_battery_id) : '')
  );
  const assigningNewChg = Boolean(
    'assignedChargerId' in payload &&
      payload.assignedChargerId &&
      payload.assignedChargerId !== (existing?.assigned_charger_id ? String(existing.assigned_charger_id) : '')
  );
  if (assigningNewVeh || assigningNewBat || assigningNewChg) {
    const existingHydrated = existing ? await hydrateDriverRow(existing as Record<string, unknown>) : null;
    const mergedDocs = payload.documents
      ? { ...(existingHydrated?.documents || {}), ...payload.documents }
      : existingHydrated?.documents;
    const kycReady = isDriverKycApproved({
      hasValidDl: payload.hasValidDl ?? existingHydrated?.hasValidDl ?? false,
      currentlyWorking: payload.currentlyWorking ?? existingHydrated?.currentlyWorking,
      documents: (mergedDocs || {}) as Driver['documents'],
    });
    if (!kycReady) {
      throw new Error(
        'Approve all required KYC documents before assigning a vehicle, battery, or charger.'
      );
    }
  }

  const updateFields: Record<string, unknown> = { last_app_sync_at: now };
  if (payload.applicationStatus !== undefined) updateFields.application_status = payload.applicationStatus;
  // Step 1: Personal
  if (payload.fullName !== undefined) updateFields.full_name = payload.fullName;
  if (payload.mobileNumber !== undefined) updateFields.mobile_number = payload.mobileNumber;
  if (payload.otpVerified !== undefined) updateFields.otp_verified = Boolean(payload.otpVerified);
  if (payload.email !== undefined) updateFields.email = payload.email || null;
  if (payload.emailVerified !== undefined) updateFields.email_verified = Boolean(payload.emailVerified);
  if (payload.alternateMobile !== undefined) updateFields.alternate_mobile = payload.alternateMobile || null;
  if (payload.dateOfBirth !== undefined) updateFields.date_of_birth = payload.dateOfBirth || null;
  if (payload.gender !== undefined) updateFields.gender = payload.gender || null;
  if (payload.profilePhotoPath !== undefined) updateFields.profile_photo_path = payload.profilePhotoPath || null;
  if (payload.residentialAddress !== undefined) updateFields.residential_address = payload.residentialAddress || null;
  if (payload.pinCode !== undefined) updateFields.pin_code = payload.pinCode || null;
  if (payload.state !== undefined) updateFields.state = payload.state || null;
  if (payload.city !== undefined) updateFields.city = payload.city || null;
  if (payload.emergencyContactName !== undefined) updateFields.emergency_contact_name = payload.emergencyContactName || null;
  if (payload.emergencyContactNumber !== undefined) updateFields.emergency_contact_number = payload.emergencyContactNumber || null;
  // Step 2: Employment
  if (payload.currentlyWorking !== undefined) updateFields.currently_working = payload.currentlyWorking || null;
  if (payload.deliveryCompany !== undefined) updateFields.delivery_company = payload.deliveryCompany || null;
  if (payload.otherCompanyName !== undefined) updateFields.other_company_name = payload.otherCompanyName || null;
  if (payload.employeePartnerId !== undefined) updateFields.employee_partner_id = payload.employeePartnerId || null;
  if (payload.employmentType !== undefined) updateFields.employment_type = payload.employmentType || null;
  if (payload.jobRole !== undefined) updateFields.job_role = payload.jobRole || null;
  if (payload.workingSince !== undefined) updateFields.working_since = payload.workingSince || null;
  if (payload.totalDeliveryExperience !== undefined) updateFields.total_delivery_experience = payload.totalDeliveryExperience || null;
  // Step 3: Working Location
  if (payload.workingPinCode !== undefined) updateFields.working_pin_code = payload.workingPinCode || null;
  if (payload.workingState !== undefined) updateFields.working_state = payload.workingState || null;
  if (payload.workingCity !== undefined) updateFields.working_city = payload.workingCity || null;
  if (payload.hubName !== undefined) updateFields.hub_name = payload.hubName || null;
  if (payload.hubBranchId !== undefined) updateFields.hub_branch_id = payload.hubBranchId || null;
  if (payload.hubAddress !== undefined) updateFields.hub_address = payload.hubAddress || null;
  if (payload.workingAreaLocality !== undefined) updateFields.working_area_locality = payload.workingAreaLocality || null;
  if (payload.preferredDeliveryArea !== undefined) updateFields.preferred_delivery_area = payload.preferredDeliveryArea || null;
  if (payload.hubContactNumber !== undefined) updateFields.hub_contact_number = payload.hubContactNumber || null;
  // Step 4: Delivery Work
  if (payload.deliveryWorkType !== undefined) updateFields.delivery_work_type = payload.deliveryWorkType || null;
  if (payload.avgDailyDistanceKm !== undefined) {
    updateFields.avg_daily_distance_km =
      payload.avgDailyDistanceKm === '' || payload.avgDailyDistanceKm === null
        ? null
        : Number(payload.avgDailyDistanceKm);
  }
  if (payload.avgWorkingHours !== undefined) {
    updateFields.avg_working_hours =
      payload.avgWorkingHours === '' || payload.avgWorkingHours === null
        ? null
        : Number(payload.avgWorkingHours);
  }
  if (payload.workingDaysPerWeek !== undefined) {
    updateFields.working_days_per_week =
      payload.workingDaysPerWeek === '' || payload.workingDaysPerWeek === null
        ? null
        : Number(payload.workingDaysPerWeek);
  }
  if (payload.preferredShift !== undefined) updateFields.preferred_shift = payload.preferredShift || null;
  // Step 5: Driving & Vehicle
  if (payload.drivingExperience !== undefined) updateFields.driving_experience = payload.drivingExperience || null;
  if (payload.hasValidDl !== undefined) updateFields.has_valid_dl = Boolean(payload.hasValidDl);
  if (payload.dlNumber !== undefined) updateFields.dl_number = payload.dlNumber || null;
  if (payload.dlExpiryDate !== undefined) updateFields.dl_expiry_date = payload.dlExpiryDate || null;
  if (payload.currentVehicleType !== undefined) updateFields.current_vehicle_type = payload.currentVehicleType || null;
  // Step 7: Terms
  if (payload.acceptedTerms !== undefined) updateFields.accepted_terms = Boolean(payload.acceptedTerms);
  if (payload.acceptedPrivacy !== undefined) updateFields.accepted_privacy = Boolean(payload.acceptedPrivacy);
  if ('assignedVehicleId' in payload) {
    const nextVeh = payload.assignedVehicleId ? String(payload.assignedVehicleId).trim() : null;
    await syncDriverAssignedAsset({
      sb,
      driverId: id,
      label: 'Vehicle',
      driverCol: 'assigned_vehicle_id',
      assetTable: 'vehicles',
      prevId: existing?.assigned_vehicle_id ? String(existing.assigned_vehicle_id) : null,
      nextId: nextVeh,
    });
    updateFields.assigned_vehicle_id = nextVeh;
  }
  if ('assignedBatteryId' in payload) {
    const nextBat = payload.assignedBatteryId ? String(payload.assignedBatteryId).trim() : null;
    await syncDriverAssignedAsset({
      sb,
      driverId: id,
      label: 'Battery',
      driverCol: 'assigned_battery_id',
      assetTable: 'batteries',
      asgTable: 'battery_assignments',
      asgCol: 'battery_id',
      prevId: existing?.assigned_battery_id ? String(existing.assigned_battery_id) : null,
      nextId: nextBat,
    });
    updateFields.assigned_battery_id = nextBat;
  }
  if ('assignedChargerId' in payload) {
    const nextChg = payload.assignedChargerId ? String(payload.assignedChargerId).trim() : null;
    await syncDriverAssignedAsset({
      sb,
      driverId: id,
      label: 'Charger',
      driverCol: 'assigned_charger_id',
      assetTable: 'chargers',
      asgTable: 'charger_assignments',
      asgCol: 'charger_id',
      prevId: existing?.assigned_charger_id ? String(existing.assigned_charger_id) : null,
      nextId: nextChg,
    });
    updateFields.assigned_charger_id = nextChg;
  }
  if (payload.depositAmountInr !== undefined) updateFields.deposit_amount_inr = payload.depositAmountInr;
  if (payload.depositStatus !== undefined) updateFields.deposit_status = payload.depositStatus;
  if (payload.depositPaymentMethod !== undefined) updateFields.deposit_payment_method = payload.depositPaymentMethod || null;
  if (payload.depositTransactionRef !== undefined) updateFields.deposit_transaction_ref = payload.depositTransactionRef || null;
  if (payload.depositPaidAt !== undefined) updateFields.deposit_paid_at = payload.depositPaidAt || null;
  if (payload.depositNotes !== undefined) updateFields.deposit_notes = payload.depositNotes || null;
  if ('subscription' in payload) updateFields.subscription = payload.subscription ?? null;
  if (payload.liveMapUrl !== undefined) updateFields.live_map_url = payload.liveMapUrl || null;

  const { error } = await sb.from('drivers').update(updateFields).eq('id', id);
  handleSbError(error);

  if (payload.documents) {
    for (const dt of DOC_TYPES) {
      const doc = payload.documents[dt];
      if (!doc) continue;
      await sb.from('driver_documents').upsert(
        {
          driver_id: id,
          doc_type: dt,
          original_filename: doc.originalFilename || null,
          storage_path: doc.storagePath || null,
          mime_type: doc.mimeType || null,
          file_size_bytes: doc.fileSizeBytes ?? null,
          uploaded_at: doc.uploadedAt || null,
          verification_status: doc.verificationStatus,
          rejection_reason: doc.rejectionReason || null,
        },
        { onConflict: 'driver_id,doc_type' }
      );
    }
  }

  const all = await sbGetDrivers();
  return all.find((item) => item.id === id)!;
}

export async function sbDeleteDriver(id: string): Promise<void> {
  const sb = assertSupabase();
  const { data: existing } = await sb
    .from('drivers')
    .select('assigned_vehicle_id, assigned_battery_id, assigned_charger_id')
    .eq('id', id)
    .maybeSingle();
  if (existing?.assigned_vehicle_id) {
    await sb
      .from('vehicles')
      .update({ status: 'Available' })
      .eq('id', existing.assigned_vehicle_id)
      .eq('status', 'Assigned');
  }
  if (existing?.assigned_battery_id) {
    const { data: activeBat } = await sb
      .from('battery_assignments')
      .select('id')
      .eq('battery_id', existing.assigned_battery_id)
      .eq('assignment_status', 'Active')
      .limit(1)
      .maybeSingle();
    if (!activeBat) {
      await sb
        .from('batteries')
        .update({ status: 'Available' })
        .eq('id', existing.assigned_battery_id)
        .eq('status', 'Assigned');
    }
  }
  if (existing?.assigned_charger_id) {
    const { data: activeChg } = await sb
      .from('charger_assignments')
      .select('id')
      .eq('charger_id', existing.assigned_charger_id)
      .eq('assignment_status', 'Active')
      .limit(1)
      .maybeSingle();
    if (!activeChg) {
      await sb
        .from('chargers')
        .update({ status: 'Available' })
        .eq('id', existing.assigned_charger_id)
        .eq('status', 'Assigned');
    }
  }
  const { error } = await sb.from('drivers').delete().eq('id', id);
  handleSbError(error);
}

export async function sbGetSyncedDrivers(): Promise<SyncedDriverPayload[]> {
  const [drivers, vehicles, batteries, chargers] = await Promise.all([
    sbGetDrivers(),
    sbGetVehicles(),
    sbGetBatteries(),
    sbGetChargers(),
  ]);
  return drivers.map((d) => {
    const veh = vehicles.find((v) => v.id === d.assignedVehicleId);
    const bat = batteries.find((b) => b.id === d.assignedBatteryId);
    const chg = chargers.find((c) => c.id === d.assignedChargerId);
    const docs = Object.values(d.documents || {});
    return {
      found: true,
      driverId: d.slickDriverId,
      applicationId: d.applicationId,
      fullName: d.fullName,
      mobileNumber: d.mobileNumber,
      profilePhotoUrl: d.profilePhotoUrl,
      applicationStatus: d.applicationStatus,
      deliveryCompany: d.deliveryCompany === 'Other' ? d.otherCompanyName : d.deliveryCompany,
      workingCity: d.workingCity || d.city,
      workingState: d.workingState || d.state,
      hubName: d.hubName,
      liveMapUrl: d.liveMapUrl,
      assignedVehicle: veh
        ? {
            id: veh.id,
            slickVehicleId: veh.slickVehicleId,
            registrationNumber: veh.registrationNumber,
            brand: veh.brand,
            model: veh.model,
            status: veh.status,
          }
        : null,
      assignedBattery: bat
        ? {
            id: bat.id,
            slickBatteryId: bat.slickBatteryId,
            serialNumber: bat.serialNumber,
            bmsMacAddress: bat.bmsMacAddress,
            voltage: bat.voltage,
            capacityAh: bat.capacityAh,
          }
        : null,
      assignedCharger: chg
        ? {
            id: chg.id,
            slickChargerId: chg.slickChargerId,
            serialNumber: chg.serialNumber,
          }
        : null,
      kycSummary: {
        verified: docs.filter((x) => x.verificationStatus === 'Verified').length,
        uploaded: docs.filter(
          (x) => x.verificationStatus === 'Uploaded' || x.verificationStatus === 'Under Verification'
        ).length,
        pending: docs.filter((x) => x.verificationStatus === 'Not Uploaded').length,
        rejected: docs.filter((x) => x.verificationStatus === 'Rejected').length,
        total: docs.length,
      },
      subscription: d.subscription || null,
      updatedAt: d.updatedAt,
    };
  });
}

// ============================================================================
// FIXED DEPOSIT SETTINGS & DRIVER DEPOSIT UPDATES
// ============================================================================
export async function sbGetDepositSettings(): Promise<DepositSettings> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('*')
    .eq('id', 'default')
    .maybeSingle();
  if (error) {
    // Gracefully fall back to default if upgrade migration 002 hasn't been run yet
    if (error.code === 'PGRST205' || error.message.includes('schema cache')) {
      return {
        id: 'default',
        fixedAmountInr: 5000,
        title: 'Slick Electric Security Deposit',
        upiId: 'slickelectric@okaxis',
        instructions: 'Refundable security deposit required to assign a fleet vehicle (or skip if approved).',
        requireBeforeAssignment: true,
        updatedAt: new Date().toISOString(),
      };
    }
    handleSbError(error);
  }
  if (!data) {
    return {
      id: 'default',
      fixedAmountInr: 5000,
      title: 'Slick Electric Security Deposit',
      upiId: 'slickelectric@okaxis',
      instructions: 'Refundable security deposit required to assign a fleet vehicle (or skip if approved).',
      requireBeforeAssignment: true,
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    id: data.id,
    fixedAmountInr: Number(data.fixed_amount_inr),
    title: data.title,
    upiId: data.upi_id || '',
    instructions: data.instructions || '',
    requireBeforeAssignment: Boolean(data.require_before_assignment),
    updatedAt: data.updated_at,
  };
}

export async function sbUpdateDepositSettings(
  payload: Partial<DepositSettings>
): Promise<DepositSettings> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .upsert(
      {
        id: 'default',
        fixed_amount_inr: Number(payload.fixedAmountInr ?? 5000),
        title: payload.title || 'Slick Electric Security Deposit',
        upi_id: payload.upiId || null,
        instructions: payload.instructions || null,
        require_before_assignment: payload.requireBeforeAssignment ?? true,
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();
  handleSbError(error);
  return {
    id: data.id,
    fixedAmountInr: Number(data.fixed_amount_inr),
    title: data.title,
    upiId: data.upi_id || '',
    instructions: data.instructions || '',
    requireBeforeAssignment: Boolean(data.require_before_assignment),
    updatedAt: data.updated_at,
  };
}

export const DEFAULT_TERMS_CONTENT = `1. Vehicle & Battery Usage
You are responsible for operating the assigned Slick Electric vehicle, charger, and JBD Smart BMS battery safely and in accordance with traffic regulations.

2. Security Deposit & Subscription Payments
All scheduled subscription payments must be completed on or before the cycle due date. Late fees or grace-period penalties apply as configured in your assigned plan.

3. Telemetry, GPS & Maintenance
Live GPS tracking and BMS diagnostics may be monitored for fleet safety, theft prevention, and preventive maintenance. Report any vehicle or battery fault promptly via the Profile → Request Service option.

4. Account & Privacy
Your driver profile, KYC documents, and trip telemetry are used strictly for fleet operations and regulatory compliance.`;

export async function sbGetTermsSettings(): Promise<TermsSettings> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('*')
    .eq('id', 'terms_conditions')
    .maybeSingle();
  if (error || !data || !data.instructions) {
    return {
      id: 'terms_conditions',
      title: 'Slick Driver Terms & Conditions',
      content: DEFAULT_TERMS_CONTENT,
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    id: data.id,
    title: data.title || 'Slick Driver Terms & Conditions',
    content: data.instructions,
    updatedAt: data.updated_at,
  };
}

export async function sbUpdateTermsSettings(
  payload: Partial<TermsSettings>
): Promise<TermsSettings> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .upsert(
      {
        id: 'terms_conditions',
        fixed_amount_inr: 0,
        title: (payload.title || 'Slick Driver Terms & Conditions').trim(),
        upi_id: null,
        instructions: (payload.content ?? DEFAULT_TERMS_CONTENT).trim(),
        require_before_assignment: false,
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();
  handleSbError(error);
  return {
    id: data.id,
    title: data.title || 'Slick Driver Terms & Conditions',
    content: data.instructions || DEFAULT_TERMS_CONTENT,
    updatedAt: data.updated_at,
  };
}

export async function sbUpdateDriverDeposit(
  driverId: string,
  payload: {
    action: 'pay' | 'skip' | 'refund' | 'reset';
    amountInr?: number;
    paymentMethod?: string;
    transactionRef?: string;
    notes?: string;
  }
): Promise<Driver> {
  const settings = await sbGetDepositSettings();
  const amount = payload.amountInr ?? settings.fixedAmountInr;
  const now = new Date().toISOString();

  if (payload.action === 'pay') {
    return sbUpdateDriver(driverId, {
      depositAmountInr: amount,
      depositStatus: 'Paid',
      depositPaymentMethod: payload.paymentMethod || 'UPI',
      depositTransactionRef: payload.transactionRef || '',
      depositPaidAt: now,
      depositNotes: payload.notes || '',
    });
  }
  if (payload.action === 'skip') {
    return sbUpdateDriver(driverId, {
      depositAmountInr: amount,
      depositStatus: 'Skipped',
      depositNotes: payload.notes || 'Skipped during onboarding / admin override',
    });
  }
  if (payload.action === 'refund') {
    return sbUpdateDriver(driverId, {
      depositStatus: 'Refunded',
      depositNotes: payload.notes || 'Deposit refunded',
    });
  }
  return sbUpdateDriver(driverId, {
    depositAmountInr: amount,
    depositStatus: 'Pending',
    depositPaymentMethod: '',
    depositTransactionRef: '',
    depositPaidAt: '',
    depositNotes: '',
  });
}

// ============================================================================
// BILLING: SUBSCRIPTION PLANS & DRIVER SUBSCRIPTIONS
// ============================================================================
function getDefaultSubscriptionPlans(ts = new Date().toISOString()): SubscriptionPlan[] {
  return [
    {
      id: 'plan-weekly-std',
      name: 'Weekly Standard (Mon–Sat)',
      frequency: 'weekly',
      baseAmountInr: 1200,
      gstEnabled: true,
      gstPercent: 18,
      cycleStartDayOfWeek: 1,
      cycleEndDayOfWeek: 6,
      gracePeriodHours: 24,
      penaltyType: 'percentage',
      penaltyValue: 50,
      penaltyFrequency: 'one_time',
      description: 'Weekly rental cycle Monday to Saturday. 24h grace period; 50% late fee after grace.',
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'plan-daily-flex',
      name: 'Daily Flex Pass',
      frequency: 'daily',
      baseAmountInr: 220,
      gstEnabled: true,
      gstPercent: 18,
      dailyStartTime: '06:00',
      dailyEndTime: '23:59',
      gracePeriodHours: 12,
      penaltyType: 'fixed',
      penaltyValue: 50,
      penaltyFrequency: 'one_time',
      description: 'Daily shift billing with 12-hour grace window.',
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'plan-monthly-pro',
      name: 'Monthly Pro Fleet',
      frequency: 'monthly',
      baseAmountInr: 4500,
      gstEnabled: true,
      gstPercent: 18,
      cycleStartDayOfMonth: 1,
      cycleEndDayOfMonth: 0,
      gracePeriodHours: 48,
      penaltyType: 'percentage',
      penaltyValue: 10,
      penaltyFrequency: 'one_time',
      description: 'Full month rental (1st to Month End) with 48h grace period.',
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

function hydratePlanRow(r: Record<string, unknown>): SubscriptionPlan {
  return {
    id: String(r.id),
    name: String(r.name),
    frequency: r.frequency as PlanFrequency,
    customCycleDays: r.custom_cycle_days != null ? Number(r.custom_cycle_days) : undefined,
    baseAmountInr: Number(r.base_amount_inr ?? 0),
    gstEnabled: Boolean(r.gst_enabled),
    gstPercent: Number(r.gst_percent ?? 18),
    cycleStartDayOfWeek: r.cycle_start_day_of_week != null ? Number(r.cycle_start_day_of_week) : undefined,
    cycleEndDayOfWeek: r.cycle_end_day_of_week != null ? Number(r.cycle_end_day_of_week) : undefined,
    cycleStartDayOfMonth: r.cycle_start_day_of_month != null ? Number(r.cycle_start_day_of_month) : undefined,
    cycleEndDayOfMonth: r.cycle_end_day_of_month != null ? Number(r.cycle_end_day_of_month) : undefined,
    dailyStartTime: r.daily_start_time ? String(r.daily_start_time) : undefined,
    dailyEndTime: r.daily_end_time ? String(r.daily_end_time) : undefined,
    gracePeriodHours: Number(r.grace_period_hours ?? 24),
    penaltyType: (r.penalty_type as SubscriptionPlan['penaltyType']) || 'percentage',
    penaltyValue: Number(r.penalty_value ?? 0),
    penaltyFrequency: (r.penalty_frequency as SubscriptionPlan['penaltyFrequency']) || 'one_time',
    description: r.description ? String(r.description) : undefined,
    isActive: r.is_active !== false,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

function serializePlanPayload(payload: Partial<SubscriptionPlan>) {
  return {
    name: payload.name,
    frequency: payload.frequency,
    custom_cycle_days: payload.customCycleDays ?? null,
    base_amount_inr: Number(payload.baseAmountInr ?? 0),
    gst_enabled: Boolean(payload.gstEnabled),
    gst_percent: Number(payload.gstPercent ?? 18),
    cycle_start_day_of_week: payload.cycleStartDayOfWeek ?? null,
    cycle_end_day_of_week: payload.cycleEndDayOfWeek ?? null,
    cycle_start_day_of_month: payload.cycleStartDayOfMonth ?? null,
    cycle_end_day_of_month: payload.cycleEndDayOfMonth ?? null,
    daily_start_time: payload.dailyStartTime || null,
    daily_end_time: payload.dailyEndTime || null,
    grace_period_hours: Number(payload.gracePeriodHours ?? 24),
    penalty_type: payload.penaltyType || 'percentage',
    penalty_value: Number(payload.penaltyValue ?? 0),
    penalty_frequency: payload.penaltyFrequency || 'one_time',
    description: payload.description || null,
    is_active: payload.isActive !== false,
  };
}

export async function sbGetSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('subscription_plans')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    if (error.code === 'PGRST205' || error.message.includes('schema cache') || error.message.includes('does not exist')) {
      return getDefaultSubscriptionPlans();
    }
    handleSbError(error);
  }
  return (data || []).map((r) => hydratePlanRow(r as Record<string, unknown>));
}

export async function sbCreateSubscriptionPlan(
  payload: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan> {
  const sb = assertSupabase();
  const id = payload.id || `plan-${crypto.randomUUID().slice(0, 8)}`;
  const { data, error } = await sb
    .from('subscription_plans')
    .insert({ id, ...serializePlanPayload(payload) })
    .select('*')
    .single();
  handleSbError(error);
  return hydratePlanRow(data as Record<string, unknown>);
}

export async function sbUpdateSubscriptionPlan(
  id: string,
  payload: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('subscription_plans')
    .update(serializePlanPayload(payload))
    .eq('id', id)
    .select('*')
    .single();
  handleSbError(error);
  return hydratePlanRow(data as Record<string, unknown>);
}

export async function sbDeleteSubscriptionPlan(id: string): Promise<void> {
  const sb = assertSupabase();
  const { error } = await sb.from('subscription_plans').delete().eq('id', id);
  handleSbError(error);
}

export async function sbAssignDriverSubscription(
  driverId: string,
  subscription: DriverSubscription | null
): Promise<{ ok: boolean; subscription: DriverSubscription | null }> {
  const updated = await sbUpdateDriver(driverId, { subscription });
  return { ok: true, subscription: updated.subscription || null };
}

export async function sbUpdateDriverSubscriptionPayment(
  driverId: string,
  payload: {
    action: 'pay' | 'waive' | 'reset';
    paymentMethod?: string;
    transactionRef?: string;
  }
): Promise<{ ok: boolean; subscription: DriverSubscription | null }> {
  const all = await sbGetDrivers();
  const drv = all.find((d) => d.id === driverId);
  if (!drv || !drv.subscription) {
    throw new Error('No active subscription found for this driver');
  }
  const sub = drv.subscription;
  const now = new Date().toISOString();
  let nextStatus: DriverSubscription['paymentStatus'] = 'Pending';
  let paidAt = sub.paidAt;
  let paymentMethod = sub.paymentMethod;
  let transactionRef = sub.transactionRef;

  if (payload.action === 'pay') {
    nextStatus = 'Paid';
    paidAt = now;
    paymentMethod = payload.paymentMethod || 'UPI';
    transactionRef = payload.transactionRef || '';
  } else if (payload.action === 'waive') {
    nextStatus = 'Waived';
    paidAt = now;
    paymentMethod = 'Waived';
  } else {
    nextStatus = 'Pending';
    paidAt = undefined;
    paymentMethod = undefined;
    transactionRef = undefined;
  }

  const penaltyEval = computePenaltyAmount(
    sub.totalAmountInr,
    sub,
    sub.graceEndsAt,
    nextStatus
  );
  const resolvedStatus: DriverSubscription['paymentStatus'] =
    nextStatus === 'Pending' && penaltyEval.isOverdue ? 'Overdue' : nextStatus;

  const updatedSub: DriverSubscription = {
    ...sub,
    paymentStatus: resolvedStatus,
    paymentMethod,
    transactionRef,
    paidAt,
    penaltyAmountInr: penaltyEval.penaltyAmountInr,
    finalPayableInr: round2(sub.totalAmountInr + penaltyEval.penaltyAmountInr),
    updatedAt: now,
  };

  await sbUpdateDriver(driverId, { subscription: updatedSub });
  return { ok: true, subscription: updatedSub };
}

async function sbLoadDriverRequestsList(): Promise<DriverRequestRecord[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', 'driver_requests')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.instructions) return [];
  try {
    const parsed = JSON.parse(String(data.instructions));
    if (!Array.isArray(parsed)) return [];
    return (parsed as DriverRequestRecord[]).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  } catch {
    return [];
  }
}

async function sbSaveDriverRequestsList(
  list: DriverRequestRecord[]
): Promise<DriverRequestRecord[]> {
  const sb = assertSupabase();
  const sorted = [...list].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const { error } = await sb.from('deposit_settings').upsert({
    id: 'driver_requests',
    fixed_amount_inr: 0,
    title: 'Slick Driver Service & Leave Requests',
    upi_id: null,
    instructions: JSON.stringify(sorted),
    require_before_assignment: false,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return sorted;
}

export async function sbGetDriverRequests(): Promise<DriverRequestRecord[]> {
  return sbLoadDriverRequestsList();
}

export async function sbUpdateDriverRequest(
  id: string,
  payload: {
    status?: DriverRequestStatus;
    adminNote?: string;
    scheduledDate?: string;
    scheduledTime?: string;
    assignedAgentName?: string;
    assignedAgentPhone?: string;
    odoStage?: LeaveOdoStage;
    beforeOdoPhotoUrl?: string;
    beforeOdoKm?: number;
    beforeOdoSubmittedAt?: string;
    afterOdoPhotoUrl?: string;
    afterOdoKm?: number;
    afterOdoSubmittedAt?: string;
    deductedAmountInr?: number;
  }
): Promise<DriverRequestRecord> {
  const list = await sbLoadDriverRequestsList();
  const idx = list.findIndex((r) => r.id === id);
  if (idx < 0) throw new Error('Request not found.');
  const ts = new Date().toISOString();
  const existing = list[idx];
  const updated: DriverRequestRecord = {
    ...existing,
    status: payload.status ?? existing.status,
    adminNote:
      payload.adminNote !== undefined
        ? String(payload.adminNote || '').trim() || undefined
        : existing.adminNote,
    scheduledDate:
      payload.scheduledDate !== undefined
        ? String(payload.scheduledDate || '').trim() || undefined
        : existing.scheduledDate,
    scheduledTime:
      payload.scheduledTime !== undefined
        ? String(payload.scheduledTime || '').trim() || undefined
        : existing.scheduledTime,
    assignedAgentName:
      payload.assignedAgentName !== undefined
        ? String(payload.assignedAgentName || '').trim() || undefined
        : existing.assignedAgentName,
    assignedAgentPhone:
      payload.assignedAgentPhone !== undefined
        ? String(payload.assignedAgentPhone || '').trim() || undefined
        : existing.assignedAgentPhone,
    odoStage: payload.odoStage !== undefined ? payload.odoStage : existing.odoStage,
    beforeOdoPhotoUrl:
      payload.beforeOdoPhotoUrl !== undefined
        ? payload.beforeOdoPhotoUrl
        : existing.beforeOdoPhotoUrl,
    beforeOdoKm:
      payload.beforeOdoKm !== undefined ? payload.beforeOdoKm : existing.beforeOdoKm,
    beforeOdoSubmittedAt:
      payload.beforeOdoSubmittedAt !== undefined
        ? payload.beforeOdoSubmittedAt
        : existing.beforeOdoSubmittedAt,
    afterOdoPhotoUrl:
      payload.afterOdoPhotoUrl !== undefined
        ? payload.afterOdoPhotoUrl
        : existing.afterOdoPhotoUrl,
    afterOdoKm:
      payload.afterOdoKm !== undefined ? payload.afterOdoKm : existing.afterOdoKm,
    afterOdoSubmittedAt:
      payload.afterOdoSubmittedAt !== undefined
        ? payload.afterOdoSubmittedAt
        : existing.afterOdoSubmittedAt,
    deductedAmountInr:
      payload.deductedAmountInr !== undefined
        ? payload.deductedAmountInr
        : existing.deductedAmountInr,
    reviewedAt: ts,
    updatedAt: ts,
  };
  const next = [...list];
  next[idx] = updated;
  await sbSaveDriverRequestsList(next);
  return updated;
}

export async function sbDeleteDriverRequest(id: string): Promise<{ ok: boolean }> {
  const list = await sbLoadDriverRequestsList();
  const next = list.filter((r) => r.id !== id);
  await sbSaveDriverRequestsList(next);
  return { ok: true };
}

// ============================================================================
// ZONES, ZONE ALERTS & APP RELEASE (Supabase deposit_settings mirror for Vercel)
// ============================================================================
type ZoneStoreShape = {
  zones: ZoneRecord[];
  assignments: Record<string, string | string[]>;
};

async function sbLoadZonesStore(): Promise<ZoneStoreShape> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', 'driver_zones')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.instructions) return { zones: [], assignments: {} };
  try {
    const parsed = JSON.parse(String(data.instructions)) as Partial<ZoneStoreShape>;
    return {
      zones: Array.isArray(parsed.zones) ? parsed.zones : [],
      assignments:
        parsed.assignments && typeof parsed.assignments === 'object'
          ? parsed.assignments
          : {},
    };
  } catch {
    return { zones: [], assignments: {} };
  }
}

async function sbSaveZonesStore(store: ZoneStoreShape): Promise<ZoneStoreShape> {
  const sb = assertSupabase();
  const normalized: ZoneStoreShape = {
    zones: Array.isArray(store.zones) ? store.zones : [],
    assignments:
      store.assignments && typeof store.assignments === 'object'
        ? store.assignments
        : {},
  };
  const { error } = await sb.from('deposit_settings').upsert({
    id: 'driver_zones',
    fixed_amount_inr: 0,
    title: 'Slick Driver Zones & Assignments',
    upi_id: null,
    instructions: JSON.stringify(normalized),
    require_before_assignment: false,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return normalized;
}

export async function sbGetZonesStore(): Promise<ZoneStoreShape> {
  return sbLoadZonesStore();
}

export async function sbCreateZone(payload: {
  name: string;
  city?: string;
  state?: string;
  areas: ZonePinArea[];
  isActive?: boolean;
}): Promise<ZoneRecord> {
  const store = await sbLoadZonesStore();
  const ts = new Date().toISOString();
  const nextNum = store.zones.length + 1;
  const code = `SLK-ZN-${String(nextNum).padStart(3, '0')}`;
  const areas = Array.isArray(payload.areas) ? payload.areas : [];
  const pincodes = Array.from(new Set(areas.map((a) => String(a.pinCode || '').trim()).filter(Boolean)));
  const first = areas[0];
  const zone: ZoneRecord = {
    id: `zone-${crypto.randomUUID().slice(0, 8)}`,
    code,
    name: String(payload.name || '').trim() || code,
    city: payload.city || first?.city || '',
    state: payload.state || first?.state || '',
    pincodes,
    areas,
    centerLat: first?.centerLat ?? 12.9716,
    centerLng: first?.centerLng ?? 77.5946,
    isActive: payload.isActive !== false,
    createdAt: ts,
    updatedAt: ts,
  };
  store.zones = [zone, ...store.zones];
  await sbSaveZonesStore(store);
  return zone;
}

export async function sbUpdateZone(
  id: string,
  payload: Partial<{
    name: string;
    city: string;
    state: string;
    areas: ZonePinArea[];
    isActive: boolean;
  }>
): Promise<ZoneRecord> {
  const store = await sbLoadZonesStore();
  const idx = store.zones.findIndex((z) => z.id === id);
  if (idx < 0) throw new Error('Zone not found.');
  const existing = store.zones[idx];
  const areas = payload.areas !== undefined ? payload.areas : existing.areas;
  const pincodes = Array.from(new Set(areas.map((a) => String(a.pinCode || '').trim()).filter(Boolean)));
  const first = areas[0];
  const updated: ZoneRecord = {
    ...existing,
    name: payload.name !== undefined ? String(payload.name).trim() || existing.name : existing.name,
    city: payload.city !== undefined ? payload.city : first?.city ?? existing.city,
    state: payload.state !== undefined ? payload.state : first?.state ?? existing.state,
    areas,
    pincodes,
    centerLat: first?.centerLat ?? existing.centerLat,
    centerLng: first?.centerLng ?? existing.centerLng,
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive,
    updatedAt: new Date().toISOString(),
  };
  store.zones[idx] = updated;
  await sbSaveZonesStore(store);
  return updated;
}

export async function sbDeleteZone(id: string): Promise<{ ok: boolean }> {
  const store = await sbLoadZonesStore();
  store.zones = store.zones.filter((z) => z.id !== id);
  const nextAssignments: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(store.assignments)) {
    const arr = Array.isArray(v) ? v : v ? [v] : [];
    const filtered = arr.filter((zId) => zId !== id);
    if (filtered.length > 0) nextAssignments[k] = filtered;
  }
  store.assignments = nextAssignments;
  await sbSaveZonesStore(store);
  return { ok: true };
}

export async function sbAssignDriverZone(
  driverId: string,
  payload: { zoneId?: string | null; zoneIds?: string[]; mobileNumber?: string }
): Promise<{
  ok: boolean;
  assignedZoneId?: string;
  assignedZone?: ZoneRecord | null;
  assignedZoneIds?: string[];
  assignedZones?: ZoneRecord[];
}> {
  const store = await sbLoadZonesStore();
  const ids = Array.isArray(payload.zoneIds)
    ? Array.from(new Set(payload.zoneIds.map((x) => String(x || '').trim()).filter(Boolean)))
    : payload.zoneId
      ? [String(payload.zoneId).trim()]
      : [];
  const zonesById = new Map(store.zones.map((z) => [z.id, z]));
  const matched = ids.map((id) => zonesById.get(id)).filter((z): z is ZoneRecord => Boolean(z));
  const cleanIds = matched.map((z) => z.id);
  const phoneDigits = String(payload.mobileNumber || '').replace(/\D/g, '').slice(-10);

  if (cleanIds.length > 0) {
    store.assignments[driverId] = cleanIds;
    if (phoneDigits.length === 10) {
      store.assignments[`phone:${phoneDigits}`] = cleanIds;
    }
  } else {
    delete store.assignments[driverId];
    if (phoneDigits.length === 10) {
      delete store.assignments[`phone:${phoneDigits}`];
    }
  }
  await sbSaveZonesStore(store);
  return {
    ok: true,
    assignedZoneId: matched[0]?.id,
    assignedZone: matched[0] || null,
    assignedZoneIds: cleanIds,
    assignedZones: matched,
  };
}

export async function sbGetZoneAlerts(): Promise<ZoneOutAlertRecord[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', 'driver_zone_alerts')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.instructions) return [];
  try {
    const parsed = JSON.parse(String(data.instructions)) as { alerts?: ZoneOutAlertRecord[] };
    return Array.isArray(parsed.alerts) ? parsed.alerts : [];
  } catch {
    return [];
  }
}

export async function sbResolveZoneAlert(id: string): Promise<ZoneOutAlertRecord> {
  const sb = assertSupabase();
  const alerts = await sbGetZoneAlerts();
  const idx = alerts.findIndex((a) => a.id === id);
  if (idx < 0) throw new Error('Zone alert not found.');
  const updated: ZoneOutAlertRecord = {
    ...alerts[idx],
    status: 'Resolved',
    resolvedAt: new Date().toISOString(),
  };
  const next = [...alerts];
  next[idx] = updated;
  const { error } = await sb.from('deposit_settings').upsert({
    id: 'driver_zone_alerts',
    fixed_amount_inr: 0,
    title: 'Slick Driver Zone-Out Alerts',
    upi_id: null,
    instructions: JSON.stringify({ alerts: next.slice(0, 150) }),
    require_before_assignment: false,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return updated;
}

export async function sbGetAppRelease(): Promise<AppReleaseConfig> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions,updated_at')
    .eq('id', 'driver_app_release')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.instructions) {
    try {
      const parsed = JSON.parse(String(data.instructions)) as AppReleaseConfig;
      if (parsed && parsed.versionName) {
        return { ...parsed, publishedAt: parsed.publishedAt || data.updated_at };
      }
    } catch {
      // Fallback below
    }
  }
  return {
    versionName: '1.0.0',
    versionCode: 1,
    apkUrl: '',
    releaseNotes: '',
    mandatory: true,
  };
}

export async function sbPublishAppRelease(
  payload: AppReleaseConfig
): Promise<AppReleaseConfig> {
  const sb = assertSupabase();
  const nowIso = new Date().toISOString();
  const saved: AppReleaseConfig = {
    ...payload,
    versionCode: Number(payload.versionCode || 1),
    apkUrl: String(payload.apkUrl || '').trim(),
    mandatory: payload.mandatory !== false,
    publishedAt: nowIso,
  };
  const { error } = await sb.from('deposit_settings').upsert({
    id: 'driver_app_release',
    fixed_amount_inr: saved.versionCode,
    title: 'Slick Driver App Release',
    upi_id: null,
    instructions: JSON.stringify(saved),
    require_before_assignment: saved.mandatory,
    updated_at: nowIso,
  });
  if (error) throw new Error(error.message);
  return saved;
}

// ============================================================================
// STAFF ACCOUNTS (stored in deposit_settings row id = 'staff_accounts')
// ============================================================================
const STAFF_ACCOUNTS_ROW_ID = 'staff_accounts';

export async function sbGetStaffAccounts(): Promise<StaffAccount[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', STAFF_ACCOUNTS_ROW_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.instructions) {
    try {
      const parsed = JSON.parse(String(data.instructions));
      if (Array.isArray(parsed)) return parsed as StaffAccount[];
    } catch {
      // Fallback below
    }
  }
  return [];
}

async function sbSaveStaffAccounts(list: StaffAccount[]): Promise<void> {
  const sb = assertSupabase();
  const nowIso = new Date().toISOString();
  const { error } = await sb.from('deposit_settings').upsert({
    id: STAFF_ACCOUNTS_ROW_ID,
    fixed_amount_inr: list.length,
    title: 'Slick Staff Accounts',
    upi_id: null,
    instructions: JSON.stringify(list),
    require_before_assignment: false,
    updated_at: nowIso,
  });
  if (error) throw new Error(error.message);
}

export async function sbCreateStaffAccount(payload: {
  name: string;
  email: string;
  role: string;
  phone?: string;
  status?: 'Active' | 'Inactive';
}): Promise<StaffAccount> {
  const email = String(payload.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Valid email address is required.');
  }
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Staff name is required.');
  const list = await sbGetStaffAccounts();
  if (list.some((s) => s.email.toLowerCase() === email)) {
    throw new Error('A staff account with this email already exists.');
  }
  const nowIso = new Date().toISOString();
  const record: StaffAccount = {
    id: `stf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    email,
    role: String(payload.role || 'Field Staff').trim() || 'Field Staff',
    phone: String(payload.phone || '').trim() || undefined,
    status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await sbSaveStaffAccounts([record, ...list]);
  return record;
}

export async function sbUpdateStaffAccount(
  id: string,
  payload: Partial<Pick<StaffAccount, 'name' | 'email' | 'role' | 'phone' | 'status'>>
): Promise<StaffAccount> {
  const list = await sbGetStaffAccounts();
  const idx = list.findIndex((s) => s.id === id);
  if (idx === -1) throw new Error('Staff account not found.');
  const nextEmail =
    payload.email !== undefined
      ? String(payload.email).trim().toLowerCase()
      : list[idx].email;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new Error('Valid email address is required.');
  }
  if (list.some((s, i) => i !== idx && s.email.toLowerCase() === nextEmail)) {
    throw new Error('Another staff account already uses this email.');
  }
  const updated: StaffAccount = {
    ...list[idx],
    name: payload.name !== undefined ? String(payload.name).trim() : list[idx].name,
    email: nextEmail,
    role: payload.role !== undefined ? String(payload.role).trim() || 'Field Staff' : list[idx].role,
    phone: payload.phone !== undefined ? String(payload.phone).trim() || undefined : list[idx].phone,
    status: payload.status ?? list[idx].status,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  await sbSaveStaffAccounts(list);
  return updated;
}

export async function sbDeleteStaffAccount(id: string): Promise<{ ok: boolean }> {
  const list = await sbGetStaffAccounts();
  const filtered = list.filter((s) => s.id !== id);
  await sbSaveStaffAccounts(filtered);
  return { ok: true };
}

// ============================================================================
// CLIENTS MODULE (stored in deposit_settings rows 'client_accounts' & 'client_issues')
// ============================================================================
const CLIENT_ACCOUNTS_ROW_ID = 'client_accounts';
const CLIENT_ISSUES_ROW_ID = 'client_issues';
export const MAX_CLIENT_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB

function computeEndDate(startDate: string, durationDays: number): string {
  const base = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  const days = Math.max(1, Math.round(Number(durationDays) || 1));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function generateNextClientCode(existing: Array<{ clientCode?: string }>): string {
  let maxNum = 0;
  for (const c of existing) {
    const match = String(c.clientCode || '').match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `SLK-CL-${String(maxNum + 1).padStart(4, '0')}`;
}

export async function sbGetClients(): Promise<import('../types').ClientAccount[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', CLIENT_ACCOUNTS_ROW_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.instructions) {
    try {
      const parsed = JSON.parse(String(data.instructions));
      if (Array.isArray(parsed)) return parsed as import('../types').ClientAccount[];
    } catch {
      // Fallback empty
    }
  }
  return [];
}

async function sbSaveClients(list: import('../types').ClientAccount[]): Promise<void> {
  const sb = assertSupabase();
  const nowIso = new Date().toISOString();
  const { error } = await sb.from('deposit_settings').upsert({
    id: CLIENT_ACCOUNTS_ROW_ID,
    fixed_amount_inr: list.length,
    title: 'Slick Client Accounts',
    upi_id: null,
    instructions: JSON.stringify(list),
    require_before_assignment: false,
    updated_at: nowIso,
  });
  if (error) throw new Error(error.message);
}

export async function sbCreateClient(
  payload: Partial<import('../types').ClientAccount>
): Promise<import('../types').ClientAccount> {
  const name = String(payload.name || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const phone = normalizePhone10(payload.phone || '');
  const aadhaarNumber = String(payload.aadhaarNumber || '').replace(/\D/g, '').slice(0, 12);

  if (!name) throw new Error('Client name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid email ID is required for Slick app login.');
  }
  if (phone.length < 10) {
    throw new Error('A valid 10-digit phone number is required.');
  }
  if (aadhaarNumber.length !== 12) {
    throw new Error('Enter a valid 12-digit Aadhaar card number.');
  }

  const list = await sbGetClients();
  if (list.some((c) => c.email.toLowerCase() === email)) {
    throw new Error('A client with this email ID already exists.');
  }

  const durationDays = Math.max(1, Math.round(Number(payload.durationDays || 30)));
  const startDate = payload.startDate || new Date().toISOString().slice(0, 10);
  const endDate = payload.endDate || computeEndDate(startDate, durationDays);
  const hasDeposit = Boolean(payload.hasDeposit);
  const depositAmountInr = hasDeposit ? Math.max(0, Number(payload.depositAmountInr || 0)) : 0;
  const initialAmountPaidInr = Math.max(0, Number(payload.initialAmountPaidInr || 0));
  const clientCode = String(payload.clientCode || '').trim() || generateNextClientCode(list);
  const nowIso = new Date().toISOString();

  const record: import('../types').ClientAccount = {
    id: `cl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    clientCode,
    name,
    email,
    phone,
    aadhaarNumber,
    aadhaarDocUrl: payload.aadhaarDocUrl,
    aadhaarDocPath: payload.aadhaarDocPath,
    hasDeposit,
    depositAmountInr,
    initialAmountPaidInr,
    durationDays,
    startDate,
    endDate,
    status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
    notes: String(payload.notes || '').trim() || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await sbSaveClients([record, ...list]);
  return record;
}

export async function sbUpdateClient(
  id: string,
  payload: Partial<import('../types').ClientAccount>
): Promise<import('../types').ClientAccount> {
  const list = await sbGetClients();
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error('Client not found.');

  const prev = list[idx];
  const nextEmail =
    payload.email !== undefined ? String(payload.email).trim().toLowerCase() : prev.email;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new Error('Valid email ID is required.');
  }
  if (list.some((c, i) => i !== idx && c.email.toLowerCase() === nextEmail)) {
    throw new Error('Another client already uses this email ID.');
  }

  const nextDurationDays =
    payload.durationDays !== undefined
      ? Math.max(1, Math.round(Number(payload.durationDays || 1)))
      : prev.durationDays;
  const nextStartDate = payload.startDate !== undefined ? payload.startDate : prev.startDate;
  const nextEndDate =
    payload.endDate !== undefined
      ? payload.endDate
      : payload.durationDays !== undefined || payload.startDate !== undefined
      ? computeEndDate(nextStartDate, nextDurationDays)
      : prev.endDate;

  const hasDeposit = payload.hasDeposit !== undefined ? Boolean(payload.hasDeposit) : prev.hasDeposit;
  const depositAmountInr = hasDeposit
    ? Math.max(0, Number(payload.depositAmountInr ?? prev.depositAmountInr ?? 0))
    : 0;

  const updated: import('../types').ClientAccount = {
    ...prev,
    ...payload,
    id: prev.id,
    clientCode: prev.clientCode,
    name: payload.name !== undefined ? String(payload.name).trim() : prev.name,
    email: nextEmail,
    phone: payload.phone !== undefined ? normalizePhone10(payload.phone) : prev.phone,
    aadhaarNumber:
      payload.aadhaarNumber !== undefined
        ? String(payload.aadhaarNumber).replace(/\D/g, '').slice(0, 12)
        : prev.aadhaarNumber,
    hasDeposit,
    depositAmountInr,
    initialAmountPaidInr:
      payload.initialAmountPaidInr !== undefined
        ? Math.max(0, Number(payload.initialAmountPaidInr || 0))
        : prev.initialAmountPaidInr,
    durationDays: nextDurationDays,
    startDate: nextStartDate,
    endDate: nextEndDate,
    updatedAt: new Date().toISOString(),
  };

  list[idx] = updated;
  await sbSaveClients(list);
  return updated;
}

export async function sbDeleteClient(id: string): Promise<{ ok: boolean }> {
  const list = await sbGetClients();
  await sbSaveClients(list.filter((c) => c.id !== id));
  return { ok: true };
}

export async function sbGetClientIssues(): Promise<import('../types').ClientIssueReport[]> {
  const sb = assertSupabase();
  const { data, error } = await sb
    .from('deposit_settings')
    .select('instructions')
    .eq('id', CLIENT_ISSUES_ROW_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.instructions) {
    try {
      const parsed = JSON.parse(String(data.instructions));
      if (Array.isArray(parsed)) return parsed as import('../types').ClientIssueReport[];
    } catch {
      // Fallback empty
    }
  }
  return [];
}

async function sbSaveClientIssues(list: import('../types').ClientIssueReport[]): Promise<void> {
  const sb = assertSupabase();
  const { error } = await sb.from('deposit_settings').upsert({
    id: CLIENT_ISSUES_ROW_ID,
    fixed_amount_inr: list.length,
    title: 'Slick Client Issue Reports',
    upi_id: null,
    instructions: JSON.stringify(list),
    require_before_assignment: false,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

export async function sbUpdateClientIssue(
  id: string,
  payload: { status?: import('../types').ClientIssueStatus; adminNote?: string }
): Promise<import('../types').ClientIssueReport> {
  const list = await sbGetClientIssues();
  const idx = list.findIndex((x) => x.id === id);
  if (idx === -1) throw new Error('Issue report not found.');
  const updated: import('../types').ClientIssueReport = {
    ...list[idx],
    status: payload.status ?? list[idx].status,
    adminNote: payload.adminNote !== undefined ? payload.adminNote : list[idx].adminNote,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  await sbSaveClientIssues(list);
  return updated;
}

export async function sbDeleteClientIssue(id: string): Promise<{ ok: boolean }> {
  const list = await sbGetClientIssues();
  await sbSaveClientIssues(list.filter((x) => x.id !== id));
  return { ok: true };
}

export async function sbUploadClientVideo(
  file: File,
  clientId: string,
  onProgress?: (pct: number) => void
): Promise<{
  url: string;
  storagePath: string;
  originalFilename: string;
  fileSizeBytes: number;
  uploadedAt: string;
}> {
  if (file.size > MAX_CLIENT_VIDEO_BYTES) {
    throw new Error(
      `Video exceeds the 250 MB maximum limit (${(file.size / (1024 * 1024)).toFixed(1)} MB selected).`
    );
  }
  const sbUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const sbKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const sb = assertSupabase();
  if (!sbUrl || !sbKey) {
    throw new Error('Supabase is not configured for video upload.');
  }

  const bucket = SUPABASE_BUCKETS.vehicle;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `clients/${clientId}/video-360-${Date.now()}-${safeName}`;
  const mimeType =
    file.type ||
    (/\.(mov|qt)$/i.test(file.name)
      ? 'video/quicktime'
      : /\.webm$/i.test(file.name)
        ? 'video/webm'
        : /\.mkv$/i.test(file.name)
          ? 'video/x-matroska'
          : 'video/mp4');

  // Upload directly to Supabase Storage REST endpoint via XHR for real-time progress (supports up to 250 MB)
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${sbUrl}/storage/v1/object/${bucket}/${storagePath}`);
    xhr.setRequestHeader('apikey', sbKey);
    xhr.setRequestHeader('Authorization', `Bearer ${sbKey}`);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(98, Math.round((evt.loaded / evt.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        let msg = `Video upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          msg = parsed.message || parsed.error || msg;
        } catch {
          // Keep default msg
        }
        if (/maximum allowed size|too large|payload too large|entity too large/i.test(msg)) {
          reject(
            new Error(
              `Storage bucket rejected this ${(file.size / (1024 * 1024)).toFixed(1)} MB video (${msg}). Increase the file size limit to 250 MB in Supabase Dashboard → Storage → ${bucket} / Settings.`
            )
          );
          return;
        }
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading 360° video.'));
    xhr.send(file);
  });

  onProgress?.(99);
  const { data: signedData } = await sb.storage
    .from(bucket)
    .createSignedUrl(storagePath, 60 * 60 * 24 * 365);
  const fallbackPublic = sb.storage.from(bucket).getPublicUrl(storagePath).data.publicUrl;
  onProgress?.(100);

  return {
    url: signedData?.signedUrl || fallbackPublic || '',
    storagePath,
    originalFilename: file.name,
    fileSizeBytes: file.size,
    uploadedAt: new Date().toISOString(),
  };
}

