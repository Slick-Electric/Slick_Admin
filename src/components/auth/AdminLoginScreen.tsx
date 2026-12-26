import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';

export const ADMIN_AUTH_STORAGE_KEY = 'slick_admin_passcode_auth_v1';

// SHA-256 digest of the numeric 8-digit admin passcode (digits only, without hyphen)
const PASSCODE_SHA256_HEX =
  '445c9493472c6fc04b19236d8f8a8156b992b988c3e66b45ddb2e3cb9817107d';

function formatPasscodeDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length > 4) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return digits;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface AdminLoginScreenProps {
  onAuthenticated: () => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({
  onAuthenticated,
}) => {
  const [digits, setDigits] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const formatted = formatPasscodeDigits(digits);

  const handleChange = (value: string) => {
    const clean = value.replace(/\D/g, '').slice(0, 8);
    setDigits(clean);
    if (error) setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (digits.length !== 8) {
      setError('Enter the 8-digit numeric passcode.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const digest = await sha256Hex(digits);
      if (digest === PASSCODE_SHA256_HEX) {
        localStorage.setItem(ADMIN_AUTH_STORAGE_KEY, '1');
        onAuthenticated();
      } else {
        setError('Invalid passcode. Please try again.');
        setDigits('');
      }
    } catch {
      setError('Passcode verification requires localhost or HTTPS.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] flex items-center justify-center p-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-7 shadow-sm space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#C8F23A] flex items-center justify-center shadow-xs">
            <ShieldCheck className="w-7 h-7 text-slate-950" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-950 tracking-tight">
              Slick Admin
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Enter your numeric passcode to unlock the dashboard.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="admin-passcode"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Passcode
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-passcode"
                type={showPasscode ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={formatted}
                onChange={(e) => handleChange(e.target.value)}
                placeholder="0000-0000"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-3 text-center font-mono text-lg font-bold tracking-[0.18em] text-slate-950 placeholder:text-slate-300 focus:border-slate-950 focus:bg-white focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((p) => !p)}
                aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPasscode ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 text-center">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={checking || digits.length < 8}
            className="w-full rounded-xl bg-[#C8F23A] hover:bg-[#bef024] disabled:opacity-50 py-3 text-sm font-extrabold text-slate-950 transition-colors"
          >
            {checking ? 'Verifying...' : 'Unlock Admin Panel'}
          </button>
        </form>
      </div>
    </div>
  );
};
