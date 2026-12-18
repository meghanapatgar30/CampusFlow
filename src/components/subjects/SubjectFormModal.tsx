import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SUBJECT_COLORS } from '../../lib/demoData';
import type { Subject } from '../../types';
import { Modal } from '../ui/Modal';

interface SubjectFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingSubject?: Subject | null;
}

interface FormErrors {
  name?: string;
  code?: string;
  semester?: string;
}

export function SubjectFormModal({ isOpen, onClose, editingSubject }: SubjectFormModalProps) {
  const { addSubject, updateSubject, addToast } = useApp();

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(SUBJECT_COLORS[0].hex);
  const [semester, setSemester] = useState('Fall Semester');
  const [credits, setCredits] = useState('3');
  const [instructor, setInstructor] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editingSubject) {
      setName(editingSubject.name);
      setCode(editingSubject.code);
      setDescription(editingSubject.description);
      setColor(editingSubject.color);
      setSemester(editingSubject.semester);
      setCredits(String(editingSubject.credits || 3));
      setInstructor(editingSubject.instructor || '');
    } else {
      setName('');
      setCode('');
      setDescription('');
      setColor(SUBJECT_COLORS[0].hex);
      setSemester('Fall Semester');
      setCredits('3');
      setInstructor('');
    }
  }, [isOpen, editingSubject]);

  function validate(): boolean {
    const next: FormErrors = {};
    if (!name.trim() || name.trim().length < 2) {
      next.name = 'Subject name must be at least 2 characters.';
    }
    if (!code.trim() || code.trim().length < 2) {
      next.code = 'Course code is required (e.g., CS301).';
    }
    if (!semester.trim()) {
      next.semester = 'Semester information is required.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        description: description.trim(),
        color,
        semester: semester.trim(),
        credits: Math.max(1, Math.min(8, Number(credits) || 3)),
        instructor: instructor.trim(),
      };
      if (editingSubject) {
        await updateSubject(editingSubject.id, payload);
      } else {
        await addSubject(payload);
      }
      onClose();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not save subject',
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
      title={editingSubject ? 'Edit Subject' : 'Add New Subject'}
      subtitle="Organize your semester courses with dedicated color coding and tracking."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="subject-name"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Subject name
            </label>
            <input
              id="subject-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Computer Networks"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-[var(--danger)]">{errors.name}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="subject-code"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Course code
            </label>
            <input
              id="subject-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="CS315"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm uppercase text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            {errors.code && (
              <p className="mt-1 text-xs text-[var(--danger)]">{errors.code}</p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="subject-desc"
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Course description
          </label>
          <textarea
            id="subject-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Key syllabus modules, lab expectations, or exam format..."
            className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="subject-semester"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Semester
            </label>
            <input
              id="subject-semester"
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="Fall Semester"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            {errors.semester && (
              <p className="mt-1 text-xs text-[var(--danger)]">{errors.semester}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="subject-credits"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Credits
            </label>
            <input
              id="subject-credits"
              type="number"
              min={1}
              max={8}
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
          </div>

          <div>
            <label
              htmlFor="subject-instructor"
              className="block text-sm font-medium text-[var(--foreground)]"
            >
              Instructor
            </label>
            <input
              id="subject-instructor"
              type="text"
              value={instructor}
              onChange={(e) => setInstructor(e.target.value)}
              placeholder="Dr. A. Mehta"
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            />
          </div>
        </div>

        <div>
          <span className="block text-sm font-medium text-[var(--foreground)]">
            Subject color
          </span>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            {SUBJECT_COLORS.map((swatch) => {
              const selected = color === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setColor(swatch.hex)}
                  aria-label={`Select ${swatch.name} color`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-black/15 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  style={{ backgroundColor: swatch.hex }}
                >
                  {selected && <Check className="h-4 w-4 text-white" />}
                </button>
              );
            })}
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
            disabled={submitting}
            className="rounded-lg bg-[var(--primary-strong)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting ? 'Saving...' : editingSubject ? 'Save Changes' : 'Add Subject'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
