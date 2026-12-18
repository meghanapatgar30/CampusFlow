import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SubjectFormModal } from '../components/subjects/SubjectFormModal';
import { TaskFormModal } from '../components/tasks/TaskFormModal';
import { DashboardSkeleton, Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { generateFallbackDailyRecommendations } from '../lib/fallbackPlanner';
import {
  addDaysIso,
  cn,
  formatDateLong,
  formatMinutes,
  formatRelativeDue,
  getTodayIso,
  isOverdue,
} from '../lib/utils';
import {
  ApiRequestError,
  clearClientQuotaCooldown,
  getClientQuotaCooldown,
  requestDailyAiRecommendations,
} from '../services/apiClient';
import type { DailyAiRecommendationsResponse } from '../types';

export default function Dashboard() {
  const navigate = useNavigate();
  const {
    isLoading,
    profile,
    authUser,
    authMode,
    subjects,
    tasks,
    calendarEvents,
    activities,
    taskStats,
    subjectStats,
    toggleTaskComplete,
    loadSampleWorkspace,
    theme,
  } = useApp();

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiData, setAiData] = useState<DailyAiRecommendationsResponse | null>(null);
  const [aiCooldown, setAiCooldown] = useState(() => getClientQuotaCooldown());
  const aiInFlightRef = useRef(false);

  const todayIso = getTodayIso();
  const displayName = profile.fullName || authUser?.fullName || 'Student';
  const firstName = displayName.split(' ')[0] || 'Student';
  const hour = new Date().getHours();
  const greetingPrefix =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const subjectMap = useMemo(() => {
    const map = new Map<string, (typeof subjects)[number]>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const upcomingDeadlines = useMemo(() => {
    return tasks
      .filter((t) => t.status !== 'Completed')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 6);
  }, [tasks]);

  // Dynamic weekly study progress computed from actual tasks across a 7-day rolling window
  const weeklyProgressData = useMemo(() => {
    const days: Array<{ day: string; completedHours: number; plannedHours: number }> = [];
    for (let offset = -4; offset <= 2; offset++) {
      const iso = addDaysIso(offset, todayIso);
      const dateObj = new Date(`${iso}T00:00:00`);
      const label = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
      const dayTasks = tasks.filter((t) => t.dueDate === iso);
      const completedMins = dayTasks
        .filter((t) => t.status === 'Completed')
        .reduce((acc, t) => acc + t.estimatedMinutes, 0);
      const plannedMins = dayTasks
        .filter((t) => t.status !== 'Completed')
        .reduce((acc, t) => acc + t.estimatedMinutes, 0);

      days.push({
        day: label,
        completedHours: Number((completedMins / 60).toFixed(1)),
        plannedHours: Number((plannedMins / 60).toFixed(1)),
      });
    }
    return days;
  }, [tasks, todayIso]);

  const fetchAiRecommendations = useCallback(
    async (options?: { forceRetry?: boolean }) => {
      if (aiInFlightRef.current) return;

      const upcomingTasks = tasks
        .filter((t) => t.status !== 'Completed')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 6)
        .map((t) => ({
          title: t.title,
          subjectName: subjectMap.get(t.subjectId)?.name || 'General',
          priority: t.priority,
          dueDate: t.dueDate,
          estimatedMinutes: t.estimatedMinutes,
        }));

      const upcomingExams = calendarEvents
        .filter((e) => e.eventType === 'exam' && e.date >= todayIso)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 4)
        .map((e) => ({ title: e.title, date: e.date }));

      const payload = {
        currentDate: todayIso,
        stats: {
          total: taskStats.total,
          completed: taskStats.completed,
          pending: taskStats.pending,
          overdue: taskStats.overdue,
        },
        upcomingTasks,
        upcomingExams,
      };

      if (options?.forceRetry) {
        clearClientQuotaCooldown();
        setAiCooldown(getClientQuotaCooldown());
      } else {
        const currentCooldown = getClientQuotaCooldown();
        if (currentCooldown.blocked) {
          setAiCooldown(currentCooldown);
          setAiData(generateFallbackDailyRecommendations(payload));
          setAiError(null);
          return;
        }
      }

      aiInFlightRef.current = true;
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await requestDailyAiRecommendations(payload);
        setAiData(res);
        setAiCooldown(getClientQuotaCooldown());
      } catch (err) {
        const isApiErr = err instanceof ApiRequestError;
        setAiCooldown(getClientQuotaCooldown());
        if (
          isApiErr &&
          (err.code === 'QUOTA_EXHAUSTED' ||
            err.code === 'RATE_LIMITED' ||
            err.code === 'UNAVAILABLE' ||
            err.code === 'NOT_CONFIGURED' ||
            err.status === 429 ||
            err.status === 503)
        ) {
          setAiData(generateFallbackDailyRecommendations(payload));
          setAiError(null);
        } else {
          setAiError(
            err instanceof Error ? err.message : 'Unable to load AI study recommendations right now.'
          );
        }
      } finally {
        setAiLoading(false);
        aiInFlightRef.current = false;
      }
    },
    [tasks, calendarEvents, subjectMap, todayIso, taskStats]
  );

  useEffect(() => {
    if (!aiCooldown.blocked) return;
    const timer = window.setInterval(() => {
      const next = getClientQuotaCooldown();
      setAiCooldown(next);
      if (!next.blocked) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [aiCooldown.blocked]);

  useEffect(() => {
    if (!isLoading && !aiData && !aiError) {
      fetchAiRecommendations();
    }
  }, [isLoading, aiData, aiError, fetchAiRecommendations]);

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-8">
      {/* Welcome Header & Quick Actions */}
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border)] pb-6 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-xs font-medium text-[var(--muted-foreground)] tabular-nums">
            {formatDateLong()}
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[var(--foreground)] sm:text-3xl">
            {greetingPrefix}, {firstName}!
          </h2>
          <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
            {profile.currentSemester || 'Current Semester'} · {taskStats.pending} active
            assignments across {subjects.length} subjects
            {profile.email ? (
              <>
                {' · '}
                <Link
                  to="/profile"
                  className="font-medium text-[var(--primary-strong)] hover:underline"
                >
                  {profile.email}
                </Link>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {authMode === 'demo' && subjects.length === 0 && tasks.length === 0 && (
            <button
              type="button"
              onClick={loadSampleWorkspace}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--primary-soft)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--primary-light)] dark:hover:bg-[var(--surface-elevated)] whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4 text-[var(--primary-strong)]" />
              Load Sample Semester
            </button>
          )}
          <button
            type="button"
            onClick={() => setTaskModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-strong)] px-3.5 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Assignment
          </button>
          <button
            type="button"
            onClick={() => navigate('/ai-planner')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4 text-[var(--primary-strong)]" />
            AI Study Plan
          </button>
          <button
            type="button"
            onClick={() => setSubjectModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-4 w-4 text-[var(--secondary-foreground)]" />
            Add Subject
          </button>
        </div>
      </section>

      {/* Dynamic KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">
            Total Assignments
          </p>
          <p className="mt-2 font-display text-3xl font-bold text-[var(--foreground)] tabular-nums">
            {taskStats.total}
          </p>
          <p className="mt-2 text-xs text-[var(--muted-foreground)] tabular-nums">
            {formatMinutes(taskStats.totalMinutes)} total estimated study
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--secondary-foreground)]">
              Completed Assignments
            </p>
            <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-[var(--foreground)] tabular-nums">
            {taskStats.completed}
          </p>
          <p className="mt-2 text-xs font-medium text-[var(--success)] tabular-nums">
            {taskStats.completionRate}% overall completion
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--secondary-foreground)]">
              Pending Assignments
            </p>
            <Clock className="h-4 w-4 text-[var(--primary-strong)]" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-[var(--foreground)] tabular-nums">
            {taskStats.pending}
          </p>
          <p className="mt-2 text-xs text-[var(--muted-foreground)] tabular-nums">
            {taskStats.inProgress} currently in progress
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--secondary-foreground)]">
              Overdue Assignments
            </p>
            <AlertTriangle
              className={cn(
                'h-4 w-4',
                taskStats.overdue > 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--muted-foreground)]'
              )}
            />
          </div>
          <p
            className={cn(
              'mt-2 font-display text-3xl font-bold tabular-nums',
              taskStats.overdue > 0 ? 'text-[var(--danger)]' : 'text-[var(--foreground)]'
            )}
          >
            {taskStats.overdue}
          </p>
          <p className="mt-2 text-xs text-[var(--muted-foreground)]">
            {taskStats.overdue > 0 ? 'Requires immediate focus' : 'All deadlines on track'}
          </p>
        </div>
      </section>

      {/* Main Grid: Weekly Study Progress + AI Recommendations */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Weekly Study Progress Chart */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
                Weekly Study Progress
              </h3>
              <p className="mt-0.5 text-xs text-[var(--secondary-foreground)]">
                Completed vs. scheduled assignment hours across the current week
              </p>
            </div>
            <Link
              to="/progress"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-strong)] hover:underline whitespace-nowrap shrink-0"
            >
              Full analytics
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyProgressData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={theme === 'dark' ? '#3A4B3D' : '#E3E5DA'}
                />
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  unit="h"
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <Tooltip
                  cursor={{
                    fill:
                      theme === 'dark'
                        ? 'rgba(52,75,57,0.35)'
                        : 'rgba(230,235,221,0.55)',
                  }}
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#26392D' : '#FFFFFF',
                    borderColor: theme === 'dark' ? '#3A4B3D' : '#E3E5DA',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: theme === 'dark' ? '#F1F1E7' : '#344538',
                  }}
                />
                <Bar
                  dataKey="completedHours"
                  name="Completed (hrs)"
                  fill={theme === 'dark' ? '#A2B995' : '#53674F'}
                  radius={[4, 4, 0, 0]}
                  barSize={20}
                />
                <Bar
                  dataKey="plannedHours"
                  name="Scheduled (hrs)"
                  fill={theme === 'dark' ? '#668A88' : '#879B79'}
                  radius={[4, 4, 0, 0]}
                  barSize={20}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* AI Daily Study Recommendations */}
        <div className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {aiData?.source === 'fallback' ? (
                <ShieldAlert className="h-4 w-4 text-[var(--warning)]" />
              ) : (
                <Sparkles className="h-4 w-4 text-[var(--primary-strong)]" />
              )}
              <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
                {aiData?.source === 'fallback'
                  ? 'Daily Study Recommendations'
                  : 'AI Daily Recommendations'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => fetchAiRecommendations({ forceRetry: true })}
              disabled={aiLoading || aiCooldown.blocked}
              title={
                aiCooldown.blocked
                  ? `Retry with Gemini in ${aiCooldown.remainingSeconds}s`
                  : 'Retry with Gemini'
              }
              aria-label="Retry with Gemini"
              className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)] disabled:opacity-50"
            >
              <RefreshCw className={cn('h-4 w-4', aiLoading && 'animate-spin')} />
            </button>
          </div>

          <div className="mt-4 flex-1">
            {aiLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : aiError ? (
              <div className="rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-4 text-sm text-[var(--foreground)]">
                <p className="font-medium text-[var(--danger)]">AI Advisor Unavailable</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--secondary-foreground)]">
                  {aiError}
                </p>
                <button
                  type="button"
                  onClick={() => fetchAiRecommendations({ forceRetry: true })}
                  disabled={aiCooldown.blocked}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {aiCooldown.blocked
                    ? `Retry with Gemini (${aiCooldown.remainingSeconds}s)`
                    : 'Retry with Gemini'}
                </button>
              </div>
            ) : aiData ? (
              <div className="space-y-4">
                {aiData.source === 'fallback' && (
                  <div className="rounded-lg border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-3 text-xs text-[var(--foreground)]">
                    <p className="font-semibold text-[var(--warning)]">
                      Offline Mode – Rule-Based Recommendations
                    </p>
                    <p className="mt-0.5 text-[var(--secondary-foreground)]">
                      Gemini quota reached. Try again after quota resets.
                    </p>
                    <button
                      type="button"
                      onClick={() => fetchAiRecommendations({ forceRetry: true })}
                      disabled={aiCooldown.blocked || aiLoading}
                      className="mt-2 inline-flex items-center gap-1 font-medium text-[var(--warning)] underline hover:no-underline disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {aiCooldown.blocked
                        ? `Retry with Gemini (${aiCooldown.remainingSeconds}s)`
                        : 'Retry with Gemini'}
                    </button>
                  </div>
                )}
                <p className="text-xs leading-relaxed text-[var(--secondary-foreground)]">
                  {aiData.focusTip}
                </p>
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {aiData.recommendations.map((rec, idx) => (
                    <div key={idx} className="py-3 first:pt-3 last:pb-0">
                      <p className="text-sm font-medium text-[var(--foreground)]">
                        {rec.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--secondary-foreground)]">
                        {rec.reason}
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(rec.targetRoute || '/ai-planner')}
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-strong)] hover:underline"
                      >
                        {rec.actionLabel}
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Bottom 3-Column Section: Upcoming Deadlines, Subject Progress, Recent Activity */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Upcoming Deadlines */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
              Upcoming Deadlines
            </h3>
            <Link
              to="/tasks"
              className="text-xs font-medium text-[var(--primary-strong)] hover:underline whitespace-nowrap shrink-0"
            >
              View all
            </Link>
          </div>

          {upcomingDeadlines.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--secondary-foreground)]">
              All assignments are completed. Great momentum!
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {upcomingDeadlines.map((task) => {
                const sub = subjectMap.get(task.subjectId);
                const overdue = isOverdue(task.dueDate, task.status);
                return (
                  <li key={task.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <input
                      type="checkbox"
                      checked={task.status === 'Completed'}
                      onChange={() => toggleTaskComplete(task.id)}
                      aria-label={`Mark ${task.title} complete`}
                      className="mt-1 h-4 w-4 rounded border-[var(--border)] accent-[var(--primary-strong)]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--foreground)]">
                        {task.title}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--secondary-foreground)]">
                        <span>{sub?.code || 'Course'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            'tabular-nums',
                            overdue && 'font-medium text-[var(--danger)]'
                          )}
                        >
                          {formatRelativeDue(task.dueDate, task.status)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{task.priority} priority</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Subject-wise Progress */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
              Subject-wise Progress
            </h3>
            <Link
              to="/subjects"
              className="text-xs font-medium text-[var(--primary-strong)] hover:underline whitespace-nowrap shrink-0"
            >
              Manage
            </Link>
          </div>

          {subjectStats.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--secondary-foreground)]">
              No subjects added yet.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {subjectStats.map((stat) => (
                <div key={stat.subject.id}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium text-[var(--foreground)]">
                      {stat.subject.code} · {stat.subject.name}
                    </span>
                    <span className="font-mono text-xs text-[var(--secondary-foreground)] tabular-nums shrink-0">
                      {stat.completedTasks}/{stat.totalTasks} ({stat.completionRate}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--primary-soft)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${stat.completionRate}%`,
                        backgroundColor: stat.subject.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Recent Activity
          </h3>
          {activities.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--secondary-foreground)]">
              No recent activity recorded yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {activities.slice(0, 6).map((act) => (
                <li key={act.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium text-[var(--foreground)]">
                    {act.entityTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)] tabular-nums">
                    {act.action} ·{' '}
                    {new Date(act.timestamp).toLocaleTimeString('en-US', {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <TaskFormModal isOpen={taskModalOpen} onClose={() => setTaskModalOpen(false)} />
      <SubjectFormModal isOpen={subjectModalOpen} onClose={() => setSubjectModalOpen(false)} />
    </div>
  );
}
