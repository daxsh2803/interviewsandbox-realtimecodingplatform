import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { MainLayout, ProtectedRoute } from '../layouts/MainLayout';
import { Login } from '../pages/Login';
import { Register } from '../pages/Register';
import { Dashboard } from '../pages/Dashboard';
import { ProblemBank } from '../pages/ProblemBank';
import { InterviewWorkspace } from '../pages/InterviewWorkspace';
import { InterviewReport } from '../pages/InterviewReport';
import { useAuth } from '../context/AuthContext';

const DemoAwareInterviewRoute = ({ children }) => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { user, loading, demoCandidateJoin } = useAuth();
  const [joiningDemo, setJoiningDemo] = useState(false);
  const [demoJoinFailed, setDemoJoinFailed] = useState(false);

  const isDemoInvite = searchParams.get('demoInvite') === '1';

  useEffect(() => {
    if (loading || user || !isDemoInvite || !id || joiningDemo || demoJoinFailed) {
      return;
    }

    let cancelled = false;
    setJoiningDemo(true);
    demoCandidateJoin(id)
      .catch(() => {
        if (!cancelled) setDemoJoinFailed(true);
      })
      .finally(() => {
        if (!cancelled) setJoiningDemo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loading, user, isDemoInvite, id, joiningDemo, demoJoinFailed, demoCandidateJoin]);

  if (loading || joiningDemo || (!user && isDemoInvite && !demoJoinFailed)) {
    return (
      <div className="loader-container">
        <div className="spinner"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
};

const SingularInterviewRedirect = () => {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate to={`/interviews/${id}${location.search || ''}`} replace />;
};

export const AppRoutes = () => {
  const { user, loading } = useAuth();

  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      {/* Protected Routes inside MainLayout */}
      <Route element={<MainLayout />}>
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/problems"
          element={
            <ProtectedRoute>
              <ProblemBank />
            </ProtectedRoute>
          }
        />
        {/* Redirect root to dashboard if logged in, else login */}
        <Route
          path="/"
          element={
            loading ? null : user ? <Navigate to="/dashboard" replace /> : <Navigate to="/login" replace />
          }
        />
      </Route>

      {/* Standalone protected route for workspace (no MainLayout wrapper) */}
      <Route
        path="/interviews/:id"
        element={
          <DemoAwareInterviewRoute>
            <InterviewWorkspace />
          </DemoAwareInterviewRoute>
        }
      />
      <Route path="/interview/:id" element={<SingularInterviewRedirect />} />
      <Route
        path="/interviews/:id/report"
        element={
          <ProtectedRoute>
            <InterviewReport />
          </ProtectedRoute>
        }
      />

      {/* Catch all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};
