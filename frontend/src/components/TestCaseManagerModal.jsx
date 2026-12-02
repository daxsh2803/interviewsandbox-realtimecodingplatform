import React, { useCallback, useEffect, useState } from 'react';
import { interviewApi } from '../api/interviewApi';

export const TestCaseManagerModal = ({
  isOpen,
  onClose,
  interviewId,
  problem,
  isCompleted = false,
  currentUserId = null
}) => {
  const [testCases, setTestCases] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [input, setInput] = useState('');
  const [expectedOutput, setExpectedOutput] = useState('');
  const [isHidden, setIsHidden] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const problemId = problem?.id;
  const isOwner = Boolean(currentUserId && problem?.created_by === currentUserId);
  const canMutate = !isCompleted && isOwner;

  const fetchTestCases = useCallback(async () => {
    if (!interviewId || !problemId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await interviewApi.getTestCases(interviewId, problemId);
      setTestCases(data.testCases || []);
    } catch (err) {
      setError(err.message || 'Failed to load test cases');
    } finally {
      setLoading(false);
    }
  }, [interviewId, problemId]);

  useEffect(() => {
    if (!isOpen || !interviewId || !problemId) return;
    setFormError(null);
    fetchTestCases();
  }, [isOpen, interviewId, problemId, fetchTestCases]);

  if (!isOpen || !problemId) return null;

  const handleAddTestCase = async (e) => {
    e.preventDefault();
    if (!canMutate || submitting) return;

    if (!input.trim() || !expectedOutput.trim()) {
      setFormError('Input and expected output are required.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await interviewApi.createTestCase(interviewId, problemId, {
        input,
        expectedOutput,
        isHidden
      });
      setInput('');
      setExpectedOutput('');
      setIsHidden(true);
      await fetchTestCases();
    } catch (err) {
      setFormError(err.message || 'Failed to add test case');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTestCase = async (testCaseId) => {
    if (!canMutate || deletingId) return;
    setDeletingId(testCaseId);
    setError(null);
    try {
      await interviewApi.deleteTestCase(interviewId, problemId, testCaseId);
      setTestCases((prev) => prev.filter((tc) => tc.id !== testCaseId));
    } catch (err) {
      setError(err.message || 'Failed to delete test case');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '1.75rem'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '1rem',
            marginBottom: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem' }}>
                Test Cases &mdash; {problem?.title || 'Active Problem'}
              </h3>
              <span
                style={{
                  fontSize: '0.74rem',
                  padding: '0.15rem 0.5rem',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  color: 'var(--text-muted)'
                }}
              >
                {testCases.length} total
              </span>
            </div>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Interviewer-only view. Hidden test case details are never exposed to candidates.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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

        {(isCompleted || !isOwner) && (
          <div
            style={{
              marginBottom: '1rem',
              padding: '0.6rem 0.85rem',
              borderRadius: '6px',
              backgroundColor: 'rgba(251, 191, 36, 0.1)',
              border: '1px solid rgba(251, 191, 36, 0.3)',
              color: '#fbbf24',
              fontSize: '0.82rem'
            }}
          >
            {isCompleted
              ? 'Interview has ended — viewing test cases in read-only mode.'
              : 'Read-only mode: only the creator of this problem can add or delete test cases.'}
          </div>
        )}

        {error && <div className="alert alert-error" style={{ marginBottom: '0.9rem', padding: '0.65rem 0.9rem' }}>{error}</div>}

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            paddingRight: '0.25rem',
            marginBottom: canMutate ? '1.1rem' : 0
          }}
        >
          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', padding: '2rem' }}>
              <div className="spinner" style={{ width: '22px', height: '22px', borderWidth: '2px' }}></div>
              <span style={{ color: 'var(--text-muted)' }}>Loading test cases...</span>
            </div>
          ) : testCases.length === 0 ? (
            <div
              style={{
                padding: '1.5rem',
                textAlign: 'center',
                border: '1px dashed var(--border-color)',
                borderRadius: '8px',
                color: 'var(--text-muted)',
                fontSize: '0.88rem'
              }}
            >
              No test cases found for this problem yet.
            </div>
          ) : (
            testCases.map((tc, idx) => (
              <div
                key={tc.id}
                style={{
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.85rem 1rem',
                  backgroundColor: 'rgba(15, 17, 26, 0.55)'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '0.6rem',
                    gap: '0.5rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-main)' }}>
                      Case #{idx + 1}
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '0.12rem 0.48rem',
                        borderRadius: '4px',
                        backgroundColor: tc.is_hidden
                          ? 'rgba(234, 179, 8, 0.16)'
                          : 'rgba(34, 197, 94, 0.16)',
                        color: tc.is_hidden ? '#facc15' : '#4ade80'
                      }}
                    >
                      {tc.is_hidden ? 'Hidden' : 'Sample'}
                    </span>
                  </div>

                  {canMutate && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTestCase(tc.id)}
                      disabled={deletingId === tc.id}
                      style={{
                        width: 'auto',
                        flex: '0 0 auto',
                        padding: '0.24rem 0.6rem',
                        fontSize: '0.76rem',
                        borderRadius: '4px',
                        border: '1px solid rgba(239, 68, 68, 0.4)',
                        backgroundColor: 'rgba(239, 68, 68, 0.14)',
                        color: '#f87171',
                        cursor: deletingId === tc.id ? 'not-allowed' : 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {deletingId === tc.id ? 'Deleting...' : 'Delete'}
                    </button>
                  )}
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '0.75rem'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                      Input
                    </strong>
                    <pre
                      style={{
                        margin: 0,
                        padding: '0.5rem',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(0, 0, 0, 0.38)',
                        color: 'var(--text-main)',
                        fontFamily: 'monospace',
                        fontSize: '0.82rem',
                        whiteSpace: 'pre-wrap',
                        maxHeight: '120px',
                        overflowY: 'auto'
                      }}
                    >
                      {tc.input}
                    </pre>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                      Expected Output
                    </strong>
                    <pre
                      style={{
                        margin: 0,
                        padding: '0.5rem',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(0, 0, 0, 0.38)',
                        color: 'var(--text-main)',
                        fontFamily: 'monospace',
                        fontSize: '0.82rem',
                        whiteSpace: 'pre-wrap',
                        maxHeight: '120px',
                        overflowY: 'auto'
                      }}
                    >
                      {tc.expected_output}
                    </pre>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {canMutate && (
          <form
            onSubmit={handleAddTestCase}
            style={{
              borderTop: '1px solid var(--border-color)',
              paddingTop: '1rem'
            }}
          >
            <h4 style={{ margin: '0 0 0.7rem 0', fontSize: '0.98rem' }}>Add Test Case</h4>

            {formError && (
              <div className="alert alert-error" style={{ marginBottom: '0.75rem', padding: '0.55rem 0.75rem' }}>
                {formError}
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '0.75rem',
                marginBottom: '0.75rem'
              }}
            >
              <div>
                <label className="form-label" htmlFor="tc-input" style={{ marginBottom: '0.3rem', fontSize: '0.8rem' }}>
                  Input
                </label>
                <textarea
                  id="tc-input"
                  rows={3}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. 2 7 11 15&#10;9"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    backgroundColor: 'rgba(15, 17, 26, 0.7)',
                    color: 'var(--text-main)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '6px',
                    padding: '0.55rem',
                    fontFamily: 'monospace',
                    fontSize: '0.83rem',
                    resize: 'vertical'
                  }}
                />
              </div>

              <div>
                <label className="form-label" htmlFor="tc-expected" style={{ marginBottom: '0.3rem', fontSize: '0.8rem' }}>
                  Expected Output
                </label>
                <textarea
                  id="tc-expected"
                  rows={3}
                  value={expectedOutput}
                  onChange={(e) => setExpectedOutput(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. 0 1"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    backgroundColor: 'rgba(15, 17, 26, 0.7)',
                    color: 'var(--text-main)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '6px',
                    padding: '0.55rem',
                    fontFamily: 'monospace',
                    fontSize: '0.83rem',
                    resize: 'vertical'
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={isHidden}
                  onChange={(e) => setIsHidden(e.target.checked)}
                  disabled={submitting}
                />
                Hidden test case (masked from candidate)
              </label>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || !input.trim() || !expectedOutput.trim()}
                style={{
                  width: 'auto',
                  flex: '0 0 auto',
                  padding: '0.45rem 1rem',
                  fontSize: '0.84rem'
                }}
              >
                {submitting ? 'Adding...' : '+ Add Test Case'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
