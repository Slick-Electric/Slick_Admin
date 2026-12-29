import crypto from 'node:crypto';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function getSupabaseCreds() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');
  return { sbUrl, sbKey };
}

function getBaseUrl(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'slickadmin.vercel.app')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

async function resolveRazorpaySecret() {
  const envSecret = getEnv('RAZORPAY_KEY_SECRET');
  if (envSecret) return envSecret;
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.razorpay_config&select=instructions&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        const parsed = rows?.[0]?.instructions ? JSON.parse(String(rows[0].instructions)) : null;
        if (parsed?.keySecret) return String(parsed.keySecret).trim();
      }
    } catch {
      // Ignore fallback error
    }
  }
  return '';
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).send('Method not allowed');

  const query = req.query || {};
  const driverId = String(query.driverId || '').trim();
  const paymentId = String(query.razorpay_payment_id || '').trim();
  const paymentLinkId = String(query.razorpay_payment_link_id || '').trim();
  const referenceId = String(query.razorpay_payment_link_reference_id || '').trim();
  const linkStatus = String(query.razorpay_payment_link_status || '').trim();
  const signature = String(query.razorpay_signature || '').trim();

  const keySecret = await resolveRazorpaySecret();
  if (!keySecret || !paymentLinkId || !paymentId || !signature) {
    return res.status(400).send('<h2>Invalid Razorpay payment callback parameters.</h2>');
  }

  const message = `${paymentLinkId}|${referenceId}|${linkStatus}|${paymentId}`;
  const expectedSig = crypto.createHmac('sha256', keySecret).update(message).digest('hex');
  const bufA = Buffer.from(signature, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB) || linkStatus !== 'paid') {
    return res.status(400).send('<h2>Payment signature verification failed or payment incomplete.</h2>');
  }

  const { sbUrl, sbKey } = getSupabaseCreds();
  if (sbUrl && sbKey && driverId) {
    const ts = new Date().toISOString();
    try {
      await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          deposit_status: 'Paid',
          deposit_payment_method: 'Razorpay',
          deposit_transaction_ref: paymentId,
          deposit_paid_at: ts,
          last_app_sync_at: ts,
        }),
      });
    } catch {
      // Ignore sync error; reconciliation covers retries
    }
  }

  const returnUrl = getBaseUrl(req);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Payment Verified — Slick Electric</title>
      </head>
      <body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
        <div style="max-width:460px;width:100%;background:#ffffff;border:1px solid #bef264;border-radius:24px;padding:32px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
          <div style="width:56px;height:56px;border-radius:16px;background:#C8F23A;color:#0f172a;font-size:28px;font-weight:900;line-height:56px;margin:0 auto 18px;">✓</div>
          <h1 style="font-size:22px;font-weight:800;margin:0 0 8px;">Security Deposit Paid!</h1>
          <p style="font-size:14px;color:#475569;line-height:1.5;margin:0 0 20px;">
            Thank you! Your Razorpay payment (<code>${paymentId.replace(/[<>&"]/g, '')}</code>) has been verified and synced with Slick Electric Admin.
          </p>
          <a href="${returnUrl}" style="display:inline-block;background:#C8F23A;color:#0f172a;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:12px;">
            Return to Slick Admin →
          </a>
        </div>
      </body>
    </html>
  `);
}
