import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, Baby, Check, CheckCircle2, ChevronDown, CircleAlert, ClipboardList,
  Droplets, HeartPulse, Info, Languages, Loader2, Mic, ShieldCheck, Sparkles, Stethoscope, Thermometer, UserRound, Wind, X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { Assessment, ExtractIntakeResponse, Patient } from '../lib/types';
import { cn } from '../lib/format';
import { mergeExtractedFields } from '../lib/intake';
import { useToast } from '../components/Toast';
import { Notice } from '../components/ui';
import { VoiceIntakePanel } from '../components/VoiceIntakePanel';

interface FormState {
  visit_id: string;
  age_years: string;
  age_months: string;
  sex: string;
  pregnant: string;
  arrival_mode: string;
  bp_systolic: string;
  bp_diastolic: string;
  pulse_bpm: string;
  temp_c: string;
  spo2_pct: string;
  chief_complaint: string;
  known_conditions: string;
  current_medications: string;
}

const EMPTY: FormState = {
  visit_id: '', age_years: '', age_months: '', sex: '', pregnant: '', arrival_mode: 'walk-in',
  bp_systolic: '', bp_diastolic: '', pulse_bpm: '', temp_c: '', spo2_pct: '',
  chief_complaint: '', known_conditions: '', current_medications: '',
};

const CHEST_EXAMPLE: Partial<FormState> = {
  age_years: '58', sex: 'M', arrival_mode: 'ambulance-referred', bp_systolic: '152', bp_diastolic: '96',
  pulse_bpm: '106', temp_c: '36.9', spo2_pct: '94',
  chief_complaint: 'Severe chest pain and heaviness for 45 minutes, spreading to left arm and jaw, sweating a lot',
  known_conditions: 'diabetes; BP', current_medications: 'metformin 500; Amlochand 5',
};

const FEVER_EXAMPLE: Partial<FormState> = {
  age_years: '24', sex: 'F', pregnant: 'N', arrival_mode: 'walk-in', bp_systolic: '112', bp_diastolic: '72',
  pulse_bpm: '82', temp_c: '38.1', spo2_pct: '98',
  chief_complaint: '3 din se bukhar hai, badan dard aur halka sar dard, khana kha pa rahi hoon',
  known_conditions: '', current_medications: 'paracetamol twice daily',
};

