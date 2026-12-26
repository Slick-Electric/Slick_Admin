import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import multer from 'multer';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 4100);
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const OTP_CONFIG_FILE = path.join(DATA_DIR, 'otp-config.json');
const EMAIL_CONFIG_FILE = path.join(DATA_DIR, 'email-config.json');
const ENV_FILE = path.join(__dirname, '..', '.env');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function readDotEnvKey(key) {
  if (process.env[key]) return process.env[key];
  if (!fs.existsSync(ENV_FILE)) return '';
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k === key) return v;
  }
  return '';
}

function getTwoFactorConfig() {
  let fileCfg = {};
  if (fs.existsSync(OTP_CONFIG_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(OTP_CONFIG_FILE, 'utf8'));
    } catch {
      fileCfg = {};
    }
  }
  const apiKey = (fileCfg.apiKey || readDotEnvKey('TWOFACTOR_API_KEY') || '').trim();
  const templateName = (fileCfg.templateName || readDotEnvKey('TWOFACTOR_TEMPLATE') || '').trim();
  return { apiKey, templateName };
}

function getEmailConfig() {
  let fileCfg = {};
  if (fs.existsSync(EMAIL_CONFIG_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(EMAIL_CONFIG_FILE, 'utf8'));
    } catch {
      fileCfg = {};
    }
  }
  const fromAddress = (
    fileCfg.fromAddress ||
    readDotEnvKey('EMAIL_FROM') ||
    'Slick Electric <verification@slickelectric.in>'
  ).trim();
  const resendApiKey = (fileCfg.resendApiKey || readDotEnvKey('RESEND_API_KEY') || '').trim();
  const smtpHost = (fileCfg.smtpHost || readDotEnvKey('SMTP_HOST') || '').trim();
  const smtpPort = Number(fileCfg.smtpPort || readDotEnvKey('SMTP_PORT') || 465);
  const smtpUser = (fileCfg.smtpUser || readDotEnvKey('SMTP_USER') || '').trim();
  const smtpPass = (fileCfg.smtpPass || readDotEnvKey('SMTP_PASS') || '').trim();
  const provider = resendApiKey
    ? 'resend'
    : smtpHost && smtpUser && smtpPass
    ? 'smtp'
    : 'unconfigured';
  return { provider, fromAddress, resendApiKey, smtpHost, smtpPort, smtpUser, smtpPass };
}

function getRazorpayConfig() {
  const keyId = readDotEnvKey('RAZORPAY_KEY_ID').trim();
  const keySecret = readDotEnvKey('RAZORPAY_KEY_SECRET').trim();
  return { keyId, keySecret };
}

const PAYMENT_LINKS_FILE = path.join(DATA_DIR, 'payment-links.json');
function readPaymentLinks() {
  if (!fs.existsSync(PAYMENT_LINKS_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(PAYMENT_LINKS_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function writePaymentLinks(map) {
  fs.writeFileSync(PAYMENT_LINKS_FILE, JSON.stringify(map, null, 2));
}

async function sendBrandedEmail({ to, subject, html }) {
  const cfg = getEmailConfig();
  if (cfg.provider === 'unconfigured') {
    throw new Error('Email sender is not configured.');
  }
  const logoPath = path.join(__dirname, 'assets', 'slick-logo.png');
  const hasLogo = fs.existsSync(logoPath);
  const logoBase64 = hasLogo ? fs.readFileSync(logoPath).toString('base64') : '';

  if (cfg.provider === 'resend') {
    const resendBody = {
      from: cfg.fromAddress,
      to: [to],
      subject,
      html,
      ...(hasLogo
        ? {
            attachments: [
              {
                filename: 'slick-logo.png',
                content: logoBase64,
                content_id: 'slick-logo',
              },
            ],
          }
        : {}),
    };
    const rRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(resendBody),
    });
    const rJson = await rRes.json();
    if (!rRes.ok) {
      throw new Error(rJson.message || 'Resend rejected email request');
    }
    return { fromAddress: cfg.fromAddress, provider: 'resend' };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort === 465,
    auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
  });
  await transporter.sendMail({
    from: cfg.fromAddress,
    to,
    subject,
    html,
    ...(hasLogo
      ? {
          attachments: [
            {
              filename: 'slick-logo.png',
              path: logoPath,
              cid: 'slick-logo',
            },
          ],
        }
      : {}),
  });
  return { fromAddress: cfg.fromAddress, provider: 'smtp' };
}

async function markDriverDepositPaidEverywhere({
  driverId,
  paymentId,
  paymentLinkId,
  amountInr,
}) {
  const ts = nowIso();
  // 1. Update local db.json if driver exists locally
  const db = readDb();
  const localDrv = db.drivers.find(
    (d) => d.id === driverId || (paymentLinkId && d.razorpayPaymentLinkId === paymentLinkId)
  );
  if (localDrv) {
    localDrv.depositStatus = 'Paid';
    localDrv.depositAmountInr = amountInr ?? localDrv.depositAmountInr ?? db.depositSettings?.fixedAmountInr ?? 5000;
    localDrv.depositPaymentMethod = 'Razorpay';
    localDrv.depositTransactionRef = paymentId || paymentLinkId || '';
    localDrv.depositPaidAt = ts;
    localDrv.razorpayPaymentLinkId = paymentLinkId || localDrv.razorpayPaymentLinkId;
    localDrv.updatedAt = ts;
    localDrv.lastAppSyncAt = ts;
    writeDb(db);
  }

  // 2. Update Supabase drivers table via REST if configured
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey && driverId) {
    try {
      await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          deposit_status: 'Paid',
          ...(amountInr !== undefined && amountInr !== null && Number.isFinite(Number(amountInr))
            ? { deposit_amount_inr: Number(amountInr) }
            : {}),
          deposit_payment_method: 'Razorpay',
          deposit_transaction_ref: paymentId || paymentLinkId || '',
          deposit_paid_at: ts,
          last_app_sync_at: ts,
        }),
      });
    } catch {
      // Ignore network hiccup; local sync handles fallback
    }
  }
}

let reconcileDepositInFlight = null;

