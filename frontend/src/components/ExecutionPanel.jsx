import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiClient } from '../api/client';
import { interviewApi } from '../api/interviewApi';
import { getSocket } from '../api/socketClient';

const getStatusColor = (status) => {
  if (status === 'Accepted') return 'var(--verdict-pass)';
  if (status === 'Time Limit Exceeded') return 'var(--verdict-warn)';
  if (status === 'Processing' || status === 'Submitting...') return 'var(--text-secondary)';
  return 'var(--verdict-fail)';
};

const getVerdictBadgeStyle = (status) => {
  if (status === 'Accepted') {
    return {
      color: 'var(--verdict-pass)',
      backgroundColor: 'var(--verdict-pass-bg)',
      borderColor: 'var(--verdict-pass-border)'
    };
  }
  if (status === 'Time Limit Exceeded') {
    return {
      color: 'var(--verdict-warn)',
      backgroundColor: 'var(--verdict-warn-bg)',
      borderColor: 'var(--verdict-warn-border)'
    };
  }
  if (status === 'Processing' || status === 'Submitting...') {
    return {
      color: 'var(--verdict-neutral)',
      backgroundColor: 'var(--verdict-neutral-bg)',
      borderColor: 'var(--verdict-neutral-border)'
    };
  }
  return {
    color: 'var(--verdict-fail)',
    backgroundColor: 'var(--verdict-fail-bg)',
    borderColor: 'var(--verdict-fail-border)'
  };
};

const formatVerdictLabel = (status) => {
  if (status === 'Time Limit Exceeded') return 'TLE';
  return status || 'Unknown';
};

const formatMemoryKB = (memoryBytes) => {
  if (memoryBytes === null || memoryBytes === undefined) return 'N/A';
  const kb = Number(memoryBytes);
  if (!Number.isFinite(kb)) return 'N/A';
  // Judge0 reports memory in KB; fall back if raw bytes > 512 MB equivalent
  return kb >= 524288 ? `${Math.round(kb / 1024)} KB` : `${Math.round(kb)} KB`;
};

const isNonFatalWarning = (status, text) => {
  if (!text || !String(text).trim()) return false;
  if (status === 'Accepted') return true;
  if (status === 'Wrong Answer' && /\bwarning:/i.test(text) && !/\berror:/i.test(text)) {
    return true;
  }
  return false;
};

const CompilerOutputBlock = ({ status, text }) => {
  const [expanded, setExpanded] = useState(false);

  if (!text || !String(text).trim()) {
    return null;
  }

  const warningOnly = isNonFatalWarning(status, text);

  if (warningOnly) {
    const lineCount = String(text).trim().split('\n').length;
    return (
      <div
        style={{
          marginTop: '0.55rem',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: '6px',
          backgroundColor: 'rgba(245, 158, 11, 0.08)',
          overflow: 'hidden'
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            padding: '0.4rem 0.65rem',
            background: 'transparent',
            border: 'none',
            color: '#fbbf24',
            fontSize: '0.8rem',
            fontWeight: 600,
            cursor: 'pointer',
            textAlign: 'left'
          }}
        >
          <span>⚠ Compiler Warnings ({lineCount} {lineCount === 1 ? 'line' : 'lines'})</span>
          <span style={{ fontSize: '0.74rem', opacity: 0.9 }}>
            {expanded ? 'Hide ▲' : 'Show ▼'}
          </span>
        </button>

        {expanded && (
          <pre
            style={{
              backgroundColor: 'var(--bg-canvas)',
              padding: '0.55rem 0.65rem',
              borderTop: '1px solid rgba(245, 158, 11, 0.25)',
              margin: 0,
              whiteSpace: 'pre-wrap',
              color: 'var(--verdict-warn)',
              fontSize: '0.8rem',
              maxHeight: '150px',
              overflowY: 'auto'
            }}
          >
            {text}
          </pre>
        )}
      </div>
    );
  }

  return (
    <div style={{ marginTop: '0.55rem' }}>
      <strong
        style={{
          color: 'var(--error-color, #ef4444)',
          fontSize: '0.82rem',
          display: 'block',
          marginBottom: '0.25rem'
        }}
      >
        stderr / compilation error:
      </strong>
      <pre
        style={{
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          padding: '0.55rem 0.65rem',
          borderRadius: '6px',
          margin: 0,
          whiteSpace: 'pre-wrap',
          color: 'var(--verdict-fail)',
          fontSize: '0.82rem',
          maxHeight: '160px',
          overflowY: 'auto'
        }}
      >
        {text}
      </pre>
    </div>
  );
};

