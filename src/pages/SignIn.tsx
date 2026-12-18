import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiRequestError, resendConfirmationEmail } from '../services/apiClient';

export default function SignIn() {
  const { theme, toggleTheme, signIn, signInDemo, storageStatus } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget =
    (location.state as { from?: string } | null)?.from || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const hashParams = new URLSearchParams(
      location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
    );

    const hashError = hashParams.get('error_description') || searchParams.get('error_description');
    if (hashError) {
      setError(hashError.replace(/\+/g, ' '));
      return;
    }

    if (
      searchParams.get('confirmed') === '1' ||
      hashParams.get('type') === 'signup' ||
      hashParams.get('access_token')
    ) {
      setInfoMessage('Email confirmed! Sign in below with your email address and password.');
    }
  }, [location.search, location.hash]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setNeedsConfirmation(false);

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signIn(trimmedEmail, password);
      if (res.authenticated) {
        navigate(redirectTarget, { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'EMAIL_NOT_CONFIRMED') {
        setNeedsConfirmation(true);
      }
      setError(
        err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendConfirmation() {
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter your email address above first so we can resend your confirmation link.');
      return;
    }
    setResending(true);
    setError(null);
    try {
      const res = await resendConfirmationEmail(trimmedEmail);
      setNeedsConfirmation(false);
      setInfoMessage(res.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to resend confirmation email right now.'
      );
    } finally {
      setResending(false);
    }
  }

  async function handleDemoSignIn() {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await signInDemo();
      if (res.authenticated) {
        navigate(redirectTarget, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch demo session.');
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Top Bar */}
      <header className="flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 sm:px-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary-strong)] text-[var(--primary-foreground)]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-[var(--foreground)]">
            CampusFlow
          </span>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      {/* Main Content */}
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md space-y-6">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs sm:p-8">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--primary-strong)]">
                Calm Academic Productivity
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
                Sign in to CampusFlow
              </h1>
              <p className="mt-1.5 text-sm text-[var(--secondary-foreground)]">
                Access your subjects, deadlines, calendar, and study plans.
              </p>
            </div>

            {!storageStatus.supabaseConfigured && (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--foreground)]"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[var(--danger)]">
                      Supabase Configuration Required
                    </p>
                    <p className="leading-relaxed text-[var(--secondary-foreground)]">
                      {storageStatus.supabaseError ||
                        'Real email/password authentication cannot run until Supabase environment variables are configured.'}
                    </p>
                    {storageStatus.missingSupabaseVars && storageStatus.missingSupabaseVars.length > 0 && (
                      <p className="font-mono text-[11px] text-[var(--foreground)]">
                        Missing: {storageStatus.missingSupabaseVars.join(', ')}
                      </p>
                    )}
                    <p className="leading-relaxed text-[var(--secondary-foreground)]">
                      Add <code className="font-mono text-[11px]">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                      <code className="font-mono text-[11px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{' '}
                      in Secrets, and run <code className="font-mono text-[11px]">supabase/schema.sql</code>{' '}
                      in your Supabase SQL Editor.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {infoMessage && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-[var(--success)]/35 bg-[var(--success-soft)] p-3.5 text-xs text-[var(--foreground)]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                <p className="leading-relaxed">{infoMessage}</p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--foreground)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
                <div className="space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  {needsConfirmation && (
                    <button
                      type="button"
                      onClick={handleResendConfirmation}
                      disabled={resending}
                      className="inline-flex items-center gap-1.5 font-semibold text-[var(--primary-strong)] underline hover:no-underline disabled:opacity-60"
                    >
                      {resending ? 'Sending confirmation link...' : 'Resend confirmation email'}
                    </button>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="signin-email"
                  className="block text-xs font-medium text-[var(--foreground)]"
                >
                  Email Address
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@university.edu"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] py-2.5 pl-10 pr-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="signin-password"
                  className="block text-xs font-medium text-[var(--foreground)]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] py-2.5 pl-10 pr-10 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || demoLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary-strong)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            {!storageStatus.supabaseConfigured && (
              <div className="mt-5 border-t border-[var(--border)] pt-5">
                <p className="mb-2.5 text-[11px] leading-relaxed text-[var(--secondary-foreground)]">
                  Need to inspect the interface before configuring Supabase? Use a temporary local
                  preview session (disabled automatically once Supabase keys are added):
                </p>
                <button
                  type="button"
                  onClick={handleDemoSignIn}
                  disabled={submitting || demoLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] disabled:opacity-60"
                >
                  {demoLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Opening Temporary Demo Preview...
                    </>
                  ) : (
                    'Preview in Temporary Demo Workspace'
                  )}
                </button>
              </div>
            )}

            <p className="mt-6 text-center text-xs text-[var(--secondary-foreground)]">
              Don&apos;t have an account yet?{' '}
              <Link
                to="/signup"
                className="font-semibold text-[var(--primary-strong)] hover:underline"
              >
                Create an account
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
