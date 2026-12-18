import { GoogleGenAI, Type } from '@google/genai';

const MODEL_NAME = 'gemini-4-hydrogen';

export type GeminiErrorCode =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'AUTH_ERROR'
  | 'NOT_CONFIGURED'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN_ERROR';

export class GeminiServiceError extends Error {
  statusCode: number;
  code: GeminiErrorCode;
  quotaExhausted: boolean;
  retryAfterSeconds: number;
  retryable: boolean;

  constructor(params: {
    message: string;
    statusCode: number;
    code: GeminiErrorCode;
    quotaExhausted?: boolean;
    retryAfterSeconds?: number;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = 'GeminiServiceError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.quotaExhausted = Boolean(params.quotaExhausted);
    this.retryAfterSeconds = params.retryAfterSeconds ?? 0;
    this.retryable = Boolean(params.retryable);
  }
}

interface QuotaTrackerState {
  status: 'OK' | GeminiErrorCode;
  message: string | null;
  blockedUntilMs: number;
  updatedAt: string;
}

const quotaTracker: QuotaTrackerState = {
  status: 'OK',
  message: null,
  blockedUntilMs: 0,
  updatedAt: new Date().toISOString(),
};

export function getGeminiQuotaStatus() {
  const now = Date.now();
  if (quotaTracker.status !== 'OK' && now >= quotaTracker.blockedUntilMs) {
    // Cooldown window has elapsed — allow a manual Retry with Gemini check
    return {
      available: true,
      code: 'OK' as const,
      message: null,
      retryAfterSeconds: 0,
      updatedAt: quotaTracker.updatedAt,
    };
  }

  const remainingSeconds =
    quotaTracker.blockedUntilMs > now
      ? Math.ceil((quotaTracker.blockedUntilMs - now) / 1000)
      : 0;

  return {
    available: quotaTracker.status === 'OK',
    code: quotaTracker.status,
    message: quotaTracker.message,
    retryAfterSeconds: remainingSeconds,
    updatedAt: quotaTracker.updatedAt,
  };
}

function markQuotaSuccess() {
  quotaTracker.status = 'OK';
  quotaTracker.message = null;
  quotaTracker.blockedUntilMs = 0;
  quotaTracker.updatedAt = new Date().toISOString();
}

function markQuotaFailure(err: GeminiServiceError) {
  quotaTracker.status = err.code;
  quotaTracker.message = err.message;
  quotaTracker.blockedUntilMs =
    err.retryAfterSeconds > 0 ? Date.now() + err.retryAfterSeconds * 1000 : Date.now() + 60_000;
  quotaTracker.updatedAt = new Date().toISOString();
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError({
      message: 'GEMINI_API_KEY is not configured. Using local rule-based planner instead.',
      statusCode: 503,
      code: 'NOT_CONFIGURED',
      quotaExhausted: false,
      retryable: false,
    });
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractErrorDetails(rawMessage: string): {
  cleanMessage: string;
  serializedLower: string;
  retryDelaySeconds: number;
} {
  const trimmed = rawMessage.trim();
  let cleanMessage = trimmed;
  let serializedLower = trimmed.toLowerCase();
  let retryDelaySeconds = 0;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: {
          message?: string;
          status?: string;
          details?: Array<{
            retryDelay?: string;
            violations?: Array<{ quotaId?: string; quotaMetric?: string }>;
          }>;
        };
        message?: string;
      };
      if (parsed?.error?.message) cleanMessage = parsed.error.message;
      else if (parsed?.message) cleanMessage = parsed.message;

      serializedLower = JSON.stringify(parsed).toLowerCase();

      const details = parsed?.error?.details;
      if (Array.isArray(details)) {
        for (const d of details) {
          if (typeof d.retryDelay === 'string') {
            const match = d.retryDelay.match(/(\d+)/);
            if (match) retryDelaySeconds = Math.max(retryDelaySeconds, Number(match[1]));
          }
        }
      }
    } catch {
      // Keep raw string
    }
  }

  const retryTextMatch = cleanMessage.match(/retry in (\d+(?:\.\d+)?)s/i);
  if (retryTextMatch) {
    retryDelaySeconds = Math.max(retryDelaySeconds, Math.ceil(Number(retryTextMatch[1])));
  }

  return { cleanMessage, serializedLower, retryDelaySeconds };
}

