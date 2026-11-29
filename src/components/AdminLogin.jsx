import React, { useState } from 'react';
import {
  Lock,
  Mail,
  KeyRound,
  AlertTriangle,
  ShieldCheck,
  Phone,
  MessageSquare,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { formatPhone, normalizePhone } from '../lib/clinicAlgorithms';

export default function AdminLogin({ store, onSuccess, title = 'Admin Sign In' }) {
  const [method, setMethod] = useState('email'); // 'email' | 'whatsapp' | 'sms'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [phone, setPhone] = useState('');
  const [smsStep, setSmsStep] = useState('phone'); // 'phone' | 'code'
  const [code, setCode] = useState('');
  const [info, setInfo] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isPhoneMethod = method === 'sms' || method === 'whatsapp';
  const channelLabel = method === 'whatsapp' ? 'WhatsApp' : 'SMS';

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await store.signInAdmin(email.trim(), password);
      onSuccess(session);
    } catch (err) {
      setError(err.message || 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendSms = async (e) => {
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
      await store.sendSmsOtp(phone.trim(), method);
      setSmsStep('code');
      setInfo(`Sent a 6-digit ${channelLabel} code to ${formatPhone(digits)}.`);
    } catch (err) {
      setError(err.message || `Could not send ${channelLabel} code.`);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySms = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await store.signInAdminWithSms(phone.trim(), code.trim());
      onSuccess(session);
    } catch (err) {
      setError(err.message || 'Invalid code or unauthorized admin account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl space-y-5">
        <div className="text-center space-y-1.5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-white">{title}</h1>
          <p className="text-xs text-slate-400">
            Sign in with your linked admin phone number (SMS) or email &amp; password.
          </p>
        </div>

        {/* Auth Method Switcher */}
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => {
              setMethod('email');
              setError('');
              setInfo('');
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              method === 'email'
                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Email
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod('whatsapp');
              setSmsStep('phone');
              setError('');
              setInfo('');
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              method === 'whatsapp'
                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            WhatsApp
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod('sms');
              setSmsStep('phone');
              setError('');
              setInfo('');
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              method === 'sms'
                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            SMS
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && isPhoneMethod && (
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-cyan-200">
            {info}
          </div>
        )}

        {isPhoneMethod ? (
          smsStep === 'phone' ? (
            <form onSubmit={handleSendSms} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Admin Phone Number</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(555) 123-4567"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
              >
                {loading ? `Sending ${channelLabel}...` : `Send ${channelLabel} Code`}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySms} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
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
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-center text-lg tracking-[0.35em] font-mono text-white placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Verifying...' : 'Verify & Open Admin Dashboard'}
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setSmsStep('phone');
                    setCode('');
                    setError('');
                    setInfo('');
                  }}
                  className="text-slate-400 hover:text-slate-200"
                >
                  Change phone
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendSms}
                  className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                >
                  <RotateCcw className="w-3 h-3" />
                  Resend code
                </button>
              </div>
            </form>
          )
        ) : (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Admin Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Password</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Signing In...' : 'Sign In to Admin Dashboard'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
