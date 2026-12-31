import type {
  AppReleaseConfig,
  Battery,
  Charger,
  ClientAccount,
  ClientIssueReport,
  ClientIssueStatus,
  ComponentAssignment,
  DepositSettings,
  Driver,
  DriverRequestRecord,
  DriverRequestStatus,
  DriverSubscription,
  DriverUpdatePayload,
  LeaveOdoStage,
  MediaRecord,
  RazorpayPaymentItem,
  StaffAccount,
  SubscriptionPlan,
  SyncedDriverPayload,
  TermsSettings,
  Vehicle,
  ZoneOutAlertRecord,
  ZonePinArea,
  ZoneRecord,
} from '../types';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  generateNextClientCode,
  MAX_CLIENT_VIDEO_BYTES,
  sbAssignComponent,
  sbAssignDriverSubscription,
  sbAssignDriverZone,
  sbCreateBattery,
  sbCreateCharger,
  sbCreateClient,
  sbCreateDriver,
  sbCreateStaffAccount,
  sbCreateSubscriptionPlan,
  sbCreateVehicle,
  sbCreateZone,
  sbDeleteBattery,
  sbDeleteCharger,
  sbDeleteClient,
  sbDeleteClientIssue,
  sbDeleteDriver,
  sbDeleteDriverRequest,
  sbDeleteMedia,
  sbDeleteStaffAccount,
  sbDeleteSubscriptionPlan,
  sbDeleteVehicle,
  sbDeleteZone,
  sbGetAppRelease,
  sbGetAssignments,
  sbGetBatteries,
  sbGetChargers,
  sbGetClientIssues,
  sbGetClients,
  sbGetDepositSettings,
  sbGetDriverRequests,
  sbGetDrivers,
  sbGetStaffAccounts,
  sbGetSubscriptionPlans,
  sbGetSyncedDrivers,
  sbGetTermsSettings,
  sbGetVehicles,
  sbGetZoneAlerts,
  sbGetZonesStore,
  sbPublishAppRelease,
  sbRemoveComponent,
  sbResolveZoneAlert,
  sbUpdateBattery,
  sbUpdateCharger,
  sbUpdateClient,
  sbUpdateClientIssue,
  sbUpdateDepositSettings,
  sbUpdateDriver,
  sbUpdateDriverRequest,
  sbUpdateTermsSettings,
  sbUpdateDriverDeposit,
  sbUpdateDriverSubscriptionPayment,
  sbUpdateStaffAccount,
  sbUpdateSubscriptionPlan,
  sbUpdateVehicle,
  sbUpdateZone,
  sbUploadClientVideo,
  sbUploadMediaFile,
} from './supabaseRepository';

export { generateNextClientCode, MAX_CLIENT_VIDEO_BYTES };

const isLocalBrowserHost =
  typeof window !== 'undefined' &&
  /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
const rawApiBase = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const isLocalApiBase = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawApiBase);
// On deployed origins (e.g. Vercel), use same-origin /api unless a real remote API URL is set.
const API_BASE = isLocalBrowserHost
  ? rawApiBase || 'http://localhost:4100'
  : rawApiBase && !isLocalApiBase
  ? rawApiBase
  : '';

const OTP_SESSION_PREFIX = 'slick_otp_session_';
const EMAIL_OTP_CHALLENGE_PREFIX = 'slick_email_otp_challenge_';
const smsOtpSessionCache = new Map<string, string>();
const emailOtpChallengeCache = new Map<string, string>();

function setOtpSessionToken(phone: string, token?: string) {
  const key = phone.replace(/\D/g, '').slice(-10);
  if (!key) return;
  if (token) {
    smsOtpSessionCache.set(key, token);
    try {
      sessionStorage.setItem(`${OTP_SESSION_PREFIX}${key}`, token);
    } catch {
      // Ignore storage errors
    }
  } else {
    smsOtpSessionCache.delete(key);
    try {
      sessionStorage.removeItem(`${OTP_SESSION_PREFIX}${key}`);
    } catch {
      // Ignore storage errors
    }
  }
}

function getOtpSessionToken(phone: string): string | undefined {
  const key = phone.replace(/\D/g, '').slice(-10);
  if (!key) return undefined;
  const cached = smsOtpSessionCache.get(key);
  if (cached) return cached;
  try {
    return sessionStorage.getItem(`${OTP_SESSION_PREFIX}${key}`) || undefined;
  } catch {
    return undefined;
  }
}

