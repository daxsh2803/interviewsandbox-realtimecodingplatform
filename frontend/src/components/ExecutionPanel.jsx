import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiClient } from '../api/client';
import { interviewApi } from '../api/interviewApi';
import { getSocket } from '../api/socketClient';

const getStatusColor = (status) => {
  if (status === 'Accepted') return 'var(--success-color, #22c55e)';
  if (status === 'Processing' || status === 'Submitting...') return 'var(--text-muted)';
  return 'var(--error-color, #ef4444)';
};

const formatMemoryKB = (memoryBytes) => {
  if (!memoryBytes) return 'N/A';
  return `${Math.round(memoryBytes / 1024)} KB`;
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

              {selectedResult.stderr && (
                <div style={{ marginTop: '0.55rem' }}>
                  <strong
                    style={{
                      color: 'var(--error-color, #ef4444)',
                      fontSize: '0.8rem',
                      display: 'block',
                      marginBottom: '0.25rem'
                    }}
                  >
                    stderr / compilation error:
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      color: 'var(--error-color, #ef4444)',
                      fontSize: '0.82rem',
                      maxHeight: '140px',
                      overflowY: 'auto'
                    }}
                  >
                    {selectedResult.stderr}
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

export const ExecutionPanel = ({ yDoc, language, interviewId, problemId, disabled = false }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [executionResult, setExecutionResult] = useState(null);
  const [submissionResult, setSubmissionResult] = useState(null);
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('run'); // 'run' or 'submit'
  const [activeConsoleTab, setActiveConsoleTab] = useState('output'); // 'output', 'input', or 'submissions'
  const [customStdin, setCustomStdin] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);

  // Submissions History State
  const [submissionsHistory, setSubmissionsHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const [selectedHistorySub, setSelectedHistorySub] = useState(null);
  const [selectedHistoryCaseIdx, setSelectedHistoryCaseIdx] = useState(0);

  const manualCaseSelectedRef = useRef(false);
  const currentSubmissionIdRef = useRef(null);

  // Reset per-problem console output & selection when active problem changes
  useEffect(() => {
    setExecutionResult(null);
    setSubmissionResult(null);
    setSelectedCaseIdx(0);
    setError(null);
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
        stdin: response.stdin,
        expectedOutput: response.expectedOutput,
        usedSampleTestCase: response.usedSampleTestCase
      }));
    } catch (err) {
      setError(err.message);
      setIsRunning(false);
      setExecutionResult(null);
    }
  };

  const handleSubmitCode = async () => {
    if (!yDoc || !interviewId || !problemId) return;

    setError(null);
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
        return { submissionId: response.submissionId, status: response.status };
      });
    } catch (err) {
      setError(err.message);
      setIsSubmitting(false);
      setSubmissionResult(null);
    }
  };

  const hasAnyRunData = executionResult && (
    (executionResult.stdin != null && executionResult.stdin !== '') ||
    (executionResult.expectedOutput != null && executionResult.expectedOutput !== '') ||
    (executionResult.stdout != null && executionResult.stdout !== '')
  );

  const tabButtonStyle = (isActive) => ({
    width: 'auto',
    flex: '0 0 auto',
    padding: '0.3rem 0.55rem',
    fontSize: '0.78rem',
    borderRadius: '4px',
    border: '1px solid',
    borderColor: isActive ? 'var(--primary, #6366f1)' : 'transparent',
    backgroundColor: isActive ? 'rgba(99, 102, 241, 0.15)' : 'transparent',
    color: isActive ? 'var(--primary, #818cf8)' : 'var(--text-muted)',
    fontWeight: isActive ? 600 : 400,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem'
  });

  return (
    <div
      className="execution-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        borderTop: '1px solid var(--border-color)',
        backgroundColor: 'var(--bg-secondary)',
        height: isExpanded ? '460px' : '260px',
        minHeight: '240px',
        maxHeight: isExpanded ? '75%' : '50%',
        transition: 'height 0.2s ease-in-out'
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
          className="btn btn-primary"
          onClick={handleRunCode}
          disabled={disabled || isRunning || isSubmitting || !yDoc || !problemId}
          style={{
            padding: '0.32rem 0.75rem',
            fontSize: '0.78rem',
            whiteSpace: 'nowrap',
            width: 'auto',
            flex: '0 0 auto'
          }}
        >
          {isRunning ? 'Running...' : 'Run Code'}
        </button>

        <button
          className="btn btn-success"
          onClick={handleSubmitCode}
          disabled={disabled || isRunning || isSubmitting || !yDoc || !problemId}
          style={{
            padding: '0.32rem 0.75rem',
            fontSize: '0.78rem',
            backgroundColor: 'var(--success-color, #22c55e)',
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: (disabled || isRunning || isSubmitting || !yDoc || !problemId) ? 'not-allowed' : 'pointer',
            whiteSpace: 'nowrap',
            width: 'auto',
            flex: '0 0 auto'
          }}
        >
          {isSubmitting ? 'Evaluating...' : 'Submit'}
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
            onClick={() => setIsExpanded(!isExpanded)}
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
          {error && <div style={{ color: 'var(--error-color)', marginBottom: '0.5rem' }}>Error: {error}</div>}

          {!executionResult && !submissionResult && !error && (
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>
              Run or submit code to see outputs here.
            </p>
          )}

          {activeTab === 'run' && executionResult && (
            <div>
              {/* Compact Header Row: Status & Time/Memory */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '0.6rem',
                  paddingBottom: '0.4rem',
                  borderBottom: '1px solid var(--border-color, rgba(255,255,255,0.08))'
                }}
              >
                <div
                  style={{
                    fontWeight: 'bold',
                    fontSize: '0.9rem',
                    color: getStatusColor(executionResult.status)
                  }}
                >
                  Run Status: {executionResult.status}
                </div>

                {executionResult.executionTimeMs != null && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                    Time: {executionResult.executionTimeMs} ms | Memory: {formatMemoryKB(executionResult.memoryBytes)}
                  </div>
                )}
              </div>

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

              {/* Full-width stderr / compilation error below grid */}
              {executionResult.stderr && (
                <div style={{ marginTop: '0.4rem' }}>
                  <strong style={{ color: 'var(--error-color, #ef4444)', fontSize: '0.85rem', display: 'block', marginBottom: '0.25rem' }}>
                    stderr / compilation error:
                  </strong>
                  <pre
                    style={{
                      backgroundColor: 'var(--bg-tertiary, #1e2130)',
                      padding: '0.5rem',
                      borderRadius: '4px',
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      color: 'var(--error-color, #ef4444)',
                      fontSize: '0.85rem',
                      maxHeight: '160px',
                      overflowY: 'auto'
                    }}
                  >
                    {executionResult.stderr}
                  </pre>
                </div>
              )}
            </div>
          )}

          {activeTab === 'submit' && submissionResult && (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '0.6rem',
                  paddingBottom: '0.4rem',
                  borderBottom: '1px solid var(--border-color, rgba(255,255,255,0.08))'
                }}
              >
                <div
                  style={{
                    fontWeight: 'bold',
                    fontSize: '0.9rem',
                    color: getStatusColor(submissionResult.status)
                  }}
                >
                  Submission Verdict: {submissionResult.status}
                </div>

                {submissionResult.totalCount !== undefined && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    Tests Passed: {submissionResult.passedCount} / {submissionResult.totalCount}
                  </div>
                )}
              </div>

              {(submissionResult.status === 'Processing' || submissionResult.status === 'Submitting...') &&
                (!submissionResult.results || submissionResult.results.length === 0) && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    Evaluating test cases...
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