async function reconcilePendingRazorpayDeposits() {
  if (reconcileDepositInFlight) return reconcileDepositInFlight;

  reconcileDepositInFlight = (async () => {
    const { keyId, keySecret } = getRazorpayConfig();
    if (!keyId || !keySecret) {
      return { ok: false, syncedCount: 0, updatedDriverIds: [] };
    }

    const db = readDb();
    const pendingDriversMap = new Map();

    for (const d of db.drivers || []) {
      const st = String(d.depositStatus || 'Pending');
      if (st !== 'Paid' && st !== 'Skipped') {
        pendingDriversMap.set(d.id, {
          id: d.id,
          fullName: d.fullName || '',
          mobileNumber: d.mobileNumber || '',
          email: (d.email || '').trim().toLowerCase(),
          amountInr: Number(d.depositAmountInr || 0) || undefined,
        });
      }
    }

    const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
    const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
    if (sbUrl && sbKey) {
      try {
        const sbRes = await fetch(
          `${sbUrl}/rest/v1/drivers?deposit_status=neq.Paid&deposit_status=neq.Skipped&select=id,full_name,mobile_number,email,deposit_status,deposit_amount_inr`,
          { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
        );
        if (sbRes.ok) {
          const rows = await sbRes.json();
          if (Array.isArray(rows)) {
            for (const r of rows) {
              const id = String(r.id || '').trim();
              if (!id) continue;
              pendingDriversMap.set(id, {
                id,
                fullName: String(r.full_name || ''),
                mobileNumber: String(r.mobile_number || ''),
                email: String(r.email || '').trim().toLowerCase(),
                amountInr: r.deposit_amount_inr ? Number(r.deposit_amount_inr) : undefined,
              });
            }
          }
        }
      } catch {
        // Ignore Supabase fetch error
      }
    }

    const pendingDrivers = Array.from(pendingDriversMap.values());
    if (pendingDrivers.length === 0) {
      return { ok: true, syncedCount: 0, updatedDriverIds: [] };
    }

    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const linksRes = await fetch('https://api.razorpay.com/v1/payment_links?count=100', {
      headers: { Authorization: authHeader },
    });
    if (!linksRes.ok) {
      return { ok: false, syncedCount: 0, updatedDriverIds: [] };
    }
    const linksJson = await linksRes.json();
    const paidDepositLinks = (Array.isArray(linksJson?.payment_links) ? linksJson.payment_links : []).filter(
      (l) => l && l.status === 'paid' && l.notes?.kind !== 'subscription'
    );

    if (paidDepositLinks.length === 0) {
      return { ok: true, syncedCount: 0, updatedDriverIds: [] };
    }

    const updatedDriverIds = [];
    const linksMap = readPaymentLinks();
    let linksMapChanged = false;

    for (const drv of pendingDrivers) {
      const drvPhone = normalizePhone(drv.mobileNumber);

      // Priority 1: exact driver_id match in Razorpay notes
      let matchedLink = paidDepositLinks.find(
        (l) => String(l.notes?.driver_id || '').trim() === drv.id
      );

      // Priority 2: exact 10-digit customer phone match when not bound to a different driver_id
      if (!matchedLink && drvPhone.length === 10) {
        matchedLink = paidDepositLinks.find((l) => {
          const noteId = String(l.notes?.driver_id || '').trim();
          if (noteId && noteId !== drv.id) return false;
          return normalizePhone(l.customer?.contact || '') === drvPhone;
        });
      }

      if (!matchedLink) continue;

      let resolvedPaymentId = matchedLink.payments?.[0]?.payment_id || '';
      if (!resolvedPaymentId) {
        try {
          const detailRes = await fetch(
            `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(matchedLink.id)}`,
            { headers: { Authorization: authHeader } }
          );
          if (detailRes.ok) {
            const detailJson = await detailRes.json();
            resolvedPaymentId = detailJson?.payments?.[0]?.payment_id || '';
          }
        } catch {
          // Fallback to payment_link_id
        }
      }

      const paidInr = Number(matchedLink.amount || 0) / 100 || drv.amountInr;
      const finalRef = resolvedPaymentId || matchedLink.id;

      if (linksMap[matchedLink.id]) {
        linksMap[matchedLink.id].status = 'paid';
        linksMap[matchedLink.id].paymentId = finalRef;
        linksMap[matchedLink.id].paidAt = linksMap[matchedLink.id].paidAt || nowIso();
        linksMapChanged = true;
      }

      await markDriverDepositPaidEverywhere({
        driverId: drv.id,
        paymentId: finalRef,
        paymentLinkId: matchedLink.id,
        amountInr: paidInr,
      });
      updatedDriverIds.push(drv.id);
    }

    if (linksMapChanged) {
      writePaymentLinks(linksMap);
    }

    return { ok: true, syncedCount: updatedDriverIds.length, updatedDriverIds };
  })()
    .catch(() => ({ ok: false, syncedCount: 0, updatedDriverIds: [] }))
    .finally(() => {
      reconcileDepositInFlight = null;
    });

  return reconcileDepositInFlight;
}

function nowIso() {
  return new Date().toISOString();
}

function createDefaultSubscriptionPlans(ts) {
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
      description: 'Weekly rental cycle Monday to Saturday. 24h grace period on Sunday; 50% penalty from Monday onwards if unpaid.',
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

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function refreshSubscriptionPenalty(sub) {
  if (!sub) return null;
  if (sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived') {
    return {
      ...sub,
      penaltyAmountInr: 0,
      finalPayableInr: round2(sub.totalAmountInr),
    };
  }
  const graceMs = sub.graceEndsAt ? new Date(sub.graceEndsAt).getTime() : NaN;
  const nowMs = Date.now();
  if (Number.isNaN(graceMs) || nowMs <= graceMs) {
    return {
      ...sub,
      paymentStatus: sub.paymentStatus === 'Overdue' ? 'Pending' : sub.paymentStatus || 'Pending',
      penaltyAmountInr: 0,
      finalPayableInr: round2(sub.totalAmountInr),
    };
  }
  const overdueDays = Math.max(1, Math.ceil((nowMs - graceMs) / (1000 * 60 * 60 * 24)));
  const val = Math.max(0, Number(sub.penaltyValue || 0));
  const singlePenalty =
    sub.penaltyType === 'percentage'
      ? round2((Number(sub.totalAmountInr || 0) * val) / 100)
      : round2(val);
  const penaltyAmountInr =
    sub.penaltyFrequency === 'per_day' ? round2(singlePenalty * overdueDays) : singlePenalty;
  return {
    ...sub,
    paymentStatus: 'Overdue',
    penaltyAmountInr,
    finalPayableInr: round2(Number(sub.totalAmountInr || 0) + penaltyAmountInr),
  };
}

function createEmptyDb() {
  const ts = nowIso();
  const v1Id = 'veh-seed-001';
  const v2Id = 'veh-seed-002';
  const c1Id = 'chg-seed-001';
  const c2Id = 'chg-seed-002';
  const b1Id = 'bat-seed-001';
  const b2Id = 'bat-seed-002';
  const d1Id = 'drv-seed-001';

  return {
    counters: {
      vehicle: 2,
      charger: 2,
      battery: 2,
      driver: 1,
      application: 1,
    },
    vehicles: [
      {
        id: v1Id,
        slickVehicleId: 'SLK-VEH-0001',
        registrationNumber: 'KA01AB4821',
        chassisNumber: 'MBLHA10EY9H004821',
        engineNumber: 'HA10EY9H019821',
        brand: 'Honda',
        model: 'Activa 6G',
        variant: 'Deluxe',
        manufacturingYear: 2024,
        colour: 'Matte Black',
        fuelType: 'Petrol',
        engineCapacityCc: 109,
        isGpsInstalled: true,
        gps: {
          gpsBrand: 'Ajjas Pro',
          deviceImei: '864291049281741',
          simNumber: '9880123401',
          installationDate: '2025-11-10',
        },
        hasInsurance: true,
        insurance: {
          provider: 'ICICI Lombard',
          policyNumber: 'ICICI-2025-882910',
          insuranceType: 'Comprehensive',
          policyStartDate: '2025-11-01',
          policyExpiryDate: '2026-10-31',
        },
        purchaseDate: '2025-10-28',
        currentOdometerKm: 4280,
        lastServiceDate: '2026-09-12',
        pucCertificateNumber: 'KA-PUC-992014',
        pucExpiryDate: '2027-03-12',
        additionalNotes: 'Primary fleet bike assigned to Koramangala Hub.',
        status: 'Assigned',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: v2Id,
        slickVehicleId: 'SLK-VEH-0002',
        registrationNumber: 'KA05MN7310',
        chassisNumber: 'MD626AG48N2H07310',
        engineNumber: 'AG48N2H087310',
        brand: 'TVS',
        model: 'Jupiter 125',
        variant: 'Disc',
        manufacturingYear: 2025,
        colour: 'Pearl White',
        fuelType: 'Petrol',
        engineCapacityCc: 124,
        isGpsInstalled: false,
        hasInsurance: true,
        insurance: {
          provider: 'HDFC ERGO',
          policyNumber: 'HDFC-2026-441092',
          insuranceType: 'Third Party',
          policyStartDate: '2026-01-15',
          policyExpiryDate: '2027-01-14',
        },
        purchaseDate: '2026-01-10',
        currentOdometerKm: 1120,
        additionalNotes: 'Ready for deployment.',
        status: 'Available',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    chargers: [
      {
        id: c1Id,
        slickChargerId: 'SLK-CHG-0001',
        brand: 'Slick Power',
        model: 'SP-67V-10A Fast',
        serialNumber: 'SLKCHG20250001',
        identificationNumber: 'CHG-BLR-01',
        outputVoltage: '67.2V',
        outputCurrent: '10A',
        wattage: '672W',
        purchaseDate: '2025-10-20',
        warrantyExpiryDate: '2027-10-20',
        additionalNotes: 'Aluminum weatherproof enclosure.',
        status: 'Assigned',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: c2Id,
        slickChargerId: 'SLK-CHG-0002',
        brand: 'Slick Power',
        model: 'SP-67V-15A Pro',
        serialNumber: 'SLKCHG20260002',
        identificationNumber: 'CHG-BLR-02',
        outputVoltage: '67.2V',
        outputCurrent: '15A',
        wattage: '1008W',
        purchaseDate: '2026-02-01',
        warrantyExpiryDate: '2028-02-01',
        status: 'Available',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    batteries: [
      {
        id: b1Id,
        slickBatteryId: 'SLK-BAT-0001',
        brand: 'Slick Energy (JBD)',
        model: 'JBD-16S-60V-45Ah',
        serialNumber: 'SLKBAT20250001',
        identificationNumber: 'BAT-BLR-01',
        bmsMacAddress: 'A4:C1:38:9F:2B:10',
        voltage: '60V',
        capacityAh: '45',
        chemistry: 'LFP',
        manufacturingDate: '2025-09-15',
        purchaseDate: '2025-10-20',
        warrantyExpiryDate: '2028-10-20',
        additionalNotes: 'Paired with JBD Smart BMS telemetry.',
        status: 'Assigned',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: b2Id,
        slickBatteryId: 'SLK-BAT-0002',
        brand: 'Slick Energy (JBD)',
        model: 'JBD-16S-60V-50Ah',
        serialNumber: 'SLKBAT20260002',
        identificationNumber: 'BAT-BLR-02',
        bmsMacAddress: 'A4:C1:38:7E:4C:22',
        voltage: '60V',
        capacityAh: '50',
        chemistry: 'NMC',
        manufacturingDate: '2026-01-12',
        purchaseDate: '2026-02-01',
        warrantyExpiryDate: '2029-02-01',
        status: 'Available',
        media: [],
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    assignments: [
      {
        id: 'asg-seed-bat-001',
        componentType: 'battery',
        componentId: b1Id,
        vehicleId: v1Id,
        assignmentDate: ts,
        assignmentStatus: 'Active',
        notes: 'Initial hub pairing',
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: 'asg-seed-chg-001',
        componentType: 'charger',
        componentId: c1Id,
        vehicleId: v1Id,
        assignmentDate: ts,
        assignmentStatus: 'Active',
        notes: 'Initial hub pairing',
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    drivers: [
      {
        id: d1Id,
        slickDriverId: 'SLK-DRV-0001',
        applicationId: 'SLK-APP-2026-0001',
        fullName: 'Karthik P',
        mobileNumber: '+91 9876543210',
        otpVerified: true,
        alternateMobile: '+91 9876543211',
        dateOfBirth: '1997-06-14',
        gender: 'Male',
        residentialAddress: '12th Main, Koramangala 4th Block',
        pinCode: '560034',
        state: 'Karnataka',
        city: 'Bengaluru',
        emergencyContactName: 'Ramesh P',
        emergencyContactNumber: '+91 9845012345',
        currentlyWorking: 'Yes',
        deliveryCompany: 'Zepto',
        employeePartnerId: 'ZPT-BLR-8841',
        employmentType: 'Full-time',
        jobRole: 'Delivery Executive',
        workingSince: '2024-03',
        totalDeliveryExperience: '2 Years',
        workingPinCode: '560034',
        workingState: 'Karnataka',
        workingCity: 'Bengaluru',
        hubName: 'Koramangala Dark Store #4',
        hubBranchId: 'KRM-04',
        hubAddress: '80 Feet Road, Koramangala, Bengaluru',
        workingAreaLocality: 'Koramangala / HSR Layout',
        preferredDeliveryArea: 'Koramangala 1st-8th Block',
        hubContactNumber: '+91 8041234567',
        deliveryWorkType: 'Quick Commerce',
        avgDailyDistanceKm: 85,
        avgWorkingHours: 9,
        workingDaysPerWeek: 6,
        preferredShift: 'Morning',
        drivingExperience: '4 Years',
        hasValidDl: true,
        dlNumber: 'KA01 20200048192',
        dlExpiryDate: '2040-06-13',
        currentVehicleType: 'Electric Scooter',
        documents: {
          aadhaar_card: { id: 'doc-1', driverId: d1Id, docType: 'aadhaar_card', verificationStatus: 'Verified' },
          pan_card: { id: 'doc-2', driverId: d1Id, docType: 'pan_card', verificationStatus: 'Verified' },
          address_proof: { id: 'doc-3', driverId: d1Id, docType: 'address_proof', verificationStatus: 'Verified' },
          driving_licence: { id: 'doc-4', driverId: d1Id, docType: 'driving_licence', verificationStatus: 'Verified' },
          profile_selfie: { id: 'doc-5', driverId: d1Id, docType: 'profile_selfie', verificationStatus: 'Verified' },
          delivery_company_id: { id: 'doc-6', driverId: d1Id, docType: 'delivery_company_id', verificationStatus: 'Verified' },
        },
        acceptedTerms: true,
        acceptedPrivacy: true,
        applicationStatus: 'Active',
        depositAmountInr: 5000,
        depositStatus: 'Paid',
        depositPaymentMethod: 'UPI',
        depositTransactionRef: 'UPI-2026-SLK8810',
        depositPaidAt: ts,
        assignedVehicleId: v1Id,
        assignedBatteryId: b1Id,
        assignedChargerId: c1Id,
        lastAppSyncAt: ts,
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    depositSettings: {
      id: 'default',
      fixedAmountInr: 5000,
      title: 'Slick Electric Security Deposit',
      upiId: 'slickelectric@okaxis',
      instructions: 'Refundable security deposit required to assign a fleet vehicle (or skip if approved).',
      requireBeforeAssignment: true,
      updatedAt: ts,
    },
    subscriptionPlans: createDefaultSubscriptionPlans(ts),
    driverSubscriptions: {},
    media: [],
  };
}

function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    const seed = createEmptyDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2));
    return seed;
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!db.depositSettings) {
    db.depositSettings = {
      id: 'default',
      fixedAmountInr: 5000,
      title: 'Slick Electric Security Deposit',
      upiId: 'slickelectric@okaxis',
      instructions: 'Refundable security deposit required to assign a fleet vehicle (or skip if approved).',
      requireBeforeAssignment: true,
      updatedAt: nowIso(),
    };
  }
  if (!Array.isArray(db.subscriptionPlans)) {
    db.subscriptionPlans = createDefaultSubscriptionPlans(nowIso());
  }
  if (!db.driverSubscriptions || typeof db.driverSubscriptions !== 'object') {
    db.driverSubscriptions = {};
  }
  return db;
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function formatCode(prefix, num) {
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

function normalizePhone(raw = '') {
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

function makeMediaToken(mediaId) {
  return crypto.createHash('sha256').update(`slick-private:${mediaId}`).digest('hex').slice(0, 16);
}

function decorateMediaUrl(req, media) {
  const base = `${req.protocol}://${req.get('host')}`;
  return {
    ...media,
    url: `${base}/api/media/file/${media.id}?token=${makeMediaToken(media.id)}`,
  };
}

function hydrateVehicle(req, db, v) {
  const media = db.media
    .filter((m) => m.assetType === 'vehicle' && m.assetId === v.id)
    .map((m) => decorateMediaUrl(req, m));
  const insMedia = media.find((m) => m.slot === 'insurance_document');
  return {
    ...v,
    media: media.filter((m) => m.slot !== 'insurance_document'),
    insurance: v.insurance
      ? {
          ...v.insurance,
          documentUrl: insMedia ? insMedia.url : v.insurance.documentUrl,
        }
      : undefined,
  };
}

function hydrateCharger(req, db, c) {
  const media = db.media
    .filter((m) => m.assetType === 'charger' && m.assetId === c.id)
    .map((m) => decorateMediaUrl(req, m));
  return { ...c, media };
}

function hydrateBattery(req, db, b) {
  const media = db.media
    .filter((m) => m.assetType === 'battery' && m.assetId === b.id)
    .map((m) => decorateMediaUrl(req, m));
  return { ...b, media };
}

function hydrateDriver(req, db, d) {
  const docs = { ...d.documents };
  for (const key of Object.keys(docs)) {
    const doc = docs[key];
    if (doc?.storagePath) {
      const m = db.media.find((item) => item.storagePath === doc.storagePath);
      if (m) {
        docs[key] = { ...doc, url: decorateMediaUrl(req, m).url };
      }
    }
  }
  let profilePhotoUrl = d.profilePhotoUrl;
  if (d.profilePhotoPath) {
    const m = db.media.find((item) => item.storagePath === d.profilePhotoPath);
    if (m) profilePhotoUrl = decorateMediaUrl(req, m).url;
  }
  if (!profilePhotoUrl && docs.profile_selfie?.url) {
    profilePhotoUrl = docs.profile_selfie.url;
  }
  return { ...d, profilePhotoUrl, documents: docs };
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Temporary OTP stores in memory
const otpStore = new Map();
const emailOtpStore = new Map();

// Multer storage organized into uploads/{assetType}/{assetId}/
const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const assetType = String(req.body.assetType || req.query.assetType || 'misc').replace(/[^a-z0-9_-]/gi, '');
    const assetId = String(req.body.assetId || req.query.assetId || 'unassigned').replace(/[^a-z0-9_-]/gi, '');
    const dir = path.join(UPLOADS_DIR, assetType, assetId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const slot = String(req.body.slot || req.query.slot || 'file').replace(/[^a-z0-9_-]/gi, '');
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${slot}-${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
});

const apkStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(UPLOADS_DIR, 'app-updates');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const apkUpload = multer({
  storage: apkStorage,
  limits: { fileSize: 250 * 1024 * 1024 },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Slick Admin API & JBD Driver Sync', timestamp: nowIso() });
});

// ============================================================================
// MEDIA UPLOAD & AUTHORIZED PRIVATE FILE ACCESS
// ============================================================================
app.post('/api/media/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const assetType = String(req.body.assetType || 'misc');
  const assetId = String(req.body.assetId || 'unassigned');
  const slot = String(req.body.slot || 'file');
  const mimeType = req.file.mimetype || 'application/octet-stream';
  const mediaType = mimeType.startsWith('video/')
    ? 'video'
    : mimeType.startsWith('image/')
    ? 'image'
    : 'document';

  const db = readDb();
  const relPath = path.relative(UPLOADS_DIR, req.file.path);
  const record = {
    id: `med-${crypto.randomUUID()}`,
    assetType,
    assetId,
    slot,
    mediaType,
    originalFilename: req.file.originalname,
    storagePath: relPath,
    mimeType,
    fileSizeBytes: req.file.size,
    uploadedAt: nowIso(),
  };

  db.media.push(record);
  writeDb(db);

  res.status(201).json(decorateMediaUrl(req, record));
});

app.get('/api/media/file/:id', (req, res) => {
  const db = readDb();
  const record = db.media.find((m) => m.id === req.params.id);
  if (!record) return res.status(404).json({ error: 'Media not found' });

  const expectedToken = makeMediaToken(record.id);
  if (req.query.token !== expectedToken) {
    return res.status(403).json({ error: 'Unauthorized private media access' });
  }

  const fullPath = path.join(UPLOADS_DIR, record.storagePath);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'File missing on disk' });
  }

  if (req.query.download === '1') {
    return res.download(fullPath, record.originalFilename);
  }
  res.setHeader('Content-Type', record.mimeType || 'application/octet-stream');
  res.sendFile(fullPath);
});

app.delete('/api/media/:id', (req, res) => {
  const db = readDb();
  const idx = db.media.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Media record not found' });

  const [removed] = db.media.splice(idx, 1);
  const fullPath = path.join(UPLOADS_DIR, removed.storagePath);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
  writeDb(db);
  res.json({ ok: true, deletedId: removed.id });
});

// ============================================================================
// VEHICLES CRUD
// ============================================================================
app.get('/api/vehicles', (req, res) => {
  const db = readDb();
  res.json(db.vehicles.map((v) => hydrateVehicle(req, db, v)));
});

app.post('/api/vehicles', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const reg = String(body.registrationNumber || '').trim().toUpperCase();
  const chassis = String(body.chassisNumber || '').trim().toUpperCase();
  const engine = String(body.engineNumber || '').trim().toUpperCase();

  if (!reg || !chassis || !engine || !body.brand || !body.model || !body.manufacturingYear) {
    return res.status(400).json({ error: 'Missing required vehicle identification fields' });
  }
  if (db.vehicles.some((v) => v.registrationNumber.toUpperCase() === reg)) {
    return res.status(409).json({ error: `Duplicate registration number: ${reg}` });
  }
  if (db.vehicles.some((v) => v.chassisNumber.toUpperCase() === chassis)) {
    return res.status(409).json({ error: `Duplicate chassis number: ${chassis}` });
  }
  if (db.vehicles.some((v) => v.engineNumber.toUpperCase() === engine)) {
    return res.status(409).json({ error: `Duplicate engine number: ${engine}` });
  }

  db.counters.vehicle += 1;
  const id = body.id || `veh-${crypto.randomUUID()}`;
  const ts = nowIso();
  const vehicle = {
    id,
    slickVehicleId: formatCode('SLK-VEH', db.counters.vehicle),
    registrationNumber: reg,
    chassisNumber: chassis,
    engineNumber: engine,
    brand: String(body.brand).trim(),
    model: String(body.model).trim(),
    variant: body.variant || '',
    manufacturingYear: Number(body.manufacturingYear),
    colour: body.colour || '',
    fuelType: body.fuelType || 'Battery',
    engineCapacityCc: body.engineCapacityCc ? Number(body.engineCapacityCc) : undefined,
    isGpsInstalled: Boolean(body.isGpsInstalled),
    gps: body.isGpsInstalled ? body.gps : undefined,
    hasInsurance: Boolean(body.hasInsurance),
    insurance: body.hasInsurance ? body.insurance : undefined,
    purchaseDate: body.purchaseDate,
    currentOdometerKm: Number(body.currentOdometerKm || 0),
    lastServiceDate: body.lastServiceDate || '',
    pucCertificateNumber: body.pucCertificateNumber || '',
    pucExpiryDate: body.pucExpiryDate || '',
    additionalNotes: body.additionalNotes || '',
    status: 'Available',
    media: [],
    createdAt: ts,
    updatedAt: ts,
  };

  db.vehicles.unshift(vehicle);
  writeDb(db);
  res.status(201).json(hydrateVehicle(req, db, vehicle));
});

app.put('/api/vehicles/:id', (req, res) => {
  const db = readDb();
  const idx = db.vehicles.findIndex((v) => v.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Vehicle not found' });

  const body = req.body || {};
  const existing = db.vehicles[idx];
  const reg = String(body.registrationNumber ?? existing.registrationNumber).trim().toUpperCase();
  const chassis = String(body.chassisNumber ?? existing.chassisNumber).trim().toUpperCase();
  const engine = String(body.engineNumber ?? existing.engineNumber).trim().toUpperCase();

  if (db.vehicles.some((v) => v.id !== existing.id && v.registrationNumber.toUpperCase() === reg)) {
    return res.status(409).json({ error: `Duplicate registration number: ${reg}` });
  }
  if (db.vehicles.some((v) => v.id !== existing.id && v.chassisNumber.toUpperCase() === chassis)) {
    return res.status(409).json({ error: `Duplicate chassis number: ${chassis}` });
  }
  if (db.vehicles.some((v) => v.id !== existing.id && v.engineNumber.toUpperCase() === engine)) {
    return res.status(409).json({ error: `Duplicate engine number: ${engine}` });
  }

  const updated = {
    ...existing,
    ...body,
    id: existing.id,
    slickVehicleId: existing.slickVehicleId,
    registrationNumber: reg,
    chassisNumber: chassis,
    engineNumber: engine,
    updatedAt: nowIso(),
  };
  db.vehicles[idx] = updated;
  writeDb(db);
  res.json(hydrateVehicle(req, db, updated));
});

app.delete('/api/vehicles/:id', (req, res) => {
  const db = readDb();
  const idx = db.vehicles.findIndex((v) => v.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Vehicle not found' });

  const [removed] = db.vehicles.splice(idx, 1);
  // Release any active battery/charger assignments cleanly without deleting those assets
  for (const asg of db.assignments) {
    if (asg.vehicleId === removed.id && asg.assignmentStatus === 'Active') {
      asg.assignmentStatus = 'Removed';
      asg.removalDate = nowIso();
      asg.updatedAt = nowIso();
      if (asg.componentType === 'battery') {
        const b = db.batteries.find((item) => item.id === asg.componentId);
        if (b) b.status = 'Available';
      } else if (asg.componentType === 'charger') {
        const c = db.chargers.find((item) => item.id === asg.componentId);
        if (c) c.status = 'Available';
      }
    }
  }
  // Remove only media belonging to this vehicle
  const remainingMedia = [];
  for (const m of db.media) {
    if (m.assetType === 'vehicle' && m.assetId === removed.id) {
      const fullPath = path.join(UPLOADS_DIR, m.storagePath);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } else {
      remainingMedia.push(m);
    }
  }
  db.media = remainingMedia;
  writeDb(db);
  res.json({ ok: true });
});

// ============================================================================
// CHARGERS CRUD
// ============================================================================
app.get('/api/chargers', (req, res) => {
  const db = readDb();
  res.json(db.chargers.map((c) => hydrateCharger(req, db, c)));
});

app.post('/api/chargers', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const serial = String(body.serialNumber || '').trim().toUpperCase();
  const ident = String(body.identificationNumber || '').trim().toUpperCase();

  if (!body.brand || !body.model || !serial) {
    return res.status(400).json({ error: 'Charger brand, model, and serial number are required' });
  }
  if (db.chargers.some((c) => c.serialNumber.toUpperCase() === serial)) {
    return res.status(409).json({ error: `Duplicate charger serial number: ${serial}` });
  }
  if (ident && db.chargers.some((c) => (c.identificationNumber || '').toUpperCase() === ident)) {
    return res.status(409).json({ error: `Duplicate charger identification number: ${ident}` });
  }

  db.counters.charger += 1;
  const ts = nowIso();
  const charger = {
    id: body.id || `chg-${crypto.randomUUID()}`,
    slickChargerId: formatCode('SLK-CHG', db.counters.charger),
    brand: String(body.brand).trim(),
    model: String(body.model).trim(),
    serialNumber: serial,
    identificationNumber: ident || '',
    outputVoltage: body.outputVoltage || '',
    outputCurrent: body.outputCurrent || '',
    wattage: body.wattage || '',
    purchaseDate: body.purchaseDate || '',
    warrantyExpiryDate: body.warrantyExpiryDate || '',
    additionalNotes: body.additionalNotes || '',
    status: 'Available',
    media: [],
    createdAt: ts,
    updatedAt: ts,
  };
  db.chargers.unshift(charger);
  writeDb(db);
  res.status(201).json(hydrateCharger(req, db, charger));
});

app.put('/api/chargers/:id', (req, res) => {
  const db = readDb();
  const idx = db.chargers.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Charger not found' });

  const existing = db.chargers[idx];
  const body = req.body || {};
  const serial = String(body.serialNumber ?? existing.serialNumber).trim().toUpperCase();
  const ident = String(body.identificationNumber ?? existing.identificationNumber ?? '').trim().toUpperCase();

  if (db.chargers.some((c) => c.id !== existing.id && c.serialNumber.toUpperCase() === serial)) {
    return res.status(409).json({ error: `Duplicate charger serial number: ${serial}` });
  }
  if (ident && db.chargers.some((c) => c.id !== existing.id && (c.identificationNumber || '').toUpperCase() === ident)) {
    return res.status(409).json({ error: `Duplicate charger identification number: ${ident}` });
  }

  const updated = {
    ...existing,
    ...body,
    id: existing.id,
    slickChargerId: existing.slickChargerId,
    serialNumber: serial,
    identificationNumber: ident,
    updatedAt: nowIso(),
  };
  db.chargers[idx] = updated;
  writeDb(db);
  res.json(hydrateCharger(req, db, updated));
});

app.delete('/api/chargers/:id', (req, res) => {
  const db = readDb();
  const idx = db.chargers.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Charger not found' });
  const [removed] = db.chargers.splice(idx, 1);

  db.media = db.media.filter((m) => {
    if (m.assetType === 'charger' && m.assetId === removed.id) {
      const fullPath = path.join(UPLOADS_DIR, m.storagePath);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      return false;
    }
    return true;
  });
  writeDb(db);
  res.json({ ok: true });
});

// ============================================================================
// BATTERIES CRUD
// ============================================================================
app.get('/api/batteries', (req, res) => {
  const db = readDb();
  res.json(db.batteries.map((b) => hydrateBattery(req, db, b)));
});

app.post('/api/batteries', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const serial = String(body.serialNumber || '').trim().toUpperCase();
  const ident = String(body.identificationNumber || '').trim().toUpperCase();

  if (!body.brand || !body.model || !serial) {
    return res.status(400).json({ error: 'Battery brand, model, and serial number are required' });
  }
  if (db.batteries.some((b) => b.serialNumber.toUpperCase() === serial)) {
    return res.status(409).json({ error: `Duplicate battery serial number: ${serial}` });
  }
  if (ident && db.batteries.some((b) => (b.identificationNumber || '').toUpperCase() === ident)) {
    return res.status(409).json({ error: `Duplicate battery identification number: ${ident}` });
  }

  db.counters.battery += 1;
  const ts = nowIso();
  const battery = {
    id: body.id || `bat-${crypto.randomUUID()}`,
    slickBatteryId: formatCode('SLK-BAT', db.counters.battery),
    brand: String(body.brand).trim(),
    model: String(body.model).trim(),
    serialNumber: serial,
    identificationNumber: ident || '',
    bmsMacAddress: body.bmsMacAddress || '',
    voltage: body.voltage || '',
    capacityAh: body.capacityAh || '',
    chemistry: body.chemistry || '',
    manufacturingDate: body.manufacturingDate || '',
    purchaseDate: body.purchaseDate || '',
    warrantyExpiryDate: body.warrantyExpiryDate || '',
    additionalNotes: body.additionalNotes || '',
    status: 'Available',
    media: [],
    createdAt: ts,
    updatedAt: ts,
  };
  db.batteries.unshift(battery);
  writeDb(db);
  res.status(201).json(hydrateBattery(req, db, battery));
});

app.put('/api/batteries/:id', (req, res) => {
  const db = readDb();
  const idx = db.batteries.findIndex((b) => b.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Battery not found' });

  const existing = db.batteries[idx];
  const body = req.body || {};
  const serial = String(body.serialNumber ?? existing.serialNumber).trim().toUpperCase();
  const ident = String(body.identificationNumber ?? existing.identificationNumber ?? '').trim().toUpperCase();

  if (db.batteries.some((b) => b.id !== existing.id && b.serialNumber.toUpperCase() === serial)) {
    return res.status(409).json({ error: `Duplicate battery serial number: ${serial}` });
  }
  if (ident && db.batteries.some((b) => b.id !== existing.id && (b.identificationNumber || '').toUpperCase() === ident)) {
    return res.status(409).json({ error: `Duplicate battery identification number: ${ident}` });
  }

  const updated = {
    ...existing,
    ...body,
    id: existing.id,
    slickBatteryId: existing.slickBatteryId,
    serialNumber: serial,
    identificationNumber: ident,
    updatedAt: nowIso(),
  };
  db.batteries[idx] = updated;
  writeDb(db);
  res.json(hydrateBattery(req, db, updated));
});

app.delete('/api/batteries/:id', (req, res) => {
  const db = readDb();
  const idx = db.batteries.findIndex((b) => b.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Battery not found' });
  const [removed] = db.batteries.splice(idx, 1);

  db.media = db.media.filter((m) => {
    if (m.assetType === 'battery' && m.assetId === removed.id) {
      const fullPath = path.join(UPLOADS_DIR, m.storagePath);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      return false;
    }
    return true;
  });
  writeDb(db);
  res.json({ ok: true });
});

// ============================================================================
// COMPONENT ASSIGNMENTS (Battery <-> Vehicle, Charger <-> Vehicle)
// ============================================================================
app.get('/api/assignments', (_req, res) => {
  const db = readDb();
  res.json(db.assignments);
});

app.post('/api/assignments/assign', (req, res) => {
  const db = readDb();
  const { componentType, componentId, vehicleId, notes } = req.body || {};
  if (!['battery', 'charger'].includes(componentType) || !componentId || !vehicleId) {
    return res.status(400).json({ error: 'componentType, componentId, and vehicleId are required' });
  }

  const collection = componentType === 'battery' ? db.batteries : db.chargers;
  const comp = collection.find((c) => c.id === componentId);
  const veh = db.vehicles.find((v) => v.id === vehicleId);
  if (!comp || !veh) {
    return res.status(404).json({ error: 'Component or vehicle not found' });
  }

  const ts = nowIso();
  let previousVehicleId;

  // If this component was actively assigned to another vehicle, mark previous record Replaced
  for (const asg of db.assignments) {
    if (
      asg.componentType === componentType &&
      asg.componentId === componentId &&
      asg.assignmentStatus === 'Active'
    ) {
      previousVehicleId = asg.vehicleId;
      asg.assignmentStatus = 'Replaced';
      asg.replacementDate = ts;
      asg.updatedAt = ts;
    }
  }

  // If the target vehicle already had a different active component of same type, mark that Replaced & free it
  for (const asg of db.assignments) {
    if (
      asg.componentType === componentType &&
      asg.vehicleId === vehicleId &&
      asg.componentId !== componentId &&
      asg.assignmentStatus === 'Active'
    ) {
      asg.assignmentStatus = 'Replaced';
      asg.replacementDate = ts;
      asg.updatedAt = ts;
      const prevComp = collection.find((c) => c.id === asg.componentId);
      if (prevComp) prevComp.status = 'Available';
    }
  }

  const record = {
    id: `asg-${crypto.randomUUID()}`,
    componentType,
    componentId,
    vehicleId,
    previousVehicleId,
    assignmentDate: ts,
    assignmentStatus: 'Active',
    notes: notes || '',
    createdAt: ts,
    updatedAt: ts,
  };

  comp.status = 'Assigned';
  comp.updatedAt = ts;

  // Sync any driver assigned to this vehicle
  for (const drv of db.drivers) {
    if (drv.assignedVehicleId === vehicleId) {
      if (componentType === 'battery') drv.assignedBatteryId = componentId;
      if (componentType === 'charger') drv.assignedChargerId = componentId;
      drv.lastAppSyncAt = ts;
      drv.updatedAt = ts;
    }
  }

  db.assignments.unshift(record);
  writeDb(db);
  res.status(201).json(record);
});

app.post('/api/assignments/remove', (req, res) => {
  const db = readDb();
  const { componentType, componentId, vehicleId } = req.body || {};
  const ts = nowIso();
  const collection = componentType === 'battery' ? db.batteries : db.chargers;
  const comp = collection.find((c) => c.id === componentId);

  let updatedCount = 0;
  for (const asg of db.assignments) {
    if (
      asg.componentType === componentType &&
      asg.componentId === componentId &&
      (!vehicleId || asg.vehicleId === vehicleId) &&
      asg.assignmentStatus === 'Active'
    ) {
      asg.assignmentStatus = 'Removed';
      asg.removalDate = ts;
      asg.updatedAt = ts;
      updatedCount += 1;
    }
  }

  if (comp) {
    comp.status = 'Available';
    comp.updatedAt = ts;
  }

  for (const drv of db.drivers) {
    if (componentType === 'battery' && drv.assignedBatteryId === componentId) {
      drv.assignedBatteryId = undefined;
      drv.lastAppSyncAt = ts;
    }
    if (componentType === 'charger' && drv.assignedChargerId === componentId) {
      drv.assignedChargerId = undefined;
      drv.lastAppSyncAt = ts;
    }
  }

  writeDb(db);
  res.json({ ok: true, updatedCount });
});

// ============================================================================
// OTP ENDPOINTS FOR DRIVER ONBOARDING STEP 1 (Live 2Factor.in SMS OTP Only)
// ============================================================================
async function syncOtpConfigToSupabase(apiKey, templateName) {
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (!sbUrl || !sbKey || !apiKey) return;
  try {
    await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'otp_config',
        fixed_amount_inr: 0,
        title: 'Slick 2Factor OTP Config',
        upi_id: null,
        instructions: JSON.stringify({ apiKey, templateName: templateName || '' }),
        require_before_assignment: false,
        updated_at: nowIso(),
      }),
    });
  } catch {
    // Ignore remote mirror error
  }
}

async function syncRazorpayConfigToSupabase(keyId, keySecret) {
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (!sbUrl || !sbKey || !keyId || !keySecret) return;
  try {
    await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'razorpay_config',
        fixed_amount_inr: 0,
        title: 'Slick Razorpay Gateway Config',
        upi_id: null,
        instructions: JSON.stringify({ keyId, keySecret }),
        require_before_assignment: false,
        updated_at: nowIso(),
      }),
    });
  } catch {
    // Ignore remote mirror error
  }
}

app.get('/api/otp/config', (_req, res) => {
  const { apiKey, templateName } = getTwoFactorConfig();
  res.json({
    configured: Boolean(apiKey),
    provider: apiKey ? '2factor' : 'unconfigured',
    templateName: templateName || '',
  });
});

app.post('/api/otp/config', async (req, res) => {
  const apiKey = String(req.body?.apiKey || '').trim();
  const templateName = String(req.body?.templateName || '').trim();
  if (!apiKey) {
    return res.status(400).json({ error: '2Factor API Key is required' });
  }
  fs.writeFileSync(
    OTP_CONFIG_FILE,
    JSON.stringify({ apiKey, templateName, updatedAt: nowIso() }, null, 2)
  );
  await syncOtpConfigToSupabase(apiKey, templateName);
  res.json({ ok: true, configured: true, provider: '2factor', templateName });
});

app.post('/api/otp/send', async (req, res) => {
  const phone = normalizePhone(req.body?.mobileNumber || '');
  if (phone.length !== 10) {
    return res.status(400).json({ error: 'Valid 10-digit Indian mobile number required' });
  }

  const { apiKey, templateName } = getTwoFactorConfig();
  if (!apiKey) {
    return res.status(400).json({
      error: '2Factor.in live API key is not configured. Click "Configure 2Factor API Key" and paste your live key.',
    });
  }

  try {
    const endpoint = templateName
      ? `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN/${encodeURIComponent(templateName)}`
      : `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN`;
    const tfRes = await fetch(endpoint);
    const tfJson = await tfRes.json();
    if (!tfRes.ok || tfJson.Status !== 'Success' || !tfJson.Details) {
      return res.status(502).json({
        error: tfJson.Details || '2Factor SMS gateway rejected the OTP request',
      });
    }
    otpStore.set(phone, {
      provider: '2factor',
      sessionId: tfJson.Details,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return res.json({
      ok: true,
      provider: '2factor',
      message: `SMS OTP sent to +91 ${phone}. Ask the driver for the OTP.`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to reach 2Factor SMS API',
    });
  }
});

app.post('/api/otp/verify', async (req, res) => {
  const phone = normalizePhone(req.body?.mobileNumber || '');
  const code = String(req.body?.otp || '').trim();
  const stored = otpStore.get(phone);
  const { apiKey } = getTwoFactorConfig();

  if (!apiKey) {
    return res.status(400).json({ verified: false, error: '2Factor.in live API key is not configured.' });
  }
  if (!stored?.sessionId) {
    return res.status(400).json({ verified: false, error: 'Please send an OTP to the driver first.' });
  }

  try {
    const verifyUrl = `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/VERIFY/${encodeURIComponent(stored.sessionId)}/${encodeURIComponent(code)}`;
    const tfRes = await fetch(verifyUrl);
    const tfJson = await tfRes.json();
    if (tfRes.ok && tfJson.Status === 'Success') {
      otpStore.delete(phone);
      return res.json({ verified: true, provider: '2factor' });
    }
    return res.status(400).json({
      verified: false,
      error: tfJson.Details || 'Invalid or expired OTP from driver.',
    });
  } catch (err) {
    return res.status(502).json({
      verified: false,
      error: err instanceof Error ? err.message : 'Failed to verify OTP with 2Factor',
    });
  }
});

// ============================================================================
// EMAIL OTP ENDPOINTS (Custom Domain e.g. verification@slickelectric.in)
// ============================================================================
app.get('/api/email-otp/config', (_req, res) => {
  const cfg = getEmailConfig();
  res.json({
    configured: cfg.provider !== 'unconfigured',
    provider: cfg.provider,
    fromAddress: cfg.fromAddress,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    smtpUser: cfg.smtpUser,
  });
});

app.post('/api/email-otp/config', (req, res) => {
  const body = req.body || {};
  const mode = String(body.provider || 'smtp');
  const fromAddress = String(
    body.fromAddress || 'Slick Electric <verification@slickelectric.in>'
  ).trim();

  if (mode === 'resend') {
    const resendApiKey = String(body.resendApiKey || '').trim();
    if (!resendApiKey) {
      return res.status(400).json({ error: 'Resend API Key is required' });
    }
    fs.writeFileSync(
      EMAIL_CONFIG_FILE,
      JSON.stringify({ resendApiKey, fromAddress, updatedAt: nowIso() }, null, 2)
    );
    return res.json({ ok: true, configured: true, provider: 'resend', fromAddress });
  }

  const smtpHost = String(body.smtpHost || '').trim();
  const smtpPort = Number(body.smtpPort || 465);
  const smtpUser = String(body.smtpUser || '').trim();
  const smtpPass = String(body.smtpPass || '').trim();
  if (!smtpHost || !smtpUser || !smtpPass) {
    return res.status(400).json({ error: 'SMTP Host, Username, and Password are required' });
  }
  fs.writeFileSync(
    EMAIL_CONFIG_FILE,
    JSON.stringify(
      { smtpHost, smtpPort, smtpUser, smtpPass, fromAddress, updatedAt: nowIso() },
      null,
      2
    )
  );
  return res.json({ ok: true, configured: true, provider: 'smtp', fromAddress });
});

app.post('/api/email-otp/send', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }

  const cfg = getEmailConfig();
  if (cfg.provider === 'unconfigured') {
    return res.status(400).json({
      error:
        'Custom domain email sender (e.g. verification@slickelectric.in) is not configured yet. Click "Configure Email Sender" to add SMTP or Resend credentials.',
    });
  }

  const code = String(crypto.randomInt(100000, 999999));
  const subject = 'Slick Electric — Driver Email Verification OTP';
  const logoPath = path.join(__dirname, 'assets', 'slick-logo.png');
  const hasLogo = fs.existsSync(logoPath);
  const logoBase64 = hasLogo ? fs.readFileSync(logoPath).toString('base64') : '';

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="margin-bottom:20px;">
        ${
          hasLogo
            ? '<img src="cid:slick-logo" alt="Slick Electric" style="height:40px;width:auto;display:block;" />'
            : '<div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>'
        }
      </div>
      <div style="height:2px;background:#C8F23A;margin-bottom:20px;border-radius:2px;"></div>
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px;font-weight:800;">Verify Your Email Address</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 18px;">
        Welcome to <strong>Slick Electric</strong>. Share this 6-digit verification code with your onboarding coordinator or enter it in the driver registration form:
      </p>
      <div style="margin:20px 0;padding:18px;background:#0f172a;border-radius:14px;text-align:center;font-size:30px;font-weight:800;letter-spacing:8px;color:#C8F23A;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:18px 0 0;">
        This OTP expires in 10 minutes. If you did not request driver onboarding with Slick Electric, please ignore this email.<br/>
        Sent from ${cfg.fromAddress.replace(/[<>]/g, '')}
      </p>
    </div>
  `;

  try {
    if (cfg.provider === 'resend') {
      const resendBody = {
        from: cfg.fromAddress,
        to: [email],
        subject,
        html,
        ...(hasLogo
          ? {
              attachments: [
                {
                  filename: 'slick-logo.png',
                  content: logoBase64,
                  content_id: 'slick-logo',
                },
              ],
            }
          : {}),
      };
      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(resendBody),
      });
      const rJson = await rRes.json();
      if (!rRes.ok) {
        return res.status(502).json({
          error: rJson.message || 'Resend rejected the verification email request',
        });
      }
    } else {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      await transporter.sendMail({
        from: cfg.fromAddress,
        to: email,
        subject,
        html,
        ...(hasLogo
          ? {
              attachments: [
                {
                  filename: 'slick-logo.png',
                  path: logoPath,
                  cid: 'slick-logo',
                },
              ],
            }
          : {}),
      });
    }

    emailOtpStore.set(email, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return res.json({
      ok: true,
      provider: cfg.provider,
      fromAddress: cfg.fromAddress,
      message: `Verification OTP sent to ${email} from ${cfg.fromAddress}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send verification email',
    });
  }
});