function numOrNull(value: string): number | null {
  const t = value.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function VitalField({
  label, value, onChange, unit, placeholder, icon, hint, tone, error,
}: { label: string; value: string; onChange: (v: string) => void; unit: string; placeholder: string; icon: React.ReactNode; hint?: string; tone?: 'amber' | 'red'; error?: string }) {
  const id = `vital-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const bad = tone === 'red' || !!error;
  const warn = tone === 'amber' && !bad;
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="group relative">
        <span className={cn('pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors group-focus-within:text-teal-600', bad ? 'text-red-500' : warn ? 'text-amber-600' : 'text-slate-400')}>{icon}</span>
        <input
          id={id} type="number" inputMode="decimal" step="any" value={value} onChange={(e) => onChange(e.target.value)}
          className={cn(
            'input pl-10 pr-[70px]',
            warn && 'border-amber-400 bg-amber-50/30 hover:border-amber-500',
            bad && 'border-red-400 bg-red-50/30 hover:border-red-500',
          )}
          placeholder={placeholder}
          aria-invalid={bad || undefined}
        />
        {(bad || warn) && (
          <span className={cn('pointer-events-none absolute right-12 top-1/2 -translate-y-1/2', bad ? 'text-red-600' : 'text-amber-600')} aria-hidden="true">
            {bad ? <CircleAlert className="h-3.5 w-3.5" strokeWidth={1.75} /> : <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />}
          </span>
        )}
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">{unit}</span>
      </div>
      {error ? <p className="mt-1 text-[11px] font-medium text-red-600">{error}</p> : hint && <p className={cn('mt-1 text-[11px] leading-relaxed', tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-700' : 'text-slate-500')}>{hint}</p>}
    </div>
  );
}

export function Register() {
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [aiFilled, setAiFilled] = useState<Set<keyof FormState>>(new Set());

  const age = Number(form.age_years);
  const isChildUnderTwo = form.age_years !== '' && Number.isFinite(age) && age < 2;
  const showPregnancy = form.sex === 'F' && form.age_years !== '' && age >= 15 && age <= 49;

  const set = (key: keyof FormState, value: string) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'age_years' && Number(value) >= 2) next.age_months = '';
      if (key === 'sex' && value !== 'F') next.pregnant = '';
      return next;
    });
    setAiFilled((prev) => {
      if (!prev.has(key)) return prev;
      const copy = new Set(prev);
      copy.delete(key);
      return copy;
    });
    setFieldErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const handleVoiceExtracted = (res: ExtractIntakeResponse) => {
    setForm((prev) => {
      const { nextForm, updatedKeys } = mergeExtractedFields(prev, res.fields);
      setAiFilled(new Set(updatedKeys));
      return nextForm;
    });
    setFieldErrors({});
  };

  const vitalHints = useMemo(() => {
    const hints: Record<string, { text: string; tone?: 'amber' | 'red' }> = {};
    const sbp = numOrNull(form.bp_systolic);
    const dbp = numOrNull(form.bp_diastolic);
    const pulse = numOrNull(form.pulse_bpm);
    const temp = numOrNull(form.temp_c);
    const spo2 = numOrNull(form.spo2_pct);
    if (sbp !== null && dbp !== null && sbp === 0 && dbp === 0) hints.bp = { text: 'BP 0/0 means not measured. The safety layer will ignore it.', tone: 'amber' };
    else if ((sbp === null) !== (dbp === null)) hints.bp = { text: 'Both systolic and diastolic values are needed for a usable BP.', tone: 'amber' };
    else if (sbp !== null && (sbp > 260 || sbp < 50) && sbp !== 0) hints.bp = { text: 'This systolic value is outside the believable range. It will be flagged.', tone: 'red' };
    if (pulse !== null && (pulse > 250 || pulse < 25)) hints.pulse = { text: 'Pulse outside 25–250/min is treated as a data-entry error.', tone: 'red' };
    else if (pulse !== null && pulse >= 131) hints.pulse = { text: 'High pulse. A hard-coded emergency rule may override the model.', tone: 'amber' };
    if (temp !== null && temp >= 86 && temp <= 113) hints.temp = { text: 'Looks like Fahrenheit. It will be converted to Celsius.', tone: 'amber' };
    else if (temp !== null && (temp > 45 || temp < 30)) hints.temp = { text: 'Temperature outside 30–45 °C is treated as a data-entry error.', tone: 'red' };
    if (spo2 !== null && spo2 > 100) hints.spo2 = { text: 'SpO₂ above 100% is impossible. It will be ignored as a typo.', tone: 'red' };
    else if (spo2 !== null && spo2 < 50) hints.spo2 = { text: 'SpO₂ below 50% is outside the believable range.', tone: 'red' };
    else if (spo2 !== null && spo2 < 92) hints.spo2 = { text: 'Low oxygen. A hard-coded emergency rule may override the model.', tone: 'amber' };
    return hints;
  }, [form]);

  const warningsCount = Object.keys(vitalHints).length;

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (form.age_years === '' || !Number.isFinite(Number(form.age_years)) || Number(form.age_years) < 0 || Number(form.age_years) > 120) errs.age_years = 'Enter an age from 0 to 120 years.';
    if (isChildUnderTwo && form.age_months !== '' && (Number(form.age_months) < 0 || Number(form.age_months) > 35)) errs.age_months = 'Age in months must be 0–35 for a child under 2.';
    if (!form.sex) errs.sex = 'Select sex.';
    if (!form.arrival_mode) errs.arrival_mode = 'Select arrival mode.';
    if (form.visit_id && !/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(form.visit_id.trim())) errs.visit_id = 'Use 2–40 letters, numbers, hyphens or underscores.';
    const numeric: [keyof FormState, string, number, number][] = [
      ['bp_systolic', 'Systolic BP', 0, 400], ['bp_diastolic', 'Diastolic BP', 0, 300],
      ['pulse_bpm', 'Pulse', 0, 400], ['temp_c', 'Temperature', 0, 200], ['spo2_pct', 'SpO₂', 0, 1000],
    ];
    for (const [key, label, min, max] of numeric) {
      const raw = form[key];
      if (raw !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < min || Number(raw) > max)) errs[key] = `${label} must be between ${min} and ${max}.`;
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!validate()) {
      toast.error('Check the highlighted fields', 'Fix the form errors before analyzing.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        visit_id: form.visit_id.trim() || null,
        age_years: Number(form.age_years),
        age_months: isChildUnderTwo && form.age_months !== '' ? Number(form.age_months) : null,
        sex: form.sex,
        pregnant: showPregnancy && form.pregnant ? form.pregnant : null,
        arrival_mode: form.arrival_mode,
        bp_systolic: numOrNull(form.bp_systolic),
        bp_diastolic: numOrNull(form.bp_diastolic),
        pulse_bpm: numOrNull(form.pulse_bpm),
        temp_c: numOrNull(form.temp_c),
        spo2_pct: numOrNull(form.spo2_pct),
        chief_complaint: form.chief_complaint.trim(),
        known_conditions: form.known_conditions.trim(),
        current_medications: form.current_medications.trim(),
      };
      const created = await api<{ patient: Patient }>('/api/patients', { method: 'POST', body: JSON.stringify(payload) });
      const analyzed = await api<{ assessment: Assessment }>(`/api/patients/${created.patient.visit_id}/analyze`, { method: 'POST' });
      toast.success('AI triage complete', `${created.patient.visit_id} · ${analyzed.assessment.level_name}`);
      navigate(`/results/${created.patient.visit_id}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not register the patient.';
      setError(message);
      toast.error('Registration failed', message);
    } finally {
      setSubmitting(false);
    }
  }

  function loadExample(example: Partial<FormState>) {
    setForm({ ...EMPTY, ...example });
    setFieldErrors({});
    setError('');
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="section-eyebrow">Step 1 of 2 · Intake</p>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.025em] text-navy-950">Register a patient</h1>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">Use the intake form from the OPD registration desk. Missing vitals are allowed; impossible values are flagged and handled safely.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setVoiceOpen((v) => !v)} className={cn('btn !px-3 !py-2 text-[11px]', voiceOpen ? 'bg-navy-950 text-white' : 'border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100')}>
            <Mic className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> AI Voice Intake
          </button>
          <button type="button" onClick={() => loadExample(CHEST_EXAMPLE)} className="btn-secondary !px-3 !py-2 text-[11px]"><HeartPulse className="h-3.5 w-3.5 text-red-500" strokeWidth={1.75} aria-hidden="true" /> Chest pain example</button>
          <button type="button" onClick={() => loadExample(FEVER_EXAMPLE)} className="btn-secondary !px-3 !py-2 text-[11px]"><Thermometer className="h-3.5 w-3.5 text-amber-500" strokeWidth={1.75} aria-hidden="true" /> Mild fever example</button>
        </div>
      </div>

      {voiceOpen && (
        <div className="mb-5 rounded-panel border border-teal-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
              <Sparkles className="h-4 w-4 text-teal-600" aria-hidden="true" />
              Speak or type intake details — highlighted fields below will auto-fill for your review
              {aiFilled.size > 0 && <span className="badge border-teal-200 bg-teal-50 text-teal-700">{aiFilled.size} fields filled</span>}
            </div>
            <button type="button" onClick={() => setVoiceOpen(false)} className="btn-ghost !p-1.5 text-slate-500" aria-label="Close voice intake">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <VoiceIntakePanel compact onExtracted={handleVoiceExtracted} onResetForm={() => { setForm(EMPTY); setAiFilled(new Set()); }} />
        </div>
      )}

      {error && <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> {error}</div>}

      <div className="grid gap-5 xl:grid-cols-[1fr_330px]">
        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-control bg-teal-50 text-teal-700"><UserRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span>
              <div><h2 className="font-display text-base font-semibold text-navy-950">Patient identity</h2><p className="text-xs text-slate-500">Registration details and arrival mode</p></div>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="visit_id">Patient ID <span className="font-normal text-slate-400">(optional)</span></label>
                <div className="group relative">
                  <input id="visit_id" className={cn('input bg-slate-50 pl-3.5 font-mono font-semibold', fieldErrors.visit_id && 'border-red-400')} value={form.visit_id} onChange={(e) => set('visit_id', e.target.value.toUpperCase())} placeholder="Auto-generated, e.g. OPD-8K2M4Q" />
                </div>
                {fieldErrors.visit_id ? <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.visit_id}</p> : <p className="hint">Leave blank to generate a unique visit ID. The ID is used across the queue and audit trail.</p>}
              </div>
              <div>
                <label className="label" htmlFor="age_years">Age <span className="text-red-500">*</span></label>
                <div className="relative">
                  <input id="age_years" type="number" min={0} max={120} className={cn('input pr-14', aiFilled.has('age_years') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40', fieldErrors.age_years && 'border-red-400')} value={form.age_years} onChange={(e) => set('age_years', e.target.value)} placeholder="0" />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">years</span>
                </div>
                {fieldErrors.age_years && <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.age_years}</p>}
              </div>
              <div>
                <label className="label" htmlFor="age_months">Age in months <span className="font-normal text-slate-400">(under 2 years)</span></label>
                <div className="relative">
                  <input id="age_months" type="number" min={0} max={35} disabled={!isChildUnderTwo} className={cn('input pr-14', fieldErrors.age_months && 'border-red-400')} value={form.age_months} onChange={(e) => set('age_months', e.target.value)} placeholder={isChildUnderTwo ? 'e.g. 4' : 'Only for children under 2'} />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">months</span>
                </div>
                {fieldErrors.age_months && <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.age_months}</p>}
              </div>

              <div>
                <span className="label" id="sex-label">Sex <span className="text-red-500">*</span>{!form.sex && <span className="ml-2 text-[11px] font-normal text-slate-400">Select sex</span>}</span>
                <div role="group" aria-labelledby="sex-label" className={cn('flex rounded-control border bg-white p-1', fieldErrors.sex ? 'border-red-400' : 'border-slate-300')}>
                  {[{ value: 'F', label: 'Female' }, { value: 'M', label: 'Male' }, { value: 'Other', label: 'Other' }].map((option) => {
                    const selected = form.sex === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => set('sex', option.value)}
                        className={cn(
                          'inline-flex flex-1 items-center justify-center gap-1 rounded-[5px] px-2 py-1.5 text-xs font-semibold transition-colors',
                          selected ? 'bg-navy-950 text-white' : 'text-slate-600 hover:bg-slate-100',
                        )}
                      >
                        {selected && <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />} {option.label}
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.sex && <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.sex}</p>}
              </div>
              <div>
                <label className="label" htmlFor="pregnant">Pregnancy status <span className="font-normal text-slate-400">(if applicable)</span></label>
                <div className="relative">
                  <select id="pregnant" disabled={!showPregnancy} className="input appearance-none pr-9" value={form.pregnant} onChange={(e) => set('pregnant', e.target.value)}>
                    <option value="">{showPregnancy ? 'Select status' : 'Only for females aged 15–49'}</option>
                    <option value="Y">Pregnant</option><option value="N">Not pregnant</option><option value="unknown">Unknown</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
                </div>
              </div>

              <div className="sm:col-span-2">
                <span className="label" id="arrival-label">Arrival mode <span className="text-red-500">*</span></span>
                <div role="group" aria-labelledby="arrival-label" className={cn('grid grid-cols-1 gap-2 sm:grid-cols-3', fieldErrors.arrival_mode && 'rounded-control ring-1 ring-red-300')}>
                  {[
                    { value: 'walk-in', label: 'Walk-in', icon: UserRound },
                    { value: 'brought by family', label: 'Brought by family', icon: Baby },
                    { value: 'ambulance-referred', label: 'Ambulance / referred', icon: Activity },
                  ].map((m) => {
                    const selected = form.arrival_mode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => set('arrival_mode', m.value)}
                        className={cn(
                          'relative flex items-center gap-2.5 rounded-control border px-3 py-3 text-left text-xs font-semibold transition-colors',
                          selected ? 'border-navy-950 bg-navy-950 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50',
                        )}
                      >
                        <m.icon className={cn('h-4 w-4 shrink-0', selected ? 'text-teal-300' : 'text-slate-400')} strokeWidth={1.75} aria-hidden="true" />
                        <span className="pr-4">{m.label}</span>
                        {selected && (
                          <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-teal-400 text-navy-950" aria-hidden="true">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.arrival_mode && <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors.arrival_mode}</p>}
              </div>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-control bg-red-50 text-red-600"><HeartPulse className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span>
                <div><h2 className="font-display text-base font-semibold text-navy-950">Vital signs</h2><p className="text-xs text-slate-500">Recorded at registration. All fields are optional.</p></div>
              </div>
              {warningsCount > 0 && <span className="badge border-amber-300 bg-amber-50 text-amber-800"><AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> {warningsCount} check{warningsCount > 1 ? 's' : ''}</span>}
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
              <div className="sm:col-span-2">
                <div className="grid grid-cols-2 gap-3">
                  <VitalField label="Systolic BP" value={form.bp_systolic} onChange={(v) => set('bp_systolic', v)} unit="mmHg" placeholder="e.g. 120" icon={<HeartPulse className="h-4 w-4" strokeWidth={1.75} />} hint={vitalHints.bp?.text} tone={vitalHints.bp?.tone} error={fieldErrors.bp_systolic} />
                  <VitalField label="Diastolic BP" value={form.bp_diastolic} onChange={(v) => set('bp_diastolic', v)} unit="mmHg" placeholder="e.g. 80" icon={<HeartPulse className="h-4 w-4" strokeWidth={1.75} />} error={fieldErrors.bp_diastolic} />
                </div>
              </div>
              <VitalField label="Pulse" value={form.pulse_bpm} onChange={(v) => set('pulse_bpm', v)} unit="/min" placeholder="e.g. 82" icon={<Activity className="h-4 w-4" strokeWidth={1.75} />} hint={vitalHints.pulse?.text} tone={vitalHints.pulse?.tone} error={fieldErrors.pulse_bpm} />
              <VitalField label="Temperature" value={form.temp_c} onChange={(v) => set('temp_c', v)} unit="°C" placeholder="e.g. 37.0" icon={<Thermometer className="h-4 w-4" strokeWidth={1.75} />} hint={vitalHints.temp?.text} tone={vitalHints.temp?.tone} error={fieldErrors.temp_c} />
              <VitalField label="SpO₂" value={form.spo2_pct} onChange={(v) => set('spo2_pct', v)} unit="%" placeholder="e.g. 98" icon={<Droplets className="h-4 w-4" strokeWidth={1.75} />} hint={vitalHints.spo2?.text} tone={vitalHints.spo2?.tone} error={fieldErrors.spo2_pct} />
              <div className="flex items-end">
                <div className="w-full rounded-control border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"><Info className="h-3.5 w-3.5 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> Missing vitals are allowed</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">The safety layer never invents a value. If the form has no usable information, the system abstains.</p>
                </div>
              </div>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-control bg-navy-50 text-navy-700"><ClipboardList className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span>
                <div><h2 className="font-display text-base font-semibold text-navy-950">Clinical notes</h2><p className="text-xs text-slate-500">Free text in English, Hinglish or any Indian language</p></div>
              </div>
              <span className="badge border-teal-200 bg-teal-50 text-teal-700"><Languages className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Multilingual</span>
            </div>
            <div className="space-y-4 p-5 sm:p-6">
              <div>
                <label className="label" htmlFor="chief_complaint">Chief complaint</label>
                <textarea id="chief_complaint" rows={4} className={cn('input resize-y leading-relaxed', aiFilled.has('chief_complaint') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40')} value={form.chief_complaint} onChange={(e) => set('chief_complaint', e.target.value)} placeholder="e.g. mujhe 3 din se bukhar hai, badan dard · severe chest pain since 45 minutes · बच्चे को सांस लेने में तकलीफ" />
                <p className="hint">Write what the patient or relative said. Spelling, SMS shortcuts and mixed languages are supported.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label className="label" htmlFor="known_conditions">Known conditions</label><textarea id="known_conditions" rows={3} className={cn('input resize-y', aiFilled.has('known_conditions') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40')} value={form.known_conditions} onChange={(e) => set('known_conditions', e.target.value)} placeholder="e.g. sugar; BP; asthma" /></div>
                <div><label className="label" htmlFor="current_medications">Current medications</label><textarea id="current_medications" rows={3} className={cn('input resize-y', aiFilled.has('current_medications') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40')} value={form.current_medications} onChange={(e) => set('current_medications', e.target.value)} placeholder="e.g. metformin 500 BD; Amlochand 5" /></div>
              </div>
            </div>
          </section>

          <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <p className="max-w-prose text-[11px] leading-relaxed text-slate-500">By analyzing, you confirm this is a synthetic or consented demo record. TRIAGE AI does not diagnose.</p>
            <button type="submit" disabled={submitting} className="btn-primary min-w-[210px] py-3 text-[13px]">
              {submitting ? <><Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" /> Analyzing patient…</> : <><Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Analyze patient <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></>}
            </button>
          </div>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-[92px] xl:self-start">
          <div className="rounded-panel border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-teal-800"><ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /><p className="text-[13px] font-semibold">Safety-first assessment</p></div>
            <ol className="mt-3">
              {['Validate the intake and flag impossible values', 'Normalize the multilingual complaint', 'Run hard-coded critical-vital rules', 'Run the XGBoost triage and department models', 'Evaluate confidence and abstain if unsafe', 'Send the recommendation to a nurse'].map((s, i, arr) => (
                <li key={s} className="relative flex items-start gap-2.5 pb-3 last:pb-0">
                  {i < arr.length - 1 && <span className="absolute left-[10px] top-5 h-[calc(100%-16px)] w-px bg-slate-200" aria-hidden="true" />}
                  <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-[10px] font-semibold text-slate-600 tabular">{i + 1}</span>
                  <span className="text-xs leading-relaxed text-slate-600">{s}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="card p-4">
            <p className="text-xs font-medium text-slate-500">Before you analyze</p>
            <div className="mt-3 space-y-2.5">
              {[
                { ok: form.age_years !== '' && !!form.sex, label: 'Age and sex recorded' },
                { ok: !!form.chief_complaint.trim(), label: 'Complaint in the patient’s words' },
                { ok: Object.keys(vitalHints).length === 0, label: 'Vital values are plausible', warn: Object.keys(vitalHints).length > 0 },
                { ok: true, label: 'Synthetic or consented demo record' },
              ].map((c) => (
                <div key={c.label} className="flex items-center gap-2 text-xs">
                  {c.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} aria-hidden="true" /> : c.warn ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} aria-hidden="true" /> : <span className="h-4 w-4 shrink-0 rounded-full border border-slate-300" aria-hidden="true" />}
                  <span className={c.ok ? 'text-slate-600' : c.warn ? 'text-amber-700' : 'text-slate-500'}>{c.label}</span>
                </div>
              ))}
            </div>
          </div>

          <Notice tone="amber">
            <span className="font-semibold">ABSTAIN is a safe answer.</span> If the complaint is blank or meaningless and at most one vital sign is usable, the system will say “CANNOT ASSESS — SEND TO NURSE NOW” instead of guessing.
          </Notice>

          <div className="rounded-panel border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-slate-600"><Stethoscope className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" /><p className="text-xs font-semibold">What happens next</p></div>
            <p className="mt-2 max-w-prose text-xs leading-relaxed text-slate-500">You will see the recommended level, department, red flags, confidence and rule-override status. Confirm, override with a reason, or escalate to the nurse.</p>
            <div className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-teal-700"><Wind className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Near-instant inference · under 60 seconds per patient</div>
          </div>
        </aside>
      </div>
    </form>
  );
}
