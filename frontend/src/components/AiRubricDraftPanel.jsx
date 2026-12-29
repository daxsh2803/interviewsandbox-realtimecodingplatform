import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { interviewApi } from '../api/interviewApi';

const CRITERIA_LABELS = {
  problem_solving: 'Problem Solving',
  code_quality: 'Code Quality',
  edge_cases: 'Edge Cases',
  communication: 'Communication',
};

const REC_BADGE_MAP = {
  'Strong Hire': { color: '#4ade80', bg: 'rgba(34, 197, 94, 0.2)', border: 'rgba(34, 197, 94, 0.45)' },
  Hire: { color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.45)' },
  'Lean Hire': { color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.45)' },
  'No Hire': { color: '#f87171', bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(239, 68, 68, 0.45)' },
  'Insufficient Evidence': { color: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.16)', border: 'rgba(148, 163, 184, 0.38)' },
};

const CONF_COLORS = {
  high: '#4ade80',
  medium: '#fbbf24',
  low: '#94a3b8',
};

const cardStyle = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid rgba(99, 102, 241, 0.35)',
  borderRadius: 'var(--radius-lg)',
  padding: '1.25rem 1.5rem',
  boxShadow: 'var(--shadow-md)',
};

export const AiRubricDraftPanel = ({ interviewId, onApplyDraft }) => {
  const [draft, setDraft] = useState(null);
  const [meta, setMeta] = useState({
    configured: true,
    isStale: false,
    model: 'openai/gpt-oss-20b',
    ungroundedRefsRemoved: 0,
    updatedAt: null,
    latencyMs: null,
  });
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);
  const [appliedBanner, setAppliedBanner] = useState(false);

  const loadDraft = useCallback(async () => {
    if (!interviewId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await interviewApi.getAiDraft(interviewId);
      setDraft(data?.draft || null);
      setMeta({
        configured: data?.configured !== false,
        isStale: Boolean(data?.is_stale),
        model: data?.model || 'openai/gpt-oss-20b',
        ungroundedRefsRemoved: data?.ungrounded_refs_removed ?? 0,
        updatedAt: data?.updated_at || null,
        latencyMs: null,
      });
    } catch (err) {
      setError(err.message || 'Failed to check AI rubric draft status.');
    } finally {
      setLoading(false);
    }
  }, [interviewId]);

  useEffect(() => {
    loadDraft();
  }, [loadDraft]);

  useEffect(() => {
    if (rateLimitCountdown <= 0) return;
    const timer = setInterval(() => {
      setRateLimitCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [rateLimitCountdown]);

  const handleGenerate = async () => {
    if (generating || rateLimitCountdown > 0 || !meta.configured) return;
    setGenerating(true);
    setError(null);
    setAppliedBanner(false);
    try {
      const data = await interviewApi.generateAiDraft(interviewId);
      setDraft(data?.draft || null);
      setMeta({
        configured: true,
        isStale: false,
        model: data?.model || meta.model,
        ungroundedRefsRemoved: data?.ungrounded_refs_removed ?? 0,
        updatedAt: data?.updated_at || new Date().toISOString(),
        latencyMs: data?.latency_ms ?? null,
      });
    } catch (err) {
      if (err?.status === 429) {
        const waitSec = err.retryAfterSeconds || 60;
        setRateLimitCountdown(waitSec);
        setError(`Rate limit reached. Please wait ${waitSec}s before generating another draft.`);
      } else if (err?.status === 503 && err?.data?.code === 'AI_UNAVAILABLE') {
        setMeta((prev) => ({ ...prev, configured: false }));
        setError('AI rubric drafting is not configured on this server (missing GROQ_API_KEY).');
      } else {
        setError(err.message || 'Failed to generate AI rubric draft.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleApply = () => {
    if (!draft || !onApplyDraft) return;
    onApplyDraft(draft);
    setAppliedBanner(true);
    setTimeout(() => setAppliedBanner(false), 4000);
  };

  const recStyle = draft
    ? (REC_BADGE_MAP[draft.overall_recommendation] || REC_BADGE_MAP['Insufficient Evidence'])
    : null;

  return (
    <div className="report-card" style={cardStyle}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.85rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Sparkles size={18} color="#a5b4fc" />
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>AI Rubric Draft (Human Review Required)</h2>
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.14rem 0.5rem',
                borderRadius: '9999px',
                backgroundColor: 'rgba(99, 102, 241, 0.2)',
                border: '1px solid rgba(99, 102, 241, 0.4)',
                color: '#c7d2fe',
                letterSpacing: '0.02em',
              }}
            >
              AI Draft — Advisory Only
            </span>
            <span
              className="report-muted"
              style={{
                fontSize: '0.7rem',
                fontFamily: 'monospace',
                padding: '0.12rem 0.45rem',
                borderRadius: '4px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'var(--text-muted)',
              }}
            >
              {meta.model}
            </span>
            {draft && meta.isStale && (
              <span
                className="no-print"
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  padding: '0.12rem 0.5rem',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(245, 158, 11, 0.18)',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  color: '#fbbf24',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.28rem',
                }}
              >
                <AlertTriangle size={11} />
                Session updated since draft
              </span>
            )}
          </div>
          <div className="report-muted" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            Grounded strictly in persisted session evidence, redacted submissions, code evolution, telemetry, and interviewer notes. Never auto-saves scorecard.
          </div>
        </div>

        <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, flexWrap: 'wrap' }}>
          {draft && onApplyDraft && (
            <button
              type="button"
              onClick={handleApply}
              style={{
                width: 'auto',
                padding: '0.42rem 0.85rem',
                fontSize: '0.82rem',
                fontWeight: 600,
                borderRadius: 'var(--radius-md)',
                border: '1px solid rgba(34, 197, 94, 0.45)',
                backgroundColor: 'rgba(34, 197, 94, 0.16)',
                color: '#86efac',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Apply Draft to Scorecard
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleGenerate}
            disabled={loading || generating || !meta.configured || rateLimitCountdown > 0}
            style={{
              width: 'auto',
              padding: '0.42rem 0.9rem',
              fontSize: '0.82rem',
              whiteSpace: 'nowrap',
              opacity: !meta.configured || rateLimitCountdown > 0 ? 0.55 : 1,
            }}
          >
            {draft ? <RefreshCw size={14} /> : <Sparkles size={14} />}
            <span>
              {generating
                ? 'Generating...'
                : rateLimitCountdown > 0
                  ? `Retry in ${rateLimitCountdown}s`
                  : draft
                    ? 'Regenerate Draft'
                    : 'Generate AI Draft'}
            </span>
          </button>
        </div>
      </div>

      {/* Unconfigured notice */}
      {!loading && !meta.configured && (
        <div
          className="no-print"
          style={{
            padding: '0.65rem 0.85rem',
            borderRadius: '6px',
            border: '1px solid rgba(148, 163, 184, 0.3)',
            backgroundColor: 'rgba(15, 17, 26, 0.5)',
            color: 'var(--text-muted)',
            fontSize: '0.82rem',
          }}
        >
          AI rubric drafting is not configured on this server. Set <code style={{ color: '#e2e8f0' }}>GROQ_API_KEY</code> in the backend environment to enable Groq-powered draft generation.
        </div>
      )}

      {appliedBanner && (
        <div
          className="no-print"
          style={{
            marginBottom: '0.75rem',
            padding: '0.5rem 0.75rem',
            borderRadius: '6px',
            border: '1px solid rgba(34, 197, 94, 0.4)',
            backgroundColor: 'rgba(34, 197, 94, 0.14)',
            color: '#86efac',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
          }}
        >
          <CheckCircle2 size={14} />
          Draft applied to the scorecard below (not saved yet). Review, edit if needed, and click <strong>Save Scorecard</strong>.
        </div>
      )}

      {error && (
        <div className="alert alert-error no-print" style={{ marginBottom: '0.75rem', padding: '0.55rem 0.75rem', fontSize: '0.82rem' }}>
          {error}
        </div>
      )}

      {/* Loading skeleton */}
      {(loading || generating) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', padding: '0.5rem 0' }}>
          <div style={{ height: '16px', width: '55%', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.08)' }} />
          <div style={{ height: '14px', width: '92%', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.06)' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem', marginTop: '0.35rem' }}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} style={{ height: '76px', borderRadius: '8px', backgroundColor: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-color)' }} />
            ))}
          </div>
          {generating && (
            <div style={{ fontSize: '0.78rem', color: '#a5b4fc', marginTop: '0.2rem' }}>
              Synthesizing session evidence via Groq ({meta.model})...
            </div>
          )}
        </div>
      )}

      {/* Empty state */}
      {!loading && !generating && !draft && meta.configured && (
        <div className="report-muted" style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '0.35rem 0' }}>
          No AI rubric draft generated yet for this interview. Click <strong>Generate AI Draft</strong> to synthesize an advisory scorecard grounded in recorded submissions, snapshots, telemetry, and notes.
        </div>
      )}

      {/* Rendered Draft */}
      {!loading && !generating && draft && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Summary header bar */}
          <div
            style={{
              padding: '0.85rem 1rem',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              backgroundColor: 'rgba(15, 17, 26, 0.52)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  padding: '0.18rem 0.6rem',
                  borderRadius: '9999px',
                  color: recStyle.color,
                  backgroundColor: recStyle.bg,
                  border: `1px solid ${recStyle.border}`,
                }}
              >
                {draft.overall_recommendation}
              </span>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Confidence:{' '}
                <strong style={{ color: CONF_COLORS[draft.confidence] || '#cbd5e1', textTransform: 'uppercase' }}>
                  {draft.confidence}
                </strong>
              </span>
              {meta.latencyMs !== null && (
                <span className="report-muted" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  ({(meta.latencyMs / 1000).toFixed(2)}s)
                </span>
              )}
              {meta.updatedAt && (
                <span className="report-muted" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                  Drafted: {new Date(meta.updatedAt).toLocaleString()}
                </span>
              )}
            </div>

            <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--text-main)' }}>
              {draft.executive_summary}
            </p>
          </div>

          {meta.ungroundedRefsRemoved > 0 && (
            <div style={{ fontSize: '0.76rem', color: '#fbbf24' }}>
              Notice: {meta.ungroundedRefsRemoved} ungrounded citation ID(s) returned by the model were automatically stripped during server validation.
            </div>
          )}

          {/* 4 Criteria Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.75rem' }}>
            {(draft.criteria || []).map((crit) => (
              <div
                key={crit.key}
                style={{
                  padding: '0.75rem 0.9rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'rgba(15, 17, 26, 0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.88rem' }}>{CRITERIA_LABELS[crit.key] || crit.key}</strong>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '0.1rem 0.48rem',
                      borderRadius: '5px',
                      backgroundColor: crit.score != null ? 'rgba(99, 102, 241, 0.22)' : 'rgba(148, 163, 184, 0.14)',
                      color: crit.score != null ? '#c7d2fe' : '#94a3b8',
                    }}
                  >
                    {crit.score != null ? `${crit.score} / 5` : 'N/A'}
                  </span>
                </div>

                <div style={{ fontSize: '0.81rem', lineHeight: 1.48, color: 'var(--text-muted)' }}>
                  {crit.rationale}
                </div>

                {Array.isArray(crit.evidence_refs) && crit.evidence_refs.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.15rem' }}>
                    {crit.evidence_refs.map((ref) => (
                      <span
                        key={ref}
                        style={{
                          fontSize: '0.68rem',
                          fontFamily: 'monospace',
                          padding: '0.1rem 0.4rem',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(56, 189, 248, 0.12)',
                          border: '1px solid rgba(56, 189, 248, 0.3)',
                          color: '#7dd3fc',
                        }}
                      >
                        {ref}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Strengths & Concerns */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
            <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(15, 17, 26, 0.4)' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#4ade80', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' }}>
                Strengths
              </div>
              {draft.strengths?.length ? (
                <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-main)' }}>
                  {draft.strengths.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              ) : (
                <span className="report-muted" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>None noted.</span>
              )}
            </div>

            <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(15, 17, 26, 0.4)' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' }}>
                Concerns &amp; Observations
              </div>
              {draft.concerns?.length ? (
                <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-main)' }}>
                  {draft.concerns.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              ) : (
                <span className="report-muted" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>None noted.</span>
              )}
            </div>
          </div>

          {/* Follow-up Questions & Data Limitations */}
          {(draft.follow_up_questions?.length > 0 || draft.data_limitations?.length > 0) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
              {draft.follow_up_questions?.length > 0 && (
                <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(15, 17, 26, 0.4)' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' }}>
                    Suggested Follow-Up Questions
                  </div>
                  <ol style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-main)' }}>
                    {draft.follow_up_questions.map((q, i) => <li key={i}>{q}</li>)}
                  </ol>
                </div>
              )}

              {draft.data_limitations?.length > 0 && (
                <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(15, 17, 26, 0.4)' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' }}>
                    Data Limitations
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
                    {draft.data_limitations.map((l, i) => <li key={i}>{l}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