app.post('/api/email-otp/verify', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.otp || '').trim();
  const stored = emailOtpStore.get(email);
  if (!stored) {
    return res.status(400).json({ verified: false, error: 'Please send an email OTP first.' });
  }
  if (Date.now() > stored.expiresAt) {
    emailOtpStore.delete(email);
    return res.status(400).json({ verified: false, error: 'Email OTP expired. Please resend.' });
  }
  if (stored.code !== code) {
    return res.status(400).json({ verified: false, error: 'Invalid Email OTP.' });
  }
  emailOtpStore.delete(email);
  return res.json({ verified: true });
});

// ============================================================================
// STAFF ACCOUNTS & STAFF EMAIL OTP LOGIN (STRICT ALLOW-LIST)
// ============================================================================
const staffOtpStore = new Map();
const STAFF_ACCOUNTS_ROW_ID = 'staff_accounts';

function getSupabaseServerConfig() {
  const url = (readDotEnvKey('VITE_SUPABASE_URL') || readDotEnvKey('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const key = (readDotEnvKey('SUPABASE_SERVICE_ROLE_KEY') || readDotEnvKey('VITE_SUPABASE_ANON_KEY') || readDotEnvKey('SUPABASE_ANON_KEY') || '').trim();
  return { url, key };
}

async function readStaffAccountsServer() {
  const { url, key } = getSupabaseServerConfig();
  if (url && key) {
    const res = await fetch(
      `${url}/rest/v1/deposit_settings?id=eq.${STAFF_ACCOUNTS_ROW_ID}&select=instructions&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } }
    );
    if (!res.ok) {
      throw new Error(`Database lookup failed (${res.status}). Unable to verify staff account.`);
    }
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0]?.instructions) {
      const parsed = JSON.parse(String(rows[0].instructions));
      if (Array.isArray(parsed)) return parsed;
    }
    return [];
  }
  const db = readDb();
  return Array.isArray(db.staffAccounts) ? db.staffAccounts : [];
}

async function writeStaffAccountsServer(list) {
  const { url, key } = getSupabaseServerConfig();
  const nowStr = new Date().toISOString();
  if (url && key) {
    const res = await fetch(`${url}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: STAFF_ACCOUNTS_ROW_ID,
        fixed_amount_inr: list.length,
        title: 'Slick Staff Accounts',
        upi_id: null,
        instructions: JSON.stringify(list),
        require_before_assignment: false,
        updated_at: nowStr,
      }),
    });
    if (res.ok) return;
  }
  const db = readDb();
  db.staffAccounts = list;
  writeDb(db);
}

app.get('/api/staff-accounts', async (_req, res) => {
  try {
    const list = await readStaffAccountsServer();
    return res.json(list);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load staff accounts' });
  }
});

