import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const EMAIL_CONFIG_ROW_ID = 'email_otp_config';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function normalizePhone(raw) {
  return String(raw || '').replace(/\D/g, '').slice(-10);
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

function getAction(req) {
  const q = String(req.query?.action || '').trim();
  if (q) return q;
  const pathPart = String(req.url || '').split('?')[0];
  const segs = pathPart.split('/').filter(Boolean);
  return segs[segs.length - 1] || '';
}

function getSupabaseCreds() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');
  return { sbUrl, sbKey };
}

function getBaseUrl(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'slickadmin.vercel.app')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

async function readSettingJson(id) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) return null;
  try {
    const r = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${encodeURIComponent(id)}&select=instructions&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    if (!r.ok) return null;
    const rows = await r.json();
    const raw = rows?.[0]?.instructions;
    if (!raw) return null;
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function resolveRazorpayCreds() {
  const envId = getEnv('RAZORPAY_KEY_ID');
  const envSecret = getEnv('RAZORPAY_KEY_SECRET');
  if (envId && envSecret) return { keyId: envId, keySecret: envSecret };
  const saved = await readSettingJson('razorpay_config');
  if (saved?.keyId && saved?.keySecret) {
    return { keyId: String(saved.keyId).trim(), keySecret: String(saved.keySecret).trim() };
  }
  return { keyId: '', keySecret: '' };
}

async function resolveEmailConfig() {
  const saved = (await readSettingJson(EMAIL_CONFIG_ROW_ID)) || {};
  const fromAddress = String(
    saved.fromAddress || getEnv('EMAIL_FROM') || 'Slick Electric <verification@slickelectric.in>'
  ).trim();
  const resendApiKey = String(saved.resendApiKey || getEnv('RESEND_API_KEY') || '').trim();
  const smtpHost = String(saved.smtpHost || getEnv('SMTP_HOST') || '').trim();
  const smtpPort = Number(saved.smtpPort || getEnv('SMTP_PORT') || 465);
  const smtpUser = String(saved.smtpUser || getEnv('SMTP_USER') || '').trim();
  const smtpPass = String(saved.smtpPass || getEnv('SMTP_PASS') || '').trim();
  const provider = resendApiKey
    ? 'resend'
    : smtpHost && smtpUser && smtpPass
    ? 'smtp'
    : 'unconfigured';
  return { provider, fromAddress, resendApiKey, smtpHost, smtpPort, smtpUser, smtpPass };
}

async function sendBrandedEmail(cfg, { to, subject, html }) {
  if (cfg.provider === 'unconfigured') {
    throw new Error(
      'Email sender is not configured on the server. Add RESEND_API_KEY or SMTP settings in Vercel Project Settings (or Configure Email Sender).'
    );
  }
  if (cfg.provider === 'resend') {
    const rRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.fromAddress, to: [to], subject, html }),
    });
    const rJson = await rRes.json().catch(() => ({}));
    if (!rRes.ok) throw new Error(rJson.message || 'Resend rejected the payment link email request.');
    return;
  }
  const transporter = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort === 465,
    auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
  });
  await transporter.sendMail({ from: cfg.fromAddress, to, subject, html });
}

async function markDepositPaidInSupabase({ driverId, paymentId, paymentLinkId, amountInr }) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey || !driverId) return;
  const ts = new Date().toISOString();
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
}

