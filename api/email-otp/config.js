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
    saved.fromAddress ||
      getEnv('EMAIL_FROM') ||
      'Slick Electric <verification@slickelectric.in>'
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

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    const saved = await readSavedEmailConfig();
    const cfg = resolveEmailConfig(saved);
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
      if (!resendApiKey) {
        return res.status(400).json({ error: 'Resend API Key is required' });
      }
      payloadToSave = { resendApiKey, fromAddress, updatedAt: new Date().toISOString() };
    } else {
      const smtpHost = String(body.smtpHost || '').trim();
      const smtpPort = Number(body.smtpPort || 465);
      const smtpUser = String(body.smtpUser || '').trim();
      const smtpPass = String(body.smtpPass || '').trim();
      if (!smtpHost || !smtpUser || !smtpPass) {
        return res.status(400).json({ error: 'SMTP Host, Username, and Password are required' });
      }
      payloadToSave = {
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
        fromAddress,
        updatedAt: new Date().toISOString(),
      };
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
        return res.status(502).json({
          error: txt || `Failed to save email sender config (${saveRes.status})`,
        });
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
