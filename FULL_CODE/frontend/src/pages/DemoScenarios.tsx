import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, ClipboardList, FlaskConical, HeartPulse,
  Loader2, Play, Plus, ShieldAlert, Sparkles, Thermometer, Timer, UserRound, Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import type { DemoRunResponse, DemoScenario, PredictionResult } from '../lib/types';
import { cn, formatTime, levelTheme, pct } from '../lib/format';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorState, LevelBadge, LoadingState, Notice, SectionCard } from '../components/ui';
import {
  ExplanationCard, OverrideBanner, ProbabilityPanel, ProcessingTimeline, RedFlagsPanel,
  ResultHero, RuleTriggersPanel, VitalsPanel,
} from '../components/TriagePanels';

const SCENARIO_ICONS: Record<string, typeof HeartPulse> = {
  'chest-pain-emergency': HeartPulse,
  'mild-fever': Thermometer,
  'missing-impossible-vitals': AlertTriangle,
  'uncertain-abstain': ShieldAlert,
};

const SCENARIO_TONES: Record<string, { bg: string; text: string; border: string; iconBg: string; ring: string }> = {
  'chest-pain-emergency': { bg: 'bg-red-50/60', text: 'text-red-700', border: 'border-red-200', iconBg: 'bg-red-100 text-red-600', ring: 'ring-red-500' },
  'mild-fever': { bg: 'bg-amber-50/60', text: 'text-amber-700', border: 'border-amber-200', iconBg: 'bg-amber-100 text-amber-600', ring: 'ring-amber-500' },
  'missing-impossible-vitals': { bg: 'bg-orange-50/60', text: 'text-orange-700', border: 'border-orange-200', iconBg: 'bg-orange-100 text-orange-600', ring: 'ring-orange-500' },
  'uncertain-abstain': { bg: 'bg-violet-50/60', text: 'text-violet-700', border: 'border-violet-200', iconBg: 'bg-violet-100 text-violet-600', ring: 'ring-violet-600' },
};

const FALLBACK_STEPS = [
  { key: 'validate', label: 'Validate inputs', detail: 'Checking intake fields and vital ranges' },
  { key: 'normalize', label: 'Normalize complaint', detail: 'Multilingual text normalization' },
  { key: 'rules', label: 'Apply critical rules', detail: 'Hard-coded vital and red-flag rules' },
  { key: 'ml', label: 'Run XGBoost models', detail: 'Level, department and red-flag models' },
  { key: 'confidence', label: 'Evaluate confidence', detail: 'Class probabilities and emergency risk' },
  { key: 'abstain', label: 'Apply abstention logic', detail: 'Primer section 7 safety gate' },
  { key: 'final', label: 'Produce recommendation', detail: 'Final safety-checked level' },
  { key: 'nurse', label: 'Send to nurse', detail: 'Awaiting clinician confirmation' },
];

function rawValue(v: unknown, unit = ''): string {
  if (v === null || v === undefined || v === '') return 'Not recorded';
  return `${v}${unit}`;
}

