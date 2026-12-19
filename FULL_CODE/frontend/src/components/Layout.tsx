import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronRight, FlaskConical, Gauge, GitCompareArrows, LayoutDashboard, ListOrdered,
  LogOut, Menu, ShieldCheck, UserPlus, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/format';
import { Logo } from './Logo';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, hint: 'Today at a glance' },
  { to: '/register', label: 'New Patient', icon: UserPlus, hint: 'Register & analyze' },
  { to: '/queue', label: 'Live Queue', icon: ListOrdered, hint: 'Urgency-sorted' },
  { to: '/performance', label: 'AI Performance', icon: Gauge, hint: 'Official metrics' },
  { to: '/simulation', label: 'Queue Simulation', icon: GitCompareArrows, hint: 'FCFS vs urgency' },
  { to: '/demo', label: 'Demo Scenarios', icon: FlaskConical, hint: 'Judge walkthrough' },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  '/dashboard': { title: 'OPD Command Center', subtitle: 'Live triage picture for Chandrapuri District Hospital' },
  '/register': { title: 'Patient Registration', subtitle: 'Capture intake, then run the safety-checked AI assessment' },
  '/queue': { title: 'Live Patient Queue', subtitle: 'Critical patients move ahead of mild cases, even if they arrived later' },
  '/performance': { title: 'AI Performance', subtitle: 'Official evaluate.py results on a time-based validation split' },
  '/simulation': { title: 'Queue Simulation', subtitle: 'Simulated impact of urgency-prioritized queuing' },
  '/demo': { title: 'Demo Scenarios', subtitle: 'Four synthetic cases for the judging walkthrough' },
};

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-white/[0.07] px-5 pb-5 pt-6">
        <Logo dark />
      </div>
      <div className="px-3 pt-5">
        <p className="px-3 pb-2 text-xs font-medium text-white/40">Clinical workspace</p>
        <nav className="space-y-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              onClick={onNavigate}
              className={({ isActive }) => {
                const active = isActive || (item.to === '/queue' && location.pathname.startsWith('/results/'));
                return cn(
                  'group relative flex items-center gap-3 rounded-control px-3 py-2.5 text-sm no-underline transition-colors',
                  active ? 'bg-white/[0.08] text-white' : 'text-white/60 hover:bg-white/[0.04] hover:text-white/90',
                );
              }}
            >
              {({ isActive }) => {
                const active = isActive || (item.to === '/queue' && location.pathname.startsWith('/results/'));
                return (
                  <>
                    {active && <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-teal-400" />}
                    <item.icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-teal-300' : 'text-white/40 group-hover:text-white/70')} strokeWidth={1.75} aria-hidden="true" />
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block font-semibold">{item.label}</span>
                      <span className="mt-0.5 block text-[13px] font-normal text-slate-400">{item.hint}</span>
                    </span>
                    {active && <ChevronRight className="h-3.5 w-3.5 text-white/35" strokeWidth={1.75} aria-hidden="true" />}
                  </>
                );
              }}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="mt-auto px-4 pb-5">
        <div className="rounded-panel border border-white/[0.12] bg-white/[0.03] p-3.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <ShieldCheck className="h-4 w-4 text-emerald-300" strokeWidth={1.75} aria-hidden="true" />
            Safety layer on
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-white/55">
            Critical vital rules override the model. Every recommendation needs nurse confirmation.
          </p>
        </div>
        <div className="mt-3 flex items-center gap-3 rounded-panel border border-white/[0.1] bg-white/[0.03] p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-400/15 text-xs font-bold text-teal-200 ring-1 ring-white/15">{user?.initials || 'NA'}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">{user?.name || 'Staff'}</p>
            <p className="truncate text-[11px] text-white/50">{user?.role || 'Triage'}</p>
          </div>
          <button
            onClick={() => { logout(); navigate('/login'); }}
            className="rounded-control p-1.5 text-white/45 transition-colors hover:bg-red-500/10 hover:text-red-300"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-3 px-1 text-center text-[11px] leading-relaxed text-white/35">
          Synthetic data · Not for clinical use
        </p>
      </div>
    </div>
  );
}

export function Layout() {
  const location = useLocation();
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const meta = useMemo(() => {
    if (location.pathname.startsWith('/results/')) return { title: 'AI Triage Result', subtitle: 'Review, confirm or override the recommendation' };
    return PAGE_META[location.pathname] || { title: 'TRIAGE AI', subtitle: 'Clinical decision support' };
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[#f3f6fa]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] overflow-hidden bg-navy-950 lg:block">
        <SidebarContent />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-navy-950/55 backdrop-blur-[3px]" onClick={() => setMobileOpen(false)} aria-label="Close menu" />
          <aside className="relative h-full w-[280px] overflow-hidden bg-navy-950 shadow-float">
            <button onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 z-10 rounded-control p-2 text-white/60 transition-colors hover:bg-white/10 hover:text-white" aria-label="Close menu">
              <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[264px]">
        <header className={cn('sticky top-0 z-30 border-b border-slate-200 bg-[#f3f6fa]/92 backdrop-blur-md transition-shadow duration-200', scrolled && 'shadow-header')}>
          <div className="flex h-[72px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button onClick={() => setMobileOpen(true)} className="rounded-control border border-slate-300 bg-white p-2 text-slate-600 transition-colors hover:border-slate-400 lg:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-lg font-semibold text-navy-950 sm:text-xl">{meta.title}</h1>
              <p className="hidden truncate text-[13px] text-slate-500 sm:block">{meta.subtitle}</p>
            </div>
            <div className="hidden items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 md:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" /> Synthetic demo
            </div>
            <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 sm:flex">
              <span className="font-mono text-[12px] font-medium text-navy-950">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
              <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
              <span className="font-medium">{now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</span>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-950 text-[11px] font-bold text-teal-200 ring-1 ring-navy-950/20 ring-offset-2 ring-offset-[#f3f6fa]" title={user?.name}>
              {user?.initials || 'NA'}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
        <footer className="mx-auto w-full max-w-[1500px] px-4 pb-8 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-1 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:justify-between">
            <span>TRIAGE AI · ZENITH '26 Healthcare Hackathon · HC-01 / H1</span>
            <span>Clinician-assisting prototype. Synthetic data only. Not for clinical use.</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