const ExecutionMetricsBar = ({ status, passedCount, totalCount, executionTimeMs, memoryBytes, extraLabel }) => {
  const badgeStyle = getVerdictBadgeStyle(status);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.5rem',
        marginBottom: '0.7rem',
        padding: '0.45rem 0.65rem',
        borderRadius: '6px',
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        border: '1px solid var(--border-color, rgba(255,255,255,0.1))'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
        <span
          title={status}
          style={{
            padding: '0.18rem 0.55rem',
            borderRadius: '9999px',
            border: '1px solid',
            fontSize: '0.78rem',
            fontWeight: 700,
            letterSpacing: '0.02em',
            ...badgeStyle
          }}
        >
          {formatVerdictLabel(status)}
        </span>

        {totalCount !== undefined && (
          <span
            style={{
              padding: '0.16rem 0.5rem',
              borderRadius: '5px',
              backgroundColor: 'rgba(255,255,255,0.06)',
              color: passedCount === totalCount && totalCount > 0 ? '#4ade80' : 'var(--text-main)',
              fontSize: '0.78rem',
              fontWeight: 600
            }}
          >
            {passedCount} / {totalCount} Passed
          </span>
        )}

        {extraLabel && (
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {extraLabel}
          </span>
        )}
      </div>

      {(executionTimeMs != null || memoryBytes != null) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            color: 'var(--text-muted)',
            fontSize: '0.78rem',
            whiteSpace: 'nowrap'
          }}
        >
          <span>
            Runtime: <strong style={{ color: 'var(--text-main)' }}>{executionTimeMs != null ? `${executionTimeMs} ms` : 'N/A'}</strong>
          </span>
          <span>
            Memory: <strong style={{ color: 'var(--text-main)' }}>{formatMemoryKB(memoryBytes)}</strong>
          </span>
        </div>
      )}
    </div>
  );
};

