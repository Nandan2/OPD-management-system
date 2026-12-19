import type { ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn, levelTheme, statusStyle, tagInk, tagMark } from '../lib/format';

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <span className={cn('inline-block animate-spin rounded-full border-2 border-slate-200 border-t-teal-600', className)} aria-hidden="true" />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('card', className)}>{children}</div>;
}

export function SectionCard({
  title, subtitle, action, children, className, bodyClassName,
}: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('card overflow-hidden', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-navy-950">{title}</h2>
          {subtitle && <p className="mt-0.5 max-w-prose text-[13px] leading-relaxed text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className={cn('p-5 sm:p-6', bodyClassName)}>{children}</div>
    </section>
  );
}

function LineArt({ kind }: { kind: 'clipboard' | 'queue' | 'shield' }) {
  return (
    <svg viewBox="0 0 84 72" className="h-[68px] w-[80px]" fill="none" aria-hidden="true">
      {kind === 'clipboard' && (
        <>
          <rect x="19" y="14" width="46" height="50" rx="5" stroke="#2d4e80" strokeWidth="1.5" />
          <rect x="32" y="9" width="20" height="10" rx="3" fill="#fff" stroke="#0d9488" strokeWidth="1.5" />
          <path d="M29 32h26M29 41h26M29 50h15" stroke="#2d4e80" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {kind === 'queue' && (
        <>
          <path d="M17 19h50M17 34h50M17 49h34" stroke="#2d4e80" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="12" cy="19" r="3" fill="#fff" stroke="#2d4e80" strokeWidth="1.5" />
          <circle cx="12" cy="34" r="3" fill="#fff" stroke="#0d9488" strokeWidth="1.5" />
          <circle cx="12" cy="49" r="3" fill="#fff" stroke="#2d4e80" strokeWidth="1.5" />
          <path d="M62 44v14M56 52l6 6 6-6" stroke="#0d9488" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'shield' && (
        <>
          <path d="M42 10 63 18v19c0 14-9 23-21 28-12-5-21-14-21-28V18l21-8Z" stroke="#2d4e80" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="m33 37 6.5 6.5L52 31" stroke="#0d9488" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export function LoadingState({ label = 'Loading clinical data…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label={label}>
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500"><Spinner className="h-4 w-4" /> {label}</div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-panel border border-slate-200 bg-white p-4" style={{ opacity: 1 - i * 0.12 }}>
          <div className="skeleton h-9 w-9 shrink-0 rounded-control" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3 w-2/5" />
            <div className="skeleton h-2.5 w-3/4" />
          </div>
          <div className="skeleton hidden h-6 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-panel border border-red-200 bg-red-50/50 px-6 py-10 text-center">
      <svg viewBox="0 0 84 64" className="h-[56px] w-[72px]" fill="none" aria-hidden="true">
        <path d="M42 10 68 54H16L42 10Z" stroke="#b91c1c" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M42 26v13" stroke="#b91c1c" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="42" cy="45" r="1.6" fill="#b91c1c" />
      </svg>
      <p className="mt-3 max-w-lg text-sm font-medium text-red-800">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="btn-secondary mt-4">
          <RefreshCw className="h-4 w-4" strokeWidth={1.75} /> Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, message, action, art = 'clipboard' }: { title: string; message?: string; action?: ReactNode; art?: 'clipboard' | 'queue' | 'shield' }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-panel border border-dashed border-slate-300 bg-slate-50/50 px-6 py-10 text-center">
      <LineArt kind={art} />
      <p className="mt-3 text-sm font-semibold text-navy-950">{title}</p>
      {message && <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** The 28px triage-tag marker used in queue rows, dashboard rows and modals. */
export function TagMarker({ category, size = 28, className }: { category: string | number | null | undefined; size?: number; className?: string }) {
  const theme = levelTheme(category);
  const key = String(category ?? 'Pending');
  const pending = key === 'Pending';
  const abstain = key === 'ABSTAIN';
  return (
    <span
      className={cn('tag-marker', abstain && 'triage-tag--abstain', className)}
      title={theme.name}
      aria-label={theme.name}
      style={{
        width: size,
        height: Math.round(size * 1.16),
        fontSize: abstain ? Math.round(size * 0.46) : Math.round(size * 0.62),
        backgroundColor: pending ? '#ffffff' : theme.hex,
        color: pending ? '#64748b' : tagInk(key),
        border: pending ? '1.5px dashed #94a3b8' : undefined,
      }}
    >
      {tagMark(key)}
    </span>
  );
}

export function LevelBadge({ category, size = 'md', dot = true, className }: { category: string | number | null | undefined; size?: 'sm' | 'md' | 'lg'; dot?: boolean; className?: string }) {
  const theme = levelTheme(category);
  const key = String(category ?? 'Pending');
  const pending = key === 'Pending';
  const abstain = key === 'ABSTAIN';
  void dot;
  return (
    <span
      className={cn(
        'tag-notch inline-flex items-center gap-1.5 whitespace-nowrap font-semibold leading-none',
        pending && 'border border-dashed border-slate-400 bg-white text-slate-600',
        size === 'sm' && 'px-2 py-1 text-[11px]',
        size === 'md' && 'px-2.5 py-1.5 text-xs',
        size === 'lg' && 'px-3 py-1.5 text-[13px]',
        className,
      )}
      style={pending ? undefined : {
        backgroundColor: theme.hex,
        color: tagInk(key),
        backgroundImage: abstain ? 'repeating-linear-gradient(135deg, rgba(255,255,255,.13) 0 2px, transparent 2px 8px)' : undefined,
      }}
    >
      {theme.name}
    </span>
  );
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const s = statusStyle(status);
  return <span className={cn('badge whitespace-nowrap', s.className, className)}>{s.label}</span>;
}

export function ConfidenceBar({ value, tone = 'teal', className }: { value: number; tone?: 'teal' | 'amber' | 'red' | 'violet'; className?: string }) {
  const colors = { teal: 'bg-teal-500', amber: 'bg-amber-400', red: 'bg-red-500', violet: 'bg-violet-500' };
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', colors[tone])} style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

export function MetricCard({
  label, value, sub, icon, tone = 'teal', className, onClick,
}: { label: string; value: ReactNode; sub?: ReactNode; icon: ReactNode; tone?: 'teal' | 'red' | 'orange' | 'amber' | 'green' | 'violet' | 'navy'; className?: string; onClick?: () => void }) {
  const tones = {
    teal: 'text-teal-700',
    red: 'text-red-600',
    orange: 'text-orange-600',
    amber: 'text-amber-700',
    green: 'text-green-700',
    violet: 'text-violet-700',
    navy: 'text-navy-700',
  };
  return (
    <div
      onClick={onClick}
      className={cn('card group relative overflow-hidden p-5', onClick && 'cursor-pointer transition-colors hover:border-slate-300 hover:bg-slate-50/60', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <div className="mt-2 font-display text-[28px] font-semibold leading-none tracking-[-0.02em] text-navy-950 tabular">{value}</div>
          {sub && <div className="mt-2 text-xs leading-relaxed text-slate-500">{sub}</div>}
        </div>
        <span className={cn('shrink-0', tones[tone])}>
          <span className="flex h-8 w-8 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]" aria-hidden="true">{icon}</span>
        </span>
      </div>
    </div>
  );
}

export function InfoRow({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-200 py-2.5 last:border-0">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <span className={cn('text-right text-xs font-semibold text-navy-950 tabular', mono && 'font-mono')}>{value}</span>
    </div>
  );
}

export function Notice({ children, tone = 'slate', className }: { children: ReactNode; tone?: 'slate' | 'amber' | 'red' | 'teal' | 'violet'; className?: string }) {
  const tones = {
    slate: 'border-slate-200 bg-slate-50 text-slate-600',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    red: 'border-red-200 bg-red-50 text-red-800',
    teal: 'border-teal-200 bg-teal-50 text-teal-800',
    violet: 'border-violet-200 bg-violet-50 text-violet-800',
  };
  return <div className={cn('rounded-control border px-3.5 py-3 text-xs leading-relaxed', tones[tone], className)}>{children}</div>;
}
