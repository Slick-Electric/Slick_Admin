function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function resolveRazorpayCreds() {
  let keyId = getEnv('RAZORPAY_KEY_ID');
  let keySecret = getEnv('RAZORPAY_KEY_SECRET');
  if (keyId && keySecret) return { keyId, keySecret };

  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.razorpay_config&select=instructions&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        const parsed = rows?.[0]?.instructions ? JSON.parse(String(rows[0].instructions)) : null;
        if (parsed?.keyId && parsed?.keySecret) {
          return { keyId: String(parsed.keyId).trim(), keySecret: String(parsed.keySecret).trim() };
        }
      }
    } catch {
      // Ignore fallback error
    }
  }
  return { keyId: '', keySecret: '' };
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { keyId, keySecret } = await resolveRazorpayCreds();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay credentials not configured.' });
  }

  try {
    const fromParam = req.query?.from ? Number(req.query.from) : Math.floor(new Date('2026-12-01T00:00:00Z').getTime() / 1000);
    const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const rzpRes = await fetch(
      `https://api.razorpay.com/v1/payments?count=100&from=${Number.isFinite(fromParam) ? fromParam : 0}`,
      { headers: { Authorization: auth } }
    );
    const json = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(502).json({ error: json?.error?.description || 'Razorpay API failed.' });
    }
    const items = (json.items || []).map((p) => ({
      id: String(p.id || ''),
      orderId: p.order_id ? String(p.order_id) : undefined,
      status: String(p.status || ''),
      amountInr: Number(p.amount || 0) / 100,
      refundedInr: Number(p.amount_refunded || 0) / 100,
      method: p.method ? String(p.method) : undefined,
      contact: p.contact ? String(p.contact) : undefined,
      email: p.email ? String(p.email) : undefined,
      description: p.description ? String(p.description) : undefined,
      notes: p.notes && typeof p.notes === 'object' ? p.notes : {},
      errorDescription: p.error_description ? String(p.error_description) : undefined,
      createdAtIso: p.created_at ? new Date(Number(p.created_at) * 1000).toISOString() : new Date().toISOString(),
    }));
    return res.status(200).json({ ok: true, items, mode: keyId.startsWith('rzp_live') ? 'live' : 'test' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch Razorpay history.' });
  }
}