app.post('/api/staff-accounts', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const role = String(req.body?.role || 'Field Staff').trim() || 'Field Staff';
    const phone = String(req.body?.phone || '').trim() || undefined;
    const status = req.body?.status === 'Inactive' ? 'Inactive' : 'Active';
    if (!name) return res.status(400).json({ error: 'Staff name is required.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    const list = await readStaffAccountsServer();
    if (list.some((s) => String(s.email || '').toLowerCase() === email)) {
      return res.status(409).json({ error: 'A staff account with this email already exists.' });
    }
    const nowStr = new Date().toISOString();
    const record = {
      id: `stf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      role,
      phone,
      status,
      createdAt: nowStr,
      updatedAt: nowStr,
    };
    await writeStaffAccountsServer([record, ...list]);
    return res.status(201).json(record);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create staff account' });
  }
});

app.patch('/api/staff-accounts/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const list = await readStaffAccountsServer();
    const idx = list.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Staff account not found.' });
    const nextEmail = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : list[idx].email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (list.some((s, i) => i !== idx && String(s.email || '').toLowerCase() === nextEmail)) {
      return res.status(409).json({ error: 'Another staff account already uses this email.' });
    }
    const updated = {
      ...list[idx],
      name: req.body?.name !== undefined ? String(req.body.name).trim() : list[idx].name,
      email: nextEmail,
      role: req.body?.role !== undefined ? String(req.body.role).trim() || 'Field Staff' : list[idx].role,
      phone: req.body?.phone !== undefined ? String(req.body.phone).trim() || undefined : list[idx].phone,
      status: req.body?.status === 'Inactive' ? 'Inactive' : req.body?.status === 'Active' ? 'Active' : list[idx].status,
      updatedAt: new Date().toISOString(),
    };
    list[idx] = updated;
    await writeStaffAccountsServer(list);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update staff account' });
  }
});

app.delete('/api/staff-accounts/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const list = await readStaffAccountsServer();
    await writeStaffAccountsServer(list.filter((s) => s.id !== id));
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete staff account' });
  }
});

app.post('/api/staff/otp/send', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  let staffList;
  try {
    staffList = await readStaffAccountsServer();
  } catch (err) {
    return res.status(503).json({
      error: err instanceof Error ? err.message : 'Unable to reach Supabase database to verify staff account.',
    });
  }
  const staff = staffList.find((s) => String(s.email || '').toLowerCase() === email);
  if (!staff) {
    return res.status(403).json({
      error: 'This email is not registered as a Slick Staff account. Ask your Admin to add you in Slick Admin → Staff Accounts.',
    });
  }
  if (staff.status !== 'Active') {
    return res.status(403).json({
      error: 'This staff account is inactive. Contact your Admin to re-enable access.',
    });
  }

  const cfg = getEmailConfig();
  if (cfg.provider === 'unconfigured') {
    return res.status(400).json({
      error: 'Email sender (Resend / SMTP) is not configured on the server yet.',
    });
  }

  const code = String(crypto.randomInt(100000, 999999));
  const subject = 'Slick Staff — Your Login OTP';
  const logoPath = path.join(__dirname, 'assets', 'slick-logo.png');
  const hasLogo = fs.existsSync(logoPath);
  const logoBase64 = hasLogo ? fs.readFileSync(logoPath).toString('base64') : '';

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="margin-bottom:20px;">
        ${
          hasLogo
            ? '<img src="cid:slick-logo" alt="Slick Electric" style="height:40px;width:auto;display:block;" />'
            : '<div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK STAFF</div>'
        }
      </div>
      <div style="height:2px;background:#C8F23A;margin-bottom:20px;border-radius:2px;"></div>
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px;font-weight:800;">Slick Staff Login Code</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 18px;">
        Hi <strong>${staff.name}</strong>, use this 6-digit OTP to sign in to the <strong>Slick Staff</strong> app (${staff.role}):
      </p>
      <div style="margin:20px 0;padding:18px;background:#0f172a;border-radius:14px;text-align:center;font-size:30px;font-weight:800;letter-spacing:8px;color:#C8F23A;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:18px 0 0;">
        This OTP expires in 10 minutes. Do not share this code with anyone.<br/>
        Sent from ${cfg.fromAddress.replace(/[<>]/g, '')}
      </p>
    </div>
  `;

  try {
    if (cfg.provider === 'resend') {
      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [email],
          subject,
          html,
          ...(hasLogo
            ? {
                attachments: [
                  {
                    filename: 'slick-logo.png',
                    content: logoBase64,
                    content_id: 'slick-logo',
                  },
                ],
              }
            : {}),
        }),
      });
      const rJson = await rRes.json();
      if (!rRes.ok) {
        return res.status(502).json({ error: rJson.message || 'Resend rejected the login OTP email.' });
      }
    } else {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
      });
      await transporter.sendMail({
        from: cfg.fromAddress,
        to: email,
        subject,
        html,
        ...(hasLogo ? { attachments: [{ filename: 'slick-logo.png', path: logoPath, cid: 'slick-logo' }] } : {}),
      });
    }

    staffOtpStore.set(email, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
    return res.json({
      ok: true,
      message: `Login OTP sent to ${email}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send staff OTP email.',
    });
  }
});

app.post('/api/staff/otp/verify', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.otp || '').trim();
  const stored = staffOtpStore.get(email);
  if (!stored) {
    return res.status(400).json({ verified: false, error: 'Please request a login OTP first.' });
  }
  if (Date.now() > stored.expiresAt) {
    staffOtpStore.delete(email);
    return res.status(400).json({ verified: false, error: 'OTP expired. Please request a new OTP.' });
  }
  if (stored.code !== code) {
    return res.status(400).json({ verified: false, error: 'Invalid OTP code.' });
  }
  staffOtpStore.delete(email);

  const staffList = await readStaffAccountsServer();
  const idx = staffList.findIndex((s) => String(s.email || '').toLowerCase() === email);
  if (idx === -1 || staffList[idx].status !== 'Active') {
    return res.status(403).json({
      verified: false,
      error: 'This staff account is no longer active. Contact your Admin.',
    });
  }
  const nowStr = new Date().toISOString();
  staffList[idx] = { ...staffList[idx], lastLoginAt: nowStr, updatedAt: nowStr };
  await writeStaffAccountsServer(staffList);

  return res.json({
    verified: true,
    staff: staffList[idx],
  });
});

// ============================================================================
// FIXED DEPOSIT SETTINGS & DRIVER DEPOSIT COLLECTION / SKIP
// ============================================================================
app.get('/api/deposit-settings', (_req, res) => {
  const db = readDb();
  res.json(db.depositSettings);
});

app.put('/api/deposit-settings', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const amount = Number(body.fixedAmountInr);
  if (Number.isNaN(amount) || amount < 0) {
    return res.status(400).json({ error: 'Valid fixed deposit amount (INR) is required' });
  }
  db.depositSettings = {
    ...db.depositSettings,
    fixedAmountInr: amount,
    title: String(body.title || db.depositSettings.title || 'Slick Electric Security Deposit').trim(),
    upiId: String(body.upiId ?? db.depositSettings.upiId ?? '').trim(),
    instructions: String(body.instructions ?? db.depositSettings.instructions ?? '').trim(),
    requireBeforeAssignment:
      body.requireBeforeAssignment !== undefined
        ? Boolean(body.requireBeforeAssignment)
        : db.depositSettings.requireBeforeAssignment,
    updatedAt: nowIso(),
  };
  writeDb(db);
  res.json(db.depositSettings);
});

app.post('/api/drivers/:id/deposit', (req, res) => {
  const db = readDb();
  const idx = db.drivers.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Driver not found' });

  const existing = db.drivers[idx];
  const body = req.body || {};
  const action = String(body.action || '').toLowerCase(); // pay | skip | refund | reset
  const ts = nowIso();
  const amount =
    body.amountInr !== undefined
      ? Number(body.amountInr)
      : Number(existing.depositAmountInr ?? db.depositSettings?.fixedAmountInr ?? 5000);

  if (action === 'pay') {
    existing.depositAmountInr = amount;
    existing.depositStatus = 'Paid';
    existing.depositPaymentMethod = String(body.paymentMethod || 'UPI');
    existing.depositTransactionRef = String(body.transactionRef || '');
    existing.depositPaidAt = ts;
    existing.depositNotes = String(body.notes || '');
  } else if (action === 'skip') {
    existing.depositAmountInr = amount;
    existing.depositStatus = 'Skipped';
    existing.depositNotes = String(body.notes || 'Skipped during onboarding / admin override');
  } else if (action === 'refund') {
    existing.depositStatus = 'Refunded';
    existing.depositNotes = String(body.notes || 'Deposit refunded');
  } else {
    existing.depositAmountInr = amount;
    existing.depositStatus = 'Pending';
    existing.depositPaymentMethod = undefined;
    existing.depositTransactionRef = undefined;
    existing.depositPaidAt = undefined;
  }
  existing.updatedAt = ts;
  existing.lastAppSyncAt = ts;
  writeDb(db);
  res.json(hydrateDriver(req, db, existing));
});

// ============================================================================
// BILLING MANAGEMENT: SUBSCRIPTION PLANS & DRIVER SUBSCRIPTIONS
// ============================================================================
function resolveDriverSubscription(db, driver) {
  if (!driver) return null;
  const phoneKey = normalizePhone(driver.mobileNumber || '');
  const raw =
    driver.subscription ||
    db.driverSubscriptions?.[driver.id] ||
    (phoneKey ? db.driverSubscriptions?.[`phone:${phoneKey}`] : null) ||
    null;
  return refreshSubscriptionPenalty(raw);
}

app.get('/api/subscription-plans', (_req, res) => {
  const db = readDb();
  res.json(db.subscriptionPlans || []);
});

app.post('/api/subscription-plans', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  if (!body.name || !String(body.name).trim()) {
    return res.status(400).json({ error: 'Plan name is required' });
  }
  const ts = nowIso();
  const plan = {
    id: body.id || `plan-${crypto.randomUUID().slice(0, 8)}`,
    name: String(body.name).trim(),
    frequency: ['daily', 'weekly', 'monthly', 'custom'].includes(body.frequency)
      ? body.frequency
      : 'weekly',
    customCycleDays:
      body.customCycleDays !== undefined && body.customCycleDays !== ''
        ? Number(body.customCycleDays)
        : undefined,
    baseAmountInr: Number(body.baseAmountInr || 0),
    gstEnabled: Boolean(body.gstEnabled),
    gstPercent: body.gstEnabled ? Number(body.gstPercent ?? 18) : 0,
    cycleStartDayOfWeek:
      body.cycleStartDayOfWeek !== undefined ? Number(body.cycleStartDayOfWeek) : 1,
    cycleEndDayOfWeek:
      body.cycleEndDayOfWeek !== undefined ? Number(body.cycleEndDayOfWeek) : 6,
    cycleStartDayOfMonth:
      body.cycleStartDayOfMonth !== undefined ? Number(body.cycleStartDayOfMonth) : 1,
    cycleEndDayOfMonth:
      body.cycleEndDayOfMonth !== undefined ? Number(body.cycleEndDayOfMonth) : 0,
    dailyStartTime: body.dailyStartTime || '06:00',
    dailyEndTime: body.dailyEndTime || '23:59',
    gracePeriodHours: Number(body.gracePeriodHours ?? 24),
    penaltyType: body.penaltyType === 'fixed' ? 'fixed' : 'percentage',
    penaltyValue: Number(body.penaltyValue ?? 0),
    penaltyFrequency: body.penaltyFrequency === 'per_day' ? 'per_day' : 'one_time',
    description: body.description ? String(body.description).trim() : '',
    isActive: body.isActive !== false,
    createdAt: ts,
    updatedAt: ts,
  };
  db.subscriptionPlans.unshift(plan);
  writeDb(db);
  res.status(201).json(plan);
});

app.put('/api/subscription-plans/:id', (req, res) => {
  const db = readDb();
  const idx = db.subscriptionPlans.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Subscription plan not found' });
  const body = req.body || {};
  const existing = db.subscriptionPlans[idx];
  const updated = {
    ...existing,
    ...body,
    id: existing.id,
    name: body.name !== undefined ? String(body.name).trim() : existing.name,
    baseAmountInr:
      body.baseAmountInr !== undefined ? Number(body.baseAmountInr) : existing.baseAmountInr,
    gstEnabled: body.gstEnabled !== undefined ? Boolean(body.gstEnabled) : existing.gstEnabled,
    gstPercent:
      body.gstPercent !== undefined ? Number(body.gstPercent) : existing.gstPercent,
    gracePeriodHours:
      body.gracePeriodHours !== undefined
        ? Number(body.gracePeriodHours)
        : existing.gracePeriodHours,
    penaltyValue:
      body.penaltyValue !== undefined ? Number(body.penaltyValue) : existing.penaltyValue,
    updatedAt: nowIso(),
  };
  db.subscriptionPlans[idx] = updated;
  writeDb(db);
  res.json(updated);
});

app.delete('/api/subscription-plans/:id', (req, res) => {
  const db = readDb();
  const idx = db.subscriptionPlans.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Subscription plan not found' });
  db.subscriptionPlans.splice(idx, 1);
  writeDb(db);
  res.json({ ok: true });
});

const DEFAULT_TERMS_TITLE = 'Slick Driver Terms & Conditions';
const DEFAULT_TERMS_CONTENT = `1. Vehicle & Battery Usage
You are responsible for operating the assigned Slick Electric vehicle, charger, and JBD Smart BMS battery safely and in accordance with traffic regulations.

2. Security Deposit & Subscription Payments
All scheduled subscription payments must be completed on or before the cycle due date. Late fees or grace-period penalties apply as configured in your assigned plan.

3. Telemetry, GPS & Maintenance
Live GPS tracking and BMS diagnostics may be monitored for fleet safety, theft prevention, and preventive maintenance. Report any vehicle or battery fault promptly via the Profile → Request Service option.

4. Account & Privacy
Your driver profile, KYC documents, and trip telemetry are used strictly for fleet operations and regulatory compliance.`;

app.get('/api/terms', async (_req, res) => {
  const db = readDb();
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.terms_conditions&select=*&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].instructions) {
          return res.json({
            id: 'terms_conditions',
            title: rows[0].title || DEFAULT_TERMS_TITLE,
            content: rows[0].instructions,
            updatedAt: rows[0].updated_at || nowIso(),
          });
        }
      }
    } catch {
      // Fall back to local db
    }
  }
  const local = db.termsSettings || {
    id: 'terms_conditions',
    title: DEFAULT_TERMS_TITLE,
    content: DEFAULT_TERMS_CONTENT,
    updatedAt: nowIso(),
  };
  res.json(local);
});

app.put('/api/terms', async (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const ts = nowIso();
  const next = {
    id: 'terms_conditions',
    title: String(body.title || DEFAULT_TERMS_TITLE).trim() || DEFAULT_TERMS_TITLE,
    content: String(body.content ?? DEFAULT_TERMS_CONTENT).trim(),
    updatedAt: ts,
  };
  db.termsSettings = next;
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: 'terms_conditions',
          fixed_amount_inr: 0,
          title: next.title,
          upi_id: null,
          instructions: next.content,
          require_before_assignment: false,
          updated_at: ts,
        }),
      });
    } catch {
      // Ignore
    }
  }

  res.json(next);
});

async function loadAllDriverRequests(db) {
  const localList = Array.isArray(db.driverRequests) ? db.driverRequests : [];
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.driver_requests&select=instructions,updated_at&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].instructions) {
          const parsed = JSON.parse(rows[0].instructions);
          if (Array.isArray(parsed)) {
            const byId = new Map();
            for (const item of [...localList, ...parsed]) {
              if (!item || !item.id) continue;
              const existing = byId.get(item.id);
              if (
                !existing ||
                String(item.updatedAt || item.createdAt || '') >=
                  String(existing.updatedAt || existing.createdAt || '')
              ) {
                byId.set(item.id, item);
              }
            }
            const merged = Array.from(byId.values()).sort((a, b) =>
              String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
            );
            return merged;
          }
        }
      }
    } catch {
      // Fall back to local list
    }
  }
  return [...localList].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

async function persistAllDriverRequests(db, list) {
  const sorted = [...list].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  db.driverRequests = sorted;
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: 'driver_requests',
          fixed_amount_inr: 0,
          title: 'Slick Driver Service & Leave Requests',
          upi_id: null,
          instructions: JSON.stringify(sorted),
          require_before_assignment: false,
          updated_at: nowIso(),
        }),
      });
    } catch {
      // Ignore remote sync error
    }
  }
  return sorted;
}

app.get('/api/driver-requests', async (req, res) => {
  const db = readDb();
  const phoneFilter = normalizePhone(String(req.query.phone || ''));
  const all = await loadAllDriverRequests(db);
  if (phoneFilter) {
    return res.json(all.filter((r) => normalizePhone(r.driverPhone || '') === phoneFilter));
  }
  res.json(all);
});

app.post('/api/driver-requests', async (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const kind =
    body.kind === 'leave'
      ? 'leave'
      : body.kind === 'service'
        ? 'service'
        : body.kind === 'issue'
          ? 'issue'
          : '';
  if (!kind) {
    return res.status(400).json({ error: 'kind must be "service", "leave", or "issue".' });
  }
  const title = String(body.title || '').trim();
  if (!title) {
    return res.status(400).json({ error: 'Request title / reason is required.' });
  }
  const cleanPhone = normalizePhone(String(body.driverPhone || body.mobileNumber || ''));
  const matchedDriver = cleanPhone
    ? (db.drivers || []).find((d) => normalizePhone(d.mobileNumber) === cleanPhone)
    : null;
  const ts = nowIso();
  const idPrefix = kind === 'leave' ? 'lve' : kind === 'issue' ? 'iss' : 'svc';
  const record = {
    id: String(body.id || `${idPrefix}-${crypto.randomUUID()}`),
    kind,
    driverId: String(body.driverId || matchedDriver?.id || '').trim() || undefined,
    slickDriverId: String(body.slickDriverId || matchedDriver?.slickDriverId || '').trim() || undefined,
    driverName: String(body.driverName || matchedDriver?.fullName || 'Slick Driver').trim(),
    driverPhone:
      cleanPhone.length === 10
        ? `+91 ${cleanPhone}`
        : String(body.driverPhone || matchedDriver?.mobileNumber || '').trim(),
    driverEmail: String(body.driverEmail || matchedDriver?.email || '').trim() || undefined,
    vehicleRegNo: String(body.vehicleRegNo || '').trim() || undefined,
    title,
    details: String(body.details || '').trim() || undefined,
    fromDate: kind === 'leave' ? String(body.fromDate || '').trim() || undefined : undefined,
    toDate: kind === 'leave' ? String(body.toDate || body.fromDate || '').trim() || undefined : undefined,
    issuePhotoUrl: body.issuePhotoUrl ? String(body.issuePhotoUrl) : undefined,
    issuePhotoPath: body.issuePhotoPath ? String(body.issuePhotoPath) : undefined,
    voiceNoteUrl: body.voiceNoteUrl ? String(body.voiceNoteUrl) : undefined,
    voiceNotePath: body.voiceNotePath ? String(body.voiceNotePath) : undefined,
    voiceDurationSec:
      body.voiceDurationSec !== undefined ? Number(body.voiceDurationSec) || undefined : undefined,
    status: 'Pending',
    adminNote: undefined,
    createdAt: String(body.createdAt || ts),
    updatedAt: ts,
  };
  const current = await loadAllDriverRequests(db);
  const next = [record, ...current.filter((x) => x.id !== record.id)];
  await persistAllDriverRequests(db, next);
  res.status(201).json(record);
});

app.patch('/api/driver-requests/:id', async (req, res) => {
  const db = readDb();
  const reqId = String(req.params.id || '').trim();
  const body = req.body || {};
  const allowed = ['Pending', 'Approved', 'Scheduled', 'In Progress', 'Completed', 'Rejected'];
  const status = body.status !== undefined ? String(body.status || '').trim() : undefined;
  if (status !== undefined && !allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid status value.' });
  }
  const current = await loadAllDriverRequests(db);
  const idx = current.findIndex((r) => r.id === reqId);
  if (idx < 0) {
    return res.status(404).json({ error: 'Request not found.' });
  }
  const ts = nowIso();
  const updated = {
    ...current[idx],
    status: status ?? current[idx].status,
    adminNote: body.adminNote !== undefined ? String(body.adminNote || '').trim() || undefined : current[idx].adminNote,
    scheduledDate:
      body.scheduledDate !== undefined
        ? String(body.scheduledDate || '').trim() || undefined
        : current[idx].scheduledDate,
    scheduledTime:
      body.scheduledTime !== undefined
        ? String(body.scheduledTime || '').trim() || undefined
        : current[idx].scheduledTime,
    assignedAgentName:
      body.assignedAgentName !== undefined
        ? String(body.assignedAgentName || '').trim() || undefined
        : current[idx].assignedAgentName,
    assignedAgentPhone:
      body.assignedAgentPhone !== undefined
        ? String(body.assignedAgentPhone || '').trim() || undefined
        : current[idx].assignedAgentPhone,
    odoStage: body.odoStage !== undefined ? body.odoStage : current[idx].odoStage,
    beforeOdoPhotoUrl:
      body.beforeOdoPhotoUrl !== undefined
        ? body.beforeOdoPhotoUrl
        : current[idx].beforeOdoPhotoUrl,
    beforeOdoKm:
      body.beforeOdoKm !== undefined ? body.beforeOdoKm : current[idx].beforeOdoKm,
    beforeOdoSubmittedAt:
      body.beforeOdoSubmittedAt !== undefined
        ? body.beforeOdoSubmittedAt
        : current[idx].beforeOdoSubmittedAt,
    afterOdoPhotoUrl:
      body.afterOdoPhotoUrl !== undefined
        ? body.afterOdoPhotoUrl
        : current[idx].afterOdoPhotoUrl,
    afterOdoKm:
      body.afterOdoKm !== undefined ? body.afterOdoKm : current[idx].afterOdoKm,
    afterOdoSubmittedAt:
      body.afterOdoSubmittedAt !== undefined
        ? body.afterOdoSubmittedAt
        : current[idx].afterOdoSubmittedAt,
    deductedAmountInr:
      body.deductedAmountInr !== undefined
        ? body.deductedAmountInr
        : current[idx].deductedAmountInr,
    reviewedAt: ts,
    updatedAt: ts,
  };
  const next = [...current];
  next[idx] = updated;
  await persistAllDriverRequests(db, next);
  res.json(updated);
});

app.delete('/api/driver-requests/:id', async (req, res) => {
  const db = readDb();
  const reqId = String(req.params.id || '').trim();
  const current = await loadAllDriverRequests(db);
  const next = current.filter((r) => r.id !== reqId);
  await persistAllDriverRequests(db, next);
  res.json({ ok: true });
});

// ============================================================================
// ZONE MANAGEMENT & PIN CODE GEO BOUNDARY LOOKUP (Synced with Supabase)
// ============================================================================
function simplifyRing(coordsLngLat, maxPts = 72) {
  if (!Array.isArray(coordsLngLat) || coordsLngLat.length < 3) return [];
  const step = Math.max(1, Math.floor(coordsLngLat.length / maxPts));
  const sampled = [];
  for (let i = 0; i < coordsLngLat.length; i += step) {
    const pt = coordsLngLat[i];
    if (Array.isArray(pt) && pt.length >= 2) {
      const lat = Number(pt[1]);
      const lng = Number(pt[0]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        sampled.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
      }
    }
  }
  if (sampled.length >= 3) {
    const first = sampled[0];
    const last = sampled[sampled.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      sampled.push([...first]);
    }
  }
  return sampled;
}

function buildCirclePolygon(centerLat, centerLng, radiusKm = 2.8, points = 24) {
  const ring = [];
  const latDegPerKm = 1 / 110.574;
  const lngDegPerKm = 1 / (111.32 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
  for (let i = 0; i < points; i += 1) {
    const angle = (2 * Math.PI * i) / points;
    const lat = centerLat + Math.sin(angle) * radiusKm * latDegPerKm;
    const lng = centerLng + Math.cos(angle) * radiusKm * lngDegPerKm;
    ring.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
  }
  if (ring.length > 0) ring.push([...ring[0]]);
  return [ring];
}

async function lookupIndianPinArea(rawPin) {
  const pin = String(rawPin || '').replace(/\D/g, '');
  if (pin.length !== 6) {
    throw new Error('Enter a valid 6-digit Indian PIN code.');
  }

  let city = '';
  let state = '';
  try {
    const pRes = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
    if (pRes.ok) {
      const pJson = await pRes.json();
      const office = pJson?.[0]?.PostOffice?.[0];
      if (pJson?.[0]?.Status === 'Success' && office) {
        city = String(office.Block && office.Block !== 'NA' ? `${office.Block}, ${office.District}` : office.District || '').trim();
        state = String(office.State || '').trim();
      }
    }
  } catch {
    // Ignore India Post timeout
  }

  const nomHeaders = {
    'User-Agent': 'SlickElectricAdmin/1.0 (ops@slickelectric.in)',
    Accept: 'application/json',
  };

  let centerLat = null;
  let centerLng = null;
  let polygons = [];

  try {
    const nRes = await fetch(
      `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(pin)}&country=India&format=json&polygon_geojson=1&limit=1`,
      { headers: nomHeaders }
    );
    if (nRes.ok) {
      const rows = await nRes.json();
      const hit = Array.isArray(rows) ? rows[0] : null;
      if (hit) {
        centerLat = Number(hit.lat);
        centerLng = Number(hit.lon);
        const geo = hit.geojson;
        if (geo?.type === 'Polygon' && Array.isArray(geo.coordinates?.[0])) {
          const ring = simplifyRing(geo.coordinates[0]);
          if (ring.length >= 4) polygons = [ring];
        } else if (geo?.type === 'MultiPolygon' && Array.isArray(geo.coordinates)) {
          for (const poly of geo.coordinates) {
            if (Array.isArray(poly?.[0])) {
              const ring = simplifyRing(poly[0]);
              if (ring.length >= 4) polygons.push(ring);
            }
          }
        }
        if (polygons.length === 0 && Array.isArray(hit.boundingbox) && hit.boundingbox.length === 4) {
          const s = Number(hit.boundingbox[0]);
          const n = Number(hit.boundingbox[1]);
          const w = Number(hit.boundingbox[2]);
          const e = Number(hit.boundingbox[3]);
          if (
            Number.isFinite(s) &&
            Number.isFinite(n) &&
            Number.isFinite(w) &&
            Number.isFinite(e) &&
            Math.abs(n - s) > 0.002 &&
            Math.abs(e - w) > 0.002
          ) {
            polygons = [[[s, w], [n, w], [n, e], [s, e], [s, w]]];
          }
        }
      }
    }
  } catch {
    // Ignore Nominatim lookup error
  }

  // Fallback query using City + State if postalcode search had no geometry
  if ((!Number.isFinite(centerLat) || !Number.isFinite(centerLng)) && (city || state)) {
    try {
      const q = [city, state, 'India'].filter(Boolean).join(', ');
      const nRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&polygon_geojson=1&limit=1`,
        { headers: nomHeaders }
      );
      if (nRes.ok) {
        const rows = await nRes.json();
        const hit = Array.isArray(rows) ? rows[0] : null;
        if (hit) {
          centerLat = Number(hit.lat);
          centerLng = Number(hit.lon);
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  if (!Number.isFinite(centerLat) || !Number.isFinite(centerLng)) {
    centerLat = 12.9716;
    centerLng = 77.5946;
  }

  if (polygons.length === 0) {
    polygons = buildCirclePolygon(centerLat, centerLng, 2.8, 24);
  }

  return {
    pinCode: pin,
    city: city || `PIN ${pin}`,
    state: state || 'India',
    centerLat: Number(centerLat.toFixed(6)),
    centerLng: Number(centerLng.toFixed(6)),
    polygons,
  };
}

async function loadZoneStore(db) {
  const localZones = Array.isArray(db.zones) ? db.zones : [];
  const localAssignments =
    db.zoneAssignments && typeof db.zoneAssignments === 'object' ? db.zoneAssignments : {};

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.driver_zones&select=instructions,updated_at&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].instructions) {
          const parsed = JSON.parse(rows[0].instructions);
          if (parsed && Array.isArray(parsed.zones)) {
            return {
              zones: parsed.zones,
              assignments:
                parsed.assignments && typeof parsed.assignments === 'object'
                  ? parsed.assignments
                  : localAssignments,
            };
          }
        }
      }
    } catch {
      // Fall back to local db
    }
  }
  return { zones: localZones, assignments: localAssignments };
}

