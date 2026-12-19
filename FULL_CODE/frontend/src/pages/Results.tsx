import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Clock,
  History, Loader2, PencilLine, ShieldAlert, ShieldCheck, Sparkles, Stethoscope,
  UserRound, UserRoundCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import type { Assessment, PatientDetail } from '../lib/types';
import { cn, formatDateTime, formatTime, levelTheme, pct, sexLabel, statusStyle } from '../lib/format';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { EmptyState, ErrorState, LevelBadge, LoadingState, Notice, SectionCard, StatusBadge } from '../components/ui';
import {
  ExplanationCard, NurseStatusPanel, OverrideBanner, ProbabilityPanel, RedFlagsPanel,
  ResultHero, RuleTriggersPanel, VitalsPanel,
} from '../components/TriagePanels';
import { MonitoringPanel } from '../components/MonitoringPanel';

const DEPARTMENTS = [
  'General Medicine', 'Paediatrics', 'Obstetrics & Gynaecology', 'General Surgery', 'Orthopaedics', 'ENT',
  'Ophthalmology', 'Dermatology', 'Psychiatry', 'Dental', 'Cardiology', 'Pulmonology/Chest & TB', 'Emergency/Casualty',
];

export function Results() {
  const { visitId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [detail, setDetail] = useState<PatientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [overrideForm, setOverrideForm] = useState({ triage_level: 4, department: 'General Medicine', reason: '' });
  const [escalateReason, setEscalateReason] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [animateTag, setAnimateTag] = useState(false);
  const tagAnimated = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<PatientDetail>(`/api/patients/${encodeURIComponent(visitId)}`);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this patient.');
    } finally {
      setLoading(false);
    }
  }, [visitId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (loading || !detail || tagAnimated.current) return;
    tagAnimated.current = true;
    setAnimateTag(true);
    const t = window.setTimeout(() => setAnimateTag(false), 700);
    return () => window.clearTimeout(t);
  }, [loading, detail]);

  const assessment: Assessment | null = useMemo(() => {
    if (!detail) return null;
    const wanted = Number(searchParams.get('assessment'));
    if (wanted) {
      const found = detail.assessments.find((a) => a.id === wanted);
      if (found) return found;
    }
    return detail.latest_assessment;
  }, [detail, searchParams]);

  const category = assessment?.abstain && assessment?.nurse_level === null ? 'ABSTAIN' : String(assessment?.effective_level ?? assessment?.final_level ?? 'Pending');
  const theme = levelTheme(category);
  const reviewed = assessment?.status === 'confirmed' || assessment?.status === 'overridden';
  const canAct = !!assessment && !reviewed;
  const alreadyEmergencyHandled =
    !!assessment &&
    (assessment.effective_level ?? 99) <= 2 &&
    (assessment.status === 'escalated' || assessment.status === 'confirmed' || assessment.status === 'overridden') &&
    !detail?.monitoring?.deterioration_active;

  function openOverride() {
    if (!assessment) return;
    const level = assessment.effective_level || assessment.final_level || 4;
    setOverrideForm({
      triage_level: level,
      department: level <= 2 ? 'Emergency/Casualty' : (assessment.effective_department || 'General Medicine'),
      reason: '',
    });
    setOverrideOpen(true);
  }

  async function runAnalysis() {
    setAnalyzing(true);
    try {
      await api(`/api/patients/${encodeURIComponent(visitId)}/analyze`, { method: 'POST' });
      toast.success('AI triage complete', 'The assessment is ready for nurse review.');
      await load();
    } catch (err) {
      toast.error('Analysis failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function confirm() {
    if (!assessment) return;
    setActionLoading('confirm');
    try {
      await api(`/api/assessments/${assessment.id}/confirm`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Triage confirmed', 'The recommendation is now the nurse-confirmed plan.');
      if (assessment.status === 'escalated') {
        navigate('/queue');
        return;
      }
      await load();
    } catch (err) {
      toast.error('Could not confirm', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  async function submitOverride() {
    if (!assessment) return;
    if (overrideForm.reason.trim().length < 3) {
      toast.error('Reason required', 'Write a short clinical reason for the override.');
      return;
    }
    setActionLoading('override');
    try {
      await api(`/api/assessments/${assessment.id}/override`, {
        method: 'POST',
        body: JSON.stringify({
          triage_level: overrideForm.triage_level,
          department: overrideForm.triage_level <= 2 ? 'Emergency/Casualty' : overrideForm.department,
          reason: overrideForm.reason.trim(),
        }),
      });
      toast.success('Recommendation overridden', 'The nurse decision is recorded in the audit trail.');
      setOverrideOpen(false);
      await load();
    } catch (err) {
      toast.error('Could not override', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  async function submitEscalate() {
    if (!assessment) return;
    setActionLoading('escalate');
    try {
      await api(`/api/assessments/${assessment.id}/escalate`, {
        method: 'POST',
        body: JSON.stringify({ reason: escalateReason.trim() || 'Escalated to Emergency/Casualty for immediate review.', target: 'nurse' }),
      });
      toast.success('Escalated to Emergency', 'Patient moved to Priority 2 (Emergency/Casualty) at the top of the queue.');
      setEscalateOpen(false);
      setEscalateReason('');
      await load();
    } catch (err) {
      toast.error('Could not escalate', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  if (loading) return <div className="space-y-5"><div className="skeleton h-48 w-full" /><div className="grid gap-5 lg:grid-cols-3"><div className="skeleton h-80 lg:col-span-2" /><div className="skeleton h-80" /></div><LoadingState rows={2} /></div>;
  if (error || !detail) return <ErrorState message={error || 'Patient not found.'} onRetry={() => void load()} />;

  const patient = detail.patient;
  const queue = detail.queue_item;

  return (
    <div>
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/queue')} className="btn-secondary !p-2.5" aria-label="Back to queue"><ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1><span className="visit-chip !px-2 !py-1 font-mono text-[15px] font-semibold">{patient.visit_id}</span></h1>
              {assessment && <StatusBadge status={assessment.status} />}
              {assessment?.abstain && <span className="badge border-violet-200 bg-violet-50 text-violet-700">ABSTAIN</span>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>{patient.age_display}</span>
              <span className="border-l border-slate-300 pl-2">{sexLabel(patient.sex)}</span>
              <span className="border-l border-slate-300 pl-2 capitalize">{patient.arrival_mode}</span>
              <span className="border-l border-slate-300 pl-2 tabular">arrived {formatTime(patient.arrival_ts)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => navigate('/register')} className="btn-secondary !px-3 !py-2 text-xs"><Sparkles className="h-3.5 w-3.5" /> New patient</button>
          <button onClick={() => navigate('/queue')} className="btn-secondary !px-3 !py-2 text-xs"><History className="h-3.5 w-3.5" /> Queue</button>
        </div>
      </div>

      {!assessment ? (
        <div className="card p-8">
          <EmptyState
            art="clipboard"
            title="This patient has not been assessed"
            message="Run the AI triage now. The result will be saved and sent to the nurse for confirmation."
            action={<button onClick={() => void runAnalysis()} disabled={analyzing} className="btn-primary">{analyzing ? <><Loader2 className="h-4 w-4 animate-spin" /> Analyzing…</> : <><Sparkles className="h-4 w-4" /> Analyze patient</>}</button>}
          />
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[1fr_350px]">
          <div className="space-y-4">
            <ResultHero
              category={category}
              department={assessment.effective_department || assessment.department}
              confidence={assessment.confidence}
              abstain={assessment.abstain}
              target={theme.target}
              emergencyProbability={assessment.emergency_probability}
              mlLevel={assessment.ml_level}
              overrideApplied={assessment.override_applied}
              animate={animateTag}
            />

            <OverrideBanner
              abstain={assessment.abstain}
              overrideApplied={assessment.override_applied}
              emergencyOverride={assessment.rule_triggers.some((t) => t.level <= 2) && assessment.override_applied}
              redFlagOverride={!assessment.abstain && assessment.red_flags.length > 0 && (assessment.ml_level ?? 5) > 2}
              triggers={assessment.rule_triggers}
              status={assessment.override_status}
            />

            <ExplanationCard explanation={assessment.explanation} reasons={assessment.level_reasons} />

            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Vital signs" subtitle="Cleaned values used by the safety layer" bodyClassName="p-4 sm:p-5">
                <VitalsPanel vitals={assessment.vitals} warnings={assessment.vital_warnings} summary={assessment.vitals_summary} />
              </SectionCard>
              <SectionCard title="Model probabilities" subtitle="Five-level XGBoost output before safety rules" bodyClassName="p-4 sm:p-5">
                <ProbabilityPanel probabilities={assessment.probabilities} finalLevel={assessment.final_level} abstain={assessment.abstain} />
              </SectionCard>
            </div>

            <SectionCard
              title="Continuous monitoring while waiting"
              subtitle="Record updated vital signs to compare against previous readings and detect deterioration"
              action={detail.monitoring?.deterioration_active ? <span className="badge border-red-200 bg-red-50 text-red-700">Deterioration alert</span> : undefined}
              bodyClassName="p-4 sm:p-5"
            >
              <MonitoringPanel visitId={patient.visit_id} monitoring={detail.monitoring} onUpdated={() => void load()} />
            </SectionCard>

            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Red flags" subtitle="Detected by the model and high-precision safety rules" bodyClassName="p-4 sm:p-5">
                <RedFlagsPanel details={assessment.red_flag_details} codes={assessment.red_flags} abstain={assessment.abstain} />
              </SectionCard>
              <SectionCard title="Hard-coded rule layer" subtitle="Critical-vital rules from primer section 8" bodyClassName="p-4 sm:p-5">
                <RuleTriggersPanel triggers={assessment.rule_triggers} status={assessment.override_status} />
              </SectionCard>
            </div>

            <SectionCard title="Assessment audit" subtitle="Model version and timing for this recommendation" bodyClassName="p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['ML level', assessment.ml_level ? `Level ${assessment.ml_level}` : '—'],
                  ['Final level', assessment.abstain ? 'ABSTAIN' : `Level ${assessment.final_level}`],
                  ['Confidence', pct(assessment.confidence, 1)],
                  ['Inference time', `${Math.round(assessment.assessment_ms)} ms`],
                  ['Model', assessment.model_version],
                  ['Assessed', formatDateTime(assessment.created_at)],
                  ['ML department', assessment.ml_department || '—'],
                  ['Effective department', assessment.effective_department || 'Unassigned'],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-control border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                    <p className="text-[11px] font-medium text-slate-500">{label}</p>
                    <p className="mt-1 truncate text-xs font-semibold text-navy-950 tabular" title={String(value)}>{value}</p>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <aside className="space-y-4 xl:sticky xl:top-[92px] xl:self-start">
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3.5">
                <div className="flex items-center gap-2"><UserRound className="h-4 w-4 text-teal-600" /><h2 className="text-sm font-bold text-navy-950">Patient snapshot</h2></div>
              </div>
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="visit-chip">{patient.visit_id}</span>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                      <span>{patient.age_display}</span>
                      <span className="border-l border-slate-300 pl-1.5">{sexLabel(patient.sex)}</span>
                      {patient.pregnant === 'Y' && <span className="border-l border-slate-300 pl-1.5">pregnant</span>}
                    </p>
                  </div>
                  <LevelBadge category={category} />
                </div>
                <div className="rounded-control border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs font-medium text-slate-500">Chief complaint</p>
                  <p className="mt-1 max-w-prose text-xs leading-relaxed text-slate-700">{patient.chief_complaint || 'No complaint recorded.'}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-control border border-slate-200 px-2.5 py-2"><p className="text-[11px] text-slate-500">Arrival</p><p className="mt-0.5 font-semibold text-slate-700 tabular">{formatTime(patient.arrival_ts)}</p></div>
                  <div className="rounded-control border border-slate-200 px-2.5 py-2"><p className="text-[11px] text-slate-500">Waiting</p><p className={cn('mt-0.5 font-semibold tabular', queue.waiting_minutes > 30 ? 'text-orange-600' : 'text-slate-700')}>{queue.waiting_display}</p></div>
                  <div className="rounded-control border border-slate-200 px-2.5 py-2"><p className="text-[11px] text-slate-500">Mode</p><p className="mt-0.5 font-semibold capitalize text-slate-700">{patient.arrival_mode}</p></div>
                  <div className="rounded-control border border-slate-200 px-2.5 py-2"><p className="text-[11px] text-slate-500">Department</p><p className="mt-0.5 truncate font-semibold text-slate-700">{assessment.effective_department || 'Unassigned'}</p></div>
                </div>
                {(patient.known_conditions || patient.current_medications) && (
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 text-[11px]">
                    {patient.known_conditions && <p><span className="font-semibold text-slate-500">Conditions:</span> <span className="text-slate-700">{patient.known_conditions}</span></p>}
                    {patient.current_medications && <p><span className="font-semibold text-slate-500">Medicines:</span> <span className="text-slate-700">{patient.current_medications}</span></p>}
                  </div>
                )}
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3.5">
                <div className="flex items-center gap-2"><UserRoundCheck className="h-4 w-4 text-teal-600" /><h2 className="text-sm font-bold text-navy-950">Nurse intervention</h2></div>
              </div>
              <div className="p-4">
                <NurseStatusPanel
                  status={assessment.status}
                  nurseLevel={assessment.nurse_level}
                  nurseDepartment={assessment.nurse_department}
                  reviewedBy={assessment.reviewed_by}
                  reviewedAt={assessment.reviewed_at}
                  overrideReason={assessment.override_reason}
                  note={assessment.review_note}
                />
                <div className="mt-4 space-y-2">
                  <button
                    onClick={() => void confirm()}
                    disabled={!canAct || (assessment.abstain && assessment.nurse_level === null) || actionLoading === 'confirm'}
                    className="btn-primary w-full !py-2.5 text-xs"
                    title={assessment.abstain && assessment.nurse_level === null ? 'ABSTAIN cannot be confirmed. Assign a level via Override or escalate.' : undefined}
                  >
                    {actionLoading === 'confirm' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    {assessment.status === 'escalated' ? 'Confirm & Close' : 'Confirm triage'}
                  </button>
                  <button onClick={openOverride} disabled={!canAct} className="btn-secondary w-full !py-2.5 text-xs"><PencilLine className="h-4 w-4" /> Override recommendation</button>
                  <button onClick={() => setEscalateOpen(true)} disabled={!assessment || alreadyEmergencyHandled} className="btn-danger w-full !py-2.5 text-xs">
                    <ShieldAlert className="h-4 w-4" />
                    {assessment.status === 'escalated' && (assessment.effective_level ?? 99) <= 2 ? 'Escalated to Emergency' : 'Escalate to Emergency'}
                  </button>
                </div>
                {assessment.abstain && assessment.nurse_level === null && <p className="mt-2 text-[10px] leading-relaxed text-violet-700">ABSTAIN cannot be confirmed. Assign a level with Override, or escalate to Emergency.</p>}
                {reviewed && <p className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> This assessment has a final nurse decision.</p>}
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-center gap-2 text-amber-800"><ShieldCheck className="h-4 w-4" /><p className="text-[11px] font-bold">Clinician-assisting only</p></div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-amber-700">The AI recommendation is decision support, not a diagnosis. The nurse remains responsible for the final triage decision. Synthetic demo data.</p>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={overrideOpen}
        onClose={() => setOverrideOpen(false)}
        title="Override the AI recommendation"
        description="A clinical reason is required. The override is saved in the audit trail."
        footer={<><button onClick={() => setOverrideOpen(false)} className="btn-secondary">Cancel</button><button onClick={() => void submitOverride()} disabled={actionLoading === 'override'} className="btn-warning">{actionLoading === 'override' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PencilLine className="h-4 w-4" />} Save override</button></>}
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="override-level">New triage level</label>
              <div className="relative">
                <select id="override-level" className="input appearance-none pr-9" value={overrideForm.triage_level} onChange={(e) => {
                  const level = Number(e.target.value);
                  setOverrideForm((f) => ({ ...f, triage_level: level, department: level <= 2 ? 'Emergency/Casualty' : (f.department === 'Emergency/Casualty' ? 'General Medicine' : f.department) }));
                }}>
                  {[1, 2, 3, 4, 5].map((l) => <option key={l} value={l}>Level {l} · {levelTheme(l).name}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="override-department">Department</label>
              <div className="relative">
                <select id="override-department" className="input appearance-none pr-9" disabled={overrideForm.triage_level <= 2} value={overrideForm.triage_level <= 2 ? 'Emergency/Casualty' : overrideForm.department} onChange={(e) => setOverrideForm((f) => ({ ...f, department: e.target.value }))}>
                  {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              </div>
              {overrideForm.triage_level <= 2 && <p className="mt-1 text-[10px] text-slate-500">Level 1–2 always goes to Emergency/Casualty.</p>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="override-reason">Clinical reason <span className="text-red-500">*</span></label>
            <textarea id="override-reason" rows={4} className="input resize-y" value={overrideForm.reason} onChange={(e) => setOverrideForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Patient looks more unwell than the model suggests; repeat SpO₂ is 91% on room air." />
            <p className="hint">Required. Be specific enough for the next clinician to understand the decision.</p>
          </div>
          <Notice tone="amber">Overriding does not change the model. It records a nurse decision and updates the queue priority.</Notice>
        </div>
      </Modal>

      <Modal
        open={escalateOpen}
        onClose={() => setEscalateOpen(false)}
        title="Escalate to Emergency"
        description="Escalate this patient to Priority 2 (Emergency/Casualty) at the top of the queue."
        footer={<><button onClick={() => setEscalateOpen(false)} className="btn-secondary">Cancel</button><button onClick={() => void submitEscalate()} disabled={actionLoading === 'escalate'} className="btn-danger">{actionLoading === 'escalate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />} Escalate to Emergency</button></>}
      >
        <div>
          <label className="label" htmlFor="escalate-reason">Reason <span className="font-normal text-slate-400">(optional)</span></label>
          <textarea id="escalate-reason" rows={3} className="input resize-y" value={escalateReason} onChange={(e) => setEscalateReason(e.target.value)} placeholder="e.g. Patient looks unwell or deteriorating; escalate immediately to Emergency/Casualty." />
          <p className="hint">The patient will be marked “Escalated to Emergency” (Emergency/Casualty) and prioritized above routine cases.</p>
        </div>
      </Modal>
    </div>
  );
}
