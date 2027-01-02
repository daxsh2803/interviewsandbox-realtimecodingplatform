import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { Printer, ShieldAlert, ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { interviewApi } from '../api/interviewApi';
import { getSocket } from '../api/socketClient';
import { useAuth } from '../context/AuthContext';
import { CodePlayback } from '../components/CodePlayback';
import { formatDurationHuman, formatIntegrityEventDescription } from '../components/IntegrityDrawer';
import { WhiteboardCanvas } from '../components/WhiteboardCanvas';
import { AiRubricDraftPanel } from '../components/AiRubricDraftPanel';

const AI_REC_TO_DB = {
  'Strong Hire': 'STRONG_HIRE',
  Hire: 'HIRE',
  'Lean Hire': 'LEAN_HIRE',
  'No Hire': 'NO_HIRE',
  'Insufficient Evidence': 'UNDECIDED',
};

const CRITERIA = [
  { key: 'problem_solving', label: 'Problem Solving' },
  { key: 'code_quality', label: 'Code Quality' },
  { key: 'edge_cases', label: 'Edge Cases' },
  { key: 'communication', label: 'Communication' }
];

const RECOMMENDATION_STYLES = {
  STRONG_HIRE: { label: 'STRONG HIRE', color: 'var(--verdict-pass)', bg: 'var(--verdict-pass-bg)', border: 'var(--verdict-pass-border)' },
  HIRE: { label: 'HIRE', color: 'var(--accent-text)', bg: 'var(--accent-subtle)', border: 'var(--accent-border)' },
  LEAN_HIRE: { label: 'LEAN HIRE', color: 'var(--verdict-warn)', bg: 'var(--verdict-warn-bg)', border: 'var(--verdict-warn-border)' },
  NO_HIRE: { label: 'NO HIRE', color: 'var(--verdict-fail)', bg: 'var(--verdict-fail-bg)', border: 'var(--verdict-fail-border)' },
  UNDECIDED: { label: 'UNDECIDED', color: 'var(--verdict-neutral)', bg: 'var(--verdict-neutral-bg)', border: 'var(--verdict-neutral-border)' }
};

const getStatusColor = (status) => {
  if (status === 'Accepted') return 'var(--verdict-pass)';
  if (status === 'Processing') return 'var(--verdict-warn)';
  return 'var(--verdict-fail)';
};

const formatMemoryKB = (memoryBytes) => {
  if (memoryBytes === null || memoryBytes === undefined) return 'N/A';
  const kb = Number(memoryBytes);
  if (!Number.isFinite(kb)) return 'N/A';
  return kb >= 524288 ? `${Math.round(kb / 1024)} KB` : `${Math.round(kb)} KB`;
};

const formatActualDuration = (interview) => {
  if (!interview) return 'N/A';
  if (interview.started_at && interview.ended_at) {
    const ms = new Date(interview.ended_at).getTime() - new Date(interview.started_at).getTime();
    if (Number.isFinite(ms) && ms > 0) {
      return formatDurationHuman(ms);
    }
  }
  return `${interview.duration_minutes || 45}m scheduled`;
};

const cardStyle = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-lg)',
  padding: '1.25rem 1.5rem',
  boxShadow: 'var(--shadow-sm)'
};