async function persistZoneStore(db, store) {
  db.zones = Array.isArray(store.zones) ? store.zones : [];
  db.zoneAssignments =
    store.assignments && typeof store.assignments === 'object' ? store.assignments : {};
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: 'driver_zones',
          fixed_amount_inr: 0,
          title: 'Slick Driver Zones & Assignments',
          upi_id: null,
          instructions: JSON.stringify({
            zones: db.zones,
            assignments: db.zoneAssignments,
          }),
          require_before_assignment: false,
          updated_at: nowIso(),
        }),
      });
    } catch {
      // Ignore remote sync failure
    }
  }
  return { zones: db.zones, assignments: db.zoneAssignments };
}

function normalizeZoneIdList(val) {
  if (Array.isArray(val)) {
    return Array.from(new Set(val.map((v) => String(v || '').trim()).filter(Boolean)));
  }
  const single = String(val || '').trim();
  return single ? [single] : [];
}

function resolveDriverAssignedZones(zoneStore, driverId, mobileNumber) {
  const assignments = zoneStore?.assignments || {};
  const cleanPhone = normalizePhone(mobileNumber || '');
  const idList = Array.from(
    new Set([
      ...(driverId ? normalizeZoneIdList(assignments[driverId]) : []),
      ...(cleanPhone ? normalizeZoneIdList(assignments[`phone:${cleanPhone}`]) : []),
    ])
  );
  if (idList.length === 0) return [];
  const zonesById = new Map((zoneStore?.zones || []).map((z) => [z.id, z]));
  return idList.map((id) => zonesById.get(id)).filter(Boolean);
}

function resolveDriverAssignedZone(zoneStore, driverId, mobileNumber) {
  return resolveDriverAssignedZones(zoneStore, driverId, mobileNumber)[0] || null;
}

app.get('/api/zones/lookup-pin/:pin', async (req, res) => {
  try {
    const area = await lookupIndianPinArea(req.params.pin);
    res.json(area);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to lookup PIN code boundary.',
    });
  }
});

app.get('/api/zones', async (_req, res) => {
  const db = readDb();
  const store = await loadZoneStore(db);
  res.json(store);
});

app.post('/api/zones', async (req, res) => {
  const db = readDb();
  const store = await loadZoneStore(db);
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const rawAreas = Array.isArray(body.areas) ? body.areas : [];
  const rawPins = Array.isArray(body.pincodes)
    ? body.pincodes
    : body.pinCode
      ? [body.pinCode]
      : [];

  if (!name) {
    return res.status(400).json({ error: 'Zone name is required.' });
  }

  let areas = rawAreas.filter((a) => a && /^\d{6}$/.test(String(a.pinCode || '')));
  if (areas.length === 0 && rawPins.length > 0) {
    areas = [];
    for (const p of rawPins) {
      const clean = String(p || '').replace(/\D/g, '');
      if (clean.length === 6) {
        areas.push(await lookupIndianPinArea(clean));
      }
    }
  }

  if (areas.length === 0) {
    return res.status(400).json({ error: 'At least one valid 6-digit PIN code is required.' });
  }

  const ts = nowIso();
  const nextNum =
    store.zones.reduce((mx, z) => {
      const m = /(\d+)$/.exec(String(z.code || ''));
      return Math.max(mx, m ? Number(m[1]) : 0);
    }, 0) + 1;

  const avgLat = areas.reduce((s, a) => s + Number(a.centerLat || 0), 0) / areas.length;
  const avgLng = areas.reduce((s, a) => s + Number(a.centerLng || 0), 0) / areas.length;

  const zone = {
    id: `zone-${crypto.randomUUID().slice(0, 8)}`,
    code: `SLK-ZN-${String(nextNum).padStart(3, '0')}`,
    name,
    city: String(body.city || areas[0]?.city || '').trim(),
    state: String(body.state || areas[0]?.state || '').trim(),
    pincodes: areas.map((a) => a.pinCode),
    areas,
    centerLat: Number(avgLat.toFixed(6)),
    centerLng: Number(avgLng.toFixed(6)),
    isActive: body.isActive !== false,
    createdAt: ts,
    updatedAt: ts,
  };

  store.zones = [zone, ...store.zones];
  await persistZoneStore(db, store);
  res.status(201).json(zone);
});

app.put('/api/zones/:id', async (req, res) => {
  const db = readDb();
  const store = await loadZoneStore(db);
  const zoneId = String(req.params.id || '').trim();
  const idx = store.zones.findIndex((z) => z.id === zoneId);
  if (idx < 0) return res.status(404).json({ error: 'Zone not found.' });

  const body = req.body || {};
  const existing = store.zones[idx];
  const areas =
    Array.isArray(body.areas) && body.areas.length > 0 ? body.areas : existing.areas;
  const avgLat = areas.reduce((s, a) => s + Number(a.centerLat || 0), 0) / areas.length;
  const avgLng = areas.reduce((s, a) => s + Number(a.centerLng || 0), 0) / areas.length;

  const updated = {
    ...existing,
    name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
    city: body.city !== undefined ? String(body.city).trim() : existing.city || areas[0]?.city,
    state: body.state !== undefined ? String(body.state).trim() : existing.state || areas[0]?.state,
    areas,
    pincodes: areas.map((a) => a.pinCode),
    centerLat: Number(avgLat.toFixed(6)),
    centerLng: Number(avgLng.toFixed(6)),
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
    updatedAt: nowIso(),
  };

  store.zones[idx] = updated;
  await persistZoneStore(db, store);
  res.json(updated);
});

app.delete('/api/zones/:id', async (req, res) => {
  const db = readDb();
  const store = await loadZoneStore(db);
  const zoneId = String(req.params.id || '').trim();
  store.zones = store.zones.filter((z) => z.id !== zoneId);
  const nextAssignments = {};
  for (const [k, v] of Object.entries(store.assignments || {})) {
    const kept = normalizeZoneIdList(v).filter((id) => id !== zoneId);
    if (kept.length > 0) nextAssignments[k] = kept;
  }
  store.assignments = nextAssignments;
  await persistZoneStore(db, store);
  res.json({ ok: true });
});

app.post('/api/drivers/:id/zone', async (req, res) => {
  const db = readDb();
  const store = await loadZoneStore(db);
  const driverId = String(req.params.id || '').trim();
  const requestedIds = Array.isArray(req.body?.zoneIds)
    ? normalizeZoneIdList(req.body.zoneIds)
    : req.body?.zoneId
      ? normalizeZoneIdList(req.body.zoneId)
      : [];
  const cleanPhone = normalizePhone(req.body?.mobileNumber || '');

  const validZoneSet = new Set((store.zones || []).map((z) => z.id));
  const invalidId = requestedIds.find((id) => !validZoneSet.has(id));
  if (invalidId) {
    return res.status(404).json({ error: `Selected zone (${invalidId}) not found.` });
  }

  const nextAssignments = { ...(store.assignments || {}) };
  if (requestedIds.length > 0) {
    nextAssignments[driverId] = requestedIds;
    if (cleanPhone.length === 10) {
      nextAssignments[`phone:${cleanPhone}`] = requestedIds;
    }
  } else {
    delete nextAssignments[driverId];
    if (cleanPhone.length === 10) {
      delete nextAssignments[`phone:${cleanPhone}`];
    }
  }
  store.assignments = nextAssignments;
  await persistZoneStore(db, store);

  const zonesById = new Map((store.zones || []).map((z) => [z.id, z]));
  const assignedZones = requestedIds.map((id) => zonesById.get(id)).filter(Boolean);
  const assignedZone = assignedZones[0] || null;
  res.json({
    ok: true,
    assignedZoneId: assignedZone?.id || undefined,
    assignedZone,
    assignedZoneIds: assignedZones.map((z) => z.id),
    assignedZones,
  });
});

async function loadZoneAlertsStore(db) {
  const localAlerts = Array.isArray(db.zoneAlerts) ? db.zoneAlerts : [];
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.driver_zone_alerts&select=instructions&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].instructions) {
          const parsed = JSON.parse(rows[0].instructions);
          if (parsed && Array.isArray(parsed.alerts)) {
            return parsed.alerts;
          }
        }
      }
    } catch {
      // Fall back to local db
    }
  }
  return localAlerts;
}

async function persistZoneAlertsStore(db, alerts) {
  db.zoneAlerts = Array.isArray(alerts) ? alerts.slice(0, 150) : [];
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: 'driver_zone_alerts',
          fixed_amount_inr: 0,
          title: 'Slick Driver Zone-Out Alerts',
          upi_id: null,
          instructions: JSON.stringify({ alerts: db.zoneAlerts }),
          require_before_assignment: false,
          updated_at: nowIso(),
        }),
      });
    } catch {
      // Ignore remote sync failure
    }
  }
  return db.zoneAlerts;
}

app.get('/api/zone-alerts', async (_req, res) => {
  const db = readDb();
  const alerts = await loadZoneAlertsStore(db);
  const sorted = [...alerts].sort((a, b) =>
    String(b.triggeredAt || '').localeCompare(String(a.triggeredAt || ''))
  );
  res.json(sorted);
});

app.post('/api/zone-alerts', async (req, res) => {
  const db = readDb();
  const existing = await loadZoneAlertsStore(db);
  const body = req.body || {};
  const driverId = body.driverId ? String(body.driverId).trim() : undefined;
  const driverPhone = String(body.driverPhone || '').trim();
  const cleanPhone = normalizePhone(driverPhone);

  if (body.action === 'resolve') {
    const resolvedAt = String(body.resolvedAt || nowIso());
    const next = existing.map((a) => {
      const aPhone = normalizePhone(a.driverPhone || '');
      const sameDriver =
        (driverId && a.driverId === driverId) ||
        (cleanPhone.length === 10 && aPhone === cleanPhone);
      if (sameDriver && a.status === 'Active') {
        return { ...a, status: 'Resolved', resolvedAt };
      }
      return a;
    });
    const saved = await persistZoneAlertsStore(db, next);
    return res.json({ ok: true, alerts: saved });
  }

  const triggeredAt = String(body.triggeredAt || nowIso());
  const nowMs = new Date(triggeredAt).getTime();
  const dup = existing.find((a) => {
    const aPhone = normalizePhone(a.driverPhone || '');
    const sameDriver =
      (driverId && a.driverId === driverId) ||
      (cleanPhone.length === 10 && aPhone === cleanPhone);
    const ageMs = nowMs - new Date(a.triggeredAt || 0).getTime();
    return sameDriver && a.status === 'Active' && ageMs >= 0 && ageMs < 3 * 60 * 1000;
  });
  if (dup) {
    return res.json({ ok: true, alert: dup, deduplicated: true });
  }

  const record = {
    id: String(body.id || `za-${crypto.randomUUID().slice(0, 8)}`),
    driverId,
    slickDriverId: body.slickDriverId ? String(body.slickDriverId) : undefined,
    driverName: String(body.driverName || 'Slick Driver'),
    driverPhone: driverPhone || (cleanPhone ? `+91 ${cleanPhone}` : ''),
    vehicleRegNo: String(body.vehicleRegNo || ''),
    zoneNames: Array.isArray(body.zoneNames) ? body.zoneNames : [],
    pincodes: Array.isArray(body.pincodes) ? body.pincodes : [],
    lat: Number(body.lat || 0),
    lng: Number(body.lng || 0),
    message: String(
      body.message ||
        'Driver crossed outside assigned operating zone. Vehicle shut-off & penalty warning issued.'
    ),
    status: 'Active',
    triggeredAt,
  };

  const saved = await persistZoneAlertsStore(db, [record, ...existing]);
  return res.status(201).json({ ok: true, alert: record, alerts: saved });
});

app.patch('/api/zone-alerts/:id', async (req, res) => {
  const db = readDb();
  const existing = await loadZoneAlertsStore(db);
  const alertId = String(req.params.id || '').trim();
  const nextStatus = req.body?.status === 'Active' ? 'Active' : 'Resolved';
  const resolvedAt = nextStatus === 'Resolved' ? nowIso() : undefined;

  let updatedRecord = null;
  const next = existing.map((a) => {
    if (a.id === alertId) {
      updatedRecord = { ...a, status: nextStatus, resolvedAt };
      return updatedRecord;
    }
    return a;
  });
  if (!updatedRecord) {
    return res.status(404).json({ error: 'Alert not found.' });
  }
  await persistZoneAlertsStore(db, next);
  res.json(updatedRecord);
});

async function loadAppReleaseConfig(db) {
  const localRelease =
    db.appRelease && typeof db.appRelease === 'object' ? db.appRelease : null;
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.driver_app_release&select=instructions,updated_at&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].instructions) {
          const parsed = JSON.parse(rows[0].instructions);
          if (parsed && typeof parsed === 'object') {
            return {
              ...parsed,
              publishedAt: parsed.publishedAt || rows[0].updated_at,
            };
          }
        }
      }
    } catch {
      // Fall back to local db
    }
  }
  return localRelease;
}

async function persistAppReleaseConfig(db, release) {
  db.appRelease = release;
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: 'driver_app_release',
          fixed_amount_inr: Number(release?.versionCode || 1),
          title: 'Slick Driver App Release',
          upi_id: null,
          instructions: JSON.stringify(release || {}),
          require_before_assignment: Boolean(release?.mandatory !== false),
          updated_at: nowIso(),
        }),
      });
    } catch {
      // Ignore remote sync error
    }
  }
  return db.appRelease;
}

app.get('/api/app-release', async (_req, res) => {
  const db = readDb();
  const rel = await loadAppReleaseConfig(db);
  res.json(
    rel || {
      versionName: '1.0.0',
      versionCode: 1,
      apkUrl: '',
      releaseNotes: '',
      mandatory: true,
    }
  );
});

app.post('/api/app-release', async (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const versionName = String(body.versionName || '').trim() || '1.0.0';
  const versionCode = Math.max(1, Number(body.versionCode || 1));
  const apkUrl = String(body.apkUrl || '').trim();
  const releaseNotes = String(body.releaseNotes || '').trim();
  const mandatory = body.mandatory !== false;

  const release = {
    versionName,
    versionCode,
    apkUrl,
    releaseNotes,
    mandatory,
    publishedAt: nowIso(),
  };

  const saved = await persistAppReleaseConfig(db, release);
  res.json(saved);
});

app.post('/api/app-release/upload-apk', apkUpload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No APK file uploaded.' });
  }
  const baseApiUrl = `${req.protocol}://${req.get('host')}`;
  const downloadUrl = `${baseApiUrl}/api/app-release/download/${encodeURIComponent(req.file.filename)}`;
  res.json({
    ok: true,
    fileName: req.file.originalname,
    storedName: req.file.filename,
    sizeBytes: req.file.size,
    downloadUrl,
  });
});

app.get('/api/app-release/download/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  const filePath = path.join(UPLOADS_DIR, 'app-updates', safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'APK file not found.' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(filePath, safeName);
});

app.get('/api/driver-subscriptions', (_req, res) => {
  const db = readDb();
  const result = {};
  for (const [k, v] of Object.entries(db.driverSubscriptions || {})) {
    if (!k.startsWith('phone:') && v) {
      result[k] = refreshSubscriptionPenalty(v);
    }
  }
  for (const d of db.drivers || []) {
    const sub = resolveDriverSubscription(db, d);
    if (sub) result[d.id] = sub;
  }
  res.json(result);
});

app.post('/api/drivers/:id/subscription', async (req, res) => {
  const db = readDb();
  const driverId = req.params.id;
  const body = req.body || {};
  const sub = body.subscription || null;
  const phoneKey = normalizePhone(body.mobileNumber || '');
  const ts = nowIso();

  if (sub) {
    sub.updatedAt = ts;
  }

  if (!db.driverSubscriptions || typeof db.driverSubscriptions !== 'object') {
    db.driverSubscriptions = {};
  }

  if (sub) {
    db.driverSubscriptions[driverId] = sub;
    if (phoneKey) db.driverSubscriptions[`phone:${phoneKey}`] = sub;
  } else {
    delete db.driverSubscriptions[driverId];
    if (phoneKey) delete db.driverSubscriptions[`phone:${phoneKey}`];
  }

  const localDrv = db.drivers.find(
    (d) => d.id === driverId || (phoneKey && normalizePhone(d.mobileNumber) === phoneKey)
  );
  if (localDrv) {
    localDrv.subscription = sub;
    localDrv.updatedAt = ts;
    localDrv.lastAppSyncAt = ts;
  }
  writeDb(db);

  // Best-effort sync to Supabase if column exists
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ subscription: sub, last_app_sync_at: ts }),
      });
    } catch {
      // Ignore if migration 003 hasn't been applied in Supabase yet
    }
  }

  res.json({ ok: true, subscription: refreshSubscriptionPenalty(sub) });
});

async function fetchDriverFromSupabaseByLookup({ driverId, mobileNumber }) {
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (!sbUrl || !sbKey) return null;
  const phoneKey = normalizePhone(mobileNumber || '');
  const tryFetch = async (query) => {
    try {
      const r = await fetch(`${sbUrl}/rest/v1/drivers?${query}&limit=1`, {
        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      });
      if (!r.ok) return null;
      const rows = await r.json();
      return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    } catch {
      return null;
    }
  };
  if (driverId && /^[0-9a-f-]{20,}$/i.test(driverId)) {
    const byId = await tryFetch(`id=eq.${encodeURIComponent(driverId)}`);
    if (byId) return byId;
  }
  if (phoneKey.length === 10) {
    const byPhone = await tryFetch(`mobile_number=eq.${encodeURIComponent(`+91 ${phoneKey}`)}`);
    if (byPhone) return byPhone;
  }
  return null;
}