async function handleSendDepositLink(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const driverId = String(body.driverId || '').trim();
  const driverEmail = String(body.driverEmail || '').trim().toLowerCase();
  const driverName = String(body.driverName || 'Slick Driver').trim();
  const rawPhone = normalizePhone(body.driverPhone || '');
  const amountInr = Number(body.amountInr ?? 2000);

  if (!driverId) return res.status(400).json({ error: 'driverId is required' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) {
    return res.status(400).json({ error: 'A valid driver email address is required to send the payment link.' });
  }
  if (Number.isNaN(amountInr) || amountInr < 1) {
    return res.status(400).json({ error: 'Valid deposit amount (>= ₹1) is required' });
  }

  const [{ keyId, keySecret }, emailCfg] = await Promise.all([
    resolveRazorpayCreds(),
    resolveEmailConfig(),
  ]);
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay live keys are not configured on the server.' });
  }
  if (emailCfg.provider === 'unconfigured') {
    return res.status(400).json({
      error:
        'Email sender is not configured on the server. Set RESEND_API_KEY (or SMTP_HOST/SMTP_USER/SMTP_PASS) in Vercel Project Settings.',
    });
  }

  try {
    const baseApiUrl = getBaseUrl(req);
    const referenceId = `slk_${driverId.replace(/[^a-zA-Z0-9]/g, '').slice(-12)}_${Date.now()}`.slice(0, 40);
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

    const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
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
        notes: { driver_id: driverId, amount_inr: String(amountInr) },
        callback_url: `${baseApiUrl}/api/payments/razorpay/callback?driverId=${encodeURIComponent(driverId)}`,
        callback_method: 'get',
      }),
    });

    const rzpJson = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !rzpJson.short_url) {
      return res.status(502).json({
        error: rzpJson?.error?.description || 'Razorpay failed to generate payment link.',
      });
    }

    const paymentLinkId = String(rzpJson.id || '');
    const shortUrl = String(rzpJson.short_url);
    const formattedAmt = amountInr.toLocaleString('en-IN');

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
        <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>
        <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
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
    await sendBrandedEmail(emailCfg, {
      to: driverEmail,
      subject: `Slick Electric — Pay Security Deposit ₹${formattedAmt} to Activate Account`,
      html,
    });
    return res.status(200).json({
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
}

async function findPaidLinkForDriver(authHeader, driverId) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  let drvPhone = '';
  let drvAmount = undefined;
  if (sbUrl && sbKey && driverId) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}&select=id,mobile_number,deposit_amount_inr&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (rows?.[0]) {
          drvPhone = normalizePhone(rows[0].mobile_number);
          drvAmount = rows[0].deposit_amount_inr ? Number(rows[0].deposit_amount_inr) : undefined;
        }
      }
    } catch {
      // Continue matching by driver_id
    }
  }
  const linksRes = await fetch('https://api.razorpay.com/v1/payment_links?count=100', {
    headers: { Authorization: authHeader },
  });
  if (!linksRes.ok) return null;
  const linksJson = await linksRes.json().catch(() => ({}));
  const paidLinks = (Array.isArray(linksJson?.payment_links) ? linksJson.payment_links : []).filter(
    (l) => l && l.status === 'paid' && l.notes?.kind !== 'subscription'
  );
  let matched = paidLinks.find((l) => String(l.notes?.driver_id || '').trim() === driverId);
  if (!matched && drvPhone.length === 10) {
    matched = paidLinks.find((l) => {
      const noteId = String(l.notes?.driver_id || '').trim();
      if (noteId && noteId !== driverId) return false;
      return normalizePhone(l.customer?.contact || '') === drvPhone;
    });
  }
  if (!matched) return null;
  let paymentId = matched.payments?.[0]?.payment_id || '';
  if (!paymentId) {
    try {
      const detailRes = await fetch(
        `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(matched.id)}`,
        { headers: { Authorization: authHeader } }
      );
      if (detailRes.ok) {
        const detailJson = await detailRes.json().catch(() => ({}));
        paymentId = detailJson?.payments?.[0]?.payment_id || '';
      }
    } catch {
      // Fallback to link id
    }
  }
  const amountInr = Number(matched.amount || 0) / 100 || drvAmount;
  return { paymentLinkId: String(matched.id), paymentId: paymentId || String(matched.id), amountInr };
}

async function handleSyncStatus(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const driverId = String(body.driverId || '').trim();
  const requestedLinkId = String(body.paymentLinkId || '').trim();
  const { keyId, keySecret } = await resolveRazorpayCreds();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay live keys are not configured.' });
  }
  try {
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    let latestStatus = 'created';
    if (requestedLinkId) {
      const rzpRes = await fetch(
        `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(requestedLinkId)}`,
        { headers: { Authorization: authHeader } }
      );
      const rzpJson = await rzpRes.json().catch(() => ({}));
      if (rzpRes.ok) {
        const noteKind = String(rzpJson?.notes?.kind || '');
        const linkOwnerId = String(rzpJson?.notes?.driver_id || '').trim();
        const matchesDriver = !driverId || !linkOwnerId || linkOwnerId === driverId;
        if (noteKind !== 'subscription' && matchesDriver) {
          latestStatus = String(rzpJson.status || 'created');
          if (latestStatus === 'paid') {
            const paymentId = rzpJson.payments?.[0]?.payment_id || requestedLinkId;
            const paidInr = Number(rzpJson.amount || 0) / 100 || undefined;
            await markDepositPaidInSupabase({
              driverId: linkOwnerId || driverId,
              paymentId,
              paymentLinkId: requestedLinkId,
              amountInr: paidInr,
            });
            return res.status(200).json({ paid: true, status: 'paid', paymentId, paymentLinkId: requestedLinkId });
          }
        }
      }
    }
    if (driverId) {
      const found = await findPaidLinkForDriver(authHeader, driverId);
      if (found) {
        await markDepositPaidInSupabase({
          driverId,
          paymentId: found.paymentId,
          paymentLinkId: found.paymentLinkId,
          amountInr: found.amountInr,
        });
        return res.status(200).json({
          paid: true,
          status: 'paid',
          paymentId: found.paymentId,
          paymentLinkId: found.paymentLinkId,
        });
      }
    }
    return res.status(200).json({ paid: false, status: latestStatus });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to sync Razorpay payment status',
    });
  }
}

