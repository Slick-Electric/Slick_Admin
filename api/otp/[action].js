import crypto from 'node:crypto';

const OTP_CONFIG_ROW_ID = 'otp_config';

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

async function resolveTwoFactorConfig() {
  const { sbUrl, sbKey } = getSupabaseCreds();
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

function verifySessionToken(token, secret) {
  const raw = String(token || '').trim();
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;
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

async function handleConfig(req, res) {
  if (req.method === 'GET') {
    const { apiKey, templateName } = await resolveTwoFactorConfig();
    return res.status(200).json({
      configured: Boolean(apiKey),
      provider: apiKey ? '2factor' : 'unconfigured',
      templateName,
    });
  }
  if (req.method === 'POST') {
    const body = parseBody(req);
    const apiKey = String(body.apiKey || '').trim();
    const templateName = String(body.templateName || '').trim();
    if (!apiKey) return res.status(400).json({ error: '2Factor API Key is required' });

    const { sbUrl, sbKey } = getSupabaseCreds();
    if (!sbUrl || !sbKey) {
      return res.status(500).json({
        error:
          'Supabase environment variables are missing on Vercel. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or TWOFACTOR_API_KEY) in Vercel Project Settings.',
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
          id: OTP_CONFIG_ROW_ID,
          fixed_amount_inr: 0,
          title: 'Slick 2Factor OTP Config',
          upi_id: null,
          instructions: JSON.stringify({ apiKey, templateName }),
          require_before_assignment: false,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!saveRes.ok) {
        const txt = await saveRes.text().catch(() => '');
        return res.status(502).json({ error: txt || `Failed to save 2Factor config (${saveRes.status})` });
      }
      return res.status(200).json({ ok: true, configured: true, provider: '2factor', templateName });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save 2Factor configuration',
      });
    }
  }
  return res.status(405).json({ error: 'Method not allowed' });
}

async function handleSend(req, res) {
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
      { phone, sessionId: String(tfJson.Details), expiresAt: Date.now() + 10 * 60 * 1000 },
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

async function handleVerify(req, res) {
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
    return res.status(400).json({ verified: false, error: '2Factor.in live API key is not configured.' });
  }
  const secret = getEnv('OTP_SESSION_SECRET') || apiKey;
  const session = verifySessionToken(sessionToken, secret);
  if (!session || session.phone !== phone || !session.sessionId) {
    return res.status(400).json({ verified: false, error: 'Please send an OTP to the driver first.' });
  }
  if (!Number.isFinite(Number(session.expiresAt)) || Date.now() > Number(session.expiresAt)) {
    return res.status(400).json({ verified: false, error: 'OTP expired. Please resend a new OTP.' });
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

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const action = getAction(req);
  if (action === 'config') return handleConfig(req, res);
  if (action === 'send') return handleSend(req, res);
  if (action === 'verify') return handleVerify(req, res);
  return res.status(404).json({ error: `Unknown OTP endpoint: ${action}` });
}
