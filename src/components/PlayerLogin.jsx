import React, { useState } from 'react';
import {
  Phone,
  MessageSquare,
  MessageCircle,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { formatPhone, normalizePhone } from '../lib/clinicAlgorithms';

export default function PlayerLogin({ store, onSuccess }) {
  const [step, setStep] = useState('phone'); // 'phone' | 'code'
  const [channel, setChannel] = useState('whatsapp'); // 'whatsapp' | 'sms'
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const channelLabel = channel === 'whatsapp' ? 'WhatsApp' : 'SMS';

  const handleSendCode = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const digits = normalizePhone(phone);
    if (digits.length < 10) {
      setError('Please enter a valid 10-digit phone number.');
      return;
    }

    setLoading(true);
    try {
      const res = await store.sendSmsOtp(phone.trim(), channel);
      setStep('code');
      setInfo(
        res.demoCode
          ? `Demo Mode: enter code ${res.demoCode} to sign in.`
          : `We sent a 6-digit verification code via ${channelLabel} to ${formatPhone(digits)}.`
      );
    } catch (err) {
      setError(err.message || `Could not send ${channelLabel} verification code.`);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setError('');

    const cleanCode = code.replace(/\s+/g, '');
    if (cleanCode.length < 4) {
      setError(`Please enter the verification code from your ${channelLabel}.`);
      return;
    }

    setLoading(true);
    try {
      const session = await store.verifySmsOtp(phone.trim(), cleanCode);
      onSuccess(session);
    } catch (err) {
      setError(err.message || 'Invalid or expired verification code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl space-y-5">
        <div className="text-center space-y-1.5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            {channel === 'whatsapp' ? (
              <MessageCircle className="w-6 h-6" />
            ) : (
              <MessageSquare className="w-6 h-6" />
            )}
          </div>
          <h1 className="text-xl font-bold text-white">Player Login</h1>
          <p className="text-xs text-slate-400">
            Sign in with your phone number via SMS or WhatsApp — no password required.
          </p>
        </div>

        {/* Channel Switcher (WhatsApp / SMS) */}
        {step === 'phone' && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => {
                setChannel('whatsapp');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg min-h-[40px] sm:min-h-0 py-2 sm:py-1.5 text-xs font-semibold active:scale-[0.98] transition ${
                channel === 'whatsapp'
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </button>
            <button
              type="button"
              onClick={() => {
                setChannel('sms');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg min-h-[40px] sm:min-h-0 py-2 sm:py-1.5 text-xs font-semibold active:scale-[0.98] transition ${
                channel === 'sms'
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              SMS
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            {info}
          </div>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleSendCode} className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Phone Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(555) 123-4567"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
            >
              {loading ? `Sending ${channelLabel}...` : `Send ${channelLabel} Code`}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyCode} className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                6-Digit {channelLabel} Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-center text-lg tracking-[0.35em] font-mono text-white placeholder-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setStep('phone');
                  setCode('');
                  setError('');
                  setInfo('');
                }}
                className="text-slate-400 hover:text-slate-200 transition"
              >
                Change phone / method
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={handleSendCode}
                className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 disabled:opacity-50 transition"
              >
                <RotateCcw className="w-3 h-3" />
                Resend code
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