function setEmailOtpChallengeToken(email: string, token?: string) {
  const key = email.trim().toLowerCase();
  if (!key) return;
  if (token) {
    emailOtpChallengeCache.set(key, token);
    try {
      sessionStorage.setItem(`${EMAIL_OTP_CHALLENGE_PREFIX}${key}`, token);
    } catch {
      // Ignore storage errors
    }
  } else {
    emailOtpChallengeCache.delete(key);
    try {
      sessionStorage.removeItem(`${EMAIL_OTP_CHALLENGE_PREFIX}${key}`);
    } catch {
      // Ignore storage errors
    }
  }
}

function getEmailOtpChallengeToken(email: string): string | undefined {
  const key = email.trim().toLowerCase();
  if (!key) return undefined;
  const cached = emailOtpChallengeCache.get(key);
  if (cached) return cached;
  try {
    return sessionStorage.getItem(`${EMAIL_OTP_CHALLENGE_PREFIX}${key}`) || undefined;
  } catch {
    return undefined;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      throw new Error('Unexpected response from server.');
    }
  }
  if (!res.ok) {
    throw new Error(String(data.error || `Request failed (${res.status})`));
  }
  return data as T;
}

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
export const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];
export const ALLOWED_DOC_TYPES = ['application/pdf', ...ALLOWED_IMAGE_TYPES];

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateMediaFile(
  file: File,
  kind: 'image' | 'video' | 'document' | 'image_or_video'
): string | null {
  const type = file.type.toLowerCase();
  if (kind === 'image') {
    if (!ALLOWED_IMAGE_TYPES.includes(type)) {
      return `Unsupported image format (${file.name}). Use JPG, PNG, or WEBP.`;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return `Image ${file.name} exceeds 10 MB limit.`;
    }
  } else if (kind === 'video') {
    if (!ALLOWED_VIDEO_TYPES.includes(type)) {
      return `Unsupported video format (${file.name}). Use MP4, MOV, or WEBM.`;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      return `Video ${file.name} exceeds 50 MB limit.`;
    }
  } else if (kind === 'document') {
    if (!ALLOWED_DOC_TYPES.includes(type)) {
      return `Unsupported document format (${file.name}). Use PDF, JPG, PNG, or WEBP.`;
    }
    if (file.size > MAX_DOC_BYTES) {
      return `Document ${file.name} exceeds 10 MB limit.`;
    }
  } else {
    const isImg = ALLOWED_IMAGE_TYPES.includes(type);
    const isVid = ALLOWED_VIDEO_TYPES.includes(type);
    if (!isImg && !isVid) {
      return `Unsupported file (${file.name}). Use JPG/PNG/WEBP or MP4/MOV/WEBM.`;
    }
    if (isImg && file.size > MAX_IMAGE_BYTES) return `Image ${file.name} exceeds 10 MB limit.`;
    if (isVid && file.size > MAX_VIDEO_BYTES) return `Video ${file.name} exceeds 50 MB limit.`;
  }
  return null;
}

