import type {
  AiPriorityAnalysis,
  DailyAiRecommendationsResponse,
  DailyScheduleBlock,
  GeneratedStudyPlan,
  PriorityRecommendationItem,
  PrioritizedTaskRecommendation,
  SubjectAllocationItem,
  UrgentAssignmentTip,
  WeeklyTimetableDay,
} from '../types';
import { formatDateShort, formatMinutes } from './utils';

function diffDays(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00`);
  const to = new Date(`${toIso}T00:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 7;
  return Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}

function formatTimeFromMinutes(minutesFromMidnight: number): string {
  const normalized = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface FallbackStudyPlanInput {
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

export function generateFallbackStudyPlan(input: FallbackStudyPlanInput): GeneratedStudyPlan {
  const {
    currentDate,
    availableHoursPerDay,
    sessionDurationMinutes,
    breakDurationMinutes,
    focusNotes,
    subjects,
    tasks,
    exams,
  } = input;

  // 1. Compute urgency & difficulty weights per selected subject
  const subjectWeights = subjects.map((sub) => {
    const subTasks = tasks.filter(
      (t) => t.subjectName.toLowerCase() === sub.name.toLowerCase()
    );
    const subExams = exams.filter(
      (e) => e.subjectName.toLowerCase() === sub.name.toLowerCase()
    );

    let weight = 1.0;
    if (sub.isDifficult) weight += 0.85;

    for (const task of subTasks) {
      const daysLeft = diffDays(currentDate, task.dueDate);
      if (task.priority === 'High') weight += 0.55;
      else if (task.priority === 'Medium') weight += 0.35;
      else weight += 0.15;

      if (daysLeft < 0) weight += 1.0;
      else if (daysLeft <= 2) weight += 0.8;
      else if (daysLeft <= 5) weight += 0.4;
    }

    for (const exam of subExams) {
      const daysLeft = diffDays(currentDate, exam.date);
      if (daysLeft >= 0 && daysLeft <= 7) weight += 1.1;
      else if (daysLeft > 7 && daysLeft <= 14) weight += 0.55;
    }

    return { subject: sub, weight, subTasks, subExams };
  });

  const totalWeight = subjectWeights.reduce((acc, s) => acc + s.weight, 0) || 1;
  const weeklyHoursTotal = Number((availableHoursPerDay * 7).toFixed(1));

  // Normalize integer percentages summing strictly to 100
  const sortedWeights = [...subjectWeights].sort((a, b) => b.weight - a.weight);
  const rawShares = sortedWeights.map((item) => (item.weight / totalWeight) * 100);
  const floorShares = rawShares.map((s) => Math.floor(s));
  let remainder = 100 - floorShares.reduce((acc, v) => acc + v, 0);
  const remainders = rawShares
    .map((s, idx) => ({ idx, frac: s - Math.floor(s) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainders.length && remainder > 0; i++) {
    floorShares[remainders[i].idx] += 1;
    remainder--;
  }

  const subjectAllocation: SubjectAllocationItem[] = sortedWeights.map((item, idx) => {
    const pct = floorShares[idx];
    const hoursPerWeek = Number(((pct / 100) * weeklyHoursTotal).toFixed(1));

    const reasons: string[] = [];
    if (item.subject.isDifficult) reasons.push('marked as difficult');
    if (item.subTasks.length > 0) reasons.push(`${item.subTasks.length} active assignment(s)`);
    if (item.subExams.length > 0) reasons.push(`${item.subExams.length} upcoming exam(s)`);
    if (reasons.length === 0) reasons.push('steady syllabus maintenance');

    return {
      subject: `${item.subject.code} · ${item.subject.name}`,
      hoursPerWeek,
      percentage: pct,
      rationale: `Allocated ${pct}% based on ${reasons.join(', ')}.`,
    };
  });

  // Sort active tasks by rule-based urgency
  const sortedTasks = [...tasks].sort((a, b) => {
    const daysA = diffDays(currentDate, a.dueDate);
    const daysB = diffDays(currentDate, b.dueDate);
    if (daysA !== daysB) return daysA - daysB;
    const prioRank: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
    return (prioRank[a.priority] ?? 1) - (prioRank[b.priority] ?? 1);
  });

  // 2. Build personalized Daily Study Schedule
  const dailySchedule: DailyScheduleBlock[] = [];
  const wantsEvening = /evening|night|afternoon|pm|after class/i.test(focusNotes || '');
  let cursorMinutes = wantsEvening ? 16 * 60 : 9 * 60;
  let remainingStudyMinutes = Math.round(availableHoursPerDay * 60);

  const rotationSubjects = subjectWeights.sort((a, b) => b.weight - a.weight);
  let blockIdx = 0;

  while (remainingStudyMinutes >= 15 && blockIdx < 16) {
    const duration =
      remainingStudyMinutes >= sessionDurationMinutes
        ? sessionDurationMinutes
        : remainingStudyMinutes;

    const assignedTask = sortedTasks[blockIdx] || null;
    const subjectItem = assignedTask
      ? rotationSubjects.find(
          (s) => s.subject.name.toLowerCase() === assignedTask.subjectName.toLowerCase()
        ) || rotationSubjects[blockIdx % rotationSubjects.length]
      : rotationSubjects[blockIdx % rotationSubjects.length];

    const isLastBlock = remainingStudyMinutes - duration < 15;
    const startStr = formatTimeFromMinutes(cursorMinutes);
    const endStr = formatTimeFromMinutes(cursorMinutes + duration);

    const activity = assignedTask
      ? `${assignedTask.status === 'In Progress' ? 'Continue' : 'Work on'}: ${assignedTask.title}`
      : isLastBlock
        ? 'Active Recall & Summary Notes'
        : `Focused Practice: ${subjectItem.subject.name}`;

    const focusGoal = assignedTask
      ? `Due ${formatDateShort(assignedTask.dueDate)} (${assignedTask.priority} priority · est. ${formatMinutes(assignedTask.estimatedMinutes)} total)`
      : subjectItem.subject.isDifficult
        ? 'Solve practice problems and summarize core concepts'
        : 'Review lecture notes and consolidate key takeaways';

    dailySchedule.push({
      timeSlot: `${startStr} – ${endStr}`,
      subject: `${subjectItem.subject.code} · ${subjectItem.subject.name}`,
      activity,
      focusGoal,
      durationMinutes: duration,
      type: isLastBlock ? 'review' : 'study',
    });

    cursorMinutes += duration;
    remainingStudyMinutes -= duration;
    blockIdx++;

    if (remainingStudyMinutes >= 15 && breakDurationMinutes > 0) {
      const bStart = formatTimeFromMinutes(cursorMinutes);
      const bEnd = formatTimeFromMinutes(cursorMinutes + breakDurationMinutes);
      dailySchedule.push({
        timeSlot: `${bStart} – ${bEnd}`,
        subject: 'Recovery Break',
        activity: 'Step away from screen, hydrate & stretch',
        focusGoal: 'Reset focus before the next study block',
        durationMinutes: breakDurationMinutes,
        type: 'break',
      });
      cursorMinutes += breakDurationMinutes;
    }
  }

  // 3. Build 7-day Weekly Study Timetable
  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const baseStart = wantsEvening ? 16 * 60 : 9 * 60;
  const blocksPerDay = Math.max(1, Math.min(4, Math.floor((availableHoursPerDay * 60) / sessionDurationMinutes)));

  const weeklyTimetable: WeeklyTimetableDay[] = WEEKDAYS.map((day, dayIdx) => {
    const blocks: WeeklyTimetableDay['blocks'] = [];
    let dayCursor = baseStart;

    for (let b = 0; b < blocksPerDay; b++) {
      const subEntry = rotationSubjects[(dayIdx + b) % rotationSubjects.length];
      const matchingTask = sortedTasks.find(
        (t) =>
          t.subjectName.toLowerCase() === subEntry.subject.name.toLowerCase() &&
          diffDays(currentDate, t.dueDate) >= dayIdx - 1
      );
      const matchingExam = exams.find(
        (e) => e.subjectName.toLowerCase() === subEntry.subject.name.toLowerCase()
      );

      let topic = 'Core syllabus practice & problem sets';
      if (dayIdx >= 5 && b === blocksPerDay - 1) {
        topic = 'Weekly active recall & flashcard review';
      } else if (matchingTask) {
        topic = `${matchingTask.title} (Due ${formatDateShort(matchingTask.dueDate)})`;
      } else if (matchingExam) {
        topic = `Exam Prep: ${matchingExam.title} (${formatDateShort(matchingExam.date)})`;
      }

      blocks.push({
        time: formatTimeFromMinutes(dayCursor),
        subject: `${subEntry.subject.code} · ${subEntry.subject.name}`,
        topic,
        durationMinutes: sessionDurationMinutes,
      });

      dayCursor += sessionDurationMinutes + breakDurationMinutes;
    }

    return { day, blocks };
  });

  // 4. Priority Recommendations & Urgent Assignment Tips
  const priorityRecommendations: PriorityRecommendationItem[] = [];
  sortedTasks.slice(0, 4).forEach((t) => {
    const daysLeft = diffDays(currentDate, t.dueDate);
    const urgencyLevel: PriorityRecommendationItem['urgencyLevel'] =
      daysLeft <= 1 || (daysLeft <= 2 && t.priority === 'High')
        ? 'Critical'
        : daysLeft <= 4 || t.priority === 'High'
          ? 'High'
          : 'Moderate';

    const sessionsNeeded = Math.max(1, Math.ceil(t.estimatedMinutes / sessionDurationMinutes));
    priorityRecommendations.push({
      title: `${t.title} (${t.subjectName})`,
      urgencyLevel,
      actionPlan:
        daysLeft < 0
          ? `Overdue by ${Math.abs(daysLeft)} day(s). Complete across ${sessionsNeeded} focused ${sessionDurationMinutes}-minute block(s) immediately.`
          : `Due ${formatDateShort(t.dueDate)}. Schedule ${sessionsNeeded} study block(s) (${formatMinutes(t.estimatedMinutes)}) ahead of the deadline.`,
    });
  });

  if (priorityRecommendations.length === 0) {
    priorityRecommendations.push({
      title: 'Proactive Course Review',
      urgencyLevel: 'Moderate',
      actionPlan: 'No urgent tasks pending—dedicate blocks to difficult subjects and upcoming exams.',
    });
  }

  const urgentAssignmentTips: UrgentAssignmentTip[] = sortedTasks.slice(0, 4).map((t) => {
    const daysLeft = diffDays(currentDate, t.dueDate);
    const sessions = Math.max(1, Math.ceil(t.estimatedMinutes / sessionDurationMinutes));
    return {
      taskTitle: t.title,
      dueDate: t.dueDate,
      strategy:
        daysLeft <= 1
          ? `Tackle this first today in ${sessions} consecutive ${sessionDurationMinutes}-minute block(s) to clear immediate deadline risk.`
          : `Split the ${formatMinutes(t.estimatedMinutes)} workload into ${sessions} ${sessionDurationMinutes}-minute session(s) before ${formatDateShort(t.dueDate)}.`,
    };
  });

  const difficultNames = subjects.filter((s) => s.isDifficult).map((s) => s.code);
  const summaryParts = [
    `Rule-based ${availableHoursPerDay}h/day schedule organized into ${sessionDurationMinutes}-minute focus blocks with ${breakDurationMinutes}-minute recovery breaks`,
    tasks.length > 0 ? `prioritizing ${tasks.length} active assignment(s)` : 'focused on syllabus review',
    difficultNames.length > 0 ? `with extra weight on ${difficultNames.join(', ')}` : '',
  ].filter(Boolean);

  return {
    summary: `${summaryParts.join(', ')}.`,
    dailySchedule,
    weeklyTimetable,
    subjectAllocation,
    priorityRecommendations,
    urgentAssignmentTips,
    breakStrategy: `Take a ${breakDurationMinutes}-minute screen-free break after every ${sessionDurationMinutes}-minute block to hydrate, stretch, and preserve recall accuracy.`,
  };
}

export interface FallbackPriorityInput {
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

export function generateFallbackPrioritization(input: FallbackPriorityInput): AiPriorityAnalysis {
  const { currentDate, tasks } = input;

  const scored = tasks.map((task) => {
    const daysLeft = diffDays(currentDate, task.dueDate);

    // Deadline urgency score
    let deadlineScore = 20;
    if (daysLeft < 0) deadlineScore = 100 + Math.min(40, Math.abs(daysLeft) * 10);
    else if (daysLeft === 0) deadlineScore = 90;
    else if (daysLeft === 1) deadlineScore = 75;
    else if (daysLeft <= 3) deadlineScore = 55;
    else if (daysLeft <= 7) deadlineScore = 35;
    else deadlineScore = Math.max(10, 30 - daysLeft);

    // Importance / priority score
    const priorityScore = task.priority === 'High' ? 30 : task.priority === 'Medium' ? 15 : 5;

    // Momentum & workload lead-time score
    const statusScore = task.status === 'In Progress' ? 10 : 0;
    const workloadScore = task.estimatedMinutes >= 120 ? 12 : task.estimatedMinutes >= 60 ? 6 : 0;

    const totalScore = deadlineScore + priorityScore + statusScore + workloadScore;

    const urgencyLevel: PrioritizedTaskRecommendation['urgencyLevel'] =
      daysLeft < 0 || (daysLeft <= 1 && task.priority === 'High')
        ? 'Critical'
        : daysLeft <= 2 || task.priority === 'High'
          ? 'High'
          : daysLeft <= 5 || task.priority === 'Medium'
            ? 'Medium'
            : 'Low';

    const recommendedStartWindow =
      daysLeft < 0
        ? 'Immediately today (Overdue)'
        : daysLeft === 0
          ? 'Today — next available block'
          : daysLeft === 1
            ? 'Today / Early tomorrow morning'
            : daysLeft <= 3
              ? `Within the next 24–48 hours (due ${formatDateShort(task.dueDate)})`
              : `Schedule before ${formatDateShort(task.dueDate)}`;

    const deadlineNote =
      daysLeft < 0
        ? `already ${Math.abs(daysLeft)} day(s) overdue`
        : daysLeft === 0
          ? 'due today'
          : daysLeft === 1
            ? 'due tomorrow'
            : `due in ${daysLeft} days (${formatDateShort(task.dueDate)})`;

    const reasoning = `Ranked based on ${task.priority} priority, ${deadlineNote}, ${task.status} status, and ~${formatMinutes(task.estimatedMinutes)} estimated effort.`;

    const nextConcreteStep =
      task.status === 'In Progress'
        ? `Resume your in-progress draft for "${task.title}" and complete the next milestone section.`
        : `Open the requirements for "${task.title}" and dedicate an uninterrupted ${Math.min(60, task.estimatedMinutes)}-minute block to start.`;

    return {
      task,
      totalScore,
      daysLeft,
      urgencyLevel,
      recommendedStartWindow,
      reasoning,
      nextConcreteStep,
    };
  });

  scored.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    return b.task.estimatedMinutes - a.task.estimatedMinutes;
  });

  const prioritizedTasks: PrioritizedTaskRecommendation[] = scored.map((entry, idx) => ({
    taskId: entry.task.id,
    taskTitle: entry.task.title,
    subjectName: entry.task.subjectName,
    rank: idx + 1,
    urgencyLevel: entry.urgencyLevel,
    recommendedStartWindow: entry.recommendedStartWindow,
    reasoning: entry.reasoning,
    nextConcreteStep: entry.nextConcreteStep,
  }));

  const overdueCount = scored.filter((s) => s.daysLeft < 0).length;
  const criticalCount = scored.filter((s) => s.urgencyLevel === 'Critical').length;

  const overallStrategy =
    overdueCount > 0
      ? `Rule-based priority order places ${overdueCount} overdue assignment(s) first to stop late penalties, followed by nearest High-priority deadlines and longer in-progress tasks.`
      : criticalCount > 0
        ? `Rule-based priority order targets ${criticalCount} urgent deadline(s) due within 24 hours first, then balances High-priority and heavy coursework by due date.`
        : `All ${scored.length} active assignments are ordered by due date proximity, priority level, in-progress momentum, and estimated completion time.`;

  return {
    overallStrategy,
    prioritizedTasks,
    generatedAt: new Date().toISOString(),
    source: 'fallback',
  };
}

export function generateFallbackDailyRecommendations(payload: {
  currentDate: string;
  stats: { total: number; completed: number; pending: number; overdue: number };
  upcomingTasks: Array<{
    title: string;
    subjectName: string;
    priority: string;
    dueDate: string;
    estimatedMinutes: number;
  }>;
  upcomingExams: Array<{ title: string; date: string }>;
}): DailyAiRecommendationsResponse {
  const { stats, upcomingTasks, upcomingExams } = payload;

  const focusTip =
    stats.overdue > 0
      ? `Clear your ${stats.overdue} overdue assignment(s) first today before starting lower-urgency work.`
      : upcomingTasks.length > 0
        ? `Start with "${upcomingTasks[0].title}" (${upcomingTasks[0].subjectName}) due ${formatDateShort(upcomingTasks[0].dueDate)}.`
        : 'All assignments are up to date—use today for proactive exam review.';

  const recommendations: DailyAiRecommendationsResponse['recommendations'] = [];

  if (upcomingTasks[0]) {
    const first = upcomingTasks[0];
    recommendations.push({
      title: `Prioritize ${first.title}`,
      reason: `${first.priority} priority in ${first.subjectName} · due ${formatDateShort(first.dueDate)} (~${formatMinutes(first.estimatedMinutes)}).`,
      actionLabel: 'Open Tasks',
      targetRoute: '/tasks',
    });
  }

  if (upcomingExams[0]) {
    const exam = upcomingExams[0];
    recommendations.push({
      title: `Prepare for ${exam.title}`,
      reason: `Scheduled on ${formatDateShort(exam.date)}. Review syllabus modules in timed study blocks.`,
      actionLabel: 'View Calendar',
      targetRoute: '/calendar',
    });
  }

  recommendations.push({
    title: 'Generate a Rule-Based Study Schedule',
    reason: `Organize your ${stats.pending} pending assignment(s) into balanced daily blocks.`,
    actionLabel: 'Open Study Planner',
    targetRoute: '/ai-planner',
  });

  if (recommendations.length < 3) {
    recommendations.push({
      title: 'Review Weekly Completion Metrics',
      reason: `${stats.completed} of ${stats.total} assignments completed so far.`,
      actionLabel: 'View Progress',
      targetRoute: '/progress',
    });
  }

  return {
    focusTip,
    recommendations: recommendations.slice(0, 3),
    generatedAt: new Date().toISOString(),
    source: 'fallback',
  };
}
