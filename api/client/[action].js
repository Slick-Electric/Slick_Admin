import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const CLIENT_ACCOUNTS_ROW_ID = 'client_accounts';
const CLIENT_ISSUES_ROW_ID = 'client_issues';
const EMAIL_CONFIG_ROW_ID = 'email_otp_config';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function getSupabaseCreds() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');
  return { sbUrl, sbKey };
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

async function readSettingJson(id, fallback) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) return fallback;
  try {
    const r = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${encodeURIComponent(id)}&select=instructions&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    if (!r.ok) return fallback;
    const rows = await r.json();
    const raw = rows?.[0]?.instructions;
    if (!raw) return fallback;
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

async function writeSettingJson(id, title, value) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) throw new Error('Supabase env vars are not configured on the server.');
  const count = Array.isArray(value) ? value.length : 0;
  const r = await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
    method: 'POST',
    headers: {
      apikey: sbKey,
      Authorization: `Bearer ${sbKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      id,
      fixed_amount_inr: count,
      title,
      upi_id: null,
      instructions: JSON.stringify(value),
      require_before_assignment: false,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!r.ok) {
    throw new Error(`Failed to save ${id} (${r.status})`);
  }
}

async function resolveEmailConfig() {
  const saved = (await readSettingJson(EMAIL_CONFIG_ROW_ID, {})) || {};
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

async function resolveSecret(emailCfg) {
  return String(
    getEnv('CLIENT_OTP_SECRET') ||
      getEnv('STAFF_OTP_SECRET') ||
      getEnv('EMAIL_OTP_SECRET') ||
      emailCfg?.resendApiKey ||
      getEnv('RESEND_API_KEY') ||
      emailCfg?.smtpPass ||
      getEnv('SMTP_PASS') ||
      ''
  ).trim();
}

function signToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token, secret) {
  const raw = String(token || '').trim();
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0 || !secret) return null;
  const encoded = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const auth = String(req.headers?.authorization || req.headers?.Authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  const body = parseBody(req);
  return String(body.token || req.query?.token || '').trim();
}

async function refreshVideoSignedUrl(storagePath) {
  if (!storagePath) return '';
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) return '';
  try {
    const r = await fetch(`${sbUrl}/storage/v1/object/sign/vehicle-media/${storagePath}`, {
      method: 'POST',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: 60 * 60 * 24 }),
    });
    if (!r.ok) return '';
    const json = await r.json();
    const signed = json?.signedURL || json?.signedUrl || '';
    if (!signed) return '';
    return signed.startsWith('http') ? signed : `${sbUrl}/storage/v1${signed}`;
  } catch {
    return '';
  }
}

function computeDaysRemaining(endDate) {
  if (!endDate) return null;
  const end = new Date(`${endDate}T23:59:59Z`).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / (24 * 60 * 60 * 1000)));
}

async function handleSendOtp(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email ID.' });
  }

  const list = await readSettingJson(CLIENT_ACCOUNTS_ROW_ID, []);
  const client = Array.isArray(list)
    ? list.find((c) => String(c.email || '').toLowerCase() === email)
    : null;

  if (!client) {
    return res.status(403).json({
      error:
        'This email ID is not registered as a Slick Client. Please contact Slick Electric to register your account.',
    });
  }
  if (client.status === 'Inactive') {
    return res.status(403).json({
      error: 'Your Slick Client account is inactive. Please contact Slick Electric support.',
    });
  }

  const emailCfg = await resolveEmailConfig();
  if (emailCfg.provider === 'unconfigured') {
    return res.status(500).json({ error: 'Email sender is not configured on the server.' });
  }
  const secret = await resolveSecret(emailCfg);
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const challengeToken = signToken({ kind: 'client_otp', email, code, expiresAt }, secret);

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 14px;border-radius:8px;font-size:13px;letter-spacing:1px;">SLICK</div>
      <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px;font-weight:800;">Your Slick Login Code</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 18px;">
        Hi <strong>${client.name}</strong>, use this 6-digit OTP to sign in to the <strong>Slick</strong> app (${client.clientCode}):
      </p>
      <div style="margin:20px 0;padding:18px;background:#0f172a;border-radius:14px;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#C8F23A;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:18px 0 0;">
        This OTP expires in 10 minutes. Do not share it with anyone.<br/>
        Sent from ${emailCfg.fromAddress.replace(/[<>]/g, '')}
      </p>
    </div>
  `;

  try {
    if (emailCfg.provider === 'resend') {
      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${emailCfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: emailCfg.fromAddress,
          to: [email],
          subject: 'Slick — Your Login OTP',
          html,
        }),
      });
      const rJson = await rRes.json().catch(() => ({}));
      if (!rRes.ok) {
        return res.status(502).json({ error: rJson.message || 'Resend rejected the login OTP email.' });
      }
    } else {
      const transporter = nodemailer.createTransport({
        host: emailCfg.smtpHost,
        port: emailCfg.smtpPort,
        secure: emailCfg.smtpPort === 465,
        auth: { user: emailCfg.smtpUser, pass: emailCfg.smtpPass },
      });
      await transporter.sendMail({
        from: emailCfg.fromAddress,
        to: email,
        subject: 'Slick — Your Login OTP',
        html,
      });
    }

    return res.status(200).json({
      ok: true,
      challengeToken,
      message: `Login OTP sent to ${email}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send login OTP email.',
    });
  }
}

async function handleVerifyOtp(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.otp || '').trim();
  const challengeToken = String(body.challengeToken || '').trim();

  if (!email || !code || !challengeToken) {
    return res.status(400).json({ verified: false, error: 'Email, OTP, and challenge token are required.' });
  }

  const emailCfg = await resolveEmailConfig();
  const secret = await resolveSecret(emailCfg);
  const payload = verifyToken(challengeToken, secret);
  if (!payload || payload.kind !== 'client_otp' || payload.email !== email) {
    return res.status(400).json({ verified: false, error: 'Invalid OTP session. Please resend OTP.' });
  }
  if (!Number.isFinite(Number(payload.expiresAt)) || Date.now() > Number(payload.expiresAt)) {
    return res.status(400).json({ verified: false, error: 'OTP expired. Please request a new OTP.' });
  }
  if (String(payload.code) !== code) {
    return res.status(400).json({ verified: false, error: 'Invalid OTP code.' });
  }

  const list = await readSettingJson(CLIENT_ACCOUNTS_ROW_ID, []);
  const idx = Array.isArray(list)
    ? list.findIndex((c) => String(c.email || '').toLowerCase() === email)
    : -1;
  if (idx === -1 || list[idx].status === 'Inactive') {
    return res.status(403).json({ verified: false, error: 'Client account is not active.' });
  }

  const nowIso = new Date().toISOString();
  list[idx] = { ...list[idx], lastLoginAt: nowIso, updatedAt: nowIso };
  try {
    await writeSettingJson(CLIENT_ACCOUNTS_ROW_ID, 'Slick Client Accounts', list);
  } catch {
    // Non-fatal
  }

  const client = list[idx];
  const sessionToken = signToken(
    {
      kind: 'client_session',
      clientId: client.id,
      email: client.email,
      expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    },
    secret
  );

  return res.status(200).json({
    verified: true,
    token: sessionToken,
    client: {
      ...client,
      daysRemaining: computeDaysRemaining(client.endDate),
    },
  });
}

async function authenticateClient(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const emailCfg = await resolveEmailConfig();
  const secret = await resolveSecret(emailCfg);
  const payload = verifyToken(token, secret);
  if (!payload || payload.kind !== 'client_session') return null;
  if (!Number.isFinite(Number(payload.expiresAt)) || Date.now() > Number(payload.expiresAt)) {
    return null;
  }
  const list = await readSettingJson(CLIENT_ACCOUNTS_ROW_ID, []);
  const client = Array.isArray(list)
    ? list.find(
        (c) =>
          c.id === payload.clientId ||
          String(c.email || '').toLowerCase() === String(payload.email || '').toLowerCase()
      )
    : null;
  if (!client || client.status === 'Inactive') return null;
  return client;
}

async function handleMe(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const client = await authenticateClient(req);
  if (!client) {
    return res.status(401).json({ error: 'Unauthorized. Please log in again.' });
  }

  let videoUrl = client.vehicle360VideoUrl || '';
  if (client.vehicle360VideoPath) {
    const fresh = await refreshVideoSignedUrl(client.vehicle360VideoPath);
    if (fresh) videoUrl = fresh;
  }

  const allIssues = await readSettingJson(CLIENT_ISSUES_ROW_ID, []);
  const myIssues = Array.isArray(allIssues)
    ? allIssues.filter((i) => i.clientId === client.id)
    : [];

  return res.status(200).json({
    ok: true,
    client: {
      ...client,
      vehicle360VideoUrl: videoUrl || undefined,
      daysRemaining: computeDaysRemaining(client.endDate),
    },
    issues: myIssues,
  });
}

async function handleIssues(req, res) {
  const client = await authenticateClient(req);
  if (!client) {
    return res.status(401).json({ error: 'Unauthorized. Please log in again.' });
  }

  const allIssues = await readSettingJson(CLIENT_ISSUES_ROW_ID, []);
  const safeList = Array.isArray(allIssues) ? allIssues : [];

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      issues: safeList.filter((i) => i.clientId === client.id),
    });
  }

  if (req.method === 'POST') {
    const body = parseBody(req);
    const category = String(body.category || 'General').trim() || 'General';
    const subject = String(body.subject || '').trim();
    const description = String(body.description || '').trim();
    if (!subject) return res.status(400).json({ error: 'Please enter an issue title.' });
    if (!description) return res.status(400).json({ error: 'Please describe the issue.' });

    const nowIso = new Date().toISOString();
    const record = {
      id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clientId: client.id,
      clientCode: client.clientCode,
      clientName: client.name,
      clientEmail: client.email,
      clientPhone: client.phone,
      vehicleNumber: client.vehicleNumber || undefined,
      category,
      subject,
      description,
      status: 'Open',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await writeSettingJson(CLIENT_ISSUES_ROW_ID, 'Slick Client Issue Reports', [record, ...safeList]);
    return res.status(201).json({ ok: true, issue: record });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const action = getAction(req);
  if (action === 'send-otp') return handleSendOtp(req, res);
  if (action === 'verify-otp') return handleVerifyOtp(req, res);
  if (action === 'me') return handleMe(req, res);
  if (action === 'issues') return handleIssues(req, res);
  return res.status(404).json({ error: `Unknown client endpoint: ${action}` });
}
