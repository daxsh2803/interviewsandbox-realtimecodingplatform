import React, { useState } from 'react';
import { Link, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  
  const { login, demoLogin, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // If already logged in, go to dashboard
  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  const from = location.state?.from?.pathname || '/dashboard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Failed to login');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTryDemo = async () => {
    setError(null);
    setIsDemoLoading(true);
    try {
      const res = await demoLogin();
      navigate(`/interviews/${res.demoInterviewId}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Failed to launch live demo');
      setIsDemoLoading(false);
    }
  };

  return (
    <div className="flex-center min-h-screen">
      <div className="glass-card page-enter">
        <h2 style={{ textAlign: 'center', marginBottom: '2rem' }}>Welcome Back</h2>
        
        {error && <div className="alert alert-error">{error}</div>}
        
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isSubmitting || isDemoLoading}
            />
          </div>
          
          <div className="form-group">
            <label className="form-label" htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isSubmitting || isDemoLoading}
            />
          </div>
          
          <button type="submit" className="btn btn-primary" disabled={isSubmitting || isDemoLoading}>
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: '1.25rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleTryDemo}
            disabled={isSubmitting || isDemoLoading}
          >
            {isDemoLoading ? 'Launching Live Demo...' : 'Try Live Demo (No Sign-Up)'}
          </button>
          <p style={{ textAlign: 'center', marginTop: '0.5rem', marginBottom: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            Instant recruiter sandbox with Two Sum, live CRDT editor &amp; code execution
          </p>
        </div>
        
        <p style={{ textAlign: 'center', marginTop: '1.25rem', marginBottom: 0, fontSize: '0.9rem' }}>
          Don't have an account? <Link to="/register">Register here</Link>
        </p>
      </div>
    </div>
  );
};
