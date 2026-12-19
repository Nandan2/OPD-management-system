import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight, ArrowRight, BarChart3, Clock3, FlaskConical, Info, RefreshCw, ShieldCheck,
  Siren, Timer, TrendingDown, Users,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { SimulationResponse } from '../lib/types';
import { cn, formatDate, formatDateTime, pct } from '../lib/format';
import { ErrorState, LoadingState, MetricCard, Notice, SectionCard } from '../components/ui';
import { ChartTooltip } from '../components/ChartTooltip';

function endLabel(text: string, color: string, dy: number, lastIndex: number) {
  return (props: any) => {
    if (props.index !== lastIndex) return <g key={`end-${props.index}`} />;
    return (
      <text key={`end-${props.index}`} x={Number(props.x) + 6} y={Number(props.y) + dy} fill={color} fontSize={10} fontWeight={600} fontFamily='"Public Sans", sans-serif'>
        {text}
      </text>
    );
  };
}

export function Simulation() {
  const [data, setData] = useState<SimulationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<SimulationResponse>('/api/analytics/simulation'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the queue simulation.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const dayChart = useMemo(() => (data?.by_day || []).map((d) => ({ ...d, label: formatDate(d.date) })), [data]);
  const priorityChart = useMemo(() => (data?.by_priority || []).map((p) => ({ ...p, label: `L${p.priority}` })), [data]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="skeleton h-40 w-full rounded-hero" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-28 rounded-panel" />)}</div>
        <LoadingState label="Replaying arrival_log.csv…" rows={3} />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error || 'Simulation data is unavailable.'} onRetry={() => void load()} />;

  const e = data.emergency;
  const o = data.overall;
  const lastDay = Math.max(0, dayChart.length - 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="section-eyebrow">Stretch goal · queue policy</p>
            <span className="badge border-amber-300 bg-amber-50 text-amber-800"><FlaskConical className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Simulated results</span>
          </div>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.025em] text-navy-950">What if the queue followed urgency?</h1>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">A deterministic replay of {o.n_visits.toLocaleString()} labelled visits from arrival_log.csv, comparing today's first-come-first-served queue with an urgency-prioritized queue.</p>
        </div>
        <button onClick={() => void load()} className="btn-secondary !px-3 !py-2 text-xs"><RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Refresh</button>
      </div>

      <div className="flex items-start gap-3 rounded-panel border border-amber-200 bg-amber-50 px-4 py-3.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} aria-hidden="true" />
        <div className="max-w-prose text-xs leading-relaxed text-amber-900">
          <span className="font-semibold">SIMULATED RESULTS — not measured hospital outcomes.</span> The urgency queue uses real TRIAGE AI predictions as priorities. True emergency labels are used only to summarise waiting times. Synthetic data, hypothetical policy, no clinical or operational guarantee.
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2 text-red-700"><Clock3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /><span className="text-xs font-semibold">First-come-first-served</span></div>
          <p className="mt-4 font-display text-[48px] font-semibold leading-none tracking-[-0.03em] text-navy-950 tabular sm:text-[56px]">{e.fcfs.mean.toFixed(1)}<span className="ml-1.5 font-sans text-base font-medium text-slate-500">min</span></p>
          <p className="mt-2 text-xs text-slate-500">Mean emergency wait · {e.n_true_emergencies} true emergencies</p>
          <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 pt-3">
            {[['Median', `${e.fcfs.median.toFixed(1)} min`], ['P90', `${e.fcfs.p90.toFixed(1)} min`], ['≤15 min', pct(e.fcfs.seen_within_15_min_rate, 0)]].map(([label, value]) => (
              <div key={label} className="px-3 first:pl-0 last:pr-0">
                <p className="text-[11px] font-medium text-slate-500">{label}</p>
                <p className="mt-0.5 text-[13px] font-semibold text-navy-950 tabular">{value}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-row items-center justify-center gap-2 lg:flex-col">
          <span className="hidden h-12 w-px bg-slate-200 lg:block" aria-hidden="true" />
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 bg-white text-teal-700"><ArrowRight className="h-4 w-4 rotate-90 lg:rotate-0" strokeWidth={1.75} aria-hidden="true" /></div>
          <span className="hidden h-12 w-px bg-slate-200 lg:block" aria-hidden="true" />
        </div>

        <section className="card border-teal-300 p-5 sm:p-6">
          <div className="flex items-center gap-2 text-teal-700"><Siren className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /><span className="text-xs font-semibold">Urgency-prioritized</span></div>
          <p className="mt-4 font-display text-[48px] font-semibold leading-none tracking-[-0.03em] text-navy-950 tabular sm:text-[56px]">{e.urgency_prioritized.mean.toFixed(1)}<span className="ml-1.5 font-sans text-base font-medium text-slate-500">min</span></p>
          <p className="mt-2 text-xs text-slate-500">Mean emergency wait · same doctors and consult times</p>
          <div className="mt-5 grid grid-cols-3 divide-x divide-teal-200 border-t border-teal-200 pt-3">
            {[['Median', `${e.urgency_prioritized.median.toFixed(1)} min`], ['P90', `${e.urgency_prioritized.p90.toFixed(1)} min`], ['≤15 min', pct(e.urgency_prioritized.seen_within_15_min_rate, 0)]].map(([label, value]) => (
              <div key={label} className="px-3 first:pl-0 last:pr-0">
                <p className="text-[11px] font-medium text-teal-700">{label}</p>
                <p className="mt-0.5 text-[13px] font-semibold text-teal-900 tabular">{value}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Emergency wait reduction" value={`${e.reduction_mean_minutes.toFixed(1)} min`} sub={`${e.reduction_mean_percent.toFixed(1)}% lower mean emergency wait`} icon={<TrendingDown className="h-5 w-5" strokeWidth={1.75} />} tone="green" />
        <MetricCard label="Median reduction" value={`${e.reduction_median_minutes.toFixed(1)} min`} sub={`P90 reduction ${e.reduction_p90_minutes.toFixed(1)} min`} icon={<Timer className="h-5 w-5" strokeWidth={1.75} />} tone="teal" />
        <MetricCard label="Seen within 15 min" value={pct(e.urgency_prioritized.seen_within_15_min_rate, 0)} sub={`FCFS: ${pct(e.fcfs.seen_within_15_min_rate, 0)} of true emergencies`} icon={<ShieldCheck className="h-5 w-5" strokeWidth={1.75} />} tone="orange" />
        <MetricCard label="Overall mean wait" value={`${o.urgency_prioritized.mean.toFixed(1)} min`} sub={`FCFS ${o.fcfs.mean.toFixed(1)} min · change ${o.reduction_mean_minutes.toFixed(1)} min`} icon={<Users className="h-5 w-5" strokeWidth={1.75} />} tone="navy" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <SectionCard title="Emergency waiting time by OPD day" subtitle="Mean wait for true emergencies, FCFS vs urgency-prioritized" bodyClassName="p-4 sm:p-5">
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dayChart} margin={{ left: -16, right: 104, top: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval={2} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="m" />
                <Tooltip content={<ChartTooltip formatter={(v) => `${Number(v).toFixed(1)} min`} />} />
                <Line type="monotone" dataKey="fcfs_emergency_mean_wait" name="FCFS" stroke="#dc2626" strokeWidth={1.5} dot={false} label={endLabel('FCFS', '#dc2626', -5, lastDay)} isAnimationActive />
                <Line type="monotone" dataKey="urgency_emergency_mean_wait" name="Urgency-prioritized" stroke="#0d9488" strokeWidth={2} dot={false} label={endLabel('Urgency-prioritized', '#0d9488', 11, lastDay)} isAnimationActive />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard title="Wait by priority" subtitle="Mean wait in each predicted triage level" bodyClassName="p-4 sm:p-5">
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={priorityChart} margin={{ left: -20, right: 4, top: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="m" />
                <Tooltip content={<ChartTooltip formatter={(v) => `${Number(v).toFixed(1)} min`} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
                <Bar dataKey="fcfs_mean_wait" name="FCFS" fill="#fca5a5" radius={[4, 4, 0, 0]} isAnimationActive />
                <Bar dataKey="urgency_mean_wait" name="Urgency" fill="#0d9488" radius={[4, 4, 0, 0]} isAnimationActive />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-red-300" aria-hidden="true" /> FCFS</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-teal-700" aria-hidden="true" /> Urgency</span>
          </div>
        </SectionCard>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <SectionCard title="Day-by-day simulation" subtitle="Every OPD day in the labelled training period" bodyClassName="p-0">
          <div className="max-h-[380px] overflow-auto shadow-edge-x xl:shadow-none">
            <table className="w-full min-w-[450px]">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className="table-head px-2.5 py-2.5">Date</th>
                  <th className="table-head px-2.5 py-2.5 text-right">Visits</th>
                  <th className="table-head px-2.5 py-2.5 text-right">Emergencies</th>
                  <th className="table-head px-2.5 py-2.5 text-right">FCFS emergency</th>
                  <th className="table-head px-2.5 py-2.5 text-right">Urgency emergency</th>
                  <th className="table-head px-2.5 py-2.5 text-right">Change</th>
                </tr>
              </thead>
              <tbody>
                {data.by_day.map((d) => {
                  const delta = d.fcfs_emergency_mean_wait - d.urgency_emergency_mean_wait;
                  return (
                    <tr key={d.date} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                      <td className="px-2.5 py-2.5 text-[11px] font-semibold text-slate-700 tabular">{formatDate(d.date)}</td>
                      <td className="px-2.5 py-2.5 text-right text-[11px] font-medium text-slate-600 tabular">{d.visits}</td>
                      <td className="px-2.5 py-2.5 text-right text-[11px] font-medium text-slate-600 tabular">{d.true_emergencies}</td>
                      <td className="px-2.5 py-2.5 text-right text-[11px] font-medium text-red-700 tabular">{d.fcfs_emergency_mean_wait.toFixed(1)}m</td>
                      <td className="px-2.5 py-2.5 text-right text-[11px] font-medium text-teal-700 tabular">{d.urgency_emergency_mean_wait.toFixed(1)}m</td>
                      <td className="px-2.5 py-2.5 text-right">
                        <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular', delta >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
                          {delta >= 0 ? <ArrowDownRight className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> : null}{delta.toFixed(1)}m
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Overall impact" subtitle="Trade-off across all visits" bodyClassName="p-4 sm:p-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-control border border-slate-200 bg-slate-50 px-3 py-2.5"><span className="text-[11px] font-medium text-slate-600">Mean wait, all visits</span><span className="text-xs font-semibold text-navy-950 tabular">{o.fcfs.mean.toFixed(1)} → {o.urgency_prioritized.mean.toFixed(1)} min</span></div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-slate-200 bg-slate-50 px-3 py-2.5"><span className="text-[11px] font-medium text-slate-600">Median wait, all visits</span><span className="text-xs font-semibold text-navy-950 tabular">{o.fcfs.median.toFixed(1)} → {o.urgency_prioritized.median.toFixed(1)} min</span></div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-amber-200 bg-amber-50 px-3 py-2.5"><span className="text-[11px] font-medium text-amber-800">Non-emergency mean wait</span><span className="text-xs font-semibold text-amber-900 tabular">+{o.non_emergency_increase_minutes.toFixed(1)} min</span></div>
            </div>
            <p className="mt-3 max-w-prose text-[11px] leading-relaxed text-slate-500">Urgency-first queuing deliberately trades a small increase for lower-acuity patients to reduce the time a true emergency waits.</p>
          </SectionCard>

          <SectionCard title="Method & assumptions" subtitle="How the simulation works" bodyClassName="p-4 sm:p-5">
            <p className="max-w-prose text-[11px] leading-relaxed text-slate-600">{data.method}</p>
            <ul className="mt-3 space-y-1.5">
              {data.assumptions.map((a) => <li key={a} className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-600"><span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-teal-600" aria-hidden="true" /> {a}</li>)}
            </ul>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
              <span className="rounded-control border border-slate-200 bg-slate-50 px-2 py-1 tabular">{data.parameters.doctors} doctors</span>
              <span className="rounded-control border border-slate-200 bg-slate-50 px-2 py-1">Start {data.parameters.opd_start}</span>
              <span className="rounded-control border border-slate-200 bg-slate-50 px-2 py-1 tabular">{data.parameters.n_days} OPD days</span>
              <span className="rounded-control border border-slate-200 bg-slate-50 px-2 py-1 tabular">Generated {formatDateTime(data.generated_at)}</span>
            </div>
          </SectionCard>

          <Notice tone="amber"><span className="font-semibold">Do not treat this as a forecast.</span> It is a policy simulation on synthetic records. Real waiting times depend on staffing, arrivals, case mix and many factors not modelled here.</Notice>
        </div>
      </div>

      <div className="flex flex-col items-start justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center">
        <span className="inline-flex items-center gap-1.5"><BarChart3 className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> Source: {data.source}</span>
        <span>{data.notice}</span>
      </div>
    </div>
  );
}