export function uploadMediaFile(
  file: File,
  assetType: 'vehicle' | 'charger' | 'battery' | 'driver',
  assetId: string,
  slot: string,
  onProgress?: (pct: number) => void
): Promise<MediaRecord> {
  if (isSupabaseConfigured()) {
    return sbUploadMediaFile(file, assetType, assetId, slot, onProgress);
  }
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('assetType', assetType);
    formData.append('assetId', assetId);
    formData.append('slot', slot);
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/api/media/upload`);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json as MediaRecord);
        } else {
          reject(new Error(json.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Invalid response from upload server'));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during file upload'));
    xhr.send(formData);
  });
}

const useSb = () => isSupabaseConfigured();

export const api = {
  baseUrl: API_BASE,
  health: () => request<{ ok: boolean; service: string; timestamp: string }>('/api/health'),

  // Media
  deleteMedia: async (id: string) => {
    if (useSb()) {
      await sbDeleteMedia(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/media/${id}`, { method: 'DELETE' });
  },

  // Vehicles
  getVehicles: () => (useSb() ? sbGetVehicles() : request<Vehicle[]>('/api/vehicles')),
  createVehicle: (payload: Partial<Vehicle>) =>
    useSb()
      ? sbCreateVehicle(payload)
      : request<Vehicle>('/api/vehicles', { method: 'POST', body: JSON.stringify(payload) }),
  updateVehicle: (id: string, payload: Partial<Vehicle>) =>
    useSb()
      ? sbUpdateVehicle(id, payload)
      : request<Vehicle>(`/api/vehicles/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteVehicle: async (id: string) => {
    if (useSb()) {
      await sbDeleteVehicle(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/vehicles/${id}`, { method: 'DELETE' });
  },

  // Chargers
  getChargers: () => (useSb() ? sbGetChargers() : request<Charger[]>('/api/chargers')),
  createCharger: (payload: Partial<Charger>) =>
    useSb()
      ? sbCreateCharger(payload)
      : request<Charger>('/api/chargers', { method: 'POST', body: JSON.stringify(payload) }),
  updateCharger: (id: string, payload: Partial<Charger>) =>
    useSb()
      ? sbUpdateCharger(id, payload)
      : request<Charger>(`/api/chargers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCharger: async (id: string) => {
    if (useSb()) {
      await sbDeleteCharger(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/chargers/${id}`, { method: 'DELETE' });
  },

  // Batteries
  getBatteries: () => (useSb() ? sbGetBatteries() : request<Battery[]>('/api/batteries')),
  createBattery: (payload: Partial<Battery>) =>
    useSb()
      ? sbCreateBattery(payload)
      : request<Battery>('/api/batteries', { method: 'POST', body: JSON.stringify(payload) }),
  updateBattery: (id: string, payload: Partial<Battery>) =>
    useSb()
      ? sbUpdateBattery(id, payload)
      : request<Battery>(`/api/batteries/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteBattery: async (id: string) => {
    if (useSb()) {
      await sbDeleteBattery(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/batteries/${id}`, { method: 'DELETE' });
  },

  // Component Assignments
  getAssignments: () =>
    useSb() ? sbGetAssignments() : request<ComponentAssignment[]>('/api/assignments'),
  assignComponent: (payload: {
    componentType: 'battery' | 'charger';
    componentId: string;
    vehicleId: string;
    notes?: string;
  }) =>
    useSb()
      ? sbAssignComponent(payload)
      : request<ComponentAssignment>('/api/assignments/assign', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  removeComponent: async (payload: {
    componentType: 'battery' | 'charger';
    componentId: string;
    vehicleId?: string;
  }) => {
    if (useSb()) {
      await sbRemoveComponent(payload);
      return { ok: true };
    }
    return request<{ ok: boolean }>('/api/assignments/remove', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // OTP (2Factor.in via Slick Admin backend, with offline demo fallback only if backend unreachable)
  getOtpConfig: () =>
    request<{ configured: boolean; provider: '2factor' | 'unconfigured'; templateName?: string }>(
      '/api/otp/config'
    ),
  saveOtpConfig: (apiKey: string, templateName?: string) =>
    request<{ ok: boolean; configured: boolean; provider: '2factor' }>('/api/otp/config', {
      method: 'POST',
      body: JSON.stringify({ apiKey, templateName }),
    }),
  sendOtp: async (mobileNumber: string) => {
    const res = await request<{
      ok: boolean;
      provider: '2factor';
      sessionToken?: string;
      message: string;
    }>('/api/otp/send', {
      method: 'POST',
      body: JSON.stringify({ mobileNumber }),
    });
    if (res.sessionToken) {
      setOtpSessionToken(mobileNumber, res.sessionToken);
    }
    return res;
  },
  verifyOtp: async (mobileNumber: string, otp: string) => {
    const sessionToken = getOtpSessionToken(mobileNumber);
    const res = await request<{ verified: boolean; provider: '2factor' }>('/api/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ mobileNumber, otp, sessionToken }),
    });
    if (res.verified) {
      setOtpSessionToken(mobileNumber, undefined);
    }
    return res;
  },

  // Email OTP (Custom Domain e.g. verification@slickelectric.in)
  getEmailOtpConfig: () =>
    request<{
      configured: boolean;
      provider: 'smtp' | 'resend' | 'unconfigured';
      fromAddress: string;
      smtpHost?: string;
      smtpPort?: number;
      smtpUser?: string;
    }>('/api/email-otp/config'),
  saveEmailOtpConfig: (payload: {
    provider: 'smtp' | 'resend';
    fromAddress: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    resendApiKey?: string;
  }) =>
    request<{ ok: boolean; configured: boolean; provider: 'smtp' | 'resend'; fromAddress: string }>(
      '/api/email-otp/config',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  sendEmailOtp: async (email: string) => {
    const res = await request<{
      ok: boolean;
      provider: string;
      fromAddress: string;
      challengeToken?: string;
      message: string;
    }>('/api/email-otp/send', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    if (res.challengeToken) {
      setEmailOtpChallengeToken(email, res.challengeToken);
    }
    return res;
  },
  verifyEmailOtp: async (email: string, otp: string) => {
    const challengeToken = getEmailOtpChallengeToken(email);
    const res = await request<{ verified: boolean }>('/api/email-otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, otp, challengeToken }),
    });
    if (res.verified) {
      setEmailOtpChallengeToken(email, undefined);
    }
    return res;
  },

  // Drivers & Sync
  getDrivers: async () => {
    if (useSb()) {
      return sbGetDrivers();
    }
    const [drivers, subsMap] = await Promise.all([
      request<Driver[]>('/api/drivers'),
      request<Record<string, DriverSubscription>>('/api/driver-subscriptions').catch(() => ({} as Record<string, DriverSubscription>)),
    ]);
    return drivers.map((d) => ({
      ...d,
      subscription: subsMap[d.id] || d.subscription || null,
    }));
  },
  createDriver: (payload: Partial<Driver>) =>
    useSb()
      ? sbCreateDriver(payload)
      : request<Driver>('/api/drivers', { method: 'POST', body: JSON.stringify(payload) }),
  updateDriver: (id: string, payload: DriverUpdatePayload) =>
    useSb()
      ? sbUpdateDriver(id, payload)
      : request<Driver>(`/api/drivers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteDriver: async (id: string) => {
    if (useSb()) {
      await sbDeleteDriver(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/drivers/${id}`, { method: 'DELETE' });
  },
  getSyncedDrivers: () =>
    useSb() ? sbGetSyncedDrivers() : request<SyncedDriverPayload[]>('/api/sync/drivers'),

  // Fixed Deposit Settings & Driver Deposit
  getDepositSettings: () =>
    useSb()
      ? sbGetDepositSettings()
      : request<DepositSettings>('/api/deposit-settings'),
  updateDepositSettings: (payload: Partial<DepositSettings>) =>
    useSb()
      ? sbUpdateDepositSettings(payload)
      : request<DepositSettings>('/api/deposit-settings', {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
  updateDriverDeposit: (
    driverId: string,
    payload: {
      action: 'pay' | 'skip' | 'refund' | 'reset';
      amountInr?: number;
      paymentMethod?: string;
      transactionRef?: string;
      notes?: string;
    }
  ) =>
    useSb()
      ? sbUpdateDriverDeposit(driverId, payload)
      : request<Driver>(`/api/drivers/${driverId}/deposit`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  // Razorpay Deposit Payment Link + Email + Status Sync
  sendDepositPaymentLink: (payload: {
    driverId: string;
    driverName: string;
    driverEmail: string;
    driverPhone: string;
    amountInr: number;
  }) =>
    request<{
      ok: boolean;
      paymentLinkId: string;
      shortUrl: string;
      amountInr: number;
      message: string;
    }>('/api/payments/razorpay/send-deposit-link', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  syncRazorpayStatus: (payload: { driverId: string; paymentLinkId: string }) =>
    request<{ paid: boolean; status: string; paymentId?: string }>(
      '/api/payments/razorpay/sync-status',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  reconcileRazorpayDeposits: () =>
    request<{ ok: boolean; syncedCount: number; updatedDriverIds: string[] }>(
      '/api/payments/razorpay/reconcile-deposits',
      { method: 'POST' }
    ),
  sendKycApprovedEmails: (
    driverId: string,
    payload: {
      driverName: string;
      driverEmail: string;
      driverPhone: string;
      slickDriverId?: string;
      applicationId?: string;
      depositStatus?: string;
      depositAmountInr?: number;
    }
  ) =>
    request<{
      ok: boolean;
      welcomeSent: boolean;
      depositEmailSent: boolean;
      paymentLinkId?: string;
      shortUrl?: string;
      amountInr?: number;
      warnings?: string[];
      message: string;
    }>(`/api/drivers/${driverId}/kyc-approved-emails`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Billing Management: Subscription Plans & Driver Subscriptions
  getSubscriptionPlans: () =>
    useSb() ? sbGetSubscriptionPlans() : request<SubscriptionPlan[]>('/api/subscription-plans'),
  createSubscriptionPlan: (payload: Partial<SubscriptionPlan>) =>
    useSb()
      ? sbCreateSubscriptionPlan(payload)
      : request<SubscriptionPlan>('/api/subscription-plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  updateSubscriptionPlan: (id: string, payload: Partial<SubscriptionPlan>) =>
    useSb()
      ? sbUpdateSubscriptionPlan(id, payload)
      : request<SubscriptionPlan>(`/api/subscription-plans/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
  deleteSubscriptionPlan: async (id: string) => {
    if (useSb()) {
      await sbDeleteSubscriptionPlan(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/subscription-plans/${id}`, {
      method: 'DELETE',
    });
  },
  assignDriverSubscription: (
    driverId: string,
    payload: { subscription: DriverSubscription | null; mobileNumber?: string }
  ) =>
    useSb()
      ? sbAssignDriverSubscription(driverId, payload.subscription)
      : request<{ ok: boolean; subscription: DriverSubscription | null }>(
          `/api/drivers/${driverId}/subscription`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
  updateDriverSubscriptionPayment: (
    driverId: string,
    payload: {
      action: 'pay' | 'waive' | 'reset';
      mobileNumber?: string;
      paymentMethod?: string;
      transactionRef?: string;
    }
  ) =>
    useSb()
      ? sbUpdateDriverSubscriptionPayment(driverId, payload)
      : request<{ ok: boolean; subscription: DriverSubscription | null }>(
          `/api/drivers/${driverId}/subscription/payment`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
  getTermsSettings: () =>
    useSb() ? sbGetTermsSettings() : request<TermsSettings>('/api/terms'),
  updateTermsSettings: (payload: Partial<TermsSettings>) =>
    useSb()
      ? sbUpdateTermsSettings(payload)
      : request<TermsSettings>('/api/terms', {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
  getDriverRequests: () =>
    useSb()
      ? sbGetDriverRequests()
      : request<DriverRequestRecord[]>('/api/driver-requests'),
  updateDriverRequest: (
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
  ) =>
    useSb()
      ? sbUpdateDriverRequest(id, payload)
      : request<DriverRequestRecord>(`/api/driver-requests/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
  deleteDriverRequest: (id: string) =>
    useSb()
      ? sbDeleteDriverRequest(id)
      : request<{ ok: boolean }>(`/api/driver-requests/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
  lookupZonePinArea: (pin: string) =>
    request<ZonePinArea>(`/api/zones/lookup-pin/${encodeURIComponent(pin)}`),
  getZonesStore: () =>
    useSb()
      ? sbGetZonesStore()
      : request<{ zones: ZoneRecord[]; assignments: Record<string, string | string[]> }>('/api/zones'),
  createZone: (payload: {
    name: string;
    city?: string;
    state?: string;
    areas: ZonePinArea[];
    isActive?: boolean;
  }) =>
    useSb()
      ? sbCreateZone(payload)
      : request<ZoneRecord>('/api/zones', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  updateZone: (
    id: string,
    payload: Partial<{
      name: string;
      city: string;
      state: string;
      areas: ZonePinArea[];
      isActive: boolean;
    }>
  ) =>
    useSb()
      ? sbUpdateZone(id, payload)
      : request<ZoneRecord>(`/api/zones/${encodeURIComponent(id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
  deleteZone: (id: string) =>
    useSb()
      ? sbDeleteZone(id)
      : request<{ ok: boolean }>(`/api/zones/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
  assignDriverZone: (
    driverId: string,
    payload: { zoneId?: string | null; zoneIds?: string[]; mobileNumber?: string }
  ) =>
    useSb()
      ? sbAssignDriverZone(driverId, payload)
      : request<{
          ok: boolean;
          assignedZoneId?: string;
          assignedZone?: ZoneRecord | null;
          assignedZoneIds?: string[];
          assignedZones?: ZoneRecord[];
        }>(
          `/api/drivers/${encodeURIComponent(driverId)}/zone`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
  getZoneAlerts: () =>
    useSb()
      ? sbGetZoneAlerts()
      : request<ZoneOutAlertRecord[]>('/api/zone-alerts'),
  resolveZoneAlert: (id: string) =>
    useSb()
      ? sbResolveZoneAlert(id)
      : request<ZoneOutAlertRecord>(`/api/zone-alerts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'Resolved' }),
        }),
  getAppRelease: () =>
    useSb()
      ? sbGetAppRelease()
      : request<AppReleaseConfig>('/api/app-release'),
  publishAppRelease: (payload: AppReleaseConfig) =>
    useSb()
      ? sbPublishAppRelease(payload)
      : request<AppReleaseConfig>('/api/app-release', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  uploadAppReleaseApk: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${API_BASE}/api/app-release/upload-apk`, {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || 'APK upload failed');
    }
    return res.json() as Promise<{
      ok: boolean;
      fileName: string;
      downloadUrl: string;
      sizeBytes: number;
    }>;
  },
  getStaffAccounts: () =>
    useSb()
      ? sbGetStaffAccounts()
      : request<StaffAccount[]>('/api/staff-accounts'),
  createStaffAccount: (payload: {
    name: string;
    email: string;
    role: string;
    phone?: string;
    status?: 'Active' | 'Inactive';
  }) =>
    useSb()
      ? sbCreateStaffAccount(payload)
      : request<StaffAccount>('/api/staff-accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  updateStaffAccount: (
    id: string,
    payload: Partial<Pick<StaffAccount, 'name' | 'email' | 'role' | 'phone' | 'status'>>
  ) =>
    useSb()
      ? sbUpdateStaffAccount(id, payload)
      : request<StaffAccount>(`/api/staff-accounts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
  deleteStaffAccount: (id: string) =>
    useSb()
      ? sbDeleteStaffAccount(id)
      : request<{ ok: boolean }>(`/api/staff-accounts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
  getRazorpayPaymentHistory: async (fromUnix?: number): Promise<{ ok: boolean; items: RazorpayPaymentItem[]; mode?: string }> => {
    const qs = fromUnix ? `?from=${encodeURIComponent(String(fromUnix))}` : '';
    const isLocalHost =
      typeof window !== 'undefined' &&
      /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
    const urls = isLocalHost
      ? [`${API_BASE}/api/payments/razorpay/history${qs}`, `/api/payments/razorpay/history${qs}`]
      : [`/api/payments/razorpay/history${qs}`, `${API_BASE}/api/payments/razorpay/history${qs}`];
    let lastErr: unknown = null;
    for (const u of urls) {
      try {
        const res = await fetch(u);
        if (!res.ok) continue;
        const json = await res.json();
        if (json && Array.isArray(json.items)) return json;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Unable to load Razorpay payment history.');
  },

  // Clients Module (direct onboarding, vehicle/battery assignment, 250 MB 360° video, issue reports)
  getClients: () =>
    useSb() ? sbGetClients() : Promise.resolve([] as ClientAccount[]),
  createClient: (payload: Partial<ClientAccount>) =>
    useSb()
      ? sbCreateClient(payload)
      : request<ClientAccount>('/api/client/accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  updateClient: (id: string, payload: Partial<ClientAccount>) =>
    useSb()
      ? sbUpdateClient(id, payload)
      : request<ClientAccount>(`/api/client/accounts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
  deleteClient: (id: string) =>
    useSb()
      ? sbDeleteClient(id)
      : request<{ ok: boolean }>(`/api/client/accounts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
  uploadClientVideo: (file: File, clientId: string, onProgress?: (pct: number) => void) =>
    sbUploadClientVideo(file, clientId, onProgress),
  getClientIssues: () =>
    useSb() ? sbGetClientIssues() : Promise.resolve([] as ClientIssueReport[]),
  updateClientIssue: (id: string, payload: { status?: ClientIssueStatus; adminNote?: string }) =>
    useSb()
      ? sbUpdateClientIssue(id, payload)
      : request<ClientIssueReport>(`/api/client/issues/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
  deleteClientIssue: (id: string) =>
    useSb()
      ? sbDeleteClientIssue(id)
      : request<{ ok: boolean }>(`/api/client/issues/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
};
