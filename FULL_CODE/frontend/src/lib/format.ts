import type { TriageCategory } from './types';

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export interface LevelTheme {
  key: string;
  name: string;
  tag: string;
  hex: string;
  text: string;
  bg: string;
  border: string;
  chip: string;
  softChip: string;
  gradient: string;
  glow: string;
  ring: string;
  target: string;
}

export const LEVEL_THEMES: Record<string, LevelTheme> = {
  '1': {
    key: '1', name: 'Resuscitation', tag: 'Level 1 · Immediate', hex: '#dc2626',
    text: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200', chip: 'bg-red-600 text-white',
    softChip: 'bg-red-100 text-red-700', gradient: 'from-red-600 to-rose-500',
    glow: 'shadow-[0_12px_40px_-12px_rgba(220,38,38,0.55)]', ring: 'ring-red-500/30', target: 'Immediately',
  },
  '2': {
    key: '2', name: 'Emergency', tag: 'Level 2 · Emergency', hex: '#ea580c',
    text: 'text-orange-700', bg: 'bg-orange-50', border: 'border-orange-200', chip: 'bg-orange-500 text-white',
    softChip: 'bg-orange-100 text-orange-700', gradient: 'from-orange-500 to-amber-500',
    glow: 'shadow-[0_12px_40px_-12px_rgba(234,88,12,0.5)]', ring: 'ring-orange-500/30', target: 'Within 10–15 minutes',
  },
  '3': {
    key: '3', name: 'Urgent', tag: 'Level 3 · Urgent', hex: '#d97706',
    text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', chip: 'bg-amber-400 text-navy-950',
    softChip: 'bg-amber-100 text-amber-800', gradient: 'from-amber-400 to-yellow-400',
    glow: 'shadow-[0_12px_40px_-12px_rgba(217,119,6,0.45)]', ring: 'ring-amber-400/30', target: 'Within 30–60 minutes',
  },
  '4': {
    key: '4', name: 'Less Urgent', tag: 'Level 4 · Less Urgent', hex: '#16a34a',
    text: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200', chip: 'bg-green-600 text-white',
    softChip: 'bg-green-100 text-green-700', gradient: 'from-green-600 to-emerald-500',
    glow: 'shadow-[0_12px_40px_-12px_rgba(22,163,74,0.4)]', ring: 'ring-green-500/30', target: 'Within 2 hours',
  },
  '5': {
    key: '5', name: 'Non-Urgent', tag: 'Level 5 · Non-Urgent', hex: '#0d9488',
    text: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200', chip: 'bg-teal-600 text-white',
    softChip: 'bg-teal-100 text-teal-700', gradient: 'from-teal-600 to-cyan-500',
    glow: 'shadow-[0_12px_40px_-12px_rgba(13,148,136,0.45)]', ring: 'ring-teal-500/30', target: 'Routine queue',
  },
  ABSTAIN: {
    key: 'ABSTAIN', name: 'Cannot assess', tag: 'ABSTAIN · Nurse review', hex: '#7c3aed',
    text: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200', chip: 'bg-violet-600 text-white',
    softChip: 'bg-violet-100 text-violet-700', gradient: 'from-violet-600 to-fuchsia-600',
    glow: 'shadow-[0_12px_40px_-12px_rgba(124,58,237,0.5)]', ring: 'ring-violet-500/30', target: 'Send to nurse now',
  },
  Pending: {
    key: 'Pending', name: 'Not yet assessed', tag: 'Pending assessment', hex: '#64748b',
    text: 'text-slate-600', bg: 'bg-slate-100', border: 'border-slate-200', chip: 'bg-slate-600 text-white',
    softChip: 'bg-slate-200 text-slate-700', gradient: 'from-slate-500 to-slate-400',
    glow: 'shadow-[0_12px_40px_-12px_rgba(100,116,139,0.35)]', ring: 'ring-slate-400/30', target: 'Awaiting assessment',
  },
};

export function levelTheme(category: string | number | null | undefined): LevelTheme {
  const key = String(category ?? 'Pending');
  return LEVEL_THEMES[key] || LEVEL_THEMES.Pending;
}

/** Ink that stays readable on a solid level-colour triage tag. */
export function tagInk(category: string | number | null | undefined): string {
  const key = String(category ?? 'Pending');
  if (key === 'Pending') return '#475569';
  if (key === '1' || key === 'ABSTAIN') return '#ffffff';
  return '#08172d';
}

/** Short mark shown inside the 28px tag marker. */
export function tagMark(category: string | number | null | undefined): string {
  const key = String(category ?? 'Pending');
  if (key === 'ABSTAIN') return 'A';
  if (key === 'Pending') return '–';
  return key;
}

export const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  pending_assessment: { label: 'Pending assessment', className: 'bg-slate-100 text-slate-600 border-slate-200' },
  pending_confirmation: { label: 'Awaiting confirmation', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  confirmed: { label: 'Confirmed', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  overridden: { label: 'Overridden', className: 'bg-amber-50 text-amber-800 border-amber-300' },
  escalated: { label: 'Escalated to Emergency', className: 'bg-red-50 text-red-700 border-red-200' },
};

export function statusStyle(status: string): { label: string; className: string } {
  return STATUS_STYLES[status] || { label: status.replace(/_/g, ' '), className: 'bg-slate-100 text-slate-600 border-slate-200' };
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function formatWait(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return '<1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function liveWaitMinutes(arrivalIso: string, freezeAt?: string | null): number {
  const start = new Date(arrivalIso).getTime();
  const end = freezeAt ? new Date(freezeAt).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, (end - start) / 60000);
}

export function pct(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function num(value: number | null | undefined, fallback = '—', digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return Number(value).toFixed(digits);
}

export function sexLabel(sex: string): string {
  if (sex === 'M') return 'Male';
  if (sex === 'F') return 'Female';
  return 'Other';
}

export function categoryLabel(category: string): string {
  return levelTheme(category).name;
}

export type { TriageCategory };
