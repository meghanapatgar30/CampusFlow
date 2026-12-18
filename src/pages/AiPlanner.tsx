import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Clock,
  Coffee,
  ListOrdered,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import {
  generateFallbackPrioritization,
  generateFallbackStudyPlan,
} from '../lib/fallbackPlanner';
import { cn, formatDateShort, formatMinutes, getTodayIso } from '../lib/utils';
import {
  ApiRequestError,
  clearClientQuotaCooldown,
  fetchAiQuotaStatus,
  getClientQuotaCooldown,
  requestAiStudyPlan,
  requestAiTaskPrioritization,
} from '../services/apiClient';
import type {
  AiPriorityAnalysis,
  GeneratedStudyPlan,
  RecommendationSource,
  StudyPlannerInputs,
} from '../types';

export type PlannerTab = 'generator' | 'priority' | 'saved';

interface AiPlannerProps {
  defaultTab?: PlannerTab;
}

function getLastPlanKey(userId: string) {
  return `campusflow_last_study_plan_v2_${userId}`;
}

function getLastPriorityKey(userId: string) {
  return `campusflow_last_priority_v2_${userId}`;
}

interface PersistedActivePlan {
  plan: GeneratedStudyPlan;
  source: RecommendationSource;
  title: string;
  generatedAt: string;
  quotaReason?: string | null;
}

function readStoredJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeStoredJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export default function AiPlanner({ defaultTab = 'generator' }: AiPlannerProps) {
  const {
    authUser,
    subjects,
    tasks,
    calendarEvents,
    savedPlans,
    saveStudyPlan,
    deleteStudyPlan,
    toggleTaskComplete,
    addToast,
  } = useApp();

  const userId = authUser?.id || 'anon';
  const LAST_PLAN_STORAGE_KEY = getLastPlanKey(userId);
  const LAST_PRIORITY_STORAGE_KEY = getLastPriorityKey(userId);

  const [activeTab, setActiveTab] = useState<PlannerTab>(defaultTab);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  // Study Planner Form State
  const [availableHours, setAvailableHours] = useState('4');
  const [sessionDuration, setSessionDuration] = useState('50');
  const [breakDuration, setBreakDuration] = useState('10');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>(() =>
    subjects.map((s) => s.id)
  );
  const [difficultSubjectIds, setDifficultSubjectIds] = useState<string[]>(() =>
    subjects.slice(0, 2).map((s) => s.id)
  );
  const [focusNotes, setFocusNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const initialPersistedPlan = useMemo(
    () => readStoredJson<PersistedActivePlan>(LAST_PLAN_STORAGE_KEY),
    [LAST_PLAN_STORAGE_KEY]
  );
  const initialPersistedPriority = useMemo(
    () => readStoredJson<AiPriorityAnalysis & { quotaReason?: string | null }>(LAST_PRIORITY_STORAGE_KEY),
    [LAST_PRIORITY_STORAGE_KEY]
  );

  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [generatedPlan, setGeneratedPlan] = useState<GeneratedStudyPlan | null>(
    () => initialPersistedPlan?.plan || null
  );
  const [planSource, setPlanSource] = useState<RecommendationSource>(
    () => initialPersistedPlan?.source || 'gemini'
  );
  const [planQuotaNotice, setPlanQuotaNotice] = useState<string | null>(
    () => initialPersistedPlan?.quotaReason || null
  );
  const [planTitleInput, setPlanTitleInput] = useState(
    () => initialPersistedPlan?.title || ''
  );

  // Priority Assistant State
  const [priorityLoading, setPriorityLoading] = useState(false);
  const [priorityError, setPriorityError] = useState<string | null>(null);
  const [priorityAnalysis, setPriorityAnalysis] = useState<AiPriorityAnalysis | null>(
    () => initialPersistedPriority || null
  );
  const [priorityQuotaNotice, setPriorityQuotaNotice] = useState<string | null>(
    () => initialPersistedPriority?.quotaReason || null
  );

  // Shared Gemini Quota Cooldown State
  const [cooldown, setCooldown] = useState(() => getClientQuotaCooldown());

  const planInFlightRef = useRef(false);
  const priorityInFlightRef = useRef(false);

  useEffect(() => {
    if (subjects.length > 0 && selectedSubjectIds.length === 0) {
      setSelectedSubjectIds(subjects.map((s) => s.id));
    }
  }, [subjects, selectedSubjectIds.length]);

  useEffect(() => {
    let active = true;
    fetchAiQuotaStatus()
      .then((status) => {
        if (!active) return;
        if (!status.available && status.retryAfterSeconds > 0) {
          setCooldown({
            blocked: true,
            code: status.code,
            quotaExhausted: status.code === 'QUOTA_EXHAUSTED',
            message: status.message,
            remainingSeconds: status.retryAfterSeconds,
            blockedUntilMs: Date.now() + status.retryAfterSeconds * 1000,
          });
        }
      })
      .catch(() => {
        // ignore status check failures
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!cooldown.blocked) return;
    const timer = window.setInterval(() => {
      const next = getClientQuotaCooldown();
      setCooldown(next);
      if (!next.blocked) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown.blocked]);

  const todayIso = getTodayIso();

  const subjectMap = useMemo(() => {
    const map = new Map<string, (typeof subjects)[number]>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const pendingTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'Completed')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [tasks]
  );

  const upcomingExams = useMemo(
    () =>
      calendarEvents
        .filter((e) => e.eventType === 'exam' && e.date >= todayIso)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [calendarEvents, todayIso]
  );

  function toggleSelectedSubject(id: string) {
    setSelectedSubjectIds((prev) => {
      if (prev.includes(id)) {
        setDifficultSubjectIds((d) => d.filter((x) => x !== id));
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  }

  function toggleDifficultSubject(id: string) {
    setDifficultSubjectIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function buildStudyPlanPayload() {
    const hours = Number(availableHours);
    const sessionMin = Number(sessionDuration);
    const breakMin = Number(breakDuration);

    const selectedSubjectsPayload = subjects
      .filter((s) => selectedSubjectIds.includes(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        isDifficult: difficultSubjectIds.includes(s.id),
      }));

    const relevantTasksPayload = pendingTasks
      .filter((t) => selectedSubjectIds.includes(t.subjectId))
      .map((t) => ({
        id: t.id,
        title: t.title,
        subjectName: subjectMap.get(t.subjectId)?.name || 'General',
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate,
        estimatedMinutes: t.estimatedMinutes,
      }));

    const examsPayload = upcomingExams.map((ex) => ({
      title: ex.title,
      subjectName: ex.subjectId ? subjectMap.get(ex.subjectId)?.name || 'General' : 'General',
      date: ex.date,
      startTime: ex.startTime,
    }));

    return {
      currentDate: todayIso,
      availableHoursPerDay: hours,
      sessionDurationMinutes: sessionMin,
      breakDurationMinutes: breakMin,
      focusNotes: focusNotes.trim(),
      subjects: selectedSubjectsPayload,
      tasks: relevantTasksPayload,
      exams: examsPayload,
    };
  }

  function applyFallbackStudyPlan(reasonMessage: string) {
    const payload = buildStudyPlanPayload();
    const fallbackPlan = generateFallbackStudyPlan(payload);
    const title = `Study Plan (Offline) · ${formatDateShort(todayIso)}`;
    setGeneratedPlan(fallbackPlan);
    setPlanSource('fallback');
    setPlanQuotaNotice(reasonMessage);
    setPlanTitleInput(title);
    setPlanError(null);

    writeStoredJson(LAST_PLAN_STORAGE_KEY, {
      plan: fallbackPlan,
      source: 'fallback',
      title,
      generatedAt: new Date().toISOString(),
      quotaReason: reasonMessage,
    } satisfies PersistedActivePlan);
  }

  async function handleGeneratePlan(e?: React.FormEvent, options?: { forceGeminiRetry?: boolean }) {
    if (e) e.preventDefault();
    if (planInFlightRef.current) return;

    setFormError(null);
    setPlanError(null);

    const hours = Number(availableHours);
    if (selectedSubjectIds.length === 0) {
      setFormError('Select at least one subject to include in your study plan.');
      return;
    }
    if (!Number.isFinite(hours) || hours < 1 || hours > 16) {
      setFormError('Available study hours per day must be between 1 and 16.');
      return;
    }

    if (options?.forceGeminiRetry) {
      clearClientQuotaCooldown();
      setCooldown(getClientQuotaCooldown());
    } else {
      const currentCooldown = getClientQuotaCooldown();
      if (currentCooldown.blocked) {
        const msg =
          currentCooldown.message ||
          'Gemini quota is currently unavailable. Showing rule-based offline schedule.';
        setCooldown(currentCooldown);
        applyFallbackStudyPlan(msg);
        addToast({
          type: 'info',
          title: 'Offline Mode – Rule-Based Recommendations',
          description: 'Generated locally without consuming Gemini API quota.',
        });
        return;
      }
    }

    planInFlightRef.current = true;
    setPlanLoading(true);
    try {
      const payload = buildStudyPlanPayload();
      const res = await requestAiStudyPlan(payload);
      const title = `Study Plan · ${formatDateShort(todayIso)}`;

      setGeneratedPlan(res.plan);
      setPlanSource('gemini');
      setPlanQuotaNotice(null);
      setPlanTitleInput(title);
      setCooldown(getClientQuotaCooldown());

      writeStoredJson(LAST_PLAN_STORAGE_KEY, {
        plan: res.plan,
        source: 'gemini',
        title,
        generatedAt: res.generatedAt,
        quotaReason: null,
      } satisfies PersistedActivePlan);

      addToast({ type: 'success', title: 'AI study plan generated with Gemini' });
    } catch (err) {
      const isApiErr = err instanceof ApiRequestError;
      const message = err instanceof Error ? err.message : 'Failed to generate study plan.';
      setCooldown(getClientQuotaCooldown());

      const shouldFallback =
        isApiErr &&
        (err.code === 'QUOTA_EXHAUSTED' ||
          err.code === 'RATE_LIMITED' ||
          err.code === 'UNAVAILABLE' ||
          err.code === 'NOT_CONFIGURED' ||
          err.status === 429 ||
          err.status === 503);

      if (shouldFallback) {
        applyFallbackStudyPlan(message);
        addToast({
          type: 'info',
          title: 'Switched to Offline Mode',
          description: 'Rule-based study timetable generated from your tasks and subjects.',
        });
      } else {
        setPlanError(message);
        addToast({ type: 'error', title: 'AI generation failed', description: message });
      }
    } finally {
      setPlanLoading(false);
      planInFlightRef.current = false;
    }
  }

  async function handleSaveCurrentPlan() {
    if (!generatedPlan) return;
    const inputs: StudyPlannerInputs = {
      availableHoursPerDay: Number(availableHours),
      selectedSubjectIds,
      difficultSubjectIds,
      sessionDurationMinutes: Number(sessionDuration),
      breakDurationMinutes: Number(breakDuration),
      focusNotes,
    };
    const title =
      planTitleInput.trim() ||
      `Study Plan${planSource === 'fallback' ? ' (Offline)' : ''} · ${formatDateShort(todayIso)}`;
    await saveStudyPlan(title, inputs, generatedPlan, planSource);
  }

  function applyFallbackPriority(reasonMessage: string) {
    const fallbackResult = generateFallbackPrioritization({
      currentDate: todayIso,
      tasks: pendingTasks.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        subjectName: subjectMap.get(t.subjectId)?.name || 'General',
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate,
        estimatedMinutes: t.estimatedMinutes,
      })),
    });
    setPriorityAnalysis(fallbackResult);
    setPriorityQuotaNotice(reasonMessage);
    setPriorityError(null);
    writeStoredJson(LAST_PRIORITY_STORAGE_KEY, {
      ...fallbackResult,
      quotaReason: reasonMessage,
    });
  }

  async function handleRunPriorityAssistant(options?: { forceGeminiRetry?: boolean }) {
    if (priorityInFlightRef.current) return;

    setPriorityError(null);
    if (pendingTasks.length === 0) {
      setPriorityError(
        'No pending assignments found. Add tasks or mark one pending to analyze.'
      );
      return;
    }

    if (options?.forceGeminiRetry) {
      clearClientQuotaCooldown();
      setCooldown(getClientQuotaCooldown());
    } else {
      const currentCooldown = getClientQuotaCooldown();
      if (currentCooldown.blocked) {
        const msg =
          currentCooldown.message ||
          'Gemini quota is currently unavailable. Showing rule-based task ranking.';
        setCooldown(currentCooldown);
        applyFallbackPriority(msg);
        addToast({
          type: 'info',
          title: 'Offline Mode – Rule-Based Recommendations',
          description: 'Tasks ranked locally by deadline urgency, priority, and workload.',
        });
        return;
      }
    }

    priorityInFlightRef.current = true;
    setPriorityLoading(true);
    try {
      const res = await requestAiTaskPrioritization({
        currentDate: todayIso,
        tasks: pendingTasks.map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          subjectName: subjectMap.get(t.subjectId)?.name || 'General',
          priority: t.priority,
          status: t.status,
          dueDate: t.dueDate,
          estimatedMinutes: t.estimatedMinutes,
        })),
      });
      setPriorityAnalysis(res);
      setPriorityQuotaNotice(null);
      setCooldown(getClientQuotaCooldown());
      writeStoredJson(LAST_PRIORITY_STORAGE_KEY, {
        ...res,
        quotaReason: null,
      });
      addToast({ type: 'success', title: 'Assignment priorities analyzed with Gemini' });
    } catch (err) {
      const isApiErr = err instanceof ApiRequestError;
      const message = err instanceof Error ? err.message : 'Failed to prioritize tasks.';
      setCooldown(getClientQuotaCooldown());

      const shouldFallback =
        isApiErr &&
        (err.code === 'QUOTA_EXHAUSTED' ||
          err.code === 'RATE_LIMITED' ||
          err.code === 'UNAVAILABLE' ||
          err.code === 'NOT_CONFIGURED' ||
          err.status === 429 ||
          err.status === 503);

      if (shouldFallback) {
        applyFallbackPriority(message);
        addToast({
          type: 'info',
          title: 'Switched to Offline Mode',
          description: 'Assignments ranked locally using rule-based urgency scoring.',
        });
      } else {
        setPriorityError(message);
        addToast({ type: 'error', title: 'Prioritization failed', description: message });
      }
    } finally {
      setPriorityLoading(false);
      priorityInFlightRef.current = false;
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
            AI Study Planner & Priority Assistant
          </h2>
          <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
            Uses Google Gemini when available, with automatic rule-based offline fallback during quota limits.
          </p>
        </div>

        <div className="flex items-center gap-1 self-start rounded-lg bg-[var(--surface-secondary)] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              activeTab === 'generator'
                ? 'bg-[var(--surface)] text-[var(--foreground)] shadow-xs'
                : 'text-[var(--secondary-foreground)] hover:text-[var(--foreground)]'
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Study Timetable
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('priority')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              activeTab === 'priority'
                ? 'bg-[var(--surface)] text-[var(--foreground)] shadow-xs'
                : 'text-[var(--secondary-foreground)] hover:text-[var(--foreground)]'
            )}
          >
            <ListOrdered className="h-3.5 w-3.5" />
            Priority Assistant
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums',
              activeTab === 'saved'
                ? 'bg-[var(--surface)] text-[var(--foreground)] shadow-xs'
                : 'text-[var(--secondary-foreground)] hover:text-[var(--foreground)]'
            )}
          >
            <Bookmark className="h-3.5 w-3.5" />
            Saved ({savedPlans.length})
          </button>
        </div>
      </div>

      {/* TAB 1: Study Timetable Generator */}
      {activeTab === 'generator' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Input Form */}
          <form
            onSubmit={(e) => handleGeneratePlan(e)}
            className="space-y-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs lg:col-span-4"
          >
            <div>
              <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
                Study Parameters
              </h3>
              <p className="mt-1 text-xs text-[var(--secondary-foreground)] tabular-nums">
                Includes {pendingTasks.length} active assignments & {upcomingExams.length} upcoming exams.
              </p>
            </div>

            <div>
              <label
                htmlFor="hours-per-day"
                className="flex items-center justify-between text-sm font-medium text-[var(--foreground)]"
              >
                <span>Available study hours / day</span>
                <span className="font-mono text-[var(--primary-strong)] tabular-nums">
                  {availableHours} hrs
                </span>
              </label>
              <input
                id="hours-per-day"
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={availableHours}
                onChange={(e) => setAvailableHours(e.target.value)}
                className="mt-2 w-full accent-[var(--primary-strong)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="session-dur"
                  className="block text-xs font-medium text-[var(--foreground)]"
                >
                  Session length
                </label>
                <select
                  id="session-dur"
                  value={sessionDuration}
                  onChange={(e) => setSessionDuration(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                >
                  <option value="25">25 min (Pomodoro)</option>
                  <option value="45">45 min</option>
                  <option value="50">50 min</option>
                  <option value="60">60 min</option>
                  <option value="90">90 min (Deep work)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="break-dur"
                  className="block text-xs font-medium text-[var(--foreground)]"
                >
                  Break duration
                </label>
                <select
                  id="break-dur"
                  value={breakDuration}
                  onChange={(e) => setBreakDuration(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                >
                  <option value="5">5 min</option>
                  <option value="10">10 min</option>
                  <option value="15">15 min</option>
                  <option value="20">20 min</option>
                  <option value="30">30 min</option>
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--foreground)]">
                Subjects to include & mark difficult courses
              </span>
              <div className="mt-2 space-y-2">
                {subjects.map((sub) => {
                  const selected = selectedSubjectIds.includes(sub.id);
                  const difficult = difficultSubjectIds.includes(sub.id);

                  return (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm"
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelectedSubject(sub.id)}
                          className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary-strong)]"
                        />
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: sub.color }}
                        />
                        <span className="truncate font-medium text-[var(--foreground)]">
                          {sub.code} · {sub.name}
                        </span>
                      </label>

                      {selected && (
                        <button
                          type="button"
                          onClick={() => toggleDifficultSubject(sub.id)}
                          className={cn(
                            'rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0',
                            difficult
                              ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                              : 'text-[var(--secondary-foreground)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]'
                          )}
                        >
                          {difficult ? 'Difficult' : 'Mark hard'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="focus-notes"
                className="block text-xs font-medium text-[var(--foreground)]"
              >
                Optional study constraints
              </label>
              <textarea
                id="focus-notes"
                rows={2}
                value={focusNotes}
                onChange={(e) => setFocusNotes(e.target.value)}
                placeholder="e.g., Prefer morning math sessions, classes end at 3 PM..."
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            {formError && (
              <p className="text-xs text-[var(--danger)]">{formError}</p>
            )}

            <button
              type="submit"
              disabled={planLoading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary-strong)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {planLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {planLoading
                ? 'Generating Study Plan...'
                : cooldown.blocked
                  ? 'Generate Offline Study Plan'
                  : 'Generate AI Study Plan'}
            </button>
          </form>

          {/* Generated Output Panel */}
          <div className="space-y-6 lg:col-span-8">
            {planLoading ? (
              <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--primary-strong)]">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Building your study schedule from active tasks and deadlines...</span>
                </div>
                <Skeleton className="h-6 w-56" />
                <Skeleton className="h-20 w-full" />
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Skeleton className="h-48 w-full" />
                  <Skeleton className="h-48 w-full" />
                </div>
                <Skeleton className="h-56 w-full" />
              </div>
            ) : planError ? (
              <div className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-6 text-[var(--foreground)]">
                <h3 className="font-display text-base font-semibold text-[var(--danger)]">
                  Could not generate study plan
                </h3>
                <p className="mt-1 text-sm text-[var(--secondary-foreground)]">{planError}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleGeneratePlan(undefined, { forceGeminiRetry: true })}
                    disabled={cooldown.blocked}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--danger)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {cooldown.blocked
                      ? `Retry with Gemini (${cooldown.remainingSeconds}s)`
                      : 'Retry with Gemini'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyFallbackStudyPlan('Generated locally using rule-based scheduler.')
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
                  >
                    Use Offline Rule-Based Plan
                  </button>
                </div>
              </div>
            ) : !generatedPlan ? (
              <EmptyState
                icon={<Sparkles className="h-6 w-6" />}
                title="Ready to build your personalized study timetable"
                description="Configure your daily hours, session length, and difficult subjects on the left, then generate a custom schedule grounded in your real assignments and exams."
                actionLabel={cooldown.blocked ? 'Generate Offline Plan' : 'Generate My Schedule'}
                onAction={() => handleGeneratePlan()}
              />
            ) : (
              <div className="space-y-6">
                {/* Offline Mode Banner */}
                {planSource === 'fallback' && (
                  <div className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-5 text-[var(--foreground)]">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" />
                        <div>
                          <p className="font-display text-sm font-semibold text-[var(--warning)]">
                            Offline Mode – Rule-Based Recommendations
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--secondary-foreground)]">
                            {planQuotaNotice ||
                              'Gemini API free-tier quota is currently exhausted. This schedule was built locally from your actual subjects, tasks, priorities, and deadlines. Please try again after your quota resets.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleGeneratePlan(undefined, { forceGeminiRetry: true })}
                        disabled={cooldown.blocked || planLoading}
                        className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--primary-strong)] px-3.5 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {cooldown.blocked
                          ? `Retry with Gemini (${cooldown.remainingSeconds}s)`
                          : 'Retry with Gemini'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Summary + Save / Regenerate Bar */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                  <div className="flex flex-col justify-between gap-4 border-b border-[var(--border)] pb-4 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-semibold text-[var(--foreground)]">
                          {planSource === 'fallback'
                            ? 'Rule-Based Study Schedule'
                            : 'Personalized AI Study Strategy'}
                        </h3>
                        <span className="text-xs font-medium text-[var(--secondary-foreground)]">
                          · {planSource === 'fallback' ? 'Offline Mode – Rule-Based' : 'Gemini AI'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
                        {generatedPlan.summary}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={planTitleInput}
                        onChange={(e) => setPlanTitleInput(e.target.value)}
                        aria-label="Study plan title"
                        placeholder="Name this study plan..."
                        className="w-full max-w-xs rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleSaveCurrentPlan}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-strong)] px-3.5 py-1.5 text-xs font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        Save Plan
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleGeneratePlan()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {cooldown.blocked ? 'Regenerate Offline' : 'Regenerate'}
                      </button>
                      {planSource === 'fallback' && !cooldown.blocked && (
                        <button
                          type="button"
                          onClick={() => handleGeneratePlan(undefined, { forceGeminiRetry: true })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--primary-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--primary-light)] dark:hover:bg-[var(--surface-elevated)] whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[var(--primary-strong)]" />
                          Retry with Gemini
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Daily Schedule + Subject Time Allocation */}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[var(--primary-strong)]" />
                      <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                        Daily Study Schedule
                      </h4>
                    </div>
                    <ul className="mt-4 divide-y divide-[var(--border)]">
                      {generatedPlan.dailySchedule.map((block, i) => (
                        <li key={i} className="py-3 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-medium text-[var(--primary-strong)] tabular-nums">
                              {block.timeSlot}
                            </span>
                            <span className="font-mono text-[var(--muted-foreground)] tabular-nums">
                              {block.durationMinutes}m · {block.type}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-medium text-[var(--foreground)]">
                            {block.subject} — {block.activity}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--secondary-foreground)]">
                            {block.focusGoal}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-6">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                      <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                        Subject-wise Time Allocation
                      </h4>
                      <div className="mt-4 space-y-4">
                        {generatedPlan.subjectAllocation.map((alloc, i) => (
                          <div key={i}>
                            <div className="flex items-center justify-between text-sm">
                              <span className="font-medium text-[var(--foreground)]">
                                {alloc.subject}
                              </span>
                              <span className="font-mono text-xs text-[var(--secondary-foreground)] tabular-nums">
                                {alloc.hoursPerWeek}h/wk ({alloc.percentage}%)
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--primary-soft)]">
                              <div
                                className="h-full rounded-full bg-[var(--primary-strong)]"
                                style={{ width: `${Math.min(100, alloc.percentage)}%` }}
                              />
                            </div>
                            <p className="mt-1 text-xs text-[var(--secondary-foreground)]">
                              {alloc.rationale}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                      <div className="flex items-center gap-2">
                        <Coffee className="h-4 w-4 text-[var(--primary-strong)]" />
                        <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                          Suggested Break Strategy
                        </h4>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-[var(--secondary-foreground)]">
                        {generatedPlan.breakStrategy}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Weekly Study Timetable */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                  <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                    Weekly Study Timetable
                  </h4>
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {generatedPlan.weeklyTimetable.map((dayPlan, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/45 p-3.5"
                      >
                        <p className="font-display text-sm font-semibold text-[var(--foreground)]">
                          {dayPlan.day}
                        </p>
                        <ul className="mt-2.5 space-y-2.5">
                          {dayPlan.blocks.map((blk, j) => (
                            <li key={j} className="text-xs">
                              <p className="font-mono text-[var(--primary-strong)] tabular-nums">
                                {blk.time} ({blk.durationMinutes}m)
                              </p>
                              <p className="font-medium text-[var(--foreground)]">
                                {blk.subject}
                              </p>
                              <p className="text-[var(--secondary-foreground)]">{blk.topic}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Urgent Assignment Tips & Priority Recommendations */}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                    <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                      Urgent Assignment Strategies
                    </h4>
                    <ul className="mt-4 divide-y divide-[var(--border)]">
                      {generatedPlan.urgentAssignmentTips.map((tip, i) => (
                        <li key={i} className="py-3 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-[var(--foreground)]">
                              {tip.taskTitle}
                            </p>
                            <span className="font-mono text-xs text-[var(--danger)] tabular-nums shrink-0">
                              Due {tip.dueDate}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--secondary-foreground)]">
                            {tip.strategy}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                    <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                      Priority Recommendations
                    </h4>
                    <ul className="mt-4 divide-y divide-[var(--border)]">
                      {generatedPlan.priorityRecommendations.map((rec, i) => (
                        <li key={i} className="py-3 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-[var(--foreground)]">
                              {rec.title}
                            </p>
                            <span className="text-xs font-medium text-[var(--primary-strong)] shrink-0">
                              {rec.urgencyLevel}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--secondary-foreground)]">
                            {rec.actionPlan}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AI Priority Assistant */}
      {activeTab === 'priority' && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-lg font-semibold text-[var(--foreground)]">
                Intelligent Assignment Prioritizer
              </h3>
              <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
                Analyzes {pendingTasks.length} active assignments by deadline urgency, priority level, estimated duration, and status.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleRunPriorityAssistant()}
              disabled={priorityLoading || pendingTasks.length === 0}
              className="inline-flex items-center gap-2 self-start rounded-lg bg-[var(--primary-strong)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {priorityLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {priorityLoading
                ? 'Analyzing Tasks...'
                : cooldown.blocked
                  ? 'Rank Tasks (Offline Mode)'
                  : priorityAnalysis
                    ? 'Re-analyze Priorities'
                    : 'Analyze & Rank Tasks'}
            </button>
          </div>

          {priorityLoading ? (
            <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--primary-strong)]">
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>Evaluating deadline urgency, task priority, and estimated study time...</span>
              </div>
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : priorityError ? (
            <div className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-6 text-[var(--foreground)]">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" />
                <div className="flex-1">
                  <h4 className="font-display text-base font-semibold text-[var(--danger)]">
                    Could not analyze task priorities
                  </h4>
                  <p className="mt-1 text-sm text-[var(--secondary-foreground)]">{priorityError}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleRunPriorityAssistant({ forceGeminiRetry: true })}
                      disabled={pendingTasks.length === 0 || cooldown.blocked}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--danger)] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {cooldown.blocked
                        ? `Retry with Gemini (${cooldown.remainingSeconds}s)`
                        : 'Retry with Gemini'}
                    </button>
                    {pendingTasks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          applyFallbackPriority('Ranked locally using rule-based urgency scoring.')
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
                      >
                        Use Offline Rule-Based Ranking
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : !priorityAnalysis ? (
            <EmptyState
              icon={<ListOrdered className="h-6 w-6" />}
              title="Run Priority Analysis"
              description="Click Analyze & Rank Tasks to get an ordered execution roadmap explaining which assignment to tackle first and why."
              actionLabel={cooldown.blocked ? 'Rank Tasks (Offline Mode)' : 'Analyze Pending Tasks'}
              onAction={() => handleRunPriorityAssistant()}
            />
          ) : (
            <div className="space-y-5">
              {priorityAnalysis.source === 'fallback' && (
                <div className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-5 text-[var(--foreground)]">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-3">
                      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" />
                      <div>
                        <p className="font-display text-sm font-semibold text-[var(--warning)]">
                          Offline Mode – Rule-Based Recommendations
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--secondary-foreground)]">
                          {priorityQuotaNotice ||
                            'Gemini API free-tier quota is currently exhausted. Tasks are ranked locally by deadline proximity, priority weight, status, and effort. Please try again after your quota resets.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRunPriorityAssistant({ forceGeminiRetry: true })}
                      disabled={cooldown.blocked || priorityLoading}
                      className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--primary-strong)] px-3.5 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {cooldown.blocked
                        ? `Retry with Gemini (${cooldown.remainingSeconds}s)`
                        : 'Retry with Gemini'}
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[var(--primary-strong)]">
                    {priorityAnalysis.source === 'fallback'
                      ? 'Overall Execution Strategy · Offline Mode – Rule-Based'
                      : 'Overall Execution Strategy · Gemini AI'}
                  </p>
                  {priorityAnalysis.generatedAt && (
                    <p className="font-mono text-xs text-[var(--muted-foreground)] tabular-nums">
                      Updated{' '}
                      {new Date(priorityAnalysis.generatedAt).toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                  )}
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--secondary-foreground)]">
                  {priorityAnalysis.overallStrategy}
                </p>
              </div>

              <div className="space-y-3">
                {priorityAnalysis.prioritizedTasks.map((item) => {
                  const matchedTask = tasks.find((t) => t.id === item.taskId);
                  const isDone = matchedTask?.status === 'Completed';

                  return (
                    <div
                      key={item.taskId + item.rank}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs sm:flex-row sm:items-start"
                    >
                      <div className="flex items-start gap-4">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] font-mono text-sm font-bold text-[var(--primary-strong)] tabular-nums">
                          #{item.rank}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--secondary-foreground)]">
                            <span className="font-medium text-[var(--foreground)]">
                              {item.subjectName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                'font-medium',
                                item.urgencyLevel === 'Critical' && 'text-[var(--danger)]',
                                item.urgencyLevel === 'High' && 'text-[var(--warning)]',
                                item.urgencyLevel === 'Medium' && 'text-[var(--primary-strong)]'
                              )}
                            >
                              {item.urgencyLevel} urgency
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Start: {item.recommendedStartWindow}</span>
                            {matchedTask && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatMinutes(matchedTask.estimatedMinutes)}
                                </span>
                              </>
                            )}
                          </div>
                          <h4
                            className={cn(
                              'mt-1 font-display text-base font-semibold text-[var(--foreground)]',
                              isDone && 'line-through text-[var(--muted-foreground)]'
                            )}
                          >
                            {item.taskTitle}
                          </h4>
                          <p className="mt-1.5 text-sm text-[var(--secondary-foreground)]">
                            {item.reasoning}
                          </p>
                          <p className="mt-2 text-xs font-medium text-[var(--primary-strong)]">
                            Next step: {item.nextConcreteStep}
                          </p>
                        </div>
                      </div>

                      {matchedTask && (
                        <button
                          type="button"
                          onClick={() => toggleTaskComplete(matchedTask.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 self-start rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                            isDone
                              ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-secondary)]'
                          )}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isDone ? 'Completed' : 'Mark Done'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Saved Plans */}
      {activeTab === 'saved' && (
        <div>
          {savedPlans.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="h-6 w-6" />}
              title="No saved study plans yet"
              description="Generate a study timetable and click Save Plan to preserve a copy in local storage for offline or future viewing."
              actionLabel="Go to Study Timetable"
              onAction={() => setActiveTab('generator')}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {savedPlans.map((saved) => (
                <div
                  key={saved.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-display text-base font-semibold text-[var(--foreground)]">
                          {saved.title}
                        </h4>
                        <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)] tabular-nums">
                          Saved {new Date(saved.createdAt).toLocaleDateString()} ·{' '}
                          {saved.inputs.availableHoursPerDay}h/day ·{' '}
                          {saved.inputs.sessionDurationMinutes}m blocks ·{' '}
                          {saved.source === 'fallback' ? 'Offline Rule-Based' : 'Gemini AI'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteStudyPlan(saved.id)}
                        aria-label={`Delete ${saved.title}`}
                        className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-3 line-clamp-3 text-sm text-[var(--secondary-foreground)]">
                      {saved.plan.summary}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-[var(--border)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        const nextSource = saved.source || 'gemini';
                        setGeneratedPlan(saved.plan);
                        setPlanSource(nextSource);
                        setPlanQuotaNotice(
                          nextSource === 'fallback'
                            ? 'Loaded saved Offline Mode – Rule-Based study plan.'
                            : null
                        );
                        setPlanTitleInput(saved.title);
                        setActiveTab('generator');
                      }}
                      className="text-xs font-medium text-[var(--primary-strong)] hover:underline"
                    >
                      Open in Timetable Viewer →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
