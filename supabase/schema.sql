-- =============================================================================
-- CampusFlow – AI-Powered Student Planner
-- Supabase PostgreSQL Schema & Row Level Security Policies
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. Profiles Table
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade unique,
  full_name text not null,
  email text,
  university text,
  major text,
  current_semester text default 'Fall Semester',
  daily_goal_hours numeric(4,1) default 4.0,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Subjects Table
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  code text not null,
  description text default '',
  color text not null default '#879B79',
  semester text not null default 'Fall Semester',
  credits integer not null default 3,
  instructor text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Tasks / Assignments Table
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  title text not null,
  description text default '',
  priority text not null check (priority in ('Low', 'Medium', 'High')) default 'Medium',
  status text not null check (status in ('Pending', 'In Progress', 'Completed')) default 'Pending',
  due_date date not null,
  estimated_minutes integer not null default 60 check (estimated_minutes > 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Calendar Events Table (Exams, Study Sessions, Milestones)
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null,
  description text default '',
  event_type text not null check (event_type in ('exam', 'study_session', 'deadline', 'milestone')) default 'study_session',
  event_date date not null,
  start_time text not null default '09:00',
  end_time text not null default '10:30',
  location text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Saved AI Study Plans Table
create table if not exists public.study_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  inputs jsonb not null default '{}'::jsonb,
  plan_data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for fast per-user queries
create index if not exists idx_profiles_user_id on public.profiles(user_id);
create index if not exists idx_subjects_user_id on public.subjects(user_id);
create index if not exists idx_tasks_user_id on public.tasks(user_id);
create index if not exists idx_tasks_subject_id on public.tasks(subject_id);
create index if not exists idx_tasks_due_date on public.tasks(due_date);
create index if not exists idx_calendar_events_user_id on public.calendar_events(user_id);
create index if not exists idx_calendar_events_date on public.calendar_events(event_date);
create index if not exists idx_study_plans_user_id on public.study_plans(user_id);
create index if not exists idx_study_plans_created_at on public.study_plans(created_at desc);

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.tasks enable row level security;
alter table public.calendar_events enable row level security;
alter table public.study_plans enable row level security;

-- Authenticated user policies (idempotent, strict per-user isolation)
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own subjects" on public.subjects;
create policy "Users manage own subjects"
  on public.subjects for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own tasks" on public.tasks;
create policy "Users manage own tasks"
  on public.tasks for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.subjects s
      where s.id = subject_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "Users manage own calendar events" on public.calendar_events;
create policy "Users manage own calendar events"
  on public.calendar_events for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      subject_id is null
      or exists (
        select 1 from public.subjects s
        where s.id = subject_id and s.user_id = auth.uid()
      )
    )
  );

drop policy if exists "Users manage own study plans" on public.study_plans;
create policy "Users manage own study plans"
  on public.study_plans for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Automatically create a user profile when a student registers via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (user_id, full_name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (user_id) do update
    set full_name = coalesce(nullif(trim(excluded.full_name), ''), public.profiles.full_name),
        email = coalesce(excluded.email, public.profiles.email),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
