import crypto from 'node:crypto';

const EMAIL_CONFIG_ROW_ID = 'email_otp_config';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

async function resolveEmailSecret() {
  const direct = getEnv('EMAIL_OTP_SECRET') || getEnv('STAFF_OTP_SECRET');
  if (direct) return direct;

  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');

  let saved = {};
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.${EMAIL_CONFIG_ROW_ID}&select=instructions&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        const raw = rows?.[0]?.instructions;
        if (raw) {
          const parsed = JSON.parse(String(raw));
          if (parsed && typeof parsed === 'object') saved = parsed;
        }
      }
    } catch {
      // Fall back to env vars
    }
  }

  return String(
    saved.resendApiKey ||
      getEnv('RESEND_API_KEY') ||
      saved.smtpPass ||
      getEnv('SMTP_PASS') ||
      ''
  ).trim();
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.otp || '').trim();
  const challengeToken = String(body.challengeToken || '').trim();

  if (!email || !code || !challengeToken.includes('.')) {
    return res.status(400).json({
      verified: false,
      error: 'Please send an email OTP first.',
    });
  }

  const [expiresStr, providedSig] = challengeToken.split('.');
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return res.status(400).json({
      verified: false,
      error: 'Email OTP expired. Please resend.',
    });
  }

  const otpSecret = await resolveEmailSecret();
  if (!otpSecret) {
    return res.status(500).json({
      verified: false,
      error: 'Email OTP secret is not configured.',
    });
  }

  const expectedSig = crypto
    .createHmac('sha256', otpSecret)
    .update(`${email}|${code}|${expiresAt}`)
    .digest('hex');

  const sigBufA = Buffer.from(providedSig || '', 'hex');
  const sigBufB = Buffer.from(expectedSig, 'hex');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return res.status(400).json({
      verified: false,
      error: 'Invalid Email OTP.',
    });
  }

  return res.status(200).json({ verified: true });
}
