/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AppLayout } from './components/layout/AppLayout';
import { ToastContainer } from './components/ui/ToastContainer';
import { AppProvider, useApp } from './context/AppContext';
import AiPlanner from './pages/AiPlanner';
import Calendar from './pages/Calendar';
import Dashboard from './pages/Dashboard';
import Profile from './pages/Profile';
import Progress from './pages/Progress';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import Subjects from './pages/Subjects';
import Tasks from './pages/Tasks';

function AuthLoadingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] text-[var(--secondary-foreground)]">
      <Loader2 className="h-7 w-7 animate-spin text-[var(--primary-strong)]" />
      <p className="mt-3 text-sm font-medium">Loading your workspace...</p>
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { authLoading, authUser } = useApp();
  const location = useLocation();

  if (authLoading) {
    return <AuthLoadingScreen />;
  }

  if (!authUser) {
    return <Navigate to="/signin" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { authLoading, authUser } = useApp();

  if (authLoading) {
    return <AuthLoadingScreen />;
  }

  if (authUser) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <>
      {children}
      <ToastContainer />
    </>
  );
}

function ProtectedAppRoutes() {
  return (
    <RequireAuth>
      <AppLayout>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/subjects" element={<Subjects />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/ai-planner" element={<AiPlanner defaultTab="generator" />} />
          <Route path="/priority" element={<AiPlanner defaultTab="priority" />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AppLayout>
    </RequireAuth>
  );
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/signin"
            element={
              <PublicOnlyRoute>
                <SignIn />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/signup"
            element={
              <PublicOnlyRoute>
                <SignUp />
              </PublicOnlyRoute>
            }
          />
          <Route path="/*" element={<ProtectedAppRoutes />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
