import type {
  AiPriorityAnalysis,
  AiQuotaStatus,
  AuthSessionResponse,
  DailyAiRecommendationsResponse,
  GeminiErrorCode,
  GeneratedStudyPlan,
  StorageStatus,
  UserProfile,
} from '../types';

const QUOTA_STORAGE_KEY = 'campusflow_ai_quota_v1';

export class ApiRequestError extends Error {
  status: number;
  code: GeminiErrorCode | 'EMAIL_NOT_CONFIRMED' | 'SUPABASE_NOT_CONFIGURED' | 'SUPABASE_SCHEMA_MISSING';
  quotaExhausted: boolean;
  retryAfterSeconds: number;

  constructor(params: {
    message: string;
    status: number;
    code?: GeminiErrorCode | 'EMAIL_NOT_CONFIRMED' | 'SUPABASE_NOT_CONFIGURED' | 'SUPABASE_SCHEMA_MISSING';
    quotaExhausted?: boolean;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = 'ApiRequestError';
    this.status = params.status;
    this.code = params.code || 'UNKNOWN_ERROR';
    this.quotaExhausted = Boolean(params.quotaExhausted);
    this.retryAfterSeconds = params.retryAfterSeconds ?? 0;
  }
}

export interface ClientQuotaCooldown {
  blocked: boolean;
  code: GeminiErrorCode | 'OK';
  quotaExhausted: boolean;
  message: string | null;
  remainingSeconds: number;
  blockedUntilMs: number;
}

export function getClientQuotaCooldown(): ClientQuotaCooldown {
  try {
    const raw = localStorage.getItem(QUOTA_STORAGE_KEY);
    if (!raw) {
      return {
        blocked: false,
        code: 'OK',
        quotaExhausted: false,
        message: null,
        remainingSeconds: 0,
        blockedUntilMs: 0,
      };
    }
    const parsed = JSON.parse(raw) as {
      code?: GeminiErrorCode;
      quotaExhausted?: boolean;
      message?: string;
      blockedUntilMs?: number;
    };
    const now = Date.now();
    const blockedUntilMs = Number(parsed.blockedUntilMs || 0);
    if (blockedUntilMs <= now) {
      return {
        blocked: false,
        code: parsed.code || 'OK',
        quotaExhausted: Boolean(parsed.quotaExhausted),
        message: parsed.message || null,
        remainingSeconds: 0,
        blockedUntilMs: 0,
      };
    }
    return {
      blocked: true,
      code: parsed.code || 'RATE_LIMITED',
      quotaExhausted: Boolean(parsed.quotaExhausted),
      message: parsed.message || null,
      remainingSeconds: Math.ceil((blockedUntilMs - now) / 1000),
      blockedUntilMs,
    };
  } catch {
    return {
      blocked: false,
      code: 'OK',
      quotaExhausted: false,
      message: null,
      remainingSeconds: 0,
      blockedUntilMs: 0,
    };
  }
}

export function recordClientQuotaFailure(err: ApiRequestError) {
  if (err.code !== 'QUOTA_EXHAUSTED' && err.code !== 'RATE_LIMITED' && err.code !== 'UNAVAILABLE') {
    return;
  }
  const cooldownSeconds = err.retryAfterSeconds > 0 ? err.retryAfterSeconds : err.quotaExhausted ? 120 : 20;
  try {
    localStorage.setItem(
      QUOTA_STORAGE_KEY,
      JSON.stringify({
        code: err.code,
        quotaExhausted: err.quotaExhausted,
        message: err.message,
        blockedUntilMs: Date.now() + cooldownSeconds * 1000,
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearClientQuotaCooldown() {
  try {
    localStorage.removeItem(QUOTA_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const trimmed = text.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new ApiRequestError({
        message: `Request failed with status ${res.status}.`,
        status: res.status,
      });
    }
    throw new ApiRequestError({
      message: `Server returned an empty response (${res.status}).`,
      status: res.status,
    });
  }

  if (
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html')
  ) {
    throw new ApiRequestError({
      message: `API returned HTML instead of JSON (HTTP ${res.status}). Please ensure the backend API server is running.`,
      status: res.status,
    });
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new ApiRequestError({
      message: `Invalid JSON received from server (HTTP ${res.status}). Please try again.`,
      status: res.status,
    });
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed with status ${res.status}.`;
    throw new ApiRequestError({
      message: errMsg,
      status: res.status,
      code: (data.code as GeminiErrorCode) || 'UNKNOWN_ERROR',
      quotaExhausted: Boolean(data.quotaExhausted),
      retryAfterSeconds: Number(data.retryAfterSeconds) || 0,
    });
  }

  return data as T;
}

export async function fetchHealthStatus(): Promise<StorageStatus> {
  const res = await fetch('/api/health', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  return parseJsonResponse<StorageStatus>(res);
}

export async function fetchAiQuotaStatus(): Promise<AiQuotaStatus & { geminiConfigured?: boolean }> {
  const res = await fetch('/api/ai/status', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  return parseJsonResponse<AiQuotaStatus & { geminiConfigured?: boolean }>(res);
}

export async function apiRequest<T>(
  url: string,
  options?: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
  }
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'CampusFlow',
  };
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method: options?.method || 'GET',
    credentials: 'same-origin',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return parseJsonResponse<T>(res);
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/session');
}

export async function signUpWithEmail(payload: {
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/signup', {
    method: 'POST',
    body: payload,
  });
}

export async function signInWithEmail(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/signin', {
    method: 'POST',
    body: payload,
  });
}

export async function resendConfirmationEmail(
  email: string
): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>('/api/auth/resend-confirmation', {
    method: 'POST',
    body: { email },
  });
}

export async function signInWithDemoAccount(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/demo', {
    method: 'POST',
  });
}

export async function signOutSession(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/signout', {
    method: 'POST',
  });
}

export async function updateProfileOnServer(
  updates: Partial<Pick<UserProfile, 'fullName' | 'university' | 'major' | 'currentSemester' | 'dailyGoalHours'>>
): Promise<{ profile: UserProfile }> {
  return apiRequest<{ profile: UserProfile }>('/api/auth/profile', {
    method: 'PATCH',
    body: updates,
  });
}

export async function requestAiStudyPlan(payload: {
  currentDate: string;
  availableHoursPerDay: number;
  sessionDurationMinutes: number;
  breakDurationMinutes: number;
  focusNotes?: string;
  subjects: Array<{ id: string; name: string; code: string; isDifficult: boolean }>;
  tasks: Array<{
    id: string;
    title: string;
    subjectName: string;
    priority: string;
    status: string;
    dueDate: string;
    estimatedMinutes: number;
  }>;
  exams: Array<{
    title: string;
    subjectName: string;
    date: string;
    startTime: string;
  }>;
}): Promise<{ plan: GeneratedStudyPlan; generatedAt: string }> {
  try {
    const data = await apiRequest<{ plan?: GeneratedStudyPlan; generatedAt?: string }>(
      '/api/ai/study-plan',
      {
        method: 'POST',
        body: payload,
      }
    );
    if (!data.plan || !Array.isArray(data.plan.dailySchedule)) {
      throw new ApiRequestError({
        message: 'The AI study plan response was missing schedule details.',
        status: 502,
        code: 'INVALID_RESPONSE',
      });
    }
    clearClientQuotaCooldown();
    return {
      plan: data.plan,
      generatedAt: data.generatedAt || new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof ApiRequestError) {
      recordClientQuotaFailure(err);
    }
    throw err;
  }
}

export async function requestAiTaskPrioritization(payload: {
  currentDate: string;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    subjectName: string;
    priority: string;
    status: string;
    dueDate: string;
    estimatedMinutes: number;
  }>;
}): Promise<AiPriorityAnalysis> {
  try {
    const data = await apiRequest<Partial<AiPriorityAnalysis>>('/api/ai/prioritize', {
      method: 'POST',
      body: payload,
    });

    if (
      typeof data.overallStrategy !== 'string' ||
      !Array.isArray(data.prioritizedTasks) ||
      data.prioritizedTasks.length === 0
    ) {
      throw new ApiRequestError({
        message: 'The AI Priority Assistant returned an incomplete priority list. Please try again.',
        status: 502,
        code: 'INVALID_RESPONSE',
      });
    }

    clearClientQuotaCooldown();
    return {
      overallStrategy: data.overallStrategy,
      prioritizedTasks: data.prioritizedTasks,
      generatedAt: data.generatedAt || new Date().toISOString(),
      source: 'gemini',
    };
  } catch (err) {
    if (err instanceof ApiRequestError) {
      recordClientQuotaFailure(err);
    }
    throw err;
  }
}

export async function requestDailyAiRecommendations(payload: {
  currentDate: string;
  stats: {
    total: number;
    completed: number;
    pending: number;
    overdue: number;
  };
  upcomingTasks: Array<{
    title: string;
    subjectName: string;
    priority: string;
    dueDate: string;
    estimatedMinutes: number;
  }>;
  upcomingExams: Array<{
    title: string;
    date: string;
  }>;
}): Promise<DailyAiRecommendationsResponse> {
  try {
    const data = await apiRequest<Partial<DailyAiRecommendationsResponse>>(
      '/api/ai/recommendations',
      {
        method: 'POST',
        body: payload,
      }
    );
    if (!Array.isArray(data.recommendations)) {
      throw new ApiRequestError({
        message: 'The AI advisor returned an unexpected format.',
        status: 502,
        code: 'INVALID_RESPONSE',
      });
    }
    clearClientQuotaCooldown();
    return {
      focusTip: data.focusTip || 'Focus on your most urgent upcoming deadline first.',
      recommendations: data.recommendations,
      generatedAt: data.generatedAt || new Date().toISOString(),
      source: 'gemini',
    };
  } catch (err) {
    if (err instanceof ApiRequestError) {
      recordClientQuotaFailure(err);
    }
    throw err;
  }
}
