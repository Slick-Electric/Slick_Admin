import crypto from 'node:crypto';

const STAFF_ACCOUNTS_ROW_ID = 'staff_accounts';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.otp || '').trim();
  const challengeToken = String(req.body?.challengeToken || '').trim();

  if (!email || !code || !challengeToken.includes('.')) {
    return res.status(400).json({ verified: false, error: 'Email, OTP, and challenge token are required.' });
  }

  const [expiresStr, providedSig] = challengeToken.split('.');
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return res.status(400).json({ verified: false, error: 'OTP expired. Please request a new OTP.' });
  }

  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('VITE_SUPABASE_ANON_KEY') || getEnv('SUPABASE_ANON_KEY');
  const otpSecret = getEnv('STAFF_OTP_SECRET') || getEnv('RESEND_API_KEY');
  if (!otpSecret) {
    return res.status(500).json({ verified: false, error: 'OTP secret not configured.' });
  }

  const expectedSig = crypto
    .createHmac('sha256', otpSecret)
    .update(`${email}|${code}|${expiresAt}`)
    .digest('hex');

  const sigBufA = Buffer.from(providedSig || '', 'hex');
  const sigBufB = Buffer.from(expectedSig, 'hex');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return res.status(400).json({ verified: false, error: 'Invalid OTP code.' });
  }

  try {
    const sbRes = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${STAFF_ACCOUNTS_ROW_ID}&select=instructions&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    const rows = sbRes.ok ? await sbRes.json() : [];
    const list = rows?.[0]?.instructions ? JSON.parse(String(rows[0].instructions)) : [];
    const idx = Array.isArray(list)
      ? list.findIndex((s) => String(s.email || '').toLowerCase() === email)
      : -1;

    if (idx === -1 || list[idx].status !== 'Active') {
      return res.status(403).json({
        verified: false,
        error: 'This staff account is no longer active. Contact your Admin.',
      });
    }

    const nowStr = new Date().toISOString();
    list[idx] = { ...list[idx], lastLoginAt: nowStr, updatedAt: nowStr };
    await fetch(`${sbUrl}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: STAFF_ACCOUNTS_ROW_ID,
        fixed_amount_inr: list.length,
        title: 'Slick Staff Accounts',
        upi_id: null,
        instructions: JSON.stringify(list),
        require_before_assignment: false,
        updated_at: nowStr,
      }),
    });

    return res.status(200).json({ verified: true, staff: list[idx] });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err instanceof Error ? err.message : 'Verification failed.' });
  }
}