async function markDriverSubscriptionPaidEverywhere({
  driverId,
  mobileNumber,
  paymentMethod = 'Razorpay',
  transactionRef = '',
  targetSubscription = null,
}) {
  const db = readDb();
  const phoneKey = normalizePhone(mobileNumber || '');
  const ts = nowIso();
  const localDrv = db.drivers.find(
    (d) =>
      (driverId && d.id === driverId) ||
      (phoneKey && normalizePhone(d.mobileNumber) === phoneKey)
  );
  let resolvedId = localDrv?.id || driverId;
  let existing =
    localDrv?.subscription ||
    (resolvedId ? db.driverSubscriptions?.[resolvedId] : null) ||
    (phoneKey ? db.driverSubscriptions?.[`phone:${phoneKey}`] : null);

  if (!existing) {
    const sbDrv = await fetchDriverFromSupabaseByLookup({ driverId: resolvedId, mobileNumber });
    if (sbDrv?.subscription) {
      resolvedId = sbDrv.id || resolvedId;
      existing = sbDrv.subscription;
    }
  }

  const baseSub = targetSubscription && typeof targetSubscription === 'object'
    ? targetSubscription
    : existing;
  if (!baseSub) return null;

  const updated = {
    ...baseSub,
    paymentStatus: 'Paid',
    paymentMethod,
    transactionRef: String(transactionRef || ''),
    paidAt: ts,
    updatedAt: ts,
  };
  const refreshed = refreshSubscriptionPenalty(updated);
  if (resolvedId) db.driverSubscriptions[resolvedId] = refreshed;
  if (phoneKey) db.driverSubscriptions[`phone:${phoneKey}`] = refreshed;
  if (localDrv) {
    localDrv.subscription = refreshed;
    localDrv.updatedAt = ts;
    localDrv.lastAppSyncAt = ts;
  }
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey && (resolvedId || phoneKey.length === 10)) {
    const filter =
      resolvedId && /^[0-9a-f-]{20,}$/i.test(resolvedId)
        ? `id=eq.${encodeURIComponent(resolvedId)}`
        : `mobile_number=eq.${encodeURIComponent(`+91 ${phoneKey}`)}`;
    try {
      await fetch(`${sbUrl}/rest/v1/drivers?${filter}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ subscription: refreshed, last_app_sync_at: ts }),
      });
    } catch {
      // Ignore
    }
  }
  return refreshed;
}

app.post('/api/drivers/:id/subscription/payment', async (req, res) => {
  const db = readDb();
  const driverId = req.params.id;
  const body = req.body || {};
  const phoneKey = normalizePhone(body.mobileNumber || '');
  const action = String(body.action || 'pay');
  const ts = nowIso();

  if (action === 'pay') {
    const refreshed = await markDriverSubscriptionPaidEverywhere({
      driverId,
      mobileNumber: body.mobileNumber || '',
      paymentMethod: String(body.paymentMethod || 'UPI'),
      transactionRef: String(body.transactionRef || ''),
    });
    if (!refreshed) {
      return res.status(404).json({ error: 'No active subscription found for this driver' });
    }
    return res.json({ ok: true, subscription: refreshed });
  }

  const localDrv = db.drivers.find(
    (d) => d.id === driverId || (phoneKey && normalizePhone(d.mobileNumber) === phoneKey)
  );
  const existing =
    localDrv?.subscription ||
    db.driverSubscriptions?.[driverId] ||
    (phoneKey ? db.driverSubscriptions?.[`phone:${phoneKey}`] : null);

  if (!existing) {
    return res.status(404).json({ error: 'No active subscription found for this driver' });
  }

  const updated = { ...existing, updatedAt: ts };
  if (action === 'waive') {
    updated.paymentStatus = 'Waived';
    updated.penaltyAmountInr = 0;
    updated.finalPayableInr = round2(updated.totalAmountInr);
  } else {
    updated.paymentStatus = 'Pending';
    updated.paymentMethod = undefined;
    updated.transactionRef = undefined;
    updated.paidAt = undefined;
  }

  const refreshed = refreshSubscriptionPenalty(updated);
  db.driverSubscriptions[driverId] = refreshed;
  if (phoneKey) db.driverSubscriptions[`phone:${phoneKey}`] = refreshed;
  if (localDrv) {
    localDrv.subscription = refreshed;
    localDrv.updatedAt = ts;
    localDrv.lastAppSyncAt = ts;
  }
  writeDb(db);

  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ subscription: refreshed, last_app_sync_at: ts }),
      });
    } catch {
      // Ignore
    }
  }

  res.json({ ok: true, subscription: refreshed });
});

app.post('/api/drivers/:id/subscription/razorpay-link', async (req, res) => {
  const db = readDb();
  const driverId = req.params.id;
  const body = req.body || {};
  const phoneKey = normalizePhone(body.mobileNumber || '');
  let localDrv = db.drivers.find(
    (d) => d.id === driverId || (phoneKey && normalizePhone(d.mobileNumber) === phoneKey)
  );
  let sub =
    localDrv?.subscription ||
    db.driverSubscriptions?.[driverId] ||
    (phoneKey ? db.driverSubscriptions?.[`phone:${phoneKey}`] : null);

  let resolvedDriverId = localDrv?.id || driverId;
  if (!localDrv || !sub) {
    const sbDrv = await fetchDriverFromSupabaseByLookup({ driverId: resolvedDriverId, mobileNumber: body.mobileNumber });
    if (sbDrv) {
      resolvedDriverId = sbDrv.id || resolvedDriverId;
      if (!sub && sbDrv.subscription) sub = sbDrv.subscription;
      if (!localDrv) {
        localDrv = {
          id: sbDrv.id,
          fullName: sbDrv.full_name,
          email: sbDrv.email,
          mobileNumber: sbDrv.mobile_number,
        };
      }
    }
  }
  const amountInr = Number(body.amountInr ?? sub?.finalPayableInr ?? 0);
  if (Number.isNaN(amountInr) || amountInr < 1) {
    return res.status(400).json({ error: 'Valid subscription payable amount (>= ₹1) is required' });
  }

  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay keys are not configured in Slick Admin (.env).' });
  }

  const driverName = String(body.driverName || localDrv?.fullName || 'Slick Driver').trim();
  const driverEmail = String(body.driverEmail || localDrv?.email || '').trim();
  const planName = String(body.planName || sub?.planName || 'Subscription Plan').trim();
  const baseApiUrl = `${req.protocol}://${req.get('host')}`;
  const referenceId = `slksub_${resolvedDriverId.replace(/[^a-zA-Z0-9]/g, '').slice(-10)}_${Date.now()}`.slice(0, 40);

  const customer = { name: driverName };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) customer.email = driverEmail;
  if (phoneKey.length === 10) customer.contact = `+91${phoneKey}`;

  try {
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(amountInr * 100),
        currency: 'INR',
        accept_partial: false,
        reference_id: referenceId,
        description: `Slick Driver ${planName} Subscription — ${driverName}`,
        customer,
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: {
          kind: 'subscription',
          driver_id: resolvedDriverId,
          mobile_number: phoneKey,
          plan_name: planName,
          amount_inr: String(amountInr),
        },
        callback_url: `${baseApiUrl}/api/drivers/${encodeURIComponent(resolvedDriverId)}/subscription/razorpay-callback?mobileNumber=${encodeURIComponent(phoneKey)}`,
        callback_method: 'get',
      }),
    });

    const rzpJson = await rzpRes.json();
    if (!rzpRes.ok || !rzpJson.short_url) {
      return res.status(502).json({
        error: rzpJson?.error?.description || 'Razorpay failed to create subscription payment link.',
      });
    }

    const paymentLinkId = rzpJson.id;
    const shortUrl = rzpJson.short_url;
    const linksMap = readPaymentLinks();
    linksMap[paymentLinkId] = {
      kind: 'subscription',
      driverId: resolvedDriverId,
      mobileNumber: phoneKey,
      driverName,
      planName,
      amountInr,
      targetSubscription: body.targetSubscription || null,
      shortUrl,
      status: rzpJson.status || 'created',
      createdAt: nowIso(),
    };
    writePaymentLinks(linksMap);

    return res.json({
      ok: true,
      paymentLinkId,
      shortUrl,
      amountInr,
      keyId,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to create Razorpay payment link',
    });
  }
});

app.get('/api/drivers/:id/subscription/razorpay-callback', async (req, res) => {
  const driverId = String(req.params.id || '');
  const mobileNumber = String(req.query.mobileNumber || '');
  const {
    razorpay_payment_id: paymentId,
    razorpay_payment_link_id: paymentLinkId,
    razorpay_payment_link_reference_id: referenceId,
    razorpay_payment_link_status: linkStatus,
    razorpay_signature: signature,
  } = req.query;

  const { keySecret } = getRazorpayConfig();
  if (!keySecret || !paymentLinkId || !paymentId || !signature) {
    return res.status(400).send('<h2>Invalid Razorpay payment callback parameters.</h2>');
  }

  const message = `${paymentLinkId}|${referenceId || ''}|${linkStatus || ''}|${paymentId}`;
  const expectedSig = crypto.createHmac('sha256', keySecret).update(message).digest('hex');

  if (expectedSig !== signature || String(linkStatus) !== 'paid') {
    return res.status(400).send('<h2>Payment signature verification failed or payment incomplete.</h2>');
  }

  const linksMap = readPaymentLinks();
  const meta = linksMap[String(paymentLinkId)] || {};
  if (linksMap[String(paymentLinkId)]) {
    linksMap[String(paymentLinkId)].status = 'paid';
    linksMap[String(paymentLinkId)].paymentId = String(paymentId);
    linksMap[String(paymentLinkId)].paidAt = nowIso();
    writePaymentLinks(linksMap);
  }

  await markDriverSubscriptionPaidEverywhere({
    driverId: driverId || meta.driverId || '',
    mobileNumber: mobileNumber || meta.mobileNumber || '',
    paymentMethod: 'Razorpay',
    transactionRef: String(paymentId),
    targetSubscription: meta.targetSubscription || null,
  });

  res.send(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Subscription Paid — Slick Driver</title>
      </head>
      <body style="font-family:Inter,Arial,sans-serif;background:#f1f5f9;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
        <div style="max-width:440px;width:100%;background:#ffffff;border-radius:24px;padding:32px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
          <div style="width:56px;height:56px;border-radius:16px;background:#C8F23A;color:#0f172a;font-size:28px;font-weight:900;line-height:56px;margin:0 auto 18px;">✓</div>
          <h1 style="font-size:22px;font-weight:800;margin:0 0 8px;">Subscription Payment Done!</h1>
          <p style="font-size:14px;color:#475569;line-height:1.5;margin:0 0 20px;">
            Your Razorpay payment (<code>${String(paymentId)}</code>) is verified. You can return to the <strong>Slick Driver</strong> app now.
          </p>
        </div>
      </body>
    </html>
  `);
});

app.post('/api/drivers/:id/subscription/razorpay-status', async (req, res) => {
  const driverId = String(req.params.id || '');
  const paymentLinkId = String(req.body?.paymentLinkId || '').trim();
  const mobileNumber = String(req.body?.mobileNumber || '');

  if (!paymentLinkId) {
    return res.status(400).json({ error: 'paymentLinkId is required' });
  }

  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay keys are not configured.' });
  }

  try {
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const rzpRes = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(paymentLinkId)}`, {
      headers: { Authorization: authHeader },
    });
    const rzpJson = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(502).json({ error: rzpJson?.error?.description || 'Failed to fetch Razorpay status' });
    }

    const status = String(rzpJson.status || 'created');
    const paymentId = rzpJson.payments?.[0]?.payment_id || '';
    const linksMap = readPaymentLinks();
    const meta = linksMap[paymentLinkId] || {};

    if (status === 'paid') {
      if (linksMap[paymentLinkId]) {
        linksMap[paymentLinkId].status = 'paid';
        linksMap[paymentLinkId].paymentId = paymentId;
        linksMap[paymentLinkId].paidAt = nowIso();
        writePaymentLinks(linksMap);
      }
      const subscription = await markDriverSubscriptionPaidEverywhere({
        driverId: driverId || meta.driverId || '',
        mobileNumber: mobileNumber || meta.mobileNumber || '',
        paymentMethod: 'Razorpay',
        transactionRef: paymentId || paymentLinkId,
        targetSubscription: meta.targetSubscription || req.body?.targetSubscription || null,
      });
      return res.json({ paid: true, status: 'paid', paymentId, subscription });
    }

    return res.json({ paid: false, status });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to verify Razorpay payment status',
    });
  }
});

// ============================================================================
// RAZORPAY PAYMENT LINKS + EMAIL NOTIFICATION + LIVE CALLBACK SYNC
// ============================================================================
async function createAndEmailDepositPaymentLink({
  baseApiUrl,
  driverId,
  driverEmail,
  driverName,
  driverPhone,
  amountInr,
}) {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    throw new Error('Razorpay live keys are not configured on the server.');
  }

  const rawPhone = normalizePhone(driverPhone || '');
  const referenceId = `slk_${driverId.replace(/[^a-zA-Z0-9]/g, '').slice(-12)}_${Date.now()}`.slice(0, 40);
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(amountInr * 100),
      currency: 'INR',
      accept_partial: false,
      reference_id: referenceId,
      description: `Slick Electric Security Deposit — ${driverName}`,
      customer: {
        name: driverName,
        email: driverEmail,
        ...(rawPhone.length === 10 ? { contact: `+91${rawPhone}` } : {}),
      },
      notify: { sms: false, email: false },
      reminder_enable: true,
      notes: {
        driver_id: driverId,
        amount_inr: String(amountInr),
      },
      callback_url: `${baseApiUrl}/api/payments/razorpay/callback?driverId=${encodeURIComponent(driverId)}`,
      callback_method: 'get',
    }),
  });

  const rzpJson = await rzpRes.json();
  if (!rzpRes.ok || !rzpJson.short_url) {
    throw new Error(rzpJson?.error?.description || 'Razorpay failed to generate payment link.');
  }

  const paymentLinkId = rzpJson.id;
  const shortUrl = rzpJson.short_url;

  const linksMap = readPaymentLinks();
  linksMap[paymentLinkId] = {
    driverId,
    driverEmail,
    driverName,
    amountInr,
    shortUrl,
    status: rzpJson.status || 'created',
    createdAt: nowIso(),
  };
  writePaymentLinks(linksMap);

  const db = readDb();
  const localDrv = db.drivers.find((d) => d.id === driverId);
  if (localDrv) {
    localDrv.razorpayPaymentLinkId = paymentLinkId;
    localDrv.razorpayPaymentLinkUrl = shortUrl;
    localDrv.depositAmountInr = amountInr;
    writeDb(db);
  }

  const logoPath = path.join(__dirname, 'assets', 'slick-logo.png');
  const hasLogo = fs.existsSync(logoPath);
  const formattedAmt = amountInr.toLocaleString('en-IN');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="margin-bottom:20px;">
        ${
          hasLogo
            ? '<img src="cid:slick-logo" alt="Slick Electric" style="height:40px;width:auto;display:block;" />'
            : '<div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>'
        }
      </div>
      <div style="height:2px;background:#C8F23A;margin-bottom:20px;border-radius:2px;"></div>
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:21px;font-weight:800;">Complete Your Security Deposit</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 16px;">
        Hi <strong>${driverName}</strong>,<br/>
        All your KYC documents have been approved! Please complete your refundable security deposit of <strong>₹${formattedAmt}</strong> so we can assign your vehicle, battery, and charger immediately.
      </p>
      <div style="margin:20px 0;padding:18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
        <div style="font-size:12px;color:#64748b;text-transform:uppercase;font-weight:700;">Security Deposit Amount</div>
        <div style="font-size:28px;font-weight:800;color:#0f172a;margin-top:4px;">₹${formattedAmt}</div>
      </div>
      <div style="margin:24px 0;">
        <a href="${shortUrl}" target="_blank" style="display:inline-block;background:#C8F23A;color:#0f172a;text-decoration:none;font-weight:800;font-size:15px;padding:14px 28px;border-radius:12px;">
          Pay Security Deposit ₹${formattedAmt} Now →
        </a>
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:16px 0 0;">
        Or open this secure Razorpay link: <a href="${shortUrl}" style="color:#3f6212;">${shortUrl}</a>
      </p>
    </div>
  `;

  await sendBrandedEmail({
    to: driverEmail,
    subject: `Slick Electric — Pay Security Deposit ₹${formattedAmt} to Activate Account`,
    html,
  });

  return { paymentLinkId, shortUrl, amountInr };
}

function isServerDriverKycApproved(driver) {
  const docs = driver?.documents || {};
  const allTypes = [
    'aadhaar_card',
    'pan_card',
    'address_proof',
    'driving_licence',
    'profile_selfie',
    'delivery_company_id',
  ];
  const required = new Set(['aadhaar_card', 'pan_card', 'address_proof', 'profile_selfie']);
  if (driver?.hasValidDl || docs.driving_licence?.storagePath || docs.driving_licence?.url) {
    required.add('driving_licence');
  }
  if (
    driver?.currentlyWorking === 'Yes' ||
    docs.delivery_company_id?.storagePath ||
    docs.delivery_company_id?.url
  ) {
    required.add('delivery_company_id');
  }
  for (const dt of allTypes) {
    const st = docs[dt]?.verificationStatus;
    if (st && st !== 'Not Uploaded') required.add(dt);
    if (st === 'Uploaded' || st === 'Under Verification' || st === 'Rejected') return false;
  }
  for (const dt of required) {
    if (docs[dt]?.verificationStatus !== 'Verified') return false;
  }
  return required.size > 0;
}

app.get('/api/payments/razorpay/history', async (req, res) => {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay credentials not configured.' });
  }
  try {
    const fromParam = req.query?.from
      ? Number(req.query.from)
      : Math.floor(new Date('2026-12-01T00:00:00Z').getTime() / 1000);
    const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const rzpRes = await fetch(
      `https://api.razorpay.com/v1/payments?count=100&from=${Number.isFinite(fromParam) ? fromParam : 0}`,
      { headers: { Authorization: auth } }
    );
    const json = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(502).json({ error: json?.error?.description || 'Razorpay API failed.' });
    }
    const items = (json.items || []).map((p) => ({
      id: String(p.id || ''),
      orderId: p.order_id ? String(p.order_id) : undefined,
      status: String(p.status || ''),
      amountInr: Number(p.amount || 0) / 100,
      refundedInr: Number(p.amount_refunded || 0) / 100,
      method: p.method ? String(p.method) : undefined,
      contact: p.contact ? String(p.contact) : undefined,
      email: p.email ? String(p.email) : undefined,
      description: p.description ? String(p.description) : undefined,
      notes: p.notes && typeof p.notes === 'object' ? p.notes : {},
      errorDescription: p.error_description ? String(p.error_description) : undefined,
      createdAtIso: p.created_at ? new Date(Number(p.created_at) * 1000).toISOString() : new Date().toISOString(),
    }));
    return res.json({ ok: true, items, mode: keyId.startsWith('rzp_live') ? 'live' : 'test' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch Razorpay history.' });
  }
});