export function classifyGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const errObj = error as {
    status?: number;
    statusCode?: number;
    message?: string;
  };
  const rawMessage = errObj?.message || 'An unexpected error occurred while contacting Gemini AI.';
  const { cleanMessage, serializedLower, retryDelaySeconds } = extractErrorDetails(rawMessage);
  let status = errObj?.statusCode || errObj?.status || 500;

  if (
    status === 403 ||
    status === 400 ||
    serializedLower.includes('permission_denied') ||
    serializedLower.includes('api_key_invalid')
  ) {
    return new GeminiServiceError({
      message: 'Gemini API key is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
      statusCode: 403,
      code: 'AUTH_ERROR',
      quotaExhausted: false,
      retryable: false,
    });
  }

  // Distinguish HTTP 429 Daily Quota Exhaustion vs Temporary Rate Limits
  const isHttp429 =
    status === 429 ||
    serializedLower.includes('resource_exhausted') ||
    serializedLower.includes('quota') ||
    serializedLower.includes('too many requests') ||
    serializedLower.includes('rate limit');

  if (isHttp429) {
    const isDailyQuotaExhausted =
      serializedLower.includes('perday') ||
      serializedLower.includes('per_day') ||
      serializedLower.includes('per day') ||
      serializedLower.includes('daily') ||
      serializedLower.includes('limit: 0') ||
      serializedLower.includes('generaterequestsperday') ||
      serializedLower.includes('inputtokenspermodelperday') ||
      serializedLower.includes('free_tier_requests') ||
      (serializedLower.includes('exceeded your current quota') &&
        !serializedLower.includes('per minute') &&
        !serializedLower.includes('perminute'));

    if (isDailyQuotaExhausted) {
      return new GeminiServiceError({
        message:
          'Your Gemini API free-tier daily quota has been exhausted. Please try again after your daily quota resets. Offline rule-based recommendations are active so you can continue planning.',
        statusCode: 429,
        code: 'QUOTA_EXHAUSTED',
        quotaExhausted: true,
        // Guard window on client/server to prevent repeated failing quota calls; resets manually or after cooldown
        retryAfterSeconds: Math.max(60, retryDelaySeconds || 120),
        retryable: false, // NEVER retry when daily quota is exhausted
      });
    }

    return new GeminiServiceError({
      message:
        'Gemini API temporary rate limit reached. Please wait briefly before retrying with Gemini.',
      statusCode: 429,
      code: 'RATE_LIMITED',
      quotaExhausted: false,
      retryAfterSeconds: Math.max(15, Math.min(60, retryDelaySeconds || 20)),
      retryable: true,
    });
  }

  if (
    status === 503 ||
    serializedLower.includes('unavailable') ||
    serializedLower.includes('high demand')
  ) {
    return new GeminiServiceError({
      message: 'Gemini AI is temporarily experiencing high demand. Please try again shortly.',
      statusCode: 503,
      code: 'UNAVAILABLE',
      quotaExhausted: false,
      retryAfterSeconds: 15,
      retryable: true,
    });
  }

  if (status < 400 || status >= 600) {
    status = 500;
  }

  return new GeminiServiceError({
    message: cleanMessage,
    statusCode: status,
    code: 'UNKNOWN_ERROR',
    quotaExhausted: false,
    retryable: status >= 500,
  });
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  // If we already know daily quota is exhausted within the guard window, fail fast without hitting Gemini again
  const currentStatus = getGeminiQuotaStatus();
  if (!currentStatus.available && currentStatus.code === 'QUOTA_EXHAUSTED') {
    throw new GeminiServiceError({
      message:
        currentStatus.message ||
        'Gemini API free-tier daily quota is exhausted. Please try again after the quota resets.',
      statusCode: 429,
      code: 'QUOTA_EXHAUSTED',
      quotaExhausted: true,
      retryAfterSeconds: currentStatus.retryAfterSeconds,
      retryable: false,
    });
  }

  let lastClassified: GeminiServiceError | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await fn();
      markQuotaSuccess();
      return result;
    } catch (error) {
      const classified = classifyGeminiError(error);
      lastClassified = classified;

      // Do NOT retry daily quota exhaustion, auth errors, or config errors
      if (!classified.retryable || classified.quotaExhausted || attempt === maxRetries) {
        markQuotaFailure(classified);
        throw classified;
      }

      const delayMs = 800 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (lastClassified) {
    markQuotaFailure(lastClassified);
    throw lastClassified;
  }
  throw new GeminiServiceError({
    message: 'Gemini request failed.',
    statusCode: 500,
    code: 'UNKNOWN_ERROR',
  });
}

