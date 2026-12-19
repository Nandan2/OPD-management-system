import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, ArrowUpRight, Loader2, Mic, Plus, RefreshCw, ShieldAlert, ShieldCheck, Siren,
  Stethoscope, UserRound,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { api } from '../lib/api';
import type { Overview, QueueItem } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { cn, formatTime, levelTheme, pct } from '../lib/format';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorState, LevelBadge, LoadingState, SectionCard, StatusBadge, TagMarker } from '../components/ui';
import { ChartTooltip } from '../components/ChartTooltip';
import { VoiceTriageWorkspace } from '../components/VoiceTriageWorkspace';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [escalatingId, setEscalatingId] = useState('');
  const [error, setError] = useState('');

  async function escalateToEmergency(item: QueueItem) {
    if (!item.assessment_id) return;
    setEscalatingId(item.visit_id);
    try {
      await api(`/api/assessments/${item.assessment_id}/escalate`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Escalated to Emergency/Casualty from OPD Dashboard.' }),
      });
      toast.success('Escalated to Emergency', `${item.visit_id} moved to Emergency/Casualty.`);
      await load(true);
    } catch (err) {
      toast.error('Could not escalate', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setEscalatingId('');
    }
  }

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const res = await api<Overview>('/api/analytics/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(true), 30000);
    return () => window.clearInterval(t);
  }, [load]);

  const chartData = useMemo(() => (data?.triage_distribution || []).filter((d) => d.count > 0), [data]);
  const total = data?.total_patients_today || 0;

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="skeleton h-52 w-full rounded-hero" />
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-slate-200 bg-slate-200 sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-28 bg-white p-5"><div className="skeleton h-2.5 w-2/3" /><div className="skeleton mt-3 h-7 w-1/3" /><div className="skeleton mt-3 h-2.5 w-4/5" /></div>)}
        </div>
        <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]"><div className="skeleton h-80 rounded-panel" /><div className="skeleton h-80 rounded-panel" /></div>
        <LoadingState rows={4} />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error || 'Dashboard data is unavailable.'} onRetry={() => void load()} />;

  const ledger = [
    { label: 'Total patients today', value: data.total_patients_today, sub: `${data.active_queue} still active in the queue`, tone: 'text-navy-950', to: '/queue' },
    { label: 'Critical cases', value: data.critical_cases, sub: 'Level 1 · resuscitation', tone: 'text-red-700', to: '/queue?level=1' },
    { label: 'Emergency cases', value: data.emergency_cases, sub: 'Level 2 · emergency', tone: 'text-orange-700', to: '/queue?level=2' },
    { label: 'Pending assessments', value: data.pending_assessments, sub: 'Registered, not yet analyzed', tone: 'text-amber-700', to: '/queue?status=pending_assessment' },
    { label: 'ABSTAIN cases', value: data.abstain_cases, sub: 'Cannot assess · nurse now', tone: 'text-violet-700', to: '/queue?level=ABSTAIN' },
    { label: 'Avg assessment time', value: `${Math.round(data.average_assessment_ms)} ms`, sub: `${data.assessments_today} assessments today`, tone: 'text-teal-700', to: '' },
  ];

  return (
    <div className="space-y-5">
      <section className="dark-panel relative overflow-hidden rounded-hero px-5 py-6 sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-70" aria-hidden="true" />
        <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-400/[0.08] px-2.5 py-1 text-xs font-semibold text-teal-200">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-400 motion-safe:animate-pulse-soft" aria-hidden="true" /> Live OPD
              </span>
              <span className="text-xs font-medium text-white/45">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</span>
            </div>
            <h1 className="mt-3 font-display text-[28px] font-bold tracking-[-0.025em] text-white sm:text-[34px]">{greeting()}, {user?.name?.split(' ')[0] || 'Nurse'}.</h1>
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-white/60">
              {data.critical_cases + data.emergency_cases > 0
                ? `${data.critical_cases + data.emergency_cases} high-acuity patient${data.critical_cases + data.emergency_cases === 1 ? '' : 's'} need attention. The queue is sorted by urgency, not arrival order.`
                : 'No high-acuity patients are waiting right now. The queue is sorted by urgency, not arrival order.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button onClick={() => void load(true)} disabled={refreshing} className="btn border border-white/20 bg-white/[0.06] text-white hover:bg-white/[0.12]">
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} strokeWidth={1.75} aria-hidden="true" /> Refresh
            </button>
            <button
              onClick={() => document.getElementById('voice-intake-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="btn border border-teal-400/35 bg-teal-400/15 text-teal-200 hover:bg-teal-400/25"
            >
              <Mic className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> AI Voice Intake
            </button>
            <button onClick={() => navigate('/register')} className="btn bg-teal-400 text-navy-950 hover:bg-teal-300">
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Register patient
            </button>
          </div>
        </div>
        <div className="relative mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-4 text-xs text-white/55">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-teal-400" strokeWidth={1.75} aria-hidden="true" /> Hard-coded vital rules active</span>
          <span className="inline-flex items-center gap-1.5"><UserRound className="h-4 w-4 text-teal-400" strokeWidth={1.75} aria-hidden="true" /> Nurse confirms every recommendation</span>
          <span className="inline-flex items-center gap-1.5"><Activity className="h-4 w-4 text-teal-400" strokeWidth={1.75} aria-hidden="true" /> Model {data.model_version}</span>
          <span className="ml-auto hidden text-white/40 sm:inline tabular">Updated {formatTime(data.as_of)}</span>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-slate-200 bg-slate-200 sm:grid-cols-3 xl:grid-cols-6">
        {ledger.map((cell) => {
          const inner = (
            <>
              <p className="text-xs font-medium text-slate-500">{cell.label}</p>
              <p className={cn('mt-2 font-display text-[32px] font-semibold leading-none tracking-[-0.025em] tabular', cell.tone)}>{cell.value}</p>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{cell.sub}</p>
            </>
          );
          return cell.to ? (
            <button key={cell.label} onClick={() => navigate(cell.to)} className="bg-white p-4 text-left transition-colors hover:bg-slate-50 sm:p-5">{inner}</button>
          ) : (
            <div key={cell.label} className="bg-white p-4 sm:p-5">{inner}</div>
          );
        })}
      </div>

      <VoiceTriageWorkspace onTriaged={() => void load(true)} />

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <SectionCard
          title="Triage distribution"
          subtitle="Current OPD patients by final urgency category"
          action={<button onClick={() => navigate('/queue')} className="btn-ghost !px-2.5 !py-1.5 text-xs">Open queue <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></button>}
        >
          {total === 0 ? <EmptyState art="queue" title="No patients today" message="Register a patient to start the live queue." action={<button onClick={() => navigate('/register')} className="btn-primary"><Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Register patient</button>} /> : (
            <div className="grid items-center gap-4 sm:grid-cols-[220px_1fr]">
              <div className="relative mx-auto h-[210px] w-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={chartData} dataKey="count" nameKey="name" innerRadius={64} outerRadius={86} paddingAngle={2.5} stroke="#ffffff" strokeWidth={1.5} isAnimationActive>
                      {chartData.map((entry) => <Cell key={entry.key} fill={entry.color} />)}
                    </Pie>
                    <Tooltip content={<ChartTooltip formatter={(v) => `${v} patients`} />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display text-[40px] font-semibold leading-none text-navy-950 tabular">{total}</span>
                  <span className="mt-1 text-xs font-medium text-slate-500">patients</span>
                </div>
              </div>
              <div className="space-y-0.5">
                {data.triage_distribution.map((d) => (
                  <button key={d.key} onClick={() => navigate(`/queue?level=${d.key}`)} className="flex w-full items-center gap-3 rounded-control px-2 py-2 text-left transition-colors hover:bg-slate-50">
                    <TagMarker category={d.key} size={22} />
                    <span className="flex-1 text-xs font-medium text-slate-600">{d.name}</span>
                    <span className="text-xs font-semibold text-navy-950 tabular">{d.count}</span>
                    <span className="w-10 text-right text-[11px] text-slate-500 tabular">{total ? pct(d.count / total) : '0%'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Emergency notifications"
          subtitle="Active high-acuity and escalated cases"
          action={<span className="badge border-red-200 bg-red-50 text-red-700"><span className="h-1.5 w-1.5 rounded-full bg-red-500 motion-safe:animate-pulse" aria-hidden="true" /> Live</span>}
          bodyClassName="p-4 sm:p-5"
        >
          {data.emergency_notifications.length === 0 ? (
            <EmptyState art="shield" title="No active emergency alerts" message="New critical cases will appear here immediately." />
          ) : (
            <div className="space-y-2">
              {data.emergency_notifications.map((n) => (
                <button key={`${n.visit_id}-${n.assessment_id}`} onClick={() => navigate(`/results/${n.visit_id}`)} className={cn('flex w-full items-start gap-3 rounded-panel border p-3 text-left transition-colors', n.severity === 'critical' ? 'border-red-200 bg-red-50/50 hover:bg-red-50' : 'border-orange-200 bg-orange-50/40 hover:bg-orange-50/80')}>
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control', n.severity === 'critical' ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700')}>
                    {n.severity === 'critical' ? <Siren className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : <AlertTriangle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-navy-950">{n.title}</p>
                      <span className="shrink-0 text-[11px] font-medium text-slate-500 tabular">{n.waiting_display}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600">{n.message}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="visit-chip">{n.visit_id}</span>
                      <span className="border-l border-slate-300/70 pl-2 text-[11px] font-medium text-slate-500">{n.triage_label}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <SectionCard
          title="Live patient queue"
          subtitle="Sorted by urgency, then arrival time"
          action={<button onClick={() => navigate('/queue')} className="btn-ghost !px-2.5 !py-1.5 text-xs">View all <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></button>}
          bodyClassName="p-0"
        >
          {data.live_queue.length === 0 ? <div className="p-5"><EmptyState art="queue" title="Queue is empty" message="Register a patient to begin." /></div> : (
            <div className="divide-y divide-slate-100">
              {data.live_queue.map((item, idx) => {
                const theme = levelTheme(item.category);
                const barPct = Math.max(0, Math.min(100, (item.waiting_minutes / 60) * 100));
                return (
                  <div
                    key={item.visit_id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(item.assessed ? `/results/${item.visit_id}` : '/queue')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(item.assessed ? `/results/${item.visit_id}` : '/queue');
                      }
                    }}
                    className="relative flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 sm:px-5"
                  >
                    <span className="w-5 shrink-0 text-center text-[11px] font-medium text-slate-400 tabular">{String(idx + 1).padStart(2, '0')}</span>
                    <TagMarker category={item.category} size={28} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="visit-chip">{item.visit_id}</span>
                        <span className="text-xs font-semibold" style={{ color: theme.hex === '#d97706' ? '#b45309' : theme.hex === '#16a34a' ? '#15803d' : theme.hex }}>{theme.name}</span>
                        {item.requires_immediate_nurse && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-white">
                            <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> Nurse now
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">{item.chief_complaint || 'No complaint recorded'}</p>
                    </div>
                    <div className="hidden shrink-0 text-right sm:block">
                      <p className="text-[11px] font-medium text-slate-600">{item.effective_department || 'Unassigned'}</p>
                      <p className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px] text-slate-500">
                        <span>{item.age_display}</span>
                        <span className="border-l border-slate-300 pl-1.5">{item.sex}</span>
                      </p>
                    </div>
                    <div className="w-16 shrink-0 text-right">
                      <p className={cn('text-xs font-semibold tabular', item.waiting_minutes > 30 ? 'text-orange-600' : 'text-slate-600')}>{item.waiting_display}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">waiting</p>
                    </div>
                    {item.assessed && !(
                      (item.effective_level ?? 99) <= 2 &&
                      (item.status === 'escalated' || item.status === 'confirmed' || item.status === 'overridden') &&
                      !item.deterioration_alert
                    ) && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); void escalateToEmergency(item); }}
                        disabled={escalatingId === item.visit_id}
                        className="shrink-0 inline-flex items-center gap-1 rounded-control border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                        title="Escalate patient to Priority 2 (Emergency/Casualty)"
                      >
                        {escalatingId === item.visit_id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <ShieldAlert className="h-3 w-3" aria-hidden="true" />}
                        <span className="hidden sm:inline">Escalate to Emergency</span>
                        <span className="sm:hidden">Emergency</span>
                      </button>
                    )}
                    {item.waiting_minutes > 30 && (
                      <span className="absolute bottom-0 left-0 h-[2px] bg-orange-500" style={{ width: `${barPct}%` }} aria-hidden="true" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Department load" subtitle="Today's patients by destination" bodyClassName="p-4 sm:p-5">
          {data.department_stats.length === 0 ? <EmptyState art="queue" title="No department data" /> : (
            <div className="space-y-3.5">
              {data.department_stats.slice(0, 7).map((d) => {
                const max = Math.max(...data.department_stats.map((x) => x.count), 1);
                return (
                  <div key={d.department}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-slate-700">{d.department}</span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-slate-500 tabular">
                        <span>{d.count}</span>
                        <span className="border-l border-slate-200 pl-2">{d.emergencies} emerg.</span>
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-teal-600" style={{ width: `${(d.count / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
              <button onClick={() => navigate('/queue')} className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-control py-2 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-50">Queue details <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></button>
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Recent assessments"
        subtitle="Latest AI recommendations and nurse decisions"
        action={<button onClick={() => navigate('/queue')} className="btn-ghost !px-2.5 !py-1.5 text-xs">Queue <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></button>}
        bodyClassName="p-0"
      >
        {data.recent_assessments.length === 0 ? <div className="p-5"><EmptyState art="clipboard" title="No assessments yet" message="Register a patient and run AI triage." /></div> : (
          <div className="overflow-x-auto shadow-edge-x xl:shadow-none">
            <table className="w-full min-w-[820px]">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className="table-head px-5 py-3">Patient</th>
                  <th className="table-head px-3 py-3">Complaint</th>
                  <th className="table-head px-3 py-3">Triage</th>
                  <th className="table-head px-3 py-3">Department</th>
                  <th className="table-head px-3 py-3">Status</th>
                  <th className="table-head px-5 py-3 text-right">Assessed</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_assessments.map((r) => (
                  <tr key={`${r.visit_id}-${r.assessment_id}`} onClick={() => navigate(`/results/${r.visit_id}`)} className="cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <TagMarker category={r.category} size={24} />
                        <div>
                          <span className="visit-chip">{r.visit_id}</span>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500"><span>{r.age_display}</span><span className="border-l border-slate-300 pl-1.5">{r.sex}</span></p>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[260px] px-3 py-3"><p className="truncate text-xs text-slate-600" title={r.chief_complaint || '—'}>{r.chief_complaint || '—'}</p></td>
                    <td className="px-3 py-3"><LevelBadge category={r.category} size="sm" /></td>
                    <td className="px-3 py-3 text-xs font-medium text-slate-600">{r.department}</td>
                    <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-5 py-3 text-right">
                      <p className="text-[11px] font-medium text-slate-600 tabular">{formatTime(r.assessed_at)}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular">{r.confidence !== null ? `${pct(r.confidence)} conf.` : ''}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <div className="flex flex-col items-start justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center">
        <span className="inline-flex items-center gap-1.5"><Stethoscope className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" /> TRIAGE AI is clinician-assisting software. The nurse makes the final decision.</span>
        <span>{data.notice}</span>
      </div>

      <button
        type="button"
        onClick={() => document.getElementById('voice-intake-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        className="no-print fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full bg-navy-950 px-4 py-2.5 text-xs font-semibold text-white shadow-float ring-1 ring-white/15 transition hover:bg-navy-900"
      >
        <span className="flex h-2 w-2 rounded-full bg-teal-400" aria-hidden="true" />
        <Mic className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
        AI Voice Intake
      </button>
    </div>
  );
}
