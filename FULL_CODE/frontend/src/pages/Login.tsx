import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { MedicalIllustration } from '../components/MedicalIllustration';
import { Spinner } from '../components/ui';
import { cn } from '../lib/format';

const DEMO = { email: 'nurse@triageai.demo', password: 'TriageAI@2026' };

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(DEMO.email);
  const [password, setPassword] = useState(DEMO.password);
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const from = (location.state as { from?: string } | null)?.from || '/dashboard';
  const nurseSelected = email === DEMO.email && password === DEMO.password;
  const adminSelected = email === 'admin@triageai.demo' && password === 'Admin@2026';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#fbfcfe] lg:grid lg:grid-cols-[1.08fr_0.92fr]">
      <section className="relative hidden overflow-hidden bg-navy-950 lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-80" aria-hidden="true" />
        <div className="relative flex h-full flex-col px-10 py-9 xl:px-16">
          <div className="flex items-center justify-between">
            <Logo dark />
            <span className="rounded-full border border-white/12 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-white/55">ZENITH '26 · HC-01</span>
          </div>

          <div className="my-auto max-w-[600px] py-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/20 bg-teal-400/[0.08] px-3 py-1.5 text-[11px] font-medium text-teal-200">
              <Sparkles className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" /> Clinician-assisting triage
            </div>
            <h1 className="mt-5 max-w-[560px] font-display text-[42px] font-bold leading-[1.06] tracking-[-0.035em] text-white xl:text-[56px]">
              Smarter triage.<br />Faster response.<br />Safer care.
            </h1>
            <p className="mt-5 max-w-[480px] text-[15px] leading-relaxed text-white/60">
              AI decision support for an overloaded government OPD. Identify emergencies, prioritize the queue and keep a nurse in control of every decision.
            </p>
            <div className="mt-8">
              <MedicalIllustration />
            </div>

            <div className="mt-8 grid max-w-[480px] grid-cols-3 divide-x divide-white/12 border-t border-white/10 pt-5">
              {[
                ['5 levels', 'Resuscitation to non-urgent'],
                ['30 flags', 'Safety-rule red flags'],
                ['<1 sec', 'Per assessment'],
              ].map(([value, label], i) => (
                <div key={value} className={cn('pr-4', i > 0 && 'pl-4')}>
                  <p className="font-display text-[26px] font-semibold leading-none text-white">{value}</p>
                  <p className="mt-1.5 max-w-[110px] text-xs leading-snug text-white/45">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-5 text-[11px] text-white/35">
            <span>Chandrapuri District Hospital · Synthetic demo</span>
            <span>Not for clinical use</span>
          </div>
        </div>
      </section>

      <section className="relative flex min-h-screen flex-col bg-[#fbfcfe]">
        <div className="flex items-center justify-between px-5 py-5 lg:hidden">
          <Logo />
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">Synthetic demo</span>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8 lg:px-12">
          <div className="w-full max-w-[420px]">
            <div className="hidden lg:block">
              <div className="mb-8 flex items-center gap-2 text-xs font-medium text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" /> Secure staff workspace
              </div>
            </div>
            <h2 className="font-display text-[32px] font-bold leading-tight tracking-[-0.03em] text-navy-950">Welcome back</h2>
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-slate-500">Sign in to the OPD triage workspace. The nurse always makes the final decision.</p>

            <form onSubmit={onSubmit} className="mt-7 space-y-4">
              <div>
                <label className="label" htmlFor="email">Staff email</label>
                <div className="group relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-teal-600" strokeWidth={1.75} aria-hidden="true" />
                  <input id="email" type="email" autoComplete="username" className="input pl-10" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nurse@hospital.org" required />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="label" htmlFor="password">Password</label>
                  <span className="mb-1.5 text-[11px] font-medium text-slate-500">Demo access enabled</span>
                </div>
                <div className="group relative">
                  <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-teal-600" strokeWidth={1.75} aria-hidden="true" />
                  <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="input pl-10 pr-11" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" required />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy-950" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="group flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-600">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="peer sr-only" />
                  <span className="flex h-[18px] w-[18px] items-center justify-center rounded-[4px] border border-slate-400 bg-white text-transparent transition-colors group-hover:border-slate-600 peer-checked:border-navy-950 peer-checked:bg-navy-950 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-500">
                    <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
                  </span>
                  Keep me signed in
                </label>
                <span className="text-[11px] font-medium text-slate-500">Contact IT for access</span>
              </div>

              {error && <div className="rounded-control border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-red-700">{error}</div>}

              <button type="submit" disabled={loading} className="btn-primary w-full py-3 text-[13px]">
                {loading ? <><Spinner className="h-4 w-4 border-white/30 border-t-white" /> Signing in…</> : <>Sign in to TRIAGE AI <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></>}
              </button>
            </form>

            <div className="mt-6 rounded-panel border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Demo credentials</p>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">Prefilled</span>
              </div>
              <div className="mt-3 space-y-2" role="group" aria-label="Demo credentials">
                <button
                  type="button"
                  aria-pressed={nurseSelected}
                  onClick={() => { setEmail(DEMO.email); setPassword(DEMO.password); }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-control border px-3 py-2.5 text-left transition-colors',
                    nurseSelected ? 'border-navy-950 bg-navy-50/50 ring-1 ring-navy-950' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1', nurseSelected ? 'bg-navy-950 text-teal-200 ring-navy-950' : 'bg-slate-100 text-slate-500 ring-slate-200')}>
                    <UserRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-navy-950">Triage Nurse</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{DEMO.email}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[11px] font-medium text-slate-500 tabular">{DEMO.password}</span>
                    <span className={cn('flex h-4 w-4 items-center justify-center rounded-full border', nurseSelected ? 'border-navy-950 bg-navy-950 text-white' : 'border-slate-300 bg-white text-transparent')}>
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} aria-hidden="true" />
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  aria-pressed={adminSelected}
                  onClick={() => { setEmail('admin@triageai.demo'); setPassword('Admin@2026'); }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-control border px-3 py-2.5 text-left transition-colors',
                    adminSelected ? 'border-navy-950 bg-navy-50/50 ring-1 ring-navy-950' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1', adminSelected ? 'bg-navy-950 text-teal-200 ring-navy-950' : 'bg-slate-100 text-slate-500 ring-slate-200')}>
                    <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-navy-950">OPD Lead</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">admin@triageai.demo</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[11px] font-medium text-slate-500 tabular">Admin@2026</span>
                    <span className={cn('flex h-4 w-4 items-center justify-center rounded-full border', adminSelected ? 'border-navy-950 bg-navy-950 text-white' : 'border-slate-300 bg-white text-transparent')}>
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} aria-hidden="true" />
                    </span>
                  </div>
                </button>
              </div>
            </div>

            <div className="mt-6 flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50/60 px-3 py-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-[11px] leading-relaxed text-amber-800">Synthetic hackathon prototype. All records are fictional. TRIAGE AI assists staff and is not a diagnosis or a substitute for clinical judgement.</p>
            </div>
          </div>
        </div>
        <div className="px-5 pb-5 text-center text-[11px] text-slate-500 lg:px-12">© 2026 TRIAGE AI · ZENITH '26 Healthcare Hackathon</div>
      </section>
    </div>
  );
}
