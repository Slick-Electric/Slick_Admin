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

async function readSavedEmailConfig() {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) return {};
  try {
    const r = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${EMAIL_CONFIG_ROW_ID}&select=instructions&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    if (!r.ok) return {};
    const rows = await r.json();
    const raw = rows?.[0]?.instructions;
    if (!raw) return {};
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function resolveEmailConfig(saved) {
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

async function handleConfig(req, res) {
  if (req.method === 'GET') {
    const cfg = resolveEmailConfig(await readSavedEmailConfig());
    return res.status(200).json({
      configured: cfg.provider !== 'unconfigured',
      provider: cfg.provider,
      fromAddress: cfg.fromAddress,
      smtpHost: cfg.smtpHost,
      smtpPort: cfg.smtpPort,
      smtpUser: cfg.smtpUser,
    });
  }
  if (req.method === 'POST') {
    const body = parseBody(req);
    const mode = String(body.provider || 'smtp');
    const fromAddress = String(
      body.fromAddress || 'Slick Electric <verification@slickelectric.in>'
    ).trim();

    let payloadToSave;
    if (mode === 'resend') {
      const resendApiKey = String(body.resendApiKey || '').trim();
      if (!resendApiKey) return res.status(400).json({ error: 'Resend API Key is required' });
      payloadToSave = { resendApiKey, fromAddress, updatedAt: new Date().toISOString() };
    } else {
      const smtpHost = String(body.smtpHost || '').trim();
      const smtpPort = Number(body.smtpPort || 465);
      const smtpUser = String(body.smtpUser || '').trim();
      const smtpPass = String(body.smtpPass || '').trim();
      if (!smtpHost || !smtpUser || !smtpPass) {
        return res.status(400).json({ error: 'SMTP Host, Username, and Password are required' });
      }
      payloadToSave = { smtpHost, smtpPort, smtpUser, smtpPass, fromAddress, updatedAt: new Date().toISOString() };
    }

    const { sbUrl, sbKey } = getSupabaseCreds();
    if (!sbUrl || !sbKey) {
      return res.status(500).json({
        error:
          'Supabase environment variables are missing on Vercel. Configure RESEND_API_KEY/SMTP_* or Supabase env vars in Vercel Project Settings.',
      });
    }
    try {
      const saveRes = await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
        method: 'POST',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: EMAIL_CONFIG_ROW_ID,
          fixed_amount_inr: 0,
          title: 'Slick Email OTP Config',
          upi_id: null,
          instructions: JSON.stringify(payloadToSave),
          require_before_assignment: false,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!saveRes.ok) {
        const txt = await saveRes.text().catch(() => '');
        return res.status(502).json({ error: txt || `Failed to save email sender config (${saveRes.status})` });
      }
      return res.status(200).json({
        ok: true,
        configured: true,
        provider: mode === 'resend' ? 'resend' : 'smtp',
        fromAddress,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save email sender configuration',
      });
    }
  }
  return res.status(405).json({ error: 'Method not allowed' });
}

async function handleSend(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }
  const cfg = resolveEmailConfig(await readSavedEmailConfig());
  if (cfg.provider === 'unconfigured') {
    return res.status(400).json({
      error:
        'Custom domain email sender (e.g. verification@slickelectric.in) is not configured yet. Click "Configure Email Sender" to add SMTP or Resend credentials.',
    });
  }
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const otpSecret =
    getEnv('EMAIL_OTP_SECRET') || getEnv('STAFF_OTP_SECRET') || cfg.resendApiKey || cfg.smtpPass;
  const sig = crypto
    .createHmac('sha256', otpSecret)
    .update(`${email}|${code}|${expiresAt}`)
    .digest('hex');
  const challengeToken = `${expiresAt}.${sig}`;
  const subject = 'Slick Electric — Driver Email Verification OTP';
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>
      <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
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
      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.fromAddress, to: [email], subject, html }),
      });
      const rJson = await rRes.json().catch(() => ({}));
      if (!rRes.ok) {
        return res.status(502).json({ error: rJson.message || 'Resend rejected the verification email request' });
      }
    } else {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
      });
      await transporter.sendMail({ from: cfg.fromAddress, to: email, subject, html });
    }
    return res.status(200).json({
      ok: true,
      provider: cfg.provider,
      fromAddress: cfg.fromAddress,
      challengeToken,
      message: `Verification OTP sent to ${email} from ${cfg.fromAddress}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send verification email',
    });
  }
}

async function handleVerify(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.otp || '').trim();
  const challengeToken = String(body.challengeToken || '').trim();
  if (!email || !code || !challengeToken.includes('.')) {
    return res.status(400).json({ verified: false, error: 'Please send an email OTP first.' });
  }
  const [expiresStr, providedSig] = challengeToken.split('.');
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return res.status(400).json({ verified: false, error: 'Email OTP expired. Please resend.' });
  }
  let otpSecret = getEnv('EMAIL_OTP_SECRET') || getEnv('STAFF_OTP_SECRET');
  if (!otpSecret) {
    const saved = await readSavedEmailConfig();
    otpSecret = String(
      saved.resendApiKey || getEnv('RESEND_API_KEY') || saved.smtpPass || getEnv('SMTP_PASS') || ''
    ).trim();
  }
  if (!otpSecret) {
    return res.status(500).json({ verified: false, error: 'Email OTP secret is not configured.' });
  }
  const expectedSig = crypto
    .createHmac('sha256', otpSecret)
    .update(`${email}|${code}|${expiresAt}`)
    .digest('hex');
  const sigBufA = Buffer.from(providedSig || '', 'hex');
  const sigBufB = Buffer.from(expectedSig, 'hex');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return res.status(400).json({ verified: false, error: 'Invalid Email OTP.' });
  }
  return res.status(200).json({ verified: true });
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const action = getAction(req);
  if (action === 'config') return handleConfig(req, res);
  if (action === 'send') return handleSend(req, res);
  if (action === 'verify') return handleVerify(req, res);
  return res.status(404).json({ error: `Unknown email OTP endpoint: ${action}` });
}
