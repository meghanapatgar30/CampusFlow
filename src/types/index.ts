export type Priority = 'Low' | 'Medium' | 'High';
export type TaskStatus = 'Pending' | 'In Progress' | 'Completed';
export type CalendarEventType = 'exam' | 'study_session' | 'deadline' | 'milestone';
export type ThemeMode = 'light' | 'dark';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  university: string;
  major: string;
  currentSemester: string;
  dailyGoalHours: number;
  avatarUrl: string;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  description: string;
  color: string;
  semester: string;
  credits: number;
  instructor: string;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  priority: Priority;
  status: TaskStatus;
  dueDate: string; // YYYY-MM-DD
  estimatedMinutes: number;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  eventType: CalendarEventType;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  subjectId?: string;
  location?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityItem {
  id: string;
  action: string;
  entityType: 'task' | 'subject' | 'calendar' | 'ai_plan';
  entityTitle: string;
  timestamp: string;
}

export interface DailyScheduleBlock {
  timeSlot: string;
  subject: string;
  activity: string;
  focusGoal: string;
  durationMinutes: number;
  type: 'study' | 'break' | 'review';
}

export interface WeeklyTimetableDay {
  day: string;
  blocks: {
    time: string;
    subject: string;
    topic: string;
    durationMinutes: number;
  }[];
}

export interface SubjectAllocationItem {
  subject: string;
  hoursPerWeek: number;
  percentage: number;
  rationale: string;
}

export interface PriorityRecommendationItem {
  title: string;
  urgencyLevel: 'Critical' | 'High' | 'Moderate';
  actionPlan: string;
}

export interface UrgentAssignmentTip {
  taskTitle: string;
  dueDate: string;
  strategy: string;
}

export interface GeneratedStudyPlan {
  summary: string;
  dailySchedule: DailyScheduleBlock[];
  weeklyTimetable: WeeklyTimetableDay[];
  subjectAllocation: SubjectAllocationItem[];
  priorityRecommendations: PriorityRecommendationItem[];
  urgentAssignmentTips: UrgentAssignmentTip[];
  breakStrategy: string;
}

export type RecommendationSource = 'gemini' | 'fallback';

export interface SavedStudyPlan {
  id: string;
  title: string;
  source?: RecommendationSource;
  inputs: StudyPlannerInputs;
  plan: GeneratedStudyPlan;
  createdAt: string;
}

export interface StudyPlannerInputs {
  availableHoursPerDay: number;
  selectedSubjectIds: string[];
  difficultSubjectIds: string[];
  sessionDurationMinutes: number;
  breakDurationMinutes: number;
  focusNotes: string;
}

export interface PrioritizedTaskRecommendation {
  taskId: string;
  taskTitle: string;
  subjectName: string;
  rank: number;
  urgencyLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  recommendedStartWindow: string;
  reasoning: string;
  nextConcreteStep: string;
}

export interface AiPriorityAnalysis {
  overallStrategy: string;
  prioritizedTasks: PrioritizedTaskRecommendation[];
  generatedAt: string;
  source?: RecommendationSource;
}

export interface DailyAiRecommendation {
  title: string;
  reason: string;
  actionLabel: string;
  targetRoute: '/tasks' | '/subjects' | '/calendar' | '/ai-planner' | '/progress';
}

export interface DailyAiRecommendationsResponse {
  focusTip: string;
  recommendations: DailyAiRecommendation[];
  generatedAt: string;
  source?: RecommendationSource;
}

export type GeminiErrorCode =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'AUTH_ERROR'
  | 'NOT_CONFIGURED'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN_ERROR';

export interface AiQuotaStatus {
  available: boolean;
  code: GeminiErrorCode | 'OK';
  message: string | null;
  retryAfterSeconds: number;
  updatedAt: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export interface StorageStatus {
  mode: 'supabase' | 'demo';
  supabaseConfigured: boolean;
  supabaseError?: string | null;
  missingSupabaseVars?: string[];
  geminiConfigured: boolean;
}

export type AuthMode = 'supabase' | 'demo';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  authMode: AuthMode;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  authMode: AuthMode;
  supabaseConfigured?: boolean;
  supabaseError?: string | null;
  missingSupabaseVars?: string[];
  requiresEmailConfirmation?: boolean;
  message?: string;
  user: AuthUser | null;
  profile: UserProfile | null;
}
