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

function getSupabaseCreds() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');
  return { sbUrl, sbKey };
}

async function resolveRazorpayCreds() {
  const envId = getEnv('RAZORPAY_KEY_ID');
  const envSecret = getEnv('RAZORPAY_KEY_SECRET');
  if (envId && envSecret) return { keyId: envId, keySecret: envSecret };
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

async function markDepositPaidInSupabase({ driverId, paymentId, paymentLinkId, amountInr }) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!sbUrl || !sbKey || !driverId) return;
  const ts = new Date().toISOString();
  await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
    method: 'PATCH',
    headers: {
      apikey: sbKey,
      Authorization: `Bearer ${sbKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      deposit_status: 'Paid',
      ...(amountInr !== undefined && amountInr !== null && Number.isFinite(Number(amountInr))
        ? { deposit_amount_inr: Number(amountInr) }
        : {}),
      deposit_payment_method: 'Razorpay',
      deposit_transaction_ref: paymentId || paymentLinkId || '',
      deposit_paid_at: ts,
      last_app_sync_at: ts,
    }),
  });
}

async function findPaidLinkForDriver(authHeader, driverId) {
  const { sbUrl, sbKey } = getSupabaseCreds();
  let drvPhone = '';
  let drvAmount = undefined;
  if (sbUrl && sbKey && driverId) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}&select=id,mobile_number,deposit_amount_inr&limit=1`,
        { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
      );
      if (r.ok) {
        const rows = await r.json();
        if (rows?.[0]) {
          drvPhone = normalizePhone(rows[0].mobile_number);
          drvAmount = rows[0].deposit_amount_inr ? Number(rows[0].deposit_amount_inr) : undefined;
        }
      }
    } catch {
      // Continue matching by driver_id
    }
  }

  const linksRes = await fetch('https://api.razorpay.com/v1/payment_links?count=100', {
    headers: { Authorization: authHeader },
  });
  if (!linksRes.ok) return null;
  const linksJson = await linksRes.json().catch(() => ({}));
  const paidLinks = (Array.isArray(linksJson?.payment_links) ? linksJson.payment_links : []).filter(
    (l) => l && l.status === 'paid' && l.notes?.kind !== 'subscription'
  );

  let matched = paidLinks.find((l) => String(l.notes?.driver_id || '').trim() === driverId);
  if (!matched && drvPhone.length === 10) {
    matched = paidLinks.find((l) => {
      const noteId = String(l.notes?.driver_id || '').trim();
      if (noteId && noteId !== driverId) return false;
      return normalizePhone(l.customer?.contact || '') === drvPhone;
    });
  }
  if (!matched) return null;

  let paymentId = matched.payments?.[0]?.payment_id || '';
  if (!paymentId) {
    try {
      const detailRes = await fetch(
        `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(matched.id)}`,
        { headers: { Authorization: authHeader } }
      );
      if (detailRes.ok) {
        const detailJson = await detailRes.json().catch(() => ({}));
        paymentId = detailJson?.payments?.[0]?.payment_id || '';
      }
    } catch {
      // Fallback to link id
    }
  }
  const amountInr = Number(matched.amount || 0) / 100 || drvAmount;
  return { paymentLinkId: String(matched.id), paymentId: paymentId || String(matched.id), amountInr };
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = parseBody(req);
  const driverId = String(body.driverId || '').trim();
  const requestedLinkId = String(body.paymentLinkId || '').trim();

  const { keyId, keySecret } = await resolveRazorpayCreds();
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay live keys are not configured.' });
  }

  try {
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    let latestStatus = 'created';

    if (requestedLinkId) {
      const rzpRes = await fetch(
        `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(requestedLinkId)}`,
        { headers: { Authorization: authHeader } }
      );
      const rzpJson = await rzpRes.json().catch(() => ({}));
      if (rzpRes.ok) {
        const noteKind = String(rzpJson?.notes?.kind || '');
        const linkOwnerId = String(rzpJson?.notes?.driver_id || '').trim();
        const matchesDriver = !driverId || !linkOwnerId || linkOwnerId === driverId;
        if (noteKind !== 'subscription' && matchesDriver) {
          latestStatus = String(rzpJson.status || 'created');
          if (latestStatus === 'paid') {
            const paymentId = rzpJson.payments?.[0]?.payment_id || requestedLinkId;
            const paidInr = Number(rzpJson.amount || 0) / 100 || undefined;
            await markDepositPaidInSupabase({
              driverId: linkOwnerId || driverId,
              paymentId,
              paymentLinkId: requestedLinkId,
              amountInr: paidInr,
            });
            return res.status(200).json({
              paid: true,
              status: 'paid',
              paymentId,
              paymentLinkId: requestedLinkId,
            });
          }
        }
      }
    }

    if (driverId) {
      const found = await findPaidLinkForDriver(authHeader, driverId);
      if (found) {
        await markDepositPaidInSupabase({
          driverId,
          paymentId: found.paymentId,
          paymentLinkId: found.paymentLinkId,
          amountInr: found.amountInr,
        });
        return res.status(200).json({
          paid: true,
          status: 'paid',
          paymentId: found.paymentId,
          paymentLinkId: found.paymentLinkId,
        });
      }
    }

    return res.status(200).json({ paid: false, status: latestStatus });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to sync Razorpay payment status',
    });
  }
}
