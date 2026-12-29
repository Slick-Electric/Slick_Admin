const OTP_CONFIG_ROW_ID = 'otp_config';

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

async function readSavedOtpConfig() {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey) return {};
  try {
    const r = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${OTP_CONFIG_ROW_ID}&select=instructions&limit=1`,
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

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    const saved = await readSavedOtpConfig();
    const apiKey = String(saved.apiKey || getEnv('TWOFACTOR_API_KEY') || '').trim();
    const templateName = String(saved.templateName || getEnv('TWOFACTOR_TEMPLATE') || '').trim();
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
    if (!apiKey) {
      return res.status(400).json({ error: '2Factor API Key is required' });
    }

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
        return res.status(502).json({
          error: txt || `Failed to save 2Factor config (${saveRes.status})`,
        });
      }
      return res.status(200).json({
        ok: true,
        configured: true,
        provider: '2factor',
        templateName,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save 2Factor configuration',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
