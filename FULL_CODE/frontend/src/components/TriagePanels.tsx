import type { CSSProperties, ReactNode } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, BadgeCheck, CheckCircle2, CircleAlert, Clock, Droplets,
  HeartPulse, ShieldAlert, ShieldCheck, Sparkles, Stethoscope, Thermometer, UserCheck,
} from 'lucide-react';
import type { RedFlagDetail, RuleTrigger, VitalInputs, VitalValues, VitalWarning } from '../lib/types';
import { cn, formatDateTime, levelTheme, pct, statusStyle, tagInk } from '../lib/format';
import { LevelBadge, StatusBadge, TagMarker } from './ui';

export function ConfidenceRing({ value, size = 92, label = 'Confidence', light = true }: { value: number; size?: number; label?: string; light?: boolean }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="relative flex shrink-0 flex-col items-center" style={{ width: size }}>
      <svg viewBox="0 0 100 100" className="h-auto w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke={light ? 'rgba(255,255,255,0.18)' : '#e2e8f0'} strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={light ? 'white' : '#0d9488'} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-0.5">
        <span className={cn('font-display text-[22px] font-semibold leading-none tabular', light ? 'text-white' : 'text-navy-950')}>{Math.round(v * 100)}%</span>
        <span className={cn('mt-1 text-[10px] font-medium', light ? 'text-white/65' : 'text-slate-500')}>{label}</span>
      </div>
    </div>
  );
}

