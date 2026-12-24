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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('VITE_SUPABASE_ANON_KEY') || getEnv('SUPABASE_ANON_KEY');
  const resendKey = getEnv('RESEND_API_KEY');
  const fromAddress = getEnv('EMAIL_FROM') || 'Slick Electric <verification@slickelectric.in>';
  const otpSecret = getEnv('STAFF_OTP_SECRET') || resendKey;

  if (!sbUrl || !sbKey) {
    return res.status(500).json({ error: 'Supabase env vars are not configured on the server.' });
  }
  if (!resendKey) {
    return res.status(500).json({ error: 'RESEND_API_KEY is not configured on the server.' });
  }

  try {
    const sbRes = await fetch(
      `${sbUrl}/rest/v1/deposit_settings?id=eq.${STAFF_ACCOUNTS_ROW_ID}&select=instructions&limit=1`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    const rows = sbRes.ok ? await sbRes.json() : [];
    const list = rows?.[0]?.instructions ? JSON.parse(String(rows[0].instructions)) : [];
    const staff = Array.isArray(list)
      ? list.find((s) => String(s.email || '').toLowerCase() === email)
      : null;

    if (!staff) {
      return res.status(403).json({
        error: 'This email is not registered as a Slick Staff account. Ask your Admin to add you in Slick Admin → Staff Accounts.',
      });
    }
    if (staff.status !== 'Active') {
      return res.status(403).json({
        error: 'This staff account is inactive. Contact your Admin to re-enable access.',
      });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = Date.now() + 10 * 60 * 1000;
    const sig = crypto
      .createHmac('sha256', otpSecret)
      .update(`${email}|${code}|${expiresAt}`)
      .digest('hex');
    const challengeToken = `${expiresAt}.${sig}`;

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
        <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK STAFF</div>
        <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
        <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px;font-weight:800;">Slick Staff Login Code</h2>
        <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 18px;">
          Hi <strong>${staff.name}</strong>, use this 6-digit OTP to sign in to the <strong>Slick Staff</strong> app (${staff.role}):
        </p>
        <div style="margin:20px 0;padding:18px;background:#0f172a;border-radius:14px;text-align:center;font-size:30px;font-weight:800;letter-spacing:8px;color:#C8F23A;">
          ${code}
        </div>
        <p style="color:#64748b;font-size:12px;line-height:1.5;margin:18px 0 0;">
          This OTP expires in 10 minutes. Do not share this code with anyone.<br/>
          Sent from ${fromAddress.replace(/[<>]/g, '')}
        </p>
      </div>
    `;

    const rRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [email],
        subject: 'Slick Staff — Your Login OTP',
        html,
      }),
    });
    const rJson = await rRes.json();
    if (!rRes.ok) {
      return res.status(502).json({ error: rJson.message || 'Resend rejected the login OTP email.' });
    }

    return res.status(200).json({
      ok: true,
      challengeToken,
      message: `Login OTP sent to ${email}`,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send OTP.' });
  }
}
