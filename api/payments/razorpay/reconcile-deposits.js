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

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { keyId, keySecret } = await resolveRazorpayCreds();
  const { sbUrl, sbKey } = getSupabaseCreds();
  if (!keyId || !keySecret || !sbUrl || !sbKey) {
    return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
  }

  try {
    const sbRes = await fetch(
      `${sbUrl}/rest/v1/drivers?deposit_status=neq.Paid&deposit_status=neq.Skipped&select=id,mobile_number,deposit_amount_inr`,
      { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }
    );
    if (!sbRes.ok) {
      return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
    }
    const pendingRows = await sbRes.json();
    if (!Array.isArray(pendingRows) || pendingRows.length === 0) {
      return res.status(200).json({ ok: true, syncedCount: 0, updatedDriverIds: [] });
    }

    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const linksRes = await fetch('https://api.razorpay.com/v1/payment_links?count=100', {
      headers: { Authorization: authHeader },
    });
    if (!linksRes.ok) {
      return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
    }
    const linksJson = await linksRes.json().catch(() => ({}));
    const paidDepositLinks = (
      Array.isArray(linksJson?.payment_links) ? linksJson.payment_links : []
    ).filter((l) => l && l.status === 'paid' && l.notes?.kind !== 'subscription');

    if (paidDepositLinks.length === 0) {
      return res.status(200).json({ ok: true, syncedCount: 0, updatedDriverIds: [] });
    }

    const updatedDriverIds = [];
    const ts = new Date().toISOString();

    for (const row of pendingRows) {
      const driverId = String(row.id || '').trim();
      if (!driverId) continue;
      const drvPhone = normalizePhone(row.mobile_number);

      let matchedLink = paidDepositLinks.find(
        (l) => String(l.notes?.driver_id || '').trim() === driverId
      );
      if (!matchedLink && drvPhone.length === 10) {
        matchedLink = paidDepositLinks.find((l) => {
          const noteId = String(l.notes?.driver_id || '').trim();
          if (noteId && noteId !== driverId) return false;
          return normalizePhone(l.customer?.contact || '') === drvPhone;
        });
      }
      if (!matchedLink) continue;

      let paymentId = matchedLink.payments?.[0]?.payment_id || '';
      if (!paymentId) {
        try {
          const detailRes = await fetch(
            `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(matchedLink.id)}`,
            { headers: { Authorization: authHeader } }
          );
          if (detailRes.ok) {
            const detailJson = await detailRes.json().catch(() => ({}));
            paymentId = detailJson?.payments?.[0]?.payment_id || '';
          }
        } catch {
          // Fallback to payment_link_id
        }
      }

      const paidInr = Number(matchedLink.amount || 0) / 100 || (row.deposit_amount_inr ? Number(row.deposit_amount_inr) : undefined);
      await fetch(`${sbUrl}/rest/v1/drivers?id=eq.${encodeURIComponent(driverId)}`, {
        method: 'PATCH',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          deposit_status: 'Paid',
          ...(paidInr !== undefined && Number.isFinite(paidInr) ? { deposit_amount_inr: paidInr } : {}),
          deposit_payment_method: 'Razorpay',
          deposit_transaction_ref: paymentId || String(matchedLink.id),
          deposit_paid_at: ts,
          last_app_sync_at: ts,
        }),
      });
      updatedDriverIds.push(driverId);
    }

    return res.status(200).json({
      ok: true,
      syncedCount: updatedDriverIds.length,
      updatedDriverIds,
    });
  } catch {
    return res.status(200).json({ ok: false, syncedCount: 0, updatedDriverIds: [] });
  }
}
