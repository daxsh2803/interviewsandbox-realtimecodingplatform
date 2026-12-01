import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { interviewApi } from '../api/interviewApi';
import { getSocket } from '../api/socketClient';
import { useAuth } from '../context/AuthContext';

const getStatusColor = (status) => {
  if (status === 'Accepted') return '#4ade80';
  if (status === 'Processing') return '#fbbf24';
  return '#f87171';
};

const formatMemoryKB = (memoryBytes) => {
  if (!memoryBytes) return 'N/A';
  return `${Math.round(memoryBytes / 1024)} KB`;
};

const cardStyle = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-color)',
  borderRadius: 'var(--radius-lg)',
  padding: '1.25rem 1.5rem',
  boxShadow: 'var(--shadow-md)'
};

const ReportTestBreakdown = ({ results = [], selectedIdx, onSelectCase }) => {
  if (!Array.isArray(results) || results.length === 0) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
        No per-test-case details recorded for this submission.
      </div>
    );
  }

  const safeIdx = Math.min(Math.max(0, selectedIdx), results.length - 1);
  const selected = results[safeIdx];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.75rem' }}>
        {results.map((res, idx) => {
          const isPass = res.status === 'Accepted';
          const isPending = res.status === 'Processing';
          const isSelected = idx === safeIdx;
          const caseNumber = res.index ?? idx + 1;
          const label = res.isHidden ? `Hidden ${caseNumber}` : `Case ${caseNumber}`;
          const icon = isPass ? '✓' : isPending ? '…' : '✗';
          const color = isPass ? '#22c55e' : isPending ? '#94a3b8' : '#ef4444';
          const bg = isPass
            ? (isSelected ? 'rgba(34, 197, 94, 0.24)' : 'rgba(34, 197, 94, 0.1)')
            : isPending
              ? (isSelected ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.1)')
              : (isSelected ? 'rgba(239, 68, 68, 0.24)' : 'rgba(239, 68, 68, 0.1)');

          return (
            <button
              key={res.id || `${caseNumber}-${idx}`}
              type="button"
              onClick={() => onSelectCase(idx)}
              style={{
                width: 'auto',
                flex: '0 0 auto',
                padding: '0.25rem 0.6rem',
                fontSize: '0.76rem',
                fontFamily: 'monospace',
                borderRadius: '4px',
                border: '1px solid',
                borderColor: isSelected ? color : 'rgba(255, 255, 255, 0.12)',
                backgroundColor: bg,
                color,
                fontWeight: isSelected ? 700 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <span>{label}</span>
              <span>{icon}</span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div
          style={{
            border: '1px solid var(--border-color)',
            borderRadius: '6px',
            padding: '0.75rem',
            backgroundColor: 'rgba(15, 17, 26, 0.55)'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.55rem',
              fontSize: '0.82rem',
              flexWrap: 'wrap',
              gap: '0.5rem'
            }}
          >
            <span style={{ fontWeight: 600, color: getStatusColor(selected.status) }}>
              {selected.isHidden
                ? `Hidden ${selected.index ?? safeIdx + 1}`
                : `Case ${selected.index ?? safeIdx + 1}`}{' '}
              — {selected.status}
            </span>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', fontSize: '0.78rem' }}>
              Time: {selected.executionTimeMs != null ? `${selected.executionTimeMs} ms` : 'N/A'} | Memory:{' '}
              {formatMemoryKB(selected.memoryBytes)}
            </span>
          </div>

          {selected.isHidden ? (
            <div
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.82rem',
                padding: '0.55rem 0.7rem',
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                borderRadius: '4px'
              }}
            >
              Hidden test case — input and expected output are hidden
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '0.75rem'
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Input
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)',
                      maxHeight: '140px',
                      overflowY: 'auto'
                    }}
                  >
                    {selected.input ?? ''}
                  </pre>
                </div>

                <div style={{ minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Expected Output
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)',
                      maxHeight: '140px',
                      overflowY: 'auto'
                    }}
                  >
                    {selected.expectedOutput ?? ''}
                  </pre>
                </div>

                <div style={{ minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Actual Output
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)',
                      maxHeight: '140px',
                      overflowY: 'auto'
                    }}
                  >
                    {selected.actualOutput ?? ''}
                  </pre>
                </div>
              </div>

              {selected.stderr && (
                <div style={{ marginTop: '0.6rem' }}>
                  <strong style={{ color: '#f87171', fontSize: '0.78rem', display: 'block', marginBottom: '0.25rem' }}>
                    stderr / compilation error
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      color: '#f87171',
                      maxHeight: '140px',
                      overflowY: 'auto'
                    }}
                  >
                    {selected.stderr}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const InterviewReport = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [report, setReport] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [userRole, setUserRole] = useState(null);

  const [expandedSubId, setExpandedSubId] = useState(null);
  const [selectedCaseBySub, setSelectedCaseBySub] = useState({});

  const [notes, setNotes] = useState('');
  const [savedNotes, setSavedNotes] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [notesError, setNotesError] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchReport = useCallback(async () => {
    try {
      const reportData = await interviewApi.getReport(id);
      setReport(reportData);

      const participant = reportData.participants?.find((p) => p.id === user?.id);
      const resolvedRole = participant?.role || null;
      setUserRole(resolvedRole);

      const requests = [
        interviewApi.getSubmissions(id),
        interviewApi.getSnapshots(id)
      ];

      if (resolvedRole === 'INTERVIEWER') {
        requests.push(interviewApi.getNotes(id));
      }

      const [subsData, snapsData, notesData] = await Promise.all(requests);
      setSubmissions(subsData?.submissions || []);
      setSnapshots(snapsData?.snapshots || []);

      if (resolvedRole === 'INTERVIEWER') {
        const fetchedNotes = notesData?.notes ?? reportData.notes ?? '';
        setNotes(fetchedNotes);
        setSavedNotes(fetchedNotes);
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch report');
    } finally {
      setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => {
    fetchReport();

    const socket = getSocket();
    if (socket) {
      const handleReportUpdated = () => {
        fetchReport();
      };
      socket.on('interview:report-updated', handleReportUpdated);
      return () => {
        socket.off('interview:report-updated', handleReportUpdated);
      };
    }
  }, [fetchReport]);

  const handleToggleSubmission = (sub) => {
    if (expandedSubId === sub.id) {
      setExpandedSubId(null);
      return;
    }

    setExpandedSubId(sub.id);
    if (selectedCaseBySub[sub.id] === undefined) {
      const results = sub.results || [];
      const firstFailedIdx = results.findIndex(
        (r) => r.status !== 'Accepted' && r.status !== 'Processing'
      );
      setSelectedCaseBySub((prev) => ({
        ...prev,
        [sub.id]: firstFailedIdx !== -1 ? firstFailedIdx : 0
      }));
    }
  };

  const handleSaveNotes = async () => {
    if (userRole !== 'INTERVIEWER' || isSavingNotes) return;
    setIsSavingNotes(true);
    setNotesError(null);
    setNotesSaved(false);
    try {
      const res = await interviewApi.updateNotes(id, notes);
      const persisted = res?.notes ?? notes;
      setSavedNotes(persisted);
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2000);
    } catch (err) {
      setNotesError(err.message || 'Failed to save notes');
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleNotesKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveNotes();
    }
  };

  if (loading) {
    return (
      <div className="loader-container">
        <div className="spinner"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-center min-h-screen">
        <div className="glass-card" style={{ textAlign: 'center' }}>
          <h2>Unable to Load Report</h2>
          <div className="alert alert-error">{error}</div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: 'auto', margin: '0 auto' }}
            onClick={() => navigate('/dashboard')}
          >
            &larr; Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!report) return null;

  const isInterviewer = userRole === 'INTERVIEWER';
  const isNotesDirty = notes !== savedNotes;
  const problemById = new Map((report.problems || []).map((p) => [p.id, p]));

  const totalSubmissions = report.stats?.submission_count ?? submissions.length;
  const acceptedSubmissions = report.stats?.accepted_count ?? submissions.filter((s) => s.status === 'Accepted').length;
  const problemsAssigned = report.stats?.problems_assigned ?? (report.problems?.length || 0);
  const problemsSolved = report.stats?.problems_solved ?? new Set(submissions.filter((s) => s.status === 'Accepted').map((s) => s.problem_id)).size;
  const passRate = report.stats?.pass_rate ?? (totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : 0);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-dark)', color: 'var(--text-main)', padding: '2rem 1.5rem' }}>
      <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Header */}
        <div
          style={{
            ...cardStyle,
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.4rem' }}>
                <h1 style={{ fontSize: '1.6rem', margin: 0 }}>{report.interview.title}</h1>
                <span className={`status-badge status-${report.interview.status.toLowerCase()}`}>
                  {report.interview.status}
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <span>Created: {new Date(report.interview.created_at || report.interview.scheduled_at).toLocaleString()}</span>
                {report.interview.started_at && (
                  <span>Started: {new Date(report.interview.started_at).toLocaleString()}</span>
                )}
                {report.interview.ended_at && (
                  <span>Ended: {new Date(report.interview.ended_at).toLocaleString()}</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                style={{
                  width: 'auto',
                  flex: '0 0 auto',
                  padding: '0.45rem 0.85rem',
                  fontSize: '0.84rem',
                  fontWeight: 500,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                &larr; Dashboard
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/interviews/${id}`)}
                style={{
                  width: 'auto',
                  flex: '0 0 auto',
                  padding: '0.45rem 0.9rem',
                  fontSize: '0.84rem',
                  whiteSpace: 'nowrap'
                }}
              >
                Open Workspace
              </button>
            </div>
          </div>

          {/* Participant Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '0.25rem' }}>Participants:</span>
            {(report.participants || []).map((p) => (
              <span
                key={p.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.22rem 0.6rem',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.8rem'
                }}
              >
                <span>{p.name || p.email}</span>
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    padding: '0.08rem 0.4rem',
                    borderRadius: '9999px',
                    backgroundColor: p.role === 'INTERVIEWER' ? 'rgba(99, 102, 241, 0.2)' : 'rgba(34, 197, 94, 0.16)',
                    color: p.role === 'INTERVIEWER' ? '#a5b4fc' : '#4ade80'
                  }}
                >
                  {p.role}
                </span>
              </span>
            ))}
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem'
          }}
        >
          <div style={cardStyle}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Status
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              {report.interview.status}
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Problems Solved / Assigned
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              {problemsSolved} <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '1rem' }}>/ {problemsAssigned}</span>
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Total Submissions
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              {totalSubmissions}
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Accepted Submissions
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: acceptedSubmissions > 0 ? '#4ade80' : 'var(--text-main)' }}>
              {acceptedSubmissions} <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '0.9rem' }}>({passRate}%)</span>
            </div>
          </div>
        </div>

        {/* Submissions & Per-Test-Case Breakdown */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Submissions & Test Case Breakdown</h2>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {submissions.length} {submissions.length === 1 ? 'submission' : 'submissions'}
            </span>
          </div>

          {submissions.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              No submissions recorded during this interview.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {submissions.map((sub) => {
                const isExpanded = expandedSubId === sub.id;
                const prob = problemById.get(sub.problem_id);
                const passed = sub.passed_count ?? sub.passed_tests ?? 0;
                const total = sub.total_count ?? sub.total_tests ?? 0;

                return (
                  <div
                    key={sub.id}
                    style={{
                      border: '1px solid var(--border-color)',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(15, 17, 26, 0.45)',
                      overflow: 'hidden'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSubmission(sub)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-main)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        cursor: 'pointer',
                        textAlign: 'left',
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {prob?.title || 'Assigned Problem'}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: '0.85rem', color: getStatusColor(sub.status) }}>
                          {sub.status}
                        </span>
                        <span style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          {passed} / {total} passed
                        </span>
                        <span
                          style={{
                            padding: '0.12rem 0.45rem',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(255, 255, 255, 0.06)',
                            color: 'var(--text-muted)',
                            fontSize: '0.75rem'
                          }}
                        >
                          {sub.language}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                        <span>{new Date(sub.created_at).toLocaleString()}</span>
                        <span>{isExpanded ? '▼' : '▶'}</span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div
                        style={{
                          padding: '0.85rem 1rem 1rem',
                          borderTop: '1px solid var(--border-color)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.9rem'
                        }}
                      >
                        <ReportTestBreakdown
                          results={sub.results}
                          selectedIdx={selectedCaseBySub[sub.id] ?? 0}
                          onSelectCase={(idx) =>
                            setSelectedCaseBySub((prev) => ({ ...prev, [sub.id]: idx }))
                          }
                        />

                        <div>
                          <strong style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block', marginBottom: '0.35rem' }}>
                            Submitted Code (Read-Only)
                          </strong>
                          <pre
                            style={{
                              backgroundColor: 'rgba(0, 0, 0, 0.4)',
                              padding: '0.75rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border-color)',
                              margin: 0,
                              whiteSpace: 'pre-wrap',
                              fontFamily: 'monospace',
                              fontSize: '0.83rem',
                              color: 'var(--text-main)',
                              maxHeight: '260px',
                              overflowY: 'auto'
                            }}
                          >
                            <code>{sub.source_code || '// Source code unavailable'}</code>
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Private Interviewer Notes (Strictly INTERVIEWER-only) */}
        {isInterviewer && (
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Interviewer Notes</h2>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  Private — only visible to interviewers
                </div>
              </div>
              <span style={{ fontSize: '0.78rem', color: isNotesDirty ? '#fbbf24' : (notesSaved ? '#4ade80' : 'var(--text-muted)') }}>
                {isSavingNotes ? 'Saving...' : isNotesDirty ? 'Unsaved changes' : notesSaved ? 'Saved' : 'All changes saved'}
              </span>
            </div>

            {notesError && (
              <div className="alert alert-error" style={{ marginBottom: '0.75rem', padding: '0.55rem 0.75rem' }}>
                {notesError}
              </div>
            )}

            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={handleNotesKeyDown}
              placeholder="Write private evaluation notes about this candidate... (Ctrl+S to save)"
              style={{
                width: '100%',
                minHeight: '150px',
                boxSizing: 'border-box',
                backgroundColor: 'rgba(15, 17, 26, 0.7)',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '6px',
                padding: '0.75rem',
                fontFamily: 'monospace',
                fontSize: '0.86rem',
                lineHeight: 1.5,
                resize: 'vertical',
                marginBottom: '0.75rem'
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveNotes}
                disabled={isSavingNotes || !isNotesDirty}
                style={{
                  width: 'auto',
                  flex: '0 0 auto',
                  padding: '0.45rem 1rem',
                  fontSize: '0.84rem'
                }}
              >
                {isSavingNotes ? 'Saving...' : 'Save Notes'}
              </button>
            </div>
          </div>
        )}

        {/* Code Snapshots */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Code Snapshots</h2>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {snapshots.length} {snapshots.length === 1 ? 'snapshot' : 'snapshots'}
            </span>
          </div>

          {snapshots.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              No code snapshots recorded.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  style={{
                    border: '1px solid var(--border-color)',
                    borderRadius: '6px',
                    padding: '0.75rem 1rem',
                    backgroundColor: 'rgba(15, 17, 26, 0.45)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <span>
                      <strong style={{ color: 'var(--text-main)' }}>{snap.trigger_type}</strong> • {snap.language}
                    </span>
                    <span>{new Date(snap.created_at).toLocaleString()}</span>
                  </div>
                  <pre
                    style={{
                      backgroundColor: 'rgba(0, 0, 0, 0.4)',
                      padding: '0.75rem',
                      borderRadius: '4px',
                      margin: 0,
                      overflowX: 'auto',
                      maxHeight: '220px',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)'
                    }}
                  >
                    <code>{snap.snapshot_content}</code>
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
