import { cn } from '../lib/format';

export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <div className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-teal-600', className)}>
      <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" fill="none" aria-hidden="true">
        <path d="M4 21h8l3.2-9 5.8 17 3.8-11 2.3 3H36" stroke="white" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="absolute inset-0 rounded-control ring-1 ring-inset ring-white/15" />
    </div>
  );
}

export function Logo({ dark = false, compact = false, className }: { dark?: boolean; compact?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <LogoMark className={compact ? 'h-9 w-9' : 'h-10 w-10'} />
      <div className="leading-none">
        <div className={cn('font-display text-[21px] font-bold tracking-[-0.03em]', dark ? 'text-white' : 'text-navy-950')}>
          TRIAGE<span className="text-teal-500"> AI</span>
        </div>
        {!compact && (
          <div className={cn('mt-1.5 text-[10px] font-medium', dark ? 'text-white/50' : 'text-slate-500')}>
            Clinical decision support
          </div>
        )}
      </div>
    </div>
  );
}
