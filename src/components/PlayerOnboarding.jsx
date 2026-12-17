import React, { useState } from 'react';
import {
  User,
  Sparkles,
  HelpCircle,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';

export default function PlayerOnboarding({
  store,
  initialPlayer = null,
  onComplete,
}) {
  const existingName = (initialPlayer?.name || '').trim();
  const [name, setName] = useState(existingName);
  const [heardAbout, setHeardAbout] = useState(initialPlayer?.heard_about_clinic || '');
  const [selfSkill, setSelfSkill] = useState(initialPlayer?.self_reported_skill || '');
  const [showHeardAboutHelp, setShowHeardAboutHelp] = useState(false);
  const [showSelfSkillHelp, setShowSelfSkillHelp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const needsName = existingName.length < 2;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmedName = name.trim();
    if (needsName && trimmedName.length < 2) {
      setError('Please enter your full name (first and last name).');
      return;
    }

    setSaving(true);
    try {
      const res = await store.updateMyOnboardingInfo({
        name: trimmedName.length >= 2 ? trimmedName : null,
        heardAbout,
        selfSkill,
        markComplete: true,
      });
      if (!res?.ok) {
        setError(res?.error || 'Could not save your details.');
        return;
      }
      if (onComplete) {
        onComplete({
          name: res.name || trimmedName || existingName,
          heard_about_clinic: res.heard_about_clinic || null,
          self_reported_skill: res.self_reported_skill || null,
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to save your details.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = async () => {
    if (needsName) return;
    setError('');
    setSaving(true);
    try {
      await store.updateMyOnboardingInfo({
        name: null,
        heardAbout,
        selfSkill,
        markComplete: true,
      });
      if (onComplete) {
        onComplete({
          name: existingName,
          heard_about_clinic: initialPlayer?.heard_about_clinic || null,
          self_reported_skill: initialPlayer?.self_reported_skill || null,
        });
      }
    } catch (err) {
      setError(err.message || 'Could not continue.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl space-y-5">
        <div className="text-center space-y-1.5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Sparkles className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-white">Welcome to CCUC Volleyball!</h1>
          <p className="text-xs text-slate-400">
            Tell us a little about yourself to finish setting up your player profile. You can
            always update these later in your Profile.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Full Name */}
          <div>
            <label
              htmlFor="onboarding-full-name"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Full Name{' '}
              {needsName ? (
                <span className="text-rose-400">*</span>
              ) : (
                <span className="text-slate-500 font-normal">(optional to update)</span>
              )}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="onboarding-full-name"
                type="text"
                required={needsName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* How did you hear about clinic? */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <label
                htmlFor="onboarding-heard-about"
                className="text-xs font-medium text-slate-300"
              >
                How did you hear about clinic?{' '}
                <span className="text-slate-500 font-normal">(optional)</span>
              </label>
              <button
                type="button"
                onClick={() => setShowHeardAboutHelp((v) => !v)}
                aria-expanded={showHeardAboutHelp}
                aria-label="Help for how did you hear about clinic"
                title="Helps the organizers out. If someone invited you we can try to get you on the same teams."
                className={`inline-flex items-center justify-center rounded-full p-0.5 transition ${
                  showHeardAboutHelp
                    ? 'text-cyan-300 bg-cyan-500/15'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            </div>
            {showHeardAboutHelp && (
              <p className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200/90 leading-relaxed">
                Helps the organizers out. If someone invited you we can try to get you on the same
                teams.
              </p>
            )}
            <input
              id="onboarding-heard-about"
              type="text"
              maxLength={200}
              value={heardAbout}
              onChange={(e) => setHeardAbout(e.target.value)}
              placeholder="e.g. Friend (name), Instagram, church..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Volleyball skill level */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <label
                htmlFor="onboarding-self-skill"
                className="text-xs font-medium text-slate-300"
              >
                What is your volleyball skill level?{' '}
                <span className="text-slate-500 font-normal">(optional)</span>
              </label>
              <button
                type="button"
                onClick={() => setShowSelfSkillHelp((v) => !v)}
                aria-expanded={showSelfSkillHelp}
                aria-label="Help for volleyball skill level"
                title="e.g. beginner, high school experience, C/B/BB. Helps us balance teams if we don't already know you!"
                className={`inline-flex items-center justify-center rounded-full p-0.5 transition ${
                  showSelfSkillHelp
                    ? 'text-cyan-300 bg-cyan-500/15'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            </div>
            {showSelfSkillHelp && (
              <p className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200/90 leading-relaxed">
                e.g. beginner, high school experience, C/B/BB. Helps us balance teams if we
                don&apos;t already know you!
              </p>
            )}
            <input
              id="onboarding-self-skill"
              type="text"
              maxLength={200}
              value={selfSkill}
              onChange={(e) => setSelfSkill(e.target.value)}
              placeholder="e.g. Beginner, HS experience, C/B/BB..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="pt-1 space-y-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
            >
              <span>{saving ? 'Saving...' : 'Save & Continue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {!needsName && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSkip}
                className="w-full text-center text-xs text-slate-400 hover:text-slate-200 py-1.5 transition"
              >
                Skip for now
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
