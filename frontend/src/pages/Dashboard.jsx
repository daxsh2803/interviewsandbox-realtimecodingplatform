import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { interviewApi } from '../api/interviewApi';
import { useNavigate } from 'react-router-dom';

const RECOMMENDATION_BADGES = {
  STRONG_HIRE: { label: 'Strong Hire', color: '#4ade80', bg: 'rgba(34, 197, 94, 0.18)', border: 'rgba(34, 197, 94, 0.4)' },
  HIRE: { label: 'Hire', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.4)' },
  LEAN_HIRE: { label: 'Lean Hire', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.4)' },
  NO_HIRE: { label: 'No Hire', color: '#f87171', bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(239, 68, 68, 0.4)' }
};

export const Dashboard = () => {
  const { user } = useAuth();
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'IN_PROGRESS' | 'COMPLETED'
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDurationMinutes, setNewDurationMinutes] = useState(45);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const navigate = useNavigate();

  const fetchInterviews = async () => {
    try {
      const data = await interviewApi.getInterviews();
      setInterviews(data.interviews || []);
    } catch (err) {
      setError(err.message || 'Failed to load interviews');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInterviews();
  }, []);

  const counts = useMemo(() => {
    let inProgress = 0;
    let completed = 0;
    for (const item of interviews) {
      if (item.status === 'IN_PROGRESS') inProgress++;
      if (item.status === 'COMPLETED') completed++;
    }
    return {
      all: interviews.length,
      inProgress,
      completed
    };
  }, [interviews]);

  const filteredInterviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return interviews.filter((interview) => {
      if (statusFilter === 'IN_PROGRESS' && interview.status !== 'IN_PROGRESS') return false;
      if (statusFilter === 'COMPLETED' && interview.status !== 'COMPLETED') return false;

      if (!q) return true;

      const titleMatch = (interview.title || '').toLowerCase().includes(q);
      const idMatch = (interview.id || '').toLowerCase().includes(q);
      const candidateMatch = Array.isArray(interview.candidates)
        ? interview.candidates.some(
            (c) =>
              (c?.name || '').toLowerCase().includes(q) ||
              (c?.email || '').toLowerCase().includes(q)
          )
        : false;

      return titleMatch || idMatch || candidateMatch;
    });
  }, [interviews, searchQuery, statusFilter]);

  const handleCreateInterview = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setCreateError('Interview title is required');
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const data = await interviewApi.createInterview({
        title: newTitle.trim(),
        duration_minutes: Number(newDurationMinutes) || 45
      });
      setShowCreateModal(false);
      setNewTitle('');
      setNewDurationMinutes(45);
      if (data?.interview?.id) {
        navigate(`/interviews/${data.interview.id}`);
      } else {
        await fetchInterviews();
      }
    } catch (err) {
      setCreateError(err.message || 'Failed to create interview');
    } finally {
      setCreating(false);
    }
  };

  const filterTabs = [
    { id: 'ALL', label: 'All', count: counts.all },
    { id: 'IN_PROGRESS', label: 'In Progress', count: counts.inProgress },
    { id: 'COMPLETED', label: 'Completed', count: counts.completed }
  ];

  return (
    <div className="container page-enter">
      <div style={{ padding: '2rem 0' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '2rem',
            flexWrap: 'wrap',
            gap: '1rem'
          }}
        >
          <h1 style={{ margin: 0 }}>Dashboard</h1>
          <button
            type="button"
            onClick={() => navigate('/problems')}
            style={{
              width: 'auto',
              flex: '0 0 auto',
              padding: '0.5rem 1rem',
              fontSize: '0.88rem',
              fontWeight: 500,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              color: 'var(--text-main)',
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            Problem Bank
          </button>
        </div>

        <div className="glass-card" style={{ maxWidth: '100%', marginBottom: '2rem' }}>
          <h2>Welcome, {user.name || user.email}!</h2>
          <p>You have successfully authenticated into the Sandbox platform.</p>

          <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: 'var(--radius-md)' }}>
            <h3 style={{ marginBottom: '0.5rem', fontSize: '1.2rem' }}>Account Details</h3>
            <ul style={{ listStyle: 'none' }}>
              <li><strong>Email:</strong> <span style={{ color: 'var(--text-muted)' }}>{user.email}</span></li>
              <li><strong>Name:</strong> <span style={{ color: 'var(--text-muted)' }}>{user.name || 'N/A'}</span></li>
            </ul>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
          <h2 style={{ margin: 0 }}>My Interviews</h2>
          <button
            className="btn btn-primary"
            style={{ width: 'auto', padding: '0.6rem 1.25rem' }}
            onClick={() => { setShowCreateModal(true); setCreateError(null); }}
          >
            + Create Interview
          </button>
        </div>

        {/* Search & Status Filter Controls */}
        <div
          className="glass-card"
          style={{
            maxWidth: '100%',
            padding: '0.9rem 1.15rem',
            marginBottom: '1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.85rem',
            flexWrap: 'wrap'
          }}
        >
          <input
            type="text"
            className="form-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, candidate name/email, or interview ID..."
            aria-label="Search interviews"
            style={{ flex: '1 1 260px', maxWidth: '460px', padding: '0.5rem 0.85rem', fontSize: '0.9rem' }}
          />

          <div
            role="tablist"
            aria-label="Filter interviews by status"
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}
          >
            {filterTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  style={{
                    width: 'auto',
                    flex: '0 0 auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.38rem 0.8rem',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: active ? 'var(--primary)' : 'var(--border-color)',
                    backgroundColor: active ? 'rgba(99, 102, 241, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: active ? '#a5b4fc' : 'var(--text-muted)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      padding: '0.05rem 0.38rem',
                      borderRadius: '9999px',
                      backgroundColor: active ? 'rgba(99, 102, 241, 0.3)' : 'rgba(255, 255, 255, 0.08)',
                      color: active ? '#e0e7ff' : 'var(--text-muted)'
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div className="spinner" style={{ width: '20px', height: '20px', borderWidth: '2px' }}></div>
            <span>Loading interviews...</span>
          </div>
        ) : filteredInterviews.length === 0 ? (
          <div className="glass-card" style={{ maxWidth: '100%', textAlign: 'center', padding: '3rem' }}>
            <p style={{ marginBottom: '1.5rem' }}>
              {interviews.length === 0
                ? "You don't have any interviews scheduled yet."
                : 'No interviews match your current search or status filter.'}
            </p>
            {interviews.length === 0 ? (
              <button
                className="btn btn-primary"
                style={{ width: 'auto', margin: '0 auto' }}
                onClick={() => { setShowCreateModal(true); setCreateError(null); }}
              >
                + Create Your First Interview
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('ALL');
                }}
                style={{
                  width: 'auto',
                  margin: '0 auto',
                  padding: '0.45rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  color: 'var(--text-main)',
                  cursor: 'pointer'
                }}
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="interview-grid">
            {filteredInterviews.map((interview) => {
              const recBadge =
                interview.status === 'COMPLETED' &&
                interview.role === 'INTERVIEWER' &&
                interview.recommendation
                  ? RECOMMENDATION_BADGES[interview.recommendation]
                  : null;
              const candidates = Array.isArray(interview.candidates) ? interview.candidates : [];

              return (
                <div key={interview.id} className="glass-card" style={{ maxWidth: '100%', padding: '1.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.6rem', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0 }}>{interview.title}</h3>
                    {recBadge && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '0.16rem 0.55rem',
                          borderRadius: '9999px',
                          backgroundColor: recBadge.bg,
                          border: `1px solid ${recBadge.border}`,
                          color: recBadge.color,
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {recBadge.label}
                      </span>
                    )}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: '1.25rem' }}>
                    <p style={{ margin: '0 0 0.4rem 0' }}><strong>Status:</strong> {interview.status}</p>
                    <p style={{ margin: '0 0 0.4rem 0' }}><strong>Role:</strong> {interview.role}</p>
                    {candidates.length > 0 && (
                      <p style={{ margin: '0 0 0.4rem 0', wordBreak: 'break-word' }}>
                        <strong>Candidate{candidates.length > 1 ? 's' : ''}:</strong>{' '}
                        {candidates.map((c) => c.name || c.email).join(', ')}
                      </p>
                    )}
                    <p style={{ margin: 0, fontSize: '0.78rem', wordBreak: 'break-all' }}>
                      <strong>ID:</strong> {interview.id}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary"
                      style={{ width: 'auto', flex: '0 0 auto', padding: '0.5rem 1rem', fontSize: '0.88rem' }}
                      onClick={() => navigate(`/interviews/${interview.id}`)}
                    >
                      Enter Workspace
                    </button>
                    {interview.status === 'COMPLETED' && interview.role === 'INTERVIEWER' && (
                      <button
                        type="button"
                        onClick={() => navigate(`/interviews/${interview.id}/report`)}
                        style={{
                          width: 'auto',
                          flex: '0 0 auto',
                          padding: '0.5rem 1rem',
                          fontSize: '0.88rem',
                          fontWeight: 500,
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          color: 'var(--text-main)',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        Report
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showCreateModal && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '1rem'
            }}
            onClick={(e) => { if (e.target === e.currentTarget) setShowCreateModal(false); }}
          >
            <div className="glass-card" style={{ width: '100%', maxWidth: '480px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.4rem' }}>Create New Interview</h3>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: '1.5rem',
                    cursor: 'pointer',
                    lineHeight: 1
                  }}
                >
                  &times;
                </button>
              </div>

              {createError && <div className="alert alert-error">{createError}</div>}

              <form onSubmit={handleCreateInterview}>
                <div className="form-group">
                  <label className="form-label" htmlFor="interview-title">Interview Title</label>
                  <input
                    id="interview-title"
                    type="text"
                    className="form-input"
                    placeholder="e.g. Senior Frontend Technical Interview"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    disabled={creating}
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="interview-duration">Interview Duration</label>
                  <select
                    id="interview-duration"
                    className="form-input"
                    value={newDurationMinutes}
                    onChange={(e) => setNewDurationMinutes(Number(e.target.value))}
                    disabled={creating}
                  >
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes (Default)</option>
                    <option value={60}>60 minutes</option>
                    <option value={90}>90 minutes</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '1rem', marginTop: '2rem' }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowCreateModal(false)}
                    disabled={creating}
                    style={{
                      width: '50%',
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: 'var(--text-main)'
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={creating || !newTitle.trim()}
                    style={{ width: '50%' }}
                  >
                    {creating ? 'Creating...' : 'Create'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