async function handleReconcileDeposits(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { keyId, keySecret } = await resolveRazorpayCreds();
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!keyId || !keySecret || !sbUrl || !sbKey) {
    return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
  }
  try {
    const sbRes = await fetch(
      `${sbUrl}/rest/v1/drivers?deposit_status=neq.Paid&deposit_status=neq.Skipped&select=id,mobile_number,deposit_amount_inr`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    if (!sbRes.ok) return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
    const pendingRows = await sbRes.json();
    if (!Array.isArray(pendingRows) || pendingRows.length === 0) {
      return res.status(200).json({ ok: true, syncedCount: 0, updatedDriverIds: [] });
    }
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const linksRes = await fetch('https://api.razorpay.com/v1/payment_links?count=100', {
      headers: { Authorization: authHeader },
    });
    if (!linksRes.ok) return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
    const linksJson = await linksRes.json().catch(() => ({}));
    const paidDepositLinks = (
      Array.isArray(linksJson?.payment_links) ? linksJson.payment_links : []
    ).filter((l) => l && l.status === 'paid' && l.notes?.kind !== 'subscription');
    if (paidDepositLinks.length === 0) {
      return res.status(200).json({ ok: true, syncedCount: 0, updatedDriverIds: [] });
    }
    const updatedDriverIds = [];
    for (const row of pendingRows) {
      const driverId = String(row.id || '').trim();
      if (!driverId) continue;
      const drvPhone = normalizePhone(row.mobile_number);
      let matchedLink = paidDepositLinks.find(
        (l) => String(l.notes?.driver_id || '').trim() === driverId
      );
      if (!matchedLink && drvPhone.length === 10) {
        matchedLink = paidDepositLinks.find((l) => {
          const noteId = String(l.notes?.driver_id || '').trim();
          if (noteId && noteId !== driverId) return false;
          return normalizePhone(l.customer?.contact || '') === drvPhone;
        });
      }
      if (!matchedLink) continue;
      let paymentId = matchedLink.payments?.[0]?.payment_id || '';
      if (!paymentId) {
        try {
          const detailRes = await fetch(
            `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(matchedLink.id)}`,
            { headers: { Authorization: authHeader } }
          );
          if (detailRes.ok) {
            const detailJson = await detailRes.json().catch(() => ({}));
            paymentId = detailJson?.payments?.[0]?.payment_id || '';
          }
        } catch {
          // Fallback to payment_link_id
        }
      }
      const paidInr = Number(matchedLink.amount || 0) / 100 || (row.deposit_amount_inr ? Number(row.deposit_amount_inr) : undefined);
      await markDepositPaidInSupabase({
        driverId,
        paymentId: paymentId || String(matchedLink.id),
        paymentLinkId: String(matchedLink.id),
        amountInr: paidInr,
      });
      updatedDriverIds.push(driverId);
    }
    return res.status(200).json({ ok: true, syncedCount: updatedDriverIds.length, updatedDriverIds });
  } catch {
    return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
  }
}

async function handleCallback(req, res) {
  if (req.method !== 'GET') return res.status(405).send('Method not allowed');
  const query = req.query || {};
  const driverId = String(query.driverId || '').trim();
  const paymentId = String(query.razorpay_payment_id || '').trim();
  const paymentLinkId = String(query.razorpay_payment_link_id || '').trim();
  const referenceId = String(query.razorpay_payment_link_reference_id || '').trim();
  const linkStatus = String(query.razorpay_payment_link_status || '').trim();
  const signature = String(query.razorpay_signature || '').trim();

  const { keySecret } = await resolveRazorpayCreds();
  if (!keySecret || !paymentLinkId || !paymentId || !signature) {
    return res.status(400).send('<h2>Invalid Razorpay payment callback parameters.</h2>');
  }
  const message = `${paymentLinkId}|${referenceId}|${linkStatus}|${paymentId}`;
  const expectedSig = crypto.createHmac('sha256', keySecret).update(message).digest('hex');
  const bufA = Buffer.from(signature, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB) || linkStatus !== 'paid') {
    return res.status(400).send('<h2>Payment signature verification failed or payment incomplete.</h2>');
  }
  try {
    await markDepositPaidInSupabase({ driverId, paymentId, paymentLinkId });
  } catch {
    // Reconciliation covers retries
  }
  const returnUrl = getBaseUrl(req);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`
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
            Thank you! Your Razorpay payment (<code>${paymentId.replace(/[<>&"]/g, '')}</code>) has been verified and synced with Slick Electric Admin.
          </p>
          <a href="${returnUrl}" style="display:inline-block;background:#C8F23A;color:#0f172a;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:12px;">
            Return to Slick Admin →
          </a>
        </div>
      </body>
    </html>
  `);
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const action = getAction(req);
  if (action === 'send-deposit-link') return handleSendDepositLink(req, res);
  if (action === 'sync-status') return handleSyncStatus(req, res);
  if (action === 'reconcile-deposits') return handleReconcileDeposits(req, res);
  if (action === 'callback') return handleCallback(req, res);
  return res.status(404).json({ error: `Unknown Razorpay endpoint: ${action}` });
}
