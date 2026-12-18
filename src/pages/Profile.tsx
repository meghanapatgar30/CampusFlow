import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  LogOut,
  Mail,
  Save,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function Profile() {
  const {
    profile,
    authMode,
    subjects,
    tasks,
    updateProfile,
    signOut,
    loadSampleWorkspace,
  } = useApp();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(profile.fullName);
  const [university, setUniversity] = useState(profile.university);
  const [major, setMajor] = useState(profile.major);
  const [currentSemester, setCurrentSemester] = useState(profile.currentSemester);
  const [dailyGoalHours, setDailyGoalHours] = useState(String(profile.dailyGoalHours || 4));
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    setFullName(profile.fullName);
    setUniversity(profile.university);
    setMajor(profile.major);
    setCurrentSemester(profile.currentSemester);
    setDailyGoalHours(String(profile.dailyGoalHours || 4));
  }, [profile]);

  const initials = (profile.fullName || 'S')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedBanner(false);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }

    const parsedGoal = Number(dailyGoalHours);
    if (!Number.isFinite(parsedGoal) || parsedGoal < 1 || parsedGoal > 16) {
      setError('Daily study goal must be between 1 and 16 hours.');
      return;
    }

    setSaving(true);
    try {
      await updateProfile({
        fullName: trimmedName,
        university: university.trim(),
        major: major.trim(),
        currentSemester: currentSemester.trim(),
        dailyGoalHours: parsedGoal,
      });
      setSavedBanner(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      navigate('/signin', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Profile Summary Header */}
      <section className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-strong)] font-display text-lg font-bold text-[var(--primary-foreground)]">
            {initials}
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-bold text-[var(--foreground)]">
              {profile.fullName || 'Student'}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-[var(--secondary-foreground)]">
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{profile.email}</span>
            </p>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs">
              {authMode === 'supabase' ? (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--success)]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Supabase Authenticated Account
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--warning)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Demo Authentication Mode · Local Testing
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-4 py-2 text-sm font-medium text-[var(--danger)] transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          Sign Out
        </button>
      </section>

      {/* Edit Profile Form */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-4">
          <User className="h-4 w-4 text-[var(--primary-strong)]" />
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Personal Information
          </h3>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-3 text-xs text-[var(--foreground)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
            <p>{error}</p>
          </div>
        )}

        {savedBanner && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--success)]/35 bg-[var(--success-soft)] p-3 text-xs font-medium text-[var(--foreground)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" />
            <span>Profile changes saved. Your name and preferences are updated across CampusFlow.</span>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-fullname"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Full Name
              </label>
              <input
                id="profile-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                value={profile.email}
                disabled
                readOnly
                className="mt-1.5 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-2 text-sm text-[var(--muted-foreground)]"
              />
            </div>

            <div>
              <label
                htmlFor="profile-university"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                University / College
              </label>
              <input
                id="profile-university"
                type="text"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. State Institute of Technology"
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>

            <div>
              <label
                htmlFor="profile-major"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Major / Program
              </label>
              <input
                id="profile-major"
                type="text"
                value={major}
                onChange={(e) => setMajor(e.target.value)}
                placeholder="e.g. B.S. Computer Science"
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>

            <div>
              <label
                htmlFor="profile-semester"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Current Semester
              </label>
              <input
                id="profile-semester"
                type="text"
                value={currentSemester}
                onChange={(e) => setCurrentSemester(e.target.value)}
                placeholder="e.g. Fall Semester"
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>

            <div>
              <label
                htmlFor="profile-goal"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Daily Study Goal (hours)
              </label>
              <input
                id="profile-goal"
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={dailyGoalHours}
                onChange={(e) => setDailyGoalHours(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {authMode === 'demo' && subjects.length === 0 && tasks.length === 0 ? (
              <button
                type="button"
                onClick={loadSampleWorkspace}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[var(--primary-strong)]" />
                Load Sample Semester Courses
              </button>
            ) : (
              <span className="text-xs text-[var(--secondary-foreground)] tabular-nums">
                {subjects.length} subjects · {tasks.length} assignments in your account
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Changes
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
