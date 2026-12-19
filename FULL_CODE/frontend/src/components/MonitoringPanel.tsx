import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity, AlertTriangle, ArrowDown, ArrowUp, Clock, HeartPulse, Loader2,
  Minus, RefreshCw, Siren, Sparkles, TrendingDown,
} from 'lucide-react';
import { api } from '../lib/api';
import { cn, formatDateTime, formatTime } from '../lib/format';
import type { MonitoringState, VitalReadingItem } from '../lib/types';
import { useToast } from './Toast';

interface MonitoringPanelProps {
  visitId: string;
  monitoring?: MonitoringState | null;
  onUpdated?: () => void;
  compact?: boolean;
}

function toStr(v: number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v);
}

function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function MonitoringPanel({ visitId, monitoring, onUpdated, compact = false }: MonitoringPanelProps) {
  const toast = useToast();
  const latest = monitoring?.latest_comparison || null;
  const seedVitals = latest?.current_vitals || monitoring?.baseline_vitals;

  const [form, setForm] = useState({
    bp_systolic: toStr(seedVitals?.sbp),
    bp_diastolic: toStr(seedVitals?.dbp),
    pulse_bpm: toStr(seedVitals?.hr),
    temp_c: toStr(seedVitals?.temp),
    spo2_pct: toStr(seedVitals?.spo2),
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [reassessing, setReassessing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    const src = monitoring?.latest_comparison?.current_vitals || monitoring?.baseline_vitals;
    if (!src) return;
    setForm((prev) => ({
      ...prev,
      bp_systolic: toStr(src.sbp),
      bp_diastolic: toStr(src.dbp),
      pulse_bpm: toStr(src.hr),
      temp_c: toStr(src.temp),
      spo2_pct: toStr(src.spo2),
    }));
  }, [monitoring?.latest_comparison?.id, monitoring?.visit_id]);

  async function recordVitals(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ reading: VitalReadingItem }>(`/api/patients/${encodeURIComponent(visitId)}/vitals`, {
        method: 'POST',
        body: JSON.stringify({
          bp_systolic: numOrNull(form.bp_systolic),
          bp_diastolic: numOrNull(form.bp_diastolic),
          pulse_bpm: numOrNull(form.pulse_bpm),
          temp_c: numOrNull(form.temp_c),
          spo2_pct: numOrNull(form.spo2_pct),
          notes: form.notes.trim(),
          auto_reassess: false,
        }),
      });
      setForm((f) => ({ ...f, notes: '' }));
      if (res.reading.deterioration_detected) {
        toast.error(
          'Deterioration detected — reassess now',
          res.reading.escalation_reasons[0] || 'Patient vitals worsened while waiting.',
        );
      } else {
        toast.success('Updated vitals recorded', 'Compared against previous readings — no deterioration detected.');
      }
      onUpdated?.();
    } catch (err) {
      toast.error('Could not save vitals', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function runReassessment() {
    setReassessing(true);
    try {
      const reasons = latest?.escalation_reasons?.join('; ') || 'Updated vitals reassessment';
      const res = await api<{ assessment: { triage_level: string; level_name: string } }>(
        `/api/patients/${encodeURIComponent(visitId)}/reassess`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: reasons,
            escalate: Boolean(latest?.deterioration_detected && latest.severity === 'critical'),
          }),
        },
      );
      toast.success(
        'Patient reassessed',
        `Updated priority: Level ${res.assessment.triage_level} (${res.assessment.level_name})`,
      );
      onUpdated?.();
    } catch (err) {
      toast.error('Reassessment failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setReassessing(false);
    }
  }

  const lastAssessLabel = monitoring?.last_assessment_at
    ? formatDateTime(monitoring.last_assessment_at)
    : 'Not yet assessed';

  return (
    <div className="space-y-4">
      {/* Header metadata: Time of last assessment & current priority */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <Clock className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            Last assessment: <strong className="text-navy-950 tabular">{lastAssessLabel}</strong>
          </span>
          {monitoring && (
            <span className="border-l border-slate-300 pl-3 text-slate-500">
              Current priority: <strong className="text-navy-950">{monitoring.current_triage_level === 'ABSTAIN' ? 'ABSTAIN' : `Priority ${monitoring.current_triage_level}`}</strong>
            </span>
          )}
        </div>
        {monitoring && monitoring.readings.length > 0 && (
          <span className="badge border-slate-200 bg-white text-slate-700 tabular">
            {monitoring.readings.length} check{monitoring.readings.length === 1 ? '' : 's'} logged
          </span>
        )}
      </div>

      {/* Deterioration Alert Banner */}
      {latest?.deterioration_detected && (
        <div
          role="alert"
          className={cn(
            'rounded-panel border p-3.5',
            latest.severity === 'critical'
              ? 'border-red-300 bg-red-50/90 text-red-950'
              : 'border-amber-300 bg-amber-50/90 text-amber-950',
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2.5">
              <span
                className={cn(
                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-white',
                  latest.severity === 'critical' ? 'bg-red-600' : 'bg-amber-600',
                )}
              >
                {latest.severity === 'critical' ? <Siren className="h-4 w-4" aria-hidden="true" /> : <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
              </span>
              <div className="text-xs">
                <p className="font-bold uppercase tracking-wide">
                  {monitoring?.deterioration_active
                    ? 'Deterioration Detected — Immediate Reassessment Recommended'
                    : 'Previous Deterioration (Reassessed)'}
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Escalation reason{latest.escalation_reasons.length > 1 ? 's' : ''}:
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] font-medium">
                  {latest.escalation_reasons.map((reason) => (
                    <li key={reason}>• {reason}</li>
                  ))}
                </ul>
              </div>
            </div>
            {monitoring?.deterioration_active && (
              <button
                type="button"
                onClick={() => void runReassessment()}
                disabled={reassessing}
                className="btn-danger shrink-0 !px-3 !py-2 text-xs"
              >
                {reassessing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Reassessing…
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Reassess with AI Now
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Previous vs Current Vital Readings & Changes Over Time */}
      {latest && latest.deltas.changes && (
        <div className="rounded-panel border border-slate-200 overflow-hidden bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-950">
              <TrendingDown className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Vital comparison (previous vs current)
            </span>
            <span className="text-[11px] text-slate-500 tabular">
              {latest.previous_vitals.recorded_at ? `Prev ${formatTime(latest.previous_vitals.recorded_at)}` : 'Baseline'}
              {' → '}
              Now {formatTime(latest.recorded_at)}
              {latest.deltas.elapsed_minutes !== null && ` (${latest.deltas.elapsed_minutes} min)`}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px]">
              <thead className="border-b border-slate-200 bg-slate-50/50">
                <tr>
                  <th className="table-head px-3.5 py-2">Vital</th>
                  <th className="table-head px-3 py-2 text-right">Previous reading</th>
                  <th className="table-head px-3 py-2 text-right">Current reading</th>
                  <th className="table-head px-3.5 py-2 text-right">Change over time</th>
                </tr>
              </thead>
              <tbody>
                {latest.deltas.changes.map((c) => {
                  const statusColor =
                    c.status === 'critical'
                      ? 'text-red-700 bg-red-50 border-red-200'
                      : c.status === 'warning'
                        ? 'text-amber-800 bg-amber-50 border-amber-200'
                        : c.status === 'improved'
                          ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                          : 'text-slate-600 bg-slate-50 border-slate-200';
                  return (
                    <tr key={c.vital} className="border-b border-slate-100 last:border-0 text-xs">
                      <td className="px-3.5 py-2 font-medium text-navy-950">{c.label}</td>
                      <td className="px-3 py-2 text-right text-slate-500 tabular">
                        {c.previous !== null ? `${c.previous} ${c.unit}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-navy-950 tabular">
                        {c.current !== null ? `${c.current} ${c.unit}` : '—'}
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular', statusColor)}>
                          {c.direction === 'up' && <ArrowUp className="h-3 w-3" aria-hidden="true" />}
                          {c.direction === 'down' && <ArrowDown className="h-3 w-3" aria-hidden="true" />}
                          {c.direction === 'unchanged' && <Minus className="h-3 w-3" aria-hidden="true" />}
                          {c.delta_display}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {latest.notes && (
            <div className="border-t border-slate-100 bg-slate-50/60 px-3.5 py-2 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-700">Nurse note:</span> {latest.notes}
            </div>
          )}
        </div>
      )}

      {/* Record Updated Vitals Form */}
      <form onSubmit={recordVitals} className="rounded-panel border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4 text-teal-600" aria-hidden="true" />
            <p className="text-xs font-semibold text-navy-950">Record updated vital signs</p>
          </div>
          {!compact && (
            <button
              type="button"
              onClick={() => {
                const baseSbp = seedVitals?.sbp ?? 120;
                const baseHr = seedVitals?.hr ?? 84;
                const baseSpo2 = seedVitals?.spo2 ?? 97;
                setForm({
                  bp_systolic: String(Math.max(76, Math.round(baseSbp - 32))),
                  bp_diastolic: String(Math.max(50, Math.round((seedVitals?.dbp ?? 78) - 18))),
                  pulse_bpm: String(Math.min(148, Math.round(baseHr + 36))),
                  temp_c: String(seedVitals?.temp ?? 38.4),
                  spo2_pct: String(Math.min(89, Math.max(82, Math.round(baseSpo2 - 8)))),
                  notes: 'Repeat check while waiting: breathlessness and diaphoresis.',
                });
              }}
              className="rounded-control border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
            >
              Simulate deterioration
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div>
            <label className="label !mb-1 text-[11px]" htmlFor={`mon-sbp-${visitId}`}>Sys BP</label>
            <input
              id={`mon-sbp-${visitId}`}
              type="number"
              value={form.bp_systolic}
              onChange={(e) => setForm((f) => ({ ...f, bp_systolic: e.target.value }))}
              placeholder="mmHg"
              className="input !py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="label !mb-1 text-[11px]" htmlFor={`mon-dbp-${visitId}`}>Dia BP</label>
            <input
              id={`mon-dbp-${visitId}`}
              type="number"
              value={form.bp_diastolic}
              onChange={(e) => setForm((f) => ({ ...f, bp_diastolic: e.target.value }))}
              placeholder="mmHg"
              className="input !py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="label !mb-1 text-[11px]" htmlFor={`mon-hr-${visitId}`}>Pulse</label>
            <input
              id={`mon-hr-${visitId}`}
              type="number"
              value={form.pulse_bpm}
              onChange={(e) => setForm((f) => ({ ...f, pulse_bpm: e.target.value }))}
              placeholder="/min"
              className="input !py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="label !mb-1 text-[11px]" htmlFor={`mon-temp-${visitId}`}>Temp °C</label>
            <input
              id={`mon-temp-${visitId}`}
              type="number"
              step="0.1"
              value={form.temp_c}
              onChange={(e) => setForm((f) => ({ ...f, temp_c: e.target.value }))}
              placeholder="°C"
              className="input !py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="label !mb-1 text-[11px]" htmlFor={`mon-spo2-${visitId}`}>SpO₂ %</label>
            <input
              id={`mon-spo2-${visitId}`}
              type="number"
              value={form.spo2_pct}
              onChange={(e) => setForm((f) => ({ ...f, spo2_pct: e.target.value }))}
              placeholder="%"
              className="input !py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            placeholder="Optional nurse observation while waiting (e.g. dizzy, sweating)…"
            className="input flex-1 !py-1.5 text-xs"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" disabled={saving} className="btn-primary !px-3.5 !py-2 text-xs">
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Comparing…
                </>
              ) : (
                <>
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" /> Record &amp; Compare
                </>
              )}
            </button>
            {!latest?.deterioration_detected && (
              <button
                type="button"
                onClick={() => void runReassessment()}
                disabled={reassessing}
                className="btn-secondary !px-3 !py-2 text-xs"
                title="Re-run AI triage using the latest vitals"
              >
                {reassessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                Reassess
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Previous Checkpoints Log */}
      {monitoring && monitoring.readings.length > 1 && (
        <div>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="text-[11px] font-semibold text-teal-700 hover:underline"
          >
            {showHistory ? 'Hide' : 'Show'} all {monitoring.readings.length} monitoring checks
          </button>
          {showHistory && (
            <div className="mt-2 space-y-1.5">
              {monitoring.readings.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-navy-950 tabular">{formatTime(r.recorded_at)}</span>
                    <span className="text-slate-600 tabular">
                      BP {r.current_vitals.sbp ?? '—'}/{r.current_vitals.dbp ?? '—'} · HR {r.current_vitals.hr ?? '—'} · T {r.current_vitals.temp ?? '—'}°C · SpO₂ {r.current_vitals.spo2 ?? '—'}%
                    </span>
                  </div>
                  {r.deterioration_detected ? (
                    <span className="badge border-red-200 bg-red-50 text-red-700">Deterioration</span>
                  ) : (
                    <span className="badge border-emerald-200 bg-emerald-50 text-emerald-700">Stable</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
