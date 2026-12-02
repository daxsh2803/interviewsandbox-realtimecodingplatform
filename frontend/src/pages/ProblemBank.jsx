import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { problemApi } from '../api/problemApi';

const STARTER_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'python', label: 'Python' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' }
];

const DIFFICULTY_FILTERS = ['ALL', 'EASY', 'MEDIUM', 'HARD'];

const EMPTY_STARTER = {
  javascript: '',
  python: '',
  cpp: '',
  java: ''
};

const compactButtonStyle = {
  width: 'auto',
  flex: '0 0 auto',
  padding: '0.45rem 0.9rem',
  fontSize: '0.86rem',
  whiteSpace: 'nowrap'
};

const secondaryCompactButtonStyle = {
  ...compactButtonStyle,
  fontWeight: 500,
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--border-color)',
  backgroundColor: 'rgba(255, 255, 255, 0.06)',
  color: 'var(--text-main)',
  cursor: 'pointer'
};

export const ProblemBank = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('ALL');

  const [showModal, setShowModal] = useState(false);
  const [editingProblem, setEditingProblem] = useState(null);
  const [title, setTitle] = useState('');
  const [difficulty, setDifficulty] = useState('EASY');
  const [description, setDescription] = useState('');
  const [starterExpanded, setStarterExpanded] = useState(false);
  const [activeStarterLang, setActiveStarterLang] = useState('javascript');
  const [starterCodeMap, setStarterCodeMap] = useState(EMPTY_STARTER);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const fetchProblems = async () => {
    setError(null);
    try {
      const data = await problemApi.getProblems();
      setProblems(data.problems || []);
    } catch (err) {
      setError(err.message || 'Failed to load problems');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProblems();
  }, []);

  const filteredProblems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return problems.filter((prob) => {
      const matchesDifficulty =
        difficultyFilter === 'ALL' || prob.difficulty === difficultyFilter;
      const matchesTitle =
        !query || (prob.title || '').toLowerCase().includes(query);
      return matchesDifficulty && matchesTitle;
    });
  }, [problems, searchQuery, difficultyFilter]);

  const openCreateModal = () => {
    setEditingProblem(null);
    setTitle('');
    setDifficulty('EASY');
    setDescription('');
    setStarterCodeMap({ ...EMPTY_STARTER });
    setStarterExpanded(false);
    setActiveStarterLang('javascript');
    setModalError(null);
    setShowModal(true);
  };

  const openEditModal = (problem) => {
    const existingStarter = problem.starter_code || {};
    const hasExistingStarter = STARTER_LANGUAGES.some(
      (l) => typeof existingStarter[l.id] === 'string' && existingStarter[l.id].trim().length > 0
    );

    setEditingProblem(problem);
    setTitle(problem.title || '');
    setDifficulty(problem.difficulty || 'EASY');
    setDescription(problem.description || '');
    setStarterCodeMap({
      javascript: existingStarter.javascript || '',
      python: existingStarter.python || '',
      cpp: existingStarter.cpp || '',
      java: existingStarter.java || ''
    });
    setStarterExpanded(hasExistingStarter);
    setActiveStarterLang('javascript');
    setModalError(null);
    setShowModal(true);
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditingProblem(null);
    setModalError(null);
  };

  const handleSaveProblem = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setModalError('Title and description are required.');
      return;
    }

    setSaving(true);
    setModalError(null);

    const sanitizedStarter = {};
    for (const lang of STARTER_LANGUAGES) {
      const code = starterCodeMap[lang.id];
      if (typeof code === 'string' && code.trim().length > 0) {
        sanitizedStarter[lang.id] = code.replace(/\r\n/g, '\n');
      }
    }

    const payload = {
      title: title.trim(),
      difficulty,
      description: description.trim()
    };

    if (editingProblem || Object.keys(sanitizedStarter).length > 0) {
      payload.starter_code = sanitizedStarter;
    }

    try {
      if (editingProblem) {
        const res = await problemApi.updateProblem(editingProblem.id, payload);
        if (res?.problem) {
          setProblems((prev) =>
            prev.map((p) => (p.id === editingProblem.id ? res.problem : p))
          );
        }
      } else {
        const res = await problemApi.createProblem(payload);
        if (res?.problem) {
          setProblems((prev) => [res.problem, ...prev]);
        }
      }
      setShowModal(false);
      setEditingProblem(null);
    } catch (err) {
      setModalError(err.message || 'Failed to save problem');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProblem = async (problemId) => {
    if (deletingId) return;
    setDeletingId(problemId);
    setError(null);
    try {
      await problemApi.deleteProblem(problemId);
      setProblems((prev) => prev.filter((p) => p.id !== problemId));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err.message || 'Failed to delete problem');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="container page-enter">
      <div style={{ padding: '2rem 0' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.5rem',
            flexWrap: 'wrap',
            gap: '1rem'
          }}
        >
          <div>
            <h1 style={{ margin: '0 0 0.35rem 0' }}>Problem Bank</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.92rem' }}>
              Browse problems or create custom coding challenges for your interviews.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              style={secondaryCompactButtonStyle}
            >
              &larr; Dashboard
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreateModal}
              style={compactButtonStyle}
            >
              + New Problem
            </button>
          </div>
        </div>

        {/* Search & Difficulty Filter Bar */}
        <div
          className="glass-card"
          style={{
            maxWidth: '100%',
            padding: '1rem 1.25rem',
            marginBottom: '1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap'
          }}
        >
          <input
            type="text"
            className="form-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search problems by title..."
            style={{ flex: '1 1 260px', maxWidth: '420px', padding: '0.55rem 0.9rem', fontSize: '0.92rem' }}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {DIFFICULTY_FILTERS.map((level) => {
              const isSelected = difficultyFilter === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => setDifficultyFilter(level)}
                  style={{
                    width: 'auto',
                    flex: '0 0 auto',
                    padding: '0.38rem 0.8rem',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: isSelected ? 'var(--primary)' : 'var(--border-color)',
                    backgroundColor: isSelected ? 'rgba(99, 102, 241, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    color: isSelected ? '#a5b4fc' : 'var(--text-muted)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div className="spinner" style={{ width: '20px', height: '20px', borderWidth: '2px' }}></div>
            <span>Loading problems...</span>
          </div>
        ) : filteredProblems.length === 0 ? (
          <div className="glass-card" style={{ maxWidth: '100%', textAlign: 'center', padding: '3rem' }}>
            <p style={{ marginBottom: '1.25rem' }}>
              {problems.length === 0
                ? 'No problems found in the problem bank.'
                : 'No problems match your current search or difficulty filter.'}
            </p>
            {problems.length === 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={openCreateModal}
                style={{ ...compactButtonStyle, margin: '0 auto' }}
              >
                + New Problem
              </button>
            )}
          </div>
        ) : (
          <div className="interview-grid">
            {filteredProblems.map((prob) => {
              const isOwned = Boolean(user?.id && prob.created_by === user.id);
              const starterKeys = Object.keys(prob.starter_code || {}).filter(
                (k) => typeof prob.starter_code[k] === 'string' && prob.starter_code[k].trim().length > 0
              );

              return (
                <div
                  key={prob.id}
                  className="glass-card"
                  style={{
                    maxWidth: '100%',
                    padding: '1.5rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '1rem'
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '0.5rem',
                        marginBottom: '0.6rem'
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-main)' }}>
                        {prob.title}
                      </h3>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                        {isOwned && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              padding: '0.15rem 0.5rem',
                              borderRadius: '9999px',
                              backgroundColor: 'rgba(99, 102, 241, 0.2)',
                              color: '#a5b4fc',
                              border: '1px solid rgba(99, 102, 241, 0.35)'
                            }}
                          >
                            Owned
                          </span>
                        )}
                        <span className={`difficulty-badge difficulty-${(prob.difficulty || 'easy').toLowerCase()}`}>
                          {prob.difficulty}
                        </span>
                      </div>
                    </div>

                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.88rem',
                        color: 'var(--text-muted)',
                        display: '-webkit-box',
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        lineHeight: 1.5
                      }}
                    >
                      {prob.description}
                    </p>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      paddingTop: '0.75rem',
                      borderTop: '1px solid var(--border-color)',
                      flexWrap: 'wrap'
                    }}
                  >
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {starterKeys.length > 0
                        ? `Starter: ${starterKeys.join(', ')}`
                        : 'Standalone stdin/stdout'}
                    </span>

                    {isOwned && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        {confirmDeleteId === prob.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={deletingId === prob.id}
                              onClick={() => handleDeleteProblem(prob.id)}
                              style={{ ...compactButtonStyle, padding: '0.32rem 0.65rem', fontSize: '0.78rem' }}
                            >
                              {deletingId === prob.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === prob.id}
                              onClick={() => setConfirmDeleteId(null)}
                              style={{ ...secondaryCompactButtonStyle, padding: '0.32rem 0.65rem', fontSize: '0.78rem' }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(prob)}
                              style={{ ...secondaryCompactButtonStyle, padding: '0.32rem 0.7rem', fontSize: '0.8rem' }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(prob.id)}
                              style={{
                                ...compactButtonStyle,
                                padding: '0.32rem 0.7rem',
                                fontSize: '0.8rem',
                                borderRadius: 'var(--radius-md)',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                                color: '#f87171',
                                cursor: 'pointer'
                              }}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showModal && (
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
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div
              className="glass-card"
              style={{
                width: '100%',
                maxWidth: '640px',
                maxHeight: '90vh',
                overflowY: 'auto',
                padding: '1.75rem'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '1.25rem'
                }}
              >
                <h3 style={{ margin: 0, fontSize: '1.3rem' }}>
                  {editingProblem ? 'Edit Problem' : 'Create Custom Problem'}
                </h3>
                <button
                  type="button"
                  onClick={closeModal}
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

              {modalError && <div className="alert alert-error">{modalError}</div>}

              <form onSubmit={handleSaveProblem}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <label className="form-label" htmlFor="problem-title">Title</label>
                    <input
                      id="problem-title"
                      type="text"
                      className="form-input"
                      placeholder="e.g. Merge Intervals"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      disabled={saving}
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="problem-difficulty">Difficulty</label>
                    <select
                      id="problem-difficulty"
                      className="form-input"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value)}
                      disabled={saving}
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    >
                      <option value="EASY">EASY</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HARD">HARD</option>
                    </select>
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <label className="form-label" htmlFor="problem-description">Description</label>
                  <textarea
                    id="problem-description"
                    className="form-input"
                    rows={5}
                    placeholder="Describe the problem statement, input/output format, and constraints..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={saving}
                    style={{ resize: 'vertical', lineHeight: 1.5 }}
                  />
                </div>

                {/* Collapsible Optional Starter Code Section */}
                <div
                  style={{
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(15, 17, 26, 0.5)',
                    marginBottom: '1.25rem',
                    overflow: 'hidden'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setStarterExpanded((prev) => !prev)}
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.9rem',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-main)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      cursor: 'pointer',
                      fontSize: '0.86rem',
                      fontWeight: 500
                    }}
                  >
                    <span>Starter Code Templates (Optional)</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {starterExpanded ? '▾ Hide' : '▸ Configure'}
                    </span>
                  </button>

                  {starterExpanded && (
                    <div style={{ padding: '0 0.9rem 0.9rem', borderTop: '1px solid var(--border-color)' }}>
                      <p style={{ margin: '0.6rem 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Provide optional starter code per language, or leave blank for standalone stdin/stdout solutions.
                      </p>
                      <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem', flexWrap: 'wrap' }}>
                        {STARTER_LANGUAGES.map((lang) => {
                          const isSelected = activeStarterLang === lang.id;
                          const hasContent = (starterCodeMap[lang.id] || '').trim().length > 0;
                          return (
                            <button
                              key={lang.id}
                              type="button"
                              onClick={() => setActiveStarterLang(lang.id)}
                              style={{
                                width: 'auto',
                                flex: '0 0 auto',
                                padding: '0.28rem 0.65rem',
                                fontSize: '0.78rem',
                                borderRadius: '4px',
                                border: '1px solid',
                                borderColor: isSelected ? 'var(--primary)' : 'var(--border-color)',
                                backgroundColor: isSelected ? 'rgba(99, 102, 241, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                                color: isSelected ? '#a5b4fc' : 'var(--text-muted)',
                                cursor: 'pointer'
                              }}
                            >
                              {lang.label}{hasContent ? ' •' : ''}
                            </button>
                          );
                        })}
                      </div>

                      <textarea
                        rows={6}
                        value={starterCodeMap[activeStarterLang] || ''}
                        onChange={(e) =>
                          setStarterCodeMap((prev) => ({
                            ...prev,
                            [activeStarterLang]: e.target.value
                          }))
                        }
                        disabled={saving}
                        placeholder={`Optional ${activeStarterLang} starter template...`}
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          backgroundColor: 'rgba(0, 0, 0, 0.35)',
                          color: 'var(--text-main)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '6px',
                          padding: '0.65rem',
                          fontFamily: 'monospace',
                          fontSize: '0.84rem',
                          lineHeight: 1.45,
                          resize: 'vertical'
                        }}
                      />
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                  <button
                    type="button"
                    onClick={closeModal}
                    disabled={saving}
                    style={secondaryCompactButtonStyle}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={saving || !title.trim() || !description.trim()}
                    style={compactButtonStyle}
                  >
                    {saving ? 'Saving...' : editingProblem ? 'Save Changes' : 'Create Problem'}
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
