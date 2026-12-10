import React, { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, useParams, useSearchParams, useLocation, useNavigate } from 'react-router-dom';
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
  const navigate = useNavigate();
  const { user, loading, demoCandidateJoin } = useAuth();
  const [joiningDemo, setJoiningDemo] = useState(false);
  const [demoJoinError, setDemoJoinError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  const isDemoInvite = searchParams.get('demoInvite') === '1';
  const activeAttemptKeyRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (loading || user || !isDemoInvite || !id) {
      return;
    }

    const attemptKey = `${id}:${retryCount}`;
    if (activeAttemptKeyRef.current === attemptKey) {
      return;
    }
    activeAttemptKeyRef.current = attemptKey;

    setJoiningDemo(true);
    setDemoJoinError(null);

    demoCandidateJoin(id)
      .catch((err) => {
        if (isMountedRef.current) {
          setDemoJoinError(err?.message || 'Unable to join live demo interview. Please retry or sign in.');
        }
      })
      .finally(() => {
        if (isMountedRef.current) {
          setJoiningDemo(false);
        }
      });
  }, [loading, user, isDemoInvite, id, retryCount, demoCandidateJoin]);

  if (loading || joiningDemo) {
    return (
      <div className="loader-container">
        <div className="spinner"></div>
      </div>
    );
  }

  if (!user && isDemoInvite && demoJoinError) {
    return (
      <div className="flex-center min-h-screen">
        <div className="glass-card" style={{ textAlign: 'center', maxWidth: '460px' }}>
          <h2 style={{ marginBottom: '0.75rem' }}>Unable to Join Demo Room</h2>
          <div className="alert alert-error" style={{ marginBottom: '1.25rem' }}>{demoJoinError}</div>
          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: 'auto', padding: '0.5rem 1.1rem' }}
              onClick={() => {
                setDemoJoinError(null);
                setRetryCount((c) => c + 1);
              }}
            >
              Retry
            </button>
            <button
              type="button"
              className="btn"
              style={{
                width: 'auto',
                padding: '0.5rem 1.1rem',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: 'var(--text-main)'
              }}
              onClick={() => navigate('/login', { state: { from: location }, replace: true })}
            >
              Go to Login
            </button>
          </div>
        </div>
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
