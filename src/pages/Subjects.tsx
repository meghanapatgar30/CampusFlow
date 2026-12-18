import { useState } from 'react';
import { BookOpen, Edit3, Plus, Trash2 } from 'lucide-react';
import { SubjectFormModal } from '../components/subjects/SubjectFormModal';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { formatMinutes } from '../lib/utils';
import type { Subject } from '../types';

export default function Subjects() {
  const { isLoading, subjectStats, deleteSubject } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function openCreate() {
    setEditingSubject(null);
    setModalOpen(true);
  }

  function openEdit(subject: Subject) {
    setEditingSubject(subject);
    setModalOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
            Subjects & Courses
          </h2>
          <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
            Organize your enrolled courses, color codes, semester credits, and assignment completion.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Subject
        </button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-52 w-full" />
          ))}
        </div>
      ) : subjectStats.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="No subjects configured"
          description="Add your college subjects to group assignments, monitor progress, and generate tailored AI study plans."
          actionLabel="Add First Subject"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {subjectStats.map((stat) => {
            const { subject } = stat;
            const isConfirming = confirmDeleteId === subject.id;

            return (
              <div
                key={subject.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs transition-colors hover:border-[var(--primary)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--secondary-foreground)]">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subject.color }}
                          aria-hidden="true"
                        />
                        <span className="font-mono">{subject.code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{subject.semester}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{subject.credits} cr</span>
                      </div>
                      <h3 className="mt-1.5 font-display text-lg font-semibold text-[var(--foreground)]">
                        {subject.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(subject)}
                        aria-label={`Edit ${subject.name}`}
                        className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(isConfirming ? null : subject.id)}
                        aria-label={`Delete ${subject.name}`}
                        className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {subject.description && (
                    <p className="mt-2.5 line-clamp-2 text-sm text-[var(--secondary-foreground)]">
                      {subject.description}
                    </p>
                  )}

                  {subject.instructor && (
                    <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                      Instructor: {subject.instructor}
                    </p>
                  )}
                </div>

                <div className="mt-6 border-t border-[var(--border)] pt-4">
                  {isConfirming ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--danger)]">
                        Delete subject & its {stat.totalTasks} tasks?
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded px-2 py-1 text-[var(--secondary-foreground)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteSubject(subject.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-[var(--danger)] px-2.5 py-1 font-medium text-white hover:opacity-90"
                        >
                          Confirm
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--secondary-foreground)] tabular-nums">
                          {stat.completedTasks} of {stat.totalTasks} tasks ·{' '}
                          {formatMinutes(stat.totalMinutes)}
                        </span>
                        <span className="font-mono font-semibold text-[var(--foreground)] tabular-nums">
                          {stat.completionRate}%
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--primary-soft)]">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${stat.completionRate}%`,
                            backgroundColor: subject.color,
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SubjectFormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        editingSubject={editingSubject}
      />
    </div>
  );
}
