import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { getTodayIso } from '../../lib/utils';
import type { Priority, Task, TaskStatus } from '../../types';
import { Modal } from '../ui/Modal';

interface TaskFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTask?: Task | null;
  defaultDueDate?: string;
}

interface FormErrors {
  title?: string;
  subjectId?: string;
  dueDate?: string;
  estimatedMinutes?: string;
}

export function TaskFormModal({
  isOpen,
  onClose,
  editingTask,
  defaultDueDate,
}: TaskFormModalProps) {
  const { subjects, addTask, updateTask, addToast } = useApp();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [priority, setPriority] = useState<Priority>('Medium');
  const [status, setStatus] = useState<TaskStatus>('Pending');
  const [dueDate, setDueDate] = useState(getTodayIso());
  const [estimatedMinutes, setEstimatedMinutes] = useState('60');
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description);
      setSubjectId(editingTask.subjectId);
      setPriority(editingTask.priority);
      setStatus(editingTask.status);
      setDueDate(editingTask.dueDate);
      setEstimatedMinutes(String(editingTask.estimatedMinutes));
    } else {
      setTitle('');
      setDescription('');
      setSubjectId(subjects[0]?.id || '');
      setPriority('Medium');
      setStatus('Pending');
      setDueDate(defaultDueDate || getTodayIso());
      setEstimatedMinutes('60');
    }
  }, [isOpen, editingTask, defaultDueDate, subjects]);

  function validate(): boolean {
    const nextErrors: FormErrors = {};
    if (!title.trim() || title.trim().length < 3) {
      nextErrors.title = 'Enter a task title of at least 3 characters.';
    }
    if (!subjectId) {
      nextErrors.subjectId = 'Select a subject for this assignment.';
    }
    if (!dueDate) {
      nextErrors.dueDate = 'Choose a valid due date.';
    }
    const mins = Number(estimatedMinutes);
    if (!Number.isFinite(mins) || mins < 5 || mins > 1440) {
      nextErrors.estimatedMinutes = 'Estimated time must be between 5 and 1440 minutes.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        subjectId,
        priority,
        status,
        dueDate,
        estimatedMinutes: Number(estimatedMinutes),
      };

      if (editingTask) {
        await updateTask(editingTask.id, payload);
      } else {
        await addTask(payload);
      }
      onClose();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not save assignment',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingTask ? 'Edit Assignment' : 'New Assignment'}
      subtitle={
        editingTask
          ? 'Update task details, deadline, or completion status.'
          : 'Add an assignment, lab report, or study milestone to your schedule.'
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="task-title"
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Task title
          </label>
          <input
            id="task-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Implement B+ Tree Insertion Lab"
            className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
          />
          {errors.title && (
            <p className="mt-1 text-xs text-[var(--danger)]">{errors.title}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="task-description"
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Description & deliverables
          </label>
          <textarea
            id="task-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Outline requirements, chapters covered, or submission format..."
            className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="task-subject"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Subject
            </label>
            <select
              id="task-subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            >
              {subjects.length === 0 ? (
                <option value="">No subjects available</option>
              ) : (
                subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} — {sub.name}
                  </option>
                ))
              )}
            </select>
            {errors.subjectId && (
              <p className="mt-1 text-xs text-[var(--danger)]">{errors.subjectId}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="task-due-date"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Due date
            </label>
            <input
              id="task-due-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            {errors.dueDate && (
              <p className="mt-1 text-xs text-[var(--danger)]">{errors.dueDate}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="task-priority"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Priority
            </label>
            <select
              id="task-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="task-status"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Status
            </label>
            <select
              id="task-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            >
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="task-est"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Est. time (min)
            </label>
            <input
              id="task-est"
              type="number"
              min={5}
              max={1440}
              step={5}
              value={estimatedMinutes}
              onChange={(e) => setEstimatedMinutes(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            {errors.estimatedMinutes && (
              <p className="mt-1 text-xs text-[var(--danger)]">
                {errors.estimatedMinutes}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)] whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || subjects.length === 0}
            className="rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting ? 'Saving...' : editingTask ? 'Save Changes' : 'Create Assignment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
