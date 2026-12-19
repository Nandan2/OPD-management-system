import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, Check, ChevronDown, ChevronUp, CircleAlert,
  Loader2, Mic, ShieldAlert, ShieldCheck, Siren, Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import {
  computeVitalSanity, EMPTY_INTAKE_FORM, mergeExtractedFields, numOrNull,
  type IntakeFormState,
} from '../lib/intake';
import type { Assessment, ExtractIntakeResponse, Patient } from '../lib/types';
import { useToast } from './Toast';
import { SectionCard } from './ui';
import { VoiceIntakePanel } from './VoiceIntakePanel';

interface VoiceTriageWorkspaceProps {
  onTriaged?: () => void;
  defaultOpen?: boolean;
}

export function VoiceTriageWorkspace({ onTriaged, defaultOpen = true }: VoiceTriageWorkspaceProps) {
  const navigate = useNavigate();
  const toast = useToast();

  const [open, setOpen] = useState(defaultOpen);
  const [form, setForm] = useState<IntakeFormState>(EMPTY_INTAKE_FORM);
  const [highlighted, setHighlighted] = useState<Set<keyof IntakeFormState>>(new Set());
  const [extraction, setExtraction] = useState<ExtractIntakeResponse | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [escalating, setEscalating] = useState(false);

  const age = Number(form.age_years);
  const isChildUnderTwo = form.age_years !== '' && Number.isFinite(age) && age < 2;
  const showPregnancy = form.sex === 'F' && form.age_years !== '' && age >= 15 && age <= 49;

  const sanity = useMemo(() => computeVitalSanity(form), [form]);

  const setField = (key: keyof IntakeFormState, value: string) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'age_years' && Number(value) >= 2) next.age_months = '';
      if (key === 'sex' && value !== 'F') next.pregnant = '';
      return next;
    });
    setHighlighted((prev) => {
      if (!prev.has(key)) return prev;
      const copy = new Set(prev);
      copy.delete(key);
      return copy;
    });
    setFieldErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const handleExtracted = (res: ExtractIntakeResponse) => {
    setExtraction(res);
    setForm((prev) => {
      const { nextForm, updatedKeys } = mergeExtractedFields(prev, res.fields);
      setHighlighted(new Set(updatedKeys));
      return nextForm;
    });
    setFieldErrors({});
  };

  const handleReset = () => {
    setForm(EMPTY_INTAKE_FORM);
    setHighlighted(new Set());
    setExtraction(null);
    setFieldErrors({});
  };

  const isHighlighted = (key: keyof IntakeFormState) => highlighted.has(key);

  const aiBadge = (key: keyof IntakeFormState) =>
    isHighlighted(key) ? (
      <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" /> AI filled
      </span>
    ) : null;

  const buildPayload = () => ({
    visit_id: form.visit_id.trim() || null,
    age_years: Number(form.age_years),
    age_months: isChildUnderTwo && form.age_months !== '' ? Number(form.age_months) : null,
    sex: form.sex,
    pregnant: showPregnancy && form.pregnant ? form.pregnant : null,
    arrival_mode: form.arrival_mode || 'walk-in',
    bp_systolic: numOrNull(form.bp_systolic),
    bp_diastolic: numOrNull(form.bp_diastolic),
    pulse_bpm: numOrNull(form.pulse_bpm),
    temp_c: numOrNull(form.temp_c),
    spo2_pct: numOrNull(form.spo2_pct),
    chief_complaint: form.chief_complaint.trim(),
    known_conditions: form.known_conditions.trim(),
    current_medications: form.current_medications.trim(),
  });

  const validateForTriage = (allowMissingDemographics = false): boolean => {
    const errs: Record<string, string> = {};
    if (!allowMissingDemographics) {
      if (form.age_years === '' || !Number.isFinite(Number(form.age_years)) || Number(form.age_years) < 0 || Number(form.age_years) > 120) {
        errs.age_years = 'Enter age (0–120 years).';
      }
      if (!form.sex) errs.sex = 'Select sex.';
    }
    if (isChildUnderTwo && form.age_months !== '' && (Number(form.age_months) < 0 || Number(form.age_months) > 35)) {
      errs.age_months = 'Months must be 0–35.';
    }
    if (sanity.impossibleCount > 0) {
      if (sanity.hints.bp?.impossible) errs.bp_systolic = sanity.hints.bp.text;
      if (sanity.hints.pulse?.impossible) errs.pulse_bpm = sanity.hints.pulse.text;
      if (sanity.hints.temp?.impossible) errs.temp_c = sanity.hints.temp.text;
      if (sanity.hints.spo2?.impossible) errs.spo2_pct = sanity.hints.spo2.text;
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const onRunTriage = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateForTriage(false)) {
      toast.error('Verify highlighted fields', 'Fix missing demographics or impossible vital signs before running triage.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<{ patient: Patient; result: Assessment }>('/api/triage/predict', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      toast.success('AI triage complete', `${res.patient.visit_id} · ${res.result.level_name}`);
      onTriaged?.();
      navigate(`/results/${res.patient.visit_id}`);
    } catch (err) {
      toast.error('Triage failed', err instanceof Error ? err.message : 'Could not run triage.');
    } finally {
      setSubmitting(false);
    }
  };

  const onEscalateNow = async () => {
    if (sanity.impossibleCount > 0) {
      validateForTriage(true);
      toast.error('Correct impossible vitals first', 'Clear or fix invalid vital values before escalating.');
      return;
    }
    setEscalating(true);
    try {
      const payload = {
        ...buildPayload(),
        age_years: form.age_years !== '' && Number.isFinite(Number(form.age_years)) ? Number(form.age_years) : 30,
        sex: form.sex || 'Other',
      };
      const created = await api<{ patient: Patient; result: Assessment }>('/api/triage/predict', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const reasonParts = [
        ...sanity.criticalReasons,
        ...(extraction?.safety.rule_flag_labels || []),
        extraction?.safety.abstain ? extraction.safety.abstain_reason : '',
      ].filter(Boolean);
      await api(`/api/assessments/${created.result.id}/escalate`, {
        method: 'POST',
        body: JSON.stringify({
          target: 'nurse',
          reason: reasonParts.join('; ') || 'Escalated from AI Voice Intake draft.',
        }),
      });
      toast.success('Escalated to Emergency', `${created.patient.visit_id} prioritized for Emergency/Casualty.`);
      onTriaged?.();
      navigate(`/results/${created.patient.visit_id}`);
    } catch (err) {
      toast.error('Escalation failed', err instanceof Error ? err.message : 'Could not escalate patient.');
    } finally {
      setEscalating(false);
    }
  };

  const hasCriticalAlert =
    sanity.criticalReasons.length > 0 ||
    Boolean(extraction?.safety.critical_override) ||
    Boolean(extraction?.safety.abstain);

  const fWarning = extraction?.vital_warnings.find((w) => w.field === 'temp_c' && w.severity === 'amber');

  return (
    <div id="voice-intake-workspace">
      <SectionCard
        title="AI Voice Intake & Rapid Triage"
        subtitle="Speak naturally in English, Hindi, or Hinglish — review the pre-filled form and confirm in under 30 seconds"
        action={
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 sm:inline-flex">
              <Mic className="h-3 w-3" aria-hidden="true" /> Web Speech + Offline Parser
            </span>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="btn-secondary !px-3 !py-1.5 text-xs"
              aria-expanded={open}
            >
              {open ? (
                <>Collapse <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /></>
              ) : (
                <>Open Voice Intake <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></>
              )}
            </button>
          </div>
        }
        bodyClassName={open ? 'p-4 sm:p-5' : 'hidden'}
      >
        <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
          {/* Left: Voice Intake Chatbot */}
          <VoiceIntakePanel onExtracted={handleExtracted} onResetForm={handleReset} />

          {/* Right: Structured OPD Intake Form (Human-in-the-loop review) */}
          <form onSubmit={onRunTriage} className="flex flex-col justify-between rounded-panel border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-navy-950">OPD Intake Draft</h3>
                  <p className="text-[11px] text-slate-500">Highlighted fields were populated from speech/text. Verify before running triage.</p>
                </div>
                {highlighted.size > 0 && (
                  <span className="badge border-teal-200 bg-teal-50 text-teal-800">
                    <Sparkles className="h-3 w-3" aria-hidden="true" /> {highlighted.size} AI-filled
                  </span>
                )}
              </div>

              {/* Critical Escalation / ABSTAIN Safety Alert */}
              {hasCriticalAlert && (
                <div
                  role="alert"
                  className={cn(
                    'rounded-panel border p-3.5',
                    extraction?.safety.abstain && !extraction?.safety.critical_override && sanity.criticalReasons.length === 0
                      ? 'border-violet-300 bg-violet-50/80 text-violet-950'
                      : 'border-red-300 bg-red-50/85 text-red-950',
                  )}
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control',
                          extraction?.safety.abstain && !extraction?.safety.critical_override && sanity.criticalReasons.length === 0
                            ? 'bg-violet-600 text-white'
                            : 'bg-red-600 text-white',
                        )}
                      >
                        {extraction?.safety.abstain && !extraction?.safety.critical_override && sanity.criticalReasons.length === 0 ? (
                          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Siren className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="text-xs">
                        <p className="font-bold uppercase tracking-wide">
                          {extraction?.safety.critical_override || sanity.criticalReasons.length > 0
                            ? 'Escalate to Emergency — Critical Rule Triggered'
                            : 'Cannot Assess — Escalate to Emergency'}
                        </p>
                        <ul className="mt-1 space-y-0.5 text-[11px] leading-relaxed">
                          {sanity.criticalReasons.map((r) => (
                            <li key={r}>• {r}</li>
                          ))}
                          {extraction?.safety.triggers.map((t) => (
                            <li key={t.code}>• Level {t.level}: {t.rule} ({t.value})</li>
                          ))}
                          {extraction?.safety.rule_flag_labels.map((lbl) => (
                            <li key={lbl}>• Red flag: {lbl}</li>
                          ))}
                          {extraction?.safety.abstain && extraction.safety.abstain_reason && (
                            <li>• {extraction.safety.abstain_reason}</li>
                          )}
                        </ul>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onEscalateNow()}
                      disabled={escalating || submitting}
                      className="btn-danger shrink-0 !px-3 !py-2 text-xs"
                    >
                      {escalating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Siren className="h-3.5 w-3.5" aria-hidden="true" />}
                      Escalate to Emergency
                    </button>
                  </div>
                </div>
              )}

              {/* Demographics */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="label text-xs" htmlFor="vi-age-years">
                    Age (yr) <span className="text-red-500">*</span>
                    {aiBadge('age_years')}
                  </label>
                  <input
                    id="vi-age-years"
                    type="number"
                    min={0}
                    max={120}
                    value={form.age_years}
                    onChange={(e) => setField('age_years', e.target.value)}
                    placeholder="e.g. 58"
                    className={cn(
                      'input !py-2 text-xs',
                      isHighlighted('age_years') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                      fieldErrors.age_years && 'border-red-400',
                    )}
                  />
                  {fieldErrors.age_years && <p className="mt-1 text-[10px] font-medium text-red-600">{fieldErrors.age_years}</p>}
                </div>

                <div>
                  <label className="label text-xs" htmlFor="vi-age-months">
                    Months {aiBadge('age_months')}
                  </label>
                  <input
                    id="vi-age-months"
                    type="number"
                    min={0}
                    max={35}
                    disabled={!isChildUnderTwo}
                    value={form.age_months}
                    onChange={(e) => setField('age_months', e.target.value)}
                    placeholder={isChildUnderTwo ? '0–35' : '< 2 yr only'}
                    className={cn(
                      'input !py-2 text-xs',
                      isHighlighted('age_months') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                      fieldErrors.age_months && 'border-red-400',
                    )}
                  />
                </div>

                <div>
                  <span className="label text-xs" id="vi-sex-label">
                    Sex <span className="text-red-500">*</span>
                    {aiBadge('sex')}
                  </span>
                  <div
                    role="group"
                    aria-labelledby="vi-sex-label"
                    className={cn(
                      'flex rounded-control border bg-white p-0.5',
                      isHighlighted('sex') ? 'border-teal-500 ring-2 ring-teal-400/40' : fieldErrors.sex ? 'border-red-400' : 'border-slate-300',
                    )}
                  >
                    {[
                      { value: 'F', label: 'F' },
                      { value: 'M', label: 'M' },
                      { value: 'Other', label: 'Other' },
                    ].map((opt) => {
                      const active = form.sex === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setField('sex', opt.value)}
                          className={cn(
                            'flex-1 rounded-[5px] py-1.5 text-xs font-semibold transition-colors',
                            active ? 'bg-navy-950 text-white' : 'text-slate-600 hover:bg-slate-100',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.sex && <p className="mt-1 text-[10px] font-medium text-red-600">{fieldErrors.sex}</p>}
                </div>

                <div>
                  <label className="label text-xs" htmlFor="vi-pregnant">
                    Pregnant {aiBadge('pregnant')}
                  </label>
                  <select
                    id="vi-pregnant"
                    disabled={!showPregnancy}
                    value={form.pregnant}
                    onChange={(e) => setField('pregnant', e.target.value)}
                    className={cn(
                      'input !py-2 text-xs',
                      isHighlighted('pregnant') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  >
                    <option value="">{showPregnancy ? 'Select' : 'F 15–49 only'}</option>
                    <option value="Y">Yes (Y)</option>
                    <option value="N">No (N)</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
              </div>

              {/* Arrival mode */}
              <div>
                <span className="label text-xs" id="vi-arrival-label">
                  Arrival mode {aiBadge('arrival_mode')}
                </span>
                <div
                  role="group"
                  aria-labelledby="vi-arrival-label"
                  className={cn(
                    'grid grid-cols-3 gap-2',
                    isHighlighted('arrival_mode') && 'rounded-control ring-2 ring-teal-400/40 p-0.5',
                  )}
                >
                  {[
                    { value: 'walk-in', label: 'Walk-in' },
                    { value: 'brought by family', label: 'Brought by family' },
                    { value: 'ambulance-referred', label: 'Ambulance / referred' },
                  ].map((m) => {
                    const selected = form.arrival_mode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setField('arrival_mode', m.value)}
                        className={cn(
                          'flex items-center justify-center gap-1 rounded-control border px-2 py-2 text-[11px] font-semibold transition-colors',
                          selected ? 'border-navy-950 bg-navy-950 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
                        )}
                      >
                        {selected && <Check className="h-3 w-3 text-teal-300" aria-hidden="true" />}
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Vitals with inline sanity checks */}
              <div className="grid gap-3 sm:grid-cols-5">
                <div>
                  <label className="label text-xs" htmlFor="vi-sbp">
                    Sys BP {aiBadge('bp_systolic')}
                  </label>
                  <input
                    id="vi-sbp"
                    type="number"
                    value={form.bp_systolic}
                    onChange={(e) => setField('bp_systolic', e.target.value)}
                    placeholder="mmHg"
                    className={cn(
                      'input !py-2 text-xs',
                      sanity.hints.bp?.tone === 'red' && 'border-red-400 bg-red-50/40',
                      sanity.hints.bp?.tone === 'amber' && 'border-amber-400 bg-amber-50/40',
                      !sanity.hints.bp && isHighlighted('bp_systolic') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="vi-dbp">
                    Dia BP {aiBadge('bp_diastolic')}
                  </label>
                  <input
                    id="vi-dbp"
                    type="number"
                    value={form.bp_diastolic}
                    onChange={(e) => setField('bp_diastolic', e.target.value)}
                    placeholder="mmHg"
                    className={cn(
                      'input !py-2 text-xs',
                      sanity.hints.bp?.tone === 'red' && 'border-red-400 bg-red-50/40',
                      sanity.hints.bp?.tone === 'amber' && 'border-amber-400 bg-amber-50/40',
                      !sanity.hints.bp && isHighlighted('bp_diastolic') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="vi-pulse">
                    Pulse {aiBadge('pulse_bpm')}
                  </label>
                  <input
                    id="vi-pulse"
                    type="number"
                    value={form.pulse_bpm}
                    onChange={(e) => setField('pulse_bpm', e.target.value)}
                    placeholder="/min"
                    className={cn(
                      'input !py-2 text-xs',
                      sanity.hints.pulse?.tone === 'red' && 'border-red-400 bg-red-50/40',
                      sanity.hints.pulse?.tone === 'amber' && 'border-amber-400 bg-amber-50/40',
                      !sanity.hints.pulse && isHighlighted('pulse_bpm') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="vi-temp">
                    Temp °C {aiBadge('temp_c')}
                  </label>
                  <input
                    id="vi-temp"
                    type="number"
                    step="0.1"
                    value={form.temp_c}
                    onChange={(e) => setField('temp_c', e.target.value)}
                    placeholder="°C"
                    className={cn(
                      'input !py-2 text-xs',
                      sanity.hints.temp?.tone === 'red' && 'border-red-400 bg-red-50/40',
                      (sanity.hints.temp?.tone === 'amber' || fWarning) && 'border-amber-400 bg-amber-50/40',
                      !sanity.hints.temp && !fWarning && isHighlighted('temp_c') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="vi-spo2">
                    SpO₂ % {aiBadge('spo2_pct')}
                  </label>
                  <input
                    id="vi-spo2"
                    type="number"
                    value={form.spo2_pct}
                    onChange={(e) => setField('spo2_pct', e.target.value)}
                    placeholder="%"
                    className={cn(
                      'input !py-2 text-xs',
                      sanity.hints.spo2?.tone === 'red' && 'border-red-400 bg-red-50/40',
                      sanity.hints.spo2?.tone === 'amber' && 'border-amber-400 bg-amber-50/40',
                      !sanity.hints.spo2 && isHighlighted('spo2_pct') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
              </div>

              {/* Inline vital sanity warning badges */}
              {(Object.keys(sanity.hints).length > 0 || fWarning) && (
                <div className="space-y-1.5">
                  {sanity.hints.bp && (
                    <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-control border px-3 py-1.5 text-[11px] font-medium', sanity.hints.bp.tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800')}>
                      <span className="inline-flex items-center gap-1.5">
                        <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {sanity.hints.bp.text}
                      </span>
                      {(numOrNull(form.bp_systolic) === 0 || numOrNull(form.bp_diastolic) === 0) && (
                        <button
                          type="button"
                          onClick={() => { setField('bp_systolic', ''); setField('bp_diastolic', ''); }}
                          className="rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100"
                        >
                          Clear BP 0
                        </button>
                      )}
                    </div>
                  )}
                  {sanity.hints.spo2 && (
                    <div className={cn('flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-[11px] font-medium', sanity.hints.spo2.tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800')}>
                      <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {sanity.hints.spo2.text}
                    </div>
                  )}
                  {sanity.hints.temp && (
                    <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-control border px-3 py-1.5 text-[11px] font-medium', sanity.hints.temp.tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800')}>
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {sanity.hints.temp.text}
                      </span>
                      {sanity.hints.temp.canConvertF !== undefined && (
                        <button
                          type="button"
                          onClick={() => setField('temp_c', String(sanity.hints.temp!.canConvertF))}
                          className="rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100"
                        >
                          Convert to {sanity.hints.temp.canConvertF}°C
                        </button>
                      )}
                    </div>
                  )}
                  {!sanity.hints.temp && fWarning && (
                    <div className="flex items-center gap-1.5 rounded-control border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {fWarning.message}
                    </div>
                  )}
                  {sanity.hints.pulse && (
                    <div className={cn('flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-[11px] font-medium', sanity.hints.pulse.tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800')}>
                      <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {sanity.hints.pulse.text}
                    </div>
                  )}
                </div>
              )}

              {/* Chief Complaint */}
              <div>
                <label className="label text-xs" htmlFor="vi-complaint">
                  Chief complaint {aiBadge('chief_complaint')}
                </label>
                <textarea
                  id="vi-complaint"
                  rows={2}
                  value={form.chief_complaint}
                  onChange={(e) => setField('chief_complaint', e.target.value)}
                  placeholder="Normalized clinical complaint appears here…"
                  className={cn(
                    'input resize-y !py-2 text-xs leading-relaxed',
                    isHighlighted('chief_complaint') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                  )}
                />
              </div>

              {/* Known Conditions & Medications */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs" htmlFor="vi-conditions">
                    Known conditions {aiBadge('known_conditions')}
                  </label>
                  <input
                    id="vi-conditions"
                    type="text"
                    value={form.known_conditions}
                    onChange={(e) => setField('known_conditions', e.target.value)}
                    placeholder="e.g. sugar; BP"
                    className={cn(
                      'input !py-2 text-xs',
                      isHighlighted('known_conditions') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="vi-meds">
                    Current medications {aiBadge('current_medications')}
                  </label>
                  <input
                    id="vi-meds"
                    type="text"
                    value={form.current_medications}
                    onChange={(e) => setField('current_medications', e.target.value)}
                    placeholder="e.g. metformin 500; Amlochand 5"
                    className={cn(
                      'input !py-2 text-xs',
                      isHighlighted('current_medications') && 'border-teal-500 bg-teal-50/30 ring-2 ring-teal-400/40',
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Human-in-the-loop confirmation footer */}
            <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                Clinician-assisting draft — verify all vitals and symptoms before confirming.
              </p>
              <button
                type="submit"
                disabled={submitting || escalating}
                className="btn-primary shrink-0 !py-2.5 !px-4 text-xs"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Running triage…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Review &amp; Run Triage <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </SectionCard>
    </div>
  );
}
