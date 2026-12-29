import crypto from 'node:crypto';

const OTP_CONFIG_ROW_ID = 'otp_config';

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

async function resolveTwoFactorConfig() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');

  let saved = {};
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.${OTP_CONFIG_ROW_ID}&select=instructions&limit=1`,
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

  return {
    apiKey: String(saved.apiKey || getEnv('TWOFACTOR_API_KEY') || '').trim(),
  };
}

function verifySessionToken(token, secret) {
  const raw = String(token || '').trim();
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = parseBody(req);
  const phone = normalizePhone(body.mobileNumber || '');
  const code = String(body.otp || '').trim();
  const sessionToken = String(body.sessionToken || '').trim();

  if (phone.length !== 10 || !code) {
    return res.status(400).json({ verified: false, error: 'Mobile number and OTP are required.' });
  }

  const { apiKey } = await resolveTwoFactorConfig();
  if (!apiKey) {
    return res.status(400).json({
      verified: false,
      error: '2Factor.in live API key is not configured.',
    });
  }

  const secret = getEnv('OTP_SESSION_SECRET') || apiKey;
  const session = verifySessionToken(sessionToken, secret);
  if (!session || session.phone !== phone || !session.sessionId) {
    return res.status(400).json({
      verified: false,
      error: 'Please send an OTP to the driver first.',
    });
  }
  if (!Number.isFinite(Number(session.expiresAt)) || Date.now() > Number(session.expiresAt)) {
    return res.status(400).json({
      verified: false,
      error: 'OTP expired. Please resend a new OTP.',
    });
  }

  try {
    const verifyUrl = `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/VERIFY/${encodeURIComponent(session.sessionId)}/${encodeURIComponent(code)}`;
    const tfRes = await fetch(verifyUrl);
    const tfJson = await tfRes.json().catch(() => ({}));
    if (tfRes.ok && tfJson.Status === 'Success') {
      return res.status(200).json({ verified: true, provider: '2factor' });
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
}