function parseGeminiJson<T>(rawText: string | undefined, contextLabel: string): T {
  const raw = (rawText ?? '').trim();
  if (!raw) {
    throw new GeminiServiceError({
      message: `Gemini returned an empty response for ${contextLabel}.`,
      statusCode: 502,
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  }

  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new GeminiServiceError({
      message: `Gemini returned malformed JSON for ${contextLabel}. Please try again.`,
      statusCode: 502,
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  }
}

export interface StudyPlanPayload {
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
}

export async function generateStudyPlanWithGemini(payload: StudyPlanPayload) {
  const ai = getGeminiClient();

  const prompt = `
You are an expert academic study strategist for college students.
Today's date is ${payload.currentDate}.

Student Preferences:
- Available study hours per day: ${payload.availableHoursPerDay} hours
- Preferred study session duration: ${payload.sessionDurationMinutes} minutes
- Preferred break duration: ${payload.breakDurationMinutes} minutes
- Additional student notes: ${payload.focusNotes || 'None provided'}

Selected Subjects to Study:
${payload.subjects.map((s) => `- ${s.code} ${s.name}${s.isDifficult ? ' (Marked DIFFICULT - needs extra depth & spaced repetition)' : ''}`).join('\n')}

Actual Pending/In-Progress Assignments & Tasks:
${
  payload.tasks.length > 0
    ? payload.tasks
        .map(
          (t) =>
            `- "${t.title}" | Subject: ${t.subjectName} | Priority: ${t.priority} | Status: ${t.status} | Due: ${t.dueDate} | Est. time: ${t.estimatedMinutes} min`
        )
        .join('\n')
    : '- No pending tasks recorded; focus on proactive coursework mastery and exam readiness.'
}

Upcoming Examinations & Academic Milestones:
${
  payload.exams.length > 0
    ? payload.exams.map((e) => `- ${e.title} (${e.subjectName}) on ${e.date} at ${e.startTime}`).join('\n')
    : '- No upcoming exams scheduled yet.'
}

Generate a realistic, structured, actionable study plan tailored directly to these actual subjects, tasks, deadlines, and exams.
Include:
1. A concise executive summary.
2. A personalized daily study schedule matching the ${payload.availableHoursPerDay} hours/day budget using ${payload.sessionDurationMinutes}-minute study blocks and ${payload.breakDurationMinutes}-minute breaks.
3. A 7-day weekly timetable (Monday through Sunday) with balanced blocks referencing the student's actual tasks and subjects.
4. Subject-wise weekly hour allocation whose percentages sum to 100.
5. Priority recommendations explaining what to tackle first and why.
6. Specific urgent assignment tips referencing the actual task titles and due dates.
7. A clear, science-backed break strategy tuned to ${payload.breakDurationMinutes}-minute intervals.
`.trim();

  const response = await generateWithRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are CampusFlow Academic Coach. Always ground every recommendation in the student data provided. Return strictly valid JSON matching the schema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            dailySchedule: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timeSlot: { type: Type.STRING },
                  subject: { type: Type.STRING },
                  activity: { type: Type.STRING },
                  focusGoal: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  type: { type: Type.STRING, enum: ['study', 'break', 'review'] },
                },
                required: ['timeSlot', 'subject', 'activity', 'focusGoal', 'durationMinutes', 'type'],
              },
            },
            weeklyTimetable: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  day: { type: Type.STRING },
                  blocks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        time: { type: Type.STRING },
                        subject: { type: Type.STRING },
                        topic: { type: Type.STRING },
                        durationMinutes: { type: Type.INTEGER },
                      },
                      required: ['time', 'subject', 'topic', 'durationMinutes'],
                    },
                  },
                },
                required: ['day', 'blocks'],
              },
            },
            subjectAllocation: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subject: { type: Type.STRING },
                  hoursPerWeek: { type: Type.NUMBER },
                  percentage: { type: Type.NUMBER },
                  rationale: { type: Type.STRING },
                },
                required: ['subject', 'hoursPerWeek', 'percentage', 'rationale'],
              },
            },
            priorityRecommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  urgencyLevel: { type: Type.STRING, enum: ['Critical', 'High', 'Moderate'] },
                  actionPlan: { type: Type.STRING },
                },
                required: ['title', 'urgencyLevel', 'actionPlan'],
              },
            },
            urgentAssignmentTips: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  taskTitle: { type: Type.STRING },
                  dueDate: { type: Type.STRING },
                  strategy: { type: Type.STRING },
                },
                required: ['taskTitle', 'dueDate', 'strategy'],
              },
            },
            breakStrategy: { type: Type.STRING },
          },
          required: [
            'summary',
            'dailySchedule',
            'weeklyTimetable',
            'subjectAllocation',
            'priorityRecommendations',
            'urgentAssignmentTips',
            'breakStrategy',
          ],
        },
      },
    })
  );

  const parsed = parseGeminiJson<Record<string, unknown>>(response.text, 'study plan');
  if (
    typeof parsed.summary !== 'string' ||
    !Array.isArray(parsed.dailySchedule) ||
    !Array.isArray(parsed.weeklyTimetable)
  ) {
    throw new GeminiServiceError({
      message: 'AI returned an incomplete study plan structure. Please try again.',
      statusCode: 502,
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  }

  return {
    summary: parsed.summary,
    dailySchedule: Array.isArray(parsed.dailySchedule) ? parsed.dailySchedule : [],
    weeklyTimetable: Array.isArray(parsed.weeklyTimetable) ? parsed.weeklyTimetable : [],
    subjectAllocation: Array.isArray(parsed.subjectAllocation) ? parsed.subjectAllocation : [],
    priorityRecommendations: Array.isArray(parsed.priorityRecommendations)
      ? parsed.priorityRecommendations
      : [],
    urgentAssignmentTips: Array.isArray(parsed.urgentAssignmentTips)
      ? parsed.urgentAssignmentTips
      : [],
    breakStrategy: typeof parsed.breakStrategy === 'string' ? parsed.breakStrategy : '',
  };
}

export interface PriorityPayload {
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
}

function normalizeUrgencyLevel(raw: unknown): 'Critical' | 'High' | 'Medium' | 'Low' {
  const val = String(raw || '').toLowerCase();
  if (val.includes('critical')) return 'Critical';
  if (val.includes('high')) return 'High';
  if (val.includes('low')) return 'Low';
  return 'Medium';
}

export async function prioritizeTasksWithGemini(payload: PriorityPayload) {
  const ai = getGeminiClient();

  const prompt = `
Today's date is ${payload.currentDate}.
Analyze the following pending/in-progress college assignments and rank EVERY ONE of them in strict execution priority order (rank 1 = do first).

Consider:
1. Deadline urgency (overdue or due soonest relative to ${payload.currentDate})
2. Assigned priority (High > Medium > Low)
3. Estimated completion time (avoid leaving heavy multi-hour assignments until the last day)
4. Current task status (In Progress momentum vs Pending)

Tasks:
${payload.tasks
  .map(
    (t) =>
      `- ID: "${t.id}" | Title: "${t.title}" | Subject: ${t.subjectName} | Priority: ${t.priority} | Status: ${t.status} | Due: ${t.dueDate} | Estimated: ${t.estimatedMinutes} min | Notes: ${t.description || 'None'}`
  )
  .join('\n')}

Return an overall prioritization strategy and the full ordered list referencing exact taskId values.
`.trim();

  const response = await generateWithRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are CampusFlow Priority Assistant. Order every provided task objectively by urgency, impact, and workload. Preserve exact taskId strings and set urgencyLevel strictly to one of Critical, High, Medium, or Low.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallStrategy: { type: Type.STRING },
            prioritizedTasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  taskId: { type: Type.STRING },
                  taskTitle: { type: Type.STRING },
                  subjectName: { type: Type.STRING },
                  rank: { type: Type.INTEGER },
                  urgencyLevel: {
                    type: Type.STRING,
                    enum: ['Critical', 'High', 'Medium', 'Low'],
                  },
                  recommendedStartWindow: { type: Type.STRING },
                  reasoning: { type: Type.STRING },
                  nextConcreteStep: { type: Type.STRING },
                },
                required: [
                  'taskId',
                  'taskTitle',
                  'subjectName',
                  'rank',
                  'urgencyLevel',
                  'recommendedStartWindow',
                  'reasoning',
                  'nextConcreteStep',
                ],
              },
            },
          },
          required: ['overallStrategy', 'prioritizedTasks'],
        },
      },
    })
  );

  const parsed = parseGeminiJson<{
    overallStrategy?: unknown;
    prioritizedTasks?: Array<Record<string, unknown>>;
  }>(response.text, 'task prioritization');

  if (
    typeof parsed.overallStrategy !== 'string' ||
    !parsed.overallStrategy.trim() ||
    !Array.isArray(parsed.prioritizedTasks) ||
    parsed.prioritizedTasks.length === 0
  ) {
    throw new GeminiServiceError({
      message: 'Gemini returned an incomplete prioritization response. Please try again.',
      statusCode: 502,
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  }

  const normalizedTasks = parsed.prioritizedTasks
    .map((item, idx) => ({
      taskId: String(item.taskId || payload.tasks[idx]?.id || `task_${idx + 1}`),
      taskTitle: String(item.taskTitle || payload.tasks[idx]?.title || 'Untitled Assignment'),
      subjectName: String(item.subjectName || payload.tasks[idx]?.subjectName || 'General'),
      rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : idx + 1,
      urgencyLevel: normalizeUrgencyLevel(item.urgencyLevel),
      recommendedStartWindow: String(item.recommendedStartWindow || 'Today'),
      reasoning: String(item.reasoning || 'Prioritized based on deadline and workload.'),
      nextConcreteStep: String(item.nextConcreteStep || 'Review assignment instructions and begin.'),
    }))
    .sort((a, b) => a.rank - b.rank);

  return {
    overallStrategy: parsed.overallStrategy.trim(),
    prioritizedTasks: normalizedTasks,
  };
}

export interface RecommendationsPayload {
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
}

const ALLOWED_ROUTES = ['/tasks', '/subjects', '/calendar', '/ai-planner', '/progress'] as const;

function sanitizeRoute(raw: unknown): (typeof ALLOWED_ROUTES)[number] {
  const cleaned = String(raw || '').replace(/["']/g, '').trim();
  if ((ALLOWED_ROUTES as readonly string[]).includes(cleaned)) {
    return cleaned as (typeof ALLOWED_ROUTES)[number];
  }
  return '/ai-planner';
}

export async function generateDailyRecommendationsWithGemini(payload: RecommendationsPayload) {
  const ai = getGeminiClient();

  const prompt = `
Today's date is ${payload.currentDate}.
Student snapshot:
- Total assignments: ${payload.stats.total}
- Completed: ${payload.stats.completed}
- Pending: ${payload.stats.pending}
- Overdue: ${payload.stats.overdue}

Upcoming tasks:
${
  payload.upcomingTasks.length > 0
    ? payload.upcomingTasks
        .map((t) => `- ${t.title} (${t.subjectName}, ${t.priority} priority, due ${t.dueDate}, ~${t.estimatedMinutes} min)`)
        .join('\n')
    : '- All caught up!'
}

Upcoming exams:
${
  payload.upcomingExams.length > 0
    ? payload.upcomingExams.map((e) => `- ${e.title} on ${e.date}`).join('\n')
    : '- No immediate exams.'
}

Provide 1 crisp daily focus tip and 3 concrete, personalized study recommendations grounded in these exact tasks and exams.
Allowed targetRoute values: "/tasks", "/subjects", "/calendar", "/ai-planner", "/progress".
`.trim();

  const response = await generateWithRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are CampusFlow Daily Advisor. Keep recommendations brief, specific to the student data, and immediately actionable.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            focusTip: { type: Type.STRING },
            recommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  actionLabel: { type: Type.STRING },
                  targetRoute: {
                    type: Type.STRING,
                    enum: ['/tasks', '/subjects', '/calendar', '/ai-planner', '/progress'],
                  },
                },
                required: ['title', 'reason', 'actionLabel', 'targetRoute'],
              },
            },
          },
          required: ['focusTip', 'recommendations'],
        },
      },
    })
  );

  const parsed = parseGeminiJson<{
    focusTip?: unknown;
    recommendations?: Array<Record<string, unknown>>;
  }>(response.text, 'daily recommendations');

  const recs = Array.isArray(parsed.recommendations)
    ? parsed.recommendations.map((r) => ({
        title: String(r.title || 'Review upcoming coursework'),
        reason: String(r.reason || ''),
        actionLabel: String(r.actionLabel || 'Open'),
        targetRoute: sanitizeRoute(r.targetRoute),
      }))
    : [];

  return {
    focusTip:
      typeof parsed.focusTip === 'string' && parsed.focusTip.trim()
        ? parsed.focusTip.trim()
        : 'Focus on your nearest upcoming deadline first.',
    recommendations: recs,
  };
}
