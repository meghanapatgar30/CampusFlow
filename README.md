# CampusFlow – AI-Powered Student Planner

CampusFlow is a full-stack student productivity dashboard built to help college students organize subjects, track assignments, visualize exam schedules, analyze study progress, and generate personalized AI study timetables using the Google Gemini API.

## Key Features

- **Dynamic Dashboard (`/dashboard`)**: Live assignment metrics (Total, Completed, Pending, Overdue), Recharts weekly progress chart, upcoming deadlines with one-click completion, subject progress bars, recent activity feed, and AI daily study recommendations.
- **Task Management (`/tasks`)**: Full CRUD workflow with controlled validation forms, priority levels (`Low`, `Medium`, `High`), estimated durations, live search, and status/subject/priority filtering.
- **Subject Management (`/subjects`)**: Add, edit, and remove semester courses with custom color swatches, credits, instructor metadata, and real-time completion tracking.
- **Academic Calendar (`/calendar`)**: Interactive monthly calendar unifying assignment deadlines, examination dates, study sessions, and project milestones with event creation.
- **AI Study Planner & Priority Assistant (`/ai-planner`)**:
  - **Study Timetable Generator**: Uses Google Gemini (`@google/genai`) with structured JSON output to build daily study blocks, a 7-day weekly timetable, subject-wise hour allocations, break strategies, and urgent assignment tips based on your actual coursework.
  - **AI Priority Assistant**: Ranks all active assignments by deadline urgency, priority, workload, and status with concrete next steps.
  - **Saved Plans**: Save, review, and manage generated study plans.
- **Progress Analytics (`/progress`)**: Interactive Recharts visualizations for weekly productivity, subject-wise completion, status breakdown, and study workload telemetry.
- **Light & Dark Theme**: Full dual-theme support with persistent user preference.
- **Modular Persistence (Supabase + Demo Mode)**: Connects to Supabase PostgreSQL when credentials are configured, and automatically operates in a clearly labelled local Demo Mode with browser persistence when no Supabase project is attached.

---

## Project Structure

```text
├── server.ts                       # Express backend API + Vite middleware & static serving
├── server/
│   ├── gemini.ts                   # Server-side Google GenAI SDK integration & JSON schemas
│   └── supabase.ts                 # Modular Supabase client initialization
├── supabase/
│   └── schema.sql                  # PostgreSQL tables, indexes, and RLS policies
├── src/
│   ├── App.tsx                     # SPA router & global AppProvider
│   ├── index.css                   # Tailwind v4 configuration & custom dark variant
│   ├── types/index.ts              # Shared TypeScript interfaces
│   ├── context/AppContext.tsx      # React Context global state & CRUD actions
│   ├── services/apiClient.ts       # Fetch API wrappers for REST & AI endpoints
│   ├── lib/
│   │   ├── demoData.ts             # Realistic seeded student semester data
│   │   └── utils.ts                # Date, duration, and formatting utilities
│   ├── components/
│   │   ├── layout/AppLayout.tsx    # Collapsible sidebar, mobile drawer, header
│   │   ├── subjects/SubjectFormModal.tsx
│   │   ├── tasks/TaskFormModal.tsx
│   │   └── ui/                     # Modal, EmptyState, Skeleton, ToastContainer
│   └── pages/
│       ├── Dashboard.tsx
│       ├── Tasks.tsx
│       ├── Subjects.tsx
│       ├── Calendar.tsx
│       ├── AiPlanner.tsx
│       └── Progress.tsx
├── .env.example
└── .env.local.example
```

---

## Local Installation & Execution

### 1. Prerequisites
- Node.js 20+ (v22 recommended)
- npm 10+
- A Google Gemini API key

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.local.example` to `.env`:
```bash
cp .env.local.example .env
```
Set your `GEMINI_API_KEY` inside `.env`. To connect a live Supabase project, also fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (using your project's public `anon`/publishable key — never expose a `service_role` key).

### 4. Start the Development Server
```bash
npm run dev
```
Open `http://localhost:3000` in your browser.

### 5. Build for Production
```bash
npm run build
npm start
```

---

## Supabase Database Setup

1. Create a new project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard.
3. Paste and run the contents of `supabase/schema.sql`.
4. Copy your Project URL (`NEXT_PUBLIC_SUPABASE_URL`) and `anon` public key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`) into your `.env` (or deployment environment variables).

---

## GitHub Deployment Instructions

```bash
git init
git add .
git commit -m "Initial commit: CampusFlow AI-Powered Student Planner"
git branch -M main
git remote add origin https://github.com/<your-username>/campusflow-student-planner.git
git push -u origin main
```
*(Ensure `.env` and `.env.local` remain ignored via `.gitignore` so secrets are never committed.)*

---

## Vercel Deployment Instructions

1. Import your GitHub repository in the [Vercel Dashboard](https://vercel.com/new).
2. Configure the **Environment Variables** in Vercel Project Settings:
   - `GEMINI_API_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. Set Build Command to `npm run build` and Output Directory to `dist` (or deploy as a Node.js full-stack service via `server.ts`).
4. Trigger **Deploy** and verify `/api/health` returns `{ "ok": true }`.