export function ResultHero({
  category, department, confidence, abstain, target, emergencyProbability, mlLevel, overrideApplied, animate = false,
}: {
  category: string; department: string; confidence: number; abstain: boolean; target?: string;
  emergencyProbability?: number; mlLevel?: number | null; overrideApplied?: boolean; animate?: boolean;
}) {
  const theme = levelTheme(category);
  const key = String(category);
  const pending = key === 'Pending';
  const tagStyle = {
    '--tag-color': theme.hex,
    '--tag-ink': tagInk(category),
    '--tag-hole': pending ? '#f3f6fa' : '#ffffff',
  } as CSSProperties;

  return (
    <section className={cn('grid overflow-hidden rounded-hero border border-slate-200 bg-white md:grid-cols-[minmax(228px,292px)_1fr]', pending && 'border-dashed')}>
      <div
        className={cn(
          'triage-tag flex min-h-[244px] flex-col items-center justify-center px-5 pb-8 pt-12 text-center md:min-h-[332px]',
          abstain && 'triage-tag--abstain',
          pending && 'triage-tag--pending',
          animate && 'motion-safe:animate-tag-drop',
        )}
        style={pending ? undefined : tagStyle}
      >
        {abstain ? (
          <span className="font-display text-[40px] font-bold leading-[0.95] tracking-[-0.03em] sm:text-[46px]">ABSTAIN</span>
        ) : pending ? (
          <span className="font-display text-[44px] font-bold leading-none tracking-[-0.03em]">Pending</span>
        ) : (
          <span className="font-display text-[128px] font-bold leading-[0.8] tracking-[-0.055em] tabular sm:text-[148px] md:text-[156px]">{category}</span>
        )}
        <span className={cn('relative z-10 mt-4 font-display text-xl font-semibold leading-tight sm:text-2xl', abstain && 'text-[17px] sm:text-xl')}>
          {abstain ? 'CANNOT ASSESS' : theme.name}
        </span>
        <span className="relative z-10 mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] opacity-80">
          {abstain ? 'SEND TO NURSE NOW' : theme.tag}
        </span>
      </div>

      <div className="flex min-w-0 flex-col p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
            <Sparkles className="h-3 w-3 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> AI recommendation
          </span>
          {overrideApplied && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
              <ShieldAlert className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Safety rule applied
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-[220px]">
            <p className="flex items-start gap-2 font-display text-xl font-semibold leading-snug text-navy-950">
              <Stethoscope className="mt-1 h-[18px] w-[18px] shrink-0 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
              <span>{department || 'Nurse to assign department'}</span>
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-y-1 text-[13px] text-slate-600 divide-x divide-slate-200">
              <span className="inline-flex items-center gap-1.5 pr-3">
                <Clock className="h-4 w-4 text-slate-400" strokeWidth={1.75} aria-hidden="true" /> {target || theme.target}
              </span>
              {mlLevel !== null && mlLevel !== undefined && (
                <span className="inline-flex items-center gap-1.5 pl-3">
                  <Activity className="h-4 w-4 text-slate-400" strokeWidth={1.75} aria-hidden="true" /> ML level {mlLevel}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <ConfidenceRing value={abstain ? 0 : confidence} size={88} light={false} label={abstain ? 'withheld' : 'confidence'} />
            {emergencyProbability !== undefined && (
              <div className="rounded-panel border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-right">
                <p className="text-[11px] font-medium text-slate-500">Emergency probability</p>
                <p className="mt-0.5 font-display text-xl font-semibold leading-none text-navy-950 tabular">{pct(emergencyProbability, 1)}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function OverrideBanner({
  abstain, overrideApplied, emergencyOverride, redFlagOverride, triggers, status,
}: {
  abstain?: boolean; overrideApplied?: boolean; emergencyOverride?: boolean; redFlagOverride?: boolean;
  triggers?: RuleTrigger[]; status?: string;
}) {
  if (abstain) {
    return (
      <div className="flex items-start gap-3 rounded-panel border border-violet-200 bg-violet-50 p-4">
        <CircleAlert className="mt-0.5 h-[18px] w-[18px] shrink-0 text-violet-700" strokeWidth={1.75} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-violet-900">No safe prediction — ABSTAIN</p>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-violet-700">
            The intake form has no usable clinical information and at most one usable vital sign. The system will not force a level. Send the patient to the nurse now.
          </p>
        </div>
      </div>
    );
  }
  if (emergencyOverride) {
    return (
      <div className="flex items-start gap-3 rounded-panel border border-red-200 bg-red-50 p-4">
        <ShieldAlert className="mt-0.5 h-[18px] w-[18px] shrink-0 text-red-700" strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-red-900">Hard-coded emergency rule overrides the ML model</p>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-red-700">
            A recorded critical vital sign fired. The final level cannot be lower than the rule level, even if the model predicted a milder case.
          </p>
          {triggers && triggers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {triggers.filter((t) => t.level <= 2).map((t) => (
                <span key={t.code} className="rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-700 tabular">{t.code} — {t.value}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  if (redFlagOverride) {
    return (
      <div className="flex items-start gap-3 rounded-panel border border-orange-200 bg-orange-50 p-4">
        <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-orange-700" strokeWidth={1.75} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-orange-900">Red flag raised the recommendation</p>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-orange-700">A red-flag symptom requires at least Emergency (level 2). The model's lower-acuity suggestion was raised.</p>
        </div>
      </div>
    );
  }
  if (overrideApplied) {
    return (
      <div className="flex items-start gap-3 rounded-panel border border-amber-200 bg-amber-50 p-4">
        <ShieldAlert className="mt-0.5 h-[18px] w-[18px] shrink-0 text-amber-700" strokeWidth={1.75} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-amber-900">Safety rule raised urgency</p>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-amber-700">{status || 'A recorded vital sign or red flag required a higher-acuity level.'}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2.5 rounded-panel border border-emerald-200 bg-emerald-50 px-4 py-3">
      <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} aria-hidden="true" />
      <p className="text-xs font-semibold text-emerald-800">Safety rules checked — no critical-vital override fired.</p>
    </div>
  );
}

type VitalTone = 'red' | 'amber' | 'green' | 'muted';

function vitalTone(kind: string, value: number | null): VitalTone {
  if (value === null) return 'muted';
  if (kind === 'spo2') return value < 92 ? 'red' : value <= 93 ? 'amber' : 'green';
  if (kind === 'temp') return value <= 35 || value >= 40 ? 'red' : value >= 39.1 ? 'amber' : 'green';
  if (kind === 'hr') return value >= 131 || value <= 40 ? 'red' : value >= 111 ? 'amber' : 'green';
  if (kind === 'sbp') return value <= 90 || value >= 220 ? 'red' : value >= 160 ? 'amber' : 'green';
  return 'muted';
}

/* Believable display ranges for the monitor-style range bar. Visual only. */
const VITAL_RANGES: Record<string, [number, number]> = {
  bp: [70, 200],
  hr: [40, 160],
  temp: [34, 42],
  spo2: [70, 100],
};
const TONE_MARK: Record<VitalTone, string> = {
  red: '#dc2626',
  amber: '#d97706',
  green: '#16a34a',
  muted: '#94a3b8',
};

export function VitalsPanel({ vitals, inputs, warnings, summary }: { vitals: VitalValues; inputs?: VitalInputs; warnings?: VitalWarning[]; summary?: string }) {
  const bp = vitals.sbp !== null ? `${vitals.sbp}${vitals.dbp !== null ? `/${vitals.dbp}` : ''}` : '—';
  const cards: {
    key: string; label: string; value: string; unit: string; icon: typeof HeartPulse;
    tone: VitalTone; raw: string | null; numeric: number | null;
  }[] = [
    {
      key: 'bp', label: 'Blood pressure', value: bp, unit: 'mmHg', icon: HeartPulse,
      tone: vitalTone('sbp', vitals.sbp),
      raw: inputs?.raw_sbp !== null && inputs?.raw_sbp !== undefined ? `${inputs.raw_sbp}/${inputs.raw_dbp ?? '—'}` : null,
      numeric: vitals.sbp,
    },
    {
      key: 'hr', label: 'Pulse', value: vitals.hr !== null ? `${vitals.hr}` : '—', unit: '/min', icon: Activity,
      tone: vitalTone('hr', vitals.hr),
      raw: inputs?.raw_hr !== null && inputs?.raw_hr !== undefined ? `${inputs.raw_hr}` : null,
      numeric: vitals.hr,
    },
    {
      key: 'temp', label: 'Temperature', value: vitals.temp !== null ? vitals.temp.toFixed(1) : '—', unit: '°C', icon: Thermometer,
      tone: vitalTone('temp', vitals.temp),
      raw: inputs?.raw_temp !== null && inputs?.raw_temp !== undefined ? `${inputs.raw_temp}` : null,
      numeric: vitals.temp,
    },
    {
      key: 'spo2', label: 'SpO₂', value: vitals.spo2 !== null ? `${vitals.spo2}` : '—', unit: '%', icon: Droplets,
      tone: vitalTone('spo2', vitals.spo2),
      raw: inputs?.raw_spo2 !== null && inputs?.raw_spo2 !== undefined ? `${inputs.raw_spo2}` : null,
      numeric: vitals.spo2,
    },
  ];
  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5">
        {cards.map((c) => {
          const [lo, hi] = VITAL_RANGES[c.key];
          const pos = c.numeric === null ? null : Math.max(0, Math.min(100, ((c.numeric - lo) / (hi - lo)) * 100));
          return (
            <div key={c.key} data-tone={c.tone} className="vital-tile">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{c.label}</span>
                <c.icon className="h-4 w-4 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-display text-[30px] font-semibold leading-none tracking-[-0.02em] text-navy-950 tabular">{c.value}</span>
                <span className="text-[11px] font-medium text-slate-500">{c.unit}</span>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                {pos !== null && (
                  <span className="block h-3 w-[3px] -translate-y-[3px] rounded-full" style={{ marginLeft: `calc(${pos}% - 1.5px)`, backgroundColor: TONE_MARK[c.tone] }} />
                )}
              </div>
              {c.raw && c.raw !== c.value && (
                <p className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                  recorded <s className="text-slate-400">{c.raw}</s>
                  <ArrowRight className="h-3 w-3 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
                  <span className="font-semibold text-slate-700 tabular">{c.value} {c.unit}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
      {summary && <p className="mt-3 text-xs leading-relaxed text-slate-500">{summary}</p>}
      {warnings && warnings.length > 0 ? (
        <div className="mt-3 space-y-1.5">
          {warnings.map((w, i) => (
            <div key={`${w.field}-${i}`} className="flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" /> {w.message}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> All recorded vital values are plausible.</p>
      )}
    </div>
  );
}

export function ProbabilityPanel({ probabilities, finalLevel, abstain }: { probabilities: Record<string, number>; finalLevel: number | null; abstain?: boolean }) {
  const levels = ['1', '2', '3', '4', '5'];
  return (
    <div>
      <div className="grid grid-cols-[16px_84px_1fr_46px] items-end gap-x-3 px-2 pb-1 text-[10px] font-medium text-slate-400" aria-hidden="true">
        <span />
        <span />
        <div className="relative h-3">
          <span className="absolute left-0 bottom-0">0</span>
          <span className="absolute left-1/2 bottom-0 -translate-x-1/2">50</span>
          <span className="absolute right-0 bottom-0">100</span>
        </div>
        <span />
      </div>
      <div className="space-y-1">
        {levels.map((lvl) => {
          const theme = levelTheme(lvl);
          const value = probabilities?.[lvl] ?? 0;
          const selected = !abstain && finalLevel === Number(lvl);
          return (
            <div key={lvl} className={cn('grid grid-cols-[16px_84px_1fr_46px] items-center gap-x-3 rounded-control px-2 py-1.5 transition-colors', selected && 'bg-slate-50 ring-1 ring-inset ring-slate-200')}>
              <span className="text-xs font-semibold text-slate-500 tabular">{lvl}</span>
              <span className="truncate text-xs font-medium text-slate-600">{theme.name}</span>
              <div className="relative pb-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${Math.max(1, value * 100)}%`, backgroundColor: theme.hex }} />
                </div>
                <div className="ruler absolute inset-x-0 bottom-0" aria-hidden="true" />
                {selected && value > 0 && (
                  <span className="absolute -top-[3px] h-[14px] w-[3px] rounded-full bg-navy-950" style={{ left: `calc(${Math.min(100, value * 100)}% - 1.5px)` }} aria-hidden="true" />
                )}
              </div>
              <span className="text-right text-[11px] font-semibold text-slate-600 tabular">{pct(value, 1)}</span>
            </div>
          );
        })}
      </div>
      {abstain && <p className="mt-3 text-[11px] leading-relaxed text-violet-700">Model probabilities are shown for transparency only. No level is assigned because the case is not assessable.</p>}
    </div>
  );
}

export function RedFlagsPanel({ details, codes, abstain = false }: { details?: RedFlagDetail[]; codes?: string[]; abstain?: boolean }) {
  if (abstain) {
    return (
      <div className="flex items-start gap-2.5 rounded-control border border-violet-200 bg-violet-50 px-3.5 py-3">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-xs leading-relaxed text-violet-800">Red flags are not shown for an ABSTAIN case. The intake form is not reliable enough for a symptom-based flag; the nurse must assess the patient now.</p>
      </div>
    );
  }
  const list = details && details.length > 0 ? details : (codes || []).map((code) => ({ code, label: code.replace(/^RF_/, '').replace(/_/g, ' ').toLowerCase(), source: 'model', probability: 0 }));
  if (list.length === 0) {
    return (
      <div className="flex items-center gap-2.5 rounded-control border border-emerald-200 bg-emerald-50 px-3.5 py-3">
        <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-xs font-semibold text-emerald-800">No red flags detected by the model or safety rules.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {list.map((f) => (
        <div key={f.code} className="flex items-start gap-3 rounded-control border border-red-100 bg-red-50/50 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-red-900">{f.label}</p>
            <p className="mt-0.5 text-[11px] font-medium text-red-700/80 tabular">{f.code}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold', f.source === 'rule' ? 'bg-violet-100 text-violet-700' : f.source === 'rule+model' ? 'bg-orange-100 text-orange-700' : 'bg-slate-200 text-slate-600')}>{f.source}</span>
            {f.probability > 0 && <span className="text-[10px] font-medium text-slate-500 tabular">{pct(f.probability, 0)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function RuleTriggersPanel({ triggers, status }: { triggers: RuleTrigger[]; status?: string }) {
  if (!triggers || triggers.length === 0) {
    return (
      <div className="flex items-center gap-2.5 rounded-control border border-emerald-200 bg-emerald-50 px-3.5 py-3">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-xs font-semibold text-emerald-800">No critical-vital rule fired. {status || ''}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {triggers.map((t) => (
        <div key={`${t.code}-${t.value}`} className={cn('flex items-start gap-3 rounded-control border px-3 py-2.5', t.level <= 2 ? 'border-red-100 bg-red-50/50' : t.level === 3 ? 'border-amber-100 bg-amber-50/50' : 'border-slate-200 bg-slate-50')}>
          <TagMarker category={t.level} size={24} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-navy-950">{t.rule}</p>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500 tabular">{t.code} — {t.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function NurseStatusPanel({
  status, nurseLevel, nurseDepartment, reviewedBy, reviewedAt, overrideReason, note,
}: { status: string; nurseLevel?: number | null; nurseDepartment?: string | null; reviewedBy?: string | null; reviewedAt?: string | null; overrideReason?: string | null; note?: string | null }) {
  void statusStyle;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={status} />
        {nurseLevel && <LevelBadge category={nurseLevel} size="sm" />}
        {nurseDepartment && <span className="badge border-slate-200 bg-slate-50 text-slate-600">{nurseDepartment}</span>}
      </div>
      <div className="mt-3 space-y-2 text-xs text-slate-500">
        {reviewedBy ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><UserCheck className="h-3.5 w-3.5 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> Reviewed by <span className="font-semibold text-navy-950">{reviewedBy}</span></span>
            {reviewedAt && <span className="border-l border-slate-200 pl-2">{formatDateTime(reviewedAt)}</span>}
          </p>
        ) : (
          <p className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-amber-600" strokeWidth={1.75} aria-hidden="true" /> Awaiting nurse confirmation. The AI recommendation is not final.</p>
        )}
        {overrideReason && <p className="rounded-control border border-amber-200 bg-amber-50 px-2.5 py-2 text-amber-800"><span className="font-semibold">Override reason:</span> {overrideReason}</p>}
        {note && <p className="rounded-control border border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-600"><span className="font-semibold">Nurse note:</span> {note}</p>}
      </div>
    </div>
  );
}

export function ProcessingTimeline({ steps, activeIndex, done }: { steps: { key: string; label: string; detail: string }[]; activeIndex: number; done: boolean }) {
  return (
    <div>
      {steps.map((step, i) => {
        const state = done || i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'waiting';
        return (
          <div key={step.key} className="relative flex items-start gap-3 pb-3 last:pb-0">
            {i < steps.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%-20px)] w-px bg-slate-200" aria-hidden="true" />}
            <span className={cn(
              'relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-white',
              state === 'done' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
              state === 'active' && 'border-teal-300 bg-teal-50 text-teal-700',
              state === 'waiting' && 'border-slate-200 text-slate-400',
            )}>
              {state === 'done' ? <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : state === 'active' ? <span className="h-2 w-2 rounded-full bg-teal-600 motion-safe:animate-pulse" /> : <span className="text-[10px] font-semibold tabular">{i + 1}</span>}
            </span>
            <div className={cn('min-w-0 flex-1 rounded-control px-2.5 py-1.5', state === 'active' && 'bg-teal-50')}>
              <p className={cn('text-xs font-semibold', state === 'waiting' ? 'text-slate-400' : 'text-navy-950')}>{step.label}</p>
              <p className={cn('mt-0.5 truncate text-[11px]', state === 'waiting' ? 'text-slate-400' : 'text-slate-500')}>{step.detail}</p>
            </div>
            {state === 'active' && <span className="mt-3 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />}
          </div>
        );
      })}
    </div>
  );
}

export function ExplanationCard({ explanation, reasons }: { explanation: string; reasons?: string[] }) {
  return (
    <div className="rounded-panel border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-600"><BadgeCheck className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> Why this recommendation</div>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-slate-700">{explanation}</p>
      {reasons && reasons.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {reasons.map((r, i) => (
            <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-slate-600"><ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> {r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MiniStat({ label, value, icon, tone = 'text-teal-600' }: { label: string; value: ReactNode; icon: ReactNode; tone?: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-control border border-slate-200 bg-white px-3 py-2.5">
      <span className={cn('shrink-0', tone)}>{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <p className="truncate text-xs font-semibold text-navy-950 tabular">{value}</p>
      </div>
    </div>
  );
}
