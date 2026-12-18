import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createInitialActivities,
  createInitialCalendarEvents,
  createInitialSubjects,
  createInitialTasks,
  createProfileForAuthUser,
  DEMO_DEFAULT_PROFILE,
} from '../lib/demoData';
import { generateId, isOverdue } from '../lib/utils';
import {
  apiRequest,
  fetchAuthSession,
  fetchHealthStatus,
  signInWithDemoAccount,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
  updateProfileOnServer,
} from '../services/apiClient';
import type {
  ActivityItem,
  AuthMode,
  AuthSessionResponse,
  AuthUser,
  CalendarEvent,
  GeneratedStudyPlan,
  RecommendationSource,
  SavedStudyPlan,
  StorageStatus,
  StudyPlannerInputs,
  Subject,
  Task,
  ThemeMode,
  ToastMessage,
  UserProfile,
} from '../types';

const THEME_STORAGE_KEY = 'campusflow_theme';

function demoWorkspaceKey(userId: string): string {
  return `campusflow_workspace_v2_${userId}`;
}

interface DemoWorkspacePayload {
  profile?: UserProfile;
  subjects: Subject[];
  tasks: Task[];
  calendarEvents: CalendarEvent[];
  savedPlans: SavedStudyPlan[];
  activities: ActivityItem[];
}

function readDemoWorkspace(userId: string): DemoWorkspacePayload | null {
  try {
    const raw = localStorage.getItem(demoWorkspaceKey(userId));
    if (!raw) return null;
    return JSON.parse(raw) as DemoWorkspacePayload;
  } catch {
    return null;
  }
}

