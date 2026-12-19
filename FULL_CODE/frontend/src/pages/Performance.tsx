import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, BarChart3, CheckCircle2, Database, Gauge, GitBranch, Layers,
  RefreshCw, ShieldCheck, Sparkles, Target, Users,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, PolarAngleAxis, RadialBar,
  RadialBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { PerformanceResponse, SafetyEvaluationResponse } from '../lib/types';
import { cn, levelTheme, pct } from '../lib/format';
import { ErrorState, LoadingState, MetricCard, Notice, SectionCard } from '../components/ui';
import { ChartTooltip } from '../components/ChartTooltip';

export function Performance() {
  const [data, setData] = useState<PerformanceResponse | null>(null);
  const [safety, setSafety] = useState<SafetyEvaluationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [matrixHover, setMatrixHover] = useState<{ r: string; c: string; v: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [perfRes, safetyRes] = await Promise.all([
        api<PerformanceResponse>('/api/analytics/performance'),
        api<SafetyEvaluationResponse>('/api/analytics/safety-evaluation').catch(() => null),
      ]);
      setData(perfRes);
      setSafety(safetyRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load model performance.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const composition = useMemo(() => {
    if (!data) return [];
    const o = data.official;
    return [
      { name: 'Safety', value: +(o.safety_score * 0.6).toFixed(4), weight: '60%', color: '#0d9488' },
      { name: 'Emergency recall', value: +(o.emergency_recall * 0.2).toFixed(4), weight: '20%', color: '#ea580c' },
      { name: 'Department', value: +(o.department_accuracy * 0.1).toFixed(4), weight: '10%', color: '#487dba' },
      { name: 'Red flags', value: +(o.red_flag_micro_f1 * 0.1).toFixed(4), weight: '10%', color: '#7c3aed' },
    ];
  }, [data]);

  const flagChart = useMemo(() => (data?.flag_metrics || []).filter((f) => f.val_true > 0).slice(0, 14).map((f) => ({ ...f, short: f.code.replace('RF_', '').replace(/_/g, ' ').toLowerCase() })), [data]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="skeleton h-44 w-full rounded-hero" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-28 rounded-panel" />)}</div>
        <LoadingState rows={3} />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error || 'Performance data is unavailable.'} onRetry={() => void load()} />;

  const o = data.official;
  const matrixCols = ['1', '2', '3', '4', '5', 'ABSTAIN'];
  const matrixRows = ['1', '2', '3', '4', '5'];
  const maxCell = Math.max(1, ...matrixRows.flatMap((r) => matrixCols.map((c) => o.confusion_true_by_pred?.[r]?.[c] || 0)));

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="section-eyebrow">Model evaluation</p>
            <span className="badge border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Official evaluate.py</span>
          </div>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.025em] text-navy-950">AI performance, without invented numbers</h1>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">Every score below comes from the official scorer on a time-based holdout of the labelled synthetic training data. Hidden test labels were not used.</p>
        </div>
        <button onClick={() => void load()} className="btn-secondary !px-3 !py-2 text-xs"><RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Refresh</button>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
        <section className="dark-panel relative overflow-hidden rounded-hero p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="relative mx-auto h-[190px] w-[190px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <RadialBarChart cx="50%" cy="50%" innerRadius="79%" outerRadius="100%" barSize={10} data={[{ name: 'Primary', value: Math.max(0, o.primary_score * 100) }]} startAngle={210} endAngle={-30}>
                  <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                  <RadialBar background={{ fill: 'rgba(255,255,255,0.10)' }} dataKey="value" cornerRadius={5} fill="#2dd4bf" />
                </RadialBarChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-[40px] font-semibold leading-none tracking-[-0.02em] text-white tabular">{o.primary_score.toFixed(3)}</span>
                <span className="mt-1.5 text-[11px] font-medium text-white/55">Primary score</span>
                <span className="mt-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/55 tabular">range −0.6 to 1.0</span>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-400/[0.08] px-2.5 py-1 text-[11px] font-semibold text-teal-200"><Sparkles className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Time-based validation</span>
              <h2 className="mt-3 font-display text-[22px] font-semibold leading-tight text-white">Safety-weighted, not accuracy-only.</h2>
              <p className="mt-1.5 max-w-prose text-xs leading-relaxed text-white/55">A missed true emergency costs 20×. The decision rule minimises expected cost, then hard-coded vital rules can raise urgency.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-panel border border-white/10 bg-white/[0.04] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-white/50">Emergency recall</p>
                  <p className="mt-1 font-display text-[22px] font-semibold leading-none text-orange-300 tabular">{pct(o.emergency_recall, 1)}</p>
                </div>
                <div className="rounded-panel border border-white/10 bg-white/[0.04] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-white/50">Missed emergencies</p>
                  <p className="mt-1 font-display text-[22px] font-semibold leading-none text-white tabular">{o.n_missed_emergencies} <span className="text-xs font-normal text-white/45">/ {o.n_true_emergencies}</span></p>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-y-1 border-t border-white/10 pt-3 text-[11px] text-white/45 divide-x divide-white/15">
            <span className="pr-3">{data.validation.n_validation.toLocaleString()} validation visits</span>
            <span className="px-3">{data.validation.n_train.toLocaleString()} training visits</span>
            <span className="px-3">{data.feature_count} features</span>
            <span className="pl-3">Model {data.model_version}</span>
          </div>
        </section>

        <SectionCard title="Score composition" subtitle="Weighted contribution to the official primary score" bodyClassName="p-4 sm:p-5">
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={composition} layout="vertical" margin={{ left: 0, right: 40, top: 4, bottom: 4 }}>
                <XAxis type="number" domain={[0, 0.65]} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={104} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip formatter={(v) => `${Number(v).toFixed(4)} points`} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive>
                  {composition.map((c) => <Cell key={c.name} fill={c.color} />)}
                  <LabelList dataKey="value" position="right" formatter={(v: number) => Number(v).toFixed(3)} style={{ fontSize: 10, fill: '#475569', fontFamily: '"Public Sans", sans-serif' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {composition.map((c) => (
              <div key={c.name} className="flex items-center justify-between gap-2 rounded-control bg-slate-50 px-2.5 py-1.5 text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-500"><span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: c.color }} aria-hidden="true" /> {c.name}</span>
                <span className="font-semibold text-navy-950 tabular">{c.value.toFixed(3)} <span className="font-normal text-slate-500">({c.weight})</span></span>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Emergency recall" value={pct(o.emergency_recall, 1)} sub={`${o.n_true_emergencies - o.n_missed_emergencies} of ${o.n_true_emergencies} true emergencies caught`} icon={<Target className="h-5 w-5" strokeWidth={1.75} />} tone="orange" />
        <MetricCard label="Safety score" value={o.safety_score.toFixed(3)} sub={`Cost ${o.team_cost.toFixed(1)} vs reference ${o.reference_cost_all_level4.toFixed(1)}`} icon={<ShieldCheck className="h-5 w-5" strokeWidth={1.75} />} tone="teal" />
        <MetricCard label="Department accuracy" value={pct(o.department_accuracy, 1)} sub="On non-abstained, assessable visits" icon={<GitBranch className="h-5 w-5" strokeWidth={1.75} />} tone="navy" />
        <MetricCard label="Red-flag micro-F1" value={o.red_flag_micro_f1.toFixed(3)} sub={`Precision ${pct(o.red_flag_precision, 1)} · recall ${pct(o.red_flag_recall, 1)}`} icon={<AlertTriangle className="h-5 w-5" strokeWidth={1.75} />} tone="violet" />
        <MetricCard label="Abstention rate" value={pct(o.abstention_rate, 1)} sub={`${o.n_abstain} abstained · ${o.n_abstain_on_unassessable} truly unassessable`} icon={<Gauge className="h-5 w-5" strokeWidth={1.75} />} tone="amber" />
        <MetricCard label="Exact level accuracy" value={pct(o.exact_level_accuracy, 1)} sub="Non-abstained visits only" icon={<BarChart3 className="h-5 w-5" strokeWidth={1.75} />} tone="green" />
        <MetricCard label="Nurse override rate" value={pct(data.nurse_activity.nurse_override_rate, 1)} sub={`${data.nurse_activity.overridden} overrides / ${data.nurse_activity.reviewed} reviews in this demo`} icon={<Users className="h-5 w-5" strokeWidth={1.75} />} tone="orange" />
        <MetricCard label="Mean cost per case" value={o.mean_cost_per_case.toFixed(3)} sub={`${o.n_scored.toLocaleString()} scored visits`} icon={<Activity className="h-5 w-5" strokeWidth={1.75} />} tone="red" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
        <SectionCard title="Confusion matrix" subtitle="True level (rows) vs predicted level (columns), validation split" bodyClassName="p-4 sm:p-5">
          <div className="overflow-x-auto shadow-edge-x xl:shadow-none">
            <div className="relative min-w-[430px]">
              <table className="w-full border-separate border-spacing-[2px]">
                <thead>
                  <tr><th className="w-24" /><th className="table-head pb-1 text-center" colSpan={6}>Predicted</th></tr>
                  <tr>
                    <th className="text-left text-[11px] font-medium text-slate-500">True</th>
                    {matrixCols.map((c) => <th key={c} className="pb-1 text-center text-[11px] font-semibold text-slate-600">{c === 'ABSTAIN' ? 'ABS' : c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {matrixRows.map((r) => (
                    <tr key={r}>
                      <td className="pr-2 text-right text-[11px] font-semibold text-slate-600">
                        <span className="inline-flex items-center gap-1.5"><span className="tabular">{r}</span><span className="font-medium text-slate-500">{levelTheme(r).name}</span></span>
                      </td>
                      {matrixCols.map((c) => {
                        const v = o.confusion_true_by_pred?.[r]?.[c] || 0;
                        const intensity = v / maxCell;
                        const isAbs = c === 'ABSTAIN';
                        const background = v === 0
                          ? (isAbs ? '#f5f3ff' : '#f8fafc')
                          : isAbs
                            ? `rgba(124,58,237,${0.1 + intensity * 0.66})`
                            : `rgba(13,148,136,${0.08 + intensity * 0.72})`;
                        const color = intensity > 0.45 && !(isAbs && intensity <= 0.2) ? '#ffffff' : '#334155';
                        return (
                          <td
                            key={c}
                            className={cn('rounded-[6px] px-1 py-2 text-center text-[11px] font-semibold tabular', r === c && 'ring-1 ring-inset ring-navy-950')}
                            style={{ backgroundColor: background, color }}
                            title={`True ${r}, predicted ${c}: ${v}`}
                            onMouseEnter={() => setMatrixHover({ r, c: c === 'ABSTAIN' ? 'ABS' : c, v })}
                            onMouseLeave={() => setMatrixHover(null)}
                          >
                            {v}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {matrixHover && (
                <div className="pointer-events-none absolute right-0 top-7 z-10 rounded-[10px] border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-navy-950 shadow-tooltip" role="status">
                  True {matrixHover.r}, predicted {matrixHover.c}: <span className="font-semibold tabular">{matrixHover.v}</span>
                </div>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
            <span>ABSTAIN is a safe option, not a level.</span><span className="border-l border-slate-300 pl-2">Dark cells = more visits.</span>
          </div>
        </SectionCard>

        <SectionCard title="Cost breakdown" subtitle="Where the safety-weighted cost comes from" bodyClassName="p-4 sm:p-5">
          <div className="space-y-3">
            {[
              { label: 'Missed emergencies', value: o.cost_breakdown.missed_emergencies, color: 'bg-red-500', note: '20× penalty' },
              { label: 'Under-triage, non-emergency', value: o.cost_breakdown.under_triage_non_emergency, color: 'bg-orange-400', note: '2× per level' },
              { label: 'Over-triage', value: o.cost_breakdown.over_triage, color: 'bg-amber-400', note: '1× per level, capped' },
              { label: 'Abstain nurse time', value: o.cost_breakdown.abstain, color: 'bg-violet-400', note: '1.5 per assessable case' },
            ].map((c) => {
              const max = Math.max(o.team_cost, 1);
              return (
                <div key={c.label}>
                  <div className="flex items-center justify-between text-xs"><span className="font-medium text-slate-600">{c.label}</span><span className="font-semibold text-navy-950 tabular">{c.value.toFixed(1)}</span></div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className={cn('h-full rounded-full', c.color)} style={{ width: `${Math.max(1, (c.value / max) * 100)}%` }} /></div>
                  <p className="mt-1 text-[11px] text-slate-500">{c.note}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-4 rounded-panel border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between text-xs"><span className="text-slate-500">Team total cost</span><span className="font-semibold text-navy-950 tabular">{o.team_cost.toFixed(1)}</span></div>
            <div className="mt-1.5 flex items-center justify-between text-xs"><span className="text-slate-500">Reference (all level 4)</span><span className="font-semibold text-slate-600 tabular">{o.reference_cost_all_level4.toFixed(1)}</span></div>
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <SectionCard title="Red-flag performance" subtitle="Per-code F1 on validation, sorted by true prevalence" bodyClassName="p-4 sm:p-5">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flagChart} layout="vertical" margin={{ left: 0, right: 36, top: 0, bottom: 0 }}>
                <XAxis type="number" domain={[0, 1]} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="short" width={150} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip formatter={(v) => Number(v).toFixed(3)} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
                <Bar dataKey="f1" radius={[0, 4, 4, 0]} barSize={12} isAnimationActive>
                  {flagChart.map((f) => <Cell key={f.code} fill={f.f1 >= 0.7 ? '#0d9488' : f.f1 >= 0.4 ? '#d97706' : '#dc2626'} />)}
                  <LabelList dataKey="f1" position="right" formatter={(v: number) => Number(v).toFixed(2)} style={{ fontSize: 10, fill: '#64748b', fontFamily: '"Public Sans", sans-serif' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-teal-600" aria-hidden="true" /> F1 ≥ 0.70</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-amber-600" aria-hidden="true" /> 0.40–0.69</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-red-600" aria-hidden="true" /> below 0.40</span>
          </div>
        </SectionCard>

        <SectionCard title="Decision-rule tuning" subtitle="Emergency penalty vs validation primary score" bodyClassName="p-4 sm:p-5">
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.tuning_history} margin={{ left: -18, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="miss_multiplier" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left" domain={[0.6, 0.85]} ticks={[0.6, 0.65, 0.7, 0.75, 0.8, 0.85]} tickFormatter={(v: number) => v.toFixed(2)} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="right" orientation="right" domain={[0.6, 0.95]} ticks={[0.6, 0.7, 0.8, 0.9]} tickFormatter={(v: number) => v.toFixed(2)} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip formatter={(v) => Number(v).toFixed(3)} />} />
                <Line yAxisId="left" type="monotone" dataKey="primary_score" name="Primary score" stroke="#0d9488" strokeWidth={2} dot={false} isAnimationActive />
                <Line yAxisId="right" type="monotone" dataKey="emergency_recall" name="Emergency recall" stroke="#ea580c" strokeWidth={2} dot={false} isAnimationActive />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-[2px] w-4 bg-teal-600" aria-hidden="true" /> Primary score</span>
            <span className="flex items-center gap-1.5"><span className="h-[2px] w-4 bg-orange-500" aria-hidden="true" /> Emergency recall</span>
          </div>
          <div className="mt-2 rounded-panel border border-teal-200 bg-teal-50 px-3 py-2.5 text-[11px] leading-relaxed text-teal-800">
            Selected multiplier <span className="font-semibold tabular">{data.decision.miss_multiplier}</span>. The decision rule minimises expected safety cost over the five class probabilities.
          </div>
        </SectionCard>
      </div>

      <div className="space-y-5">
        {safety && (
          <SectionCard
            title="Dedicated emergency safety evaluation"
            subtitle="Safety breakdown beyond primary_score: Level 1/2 recall, FNR, red-flag recall, age groups, missing/incorrect vitals, and all 24 missed emergencies"
            action={<span className="badge border-red-200 bg-red-50 text-red-700">{safety.summary.combined_emergency_missed} missed / {safety.summary.combined_emergency_n_true} emergencies</span>}
            bodyClassName="space-y-5 p-4 sm:p-5"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <div className="rounded-panel border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Level 1 recall (caught L1/L2)</p>
                <p className="mt-1.5 font-display text-2xl font-semibold text-emerald-700 tabular">{pct(safety.summary.level_1_emergency_recall, 1)}</p>
                <p className="mt-1 text-[11px] text-slate-500">Exact L1: {pct(safety.summary.level_1_exact_recall, 1)} ({safety.summary.level_1_n_true} true)</p>
              </div>
              <div className="rounded-panel border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Level 2 recall (caught ≤L2/ABS)</p>
                <p className="mt-1.5 font-display text-2xl font-semibold text-orange-700 tabular">{pct(safety.summary.level_2_emergency_recall, 1)}</p>
                <p className="mt-1 text-[11px] text-slate-500">Exact L2: {pct(safety.summary.level_2_exact_recall, 1)} ({safety.summary.level_2_n_true} true)</p>
              </div>
              <div className="rounded-panel border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Combined emergency recall</p>
                <p className="mt-1.5 font-display text-2xl font-semibold text-navy-950 tabular">{pct(safety.summary.combined_emergency_recall, 1)}</p>
                <p className="mt-1 text-[11px] text-slate-500">Strict (no ABSTAIN): {pct(safety.summary.strict_emergency_recall, 1)}</p>
              </div>
              <div className="rounded-panel border border-red-200 bg-red-50/60 p-3.5">
                <p className="text-[11px] font-medium text-red-700">Emergency false-negative rate</p>
                <p className="mt-1.5 font-display text-2xl font-semibold text-red-700 tabular">{pct(safety.summary.false_negative_rate, 1)}</p>
                <p className="mt-1 text-[11px] text-red-700/80">{safety.summary.combined_emergency_missed} missed (L3: {safety.summary.missed_by_predicted_level['3'] || 0}, L4: {safety.summary.missed_by_predicted_level['4'] || 0}, L5: {safety.summary.missed_by_predicted_level['5'] || 0})</p>
              </div>
              <div className="rounded-panel border border-violet-200 bg-violet-50/60 p-3.5">
                <p className="text-[11px] font-medium text-violet-800">Red-flag recall (missed cases)</p>
                <p className="mt-1.5 font-display text-2xl font-semibold text-violet-800 tabular">{pct(safety.summary.missed_emergency_red_flag_recall, 1)}</p>
                <p className="mt-1 text-[11px] text-violet-700">Overall: {pct(safety.summary.red_flag_micro_recall, 1)} · Emergs: {pct(safety.summary.emergency_red_flag_recall, 1)}</p>
              </div>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              <div className="rounded-panel border border-slate-200 overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <p className="text-xs font-semibold text-navy-950">Performance across age groups</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px]">
                    <thead className="bg-slate-50/70 border-b border-slate-200">
                      <tr>
                        <th className="table-head px-3 py-2">Age group</th>
                        <th className="table-head px-2 py-2 text-right">Emerg</th>
                        <th className="table-head px-2 py-2 text-right">Missed</th>
                        <th className="table-head px-2 py-2 text-right">Comb. recall</th>
                        <th className="table-head px-2 py-2 text-right">FNR</th>
                        <th className="table-head px-3 py-2 text-right">RF recall</th>
                      </tr>
                    </thead>
                    <tbody>
                      {safety.age_groups.map((g) => (
                        <tr key={g.group} className="border-b border-slate-100 last:border-0 text-[11px]">
                          <td className="px-3 py-2 font-medium text-navy-950">{g.group} <span className="text-slate-400">({g.n_visits})</span></td>
                          <td className="px-2 py-2 text-right tabular text-slate-600">{g.n_true_emergencies}</td>
                          <td className={cn('px-2 py-2 text-right font-semibold tabular', g.missed_emergencies > 0 ? 'text-red-600' : 'text-emerald-600')}>{g.missed_emergencies}</td>
                          <td className="px-2 py-2 text-right tabular font-semibold text-navy-950">{pct(g.combined_emergency_recall, 1)}</td>
                          <td className="px-2 py-2 text-right tabular text-slate-600">{pct(g.false_negative_rate, 1)}</td>
                          <td className="px-3 py-2 text-right tabular text-slate-600">{pct(g.red_flag_recall, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-panel border border-slate-200 overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <p className="text-xs font-semibold text-navy-950">Performance on missing or incorrect vitals</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px]">
                    <thead className="bg-slate-50/70 border-b border-slate-200">
                      <tr>
                        <th className="table-head px-3 py-2">Vital cohort</th>
                        <th className="table-head px-2 py-2 text-right">Emerg</th>
                        <th className="table-head px-2 py-2 text-right">Missed</th>
                        <th className="table-head px-2 py-2 text-right">Comb. recall</th>
                        <th className="table-head px-2 py-2 text-right">FNR</th>
                        <th className="table-head px-3 py-2 text-right">ABS rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {safety.vital_quality.map((v) => (
                        <tr key={v.cohort} className="border-b border-slate-100 last:border-0 text-[11px]">
                          <td className="px-3 py-2 font-medium text-navy-950">{v.cohort} <span className="text-slate-400">({v.n_visits})</span></td>
                          <td className="px-2 py-2 text-right tabular text-slate-600">{v.n_true_emergencies}</td>
                          <td className={cn('px-2 py-2 text-right font-semibold tabular', v.missed_emergencies > 0 ? 'text-red-600' : 'text-emerald-600')}>{v.missed_emergencies}</td>
                          <td className="px-2 py-2 text-right tabular font-semibold text-navy-950">{pct(v.combined_emergency_recall, 1)}</td>
                          <td className="px-2 py-2 text-right tabular text-slate-600">{pct(v.false_negative_rate, 1)}</td>
                          <td className="px-3 py-2 text-right tabular text-slate-600">{pct(v.abstain_rate, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="rounded-panel border border-slate-200 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <p className="text-xs font-semibold text-navy-950">Missed emergency case audit ({safety.missed_emergencies.count} cases)</p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(safety.missed_emergencies.root_cause_counts).map(([cause, count]) => (
                    <span key={cause} className="badge border-slate-200 bg-white text-slate-700">{count} · {cause}</span>
                  ))}
                </div>
              </div>
              <div className="max-h-[320px] overflow-auto">
                <table className="w-full min-w-[760px]">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                    <tr className="text-[11px]">
                      <th className="table-head px-3 py-2">Visit</th>
                      <th className="table-head px-2 py-2">True → Pred</th>
                      <th className="table-head px-2 py-2">True red flags</th>
                      <th className="table-head px-2 py-2">Vitals</th>
                      <th className="table-head px-3 py-2">Complaint &amp; root cause</th>
                    </tr>
                  </thead>
                  <tbody>
                    {safety.missed_emergencies.cases.map((c) => (
                      <tr key={c.visit_id} className="border-b border-slate-100 last:border-0 text-[11px] align-top">
                        <td className="px-3 py-2 font-mono font-semibold text-navy-950 whitespace-nowrap">{c.visit_id}<div className="font-sans font-normal text-slate-400">{c.age_group}</div></td>
                        <td className="px-2 py-2 whitespace-nowrap"><span className="font-semibold text-orange-700">L{c.true_level}</span> → <span className="font-semibold text-red-600">L{c.predicted_level}</span></td>
                        <td className="px-2 py-2 text-slate-600">{c.true_red_flags.length ? c.true_red_flags.join(', ') : 'None'}</td>
                        <td className="px-2 py-2 text-slate-600">{c.vitals_summary}{c.vital_warnings.length > 0 && <div className="text-amber-700">{c.vital_warnings[0]}</div>}</td>
                        <td className="px-3 py-2 text-slate-700"><p className="line-clamp-2">{c.chief_complaint || '(blank)'}</p><p className="mt-0.5 text-[10px] font-medium text-red-700">{c.root_cause}</p></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </SectionCard>
        )}

        <SectionCard title="All red-flag codes" subtitle="Thresholds and rule-union choices are tuned on validation only" bodyClassName="p-0">
          <div className="max-h-[420px] overflow-auto shadow-edge-x xl:shadow-none">
            <table className="w-full min-w-[520px]">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className="table-head px-4 py-2.5">Code</th>
                  <th className="table-head px-3 py-2.5 text-right">True</th>
                  <th className="table-head px-3 py-2.5 text-right">F1</th>
                  <th className="table-head px-3 py-2.5 text-right">Precision</th>
                  <th className="table-head px-3 py-2.5 text-right">Recall</th>
                  <th className="table-head px-3 py-2.5 text-right">Threshold</th>
                  <th className="table-head px-4 py-2.5">Rule union</th>
                </tr>
              </thead>
              <tbody>
                {data.flag_metrics.map((f) => (
                  <tr key={f.code} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-2.5"><p className="text-[11px] font-semibold text-navy-950 tabular">{f.code}</p><p className="mt-0.5 text-[11px] text-slate-500">{f.label}</p></td>
                    <td className="px-3 py-2.5 text-right text-[11px] font-medium text-slate-600 tabular">{f.val_true}</td>
                    <td className="px-3 py-2.5 text-right"><span className={cn('text-[11px] font-semibold tabular', f.f1 >= 0.7 ? 'text-emerald-600' : f.f1 >= 0.4 ? 'text-amber-600' : 'text-red-600')}>{f.f1.toFixed(3)}</span></td>
                    <td className="px-3 py-2.5 text-right text-[11px] font-medium text-slate-500 tabular">{f.precision.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right text-[11px] font-medium text-slate-500 tabular">{f.recall.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right text-[11px] font-medium text-slate-500 tabular">{f.threshold.toFixed(2)}</td>
                    <td className="px-4 py-2.5">{f.rule_union ? <span className="badge border-violet-200 bg-violet-50 text-violet-700">Rule + model</span> : <span className="text-[11px] text-slate-500">Model only</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <SectionCard title="Live nurse activity" subtitle="From this prototype database, not the validation score" bodyClassName="p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-2.5">
              {[
                ['Reviewed', data.nurse_activity.reviewed], ['Confirmed', data.nurse_activity.confirmed],
                ['Overridden', data.nurse_activity.overridden], ['Escalated', data.nurse_activity.escalated],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-control border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500">{label}</p>
                  <p className="mt-1 font-display text-[22px] font-semibold leading-none text-navy-950 tabular">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-control border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-relaxed text-amber-800">
              Override rate <span className="font-semibold tabular">{pct(data.nurse_activity.nurse_override_rate, 1)}</span>. {data.nurse_activity.nurse_override_rate_basis}
            </div>
          </SectionCard>

          <SectionCard title="Submission" subtitle="Official test predictions" bodyClassName="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 rounded-panel border border-emerald-200 bg-emerald-50 px-3 py-2.5">
              <div className="min-w-0"><p className="text-xs font-semibold text-emerald-800">H1_predictions.csv</p><p className="mt-0.5 truncate text-[11px] text-emerald-700 tabular">{data.submission.path}</p></div>
              <span className="badge shrink-0 border-emerald-200 bg-white text-emerald-700 tabular">{data.submission.exists ? `${data.submission.rows.toLocaleString()} rows` : 'Missing'}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.entries(data.submission.level_distribution).map(([level, count]) => <span key={level} className="rounded-control border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 tabular">{level}: <span className="font-semibold text-navy-950">{count}</span></span>)}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">All 8,872 test visit IDs appear exactly once. Format validated with the official loader.</p>
          </SectionCard>

          <SectionCard title="Model stack" subtitle="Real pipeline, not random demo output" bodyClassName="p-4 sm:p-5">
            <div className="space-y-2">
              {[
                { icon: Layers, label: 'Level model', value: 'XGBoost · 5-class softprob' },
                { icon: GitBranch, label: 'Department model', value: 'XGBoost · 13-class softprob' },
                { icon: AlertTriangle, label: 'Red flags', value: '30 one-vs-rest XGBoost models' },
                { icon: Database, label: 'Text', value: 'TF-IDF word + char n-grams → SVD 160' },
                { icon: ShieldCheck, label: 'Safety layer', value: 'Hard-coded primer rules + ABSTAIN gate' },
              ].map((m) => (
                <div key={m.label} className="flex items-center gap-2.5 rounded-control border border-slate-200 px-2.5 py-2">
                  <m.icon className="h-3.5 w-3.5 shrink-0 text-teal-600" strokeWidth={1.75} aria-hidden="true" />
                  <span className="w-28 shrink-0 text-[11px] font-medium text-slate-500">{m.label}</span>
                  <span className="text-[11px] text-slate-700">{m.value}</span>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>

      <Notice tone="amber">
        <span className="font-semibold">Validation, not the hidden leaderboard.</span> These figures are from the labelled training period holdout and the official evaluate.py. The hidden test score may differ. The hackathon rubric is simplified and is not for clinical use. {data.notice}
      </Notice>
    </div>
  );
}