app.post('/api/payments/razorpay/send-deposit-link', async (req, res) => {
  const body = req.body || {};
  const driverId = String(body.driverId || '').trim();
  const driverEmail = String(body.driverEmail || '').trim().toLowerCase();
  const driverName = String(body.driverName || 'Slick Driver').trim();

  if (!driverId) {
    return res.status(400).json({ error: 'driverId is required' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) {
    return res.status(400).json({ error: 'A valid driver email address is required to send the payment link.' });
  }

  const db = readDb();
  const amountInr = Number(body.amountInr ?? db.depositSettings?.fixedAmountInr ?? 2000);
  if (Number.isNaN(amountInr) || amountInr < 1) {
    return res.status(400).json({ error: 'Valid deposit amount (>= ₹1) is required' });
  }

  const baseApiUrl = `${req.protocol}://${req.get('host')}`;
  try {
    const { paymentLinkId, shortUrl } = await createAndEmailDepositPaymentLink({
      baseApiUrl,
      driverId,
      driverEmail,
      driverName,
      driverPhone: body.driverPhone || '',
      amountInr,
    });
    const formattedAmt = amountInr.toLocaleString('en-IN');
    return res.json({
      ok: true,
      paymentLinkId,
      shortUrl,
      amountInr,
      message: `Security deposit link (₹${formattedAmt}) sent to ${driverEmail}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to create or email payment link',
    });
  }
});

app.post('/api/drivers/:id/kyc-approved-emails', async (req, res) => {
  const driverId = req.params.id;
  const body = req.body || {};
  const db = readDb();
  const localDrv = db.drivers.find((d) => d.id === driverId);

  const driverName = String(body.driverName || localDrv?.fullName || 'Slick Driver').trim();
  const driverEmail = String(body.driverEmail || localDrv?.email || '').trim().toLowerCase();
  const driverPhone = String(body.driverPhone || localDrv?.mobileNumber || '').trim();
  const slickDriverId = String(body.slickDriverId || localDrv?.slickDriverId || '').trim();
  const applicationId = String(body.applicationId || localDrv?.applicationId || '').trim();
  const depositStatus = String(body.depositStatus || localDrv?.depositStatus || 'Pending').trim();
  const depositAmountInr = Number(
    body.depositAmountInr ?? localDrv?.depositAmountInr ?? db.depositSettings?.fixedAmountInr ?? 5000
  );

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) {
    return res.json({
      ok: false,
      welcomeSent: false,
      depositEmailSent: false,
      message: 'Driver does not have a valid email address; approval emails were skipped.',
    });
  }

  const depositPending = depositStatus !== 'Paid' && depositStatus !== 'Skipped';
  const logoPath = path.join(__dirname, 'assets', 'slick-logo.png');
  const hasLogo = fs.existsSync(logoPath);
  const formattedAmt = depositAmountInr.toLocaleString('en-IN');

  let welcomeSent = false;
  let depositEmailSent = false;
  let shortUrl = '';
  let paymentLinkId = '';
  const warnings = [];

  // 1st Email: Welcome to Slick Electric — Onboarding Successful & Documents Verified
  try {
    const welcomeHtml = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
        <div style="margin-bottom:20px;">
          ${
            hasLogo
              ? '<img src="cid:slick-logo" alt="Slick Electric" style="height:40px;width:auto;display:block;" />'
              : '<div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>'
          }
        </div>
        <div style="height:2px;background:#C8F23A;margin-bottom:20px;border-radius:2px;"></div>
        <div style="display:inline-block;background:#ECFCCB;color:#3F6212;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px;">
          Onboarding Successful • KYC Verified ✓
        </div>
        <h2 style="margin:0 0 8px;color:#0f172a;font-size:21px;font-weight:800;">Welcome to Slick Electric, ${driverName}!</h2>
        <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 16px;">
          Congratulations! Your Slick Electric driver onboarding is successful and all your KYC documents have been reviewed and <strong>verified</strong>.
        </p>
        <div style="margin:18px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;font-size:13px;color:#334155;">
          ${slickDriverId ? `<div style="margin-bottom:6px;"><strong>Driver ID:</strong> <span style="font-family:monospace;color:#3F6212;font-weight:700;">${slickDriverId}</span></div>` : ''}
          ${applicationId ? `<div style="margin-bottom:6px;"><strong>Application ID:</strong> <span style="font-family:monospace;">${applicationId}</span></div>` : ''}
          <div><strong>KYC Status:</strong> <span style="color:#15803d;font-weight:700;">All Documents Verified ✓</span></div>
        </div>
        <p style="color:#475569;font-size:13px;line-height:1.6;margin:0;">
          ${
            depositPending
              ? `Next Step: Please complete your refundable Security Deposit payment (<strong>₹${formattedAmt}</strong>) using the payment email we just sent you so our team can assign your vehicle, battery, and charger.`
              : 'Your account is cleared for fleet assignment. Our hub team will assign your vehicle, battery, and charger shortly.'
          }
        </p>
      </div>
    `;
    await sendBrandedEmail({
      to: driverEmail,
      subject: 'Welcome to Slick Electric — Onboarding Successful & Documents Verified',
      html: welcomeHtml,
    });
    welcomeSent = true;
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : 'Failed to send Welcome email');
  }

  // 2nd Email: Security Deposit Payment Request (only if payment not done)
  if (depositPending) {
    const baseApiUrl = `${req.protocol}://${req.get('host')}`;
    try {
      const linkRes = await createAndEmailDepositPaymentLink({
        baseApiUrl,
        driverId,
        driverEmail,
        driverName,
        driverPhone,
        amountInr: depositAmountInr,
      });
      depositEmailSent = true;
      shortUrl = linkRes.shortUrl;
      paymentLinkId = linkRes.paymentLinkId;
    } catch (err) {
      // Fallback: send branded security deposit reminder email if Razorpay keys aren't available
      try {
        const reminderHtml = `
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
            <div style="margin-bottom:20px;">
              ${
                hasLogo
                  ? '<img src="cid:slick-logo" alt="Slick Electric" style="height:40px;width:auto;display:block;" />'
                  : '<div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>'
              }
            </div>
            <div style="height:2px;background:#C8F23A;margin-bottom:20px;border-radius:2px;"></div>
            <h2 style="margin:0 0 8px;color:#0f172a;font-size:21px;font-weight:800;">Action Required: Security Deposit Payment</h2>
            <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 16px;">
              Hi <strong>${driverName}</strong>,<br/>
              All your documents are verified! Please complete your refundable Security Deposit payment of <strong>₹${formattedAmt}</strong> to unlock vehicle, battery, and charger assignment.
            </p>
            <div style="margin:20px 0;padding:18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
              <div style="font-size:12px;color:#64748b;text-transform:uppercase;font-weight:700;">Pending Security Deposit</div>
              <div style="font-size:28px;font-weight:800;color:#0f172a;margin-top:4px;">₹${formattedAmt}</div>
            </div>
            <p style="color:#475569;font-size:13px;line-height:1.6;margin:0;">
              Please pay online via the payment link shared by your Slick hub coordinator or pay directly at the hub.
            </p>
          </div>
        `;
        await sendBrandedEmail({
          to: driverEmail,
          subject: `Slick Electric — Complete Security Deposit ₹${formattedAmt} After KYC Approval`,
          html: reminderHtml,
        });
        depositEmailSent = true;
      } catch (remErr) {
        warnings.push(
          err instanceof Error
            ? err.message
            : remErr instanceof Error
              ? remErr.message
              : 'Failed to send Security Deposit email'
        );
      }
    }
  }

  return res.json({
    ok: welcomeSent || depositEmailSent,
    welcomeSent,
    depositEmailSent,
    paymentLinkId,
    shortUrl,
    amountInr: depositAmountInr,
    warnings,
    message: depositPending
      ? `Sent Welcome/KYC email${depositEmailSent ? ' and Security Deposit payment email' : ''} to ${driverEmail}.`
      : `Sent Welcome/KYC Verified email to ${driverEmail}.`,
  });
});

app.get('/api/payments/razorpay/callback', async (req, res) => {
  const {
    driverId: queryDriverId,
    razorpay_payment_id: paymentId,
    razorpay_payment_link_id: paymentLinkId,
    razorpay_payment_link_reference_id: referenceId,
    razorpay_payment_link_status: linkStatus,
    razorpay_signature: signature,
  } = req.query;

  const { keySecret } = getRazorpayConfig();
  if (!keySecret || !paymentLinkId || !paymentId || !signature) {
    return res.status(400).send('<h2>Invalid Razorpay payment callback parameters.</h2>');
  }

  const message = `${paymentLinkId}|${referenceId || ''}|${linkStatus || ''}|${paymentId}`;
  const expectedSig = crypto.createHmac('sha256', keySecret).update(message).digest('hex');

  if (expectedSig !== signature || String(linkStatus) !== 'paid') {
    return res.status(400).send('<h2>Payment signature verification failed or payment incomplete.</h2>');
  }

  const linksMap = readPaymentLinks();
  const meta = linksMap[String(paymentLinkId)] || {};
  const driverId = String(meta.driverId || queryDriverId || '');
  const amountInr = meta.amountInr;

  if (linksMap[String(paymentLinkId)]) {
    linksMap[String(paymentLinkId)].status = 'paid';
    linksMap[String(paymentLinkId)].paymentId = String(paymentId);
    linksMap[String(paymentLinkId)].paidAt = nowIso();
    writePaymentLinks(linksMap);
  }

  await markDriverDepositPaidEverywhere({
    driverId,
    paymentId: String(paymentId),
    paymentLinkId: String(paymentLinkId),
    amountInr,
  });

  res.send(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Payment Verified — Slick Electric</title>
      </head>
      <body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
        <div style="max-width:460px;width:100%;background:#ffffff;border:1px solid #bef264;border-radius:24px;padding:32px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
          <div style="width:56px;height:56px;border-radius:16px;background:#C8F23A;color:#0f172a;font-size:28px;font-weight:900;line-height:56px;margin:0 auto 18px;">✓</div>
          <h1 style="font-size:22px;font-weight:800;margin:0 0 8px;">Security Deposit Paid!</h1>
          <p style="font-size:14px;color:#475569;line-height:1.5;margin:0 0 20px;">
            Thank you! Your Razorpay payment (<code>${String(paymentId)}</code>) has been verified and synced with Slick Electric Admin.
          </p>
          <a href="http://localhost:5173" style="display:inline-block;background:#C8F23A;color:#0f172a;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:12px;">
            Return to Slick Admin →
          </a>
        </div>
      </body>
    </html>
  `);
});

app.post('/api/payments/razorpay/reconcile-deposits', async (_req, res) => {
  const result = await reconcilePendingRazorpayDeposits();
  res.json(result);
});

app.post('/api/payments/razorpay/sync-status', async (req, res) => {
  const driverId = String(req.body?.driverId || '').trim();
  const requestedLinkId = String(req.body?.paymentLinkId || '').trim();

  const linksMap = readPaymentLinks();
  const driverLinks = driverId
    ? Object.entries(linksMap)
        .filter(([, val]) => val && val.driverId === driverId && val.kind !== 'subscription')
        .sort((a, b) => String(b[1]?.createdAt || '').localeCompare(String(a[1]?.createdAt || '')))
        .map(([id]) => id)
    : [];

  // Guard against stale paymentLinkId from another driver or subscription links
  const requestedMeta = requestedLinkId ? linksMap[requestedLinkId] : null;
  const safeRequestedLinkId =
    requestedLinkId &&
    (!driverId || !requestedMeta?.driverId || requestedMeta.driverId === driverId) &&
    requestedMeta?.kind !== 'subscription'
      ? requestedLinkId
      : '';

  const candidateIds = Array.from(new Set([safeRequestedLinkId, ...driverLinks].filter(Boolean)));
  if (candidateIds.length === 0) {
    const rec = await reconcilePendingRazorpayDeposits();
    if (driverId && rec.updatedDriverIds.includes(driverId)) {
      return res.json({ paid: true, status: 'paid' });
    }
    return res.status(400).json({ error: 'No Razorpay payment link found for this driver yet.' });
  }

  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay live keys are not configured.' });
  }

  try {
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    let latestStatus = 'created';

    for (const candId of candidateIds) {
      const rzpRes = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(candId)}`, {
        headers: { Authorization: authHeader },
      });
      const rzpJson = await rzpRes.json();
      if (!rzpRes.ok) {
        if (candidateIds.length === 1) {
          return res.status(502).json({ error: rzpJson?.error?.description || 'Failed to fetch Razorpay status' });
        }
        continue;
      }

      const meta = linksMap[candId] || {};
      const linkOwnerId = String(meta.driverId || rzpJson?.notes?.driver_id || '').trim();
      if (driverId && linkOwnerId && linkOwnerId !== driverId) {
        continue;
      }

      const status = String(rzpJson.status || 'created');
      latestStatus = status;
      const paymentId = rzpJson.payments?.[0]?.payment_id || '';

      if (status === 'paid') {
        const freshMap = readPaymentLinks();
        if (freshMap[candId]) {
          freshMap[candId].status = 'paid';
          freshMap[candId].paymentId = paymentId;
          writePaymentLinks(freshMap);
        }
        const paidInr = Number(rzpJson.amount || 0) / 100 || meta.amountInr;
        await markDriverDepositPaidEverywhere({
          driverId: linkOwnerId || driverId || '',
          paymentId: paymentId || candId,
          paymentLinkId: candId,
          amountInr: paidInr,
        });
        return res.json({ paid: true, status: 'paid', paymentId, paymentLinkId: candId });
      }
    }

    const rec = await reconcilePendingRazorpayDeposits();
    if (driverId && rec.updatedDriverIds.includes(driverId)) {
      return res.json({ paid: true, status: 'paid' });
    }
    return res.json({ paid: false, status: latestStatus });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to sync Razorpay payment status',
    });
  }
});

// ============================================================================
// DRIVERS CRUD & ONBOARDING + JBD SMART BMS APP SYNC
// ============================================================================
app.get('/api/drivers', (req, res) => {
  const db = readDb();
  res.json(db.drivers.map((d) => hydrateDriver(req, db, d)));
});

app.post('/api/drivers', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const cleanPhone = normalizePhone(body.mobileNumber || '');
  if (!body.fullName || cleanPhone.length !== 10) {
    return res.status(400).json({ error: 'Full name and valid 10-digit mobile number are required' });
  }

  const formattedPhone = `+91 ${cleanPhone}`;
  if (db.drivers.some((d) => normalizePhone(d.mobileNumber) === cleanPhone)) {
    return res.status(409).json({ error: `A driver with mobile ${formattedPhone} is already registered` });
  }
  const cleanEmail = body.email ? String(body.email).trim().toLowerCase() : '';
  if (
    cleanEmail &&
    db.drivers.some((d) => String(d.email || '').trim().toLowerCase() === cleanEmail)
  ) {
    return res.status(409).json({ error: `A driver with email ${cleanEmail} is already registered` });
  }

  db.counters.driver += 1;
  db.counters.application += 1;
  const ts = nowIso();
  const id = body.id || `drv-${crypto.randomUUID()}`;
  const docTypes = [
    'aadhaar_card',
    'pan_card',
    'address_proof',
    'driving_licence',
    'profile_selfie',
    'delivery_company_id',
  ];
  const documents = {};
  for (const dt of docTypes) {
    const incoming = body.documents?.[dt];
    documents[dt] = {
      id: incoming?.id || `doc-${crypto.randomUUID()}`,
      driverId: id,
      docType: dt,
      originalFilename: incoming?.originalFilename || '',
      storagePath: incoming?.storagePath || '',
      mimeType: incoming?.mimeType || '',
      fileSizeBytes: incoming?.fileSizeBytes || 0,
      verificationStatus: incoming?.storagePath ? incoming?.verificationStatus || 'Uploaded' : 'Not Uploaded',
      uploadedAt: incoming?.uploadedAt || (incoming?.storagePath ? ts : undefined),
    };
  }

  const depositAmount =
    body.depositAmountInr !== undefined
      ? Number(body.depositAmountInr)
      : Number(db.depositSettings?.fixedAmountInr ?? 5000);

  const driver = {
    ...body,
    id,
    slickDriverId: formatCode('SLK-DRV', db.counters.driver),
    applicationId: `SLK-APP-2026-${String(db.counters.application).padStart(4, '0')}`,
    mobileNumber: formattedPhone,
    documents,
    applicationStatus: body.applicationStatus || 'Registration Completed',
    depositAmountInr: depositAmount,
    depositStatus: body.depositStatus || 'Pending',
    lastAppSyncAt: ts,
    createdAt: ts,
    updatedAt: ts,
  };

  db.drivers.unshift(driver);
  writeDb(db);
  res.status(201).json(hydrateDriver(req, db, driver));
});

app.put('/api/drivers/:id', (req, res) => {
  const db = readDb();
  const idx = db.drivers.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Driver not found' });

  const existing = db.drivers[idx];
  const body = req.body || {};
  const ts = nowIso();

  const hasVehField = Object.prototype.hasOwnProperty.call(body, 'assignedVehicleId');
  const hasBatField = Object.prototype.hasOwnProperty.call(body, 'assignedBatteryId');
  const hasChgField = Object.prototype.hasOwnProperty.call(body, 'assignedChargerId');

  const nextVehicleId = hasVehField
    ? body.assignedVehicleId
      ? String(body.assignedVehicleId).trim()
      : undefined
    : existing.assignedVehicleId;
  const nextBatteryId = hasBatField
    ? body.assignedBatteryId
      ? String(body.assignedBatteryId).trim()
      : undefined
    : existing.assignedBatteryId;
  const nextChargerId = hasChgField
    ? body.assignedChargerId
      ? String(body.assignedChargerId).trim()
      : undefined
    : existing.assignedChargerId;

  // Prevent assigning vehicle/battery/charger before KYC documents are approved
  const assigningNewVehicle = Boolean(nextVehicleId && nextVehicleId !== existing.assignedVehicleId);
  const assigningNewBattery = Boolean(nextBatteryId && nextBatteryId !== existing.assignedBatteryId);
  const assigningNewCharger = Boolean(nextChargerId && nextChargerId !== existing.assignedChargerId);
  if (assigningNewVehicle || assigningNewBattery || assigningNewCharger) {
    const mergedForKyc = {
      ...existing,
      ...body,
      documents: body.documents || existing.documents,
    };
    if (!isServerDriverKycApproved(mergedForKyc)) {
      return res.status(400).json({
        error: 'Approve all required KYC documents before assigning a vehicle, battery, or charger.',
      });
    }
  }

  // Prevent assigning assets that are already assigned to another driver
  if (nextVehicleId && nextVehicleId !== existing.assignedVehicleId) {
    const conflict = db.drivers.find(
      (d) => d.id !== existing.id && d.assignedVehicleId === nextVehicleId
    );
    if (conflict) {
      return res.status(409).json({
        error: `Vehicle is already assigned to ${conflict.fullName} (${conflict.slickDriverId}).`,
      });
    }
  }
  if (nextBatteryId && nextBatteryId !== existing.assignedBatteryId) {
    const conflict = db.drivers.find(
      (d) => d.id !== existing.id && d.assignedBatteryId === nextBatteryId
    );
    if (conflict) {
      return res.status(409).json({
        error: `Battery is already assigned to ${conflict.fullName} (${conflict.slickDriverId}).`,
      });
    }
  }
  if (nextChargerId && nextChargerId !== existing.assignedChargerId) {
    const conflict = db.drivers.find(
      (d) => d.id !== existing.id && d.assignedChargerId === nextChargerId
    );
    if (conflict) {
      return res.status(409).json({
        error: `Charger is already assigned to ${conflict.fullName} (${conflict.slickDriverId}).`,
      });
    }
  }

  // Sync vehicle status
  if (nextVehicleId !== existing.assignedVehicleId) {
    if (existing.assignedVehicleId) {
      const oldV = db.vehicles.find((v) => v.id === existing.assignedVehicleId);
      if (oldV && oldV.status === 'Assigned') {
        oldV.status = 'Available';
        oldV.updatedAt = ts;
      }
    }
    if (nextVehicleId) {
      const newV = db.vehicles.find((v) => v.id === nextVehicleId);
      if (newV) {
        newV.status = 'Assigned';
        newV.updatedAt = ts;
      }
    }
  }

  // Sync battery status
  if (nextBatteryId !== existing.assignedBatteryId) {
    if (existing.assignedBatteryId) {
      const stillInVehicleAsg = db.assignments.some(
        (a) =>
          a.componentType === 'battery' &&
          a.componentId === existing.assignedBatteryId &&
          a.assignmentStatus === 'Active'
      );
      const stillOnOtherDriver = db.drivers.some(
        (d) => d.id !== existing.id && d.assignedBatteryId === existing.assignedBatteryId
      );
      if (!stillInVehicleAsg && !stillOnOtherDriver) {
        const oldB = db.batteries.find((b) => b.id === existing.assignedBatteryId);
        if (oldB && oldB.status === 'Assigned') {
          oldB.status = 'Available';
          oldB.updatedAt = ts;
        }
      }
    }
    if (nextBatteryId) {
      const newB = db.batteries.find((b) => b.id === nextBatteryId);
      if (newB) {
        newB.status = 'Assigned';
        newB.updatedAt = ts;
      }
    }
  }

  // Sync charger status
  if (nextChargerId !== existing.assignedChargerId) {
    if (existing.assignedChargerId) {
      const stillInVehicleAsg = db.assignments.some(
        (a) =>
          a.componentType === 'charger' &&
          a.componentId === existing.assignedChargerId &&
          a.assignmentStatus === 'Active'
      );
      const stillOnOtherDriver = db.drivers.some(
        (d) => d.id !== existing.id && d.assignedChargerId === existing.assignedChargerId
      );
      if (!stillInVehicleAsg && !stillOnOtherDriver) {
        const oldC = db.chargers.find((c) => c.id === existing.assignedChargerId);
        if (oldC && oldC.status === 'Assigned') {
          oldC.status = 'Available';
          oldC.updatedAt = ts;
        }
      }
    }
    if (nextChargerId) {
      const newC = db.chargers.find((c) => c.id === nextChargerId);
      if (newC) {
        newC.status = 'Assigned';
        newC.updatedAt = ts;
      }
    }
  }

  const updated = {
    ...existing,
    ...body,
    assignedVehicleId: nextVehicleId,
    assignedBatteryId: nextBatteryId,
    assignedChargerId: nextChargerId,
    id: existing.id,
    slickDriverId: existing.slickDriverId,
    applicationId: existing.applicationId,
    lastAppSyncAt: ts,
    updatedAt: ts,
  };
  db.drivers[idx] = updated;
  writeDb(db);
  res.json(hydrateDriver(req, db, updated));
});

app.delete('/api/drivers/:id', (req, res) => {
  const db = readDb();
  const idx = db.drivers.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Driver not found' });
  const [removed] = db.drivers.splice(idx, 1);

  if (removed.assignedVehicleId) {
    const v = db.vehicles.find((item) => item.id === removed.assignedVehicleId);
    if (v && v.status === 'Assigned') v.status = 'Available';
  }
  if (removed.assignedBatteryId) {
    const stillActive = db.assignments.some(
      (a) =>
        a.componentType === 'battery' &&
        a.componentId === removed.assignedBatteryId &&
        a.assignmentStatus === 'Active'
    );
    if (!stillActive) {
      const b = db.batteries.find((item) => item.id === removed.assignedBatteryId);
      if (b && b.status === 'Assigned') b.status = 'Available';
    }
  }
  if (removed.assignedChargerId) {
    const stillActive = db.assignments.some(
      (a) =>
        a.componentType === 'charger' &&
        a.componentId === removed.assignedChargerId &&
        a.assignmentStatus === 'Active'
    );
    if (!stillActive) {
      const c = db.chargers.find((item) => item.id === removed.assignedChargerId);
      if (c && c.status === 'Assigned') c.status = 'Available';
    }
  }

  db.media = db.media.filter((m) => {
    if (m.assetType === 'driver' && m.assetId === removed.id) {
      const fullPath = path.join(UPLOADS_DIR, m.storagePath);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      return false;
    }
    return true;
  });

  writeDb(db);
  res.json({ ok: true });
});

function mapAssetMediaForSync(mediaList = [], excludeInsurance = false) {
  return mediaList
    .filter((m) => m && m.url && (!excludeInsurance || m.slot !== 'insurance_document'))
    .map((m) => ({
      id: String(m.id),
      slot: String(m.slot || 'photo'),
      mediaType: m.mediaType || 'image',
      originalFilename: m.originalFilename ? String(m.originalFilename) : undefined,
      mimeType: m.mimeType ? String(m.mimeType) : undefined,
      url: String(m.url),
      uploadedAt: m.uploadedAt ? String(m.uploadedAt) : undefined,
    }));
}

async function signSupabaseStorageUrl(sbUrl, sbKey, bucket, storagePath) {
  if (!storagePath) return undefined;
  try {
    const encodedPath = String(storagePath)
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    const r = await fetch(`${sbUrl}/storage/v1/object/sign/${bucket}/${encodedPath}`, {
      method: 'POST',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: 3600 }),
    });
    if (!r.ok) return undefined;
    const data = await r.json();
    const signedPath = data?.signedURL || data?.signedUrl;
    if (!signedPath) return undefined;
    return signedPath.startsWith('http')
      ? signedPath
      : `${sbUrl}/storage/v1${signedPath}`;
  } catch {
    return undefined;
  }
}

async function hydrateSupabaseMediaForSync(sbUrl, sbKey, bucket, rows = [], excludeInsurance = false) {
  const filtered = (rows || []).filter(
    (m) => m && m.storage_path && (!excludeInsurance || m.slot !== 'insurance_document')
  );
  const signed = await Promise.all(
    filtered.map(async (m) => {
      const url = await signSupabaseStorageUrl(sbUrl, sbKey, bucket, m.storage_path);
      if (!url) return null;
      return {
        id: String(m.id),
        slot: String(m.slot || 'photo'),
        mediaType: m.media_type || 'image',
        originalFilename: m.original_filename ? String(m.original_filename) : undefined,
        mimeType: m.mime_type ? String(m.mime_type) : undefined,
        url,
        uploadedAt: m.uploaded_at ? String(m.uploaded_at) : undefined,
      };
    })
  );
  return signed.filter(Boolean);
}

