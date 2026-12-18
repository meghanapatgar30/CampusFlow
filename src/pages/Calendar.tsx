import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Trash2,
} from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { useApp } from '../context/AppContext';
import { cn, formatDateShort, getTodayIso } from '../lib/utils';
import type { CalendarEventType } from '../types';

interface UnifiedCalendarItem {
  id: string;
  kind: 'task' | 'event';
  title: string;
  description: string;
  date: string;
  typeLabel: string;
  color: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  subjectName?: string;
  completed?: boolean;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Calendar() {
  const {
    subjects,
    tasks,
    calendarEvents,
    addCalendarEvent,
    deleteCalendarEvent,
    toggleTaskComplete,
    addToast,
  } = useApp();

  const todayIso = getTodayIso();
  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtType, setEvtType] = useState<CalendarEventType>('exam');
  const [evtDate, setEvtDate] = useState(todayIso);
  const [evtStart, setEvtStart] = useState('09:30');
  const [evtEnd, setEvtEnd] = useState('11:00');
  const [evtSubjectId, setEvtSubjectId] = useState(subjects[0]?.id || '');
  const [evtLocation, setEvtLocation] = useState('');
  const [evtError, setEvtError] = useState('');

  const subjectMap = useMemo(() => {
    const map = new Map<string, (typeof subjects)[number]>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();

    const pushItem = (item: UnifiedCalendarItem) => {
      const existing = map.get(item.date) || [];
      existing.push(item);
      map.set(item.date, existing);
    };

    tasks.forEach((task) => {
      const sub = subjectMap.get(task.subjectId);
      pushItem({
        id: task.id,
        kind: 'task',
        title: task.title,
        description: task.description,
        date: task.dueDate,
        typeLabel: 'Assignment Deadline',
        color: sub?.color || '#879B79',
        subjectName: sub ? `${sub.code} · ${sub.name}` : undefined,
        completed: task.status === 'Completed',
      });
    });

    calendarEvents.forEach((evt) => {
      const sub = evt.subjectId ? subjectMap.get(evt.subjectId) : undefined;
      const typeLabels: Record<CalendarEventType, string> = {
        exam: 'Examination',
        study_session: 'Study Session',
        deadline: 'Deadline',
        milestone: 'Milestone',
      };
      const fallbackColors: Record<CalendarEventType, string> = {
        exam: '#B9635E',
        study_session: '#53674F',
        deadline: '#C18B4B',
        milestone: '#668A88',
      };
      pushItem({
        id: evt.id,
        kind: 'event',
        title: evt.title,
        description: evt.description,
        date: evt.date,
        typeLabel: typeLabels[evt.eventType] || 'Event',
        color: sub?.color || fallbackColors[evt.eventType] || '#879B79',
        startTime: evt.startTime,
        endTime: evt.endTime,
        location: evt.location,
        subjectName: sub ? `${sub.code} · ${sub.name}` : undefined,
      });
    });

    return map;
  }, [tasks, calendarEvents, subjectMap]);

  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d.getDate(), inMonth: false });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({ iso, dayNum: day, inMonth: true });
    }

    const totalCells = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (cells.length < totalCells) {
      const d = new Date(year, month + 1, nextDay++);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d.getDate(), inMonth: false });
    }

    return cells;
  }, [viewDate]);

  const selectedDayItems = itemsByDate.get(selectedDate) || [];

  const upcomingEvents = useMemo(() => {
    const all: UnifiedCalendarItem[] = [];
    itemsByDate.forEach((list, date) => {
      if (date >= todayIso) {
        all.push(...list);
      }
    });
    return all.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  }, [itemsByDate, todayIso]);

  function openAddEventModal(dateOverride?: string) {
    setEvtTitle('');
    setEvtDesc('');
    setEvtType('exam');
    setEvtDate(dateOverride || selectedDate);
    setEvtStart('10:00');
    setEvtEnd('11:30');
    setEvtSubjectId(subjects[0]?.id || '');
    setEvtLocation('');
    setEvtError('');
    setEventModalOpen(true);
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!evtTitle.trim() || !evtDate) {
      setEvtError('Event title and date are required.');
      return;
    }
    try {
      await addCalendarEvent({
        title: evtTitle.trim(),
        description: evtDesc.trim(),
        eventType: evtType,
        date: evtDate,
        startTime: evtStart,
        endTime: evtEnd,
        subjectId: evtSubjectId || undefined,
        location: evtLocation.trim() || undefined,
      });
      setSelectedDate(evtDate);
      setEventModalOpen(false);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not add calendar event',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const monthLabel = viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
            Academic Calendar
          </h2>
          <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
            Track assignment deadlines, examination dates, and study sessions in one view.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openAddEventModal()}
          className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Exam / Event
        </button>
      </div>

      {/* Main Split: Calendar Grid + Day Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Calendar Month Grid */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs xl:col-span-2">
          <div className="flex items-center justify-between pb-4">
            <h3 className="font-display text-lg font-semibold text-[var(--foreground)]">
              {monthLabel}
            </h3>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewDate(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDate(todayIso);
                }}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setViewDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                }
                aria-label="Previous month"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                }
                aria-label="Next month"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-t border-[var(--border)] bg-[var(--surface-secondary)] text-center text-xs font-medium text-[var(--secondary-foreground)]">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-2.5">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border)] border-b border-l border-r border-[var(--border)]">
            {calendarDays.map((cell) => {
              const items = itemsByDate.get(cell.iso) || [];
              const isSelected = selectedDate === cell.iso;
              const isToday = cell.iso === todayIso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso)}
                  className={cn(
                    'flex min-h-[88px] flex-col items-start justify-start p-2 text-left transition-colors hover:bg-[var(--surface-secondary)]/65',
                    !cell.inMonth &&
                      'bg-[var(--surface-secondary)]/50 text-[var(--muted-foreground)]',
                    isSelected && 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--primary)]'
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-medium tabular-nums',
                      isToday
                        ? 'bg-[var(--primary-strong)] text-[var(--primary-foreground)]'
                        : cell.inMonth
                          ? 'text-[var(--foreground)]'
                          : 'text-[var(--muted-foreground)]'
                    )}
                  >
                    {cell.dayNum}
                  </span>

                  <div className="mt-1.5 w-full space-y-1">
                    {items.slice(0, 2).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-1 truncate text-[11px] font-medium text-[var(--foreground)]"
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                          aria-hidden="true"
                        />
                        <span className={cn('truncate', item.completed && 'line-through opacity-60')}>
                          {item.title}
                        </span>
                      </div>
                    ))}
                    {items.length > 2 && (
                      <p className="text-[10px] font-medium text-[var(--primary-strong)] tabular-nums">
                        +{items.length - 2} more
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel: Selected Day + Upcoming Events */}
        <div className="space-y-6">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <p className="font-mono text-xs text-[var(--muted-foreground)] tabular-nums">
                  Selected Date
                </p>
                <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
                  {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'long',
                    day: 'numeric',
                  })}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openAddEventModal(selectedDate)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
              >
                + Add here
              </button>
            </div>

            {selectedDayItems.length === 0 ? (
              <div className="py-8 text-center">
                <CalendarIcon className="mx-auto h-8 w-8 text-[var(--muted-foreground)]/60" />
                <p className="mt-2 text-sm text-[var(--secondary-foreground)]">
                  No deadlines or exams scheduled for this day.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border)]">
                {selectedDayItems.map((item) => (
                  <li key={item.id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs text-[var(--secondary-foreground)]">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{item.typeLabel}</span>
                          {item.subjectName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.subjectName}</span>
                            </>
                          )}
                        </div>
                        <p
                          className={cn(
                            'mt-1 text-sm font-medium text-[var(--foreground)]',
                            item.completed && 'line-through text-[var(--muted-foreground)]'
                          )}
                        >
                          {item.title}
                        </p>
                        {item.description && (
                          <p className="mt-1 text-xs text-[var(--secondary-foreground)]">
                            {item.description}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[var(--muted-foreground)]">
                          {item.startTime && (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Clock className="h-3 w-3" />
                              {item.startTime}–{item.endTime}
                            </span>
                          )}
                          {item.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {item.location}
                            </span>
                          )}
                        </div>
                      </div>

                      {item.kind === 'task' ? (
                        <input
                          type="checkbox"
                          checked={Boolean(item.completed)}
                          onChange={() => toggleTaskComplete(item.id)}
                          aria-label={`Toggle ${item.title}`}
                          className="mt-1 h-4 w-4 rounded border-[var(--border)] accent-[var(--primary-strong)]"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => deleteCalendarEvent(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="rounded-lg p-1 text-[var(--muted-foreground)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Upcoming Events Summary */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
            <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
              Upcoming Schedule
            </h3>
            {upcomingEvents.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--secondary-foreground)]">
                No upcoming items scheduled.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {upcomingEvents.map((evt) => (
                  <li key={`${evt.kind}_${evt.id}`} className="py-2.5 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => setSelectedDate(evt.date)}
                      className="flex w-full items-center justify-between gap-3 text-left transition-opacity hover:opacity-80"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--foreground)]">
                          {evt.title}
                        </p>
                        <p className="text-xs text-[var(--secondary-foreground)]">
                          {evt.typeLabel}
                        </p>
                      </div>
                      <span className="font-mono text-xs text-[var(--muted-foreground)] tabular-nums shrink-0">
                        {formatDateShort(evt.date)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Add Calendar Event Modal */}
      <Modal
        isOpen={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title="Schedule Exam or Study Session"
        subtitle="Add exams, lab vivas, study blocks, or academic milestones."
      >
        <form onSubmit={handleCreateEvent} className="space-y-4">
          <div>
            <label
              htmlFor="evt-title"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Event title
            </label>
            <input
              id="evt-title"
              type="text"
              value={evtTitle}
              onChange={(e) => setEvtTitle(e.target.value)}
              placeholder="e.g., Operating Systems Midterm Exam"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="evt-type"
                className="block text-sm font-medium text-[var(--foreground)]"
              >
                Event type
              </label>
              <select
                id="evt-type"
                value={evtType}
                onChange={(e) => setEvtType(e.target.value as CalendarEventType)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none"
              >
                <option value="exam">Examination</option>
                <option value="study_session">Study Session</option>
                <option value="milestone">Project Milestone</option>
                <option value="deadline">Other Deadline</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="evt-subject"
                className="block text-sm font-medium text-[var(--foreground)]"
              >
                Subject (optional)
              </label>
              <select
                id="evt-subject"
                value={evtSubjectId}
                onChange={(e) => setEvtSubjectId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none"
              >
                <option value="">General</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} · {sub.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="evt-date"
                className="block text-sm font-medium text-[var(--foreground)]"
              >
                Date
              </label>
              <input
                id="evt-date"
                type="date"
                value={evtDate}
                onChange={(e) => setEvtDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="evt-start"
                className="block text-sm font-medium text-[var(--foreground)]"
              >
                Start time
              </label>
              <input
                id="evt-start"
                type="time"
                value={evtStart}
                onChange={(e) => setEvtStart(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="evt-end"
                className="block text-sm font-medium text-[var(--foreground)]"
              >
                End time
              </label>
              <input
                id="evt-end"
                type="time"
                value={evtEnd}
                onChange={(e) => setEvtEnd(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="evt-location"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Location
            </label>
            <input
              id="evt-location"
              type="text"
              value={evtLocation}
              onChange={(e) => setEvtLocation(e.target.value)}
              placeholder="e.g., Engineering Hall 204"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="evt-desc"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Notes
            </label>
            <textarea
              id="evt-desc"
              rows={2}
              value={evtDesc}
              onChange={(e) => setEvtDesc(e.target.value)}
              placeholder="Syllabus topics, room instructions, or study goals..."
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          {evtError && <p className="text-xs text-[var(--danger)]">{evtError}</p>}

          <div className="flex justify-end gap-3 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
            >
              Save Event
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
