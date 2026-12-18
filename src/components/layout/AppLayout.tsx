import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/utils';
import { TaskFormModal } from '../tasks/TaskFormModal';
import { ToastContainer } from '../ui/ToastContainer';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/subjects', label: 'Subjects', icon: BookOpen },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/ai-planner', label: 'AI Study Planner', icon: Sparkles },
  { to: '/priority', label: 'Priority Assistant', icon: ListOrdered },
  { to: '/progress', label: 'Analytics', icon: BarChart3 },
  { to: '/profile', label: 'Profile', icon: User },
];

const ROUTE_META: Record<string, { title: string; context: string }> = {
  '/dashboard': { title: 'Dashboard', context: 'Daily overview & priorities' },
  '/tasks': { title: 'Tasks', context: 'Assignments & deadlines' },
  '/subjects': { title: 'Subjects', context: 'Enrolled courses & progress' },
  '/calendar': { title: 'Calendar', context: 'Exams & study sessions' },
  '/ai-planner': { title: 'AI Study Planner', context: 'Personalized study schedules' },
  '/priority': { title: 'Priority Assistant', context: 'Urgency & workload ranking' },
  '/progress': { title: 'Analytics', context: 'Completion & time insights' },
  '/profile': { title: 'Profile', context: 'Account & study preferences' },
};

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme, profile, authMode, authUser, signOut, resetDemoData } = useApp();
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);

  const meta = ROUTE_META[location.pathname] || {
    title: 'Dashboard',
    context: 'Academic workspace',
  };

  const displayName = profile.fullName || authUser?.fullName || 'Student';
  const displayEmail = profile.email || authUser?.email || '';

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'S';

  async function handleSignOut() {
    await signOut();
    navigate('/signin', { replace: true });
  }

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)] transition-colors duration-200">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#19271F]/45 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[var(--border)] bg-[var(--surface-secondary)] transition-all duration-200',
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-64',
          mobileMenuOpen ? 'w-64 translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Brand Row */}
        <div className="flex h-16 items-center justify-between border-b border-[var(--border)] px-4">
          <NavLink
            to="/dashboard"
            onClick={() => setMobileMenuOpen(false)}
            className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-strong)] text-[var(--primary-foreground)]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <span className="font-display text-lg font-semibold tracking-tight text-[var(--foreground)]">
                CampusFlow
              </span>
            )}
          </NavLink>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-lg p-1.5 text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] lg:inline-flex"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-[var(--secondary-foreground)] hover:bg-[var(--primary-soft)] lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                title={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]',
                    isActive
                      ? 'bg-[var(--primary-light)] text-[var(--foreground)] dark:bg-[var(--primary-soft)] dark:text-[var(--primary-light)]'
                      : 'text-[var(--secondary-foreground)] hover:bg-[var(--primary-soft)]/70 hover:text-[var(--foreground)]',
                    sidebarCollapsed && 'lg:justify-center lg:px-2'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        isActive
                          ? 'text-[var(--primary-strong)] dark:text-[var(--primary)]'
                          : 'text-[var(--primary)]'
                      )}
                    />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom Theme Toggle, Mode, Profile & Sign Out */}
        <div className="space-y-2.5 border-t border-[var(--border)] p-3">
          {/* Visible Sidebar Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]',
              sidebarCollapsed && 'lg:justify-center lg:px-2'
            )}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 shrink-0 text-[var(--primary)]" />
            ) : (
              <Moon className="h-4 w-4 shrink-0 text-[var(--primary-strong)]" />
            )}
            {!sidebarCollapsed && (
              <span className="truncate">
                {theme === 'dark' ? 'Light Ivory Mode' : 'Dark Forest Mode'}
              </span>
            )}
          </button>

          {!sidebarCollapsed && (
            <div className="flex items-center justify-between gap-2 px-1 text-xs text-[var(--muted-foreground)]">
              <span className="truncate">
                {authMode === 'supabase' ? 'Supabase Connected' : 'Demo Mode · Local'}
              </span>
              {authMode === 'demo' && authUser?.id === 'student_demo_01' && (
                <button
                  type="button"
                  onClick={resetDemoData}
                  title="Restore initial sample semester data"
                  className="inline-flex items-center gap-1 font-medium text-[var(--primary-strong)] hover:underline dark:text-[var(--primary)] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>
          )}

          <div
            className={cn(
              'flex items-center gap-2 rounded-lg p-1',
              sidebarCollapsed ? 'lg:flex-col lg:justify-center' : 'justify-between'
            )}
          >
            <NavLink
              to="/profile"
              onClick={() => setMobileMenuOpen(false)}
              title={`${displayName} · Profile`}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition-colors hover:bg-[var(--primary-soft)]/70"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-strong)] text-xs font-semibold text-[var(--primary-foreground)]">
                {initials}
              </div>

              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--foreground)]">
                    {displayName}
                  </p>
                  <p className="truncate text-xs text-[var(--muted-foreground)]">
                    {displayEmail}
                  </p>
                </div>
              )}
            </NavLink>

            <button
              type="button"
              onClick={handleSignOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--danger)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={cn(
          'flex min-h-screen flex-col transition-all duration-200',
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        )}
      >
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-[var(--secondary-foreground)] hover:bg-[var(--primary-soft)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="truncate font-display text-base font-semibold text-[var(--foreground)] sm:text-lg">
                {meta.title}
              </h1>
              <span className="hidden text-xs text-[var(--muted-foreground)] md:inline truncate">
                · {meta.context}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--secondary-foreground)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <NavLink
              to="/profile"
              aria-label={`Profile for ${displayName}`}
              title={`${displayName} · Profile`}
              className="hidden items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--primary-soft)] sm:inline-flex whitespace-nowrap shrink-0"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary-strong)] text-[11px] font-semibold text-[var(--primary-foreground)]">
                {initials}
              </span>
              <span className="max-w-[120px] truncate">{displayName.split(' ')[0]}</span>
            </NavLink>

            <button
              type="button"
              onClick={() => setQuickTaskOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-strong)] px-3.5 py-2 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New Assignment</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        {/* Viewport Container */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>

      <TaskFormModal isOpen={quickTaskOpen} onClose={() => setQuickTaskOpen(false)} />
      <ToastContainer />
    </div>
  );
}