const ReportTestBreakdown = ({ results = [], selectedIdx, onSelectCase }) => {
  if (!Array.isArray(results) || results.length === 0) {
    return (
      <div className="report-muted" style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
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
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '0.75rem',
            backgroundColor: 'var(--bg-elevated)'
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
            <span className="report-muted" style={{ color: 'var(--text-muted)', fontFamily: 'monospace', fontSize: '0.78rem' }}>
              Time: {selected.executionTimeMs != null ? `${selected.executionTimeMs} ms` : 'N/A'} | Memory:{' '}
              {formatMemoryKB(selected.memoryBytes)}
            </span>
          </div>

          {selected.isHidden ? (
            <div
              className="report-muted"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.82rem',
                padding: '0.55rem 0.7rem',
                backgroundColor: 'var(--bg-elevated)',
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
                  <strong className="report-muted" style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Input
                  </strong>
                  <pre className="report-code-block" style={{ backgroundColor: 'var(--bg-code)', border: '1px solid var(--border-subtle)', padding: '0.5rem', borderRadius: '4px', margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: '0.82rem', maxHeight: '140px', overflowY: 'auto' }}>
                    {selected.input ?? ''}
                  </pre>
                </div>

                <div style={{ minWidth: 0 }}>
                  <strong className="report-muted" style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Expected Output
                  </strong>
                  <pre className="report-code-block" style={{ backgroundColor: 'var(--bg-code)', border: '1px solid var(--border-subtle)', padding: '0.5rem', borderRadius: '4px', margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: '0.82rem', maxHeight: '140px', overflowY: 'auto' }}>
                    {selected.expectedOutput ?? ''}
                  </pre>
                </div>

                <div style={{ minWidth: 0 }}>
                  <strong className="report-muted" style={{ color: 'var(--text-muted)', fontSize: '0.76rem', display: 'block', marginBottom: '0.25rem' }}>
                    Actual Output
                  </strong>
                  <pre className="report-code-block" style={{ backgroundColor: 'var(--bg-code)', padding: '0.5rem', borderRadius: '4px', margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '0.82rem', maxHeight: '140px', overflowY: 'auto' }}>
                    {selected.actualOutput ?? ''}
                  </pre>
                </div>
              </div>

              {selected.stderr && (
                <div style={{ marginTop: '0.6rem' }}>
                  <strong style={{ color: '#f87171', fontSize: '0.78rem', display: 'block', marginBottom: '0.25rem' }}>
                    stderr / compilation output
                  </strong>
                  <pre className="report-code-block" style={{ backgroundColor: 'var(--bg-code)', padding: '0.5rem', borderRadius: '4px', margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '0.82rem', color: '#f87171', maxHeight: '140px', overflowY: 'auto' }}>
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
  const [activeProblemTabId, setActiveProblemTabId] = useState(null);
  const [integrityOpen, setIntegrityOpen] = useState(false);

  const [expandedSubId, setExpandedSubId] = useState(null);
  const [selectedCaseBySub, setSelectedCaseBySub] = useState({});

  // Editable scorecard form state on report page
  const [evalForm, setEvalForm] = useState({
    problem_solving: null,
    code_quality: null,
    edge_cases: null,
    communication: null,
    recommendation: 'UNDECIDED',
    summary_notes: ''
  });
  const [savedEvalSnapshot, setSavedEvalSnapshot] = useState('');
  const [isSavingEval, setIsSavingEval] = useState(false);
  const [evalSaved, setEvalSaved] = useState(false);
  const [evalError, setEvalError] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchReport = useCallback(async () => {
    try {
      const [reportData, subsData] = await Promise.all([
        interviewApi.getReport(id),
        interviewApi.getSubmissions(id)
      ]);
      setReport(reportData);
      setSubmissions(subsData?.submissions || []);

      const probs = reportData?.problems || [];
      if (probs.length > 0) {
        setActiveProblemTabId((prev) => (prev && probs.some((p) => p.id === prev) ? prev : probs[0].id));
      }

      const ev = reportData?.evaluation || {};
      const nextEval = {
        problem_solving: ev.problem_solving ?? null,
        code_quality: ev.code_quality ?? null,
        edge_cases: ev.edge_cases ?? null,
        communication: ev.communication ?? null,
        recommendation: ev.recommendation || 'UNDECIDED',
        summary_notes: ev.summary_notes ?? reportData?.notes ?? ''
      };
      setEvalForm(nextEval);
      setSavedEvalSnapshot(JSON.stringify(nextEval));
    } catch (err) {
      setError(err.message || 'Failed to fetch report');
    } finally {
      setLoading(false);
    }
  }, [id]);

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

  const handleSaveEvaluation = async () => {
    if (isSavingEval) return;
    setIsSavingEval(true);
    setEvalError(null);
    setEvalSaved(false);
    try {
      const res = await interviewApi.upsertEvaluation(id, evalForm);
      const ev = res?.evaluation || evalForm;
      const persisted = {
        problem_solving: ev.problem_solving ?? null,
        code_quality: ev.code_quality ?? null,
        edge_cases: ev.edge_cases ?? null,
        communication: ev.communication ?? null,
        recommendation: ev.recommendation || 'UNDECIDED',
        summary_notes: ev.summary_notes || ''
      };
      setEvalForm(persisted);
      setSavedEvalSnapshot(JSON.stringify(persisted));
      setReport((prev) => prev ? { ...prev, evaluation: ev } : prev);
      setEvalSaved(true);
      setTimeout(() => setEvalSaved(false), 2000);
    } catch (err) {
      setEvalError(err.message || 'Failed to save scorecard');
    } finally {
      setIsSavingEval(false);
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
          <h2>Unable to Load Executive Report</h2>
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

  const currentParticipant = report.participants?.find((p) => p.id === user?.id);
  if (currentParticipant && currentParticipant.role !== 'INTERVIEWER') {
    return (
      <div className="flex-center min-h-screen">
        <div className="glass-card" style={{ textAlign: 'center' }}>
          <h2>Interviewer Access Only</h2>
          <p className="alert alert-error">
            Post-interview evaluation reports, scorecards, and integrity logs are restricted to interviewers.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: 'auto', margin: '0 auto' }}
            onClick={() => navigate('/dashboard')}
          >
            &larr; Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isEvalDirty = JSON.stringify(evalForm) !== savedEvalSnapshot;
  const problems = report.problems || [];
  const activeProblem = problems.find((p) => p.id === activeProblemTabId) || problems[0] || null;
  const activeProblemSubmissions = activeProblem
    ? submissions.filter((s) => s.problem_id === activeProblem.id)
    : submissions;

  const recStyle = RECOMMENDATION_STYLES[evalForm.recommendation] || RECOMMENDATION_STYLES.UNDECIDED;
  const ratedValues = CRITERIA.map((c) => evalForm[c.key]).filter((v) => v !== null && v !== undefined);
  const averageScore = ratedValues.length > 0
    ? (ratedValues.reduce((a, b) => a + b, 0) / ratedValues.length).toFixed(1)
    : null;

  const totalSubmissions = report.stats?.submission_count ?? submissions.length;
  const acceptedSubmissions = report.stats?.accepted_count ?? submissions.filter((s) => s.status === 'Accepted').length;
  const problemsAssigned = report.stats?.problems_assigned ?? problems.length;
  const problemsSolved = report.stats?.problems_solved ?? 0;
  const passRate = report.stats?.pass_rate ?? (totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : 0);

  const integritySummary = report.integrity?.summary || {};
  const integrityEvents = report.integrity?.events || [];
  const integrityFlagsCount =
    (integritySummary.tabSwitches || 0) +
    (integritySummary.windowBlurs || 0) +
    (integritySummary.largePastes || 0);

  return (
    <div
      className="report-page"
      style={{ minHeight: '100vh', backgroundColor: 'var(--bg-dark)', color: 'var(--text-main)', padding: '2rem 1.5rem' }}
    >
      <div style={{ maxWidth: '1120px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Executive Report Header */}
        <div
          className="report-card"
          style={{
            ...cardStyle,
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                <h1 style={{ fontSize: '1.6rem', margin: 0 }}>{report.interview.title}</h1>
                <span className={`status-badge status-${report.interview.status.toLowerCase()}`}>
                  {report.interview.status}
                </span>
                <span
                  style={{
                    padding: '0.2rem 0.65rem',
                    borderRadius: '9999px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    letterSpacing: '0.03em',
                    color: recStyle.color,
                    backgroundColor: recStyle.bg,
                    border: `1px solid ${recStyle.border}`
                  }}
                >
                  {recStyle.label}
                </span>
                {averageScore && (
                  <span
                    style={{
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      backgroundColor: 'var(--accent-subtle)',
                      color: 'var(--accent-text)',
                      border: '1px solid rgba(99, 102, 241, 0.4)'
                    }}
                  >
                    Avg Score: {averageScore} / 5
                  </span>
                )}
              </div>
              <div className="report-muted" style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <span>Duration: <strong>{formatActualDuration(report.interview)}</strong></span>
                {report.interview.started_at && (
                  <span>Started: {new Date(report.interview.started_at).toLocaleString()}</span>
                )}
                {report.interview.ended_at && (
                  <span>Ended: {new Date(report.interview.ended_at).toLocaleString()}</span>
                )}
              </div>
            </div>

            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                style={{
                  width: 'auto',
                  padding: '0.45rem 0.85rem',
                  fontSize: '0.84rem',
                  fontWeight: 500,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                &larr; Dashboard
              </button>
              <button
                type="button"
                onClick={() => navigate(`/interviews/${id}`)}
                style={{
                  width: 'auto',
                  padding: '0.45rem 0.85rem',
                  fontSize: '0.84rem',
                  fontWeight: 500,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                Workspace
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.print()}
                style={{
                  width: 'auto',
                  padding: '0.45rem 0.95rem',
                  fontSize: '0.84rem',
                  whiteSpace: 'nowrap'
                }}
              >
                <Printer size={15} />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.55rem', borderTop: '1px solid var(--border-color)' }}>
            <span className="report-muted" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginRight: '0.25rem' }}>Participants:</span>
            {(report.participants || []).map((p) => (
              <span
                key={p.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.22rem 0.6rem',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--bg-elevated)',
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
                    backgroundColor: p.role === 'INTERVIEWER' ? 'var(--accent-subtle)' : 'rgba(34, 197, 94, 0.16)',
                    color: p.role === 'INTERVIEWER' ? 'var(--accent-text)' : '#4ade80'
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '1rem'
          }}
        >
          <div className="report-card" style={cardStyle}>
            <div className="report-muted" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Scorecard Average
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, color: averageScore ? 'var(--accent-text)' : 'var(--text-main)' }}>
              {averageScore ? `${averageScore} / 5.0` : 'Unrated'}
            </div>
          </div>

          <div className="report-card" style={cardStyle}>
            <div className="report-muted" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Problems Solved / Assigned
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>
              {problemsSolved} <span className="report-muted" style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '1rem' }}>/ {problemsAssigned}</span>
            </div>
          </div>

          <div className="report-card" style={cardStyle}>
            <div className="report-muted" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Accepted Submissions
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, color: acceptedSubmissions > 0 ? '#4ade80' : 'var(--text-main)' }}>
              {acceptedSubmissions} / {totalSubmissions} <span className="report-muted" style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '0.9rem' }}>({passRate}%)</span>
            </div>
          </div>

          <div className="report-card" style={cardStyle}>
            <div className="report-muted" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Integrity Flags
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, color: integrityFlagsCount > 0 ? '#fbbf24' : '#4ade80' }}>
              {integrityFlagsCount}
            </div>
          </div>
        </div>

        {/* AI Rubric Draft Panel (Interviewer-only, advisory) */}
        <AiRubricDraftPanel
          interviewId={id}
          onApplyDraft={(draft) => {
            const byKey = new Map((draft.criteria || []).map((c) => [c.key, c.score]));
            const notesSections = [draft.executive_summary || ''];
            if (draft.strengths?.length) {
              notesSections.push(`\nStrengths:\n${draft.strengths.map((s) => `- ${s}`).join('\n')}`);
            }
            if (draft.concerns?.length) {
              notesSections.push(`\nConcerns:\n${draft.concerns.map((c) => `- ${c}`).join('\n')}`);
            }
            if (draft.follow_up_questions?.length) {
              notesSections.push(`\nFollow-up Questions:\n${draft.follow_up_questions.map((q) => `- ${q}`).join('\n')}`);
            }
            setEvalForm((prev) => ({
              ...prev,
              problem_solving: byKey.has('problem_solving') ? byKey.get('problem_solving') : prev.problem_solving,
              code_quality: byKey.has('code_quality') ? byKey.get('code_quality') : prev.code_quality,
              edge_cases: byKey.has('edge_cases') ? byKey.get('edge_cases') : prev.edge_cases,
              communication: byKey.has('communication') ? byKey.get('communication') : prev.communication,
              recommendation: AI_REC_TO_DB[draft.overall_recommendation] || prev.recommendation,
              summary_notes: notesSections.join('\n').trim(),
            }));
          }}
        />

        {/* Structured Evaluation Scorecard & Private Notes */}
        <div className="report-card" style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Structured Evaluation Scorecard &amp; Notes</h2>
              <div className="report-muted" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                Interviewer-only assessment rubric and hiring recommendation
              </div>
            </div>
            <span className="no-print" style={{ fontSize: '0.78rem', color: isEvalDirty ? '#fbbf24' : (evalSaved ? '#4ade80' : 'var(--text-muted)') }}>
              {isSavingEval ? 'Saving...' : isEvalDirty ? 'Unsaved changes' : evalSaved ? 'Saved' : 'All changes saved'}
            </span>
          </div>

          {evalError && (
            <div className="alert alert-error no-print" style={{ marginBottom: '0.85rem', padding: '0.55rem 0.75rem' }}>
              {evalError}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
            {CRITERIA.map(({ key, label }) => (
              <div
                key={key}
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-elevated)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem'
                }}
              >
                <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>{label}</span>
                <div style={{ display: 'flex', gap: '0.25rem' }}>
                  {[1, 2, 3, 4, 5].map((score) => {
                    const active = evalForm[key] === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        onClick={() => setEvalForm((prev) => ({ ...prev, [key]: active ? null : score }))}
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '5px',
                          border: '1px solid',
                          borderColor: active ? 'var(--primary, #6366f1)' : 'rgba(255,255,255,0.14)',
                          backgroundColor: active ? 'var(--primary, #6366f1)' : 'rgba(255,255,255,0.04)',
                          color: active ? '#ffffff' : 'var(--text-muted)',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            <span className="report-muted" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginRight: '0.25rem' }}>
              Recommendation:
            </span>
            {Object.entries(RECOMMENDATION_STYLES).map(([recId, styleObj]) => {
              const active = evalForm.recommendation === recId;
              return (
                <button
                  key={recId}
                  type="button"
                  onClick={() => setEvalForm((prev) => ({ ...prev, recommendation: recId }))}
                  style={{
                    width: 'auto',
                    padding: '0.25rem 0.65rem',
                    borderRadius: '9999px',
                    border: '1px solid',
                    borderColor: active ? styleObj.border : 'var(--border-color)',
                    backgroundColor: active ? styleObj.bg : 'rgba(255,255,255,0.04)',
                    color: active ? styleObj.color : 'var(--text-muted)',
                    fontSize: '0.74rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer'
                  }}
                >
                  {styleObj.label}
                </button>
              );
            })}
          </div>

          <textarea
            value={evalForm.summary_notes}
            onChange={(e) => setEvalForm((prev) => ({ ...prev, summary_notes: e.target.value }))}
            placeholder="Write structured evaluation summary and hiring rationale..."
            style={{
              width: '100%',
              minHeight: '120px',
              boxSizing: 'border-box',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-main)',
              border: '1px solid var(--border-color)',
              borderRadius: '6px',
              padding: '0.75rem',
              fontFamily: 'monospace',
              fontSize: '0.85rem',
              lineHeight: 1.5,
              resize: 'vertical',
              marginBottom: '0.75rem'
            }}
          />

          <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveEvaluation}
              disabled={isSavingEval || !isEvalDirty}
              style={{
                width: 'auto',
                padding: '0.45rem 1rem',
                fontSize: '0.84rem'
              }}
            >
              {isSavingEval ? 'Saving...' : 'Save Scorecard'}
            </button>
          </div>
        </div>

        {/* Integrity Telemetry Summary & Collapsible Log */}
        <div className="report-card" style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {integrityFlagsCount > 0 ? <ShieldAlert size={18} color="#fbbf24" /> : <ShieldCheck size={18} color="#4ade80" />}
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Integrity Telemetry</h2>
            </div>

            <button
              type="button"
              className="no-print"
              onClick={() => setIntegrityOpen((prev) => !prev)}
              style={{
                width: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.35rem 0.75rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-main)',
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
            >
              <span>{integrityOpen ? 'Hide Event Log' : `Show Event Log (${integrityEvents.length})`}</span>
              {integrityOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
            <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-elevated)' }}>
              <div className="report-muted" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Tab Switches</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, color: (integritySummary.tabSwitches || 0) > 0 ? '#fbbf24' : 'var(--text-main)' }}>
                {integritySummary.tabSwitches || 0}
              </div>
            </div>
            <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-elevated)' }}>
              <div className="report-muted" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Window Focus Loss</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, color: (integritySummary.windowBlurs || 0) > 0 ? '#fbbf24' : 'var(--text-main)' }}>
                {integritySummary.windowBlurs || 0}
              </div>
            </div>
            <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-elevated)' }}>
              <div className="report-muted" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Total Time Away</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {formatDurationHuman(integritySummary.totalAwayMs || 0)}
              </div>
            </div>
            <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-elevated)' }}>
              <div className="report-muted" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Large Pastes</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, color: (integritySummary.largePastes || 0) > 0 ? '#fbbf24' : 'var(--text-main)' }}>
                {integritySummary.largePastes || 0}
              </div>
            </div>
          </div>

          {integrityOpen && (
            <div style={{ marginTop: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {integrityEvents.length === 0 ? (
                <div className="report-muted" style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  No integrity events recorded during this session.
                </div>
              ) : (
                integrityEvents.map((ev, idx) => (
                  <div
                    key={ev.id || idx}
                    style={{
                      padding: '0.5rem 0.75rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-elevated)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span>
                        <strong style={{ color: ev.event_type === 'TAB_RETURNED' ? '#94a3b8' : '#fbbf24' }}>
                          {ev.event_type}
                        </strong>{' '}
                        — {formatIntegrityEventDescription(ev)}
                      </span>
                      <span className="report-muted" style={{ color: 'var(--text-muted)' }}>
                        {new Date(ev.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    {ev.event_type === 'LARGE_PASTE' && ev.metadata?.preview && (
                      <pre className="report-code-block" style={{ margin: 0, padding: '0.4rem 0.55rem', borderRadius: '4px', backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)', fontSize: '0.74rem', whiteSpace: 'pre-wrap' }}>
                        {ev.metadata.preview}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* System Design Whiteboard Preview (shown when non-empty elements exist) */}
        {Array.isArray(report.whiteboard?.elements) && report.whiteboard.elements.length > 0 && (
          <div className="report-card" style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h2 style={{ fontSize: '1.15rem', margin: 0 }}>System Design Whiteboard</h2>
                <div className="report-muted" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  Read-only snapshot ({report.whiteboard.elements.length} diagram elements)
                </div>
              </div>
              {report.whiteboard.updated_at && (
                <span className="report-muted" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Last updated: {new Date(report.whiteboard.updated_at).toLocaleString()}
                </span>
              )}
            </div>
            <div
              style={{
                height: '320px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                overflow: 'hidden',
                backgroundColor: '#0b0d14'
              }}
            >
              <WhiteboardCanvas
                elements={report.whiteboard.elements}
                autoFit={true}
              />
            </div>
          </div>
        )}

        {/* Assigned Problems: Final Code, Submission Metrics & Code Timeline Playback */}
        <div className="report-card" style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Problem Breakdown &amp; Code Playback</h2>

            {problems.length > 0 && (
              <div className="no-print" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {problems.map((prob) => {
                  const isActive = activeProblem?.id === prob.id;
                  return (
                    <button
                      key={prob.id}
                      type="button"
                      onClick={() => setActiveProblemTabId(prob.id)}
                      style={{
                        width: 'auto',
                        padding: '0.35rem 0.8rem',
                        borderRadius: '6px',
                        border: '1px solid',
                        borderColor: isActive ? 'var(--primary, #6366f1)' : 'var(--border-color)',
                        backgroundColor: isActive ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                        color: isActive ? 'var(--accent-text)' : 'var(--text-main)',
                        fontSize: '0.82rem',
                        fontWeight: isActive ? 700 : 500,
                        cursor: 'pointer'
                      }}
                    >
                      {prob.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!activeProblem ? (
            <p className="report-muted" style={{ margin: 0, color: 'var(--text-muted)' }}>
              No problems assigned to this interview.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              {/* Problem Metrics Header */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  padding: '0.7rem 0.9rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-elevated)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '1rem' }}>{activeProblem.title}</strong>
                  <span className={`difficulty-badge difficulty-${(activeProblem.difficulty || 'easy').toLowerCase()}`}>
                    {activeProblem.difficulty}
                  </span>
                  <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', padding: '0.12rem 0.45rem', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                    {activeProblem.language}
                  </span>
                </div>

                {activeProblem.best_submission ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', fontSize: '0.82rem', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, color: getStatusColor(activeProblem.best_submission.status) }}>
                      {activeProblem.best_submission.status}
                    </span>
                    <span style={{ fontFamily: 'monospace' }}>
                      {activeProblem.best_submission.passed_count} / {activeProblem.best_submission.total_count} Passed
                    </span>
                    <span className="report-muted" style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                      Runtime: {activeProblem.best_submission.execution_time_ms != null ? `${activeProblem.best_submission.execution_time_ms} ms` : 'N/A'} | Memory: {formatMemoryKB(activeProblem.best_submission.memory_bytes)}
                    </span>
                  </div>
                ) : (
                  <span className="report-muted" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    No submissions yet
                  </span>
                )}
              </div>

              {/* Interactive Code Timeline Playback */}
              <div>
                <h3 style={{ fontSize: '0.95rem', marginBottom: '0.55rem' }}>Code Timeline Playback</h3>
                <CodePlayback interviewId={id} problemId={activeProblem.id} />
              </div>

              {/* Final Persisted Code (Syntax-Highlighted on Screen, Clean Pre Block for PDF Print) */}
              <div>
                <h3 style={{ fontSize: '0.95rem', marginBottom: '0.5rem' }}>Final Persisted Code ({activeProblem.language})</h3>
                <div
                  className="screen-only"
                  style={{
                    height: '260px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    overflow: 'hidden'
                  }}
                >
                  <Editor
                    height="100%"
                    width="100%"
                    theme="vs-dark"
                    language={activeProblem.language || 'javascript'}
                    value={activeProblem.final_code || '// No code recorded for this problem'}
                    options={{
                      readOnly: true,
                      domReadOnly: true,
                      minimap: { enabled: false },
                      fontSize: 13,
                      lineHeight: 20,
                      scrollBeyondLastLine: false,
                      wordWrap: 'on'
                    }}
                  />
                </div>
                <pre
                  className="report-code-block print-only"
                  style={{
                    backgroundColor: 'var(--bg-scrim)',
                    padding: '0.85rem 1rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'monospace',
                    fontSize: '0.83rem',
                    color: 'var(--text-main)'
                  }}
                >
                  <code>{activeProblem.final_code || '// No code recorded for this problem'}</code>
                </pre>
              </div>

              {/* Submission History Breakdown */}
              <div>
                <h3 style={{ fontSize: '0.95rem', marginBottom: '0.5rem' }}>
                  Submissions ({activeProblemSubmissions.length})
                </h3>
                {activeProblemSubmissions.length === 0 ? (
                  <p className="report-muted" style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    No submissions recorded for this problem.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {activeProblemSubmissions.map((sub) => {
                      const isExpanded = expandedSubId === sub.id;
                      const passed = sub.passed_count ?? sub.passed_tests ?? 0;
                      const total = sub.total_count ?? sub.total_tests ?? 0;

                      return (
                        <div
                          key={sub.id}
                          style={{
                            border: '1px solid var(--border-color)',
                            borderRadius: '8px',
                            backgroundColor: 'var(--bg-elevated)',
                            overflow: 'hidden'
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleSubmission(sub)}
                            style={{
                              width: '100%',
                              padding: '0.65rem 0.9rem',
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
                              <span style={{ fontWeight: 700, fontSize: '0.85rem', color: getStatusColor(sub.status) }}>
                                {sub.status}
                              </span>
                              <span style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                                {passed} / {total} passed
                              </span>
                              <span style={{ padding: '0.1rem 0.45rem', borderRadius: '4px', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                                {sub.language}
                              </span>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                              <span>{new Date(sub.created_at).toLocaleString()}</span>
                              <span className="no-print">{isExpanded ? '▼' : '▶'}</span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div style={{ padding: '0.85rem 1rem 1rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                              <ReportTestBreakdown
                                results={sub.results}
                                selectedIdx={selectedCaseBySub[sub.id] ?? 0}
                                onSelectCase={(idx) => setSelectedCaseBySub((prev) => ({ ...prev, [sub.id]: idx }))}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
