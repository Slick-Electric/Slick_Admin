import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const EMAIL_CONFIG_ROW_ID = 'email_otp_config';

function getEnv(name) {
  return String(process.env[name] || '').trim();
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

async function resolveEmailConfig() {
  const sbUrl = (getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL')).replace(/\/+$/, '');
  const sbKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_ANON_KEY');

  let saved = {};
  if (sbUrl && sbKey) {
    try {
      const r = await fetch(
        `${sbUrl}/rest/v1/deposit_settings?id=eq.${EMAIL_CONFIG_ROW_ID}&select=instructions&limit=1`,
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
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }

  const cfg = await resolveEmailConfig();
  if (cfg.provider === 'unconfigured') {
    return res.status(400).json({
      error:
        'Custom domain email sender (e.g. verification@slickelectric.in) is not configured yet. Click "Configure Email Sender" to add SMTP or Resend credentials.',
    });
  }

  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const otpSecret =
    getEnv('EMAIL_OTP_SECRET') ||
    getEnv('STAFF_OTP_SECRET') ||
    cfg.resendApiKey ||
    cfg.smtpPass;
  const sig = crypto
    .createHmac('sha256', otpSecret)
    .update(`${email}|${code}|${expiresAt}`)
    .digest('hex');
  const challengeToken = `${expiresAt}.${sig}`;

  const subject = 'Slick Electric — Driver Email Verification OTP';
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;">
      <div style="display:inline-block;background:#C8F23A;color:#0f172a;font-weight:800;padding:6px 12px;border-radius:8px;font-size:13px;">SLICK ELECTRIC</div>
      <div style="height:2px;background:#C8F23A;margin:16px 0 20px;border-radius:2px;"></div>
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px;font-weight:800;">Verify Your Email Address</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 18px;">
        Welcome to <strong>Slick Electric</strong>. Share this 6-digit verification code with your onboarding coordinator or enter it in the driver registration form:
      </p>
      <div style="margin:20px 0;padding:18px;background:#0f172a;border-radius:14px;text-align:center;font-size:30px;font-weight:800;letter-spacing:8px;color:#C8F23A;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:18px 0 0;">
        This OTP expires in 10 minutes. If you did not request driver onboarding with Slick Electric, please ignore this email.<br/>
        Sent from ${cfg.fromAddress.replace(/[<>]/g, '')}
      </p>
    </div>
  `;

  try {
    if (cfg.provider === 'resend') {
      const rRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [email],
          subject,
          html,
        }),
      });
      const rJson = await rRes.json().catch(() => ({}));
      if (!rRes.ok) {
        return res.status(502).json({
          error: rJson.message || 'Resend rejected the verification email request',
        });
      }
    } else {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      await transporter.sendMail({
        from: cfg.fromAddress,
        to: email,
        subject,
        html,
      });
    }

    return res.status(200).json({
      ok: true,
      provider: cfg.provider,
      fromAddress: cfg.fromAddress,
      challengeToken,
      message: `Verification OTP sent to ${email} from ${cfg.fromAddress}`,
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send verification email',
    });
  }
}