const SubmissionBreakdown = ({ results, selectedIdx, onSelectCase }) => {
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  const safeIdx = Math.min(Math.max(0, selectedIdx), results.length - 1);
  const selectedResult = results[safeIdx];

  return (
    <div>
      {/* Clickable Test Case Pills */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.4rem',
          marginBottom: '0.75rem'
        }}
      >
        {results.map((res, idx) => {
          const isPass = res.status === 'Accepted';
          const isPending = res.status === 'Processing';
          const isSelected = idx === safeIdx;
          const caseNumber = res.index ?? idx + 1;
          const label = res.isHidden ? `Hidden ${caseNumber}` : `Case ${caseNumber}`;
          const icon = isPass ? '✓' : isPending ? '…' : '✗';

          const accentColor = isPass ? '#22c55e' : isPending ? '#94a3b8' : '#ef4444';
          const bgTint = isPass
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
                padding: '0.25rem 0.55rem',
                fontSize: '0.76rem',
                fontFamily: 'monospace',
                borderRadius: '4px',
                border: '1px solid',
                borderColor: isSelected ? accentColor : 'rgba(255,255,255,0.12)',
                backgroundColor: bgTint,
                color: accentColor,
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

      {/* Selected Test Case Detail */}
      {selectedResult && (
        <div
          style={{
            border: '1px solid var(--border-color, rgba(255,255,255,0.1))',
            borderRadius: '6px',
            padding: '0.65rem 0.75rem',
            backgroundColor: 'rgba(255,255,255,0.02)'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.55rem',
              fontSize: '0.8rem'
            }}
          >
            <span style={{ fontWeight: 600, color: getStatusColor(selectedResult.status) }}>
              {selectedResult.isHidden
                ? `Hidden ${selectedResult.index ?? safeIdx + 1}`
                : `Case ${selectedResult.index ?? safeIdx + 1}`}{' '}
              — {selectedResult.status}
            </span>
            <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              Time: {selectedResult.executionTimeMs != null ? `${selectedResult.executionTimeMs} ms` : 'N/A'} | Memory:{' '}
              {formatMemoryKB(selectedResult.memoryBytes)}
            </span>
          </div>

          {selectedResult.isHidden ? (
            <div
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.82rem',
                padding: '0.55rem 0.65rem',
                backgroundColor: 'var(--bg-tertiary, #1e2130)',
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
                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginBottom: '0.25rem' }}>
                    Input:
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                      flex: 1,
                      maxHeight: '130px',
                      overflowY: 'auto'
                    }}
                  >
                    {selectedResult.input ?? ''}
                  </pre>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginBottom: '0.25rem' }}>
                    Expected Output:
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                      flex: 1,
                      maxHeight: '130px',
                      overflowY: 'auto'
                    }}
                  >
                    {selectedResult.expectedOutput ?? ''}
                  </pre>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <strong style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginBottom: '0.25rem' }}>
                    Actual Output:
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                      flex: 1,
                      maxHeight: '130px',
                      overflowY: 'auto'
                    }}
                  >
                    {selectedResult.actualOutput ?? ''}
                  </pre>
                </div>
              </div>

              <CompilerOutputBlock
                status={selectedResult.status}
                text={selectedResult.stderr}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const ExecutionPanel = ({
  yDoc,
  language,
  interviewId,
  problemId,
  disabled = false,
  editorLocked = false,
  consoleHeight,
  isExpanded: controlledExpanded,
  onToggleExpand
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [executionResult, setExecutionResult] = useState(null);
  const [submissionResult, setSubmissionResult] = useState(null);
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [error, setError] = useState(null);
  const [errorStatus, setErrorStatus] = useState(null);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);
  const [activeTab, setActiveTab] = useState('run'); // 'run' or 'submit'
  const [activeConsoleTab, setActiveConsoleTab] = useState('output'); // 'output', 'input', or 'submissions'
  const [customStdin, setCustomStdin] = useState('');
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const isExecutionDisabled = disabled || editorLocked;

  // Submissions History State
  const [submissionsHistory, setSubmissionsHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const [selectedHistorySub, setSelectedHistorySub] = useState(null);
  const [selectedHistoryCaseIdx, setSelectedHistoryCaseIdx] = useState(0);

  const manualCaseSelectedRef = useRef(false);
  const currentSubmissionIdRef = useRef(null);
  const runCodeRef = useRef(null);
  const submitCodeRef = useRef(null);

  // Reset per-problem console output & selection when active problem changes
  useEffect(() => {
    setExecutionResult(null);
    setSubmissionResult(null);
    setSelectedCaseIdx(0);
    setError(null);
    setErrorStatus(null);
    setRateLimitCountdown(0);
    setSubmissionsHistory([]);
    setSelectedHistorySub(null);
    setSelectedHistoryCaseIdx(0);
    setHistoryError(null);
    manualCaseSelectedRef.current = false;
    currentSubmissionIdRef.current = null;
  }, [interviewId, problemId]);

  const fetchSubmissionsHistory = useCallback(async () => {
    if (!interviewId || !problemId) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await interviewApi.getSubmissions(interviewId, problemId);
      const list = data?.submissions || [];
      setSubmissionsHistory(list);
      setSelectedHistorySub(prev => {
        if (!prev) return null;
        return list.find(item => item.id === prev.id) || null;
      });
    } catch (err) {
      setHistoryError(err.message || 'Failed to load submissions');
    } finally {
      setHistoryLoading(false);
    }
  }, [interviewId, problemId]);

  useEffect(() => {
    if (activeConsoleTab === 'submissions' && interviewId && problemId) {
      fetchSubmissionsHistory();
    }
  }, [activeConsoleTab, interviewId, problemId, fetchSubmissionsHistory]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleExecutionUpdated = (payload) => {
      setExecutionResult(prev => ({
        ...prev,
        ...payload
      }));
      if (payload.status !== 'Processing') {
        setIsRunning(false);
      }
    };

    const handleSubmissionUpdated = (payload) => {
      if (payload.problemId && problemId && payload.problemId !== problemId) {
        return;
      }

      if (payload.submissionId && currentSubmissionIdRef.current !== payload.submissionId) {
        currentSubmissionIdRef.current = payload.submissionId;
        manualCaseSelectedRef.current = false;
      }

      setSubmissionResult(payload);

      if (Array.isArray(payload.results) && payload.results.length > 0 && !manualCaseSelectedRef.current) {
        const firstFailedIdx = payload.results.findIndex(
          r => r.status !== 'Accepted' && r.status !== 'Processing'
        );
        setSelectedCaseIdx(firstFailedIdx !== -1 ? firstFailedIdx : 0);
      }

      if (payload.status !== 'Processing') {
        setIsSubmitting(false);
        fetchSubmissionsHistory();
      }
    };

    socket.on('execution:updated', handleExecutionUpdated);
    socket.on('submission:updated', handleSubmissionUpdated);
    return () => {
      socket.off('execution:updated', handleExecutionUpdated);
      socket.off('submission:updated', handleSubmissionUpdated);
    };
  }, [problemId, fetchSubmissionsHistory]);

  useEffect(() => {
    if (rateLimitCountdown <= 0) return;
    const interval = setInterval(() => {
      setRateLimitCountdown((prev) => {
        if (prev <= 1) {
          setError(null);
          setErrorStatus(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [rateLimitCountdown]);

  const handleSelectCase = (idx) => {
    manualCaseSelectedRef.current = true;
    setSelectedCaseIdx(idx);
  };

  const handleSelectHistorySubmission = (sub) => {
    setSelectedHistorySub(sub);
    const results = sub?.results || [];
    const firstFailedIdx = results.findIndex(
      r => r.status !== 'Accepted' && r.status !== 'Processing'
    );
    setSelectedHistoryCaseIdx(firstFailedIdx !== -1 ? firstFailedIdx : 0);
  };

  const handleRunCode = async () => {
    if (!yDoc || !interviewId || !problemId) return;

    setError(null);
    setErrorStatus(null);
    setRateLimitCountdown(0);
    setIsRunning(true);
    setActiveTab('run');
    setActiveConsoleTab('output');
    setExecutionResult({
      status: 'Submitting...',
      stdin: customStdin.trim() ? customStdin : undefined,
      usedSampleTestCase: !customStdin.trim()
    });

    try {
      const sourceCode = yDoc.getText('sourceCode').toString();

      const response = await apiClient(`/interviews/${interviewId}/execute`, {
        method: 'POST',
        body: { problemId, language, sourceCode, stdin: customStdin }
      });

      setExecutionResult(prev => ({
        ...prev,
        executionId: response.executionId,
        status: response.status,
        queued: Boolean(response.queued),
        stdin: response.stdin,
        expectedOutput: response.expectedOutput,
        usedSampleTestCase: response.usedSampleTestCase
      }));
    } catch (err) {
      setError(err.message);
      setErrorStatus(err.status || null);
      if (err.status === 429) {
        setRateLimitCountdown(err.retryAfterSeconds || 10);
      }
      setIsRunning(false);
      setExecutionResult(null);
    }
  };

  const handleSubmitCode = async () => {
    if (!yDoc || !interviewId || !problemId) return;

    setError(null);
    setErrorStatus(null);
    setRateLimitCountdown(0);
    setIsSubmitting(true);
    setActiveTab('submit');
    setActiveConsoleTab('output');
    manualCaseSelectedRef.current = false;
    currentSubmissionIdRef.current = null;
    setSelectedCaseIdx(0);
    setSubmissionResult({ status: 'Submitting...' });

    try {
      const sourceCode = yDoc.getText('sourceCode').toString();

      const response = await apiClient(`/interviews/${interviewId}/problems/${problemId}/submit`, {
        method: 'POST',
        body: { language, sourceCode }
      });

      currentSubmissionIdRef.current = response.submissionId;
      setSubmissionResult(prev => {
        // Avoid overwriting a richer Socket.IO payload if it already arrived
        if (prev?.submissionId === response.submissionId && Array.isArray(prev?.results)) {
          return prev;
        }
        return {
          submissionId: response.submissionId,
          status: response.status,
          queued: Boolean(response.queued)
        };
      });
    } catch (err) {
      setError(err.message);
      setErrorStatus(err.status || null);
      if (err.status === 429) {
        setRateLimitCountdown(err.retryAfterSeconds || 10);
      }
      setIsSubmitting(false);
      setSubmissionResult(null);
    }
  };

  const hasAnyRunData = executionResult && (
    (executionResult.stdin != null && executionResult.stdin !== '') ||
    (executionResult.expectedOutput != null && executionResult.expectedOutput !== '') ||
    (executionResult.stdout != null && executionResult.stdout !== '')
  );

  runCodeRef.current = handleRunCode;
  submitCodeRef.current = handleSubmitCode;

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.repeat) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key !== 'Enter') return;
      if (isExecutionDisabled || isRunning || isSubmitting || !yDoc || !problemId) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        submitCodeRef.current?.();
      } else {
        runCodeRef.current?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [isExecutionDisabled, isRunning, isSubmitting, yDoc, problemId]);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  const runShortcutLabel = isMac ? '⌘+Enter' : 'Ctrl+Enter';
  const submitShortcutLabel = isMac ? '⌘+Shift+Enter' : 'Ctrl+Shift+Enter';

  const aggregateSubmitMetrics = React.useMemo(() => {
    const results = submissionResult?.results;
    if (!Array.isArray(results) || results.length === 0) {
      return { maxTimeMs: null, maxMemoryBytes: null };
    }
    let maxTimeMs = null;
    let maxMemoryBytes = null;
    for (const r of results) {
      if (r.executionTimeMs != null && (maxTimeMs === null || r.executionTimeMs > maxTimeMs)) {
        maxTimeMs = r.executionTimeMs;
      }
      if (r.memoryBytes != null && (maxMemoryBytes === null || r.memoryBytes > maxMemoryBytes)) {
        maxMemoryBytes = r.memoryBytes;
      }
    }
    return { maxTimeMs, maxMemoryBytes };
  }, [submissionResult]);

  const tabButtonStyle = (isActive) => ({
    width: 'auto',
    flex: '0 0 auto',
    padding: '0.35rem 0.6rem',
    fontSize: '0.78rem',
    borderRadius: 0,
    border: 'none',
    borderBottom: '2px solid',
    borderBottomColor: isActive ? 'var(--accent)' : 'transparent',
    backgroundColor: 'transparent',
    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
    fontWeight: isActive ? 600 : 500,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    transition: 'var(--transition)'
  });

  return (
    <div
      className="execution-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-secondary)',
        height: consoleHeight || (isExpanded ? '460px' : '260px'),
        minHeight: '160px',
        maxHeight: consoleHeight ? '75%' : (isExpanded ? '75%' : '50%'),
        transition: consoleHeight ? 'none' : 'height 0.2s ease-in-out'
      }}
    >
      {/* Single-Row Console Toolbar */}
      <div
        className="execution-toolbar"
        style={{
          padding: '0.4rem 0.75rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          flexWrap: 'nowrap',
          whiteSpace: 'nowrap',
          backgroundColor: 'var(--bg-surface)'
        }}
      >
        <button
          className="btn btn-secondary"
          onClick={handleRunCode}
          disabled={isExecutionDisabled || isRunning || isSubmitting || !yDoc || !problemId}
          title={editorLocked ? 'Editor is locked by interviewer' : `Run Code (${runShortcutLabel})`}
          style={{
            padding: '0.32rem 0.75rem',
            fontSize: '0.78rem',
            whiteSpace: 'nowrap',
            width: 'auto',
            flex: '0 0 auto'
          }}
        >
          <span>{isRunning ? 'Running...' : 'Run Code'}</span>
          <kbd style={{ fontSize: '0.66rem', opacity: 0.75, fontFamily: 'var(--font-mono)', fontWeight: 500 }}>
            {isMac ? '⌘↵' : 'Ctrl+↵'}
          </kbd>
        </button>

        <button
          className="btn btn-primary"
          onClick={handleSubmitCode}
          disabled={isExecutionDisabled || isRunning || isSubmitting || !yDoc || !problemId}
          title={editorLocked ? 'Editor is locked by interviewer' : `Submit Solution (${submitShortcutLabel})`}
          style={{
            padding: '0.32rem 0.75rem',
            fontSize: '0.78rem',
            whiteSpace: 'nowrap',
            width: 'auto',
            flex: '0 0 auto'
          }}
        >
          <span>{isSubmitting ? 'Evaluating...' : 'Submit'}</span>
          <kbd
            style={{
              fontSize: '0.66rem',
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              padding: '0.08rem 0.34rem',
              marginLeft: '0.15rem',
              borderRadius: '3px',
              backgroundColor: 'rgba(255, 255, 255, 0.18)',
              color: '#ffffff',
              lineHeight: 1.3
            }}
          >
            {isMac ? '⌘⇧↵' : 'Ctrl+⇧+↵'}
          </kbd>
        </button>

        {/* Separator */}
        <div style={{ width: '1px', height: '18px', backgroundColor: 'var(--border-color)', margin: '0 0.15rem', flexShrink: 0 }} />

        {/* Console View Tabs: Output | Custom Input | Submissions */}
        <div style={{ display: 'flex', gap: '0.2rem', alignItems: 'center', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setActiveConsoleTab('output')}
            style={tabButtonStyle(activeConsoleTab === 'output')}
          >
            <span>Output</span>
            {activeTab === 'submit' && submissionResult && (
              <span style={{ fontSize: '0.7rem', opacity: 0.85 }}>
                ({submissionResult.status === 'Accepted' ? '✓' : 'Submit'})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveConsoleTab('input')}
            style={tabButtonStyle(activeConsoleTab === 'input')}
            title="Configure custom stdin for execution"
          >
            <span>Custom Input</span>
            {customStdin.trim() && (
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: '#3b82f6',
                  display: 'inline-block'
                }}
                title="Custom input has text"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveConsoleTab('submissions')}
            style={tabButtonStyle(activeConsoleTab === 'submissions')}
            title="View past submissions for this problem"
          >
            <span>Submissions</span>
            {submissionsHistory.length > 0 && (
              <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>
                ({submissionsHistory.length})
              </span>
            )}
          </button>
        </div>

        {/* Expand / Collapse Button */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => (onToggleExpand ? onToggleExpand() : setInternalExpanded((prev) => !prev))}
            style={{
              width: 'auto',
              flex: '0 0 auto',
              background: 'transparent',
              border: '1px solid var(--border-color)',
              borderRadius: '4px',
              color: 'var(--text-muted)',
              padding: '0.25rem 0.5rem',
              fontSize: '0.75rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              whiteSpace: 'nowrap'
            }}
            title={isExpanded ? 'Collapse execution panel' : 'Expand execution panel'}
          >
            <span>{isExpanded ? '▼' : '▲'}</span>
            <span>{isExpanded ? 'Collapse' : 'Expand'}</span>
          </button>
        </div>
      </div>

      {/* Custom Input Tab Content */}
      {activeConsoleTab === 'input' && (
        <div
          style={{
            padding: '0.75rem 1rem',
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            overflow: 'hidden',
            boxSizing: 'border-box'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Custom Standard Input (stdin):
            </span>
            {customStdin && (
              <button
                type="button"
                onClick={() => setCustomStdin('')}
                style={{
                  background: 'none',
                  border: '1px solid var(--border-color)',
                  borderRadius: '4px',
                  color: 'var(--text-muted)',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                  padding: '0.15rem 0.5rem'
                }}
              >
                Clear
              </button>
            )}
          </div>
          <textarea
            value={customStdin}
            onChange={(e) => setCustomStdin(e.target.value)}
            placeholder="Optional custom stdin — leave blank to run with sample test case"
            style={{
              flex: 1,
              width: '100%',
              boxSizing: 'border-box',
              backgroundColor: 'var(--bg-tertiary, #1e2130)',
              color: 'var(--text-main, #e2e8f0)',
              border: '1px solid var(--border-color)',
              borderRadius: '4px',
              padding: '0.6rem 0.75rem',
              fontFamily: 'monospace',
              fontSize: '0.875rem',
              lineHeight: '1.4',
              resize: 'none'
            }}
          />
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
            This input will be supplied to your code when you click <strong>Run Code</strong>.
          </div>
        </div>
      )}

      {/* Output Tab Content */}
      {activeConsoleTab === 'output' && (
        <div className="execution-output" style={{ padding: '0.75rem 1rem', overflowY: 'auto', flex: 1, fontFamily: 'monospace', fontSize: '0.9rem' }}>
          {error && (
            <div
              style={{
                padding: '0.55rem 0.75rem',
                borderRadius: '6px',
                marginBottom: '0.6rem',
                border: '1px solid',
                borderColor: errorStatus === 429 || errorStatus === 503 ? 'rgba(245, 158, 11, 0.45)' : 'rgba(239, 68, 68, 0.45)',
                backgroundColor: errorStatus === 429 || errorStatus === 503 ? 'rgba(245, 158, 11, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                color: errorStatus === 429 || errorStatus === 503 ? 'var(--verdict-warn)' : 'var(--verdict-fail)',
                fontSize: '0.84rem'
              }}
            >
              {errorStatus === 429 && rateLimitCountdown > 0
                ? `Rate limit reached — please wait ${rateLimitCountdown}s before running again.`
                : errorStatus === 503
                  ? `Server busy: ${error}`
                  : `Error: ${error}`}
            </div>
          )}

          {!executionResult && !submissionResult && !error && (
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>
              Run or submit code to see outputs here.
            </p>
          )}

          {activeTab === 'run' && executionResult && (
            <div>
              <ExecutionMetricsBar
                status={executionResult.status}
                executionTimeMs={executionResult.executionTimeMs}
                memoryBytes={executionResult.memoryBytes}
                extraLabel={
                  executionResult.status === 'Processing' && executionResult.queued
                    ? 'Queued for execution...'
                    : (executionResult.usedSampleTestCase ? 'Sample Run' : 'Custom Run')
                }
              />

              {executionResult.status === 'Processing' && executionResult.queued && (
                <div style={{ color: '#fbbf24', fontSize: '0.8rem', marginBottom: '0.55rem' }}>
                  Queued for execution... waiting for an available runner slot.
                </div>
              )}

              {/* Responsive Horizontal Grid for Input, Expected Output, and Actual Output */}
              {hasAnyRunData && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: '0.75rem',
                    marginBottom: '0.6rem'
                  }}
                >
                  {executionResult.stdin != null && executionResult.stdin !== '' && (
                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <strong style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginBottom: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Input ({executionResult.usedSampleTestCase ? 'Sample Test Case' : 'Custom Input'}):
                      </strong>
                      <pre
                        style={{
                          backgroundColor: 'var(--bg-tertiary, #1e2130)',
                          padding: '0.5rem',
                          borderRadius: '4px',
                          margin: 0,
                          whiteSpace: 'pre-wrap',
                          color: 'var(--text-main)',
                          fontSize: '0.85rem',
                          flex: 1,
                          maxHeight: '140px',
                          overflowY: 'auto'
                        }}
                      >
                        {executionResult.stdin}
                      </pre>
                    </div>
                  )}

                  {executionResult.expectedOutput != null && executionResult.expectedOutput !== '' && (
                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <strong style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginBottom: '0.25rem', whiteSpace: 'nowrap' }}>
                        Expected Output:
                      </strong>
                      <pre
                        style={{
                          backgroundColor: 'var(--bg-tertiary, #1e2130)',
                          padding: '0.5rem',
                          borderRadius: '4px',
                          margin: 0,
                          whiteSpace: 'pre-wrap',
                          color: 'var(--text-main)',
                          fontSize: '0.85rem',
                          flex: 1,
                          maxHeight: '140px',
                          overflowY: 'auto'
                        }}
                      >
                        {executionResult.expectedOutput}
                      </pre>
                    </div>
                  )}

                  {executionResult.stdout != null && executionResult.stdout !== '' && (
                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <strong style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginBottom: '0.25rem', whiteSpace: 'nowrap' }}>
                        Actual Output (stdout):
                      </strong>
                      <pre
                        style={{
                          backgroundColor: 'var(--bg-tertiary, #1e2130)',
                          padding: '0.5rem',
                          borderRadius: '4px',
                          margin: 0,
                          whiteSpace: 'pre-wrap',
                          color: 'var(--text-main)',
                          fontSize: '0.85rem',
                          flex: 1,
                          maxHeight: '140px',
                          overflowY: 'auto'
                        }}
                      >
                        {executionResult.stdout}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* Full-width stderr / compiler warnings below grid */}
              <CompilerOutputBlock
                status={executionResult.status}
                text={executionResult.stderr}
              />
            </div>
          )}

          {activeTab === 'submit' && submissionResult && (
            <div>
              <ExecutionMetricsBar
                status={submissionResult.status}
                passedCount={submissionResult.passedCount}
                totalCount={submissionResult.totalCount}
                executionTimeMs={aggregateSubmitMetrics.maxTimeMs}
                memoryBytes={aggregateSubmitMetrics.maxMemoryBytes}
                extraLabel={
                  submissionResult.status === 'Processing' && submissionResult.queued
                    ? 'Queued for execution...'
                    : undefined
                }
              />

              {(submissionResult.status === 'Processing' || submissionResult.status === 'Submitting...') &&
                (!submissionResult.results || submissionResult.results.length === 0) && (
                  <div style={{ color: submissionResult.queued ? '#fbbf24' : 'var(--text-muted)', fontSize: '0.85rem' }}>
                    {submissionResult.queued ? 'Queued for execution... awaiting Judge0 worker slot.' : 'Evaluating test cases...'}
                  </div>
                )}

              <SubmissionBreakdown
                results={submissionResult.results}
                selectedIdx={selectedCaseIdx}
                onSelectCase={handleSelectCase}
              />
            </div>
          )}
        </div>
      )}

      {/* Submissions History Tab Content */}
      {activeConsoleTab === 'submissions' && (
        <div className="execution-output" style={{ padding: '0.75rem 1rem', overflowY: 'auto', flex: 1, fontSize: '0.85rem' }}>
          {!problemId ? (
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>
              Select a problem to view submissions.
            </p>
          ) : historyLoading && submissionsHistory.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>
              Loading submissions...
            </p>
          ) : historyError ? (
            <div style={{ color: 'var(--error-color, #ef4444)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span>Error: {historyError}</span>
              <button
                type="button"
                onClick={fetchSubmissionsHistory}
                style={{
                  width: 'auto',
                  padding: '0.2rem 0.5rem',
                  fontSize: '0.75rem',
                  border: '1px solid var(--border-color)',
                  borderRadius: '4px',
                  background: 'transparent',
                  color: 'var(--text-main)',
                  cursor: 'pointer'
                }}
              >
                Retry
              </button>
            </div>
          ) : selectedHistorySub ? (
            <div>
              {/* History Detail Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  marginBottom: '0.65rem',
                  paddingBottom: '0.45rem',
                  borderBottom: '1px solid var(--border-color, rgba(255,255,255,0.08))',
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedHistorySub(null)}
                    style={{
                      width: 'auto',
                      padding: '0.2rem 0.5rem',
                      fontSize: '0.75rem',
                      border: '1px solid var(--border-color)',
                      borderRadius: '4px',
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      color: 'var(--text-main)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    ← Back
                  </button>
                  <span style={{ fontWeight: 700, color: getStatusColor(selectedHistorySub.status) }}>
                    {selectedHistorySub.status}
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {selectedHistorySub.passed_count} / {selectedHistorySub.total_count} passed
                  </span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  {selectedHistorySub.language} • {new Date(selectedHistorySub.created_at).toLocaleString()}
                </div>
              </div>

              <SubmissionBreakdown
                results={selectedHistorySub.results}
                selectedIdx={selectedHistoryCaseIdx}
                onSelectCase={setSelectedHistoryCaseIdx}
              />

              {/* Read-Only Submitted Source Code Viewer */}
              <div style={{ marginTop: '0.75rem' }}>
                <strong style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block', marginBottom: '0.3rem' }}>
                  Submitted Code (Read-Only):
                </strong>
                <pre
                  style={{
                    backgroundColor: 'var(--bg-tertiary, #1e2130)',
                    padding: '0.6rem 0.75rem',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color, rgba(255,255,255,0.08))',
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    color: 'var(--text-main)',
                    fontFamily: 'monospace',
                    fontSize: '0.82rem',
                    maxHeight: '180px',
                    overflowY: 'auto'
                  }}
                >
                  <code>{selectedHistorySub.source_code || '// Source code unavailable'}</code>
                </pre>
              </div>
            </div>
          ) : submissionsHistory.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>
              No submissions yet for this problem.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              {submissionsHistory.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => handleSelectHistorySubmission(sub)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color, rgba(255,255,255,0.08))',
                    backgroundColor: 'var(--bg-tertiary, #1e2130)',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontSize: '0.8rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                    <span style={{ fontWeight: 700, color: getStatusColor(sub.status), minWidth: '115px' }}>
                      {sub.status}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                      {sub.passed_count} / {sub.total_count} passed
                    </span>
                    <span
                      style={{
                        padding: '0.1rem 0.4rem',
                        borderRadius: '3px',
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        color: 'var(--text-muted)',
                        fontSize: '0.74rem'
                      }}
                    >
                      {sub.language}
                    </span>
                  </div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                    {new Date(sub.created_at).toLocaleString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