export function DemoScenarios() {
  const navigate = useNavigate();
  const toast = useToast();
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [pending, setPending] = useState<DemoRunResponse | null>(null);
  const [result, setResult] = useState<DemoRunResponse | null>(null);
  const [sending, setSending] = useState(false);
  const timerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ scenarios: DemoScenario[] }>('/api/demo/scenarios');
      setScenarios(res.scenarios);
      setSelectedId((prev) => prev || res.scenarios[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load demo scenarios.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  const selected = scenarios.find((s) => s.id === selectedId) || null;

  function choose(id: string) {
    if (running) return;
    setSelectedId(id);
    setResult(null);
    setPending(null);
    setActiveStep(0);
  }

  async function run() {
    if (!selected || running) return;
    setRunning(true);
    setResult(null);
    setPending(null);
    setActiveStep(0);
    try {
      const res = await api<DemoRunResponse>(`/api/demo/scenarios/${selected.id}/run`, { method: 'POST' });
      setPending(res);
      const steps = res.processing.steps?.length ? res.processing.steps : FALLBACK_STEPS;
      let i = 0;
      timerRef.current = window.setInterval(() => {
        i += 1;
        setActiveStep(i);
        if (i >= steps.length) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          timerRef.current = null;
          window.setTimeout(() => {
            setResult(res);
            setRunning(false);
          }, 350);
        }
      }, 320);
    } catch (err) {
      toast.error('Scenario failed', err instanceof Error ? err.message : 'Please try again.');
      setRunning(false);
    }
  }

  async function sendToQueue() {
    if (!selected) return;
    setSending(true);
    try {
      const res = await api<{ patient: { visit_id: string }; message: string }>(`/api/demo/scenarios/${selected.id}/send-to-queue`, { method: 'POST' });
      toast.success('Added to live queue', res.message);
      navigate(`/results/${res.patient.visit_id}`);
    } catch (err) {
      toast.error('Could not add to queue', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  }

  if (loading) return <div className="space-y-5"><div className="skeleton h-28 w-full" /><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-32" />)}</div><LoadingState rows={3} /></div>;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  const patient = selected?.patient as Record<string, unknown> | undefined;
  const steps = pending?.processing.steps?.length ? pending.processing.steps : FALLBACK_STEPS;
  const prediction: PredictionResult | null = result?.result || null;
  const category = prediction ? (prediction.abstain ? 'ABSTAIN' : String(prediction.final_level)) : 'Pending';

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="section-eyebrow">Judge walkthrough</p>
            <span className="badge border-teal-200 bg-teal-50 text-teal-700"><FlaskConical className="h-3 w-3" /> 4 synthetic cases</span>
          </div>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.025em] text-navy-950">Watch the system think</h1>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">Switch between four cases and run the real pipeline. Each run shows validation, rule checks, ML output, abstention and the final nurse hand-off.</p>
        </div>
        <button onClick={() => navigate('/register')} className="btn-secondary !px-3 !py-2 text-xs"><Plus className="h-3.5 w-3.5" /> Register a real demo patient</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {scenarios.map((s) => {
          const Icon = SCENARIO_ICONS[s.id] || FlaskConical;
          const tone = SCENARIO_TONES[s.id] || SCENARIO_TONES['mild-fever'];
          const active = selectedId === s.id;
          return (
            <button key={s.id} onClick={() => choose(s.id)} disabled={running} className={cn('card relative overflow-hidden p-4 text-left transition-colors', active ? cn('ring-2', tone.ring) : 'hover:border-slate-300', running && 'opacity-70')}>
              <div className={cn('flex h-9 w-9 items-center justify-center rounded-control', tone.iconBg)}><Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></div>
              <p className="mt-3 font-display text-[15px] font-semibold text-navy-950">{s.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{s.subtitle}</p>
              <div className={cn('mt-3 flex items-center gap-1.5 text-[11px] font-semibold', active ? tone.text : 'text-slate-500')}>{active ? <><CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Selected</> : <>Select case <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></>}</div>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
          <div className="space-y-4">
            <SectionCard title="Synthetic intake" subtitle="Input exactly as the demo case presents it" bodyClassName="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="visit-chip">{String(patient?.visit_id || 'DEMO')}</span>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                    <span>{rawValue(patient?.age_years, ' yr')}</span>
                    <span className="border-l border-slate-300 pl-1.5">{String(patient?.sex || '—')}</span>
                    <span className="border-l border-slate-300 pl-1.5">{String(patient?.arrival_mode || '—')}</span>
                  </p>
                </div>
                <span className="badge shrink-0 border-slate-200 bg-slate-50 text-slate-500">Synthetic</span>
              </div>
              <div className="mt-3 rounded-panel border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-medium text-slate-500">Chief complaint</p>
                <p className="mt-1 max-w-prose text-xs leading-relaxed text-slate-700">{String(patient?.chief_complaint || '—')}</p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {[
                  ['Systolic BP', rawValue(patient?.bp_systolic, ' mmHg')],
                  ['Diastolic BP', rawValue(patient?.bp_diastolic, ' mmHg')],
                  ['Pulse', rawValue(patient?.pulse_bpm, '/min')],
                  ['Temperature', rawValue(patient?.temp_c, ' °C')],
                  ['SpO₂', rawValue(patient?.spo2_pct, '%')],
                  ['Pregnancy', rawValue(patient?.pregnant)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-control border border-slate-200 bg-white px-2.5 py-2">
                    <p className="text-[11px] font-medium text-slate-500">{label}</p>
                    <p className={cn('mt-0.5 text-[12px] font-semibold tabular', String(value).includes('999') || String(value).includes('0 mmHg') ? 'text-red-600' : 'text-slate-700')}>{value}</p>
                  </div>
                ))}
              </div>
              {(patient?.known_conditions || patient?.current_medications) ? (
                <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                  {!!patient?.known_conditions && <p><span className="font-semibold">Conditions:</span> {String(patient.known_conditions)}</p>}
                  {!!patient?.current_medications && <p><span className="font-semibold">Medicines:</span> {String(patient.current_medications)}</p>}
                </div>
              ) : null}
              <button onClick={() => void run()} disabled={running} className="btn-primary mt-4 w-full py-3 text-xs">
                {running ? <><Loader2 className="h-4 w-4 animate-spin" /> Processing case…</> : <><Play className="h-4 w-4" /> Run TRIAGE AI</>}
              </button>
            </SectionCard>

            <div className={cn('rounded-2xl border p-4', SCENARIO_TONES[selected.id]?.border || 'border-slate-200', SCENARIO_TONES[selected.id]?.bg || 'bg-slate-50')}>
              <div className="flex items-center gap-2"><Zap className={cn('h-4 w-4', SCENARIO_TONES[selected.id]?.text || 'text-teal-700')} /><p className={cn('text-[11px] font-bold', SCENARIO_TONES[selected.id]?.text || 'text-teal-700')}>What this case demonstrates</p></div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{selected.teaching_point}</p>
              <p className="mt-2 text-[10px] font-semibold text-slate-500">Expected: {selected.expected}</p>
            </div>

            <Notice tone="violet">
              <span className="font-semibold">All four cases are fictional.</span> The demo uses the same saved model and safety rules as the live queue. Nothing is hard-coded to a result.
            </Notice>
          </div>

          <div className="space-y-4">
            {!running && !result && (
              <div className="card flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-panel border border-slate-200 bg-slate-50 text-teal-700">
                  <Sparkles className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <h2 className="mt-4 font-display text-xl font-semibold text-navy-950">Ready to run</h2>
                <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500">Select a case and press “Run TRIAGE AI”. You will see each safety and ML step, then the final recommendation.</p>
                <button onClick={() => void run()} className="btn-primary mt-5"><Play className="h-4 w-4" /> Run this case</button>
              </div>
            )}

            {running && (
              <div className="card overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-teal-600" strokeWidth={1.75} aria-hidden="true" /><p className="text-sm font-semibold text-navy-950">Processing the case</p></div>
                    <span className="text-[11px] font-medium text-slate-500 tabular">{Math.min(activeStep, steps.length)}/{steps.length}</span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-teal-600 transition-[width] duration-300 ease-out" style={{ width: `${(Math.min(activeStep, steps.length) / steps.length) * 100}%` }} /></div>
                </div>
                <div className="p-4 sm:p-5"><ProcessingTimeline steps={steps} activeIndex={activeStep} done={activeStep >= steps.length} /></div>
              </div>
            )}

            {result && prediction && (
              <>
                <ResultHero
                  category={category}
                  department={prediction.department}
                  confidence={prediction.confidence}
                  abstain={prediction.abstain}
                  target={levelTheme(category).target}
                  emergencyProbability={prediction.emergency_probability}
                  mlLevel={prediction.ml_level}
                  overrideApplied={prediction.override_applied}
                />
                <OverrideBanner
                  abstain={prediction.abstain}
                  overrideApplied={prediction.override_applied}
                  emergencyOverride={prediction.override.emergency_override && prediction.override_applied}
                  redFlagOverride={prediction.red_flag_override}
                  triggers={prediction.override.triggers}
                  status={prediction.rule_override_status}
                />
                <ExplanationCard explanation={prediction.explanation} reasons={prediction.level_reasons} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <SectionCard title="Cleaned vitals" subtitle="What the safety layer used" bodyClassName="p-4">
                    <VitalsPanel vitals={prediction.vitals} inputs={prediction.vital_inputs} warnings={prediction.vital_warnings} summary={prediction.vitals_summary} />
                  </SectionCard>
                  <SectionCard title="Model probabilities" subtitle="Before safety rules" bodyClassName="p-4">
                    <ProbabilityPanel probabilities={prediction.level_probabilities} finalLevel={prediction.final_level} abstain={prediction.abstain} />
                  </SectionCard>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <SectionCard title="Red flags" subtitle="Rules + model" bodyClassName="p-4">
                    <RedFlagsPanel details={prediction.red_flag_details} codes={prediction.red_flags} abstain={prediction.abstain} />
                  </SectionCard>
                  <SectionCard title="Rule triggers" subtitle="Hard-coded safety layer" bodyClassName="p-4">
                    <RuleTriggersPanel triggers={prediction.override.triggers} status={prediction.rule_override_status} />
                  </SectionCard>
                </div>
                <div className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500"><Timer className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" /><span>Processed in <span className="font-semibold text-navy-950 tabular">{result.processing.elapsed_ms} ms</span></span><span className="border-l border-slate-300 pl-2">{result.processing.assessability.abstain ? 'ABSTAIN gate fired' : 'Assessable'}</span></div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => void run()} disabled={running} className="btn-secondary !px-3 !py-2 text-[11px]"><Play className="h-3.5 w-3.5" /> Run again</button>
                      <button onClick={() => void sendToQueue()} disabled={sending} className="btn-primary !px-3 !py-2 text-[11px]">{sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add to live queue</button>
                    </div>
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-[10px] font-semibold text-slate-400 hover:text-slate-600">Show processing details</summary>
                    <div className="mt-2 space-y-1.5 rounded-xl bg-slate-50 p-3 text-[10px] text-slate-500">
                      <p><span className="font-semibold">Normalized complaint:</span> {result.processing.normalized_complaint || '—'}</p>
                      <p><span className="font-semibold">Assessability:</span> {result.processing.assessability.reason || 'Usable clinical information present.'}</p>
                      <p><span className="font-semibold">Rule flags:</span> {result.processing.rule_flags.length ? result.processing.rule_flags.join(', ') : 'None'}</p>
                      <p><span className="font-semibold">Vital warnings:</span> {result.processing.vital_warnings.length ? result.processing.vital_warnings.map((w) => w.message).join(' · ') : 'None'}</p>
                    </div>
                  </details>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
