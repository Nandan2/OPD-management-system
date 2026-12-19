import { Activity, HeartPulse, ShieldCheck, Sparkles } from 'lucide-react';
import { LEVEL_THEMES, tagInk } from '../lib/format';

const TAG_LEVELS = ['1', '2', '3', '4', '5'];

export function MedicalIllustration() {
  return (
    <div className="relative w-full max-w-[560px] select-none">
      <div className="relative flex items-center gap-4 sm:gap-6">
        <div className="relative min-w-0 flex-1">
          <svg viewBox="0 0 520 200" className="h-auto w-full" fill="none" aria-hidden="true">
            <path d="M4 118h84" stroke="rgba(148,163,184,0.28)" strokeWidth="1" />
            <path
              d="M88 118h44l16-34 28 88 24-74 16 30h30l18-54 30 96 22-52h42l14-22 18 48 16-26h124"
              stroke="#2dd4bf"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="1400"
              className="motion-safe:animate-ecg-draw"
            />
            <circle cx="318" cy="118" r="3.5" fill="#0f172a" stroke="#2dd4bf" strokeWidth="1.5" />
          </svg>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-white/55">
            <span className="inline-flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-teal-300" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-medium text-white/70">Live vitals</span>
              <span className="tabular text-white">SpO₂ 98%</span>
              <span className="border-l border-white/15 pl-2 text-teal-300">stable</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-medium text-white/70">Safety layer</span>
              <span className="text-white">Rules active</span>
            </span>
          </div>
        </div>

        <div className="relative shrink-0">
          <div className="border-l border-dashed border-white/20 pl-4 sm:pl-6">
            <div className="flex flex-col gap-1.5" aria-hidden="true">
              {TAG_LEVELS.map((level) => {
                const theme = LEVEL_THEMES[level];
                return (
                  <span
                    key={level}
                    className="tag-notch relative flex h-[38px] w-[56px] items-center justify-center overflow-hidden font-display text-lg font-bold leading-none"
                    style={{ backgroundColor: theme.hex, color: tagInk(level) }}
                  >
                    <span className="absolute left-1/2 top-[5px] h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-navy-950" />
                    <span className="mt-2">{level}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-medium text-white/55">
        <span className="inline-flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.75} aria-hidden="true" /> Human-in-the-loop
        </span>
        <span className="inline-flex items-center gap-2 border-l border-white/15 pl-5">
          <HeartPulse className="h-3.5 w-3.5 text-rose-300" strokeWidth={1.75} aria-hidden="true" /> Emergency first
        </span>
      </div>
    </div>
  );
}
