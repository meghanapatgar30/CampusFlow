import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useApp } from '../context/AppContext';
import { addDaysIso, formatMinutes, getTodayIso, isOverdue } from '../lib/utils';
import { BarChart3 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function Progress() {
  const navigate = useNavigate();
  const { isLoading, tasks, taskStats, subjectStats, theme } = useApp();
  const todayIso = getTodayIso();

  const weeklyChartData = useMemo(() => {
    const result: Array<{ day: string; completed: number; pending: number; hours: number }> = [];
    for (let offset = -5; offset <= 1; offset++) {
      const iso = addDaysIso(offset, todayIso);
      const dayLabel = new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', {
        weekday: 'short',
      });
      const dayTasks = tasks.filter((t) => t.dueDate === iso);
      const completed = dayTasks.filter((t) => t.status === 'Completed').length;
      const pending = dayTasks.filter((t) => t.status !== 'Completed').length;
      const hours = Number(
        (dayTasks.reduce((acc, t) => acc + t.estimatedMinutes, 0) / 60).toFixed(1)
      );
      result.push({ day: dayLabel, completed, pending, hours });
    }
    return result;
  }, [tasks, todayIso]);

  const subjectChartData = useMemo(() => {
    return subjectStats.map((stat) => ({
      code: stat.subject.code,
      name: stat.subject.name,
      completed: stat.completedTasks,
      remaining: stat.pendingTasks,
      completionRate: stat.completionRate,
    }));
  }, [subjectStats]);

  const statusDistribution = useMemo(() => {
    const completed = tasks.filter((t) => t.status === 'Completed').length;
    const overdue = tasks.filter((t) => isOverdue(t.dueDate, t.status)).length;
    const inProgress = tasks.filter(
      (t) => t.status === 'In Progress' && !isOverdue(t.dueDate, t.status)
    ).length;
    const pending = tasks.filter(
      (t) => t.status === 'Pending' && !isOverdue(t.dueDate, t.status)
    ).length;

    return [
      { name: 'Completed', value: completed, color: theme === 'dark' ? '#A2C58F' : '#65865C' },
      { name: 'In Progress', value: inProgress, color: theme === 'dark' ? '#A2B995' : '#879B79' },
      { name: 'Pending', value: pending, color: theme === 'dark' ? '#D7AC70' : '#C18B4B' },
      { name: 'Overdue', value: overdue, color: theme === 'dark' ? '#D98A80' : '#B9635E' },
    ].filter((item) => item.value > 0);
  }, [tasks, theme]);

  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#26392D' : '#FFFFFF',
    borderColor: theme === 'dark' ? '#3A4B3D' : '#E3E5DA',
    borderRadius: '0.5rem',
    fontSize: '12px',
    color: theme === 'dark' ? '#F1F1E7' : '#344538',
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Skeleton className="h-80 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-6 w-6" />}
        title="No assignment data to analyze yet"
        description="Add subjects and assignments to unlock dynamic productivity charts, completion rates, and study time telemetry."
        actionLabel="Create First Assignment"
        onAction={() => navigate('/tasks')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--foreground)]">
          Progress Analytics
        </h2>
        <p className="mt-1 text-sm text-[var(--secondary-foreground)]">
          Real-time metrics calculated from your assignments, subject completion, and study estimates.
        </p>
      </div>

      {/* KPI Metrics Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">Total Tasks</p>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--foreground)] tabular-nums">
            {taskStats.total}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">Completed</p>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--success)] tabular-nums">
            {taskStats.completed}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">Pending</p>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--primary-strong)] tabular-nums">
            {taskStats.pending}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">Overdue</p>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--danger)] tabular-nums">
            {taskStats.overdue}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <p className="text-xs font-medium text-[var(--secondary-foreground)]">
            Completion & Study Time
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--foreground)] tabular-nums">
            {taskStats.completionRate}%
          </p>
          <p className="mt-1 font-mono text-xs text-[var(--muted-foreground)] tabular-nums">
            {formatMinutes(taskStats.completedMinutes)} / {formatMinutes(taskStats.totalMinutes)}
          </p>
        </div>
      </section>

      {/* Charts Grid */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Weekly Productivity */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Weekly Productivity (Tasks by Due Day)
          </h3>
          <p className="mt-0.5 text-xs text-[var(--secondary-foreground)]">
            Completed vs. pending tasks across the 7-day window
          </p>
          <div className="mt-5 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={theme === 'dark' ? '#3A4B3D' : '#E3E5DA'}
                />
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="completed"
                  name="Completed"
                  fill={theme === 'dark' ? '#A2B995' : '#53674F'}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="pending"
                  name="Pending"
                  fill={theme === 'dark' ? '#668A88' : '#879B79'}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Subject-wise Completion */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Subject-wise Completion
          </h3>
          <p className="mt-0.5 text-xs text-[var(--secondary-foreground)]">
            Completed vs. remaining assignments per enrolled course
          </p>
          <div className="mt-5 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={subjectChartData}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={theme === 'dark' ? '#3A4B3D' : '#E3E5DA'}
                />
                <XAxis
                  dataKey="code"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: theme === 'dark' ? '#B7C5B5' : '#687568', fontSize: 12 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="completed"
                  name="Completed"
                  stackId="a"
                  fill={theme === 'dark' ? '#A2C58F' : '#65865C'}
                />
                <Bar
                  dataKey="remaining"
                  name="Remaining"
                  stackId="a"
                  fill={theme === 'dark' ? '#668A88' : '#B9C9AF'}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Bottom Split: Status Donut + Study Time Breakdown Table */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Task Status Breakdown
          </h3>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={3}
                >
                  {statusDistribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs lg:col-span-2">
          <h3 className="font-display text-base font-semibold text-[var(--foreground)]">
            Study Time Statistics by Subject
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs font-medium text-[var(--secondary-foreground)]">
                  <th className="py-2.5 pr-4">Course</th>
                  <th className="py-2.5 px-4 text-right">Total Tasks</th>
                  <th className="py-2.5 px-4 text-right">Completed</th>
                  <th className="py-2.5 px-4 text-right">Est. Workload</th>
                  <th className="py-2.5 pl-4 text-right">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {subjectStats.map((stat) => (
                  <tr key={stat.subject.id}>
                    <td className="py-3 pr-4 font-medium text-[var(--foreground)]">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: stat.subject.color }}
                        />
                        <span>
                          {stat.subject.code} · {stat.subject.name}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[var(--secondary-foreground)] tabular-nums">
                      {stat.totalTasks}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[var(--secondary-foreground)] tabular-nums">
                      {stat.completedTasks}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[var(--secondary-foreground)] tabular-nums">
                      {formatMinutes(stat.totalMinutes)}
                    </td>
                    <td className="py-3 pl-4 text-right font-mono text-xs font-semibold text-[var(--foreground)] tabular-nums">
                      {stat.completionRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
