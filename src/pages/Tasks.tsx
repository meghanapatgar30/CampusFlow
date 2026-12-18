import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Edit3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { TaskFormModal } from '../components/tasks/TaskFormModal';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import {
  cn,
  formatDateShort,
  formatMinutes,
  formatRelativeDue,
  isOverdue,
} from '../lib/utils';
import type { Priority, Task, TaskStatus } from '../types';

type StatusFilter = 'All' | TaskStatus | 'Overdue';

export default function Tasks() {
  const { isLoading, tasks, subjects, toggleTaskComplete, deleteTask } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const subjectMap = useMemo(() => {
    const map = new Map<string, (typeof subjects)[number]>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const filteredTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return tasks
      .filter((task) => {
        if (statusFilter === 'Overdue') {
          if (!isOverdue(task.dueDate, task.status)) return false;
        } else if (statusFilter !== 'All' && task.status !== statusFilter) {
          return false;
        }
        if (subjectFilter !== 'all' && task.subjectId !== subjectFilter) return false;
        if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;

        if (query) {
          const subjectName = subjectMap.get(task.subjectId)?.name.toLowerCase() || '';
          const subjectCode = subjectMap.get(task.subjectId)?.code.toLowerCase() || '';
          const matches =
            task.title.toLowerCase().includes(query) ||
            task.description.toLowerCase().includes(query) ||
            subjectName.includes(query) ||
            subjectCode.includes(query);
          if (!matches) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'Completed' && b.status !== 'Completed') return 1;
        if (a.status !== 'Completed' && b.status === 'Completed') return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [tasks, searchQuery, statusFilter, subjectFilter, priorityFilter, subjectMap]);

  function openCreateModal() {
    setEditingTask(null);
    setModalOpen(true);
  }

  function openEditModal(task: Task) {
    setEditingTask(task);
    setModalOpen(true);
  }

  const STATUS_TABS: StatusFilter[] = ['All', 'Pending', 'In Progress', 'Completed', 'Overdue'];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
            Assignments & Tasks
          </h2>
          <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
            Create, filter, prioritize, and track every assignment across your semester.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Assignment
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Segmented Status Filter */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--surface-secondary)] p-1">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                    active
                      ? 'bg-[var(--surface)] text-[var(--foreground)] shadow-xs'
                      : 'text-[var(--secondary-foreground)] hover:text-[var(--foreground)]'
                  )}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          {/* Search & Dropdowns */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks or subjects..."
                aria-label="Search tasks"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] py-1.5 pl-9 pr-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              />
            </div>

            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="Filter by subject"
              className="rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none"
            >
              <option value="all">All subjects</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.code} · {sub.name}
                </option>
              ))}
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}
              aria-label="Filter by priority"
              className="rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none"
            >
              <option value="all">All priorities</option>
              <option value="High">High priority</option>
              <option value="Medium">Medium priority</option>
              <option value="Low">Low priority</option>
            </select>
          </div>
        </div>
      </div>

      {/* Task List / Table */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-6 w-6" />}
          title="No matching assignments"
          description={
            tasks.length === 0
              ? 'Add your first assignment to start tracking deadlines and generating AI study schedules.'
              : 'Try adjusting your search query or clearing your active status, subject, or priority filters.'
          }
          actionLabel={tasks.length === 0 ? 'Create First Assignment' : 'Clear Filters'}
          onAction={() => {
            if (tasks.length === 0) {
              openCreateModal();
            } else {
              setSearchQuery('');
              setStatusFilter('All');
              setSubjectFilter('all');
              setPriorityFilter('all');
            }
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--secondary-foreground)]">
                  <th className="w-10 px-4 py-3">Done</th>
                  <th className="px-4 py-3">Assignment</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Est. Time</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredTasks.map((task) => {
                  const sub = subjectMap.get(task.subjectId);
                  const overdue = isOverdue(task.dueDate, task.status);
                  const completed = task.status === 'Completed';

                  return (
                    <tr
                      key={task.id}
                      className="transition-colors hover:bg-[var(--surface-secondary)]/60"
                    >
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={completed}
                          onChange={() => toggleTaskComplete(task.id)}
                          aria-label={`Toggle completion for ${task.title}`}
                          className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary-strong)]"
                        />
                      </td>
                      <td className="max-w-md px-4 py-3.5">
                        <p
                          className={cn(
                            'font-medium text-[var(--foreground)]',
                            completed && 'line-through text-[var(--muted-foreground)]'
                          )}
                        >
                          {task.title}
                        </p>
                        {task.description && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-[var(--secondary-foreground)]">
                            {task.description}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[var(--secondary-foreground)]">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: sub?.color || '#879B79' }}
                            aria-hidden="true"
                          />
                          <span>{sub ? `${sub.code} · ${sub.name}` : 'Unassigned'}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs font-medium">
                        <span
                          className={cn(
                            task.priority === 'High' && 'text-[var(--danger)]',
                            task.priority === 'Medium' && 'text-[var(--warning)]',
                            task.priority === 'Low' && 'text-[var(--secondary-foreground)]'
                          )}
                        >
                          {task.priority}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                        <span
                          className={cn(
                            'font-medium',
                            completed && 'text-[var(--success)]',
                            !completed && overdue && 'text-[var(--danger)]',
                            !completed && !overdue && task.status === 'In Progress' && 'text-[var(--info)]',
                            !completed && !overdue && task.status === 'Pending' && 'text-[var(--secondary-foreground)]'
                          )}
                        >
                          {overdue ? 'Overdue' : task.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs tabular-nums">
                        <span
                          className={cn(
                            overdue
                              ? 'font-medium text-[var(--danger)]'
                              : 'text-[var(--secondary-foreground)]'
                          )}
                          title={formatDateShort(task.dueDate)}
                        >
                          {formatRelativeDue(task.dueDate, task.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs text-[var(--secondary-foreground)] tabular-nums">
                        {formatMinutes(task.estimatedMinutes)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            aria-label={`Edit ${task.title}`}
                            className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTask(task.id)}
                            aria-label={`Delete ${task.title}`}
                            className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <TaskFormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        editingTask={editingTask}
      />
    </div>
  );
}
