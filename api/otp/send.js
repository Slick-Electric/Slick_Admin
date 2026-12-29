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
    templateName: String(saved.templateName || getEnv('TWOFACTOR_TEMPLATE') || '').trim(),
  };
}

function signSessionToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = parseBody(req);
  const phone = normalizePhone(body.mobileNumber || '');
  if (phone.length !== 10) {
    return res.status(400).json({ error: 'Valid 10-digit Indian mobile number required' });
  }

  const { apiKey, templateName } = await resolveTwoFactorConfig();
  if (!apiKey) {
    return res.status(400).json({
      error:
        '2Factor.in live API key is not configured. Click "Configure 2Factor" and paste your live key (or set TWOFACTOR_API_KEY in Vercel env vars).',
    });
  }

  try {
    const endpoint = templateName
      ? `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN/${encodeURIComponent(templateName)}`
      : `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${phone}/AUTOGEN`;
    const tfRes = await fetch(endpoint);
    const tfJson = await tfRes.json().catch(() => ({}));
    if (!tfRes.ok || tfJson.Status !== 'Success' || !tfJson.Details) {
      return res.status(502).json({
        error: tfJson.Details || '2Factor SMS gateway rejected the OTP request',
      });
    }

    const secret = getEnv('OTP_SESSION_SECRET') || apiKey;
    const sessionToken = signSessionToken(
      {
        phone,
        sessionId: String(tfJson.Details),
        expiresAt: Date.now() + 10 * 60 * 1000,
      },
      secret
    );

    return res.status(200).json({
      ok: true,
      provider: '2factor',
      sessionToken,
      message: `SMS OTP sent to +91 ${phone}. Ask the driver for the OTP.`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to reach 2Factor SMS API',
    });
  }
}
