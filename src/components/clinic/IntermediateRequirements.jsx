import React from 'react';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Info,
  Shield,
  Target,
  User,
  Users,
} from 'lucide-react';

const GENERAL_REQUIREMENTS = [
  'Can pass a free ball to a target',
  'Given a perfect pass, can set to each pin',
  'Consistency on serve receive (good passes on easy serves)',
  'Can choose what zone to serve at (1-6-5)',
  'Serves are enough to apply pressure to passers (not free balls)',
  'Knows 5-1 rotations, at least for your main position',
  'Can do a controlled down ball',
  'Is able to keep balls in play in uncontrolled situations',
  'Does not downgrade the quality of a play (good passes and sets should consistently turn into good sets and hits), and can often improve the quality of a play (bad passes and sets turn into ok sets or hits, or ok passes and sets turn into great sets or hits).',
];

const POSITION_REQUIREMENTS = [
  {
    title: 'Hitters',
    accent: 'border-emerald-500/30 bg-emerald-500/5',
    badge: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
    items: [
      'Know how to block, transition, and approach',
      'Can hit the ball in consistently',
      'Can attack from the back row',
    ],
  },
  {
    title: 'Setters',
    accent: 'border-cyan-500/30 bg-cyan-500/5',
    badge: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300',
    items: [
      'Knows how to set different tempos for each position',
      'Probably should know rotations for all positions',
      'Can block when front row',
    ],
  },
  {
    title: 'Liberos',
    accent: 'border-violet-500/30 bg-violet-500/5',
    badge: 'bg-violet-500/15 border-violet-500/30 text-violet-300',
    items: [
      'Higher standards for serve receive and defense, always perfect pass easy serves for example',
      'Cover all hits',
    ],
  },
];

const RELAXED_BB_REQUIREMENTS = [
  'I am capable of playing more than one position.',
  'I have a thorough understanding of different types of sets to each hitter.',
  'I am proficient at blocking, setting, passing, and hitting.',
  'Knows the footwork of and how to approach hitting effectively.',
];

export default function IntermediateRequirements({ playerSession, onNavigate, routeHref }) {
  const handleLinkClick = (target) => (e) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl border border-violet-500/30 bg-slate-900/80 p-6 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/15 border border-violet-500/30 px-3 py-1 text-xs font-semibold text-violet-300">
            <Award className="w-3.5 h-3.5" />
            CCUC Clinic
          </div>

          {playerSession && (
            <a
              href={routeHref ? routeHref('profile') : '../profile/'}
              onClick={handleLinkClick('profile')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
            >
              <User className="w-3.5 h-3.5" />
              Back to My Profile
            </a>
          )}
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold text-white">
          Intermediate Clinic Requirements
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          These are what I hope everyone attending intermediate clinic can do consistently for
          the sake of running drills. If you are not demonstrating a skill consistently during a
          drill I will ask you to sit out. If you are not consistent in these across the board
          you should stick with beginner.
        </p>
      </div>

      {/* General Requirements */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Target className="w-5 h-5 text-emerald-400" />
          General Requirements
        </h2>

        <ul className="space-y-2.5">
          {GENERAL_REQUIREMENTS.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-200 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Position-Specific Requirements */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Users className="w-5 h-5 text-cyan-400" />
          Position-Specific Requirements
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {POSITION_REQUIREMENTS.map((group) => (
            <div
              key={group.title}
              className={`rounded-xl border p-4 space-y-3 ${group.accent}`}
            >
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${group.badge}`}
              >
                <Shield className="w-3 h-3" />
                {group.title}
              </span>
              <ul className="space-y-2 text-xs sm:text-sm text-slate-200">
                {group.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Additional Notes */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Info className="w-5 h-5 text-amber-400" />
          Additional Notes
        </h2>

        <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
          <p>There are plenty of lists online detailing BB requirements. Here are a few:</p>
          <ul className="space-y-1.5">
            <li>
              <a
                href="https://grabagame.com/volleyball-skill-levels/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
              >
                Grab A Game — Volleyball Skill Levels
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </li>
            <li>
              <a
                href="https://www.xososports.com/page/volleyball-skill-level"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
              >
                Xoso Sports — Volleyball Skill Level
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </li>
          </ul>

          <div className="pt-2 space-y-2">
            <p className="text-slate-200 font-medium">
              There are quite a few requirements that I am relaxing for our &lsquo;intermediate&rsquo;
              level:
            </p>
            <ul className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs sm:text-sm text-slate-300">
              {RELAXED_BB_REQUIREMENTS.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber-400/80 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-xs sm:text-sm text-slate-400 italic">
            Just so people are aware that there is quite some distance from our version of
            intermediate and actual BB.
          </p>
        </div>
      </div>
    </div>
  );
}