function writeDemoWorkspace(userId: string, payload: DemoWorkspacePayload): void {
  try {
    localStorage.setItem(demoWorkspaceKey(userId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export interface TaskStats {
  total: number;
  completed: number;
  pending: number;
  inProgress: number;
  overdue: number;
  completionRate: number;
  totalMinutes: number;
  completedMinutes: number;
}

export interface SubjectStat {
  subject: Subject;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasks: number;
  totalMinutes: number;
  completionRate: number;
}

interface AppContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  authLoading: boolean;
  authUser: AuthUser | null;
  authMode: AuthMode;
  isLoading: boolean;
  storageStatus: StorageStatus;
  profile: UserProfile;
  signIn: (email: string, password: string) => Promise<AuthSessionResponse>;
  signUp: (fullName: string, email: string, password: string) => Promise<AuthSessionResponse>;
  signInDemo: () => Promise<AuthSessionResponse>;
  signOut: () => Promise<void>;
  updateProfile: (
    updates: Partial<Pick<UserProfile, 'fullName' | 'university' | 'major' | 'currentSemester' | 'dailyGoalHours'>>
  ) => Promise<void>;
  subjects: Subject[];
  tasks: Task[];
  calendarEvents: CalendarEvent[];
  savedPlans: SavedStudyPlan[];
  activities: ActivityItem[];
  taskStats: TaskStats;
  subjectStats: SubjectStat[];
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  addSubject: (input: Omit<Subject, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateSubject: (id: string, updates: Partial<Omit<Subject, 'id' | 'createdAt'>>) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;
  addTask: (input: Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'completedAt'>) => Promise<void>;
  updateTask: (id: string, updates: Partial<Omit<Task, 'id' | 'createdAt'>>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  toggleTaskComplete: (id: string) => Promise<void>;
  addCalendarEvent: (input: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  deleteCalendarEvent: (id: string) => Promise<void>;
  saveStudyPlan: (
    title: string,
    inputs: StudyPlannerInputs,
    plan: GeneratedStudyPlan,
    source?: RecommendationSource
  ) => Promise<void>;
  deleteStudyPlan: (id: string) => Promise<void>;
  loadSampleWorkspace: () => void;
  resetDemoData: () => void;
}

const EMPTY_PROFILE: UserProfile = {
  id: '',
  fullName: '',
  email: '',
  university: '',
  major: '',
  currentSemester: 'Current Semester',
  dailyGoalHours: 4,
  avatarUrl: '',
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // Fallback
    }
    return 'light';
  });

  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('demo');
  const [isLoading, setIsLoading] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>({
    mode: 'demo',
    supabaseConfigured: false,
    geminiConfigured: true,
  });

  const [profile, setProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [savedPlans, setSavedPlans] = useState<SavedStudyPlan[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Apply theme class cleanly to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = generateId('toast');
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4200);
    },
    [dismissToast]
  );

  const recordActivity = useCallback(
    (action: string, entityType: ActivityItem['entityType'], entityTitle: string) => {
      const item: ActivityItem = {
        id: generateId('act'),
        action,
        entityType,
        entityTitle,
        timestamp: new Date().toISOString(),
      };
      setActivities((prev) => [item, ...prev].slice(0, 15));
    },
    []
  );

  // Hydrate user-scoped workspace once authenticated
  const hydrateUserWorkspace = useCallback(
    async (user: AuthUser, serverProfile: UserProfile | null, mode: AuthMode) => {
      setIsLoading(true);
      try {
        if (mode === 'supabase') {
          const resolvedProfile =
            serverProfile ||
            createProfileForAuthUser({
              id: user.id,
              fullName: user.fullName,
              email: user.email,
            });
          setProfile(resolvedProfile);

          const [subRes, taskRes, evtRes, planRes] = await Promise.all([
            apiRequest<{ data: Array<Record<string, unknown>> }>('/api/subjects'),
            apiRequest<{ data: Array<Record<string, unknown>> }>('/api/tasks'),
            apiRequest<{ data: Array<Record<string, unknown>> }>('/api/calendar-events'),
            apiRequest<{ data: Array<Record<string, unknown>> }>('/api/study-plans'),
          ]);

          setSubjects(
            (subRes.data || []).map((row) => ({
              id: String(row.id),
              name: String(row.name),
              code: String(row.code || ''),
              description: String(row.description || ''),
              color: String(row.color || '#879B79'),
              semester: String(row.semester || ''),
              credits: Number(row.credits || 3),
              instructor: String(row.instructor || ''),
              createdAt: String(row.created_at || new Date().toISOString()),
              updatedAt: String(row.updated_at || new Date().toISOString()),
            }))
          );

          setTasks(
            (taskRes.data || []).map((row) => ({
              id: String(row.id),
              title: String(row.title),
              description: String(row.description || ''),
              subjectId: String(row.subject_id),
              priority: (row.priority as Task['priority']) || 'Medium',
              status: (row.status as Task['status']) || 'Pending',
              dueDate: String(row.due_date),
              estimatedMinutes: Number(row.estimated_minutes || 60),
              completedAt: row.completed_at ? String(row.completed_at) : null,
              createdAt: String(row.created_at || new Date().toISOString()),
              updatedAt: String(row.updated_at || new Date().toISOString()),
            }))
          );

          setCalendarEvents(
            (evtRes.data || []).map((row) => ({
              id: String(row.id),
              title: String(row.title),
              description: String(row.description || ''),
              eventType: (row.event_type as CalendarEvent['eventType']) || 'study_session',
              date: String(row.event_date),
              startTime: String(row.start_time || '09:00'),
              endTime: String(row.end_time || '10:30'),
              subjectId: row.subject_id ? String(row.subject_id) : undefined,
              location: row.location ? String(row.location) : undefined,
              createdAt: String(row.created_at || new Date().toISOString()),
              updatedAt: String(row.updated_at || new Date().toISOString()),
            }))
          );

          setSavedPlans(
            (planRes.data || []).map((row) => ({
              id: String(row.id),
              title: String(row.title),
              inputs: row.inputs as StudyPlannerInputs,
              plan: row.plan_data as GeneratedStudyPlan,
              createdAt: String(row.created_at || new Date().toISOString()),
            }))
          );
          setActivities([]);
          return;
        }

        // Demo Mode: Strictly isolated per user.id (no passwords or tokens stored)
        const existing = readDemoWorkspace(user.id);
        const baseProfile =
          serverProfile ||
          (user.id === 'student_demo_01'
            ? DEMO_DEFAULT_PROFILE
            : createProfileForAuthUser({
                id: user.id,
                fullName: user.fullName,
                email: user.email,
              }));

        const mergedProfile: UserProfile = {
          ...(existing?.profile || baseProfile),
          id: user.id,
          email: user.email,
          fullName: serverProfile?.fullName || user.fullName || existing?.profile?.fullName || 'Student',
        };
        setProfile(mergedProfile);

        if (existing) {
          setSubjects(existing.subjects || []);
          setTasks(existing.tasks || []);
          setCalendarEvents(existing.calendarEvents || []);
          setSavedPlans(existing.savedPlans || []);
          setActivities(existing.activities || []);
        } else if (user.id === 'student_demo_01') {
          const seedSubjects = createInitialSubjects();
          const seedTasks = createInitialTasks();
          const seedEvents = createInitialCalendarEvents();
          const seedActivities = createInitialActivities();
          setSubjects(seedSubjects);
          setTasks(seedTasks);
          setCalendarEvents(seedEvents);
          setSavedPlans([]);
          setActivities(seedActivities);
          writeDemoWorkspace(user.id, {
            profile: mergedProfile,
            subjects: seedSubjects,
            tasks: seedTasks,
            calendarEvents: seedEvents,
            savedPlans: [],
            activities: seedActivities,
          });
        } else {
          // Newly signed up user begins with a clean personal workspace
          setSubjects([]);
          setTasks([]);
          setCalendarEvents([]);
          setSavedPlans([]);
          setActivities([]);
          writeDemoWorkspace(user.id, {
            profile: mergedProfile,
            subjects: [],
            tasks: [],
            calendarEvents: [],
            savedPlans: [],
            activities: [],
          });
        }
      } catch {
        addToast({
          type: 'error',
          title: 'Could not load workspace data',
          description: 'Please refresh or try signing in again.',
        });
      } finally {
        setIsLoading(false);
      }
    },
    [addToast]
  );

  // Persist demo workspace strictly under the signed-in user's id
  useEffect(() => {
    if (!authUser || authMode !== 'demo' || isLoading) return;
    writeDemoWorkspace(authUser.id, {
      profile,
      subjects,
      tasks,
      calendarEvents,
      savedPlans,
      activities,
    });
  }, [authUser, authMode, isLoading, profile, subjects, tasks, calendarEvents, savedPlans, activities]);

  // Initial health & session hydration
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [health, session] = await Promise.all([fetchHealthStatus(), fetchAuthSession()]);
        if (!active) return;

        setStorageStatus(health);
        setAuthMode(session.authMode);

        if (session.authenticated && session.user) {
          setAuthUser(session.user);
          await hydrateUserWorkspace(session.user, session.profile, session.authMode);
          if (session.authMode === 'supabase' && session.supabaseError) {
            addToast({
              type: 'error',
              title: 'Supabase Setup Required',
              description: session.supabaseError,
            });
          }
        } else {
          setAuthUser(null);
          setProfile(EMPTY_PROFILE);
          setSubjects([]);
          setTasks([]);
          setCalendarEvents([]);
          setSavedPlans([]);
          setActivities([]);
        }
      } catch {
        if (active) {
          setAuthUser(null);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [hydrateUserWorkspace]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await signInWithEmail({ email, password });
      if (res.authenticated && res.user) {
        setAuthMode(res.authMode);
        setAuthUser(res.user);
        await hydrateUserWorkspace(res.user, res.profile, res.authMode);
        addToast({
          type: 'success',
          title: `Welcome back, ${res.user.fullName.split(' ')[0]}!`,
        });
        if (res.authMode === 'supabase' && res.supabaseError) {
          addToast({
            type: 'error',
            title: 'Supabase Setup Required',
            description: res.supabaseError,
          });
        }
      }
      return res;
    },
    [hydrateUserWorkspace, addToast]
  );

  const signUp = useCallback(
    async (fullName: string, email: string, password: string) => {
      const res = await signUpWithEmail({ fullName, email, password });
      if (res.authenticated && res.user) {
        setAuthMode(res.authMode);
        setAuthUser(res.user);
        await hydrateUserWorkspace(res.user, res.profile, res.authMode);
        addToast({
          type: 'success',
          title: `Welcome to CampusFlow, ${res.user.fullName.split(' ')[0]}!`,
        });
        if (res.authMode === 'supabase' && res.supabaseError) {
          addToast({
            type: 'error',
            title: 'Supabase Setup Required',
            description: res.supabaseError,
          });
        }
      }
      return res;
    },
    [hydrateUserWorkspace, addToast]
  );

  const signInDemo = useCallback(async () => {
    const res = await signInWithDemoAccount();
    if (res.authenticated && res.user) {
      setAuthMode('demo');
      setAuthUser(res.user);
      await hydrateUserWorkspace(res.user, res.profile, 'demo');
      addToast({
        type: 'info',
        title: 'Demo Mode Active',
        description: 'Signed into local demo workspace for testing.',
      });
    }
    return res;
  }, [hydrateUserWorkspace, addToast]);

  const signOut = useCallback(async () => {
    try {
      await signOutSession();
    } finally {
      setAuthUser(null);
      setProfile(EMPTY_PROFILE);
      setSubjects([]);
      setTasks([]);
      setCalendarEvents([]);
      setSavedPlans([]);
      setActivities([]);
      addToast({ type: 'info', title: 'Signed out', description: 'Your session has ended.' });
    }
  }, [addToast]);

  const updateProfile = useCallback(
    async (
      updates: Partial<
        Pick<UserProfile, 'fullName' | 'university' | 'major' | 'currentSemester' | 'dailyGoalHours'>
      >
    ) => {
      const res = await updateProfileOnServer(updates);
      setProfile((prev) => ({
        ...prev,
        ...res.profile,
      }));
      setAuthUser((prev) =>
        prev
          ? {
              ...prev,
              fullName: res.profile.fullName || prev.fullName,
            }
          : prev
      );
      addToast({ type: 'success', title: 'Profile updated', description: 'Your changes have been saved.' });
    },
    [addToast]
  );

  // Subject CRUD
  const addSubject = useCallback(
    async (input: Omit<Subject, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      if (authMode === 'supabase') {
        const res = await apiRequest<{ data: Record<string, unknown> }>('/api/subjects', {
          method: 'POST',
          body: input,
        });
        const created: Subject = {
          ...input,
          id: String(res.data.id),
          createdAt: String(res.data.created_at || now),
          updatedAt: String(res.data.updated_at || now),
        };
        setSubjects((prev) => [...prev, created]);
      } else {
        const created: Subject = { ...input, id: generateId('sub'), createdAt: now, updatedAt: now };
        setSubjects((prev) => [...prev, created]);
      }
      recordActivity('Added subject', 'subject', `${input.code} · ${input.name}`);
      addToast({ type: 'success', title: 'Subject added', description: `${input.code} — ${input.name}` });
    },
    [authMode, recordActivity, addToast]
  );

  const updateSubject = useCallback(
    async (id: string, updates: Partial<Omit<Subject, 'id' | 'createdAt'>>) => {
      const now = new Date().toISOString();
      const target = subjects.find((s) => s.id === id);
      if (!target) return;
      const merged = { ...target, ...updates, updatedAt: now };

      if (authMode === 'supabase') {
        await apiRequest(`/api/subjects/${id}`, { method: 'PUT', body: merged });
      }
      setSubjects((prev) => prev.map((s) => (s.id === id ? merged : s)));
      recordActivity('Updated subject', 'subject', merged.name);
      addToast({ type: 'success', title: 'Subject updated', description: merged.name });
    },
    [subjects, authMode, recordActivity, addToast]
  );

  const deleteSubject = useCallback(
    async (id: string) => {
      const target = subjects.find((s) => s.id === id);
      if (authMode === 'supabase') {
        await apiRequest(`/api/subjects/${id}`, { method: 'DELETE' });
      }
      setSubjects((prev) => prev.filter((s) => s.id !== id));
      setTasks((prev) => prev.filter((t) => t.subjectId !== id));
      setCalendarEvents((prev) => prev.filter((e) => e.subjectId !== id));
      if (target) {
        recordActivity('Removed subject', 'subject', target.name);
        addToast({ type: 'info', title: 'Subject removed', description: target.name });
      }
    },
    [subjects, authMode, recordActivity, addToast]
  );

  // Task CRUD
  const addTask = useCallback(
    async (input: Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'completedAt'>) => {
      const now = new Date().toISOString();
      const completedAt = input.status === 'Completed' ? now : null;

      if (authMode === 'supabase') {
        const res = await apiRequest<{ data: Record<string, unknown> }>('/api/tasks', {
          method: 'POST',
          body: input,
        });
        const created: Task = {
          ...input,
          id: String(res.data.id),
          completedAt,
          createdAt: String(res.data.created_at || now),
          updatedAt: String(res.data.updated_at || now),
        };
        setTasks((prev) => [created, ...prev]);
      } else {
        const created: Task = {
          ...input,
          id: generateId('task'),
          completedAt,
          createdAt: now,
          updatedAt: now,
        };
        setTasks((prev) => [created, ...prev]);
      }
      recordActivity('Created assignment', 'task', input.title);
      addToast({ type: 'success', title: 'Assignment created', description: input.title });
    },
    [authMode, recordActivity, addToast]
  );

  const updateTask = useCallback(
    async (id: string, updates: Partial<Omit<Task, 'id' | 'createdAt'>>) => {
      const now = new Date().toISOString();
      const target = tasks.find((t) => t.id === id);
      if (!target) return;

      const nextStatus = updates.status ?? target.status;
      const completedAt =
        nextStatus === 'Completed'
          ? target.completedAt || now
          : updates.status
            ? null
            : target.completedAt;

      const merged: Task = {
        ...target,
        ...updates,
        completedAt,
        updatedAt: now,
      };

      if (authMode === 'supabase') {
        await apiRequest(`/api/tasks/${id}`, { method: 'PATCH', body: updates });
      }
      setTasks((prev) => prev.map((t) => (t.id === id ? merged : t)));
      recordActivity('Updated assignment', 'task', merged.title);
      addToast({ type: 'success', title: 'Assignment updated', description: merged.title });
    },
    [tasks, authMode, recordActivity, addToast]
  );

  const toggleTaskComplete = useCallback(
    async (id: string) => {
      const target = tasks.find((t) => t.id === id);
      if (!target) return;
      const nextStatus: Task['status'] = target.status === 'Completed' ? 'Pending' : 'Completed';
      const now = new Date().toISOString();
      const completedAt = nextStatus === 'Completed' ? now : null;

      if (authMode === 'supabase') {
        await apiRequest(`/api/tasks/${id}`, {
          method: 'PATCH',
          body: { status: nextStatus },
        });
      }
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: nextStatus, completedAt, updatedAt: now } : t))
      );
      recordActivity(
        nextStatus === 'Completed' ? 'Completed assignment' : 'Reopened assignment',
        'task',
        target.title
      );
      addToast({
        type: 'success',
        title: nextStatus === 'Completed' ? 'Marked as completed' : 'Marked as pending',
        description: target.title,
      });
    },
    [tasks, authMode, recordActivity, addToast]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      const target = tasks.find((t) => t.id === id);
      if (authMode === 'supabase') {
        await apiRequest(`/api/tasks/${id}`, { method: 'DELETE' });
      }
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (target) {
        recordActivity('Deleted assignment', 'task', target.title);
        addToast({ type: 'info', title: 'Assignment deleted', description: target.title });
      }
    },
    [tasks, authMode, recordActivity, addToast]
  );

  // Calendar Event CRUD
  const addCalendarEvent = useCallback(
    async (input: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      if (authMode === 'supabase') {
        const res = await apiRequest<{ data: Record<string, unknown> }>('/api/calendar-events', {
          method: 'POST',
          body: input,
        });
        const created: CalendarEvent = {
          ...input,
          id: String(res.data.id),
          createdAt: String(res.data.created_at || now),
          updatedAt: String(res.data.updated_at || now),
        };
        setCalendarEvents((prev) => [...prev, created]);
      } else {
        const created: CalendarEvent = {
          ...input,
          id: generateId('evt'),
          createdAt: now,
          updatedAt: now,
        };
        setCalendarEvents((prev) => [...prev, created]);
      }
      recordActivity('Added calendar event', 'calendar', input.title);
      addToast({ type: 'success', title: 'Event added to calendar', description: input.title });
    },
    [authMode, recordActivity, addToast]
  );

  const deleteCalendarEvent = useCallback(
    async (id: string) => {
      const target = calendarEvents.find((e) => e.id === id);
      if (authMode === 'supabase') {
        await apiRequest(`/api/calendar-events/${id}`, { method: 'DELETE' });
      }
      setCalendarEvents((prev) => prev.filter((e) => e.id !== id));
      if (target) {
        recordActivity('Removed calendar event', 'calendar', target.title);
        addToast({ type: 'info', title: 'Event removed', description: target.title });
      }
    },
    [calendarEvents, authMode, recordActivity, addToast]
  );

  // Saved Study Plans
  const saveStudyPlan = useCallback(
    async (
      title: string,
      inputs: StudyPlannerInputs,
      plan: GeneratedStudyPlan,
      source: RecommendationSource = 'gemini'
    ) => {
      const now = new Date().toISOString();
      if (authMode === 'supabase') {
        const res = await apiRequest<{ data: Record<string, unknown> }>('/api/study-plans', {
          method: 'POST',
          body: { title, inputs, plan },
        });
        const created: SavedStudyPlan = {
          id: String(res.data.id),
          title,
          source,
          inputs,
          plan,
          createdAt: String(res.data.created_at || now),
        };
        setSavedPlans((prev) => [created, ...prev]);
      } else {
        const created: SavedStudyPlan = {
          id: generateId('plan'),
          title,
          source,
          inputs,
          plan,
          createdAt: now,
        };
        setSavedPlans((prev) => [created, ...prev]);
      }
      recordActivity(
        source === 'fallback' ? 'Saved rule-based study plan' : 'Saved AI study plan',
        'ai_plan',
        title
      );
      addToast({ type: 'success', title: 'Study plan saved', description: title });
    },
    [authMode, recordActivity, addToast]
  );

  const deleteStudyPlan = useCallback(
    async (id: string) => {
      if (authMode === 'supabase') {
        await apiRequest(`/api/study-plans/${id}`, { method: 'DELETE' });
      }
      setSavedPlans((prev) => prev.filter((p) => p.id !== id));
      addToast({ type: 'info', title: 'Saved study plan removed' });
    },
    [authMode, addToast]
  );

  const loadSampleWorkspace = useCallback(() => {
    if (!authUser) return;
    const freshSubjects = createInitialSubjects();
    const freshTasks = createInitialTasks();
    const freshEvents = createInitialCalendarEvents();
    const freshActivities = createInitialActivities();
    setSubjects(freshSubjects);
    setTasks(freshTasks);
    setCalendarEvents(freshEvents);
    setActivities(freshActivities);
    addToast({
      type: 'success',
      title: 'Sample semester loaded',
      description: 'Sample courses, assignments, and exams added to your workspace.',
    });
  }, [authUser, addToast]);

  const resetDemoData = useCallback(() => {
    if (!authUser || authMode !== 'demo') return;
    if (authUser.id === 'student_demo_01') {
      const freshSubjects = createInitialSubjects();
      const freshTasks = createInitialTasks();
      const freshEvents = createInitialCalendarEvents();
      const freshActivities = createInitialActivities();
      setSubjects(freshSubjects);
      setTasks(freshTasks);
      setCalendarEvents(freshEvents);
      setSavedPlans([]);
      setActivities(freshActivities);
      addToast({ type: 'info', title: 'Demo workspace reset', description: 'Sample semester data restored.' });
    } else {
      setSubjects([]);
      setTasks([]);
      setCalendarEvents([]);
      setSavedPlans([]);
      setActivities([]);
      addToast({ type: 'info', title: 'Workspace cleared' });
    }
  }, [authUser, authMode, addToast]);

  // Dynamic statistics computed directly from actual tasks and subjects
  const taskStats: TaskStats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'Completed').length;
    const overdue = tasks.filter((t) => isOverdue(t.dueDate, t.status)).length;
    const inProgress = tasks.filter((t) => t.status === 'In Progress').length;
    const pending = tasks.filter((t) => t.status !== 'Completed').length;
    const totalMinutes = tasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
    const completedMinutes = tasks
      .filter((t) => t.status === 'Completed')
      .reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      total,
      completed,
      pending,
      inProgress,
      overdue,
      completionRate,
      totalMinutes,
      completedMinutes,
    };
  }, [tasks]);

  const subjectStats: SubjectStat[] = useMemo(() => {
    return subjects.map((subject) => {
      const subTasks = tasks.filter((t) => t.subjectId === subject.id);
      const totalTasks = subTasks.length;
      const completedTasks = subTasks.filter((t) => t.status === 'Completed').length;
      const overdueTasks = subTasks.filter((t) => isOverdue(t.dueDate, t.status)).length;
      const pendingTasks = totalTasks - completedTasks;
      const totalMinutes = subTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
      const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
      return {
        subject,
        totalTasks,
        completedTasks,
        pendingTasks,
        overdueTasks,
        totalMinutes,
        completionRate,
      };
    });
  }, [subjects, tasks]);

  const value: AppContextValue = {
    theme,
    toggleTheme,
    authLoading,
    authUser,
    authMode,
    isLoading,
    storageStatus,
    profile,
    signIn,
    signUp,
    signInDemo,
    signOut,
    updateProfile,
    subjects,
    tasks,
    calendarEvents,
    savedPlans,
    activities,
    taskStats,
    subjectStats,
    toasts,
    addToast,
    dismissToast,
    addSubject,
    updateSubject,
    deleteSubject,
    addTask,
    updateTask,
    deleteTask,
    toggleTaskComplete,
    addCalendarEvent,
    deleteCalendarEvent,
    saveStudyPlan,
    deleteStudyPlan,
    loadSampleWorkspace,
    resetDemoData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