// ============================================================================
// JBD SMART BMS APP SYNC ENDPOINTS
// ============================================================================
function buildSyncPayload(req, db, driver) {
  const hydrated = hydrateDriver(req, db, driver);
  const veh = driver.assignedVehicleId
    ? db.vehicles.find((v) => v.id === driver.assignedVehicleId)
    : null;

  // Resolve battery: explicit assignedBatteryId OR active battery on assignedVehicleId
  let bat = driver.assignedBatteryId
    ? db.batteries.find((b) => b.id === driver.assignedBatteryId)
    : null;
  if (!bat && veh) {
    const activeBatAsg = db.assignments.find(
      (a) => a.componentType === 'battery' && a.vehicleId === veh.id && a.assignmentStatus === 'Active'
    );
    if (activeBatAsg) {
      bat = db.batteries.find((b) => b.id === activeBatAsg.componentId) || null;
    }
  }

  let chg = driver.assignedChargerId
    ? db.chargers.find((c) => c.id === driver.assignedChargerId)
    : null;
  if (!chg && veh) {
    const activeChgAsg = db.assignments.find(
      (a) => a.componentType === 'charger' && a.vehicleId === veh.id && a.assignmentStatus === 'Active'
    );
    if (activeChgAsg) {
      chg = db.chargers.find((c) => c.id === activeChgAsg.componentId) || null;
    }
  }

  const docList = Object.values(hydrated.documents || {});
  const kycSummary = {
    verified: docList.filter((d) => d.verificationStatus === 'Verified').length,
    uploaded: docList.filter((d) => d.verificationStatus === 'Uploaded' || d.verificationStatus === 'Under Verification').length,
    pending: docList.filter((d) => d.verificationStatus === 'Not Uploaded').length,
    rejected: docList.filter((d) => d.verificationStatus === 'Rejected').length,
    total: docList.length,
  };

  const hydratedVeh = veh ? hydrateVehicle(req, db, veh) : null;
  const hydratedBat = bat ? hydrateBattery(req, db, bat) : null;
  const hydratedChg = chg ? hydrateCharger(req, db, chg) : null;

  const vehMedia = hydratedVeh ? mapAssetMediaForSync(hydratedVeh.media, true) : [];
  const batMedia = hydratedBat ? mapAssetMediaForSync(hydratedBat.media, false) : [];
  const chgMedia = hydratedChg ? mapAssetMediaForSync(hydratedChg.media, false) : [];

  return {
    found: true,
    driverId: hydrated.slickDriverId,
    applicationId: hydrated.applicationId,
    fullName: hydrated.fullName,
    mobileNumber: hydrated.mobileNumber,
    email: hydrated.email || '',
    profilePhotoUrl: hydrated.profilePhotoUrl,
    applicationStatus: hydrated.applicationStatus,
    depositStatus: hydrated.depositStatus || 'Pending',
    depositAmountInr: hydrated.depositAmountInr ?? db.depositSettings?.fixedAmountInr ?? 5000,
    depositPaymentMethod: hydrated.depositPaymentMethod || undefined,
    depositTransactionRef: hydrated.depositTransactionRef || undefined,
    depositPaidAt: hydrated.depositPaidAt || undefined,
    deliveryCompany:
      hydrated.deliveryCompany === 'Other' ? hydrated.otherCompanyName : hydrated.deliveryCompany,
    workingCity: hydrated.workingCity || hydrated.city,
    workingState: hydrated.workingState || hydrated.state,
    hubName: hydrated.hubName,
    liveMapUrl: hydrated.liveMapUrl || '',
    assignedVehicle: hydratedVeh
      ? {
          id: hydratedVeh.id,
          slickVehicleId: hydratedVeh.slickVehicleId,
          registrationNumber: hydratedVeh.registrationNumber,
          brand: hydratedVeh.brand,
          model: hydratedVeh.model,
          variant: hydratedVeh.variant,
          manufacturingYear: hydratedVeh.manufacturingYear,
          colour: hydratedVeh.colour,
          fuelType: hydratedVeh.fuelType,
          engineCapacityCc: hydratedVeh.engineCapacityCc,
          chassisNumber: hydratedVeh.chassisNumber,
          engineNumber: hydratedVeh.engineNumber,
          currentOdometerKm: hydratedVeh.currentOdometerKm,
          isGpsInstalled: hydratedVeh.isGpsInstalled,
          hasInsurance: hydratedVeh.hasInsurance,
          status: hydratedVeh.status,
          photoUrl: vehMedia.find((m) => m.mediaType === 'image')?.url,
          media: vehMedia,
        }
      : null,
    assignedBattery: hydratedBat
      ? {
          id: hydratedBat.id,
          slickBatteryId: hydratedBat.slickBatteryId,
          brand: hydratedBat.brand,
          model: hydratedBat.model,
          serialNumber: hydratedBat.serialNumber,
          identificationNumber: hydratedBat.identificationNumber,
          bmsMacAddress: hydratedBat.bmsMacAddress,
          voltage: hydratedBat.voltage,
          capacityAh: hydratedBat.capacityAh,
          chemistry: hydratedBat.chemistry,
          warrantyExpiryDate: hydratedBat.warrantyExpiryDate,
          status: hydratedBat.status,
          photoUrl: batMedia.find((m) => m.mediaType === 'image')?.url,
          media: batMedia,
        }
      : null,
    assignedCharger: hydratedChg
      ? {
          id: hydratedChg.id,
          slickChargerId: hydratedChg.slickChargerId,
          brand: hydratedChg.brand,
          model: hydratedChg.model,
          serialNumber: hydratedChg.serialNumber,
          identificationNumber: hydratedChg.identificationNumber,
          outputVoltage: hydratedChg.outputVoltage,
          outputCurrent: hydratedChg.outputCurrent,
          wattage: hydratedChg.wattage,
          warrantyExpiryDate: hydratedChg.warrantyExpiryDate,
          status: hydratedChg.status,
          photoUrl: chgMedia.find((m) => m.mediaType === 'image')?.url,
          media: chgMedia,
        }
      : null,
    kycSummary,
    subscription: resolveDriverSubscription(db, driver),
    ...(() => {
      const assignedZones = resolveDriverAssignedZones(
        { zones: db.zones || [], assignments: db.zoneAssignments || {} },
        hydrated.id,
        hydrated.mobileNumber
      );
      const fallbackId = hydrated.assignedZoneId;
      const resolvedZones =
        assignedZones.length > 0
          ? assignedZones
          : fallbackId
            ? (db.zones || []).filter((z) => z.id === fallbackId)
            : [];
      return {
        assignedZoneId: resolvedZones[0]?.id,
        assignedZone: resolvedZones[0] || null,
        assignedZoneIds: resolvedZones.map((z) => z.id),
        assignedZones: resolvedZones,
      };
    })(),
    updatedAt: hydrated.updatedAt,
  };
}

async function findSupabaseDriverByPhone(cleanPhone) {
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (!sbUrl || !sbKey) return null;
  try {
    const formatted = encodeURIComponent(`+91 ${cleanPhone}`);
    const r = await fetch(`${sbUrl}/rest/v1/drivers?mobile_number=eq.${formatted}&select=id,full_name,mobile_number&limit=1`, {
      headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return rows?.[0] || null;
  } catch {
    return null;
  }
}

// Driver App Login OTP: ONLY onboarded Slick Admin drivers can log in via 2Factor SMS OTP
app.post('/api/auth/driver-otp/send', async (req, res) => {
  const phone = normalizePhone(req.body?.mobileNumber || '');
  if (phone.length !== 10) {
    return res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
  }

  const db = readDb();
  const localDriver = db.drivers.find((d) => normalizePhone(d.mobileNumber) === phone);
  const sbDriver = !localDriver ? await findSupabaseDriverByPhone(phone) : null;

  if (!localDriver && !sbDriver) {
    return res.status(404).json({
      error: 'Mobile number is not registered in Slick Admin. Complete driver onboarding in Slick Admin first.',
    });
  }

  const { apiKey, templateName } = getTwoFactorConfig();
  if (!apiKey) {
    return res.status(400).json({
      error: '2Factor.in SMS API key is not configured on the Slick Admin server.',
    });
  }

  try {
    const endpoint = templateName
      ? `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN/${encodeURIComponent(templateName)}`
      : `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN`;
    const tfRes = await fetch(endpoint);
    const tfJson = await tfRes.json();
    if (!tfRes.ok || tfJson.Status !== 'Success' || !tfJson.Details) {
      return res.status(502).json({
        error: tfJson.Details || '2Factor SMS gateway failed to send OTP.',
      });
    }
    otpStore.set(`app:${phone}`, {
      provider: '2factor',
      sessionId: tfJson.Details,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return res.json({
      ok: true,
      message: `SMS OTP sent to +91 ${phone}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to reach 2Factor SMS API.',
    });
  }
});

app.post('/api/auth/driver-otp/verify', async (req, res) => {
  const phone = normalizePhone(req.body?.mobileNumber || '');
  const code = String(req.body?.otp || '').trim();
  const stored = otpStore.get(`app:${phone}`);
  const { apiKey } = getTwoFactorConfig();

  if (!apiKey) {
    return res.status(400).json({ verified: false, error: '2Factor.in SMS API key is not configured.' });
  }
  if (!stored?.sessionId) {
    return res.status(400).json({ verified: false, error: 'Please request an OTP first.' });
  }

  try {
    const verifyUrl = `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/VERIFY/${encodeURIComponent(stored.sessionId)}/${encodeURIComponent(code)}`;
    const tfRes = await fetch(verifyUrl);
    const tfJson = await tfRes.json();
    if (tfRes.ok && tfJson.Status === 'Success') {
      otpStore.delete(`app:${phone}`);
      const db = readDb();
      const sbPayload = await fetchFullSupabaseDriverPayload(db, phone);
      if (sbPayload) {
        return res.json({
          verified: true,
          driver: sbPayload,
        });
      }
      const localDriver = db.drivers.find((d) => normalizePhone(d.mobileNumber) === phone);
      return res.json({
        verified: true,
        driver: localDriver ? buildSyncPayload(req, db, localDriver) : null,
      });
    }
    return res.status(400).json({
      verified: false,
      error: tfJson.Details || 'Invalid or expired OTP.',
    });
  } catch (err) {
    return res.status(502).json({
      verified: false,
      error: err instanceof Error ? err.message : 'OTP verification failed.',
    });
  }
});

async function fetchFullSupabaseDriverPayload(db, cleanPhone) {
  const sbUrl = readDotEnvKey('VITE_SUPABASE_URL');
  const sbKey = readDotEnvKey('VITE_SUPABASE_ANON_KEY');
  if (!sbUrl || !sbKey || !cleanPhone) return null;
  try {
    const sbGet = async (q) => {
      const r = await fetch(`${sbUrl}/rest/v1/${q}`, {
        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      });
      if (!r.ok) return null;
      return r.json();
    };
    const formatted = encodeURIComponent(`+91 ${cleanPhone}`);
    const rows = await sbGet(`drivers?mobile_number=eq.${formatted}&select=*,driver_documents(*)&limit=1`);
    const d = rows?.[0];
    if (!d) return null;

    let assignedVehicle = null;
    if (d.assigned_vehicle_id) {
      const vRows = await sbGet(`vehicles?id=eq.${d.assigned_vehicle_id}&select=*,vehicle_media(*)&limit=1`);
      const v = vRows?.[0];
      if (v) {
        const media = await hydrateSupabaseMediaForSync(
          sbUrl,
          sbKey,
          'vehicle-media',
          v.vehicle_media || [],
          true
        );
        assignedVehicle = {
          id: String(v.id),
          slickVehicleId: String(v.slick_vehicle_id),
          registrationNumber: String(v.registration_number),
          brand: String(v.brand),
          model: String(v.model),
          variant: v.variant || undefined,
          manufacturingYear: v.manufacturing_year ? Number(v.manufacturing_year) : undefined,
          colour: v.colour || undefined,
          fuelType: v.fuel_type || undefined,
          engineCapacityCc: v.engine_capacity_cc ? Number(v.engine_capacity_cc) : undefined,
          chassisNumber: v.chassis_number || undefined,
          engineNumber: v.engine_number || undefined,
          currentOdometerKm: v.current_odometer_km ? Number(v.current_odometer_km) : 0,
          isGpsInstalled: Boolean(v.is_gps_installed),
          hasInsurance: Boolean(v.has_insurance),
          status: String(v.status),
          photoUrl: media.find((m) => m.mediaType === 'image')?.url,
          media,
        };
      }
    }

    let assignedBattery = null;
    if (d.assigned_battery_id) {
      const bRows = await sbGet(`batteries?id=eq.${d.assigned_battery_id}&select=*,battery_media(*)&limit=1`);
      const b = bRows?.[0];
      if (b) {
        const media = await hydrateSupabaseMediaForSync(
          sbUrl,
          sbKey,
          'battery-media',
          b.battery_media || [],
          false
        );
        assignedBattery = {
          id: String(b.id),
          slickBatteryId: String(b.slick_battery_id),
          brand: b.brand || undefined,
          model: b.model || undefined,
          serialNumber: String(b.serial_number),
          identificationNumber: b.identification_number || undefined,
          bmsMacAddress: b.bms_mac_address || undefined,
          voltage: b.voltage || undefined,
          capacityAh: b.capacity_ah || undefined,
          chemistry: b.chemistry || undefined,
          warrantyExpiryDate: b.warranty_expiry_date || undefined,
          status: b.status || undefined,
          photoUrl: media.find((m) => m.mediaType === 'image')?.url,
          media,
        };
      }
    }

    let assignedCharger = null;
    if (d.assigned_charger_id) {
      const cRows = await sbGet(`chargers?id=eq.${d.assigned_charger_id}&select=*,charger_media(*)&limit=1`);
      const c = cRows?.[0];
      if (c) {
        const media = await hydrateSupabaseMediaForSync(
          sbUrl,
          sbKey,
          'charger-media',
          c.charger_media || [],
          false
        );
        assignedCharger = {
          id: String(c.id),
          slickChargerId: String(c.slick_charger_id),
          brand: c.brand || undefined,
          model: c.model || undefined,
          serialNumber: String(c.serial_number),
          identificationNumber: c.identification_number || undefined,
          outputVoltage: c.output_voltage || undefined,
          outputCurrent: c.output_current || undefined,
          wattage: c.wattage || undefined,
          warrantyExpiryDate: c.warranty_expiry_date || undefined,
          status: c.status || undefined,
          photoUrl: media.find((m) => m.mediaType === 'image')?.url,
          media,
        };
      }
    }

    const docs = d.driver_documents || [];
    const selfieDoc = docs.find(
      (x) => x.doc_type === 'profile_selfie' && typeof x.storage_path === 'string' && x.storage_path
    );
    const profilePhotoStoragePath =
      (typeof d.profile_photo_path === 'string' && d.profile_photo_path) ||
      (selfieDoc ? String(selfieDoc.storage_path) : undefined);
    const profilePhotoUrl = profilePhotoStoragePath
      ? await signSupabaseStorageUrl(sbUrl, sbKey, 'driver-documents', profilePhotoStoragePath)
      : undefined;

    const kycSummary = {
      verified: docs.filter((x) => x.verification_status === 'Verified').length,
      uploaded: docs.filter(
        (x) =>
          x.verification_status === 'Uploaded' || x.verification_status === 'Under Verification'
      ).length,
      pending: docs.filter((x) => x.verification_status === 'Not Uploaded').length,
      rejected: docs.filter((x) => x.verification_status === 'Rejected').length,
      total: docs.length || 6,
    };

    const subscription = resolveDriverSubscription(db, {
      id: String(d.id),
      mobileNumber: String(d.mobile_number),
      subscription: d.subscription || null,
    });
    const zoneStore = await loadZoneStore(db);
    const assignedZones = resolveDriverAssignedZones(
      zoneStore,
      String(d.id),
      String(d.mobile_number)
    );
    const assignedZone = assignedZones[0] || null;

    return {
      found: true,
      driverId: String(d.slick_driver_id),
      applicationId: String(d.application_id),
      fullName: String(d.full_name),
      mobileNumber: String(d.mobile_number),
      email: d.email || '',
      profilePhotoUrl,
      applicationStatus: String(d.application_status),
      depositStatus: d.deposit_status || 'Pending',
      depositAmountInr: d.deposit_amount_inr ? Number(d.deposit_amount_inr) : 5000,
      depositPaymentMethod: d.deposit_payment_method || undefined,
      depositTransactionRef: d.deposit_transaction_ref || undefined,
      depositPaidAt: d.deposit_paid_at || undefined,
      deliveryCompany:
        d.delivery_company === 'Other' ? d.other_company_name : d.delivery_company || undefined,
      workingCity: d.working_city || d.city || undefined,
      workingState: d.working_state || d.state || undefined,
      hubName: d.hub_name || undefined,
      liveMapUrl: d.live_map_url || '',
      assignedVehicleId: assignedVehicle?.slickVehicleId,
      assignedBatteryId: assignedBattery?.slickBatteryId,
      assignedChargerId: assignedCharger?.slickChargerId,
      assignedVehicle,
      assignedBattery,
      assignedCharger,
      kycSummary,
      subscription,
      assignedZoneId: assignedZone?.id,
      assignedZone,
      assignedZoneIds: assignedZones.map((z) => z.id),
      assignedZones,
      updatedAt: String(d.updated_at || nowIso()),
    };
  } catch {
    return null;
  }
}

// Used by jbd-bms-app to pull driver + assigned vehicle + JBD BMS battery MAC
app.get('/api/sync/driver', async (req, res) => {
  const db = readDb();
  const phone = normalizePhone(String(req.query.phone || ''));
  const driverId = String(req.query.driverId || '').trim();

  // Prefer live Supabase record when configured so updates from Slick Admin (Vercel/Supabase) sync immediately
  if (phone.length === 10) {
    const sbPayload = await fetchFullSupabaseDriverPayload(db, phone);
    if (sbPayload) return res.json(sbPayload);
  }

  const driver = db.drivers.find(
    (d) =>
      (phone && normalizePhone(d.mobileNumber) === phone) ||
      (driverId && d.slickDriverId === driverId)
  );
  if (!driver) {
    return res.json({ found: false });
  }
  driver.lastAppSyncAt = nowIso();
  writeDb(db);
  res.json(buildSyncPayload(req, db, driver));
});

// Used by jbd-bms-app to push profile updates or create a driver record from the mobile app
app.post('/api/sync/driver', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const cleanPhone = normalizePhone(body.mobileNumber || body.ownerPhone || '');
  if (cleanPhone.length !== 10) {
    return res.status(400).json({ error: 'Valid 10-digit mobileNumber is required for sync' });
  }

  const ts = nowIso();
  let driver = db.drivers.find((d) => normalizePhone(d.mobileNumber) === cleanPhone);
  if (driver) {
    if (body.fullName || body.ownerName) driver.fullName = String(body.fullName || body.ownerName).trim();
    if (body.workingCity) driver.workingCity = body.workingCity;
    if (body.deliveryCompany) driver.deliveryCompany = body.deliveryCompany;
    driver.lastAppSyncAt = ts;
    driver.updatedAt = ts;
  } else {
    db.counters.driver += 1;
    db.counters.application += 1;
    const id = `drv-${crypto.randomUUID()}`;
    const docTypes = [
      'aadhaar_card',
      'pan_card',
      'address_proof',
      'driving_licence',
      'profile_selfie',
      'delivery_company_id',
    ];
    const documents = {};
    for (const dt of docTypes) {
      documents[dt] = {
        id: `doc-${crypto.randomUUID()}`,
        driverId: id,
        docType: dt,
        verificationStatus: 'Not Uploaded',
      };
    }
    driver = {
      id,
      slickDriverId: formatCode('SLK-DRV', db.counters.driver),
      applicationId: `SLK-APP-2026-${String(db.counters.application).padStart(4, '0')}`,
      fullName: String(body.fullName || body.ownerName || 'Slick Rider').trim(),
      mobileNumber: `+91 ${cleanPhone}`,
      otpVerified: true,
      hasValidDl: false,
      documents,
      acceptedTerms: true,
      acceptedPrivacy: true,
      applicationStatus: 'Documents Verification Pending',
      lastAppSyncAt: ts,
      createdAt: ts,
      updatedAt: ts,
    };
    db.drivers.unshift(driver);
  }

  writeDb(db);
  res.json(buildSyncPayload(req, db, driver));
});

app.get('/api/sync/drivers', (req, res) => {
  const db = readDb();
  res.json(db.drivers.map((d) => buildSyncPayload(req, db, d)));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Slick Admin API & JBD Driver Sync listening on http://localhost:${PORT}`);
  const tf = getTwoFactorConfig();
  if (tf.apiKey) {
    void syncOtpConfigToSupabase(tf.apiKey, tf.templateName);
  }
  const rzp = getRazorpayConfig();
  if (rzp.keyId && rzp.keySecret) {
    void syncRazorpayConfigToSupabase(rzp.keyId, rzp.keySecret);
  }
  setTimeout(() => {
    void reconcilePendingRazorpayDeposits();
  }, 2500);
  setInterval(() => {
    void reconcilePendingRazorpayDeposits();
  }, 45000);
});
