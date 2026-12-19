import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Clock3, Filter,
  Loader2, Plus, RefreshCw, Search, ShieldAlert, Sparkles, X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PatientDetail, QueueItem, QueueResponse } from '../lib/types';
import { cn, formatTime, formatWait, levelTheme, liveWaitMinutes, pct, sexLabel } from '../lib/format';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { EmptyState, ErrorState, LevelBadge, LoadingState, StatusBadge, TagMarker } from '../components/ui';
import { RedFlagsPanel, VitalsPanel } from '../components/TriagePanels';
import { MonitoringPanel } from '../components/MonitoringPanel';

const DEPARTMENTS = [
  'General Medicine', 'Paediatrics', 'Obstetrics & Gynaecology', 'General Surgery', 'Orthopaedics', 'ENT',
  'Ophthalmology', 'Dermatology', 'Psychiatry', 'Dental', 'Cardiology', 'Pulmonology/Chest & TB', 'Emergency/Casualty',
];

const LEVEL_OPTIONS = [
  { value: 'all', label: 'All levels' }, { value: '1', label: '1 · Resuscitation' }, { value: '2', label: '2 · Emergency' },
  { value: '3', label: '3 · Urgent' }, { value: '4', label: '4 · Less urgent' }, { value: '5', label: '5 · Non-urgent' },
  { value: 'ABSTAIN', label: 'ABSTAIN' }, { value: 'Pending', label: 'Pending assessment' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' }, { value: 'pending_assessment', label: 'Pending assessment' },
  { value: 'pending_confirmation', label: 'Awaiting confirmation' }, { value: 'escalated', label: 'Escalated' },
  { value: 'confirmed', label: 'Confirmed' }, { value: 'overridden', label: 'Overridden' },
];

export function Queue() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const [filters, setFilters] = useState({
    level: params.get('level') || 'all',
    department: params.get('department') || 'all',
    status: params.get('status') || 'all',
    search: params.get('search') || '',
  });
  const [searchInput, setSearchInput] = useState(filters.search);
  const [data, setData] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<QueueItem | null>(null);
  const [detail, setDetail] = useState<PatientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => ({ ...f, search: searchInput })), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => v + 1), 30000);
    return () => window.clearInterval(t);
  }, []);

  const query = useMemo(() => {
    const q = new URLSearchParams({ date: 'today' });
    if (filters.level !== 'all') q.set('level', filters.level);
    if (filters.department !== 'all') q.set('department', filters.department);
    if (filters.status !== 'all') q.set('status', filters.status);
    if (filters.search.trim()) q.set('search', filters.search.trim());
    return q.toString();
  }, [filters]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const res = await api<QueueResponse>(`/api/queue?${query}`);
      setData(res);
      setSelected((prev) => prev ? res.items.find((i) => i.visit_id === prev.visit_id) || prev : prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the queue.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(true), 20000);
    return () => window.clearInterval(t);
  }, [load]);

  async function openDetail(item: QueueItem) {
    setSelected(item);
    setDetail(null);
    setDetailLoading(true);
    try {
      const res = await api<PatientDetail>(`/api/patients/${item.visit_id}`);
      setDetail(res);
    } catch (err) {
      toast.error('Could not load patient details', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function refreshDetail(visitId: string) {
    try {
      const res = await api<PatientDetail>(`/api/patients/${visitId}`);
      setDetail(res);
      setSelected(res.queue_item);
    } catch { /* keep the existing detail */ }
  }

  async function confirmSelected() {
    if (!selected?.assessment_id) return;
    setActionLoading('confirm');
    try {
      await api(`/api/assessments/${selected.assessment_id}/confirm`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Triage confirmed', `${selected.visit_id} is confirmed.`);
      setSelected(null);
      setDetail(null);
      await load(true);
    } catch (err) {
      toast.error('Could not confirm', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  async function escalateItem(item: QueueItem) {
    if (!item.assessment_id) return;
    setActionLoading(`escalate:${item.visit_id}`);
    try {
      await api(`/api/assessments/${item.assessment_id}/escalate`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Escalated to Emergency/Casualty from the live queue.' }),
      });
      toast.success('Escalated to Emergency', `${item.visit_id} moved to Emergency/Casualty at the top of the queue.`);
      await load(true);
      if (selected?.visit_id === item.visit_id) {
        await refreshDetail(item.visit_id);
      }
    } catch (err) {
      toast.error('Could not escalate', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  async function analyzeSelected() {
    if (!selected) return;
    setActionLoading('analyze');
    try {
      await api(`/api/patients/${selected.visit_id}/analyze`, { method: 'POST' });
      toast.success('AI triage complete', 'Opening the result for nurse review.');
      navigate(`/results/${selected.visit_id}`);
    } catch (err) {
      toast.error('Analysis failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setActionLoading('');
    }
  }

  const activeFilters = [filters.level !== 'all', filters.department !== 'all', filters.status !== 'all', !!filters.search.trim()].filter(Boolean).length;
  const counts = data?.counts || {};
  const items = data?.items || [];

  const activeChips: { key: 'level' | 'department' | 'status' | 'search'; label: string }[] = [];
  if (filters.level !== 'all') activeChips.push({ key: 'level', label: LEVEL_OPTIONS.find((o) => o.value === filters.level)?.label || filters.level });
  if (filters.department !== 'all') activeChips.push({ key: 'department', label: filters.department });
  if (filters.status !== 'all') activeChips.push({ key: 'status', label: STATUS_OPTIONS.find((o) => o.value === filters.status)?.label || filters.status });
  if (filters.search.trim()) activeChips.push({ key: 'search', label: filters.search.trim() });

  function removeChip(key: 'level' | 'department' | 'status' | 'search') {
    if (key === 'search') { setSearchInput(''); setFilters((f) => ({ ...f, search: '' })); return; }
    setFilters((f) => ({ ...f, [key]: 'all' }));
  }

  return (
    <div>
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="section-eyebrow">Live operations</p>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.025em] text-navy-950">Urgency-first patient queue</h1>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-500">A critical patient is placed above mild cases even if they arrived later. ABSTAIN and escalated cases go to the nurse first.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void load(true)} disabled={refreshing} className="btn-secondary !px-3 !py-2 text-xs"><RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} strokeWidth={1.75} aria-hidden="true" /> Refresh</button>
          <button onClick={() => navigate('/register')} className="btn-primary !px-3 !py-2 text-xs"><Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Register patient</button>
        </div>
      </div>

      <div className="rule-banner mb-4 flex flex-wrap items-center gap-2 rounded-control border border-slate-200 border-l-[3px] border-l-teal-700 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600">
        <ShieldAlert className="h-4 w-4 shrink-0 text-teal-700" strokeWidth={1.75} aria-hidden="true" />
        <span><span className="font-semibold text-navy-950">Sorting rule:</span> ABSTAIN / escalated → level 1 → level 2 → pending assessment → level 3 → level 4 → level 5, then oldest arrival first.</span>
        <span className="ml-auto hidden text-[11px] font-medium text-slate-500 tabular sm:inline">{data ? `Updated ${formatTime(data.generated_at)}` : ''}</span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-slate-200 bg-slate-200 sm:grid-cols-4">
        {[
          { label: 'In queue', value: data?.total ?? '—', tone: 'text-navy-950' },
          { label: 'Critical', value: counts['1'] ?? 0, tone: 'text-red-700' },
          { label: 'Emergency', value: counts['2'] ?? 0, tone: 'text-orange-700' },
          { label: 'ABSTAIN', value: counts['ABSTAIN'] ?? 0, tone: 'text-violet-700' },
        ].map((s) => (
          <div key={s.label} className="bg-white px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500">{s.label}</p>
            <p className={cn('mt-1.5 font-display text-[28px] font-semibold leading-none tabular', s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      <div className="card mb-4 p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="group relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-teal-600" strokeWidth={1.75} aria-hidden="true" />
            <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} className="input pl-10 pr-9" placeholder="Search patient ID, complaint or department…" aria-label="Search the queue" />
            {searchInput && <button onClick={() => setSearchInput('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-control p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600" aria-label="Clear search"><X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></button>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
            <div className="relative">
              <select className="input appearance-none !py-2 pr-8 text-xs" value={filters.level} onChange={(e) => setFilters((f) => ({ ...f, level: e.target.value }))} aria-label="Filter by triage level">
                {LEVEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="relative">
              <select className="input appearance-none !py-2 pr-8 text-xs" value={filters.department} onChange={(e) => setFilters((f) => ({ ...f, department: e.target.value }))} aria-label="Filter by department">
                <option value="all">All departments</option>
                {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="relative">
              <select className="input appearance-none !py-2 pr-8 text-xs" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} aria-label="Filter by status">
                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            </div>
          </div>
          {activeFilters > 0 && (
            <button onClick={() => { setFilters({ level: 'all', department: 'all', status: 'all', search: '' }); setSearchInput(''); }} className="btn-ghost !px-2.5 !py-2 text-[11px]"><Filter className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Clear ({activeFilters})</button>
          )}
        </div>
        {activeChips.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            {activeChips.map((chip) => (
              <span key={chip.key} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 py-1 pl-2.5 pr-1 text-[11px] font-medium text-slate-700">
                {chip.label}
                <button type="button" onClick={() => removeChip(chip.key)} className="rounded-full p-0.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-navy-950" aria-label={`Remove ${chip.label}`}>
                  <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {loading ? <div className="card p-5"><LoadingState rows={6} /></div> : error ? <ErrorState message={error} onRetry={() => void load()} /> : items.length === 0 ? (
        <div className="card p-6"><EmptyState art="queue" title="No patients match these filters" message="Clear the filters or register a new patient." action={<button onClick={() => { setFilters({ level: 'all', department: 'all', status: 'all', search: '' }); setSearchInput(''); }} className="btn-secondary">Clear filters</button>} /></div>
      ) : (
        <>
          <div className="card hidden overflow-hidden lg:block">
            <div className="overflow-x-auto shadow-edge-x xl:shadow-none">
              <table className="w-full min-w-[900px]">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200">
                    <th className="table-head w-[92px] px-4 py-3">#</th>
                    <th className="table-head px-3 py-3">Patient</th>
                    <th className="table-head px-3 py-3">Complaint</th>
                    <th className="table-head px-3 py-3">Triage</th>
                    <th className="table-head px-3 py-3">Department</th>
                    <th className="table-head px-3 py-3 text-right">Waiting</th>
                    <th className="table-head px-3 py-3">Status</th>
                    <th className="table-head px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => {
                    const wait = liveWaitMinutes(item.arrival_ts, item.reviewed_at);
                    const isSelected = selected?.visit_id === item.visit_id;
                    const barPct = Math.max(0, Math.min(100, (wait / 60) * 100));
                    return (
                      <tr
                        key={item.visit_id}
                        onClick={() => void openDetail(item)}
                        className={cn(
                          'group cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50 focus-within:shadow-[inset_2px_0_0_#08172d]',
                          isSelected && 'bg-slate-50 shadow-[inset_2px_0_0_#08172d]',
                        )}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span className="w-4 text-center text-[11px] font-medium text-slate-400 tabular">{String(idx + 1).padStart(2, '0')}</span>
                            <TagMarker category={item.category} size={28} />
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="visit-chip">{item.visit_id}</span>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                            <span>{item.age_display}</span>
                            <span className="border-l border-slate-300 pl-1.5">{sexLabel(item.sex)}</span>
                            <span className="border-l border-slate-300 pl-1.5 tabular">{formatTime(item.arrival_ts)}</span>
                          </p>
                        </td>
                        <td className="max-w-[170px] px-3 py-3">
                          <p className="truncate text-xs text-slate-600" title={item.chief_complaint || 'No complaint recorded'}>{item.chief_complaint || 'No complaint recorded'}</p>
                          {!item.abstain && item.red_flag_labels.length > 0 && (
                            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] font-medium text-red-600">
                              {item.red_flag_labels.slice(0, 2).map((label, i) => (
                                <span key={label} className={cn(i > 0 && 'border-l border-red-200 pl-1.5')}>{label}</span>
                              ))}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1.5">
                            <LevelBadge category={item.category} size="sm" />
                            {item.deterioration_alert ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-white">
                                <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> Deterioration · Reassess
                              </span>
                            ) : item.requires_immediate_nurse && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-white">
                                <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> Nurse now
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <p className="text-xs font-medium text-slate-600">{item.effective_department || 'Unassigned'}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 tabular">{item.assessed ? `${pct(item.confidence, 0)} confidence` : 'Not assessed'}</p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <p className={cn('text-xs font-semibold tabular', wait > 30 ? 'text-orange-600' : 'text-slate-600')}>{formatWait(wait)}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{item.is_active ? 'in queue' : 'closed'}</p>
                          {wait > 30 && (
                            <div className="ml-auto mt-1.5 h-[2px] w-16 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                              <div className="h-full rounded-full bg-orange-500" style={{ width: `${barPct}%` }} />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3"><StatusBadge status={item.status} /></td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.assessed && !(
                              (item.effective_level ?? 99) <= 2 &&
                              (item.status === 'escalated' || item.status === 'confirmed' || item.status === 'overridden') &&
                              !item.deterioration_alert
                            ) && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); void escalateItem(item); }}
                                disabled={actionLoading === `escalate:${item.visit_id}`}
                                className="inline-flex items-center gap-1 rounded-control border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                              >
                                {actionLoading === `escalate:${item.visit_id}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <ShieldAlert className="h-3 w-3" aria-hidden="true" />}
                                Escalate to Emergency
                              </button>
                            )}
                            <button onClick={(e) => { e.stopPropagation(); void openDetail(item); }} className="inline-flex items-center gap-1 rounded-control px-2 py-1.5 text-[11px] font-semibold text-teal-700 transition-colors group-hover:bg-teal-50">Open <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2.5 lg:hidden">
            {items.map((item, idx) => {
              const wait = liveWaitMinutes(item.arrival_ts, item.reviewed_at);
              const barPct = Math.max(0, Math.min(100, (wait / 60) * 100));
              return (
                <button key={item.visit_id} onClick={() => void openDetail(item)} className="card relative w-full overflow-hidden p-0 text-left transition-colors hover:border-slate-300">
                  <div className="min-w-0 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <TagMarker category={item.category} size={28} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-slate-400 tabular">{String(idx + 1).padStart(2, '0')}</span>
                            <span className="visit-chip">{item.visit_id}</span>
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                            <span>{item.age_display}</span>
                            <span className="border-l border-slate-300 pl-1.5">{sexLabel(item.sex)}</span>
                            <span className="border-l border-slate-300 pl-1.5 tabular">{formatTime(item.arrival_ts)}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <LevelBadge category={item.category} size="sm" />
                        <span className={cn('text-[11px] font-semibold tabular', wait > 30 ? 'text-orange-600' : 'text-slate-600')}>{formatWait(wait)}</span>
                      </div>
                    </div>
                    <p className="mt-2.5 line-clamp-2 text-xs text-slate-600">{item.chief_complaint || 'No complaint recorded'}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.status} />
                      <span className="text-[11px] text-slate-500">{item.effective_department || 'Unassigned'}</span>
                      {item.deterioration_alert ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-white">
                          <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> Deterioration
                        </span>
                      ) : item.requires_immediate_nurse && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-white">
                          <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> Nurse now
                        </span>
                      )}
                      <span className="ml-auto text-[11px] font-semibold text-teal-700">Open <ArrowRight className="inline h-3 w-3" strokeWidth={1.75} aria-hidden="true" /></span>
                    </div>
                  </div>
                  {wait > 30 && <span className="absolute bottom-0 left-0 h-[2px] bg-orange-500" style={{ width: `${barPct}%` }} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </>
      )}

      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        <span>Showing {data?.shown ?? 0} of {data?.total ?? 0} patients</span>
        <span className="border-l border-slate-300 pl-2">Waiting times update live</span>
        <span className="border-l border-slate-300 pl-2">{data?.sorting_rule}</span>
      </p>

      <Modal
        open={!!selected}
        onClose={() => { setSelected(null); setDetail(null); }}
        title={selected ? `Patient ${selected.visit_id}` : 'Patient'}
        size="lg"
        footer={selected ? (
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-between">
            <button onClick={() => navigate(`/results/${selected.visit_id}`)} className="btn-secondary"><ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Open full assessment</button>
            <div className="flex flex-col gap-2 sm:flex-row">
              {!selected.assessed ? (
                <button onClick={() => void analyzeSelected()} disabled={actionLoading === 'analyze'} className="btn-primary">{actionLoading === 'analyze' ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" /> : <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />} Analyze now</button>
              ) : (
                <>
                  <button
                    onClick={() => void escalateItem(selected)}
                    disabled={
                      ((selected.effective_level ?? 99) <= 2 &&
                        (selected.status === 'escalated' || selected.status === 'confirmed' || selected.status === 'overridden') &&
                        !selected.deterioration_alert) ||
                      actionLoading === `escalate:${selected.visit_id}`
                    }
                    className="btn-danger"
                  >
                    {actionLoading === `escalate:${selected.visit_id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    {selected.status === 'escalated' && (selected.effective_level ?? 99) <= 2 ? 'Escalated to Emergency' : 'Escalate to Emergency'}
                  </button>
                  <button
                    onClick={() => void confirmSelected()}
                    disabled={
                      (selected.abstain && selected.nurse_level === null) ||
                      selected.status === 'confirmed' ||
                      selected.status === 'overridden' ||
                      actionLoading === 'confirm'
                    }
                    className="btn-primary"
                  >
                    {actionLoading === 'confirm' ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    {selected.status === 'escalated' ? 'Confirm & Close' : 'Confirm'}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : undefined}
      >
        {selected && (
          <div className="space-y-4">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
              <span>{selected.age_display}</span>
              <span className="border-l border-slate-300 pl-2">{sexLabel(selected.sex)}</span>
              <span className="border-l border-slate-300 pl-2 tabular">arrived {formatTime(selected.arrival_ts)}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <TagMarker category={selected.category} size={38} />
              <LevelBadge category={selected.category} size="lg" />
              <StatusBadge status={selected.status} />
              {selected.requires_immediate_nurse && (
                <span className="badge border-red-200 bg-red-50 text-red-700">
                  <ShieldAlert className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Immediate nurse review
                </span>
              )}
              <span className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-slate-600 tabular">
                <Clock3 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> {formatWait(liveWaitMinutes(selected.arrival_ts, selected.reviewed_at))}
              </span>
            </div>
            <div className="rounded-panel border border-slate-200 bg-slate-50/60 p-3.5">
              <p className="text-xs font-medium text-slate-500">Chief complaint</p>
              <p className="mt-1 max-w-prose text-sm leading-relaxed text-slate-700">{selected.chief_complaint || 'No complaint recorded.'}</p>
              {selected.known_conditions && <p className="mt-2 text-xs text-slate-500"><span className="font-semibold text-slate-600">Known conditions:</span> {selected.known_conditions}</p>}
            </div>
            {detailLoading ? <LoadingState label="Loading patient details…" rows={2} /> : detail ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-500">Vital signs</p>
                    {detail.latest_assessment ? <VitalsPanel vitals={detail.latest_assessment.vitals} warnings={detail.latest_assessment.vital_warnings} /> : <p className="text-xs text-slate-400">No assessment yet.</p>}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-500">Red flags</p>
                    {detail.latest_assessment ? <RedFlagsPanel details={detail.latest_assessment.red_flag_details} codes={detail.latest_assessment.red_flags} abstain={detail.latest_assessment.abstain} /> : <p className="text-xs text-slate-400">No assessment yet.</p>}
                  </div>
                </div>
                {detail.latest_assessment && (
                  <div className="rounded-panel border border-slate-200 p-3.5">
                    <p className="text-xs font-medium text-slate-500">AI recommendation</p>
                    <p className="mt-1 max-w-prose text-xs leading-relaxed text-slate-600">{detail.latest_assessment.explanation}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 tabular">
                      <span>ML level {detail.latest_assessment.ml_level ?? '—'}</span>
                      <span className="border-l border-slate-300 pl-2">Final {detail.latest_assessment.abstain ? 'ABSTAIN' : `level ${detail.latest_assessment.final_level}`}</span>
                      <span className="border-l border-slate-300 pl-2">Confidence {pct(detail.latest_assessment.confidence, 0)}</span>
                      <span className="border-l border-slate-300 pl-2">{Math.round(detail.latest_assessment.assessment_ms)} ms</span>
                    </div>
                  </div>
                )}
                <div className="rounded-panel border border-slate-200 bg-slate-50/40 p-3.5">
                  <p className="mb-2.5 text-xs font-semibold text-navy-950">Continuous monitoring while waiting</p>
                  <MonitoringPanel
                    compact
                    visitId={selected.visit_id}
                    monitoring={detail.monitoring}
                    onUpdated={() => {
                      void load(true);
                      void refreshDetail(selected.visit_id);
                    }}
                  />
                </div>
                {detail.audit.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-500">Recent audit events</p>
                    <div className="space-y-1.5">
                      {detail.audit.slice(0, 4).map((e) => (
                        <div key={e.id} className="flex items-center justify-between gap-3 rounded-control border border-slate-200 px-2.5 py-1.5 text-[11px]">
                          <span className="font-semibold capitalize text-slate-600">{e.action.replace(/_/g, ' ')}</span>
                          <span className="text-slate-500 tabular">{formatTime(e.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
            {selected.abstain && <div className="flex items-start gap-2 rounded-control border border-violet-200 bg-violet-50 px-3 py-2.5 text-[11px] text-violet-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> ABSTAIN cannot be confirmed. Open the full assessment to assign a level or escalate.</div>}
          </div>
        )}
      </Modal>
    </div>
  );
}
