import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '../lib/format';

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; kind: ToastKind; title: string; message?: string }

interface ToastContextValue {
  toast: (kind: ToastKind, title: string, message?: string) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

const EDGE: Record<ToastKind, string> = {
  success: 'bg-emerald-500',
  error: 'bg-red-500',
  info: 'bg-sky-500',
  warning: 'bg-amber-500',
};

const ICON_TONE: Record<ToastKind, string> = {
  success: 'text-emerald-600',
  error: 'text-red-600',
  info: 'text-sky-600',
  warning: 'text-amber-600',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), []);

  const toast = useCallback((kind: ToastKind, title: string, message?: string) => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev.slice(-3), { id, kind, title, message }]);
    window.setTimeout(() => remove(id), 5200);
  }, [remove]);

  const value = useMemo<ToastContextValue>(() => ({
    toast,
    success: (title, message) => toast('success', title, message),
    error: (title, message) => toast('error', title, message),
    info: (title, message) => toast('info', title, message),
  }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5">
        {items.map((item) => {
          const Icon = ICONS[item.kind];
          return (
            <div key={item.id} className="pointer-events-auto relative flex overflow-hidden rounded-[10px] border border-slate-200 bg-white shadow-float motion-safe:animate-toast-in">
              <span className={cn('w-[3px] shrink-0', EDGE[item.kind])} aria-hidden="true" />
              <div className="flex flex-1 items-start gap-3 p-3.5 pb-4">
                <Icon className={cn('mt-0.5 h-[18px] w-[18px] shrink-0', ICON_TONE[item.kind])} strokeWidth={1.75} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-navy-950">{item.title}</p>
                  {item.message && <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{item.message}</p>}
                </div>
                <button onClick={() => remove(item.id)} className="rounded-control p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600" aria-label="Dismiss">
                  <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <span className={cn('absolute bottom-0 left-0 h-[2px] w-full origin-left motion-safe:animate-toast-timer', EDGE[item.kind])} aria-hidden="true" />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
