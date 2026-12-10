import React, { useState, useEffect, useCallback, useRef } from 'react';
import { interviewApi } from '../api/interviewApi';

const CRITERIA = [
  { key: 'problem_solving', label: 'Problem Solving' },
  { key: 'code_quality', label: 'Code Quality' },
  { key: 'edge_cases', label: 'Edge Cases' },
  { key: 'communication', label: 'Communication' }
];

const RECOMMENDATIONS = [
  { id: 'STRONG_HIRE', label: 'Strong Hire', color: '#4ade80', bg: 'rgba(34, 197, 94, 0.2)', border: 'rgba(34, 197, 94, 0.45)' },
  { id: 'HIRE', label: 'Hire', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.45)' },
  { id: 'LEAN_HIRE', label: 'Lean Hire', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.45)' },
  { id: 'NO_HIRE', label: 'No Hire', color: '#f87171', bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(239, 68, 68, 0.45)' },
  { id: 'UNDECIDED', label: 'Undecided', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.15)', border: 'rgba(148, 163, 184, 0.35)' }
];

const EMPTY_FORM = {
  problem_solving: null,
  code_quality: null,
  edge_cases: null,
  communication: null,
  recommendation: 'UNDECIDED',
  summary_notes: ''
};

export const InterviewerNotesDrawer = ({ isOpen, onClose, interviewId }) => {
  const [form, setForm] = useState(EMPTY_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(EMPTY_FORM));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [justSaved, setJustSaved] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const debounceRef = useRef(null);
  const formRef = useRef(form);
  formRef.current = form;

  const loadEvaluation = useCallback(async () => {
    if (!interviewId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await interviewApi.getEvaluation(interviewId);
      const ev = data?.evaluation || {};
      const nextForm = {
        problem_solving: ev.problem_solving ?? null,
        code_quality: ev.code_quality ?? null,
        edge_cases: ev.edge_cases ?? null,
        communication: ev.communication ?? null,
        recommendation: ev.recommendation || 'UNDECIDED',
        summary_notes: ev.summary_notes || ''
      };
      setForm(nextForm);
      setSavedSnapshot(JSON.stringify(nextForm));
      setHasLoaded(true);
    } catch (err) {
      setError(err.message || 'Failed to load scorecard and notes.');
    } finally {
      setLoading(false);
    }
  }, [interviewId]);

  useEffect(() => {
    if (isOpen && !hasLoaded) {
      loadEvaluation();
    }
  }, [isOpen, hasLoaded, loadEvaluation]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const persistForm = useCallback(async (payloadToSave) => {
    if (!interviewId) return;
    setSaving(true);
    setError(null);
    setJustSaved(false);
    try {
      const res = await interviewApi.upsertEvaluation(interviewId, payloadToSave);
      const ev = res?.evaluation || payloadToSave;
      const persisted = {
        problem_solving: ev.problem_solving ?? null,
        code_quality: ev.code_quality ?? null,
        edge_cases: ev.edge_cases ?? null,
        communication: ev.communication ?? null,
        recommendation: ev.recommendation || 'UNDECIDED',
        summary_notes: ev.summary_notes || ''
      };
      setSavedSnapshot(JSON.stringify(persisted));
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      setError(err.message || 'Failed to save evaluation.');
    } finally {
      setSaving(false);
    }
  }, [interviewId]);

  const scheduleAutoSave = useCallback((nextForm) => {
    if (!hasLoaded) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      persistForm(nextForm);
    }, 650);
  }, [hasLoaded, persistForm]);

  const updateField = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      scheduleAutoSave(next);
      return next;
    });
  };

  const handleManualSave = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    persistForm(formRef.current);
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleManualSave();
    }
  };

  if (!isOpen) return null;

  const isDirty = JSON.stringify(form) !== savedSnapshot;
  const ratedValues = CRITERIA.map((c) => form[c.key]).filter((v) => v !== null && v !== undefined);
  const avgScore = ratedValues.length > 0
    ? (ratedValues.reduce((a, b) => a + b, 0) / ratedValues.length).toFixed(1)
    : null;

  return (
    <aside
      aria-label="Scorecard and Notes"
      style={{
        position: 'fixed',
        top: '50px',
        right: 0,
        bottom: 0,
        width: '420px',
        maxWidth: '94vw',
        backgroundColor: 'var(--bg-surface, #1e2130)',
        borderLeft: '1px solid var(--border-color)',
        boxShadow: '-8px 0 28px rgba(0, 0, 0, 0.45)',
        zIndex: 900,
        display: 'flex',
        flexDirection: 'column',
        padding: '1.1rem 1.25rem',
        overflowY: 'auto'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          paddingBottom: '0.75rem',
          borderBottom: '1px solid var(--border-color)'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)' }}>
              Scorecard &amp; Notes
            </h3>
            {avgScore && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '0.12rem 0.45rem',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(99, 102, 241, 0.2)',
                  color: '#a5b4fc'
                }}
              >
                Avg {avgScore} / 5
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Private — only visible to interviewers
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            width: 'auto',
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            fontSize: '1.35rem',
            cursor: 'pointer',
            lineHeight: 1,
            padding: '0 0.2rem'
          }}
          title="Close scorecard drawer"
          aria-label="Close scorecard drawer"
        >
          &times;
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginTop: '0.75rem', marginBottom: 0, padding: '0.55rem 0.75rem', fontSize: '0.8rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '1rem' }}>
          Loading scorecard...
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.9rem', marginTop: '0.85rem', minHeight: 0 }}>
          {/* 1-5 Rating Rubric */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {CRITERIA.map(({ key, label }) => (
              <div
                key={key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  padding: '0.45rem 0.6rem',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(15, 17, 26, 0.5)',
                  border: '1px solid var(--border-color)'
                }}
              >
                <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-main)' }}>
                  {label}
                </span>
                <div style={{ display: 'flex', gap: '0.28rem' }}>
                  {[1, 2, 3, 4, 5].map((score) => {
                    const active = form[key] === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        onClick={() => updateField(key, active ? null : score)}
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

          {/* Hiring Recommendation Pills */}
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
              Recommendation
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {RECOMMENDATIONS.map((rec) => {
                const active = form.recommendation === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => updateField('recommendation', rec.id)}
                    style={{
                      width: 'auto',
                      padding: '0.28rem 0.6rem',
                      borderRadius: '9999px',
                      border: '1px solid',
                      borderColor: active ? rec.border : 'var(--border-color)',
                      backgroundColor: active ? rec.bg : 'rgba(255,255,255,0.04)',
                      color: active ? rec.color : 'var(--text-muted)',
                      fontSize: '0.74rem',
                      fontWeight: active ? 700 : 500,
                      cursor: 'pointer'
                    }}
                  >
                    {rec.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Summary Notes */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '140px' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
              Private Notes
            </div>
            <textarea
              value={form.summary_notes}
              onChange={(e) => updateField('summary_notes', e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Record technical observations, problem-solving signal, edge-case coverage, communication... (Auto-saves)"
              style={{
                flex: 1,
                width: '100%',
                minHeight: '130px',
                boxSizing: 'border-box',
                backgroundColor: 'rgba(15, 17, 26, 0.7)',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '6px',
                padding: '0.7rem',
                fontFamily: 'monospace',
                fontSize: '0.83rem',
                lineHeight: 1.5,
                resize: 'vertical',
                outline: 'none'
              }}
            />
          </div>
        </div>
      )}

      <div
        style={{
          marginTop: '0.85rem',
          paddingTop: '0.75rem',
          borderTop: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem'
        }}
      >
        <span style={{ fontSize: '0.76rem', color: isDirty ? '#fbbf24' : (justSaved ? '#4ade80' : 'var(--text-muted)') }}>
          {saving ? 'Saving...' : isDirty ? 'Unsaved changes' : justSaved ? 'Saved' : 'All changes saved'}
        </span>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleManualSave}
          disabled={loading || saving || !isDirty}
          style={{
            width: 'auto',
            flex: '0 0 auto',
            padding: '0.4rem 0.9rem',
            fontSize: '0.82rem',
            whiteSpace: 'nowrap'
          }}
        >
          {saving ? 'Saving...' : 'Save Scorecard'}
        </button>
      </div>
    </aside>
  );
};
