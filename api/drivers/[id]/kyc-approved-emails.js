import nodemailer from 'nodemailer';

const EMAIL_CONFIG_ROW_ID = 'email_otp_config';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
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
    throw new Error('Email sender is not configured on the server.');
  }
  if (cfg.provider === 'resend') {
    const rRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: cfg.fromAddress, to: [to], subject, html }),
    });
    const rJson = await rRes.json().catch(() => ({}));
    if (!rRes.ok) {
      throw new Error(rJson.message || 'Resend rejected the email request.');
    }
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

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const driverId = String(req.query?.id || '').trim();
  const body = parseBody(req);
  const driverName = String(body.driverName || 'Slick Driver').trim();
  const driverEmail = String(body.driverEmail || '').trim().toLowerCase();
  const rawPhone = normalizePhone(body.driverPhone || '');
  const slickDriverId = String(body.slickDriverId || '').trim();
  const applicationId = String(body.applicationId || '').trim();
  const depositStatus = String(body.depositStatus || 'Pending').trim();
  const depositAmountInr = Number(body.depositAmountInr ?? 5000);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) {
    return res.status(200).json({
      ok: false,
      welcomeSent: false,
      depositEmailSent: false,
      message: 'Driver does not have a valid email address; approval emails were skipped.',
    });
  }

  const emailCfg = await resolveEmailConfig();
  const depositPending = depositStatus !== 'Paid' && depositStatus !== 'Skipped';
  const formattedAmt = depositAmountInr.toLocaleString('en-IN');

  let welcomeSent = false;
  let depositEmailSent = false;
  let shortUrl = '';
  let paymentLinkId = '';
  const warnings = [];

  try {
    const welcomeHtml = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
        <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>
        <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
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
    await sendBrandedEmail(emailCfg, {
      to: driverEmail,
      subject: 'Welcome to Slick Electric — Onboarding Successful & Documents Verified',
      html: welcomeHtml,
    });
    welcomeSent = true;
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : 'Failed to send Welcome email');
  }

  if (depositPending) {
    try {
      const { keyId, keySecret } = await resolveRazorpayCreds();
      if (!keyId || !keySecret) {
        throw new Error('Razorpay live keys are not configured on the server.');
      }
      const baseApiUrl = getBaseUrl(req);
      const referenceId = `slk_${driverId.replace(/[^a-zA-Z0-9]/g, '').slice(-12)}_${Date.now()}`.slice(0, 40);
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
      const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(depositAmountInr * 100),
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
            amount_inr: String(depositAmountInr),
          },
          callback_url: `${baseApiUrl}/api/payments/razorpay/callback?driverId=${encodeURIComponent(driverId)}`,
          callback_method: 'get',
        }),
      });
      const rzpJson = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !rzpJson.short_url) {
        throw new Error(rzpJson?.error?.description || 'Razorpay failed to generate payment link.');
      }
      paymentLinkId = String(rzpJson.id || '');
      shortUrl = String(rzpJson.short_url);

      const depositHtml = `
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
        html: depositHtml,
      });
      depositEmailSent = true;
    } catch (err) {
      try {
        const reminderHtml = `
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
            <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>
            <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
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
        await sendBrandedEmail(emailCfg, {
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

  return res.status(200).json({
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
}
