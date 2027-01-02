import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { problemApi } from '../api/problemApi';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { SUPPORTED_LANGUAGES, getDefaultStub } from '../config/languages';

const CODE_LANGUAGES = SUPPORTED_LANGUAGES;

const LANG_LABEL_MAP = SUPPORTED_LANGUAGES.reduce((acc, lang) => {
  acc[lang.id] = lang.label;
  return acc;
}, {});

const stripMarkdownSnippet = (text) =>
  String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const DIFFICULTY_FILTERS = ['ALL', 'EASY', 'MEDIUM', 'HARD'];

const EMPTY_CODE_MAP = SUPPORTED_LANGUAGES.reduce((acc, lang) => {
  acc[lang.id] = '';
  return acc;
}, {});

const HAS_STDIN_OR_MAIN = /(?:readFileSync|process\.stdin|readline|\binput\s*\(|sys\.stdin|\bScanner\b|BufferedReader|\bstd::cin\b|\bcin\s*>>|\bscanf\s*\(|\bint\s+main\s*\(|\bpublic\s+static\s+void\s+main\b)/i;
const LOOKS_LIKE_FUNCTION_STUB = /(?:\bfunction\b|=>|\bdef\s+|\bclass\s+\w+)/;

const getMissingDriverLanguages = (starterMap, driverMap) =>
  CODE_LANGUAGES.filter((lang) => {
    const starter = (starterMap[lang.id] || '').trim();
    const driver = (driverMap[lang.id] || '').trim();
    if (!starter || driver) return false;
    return LOOKS_LIKE_FUNCTION_STUB.test(starter) && !HAS_STDIN_OR_MAIN.test(starter);
  }).map((l) => l.label);

const createEmptyTestCase = () => ({
  key: `tc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  input: '',
  expected_output: '',
  is_hidden: false
});

const compactButtonStyle = {
  width: 'auto',
  flex: '0 0 auto',
  padding: '0.45rem 0.9rem',
  fontSize: '0.86rem',
  whiteSpace: 'nowrap'
};

const secondaryCompactButtonStyle = {
  ...compactButtonStyle,
  fontWeight: 600,
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--bg-surface)',
  color: 'var(--text-primary)',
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
  const [descriptionTab, setDescriptionTab] = useState('write'); // 'write' | 'preview'
  const [constraints, setConstraints] = useState('');
  const [starterExpanded, setStarterExpanded] = useState(true);
  const [activeStarterLang, setActiveStarterLang] = useState('javascript');
  const [starterCodeMap, setStarterCodeMap] = useState(EMPTY_CODE_MAP);
  const [driverExpanded, setDriverExpanded] = useState(false);
  const [activeDriverLang, setActiveDriverLang] = useState('javascript');
  const [driverCodeMap, setDriverCodeMap] = useState(EMPTY_CODE_MAP);
  const [testCases, setTestCases] = useState([]);
  const [loadingEditDetails, setLoadingEditDetails] = useState(false);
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
    setDescriptionTab('write');
    setConstraints('');
    setStarterCodeMap({ ...EMPTY_CODE_MAP });
    setStarterExpanded(true);
    setActiveStarterLang('javascript');
    setDriverCodeMap({ ...EMPTY_CODE_MAP });
    setDriverExpanded(false);
    setActiveDriverLang('javascript');
    setTestCases([createEmptyTestCase()]);
    setModalError(null);
    setShowModal(true);
  };

  const openEditModal = async (problem) => {
    const existingStarter = problem.starter_code || {};

    setEditingProblem(problem);
    setTitle(problem.title || '');
    setDifficulty(problem.difficulty || 'EASY');
    setDescription(problem.description || '');
    setDescriptionTab('write');
    setConstraints(problem.constraints || '');
    setStarterCodeMap({
      javascript: existingStarter.javascript || '',
      python: existingStarter.python || '',
      cpp: existingStarter.cpp || '',
      java: existingStarter.java || '',
      c: existingStarter.c || ''
    });
    setStarterExpanded(true);
    setActiveStarterLang('javascript');
    setDriverCodeMap({ ...EMPTY_CODE_MAP });
    setDriverExpanded(false);
    setActiveDriverLang('javascript');
    setTestCases([]);
    setModalError(null);
    setShowModal(true);

    setLoadingEditDetails(true);
    try {
      const detail = await problemApi.getProblemById(problem.id);
      const loadedCases = detail?.problem?.test_cases || [];
      setTestCases(
        loadedCases.map((tc, idx) => ({
          key: tc.id || `tc-loaded-${idx}`,
          input: tc.input || '',
          expected_output: tc.expected_output || '',
          is_hidden: Boolean(tc.is_hidden)
        }))
      );
      if (detail?.problem?.constraints !== undefined) {
        setConstraints(detail.problem.constraints || '');
      }
      if (detail?.problem?.driver_code && typeof detail.problem.driver_code === 'object') {
        const dc = detail.problem.driver_code;
        setDriverCodeMap({
          javascript: dc.javascript || '',
          python: dc.python || '',
          cpp: dc.cpp || '',
          java: dc.java || '',
          c: dc.c || ''
        });
        const hasDriver = CODE_LANGUAGES.some(
          (l) => typeof dc[l.id] === 'string' && dc[l.id].trim().length > 0
        );
        if (hasDriver) setDriverExpanded(true);
      }
    } catch (err) {
      setModalError(err.message || 'Could not load existing test cases.');
    } finally {
      setLoadingEditDetails(false);
    }
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditingProblem(null);
    setModalError(null);
  };

  const handleAddTestCase = () => {
    setTestCases((prev) => [...prev, createEmptyTestCase()]);
  };

  const handleUpdateTestCase = (key, field, value) => {
    setTestCases((prev) =>
      prev.map((tc) => (tc.key === key ? { ...tc, [field]: value } : tc))
    );
  };

  const handleRemoveTestCase = (key) => {
    setTestCases((prev) => prev.filter((tc) => tc.key !== key));
  };

  const handleSaveProblem = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setModalError('Title and description are required.');
      return;
    }

    const sanitizedTestCases = [];
    for (let i = 0; i < testCases.length; i++) {
      const tc = testCases[i];
      const hasInput = tc.input.trim().length > 0;
      const hasOutput = tc.expected_output.trim().length > 0;
      if (!hasInput && !hasOutput) {
        continue; // ignore completely blank trailing rows
      }
      if (!hasInput || !hasOutput) {
        setModalError(`Test case ${i + 1} requires both stdin input and expected output.`);
        return;
      }
      sanitizedTestCases.push({
        input: tc.input.replace(/\r\n/g, '\n'),
        expected_output: tc.expected_output.replace(/\r\n/g, '\n'),
        is_hidden: Boolean(tc.is_hidden)
      });
    }

    setSaving(true);
    setModalError(null);

    const sanitizedStarter = {};
    for (const lang of CODE_LANGUAGES) {
      const code = starterCodeMap[lang.id];
      if (typeof code === 'string' && code.trim().length > 0) {
        sanitizedStarter[lang.id] = code.replace(/\r\n/g, '\n');
      }
    }

    const sanitizedDriver = {};
    for (const lang of CODE_LANGUAGES) {
      const code = driverCodeMap[lang.id];
      if (typeof code === 'string' && code.trim().length > 0) {
        sanitizedDriver[lang.id] = code.replace(/\r\n/g, '\n');
      }
    }

    const payload = {
      title: title.trim(),
      difficulty,
      description: description.trim(),
      constraints: constraints.trim()
    };

    if (editingProblem || Object.keys(sanitizedStarter).length > 0) {
      payload.starter_code = sanitizedStarter;
    }

    if (editingProblem || Object.keys(sanitizedDriver).length > 0) {
      payload.driver_code = sanitizedDriver;
    }

    if (editingProblem || sanitizedTestCases.length > 0) {
      payload.test_cases = sanitizedTestCases;
    }

    try {
      if (editingProblem) {
        await problemApi.updateProblem(editingProblem.id, payload);
      } else {
        await problemApi.createProblem(payload);
      }
      await fetchProblems();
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
              Browse problems or create custom coding challenges with starter code and test cases.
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
              + Create Problem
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
                    borderColor: isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
                    backgroundColor: isSelected ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                    color: isSelected ? 'var(--accent-text)' : 'var(--text-secondary)',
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
                + Create Problem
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
                              backgroundColor: 'var(--accent-subtle)',
                              color: 'var(--accent-text)',
                              border: '1px solid var(--accent-border)'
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
                        fontSize: '0.86rem',
                        color: 'var(--text-secondary)',
                        display: '-webkit-box',
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        lineHeight: 1.5
                      }}
                    >
                      {stripMarkdownSnippet(prob.description)}
                    </p>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      paddingTop: '0.75rem',
                      borderTop: '1px solid var(--border-subtle)',
                      flexWrap: 'wrap'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.3rem' }}>
                      {starterKeys.length > 0 ? (
                        starterKeys
                          .sort((a, b) => (LANG_LABEL_MAP[a] || a).localeCompare(LANG_LABEL_MAP[b] || b))
                          .map((langKey) => (
                            <span
                              key={langKey}
                              style={{
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.68rem',
                                padding: '0.1rem 0.42rem',
                                borderRadius: '4px',
                                backgroundColor: 'var(--bg-elevated)',
                                border: '1px solid var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              {LANG_LABEL_MAP[langKey] || langKey}
                            </span>
                          ))
                      ) : (
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                          Standalone stdin/stdout
                        </span>
                      )}
                    </div>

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
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--verdict-fail-border)',
                                backgroundColor: 'var(--verdict-fail-bg)',
                                color: 'var(--verdict-fail)',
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
            className="modal-scrim"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div
              className="modal-panel"
              style={{
                width: '100%',
                maxWidth: '780px',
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
                  {editingProblem ? 'Edit Custom Problem' : 'Create Custom Problem'}
                </h3>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close modal"
                  style={{
                    width: 'auto',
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
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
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

                {/* Description with Write / Preview Toggle */}
                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <label className="form-label" htmlFor="problem-description" style={{ margin: 0 }}>
                      Description (Markdown)
                    </label>
                    <div style={{ display: 'flex', gap: '0.3rem' }}>
                      {['write', 'preview'].map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setDescriptionTab(tab)}
                          style={{
                            width: 'auto',
                            padding: '0.2rem 0.6rem',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            borderRadius: '4px',
                            border: '1px solid',
                            borderColor: descriptionTab === tab ? 'var(--accent-border)' : 'var(--border-subtle)',
                            backgroundColor: descriptionTab === tab ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                            color: descriptionTab === tab ? 'var(--accent-text)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                            textTransform: 'capitalize'
                          }}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>
                  </div>

                  {descriptionTab === 'write' ? (
                    <textarea
                      id="problem-description"
                      className="form-input"
                      rows={5}
                      placeholder="Describe the problem statement, input/output format, and examples..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      disabled={saving}
                      style={{ resize: 'vertical', lineHeight: 1.5 }}
                    />
                  ) : (
                    <div
                      style={{
                        minHeight: '126px',
                        padding: '0.75rem 0.9rem',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-elevated)'
                      }}
                    >
                      <MarkdownRenderer content={description} emptyText="Nothing to preview yet." />
                    </div>
                  )}
                </div>

                {/* Optional Constraints */}
                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <label className="form-label" htmlFor="problem-constraints">Constraints (Optional)</label>
                  <textarea
                    id="problem-constraints"
                    className="form-input"
                    rows={2}
                    placeholder="e.g. 1 <= nums.length <= 10^5"
                    value={constraints}
                    onChange={(e) => setConstraints(e.target.value)}
                    disabled={saving}
                    style={{ resize: 'vertical', fontFamily: 'monospace', fontSize: '0.84rem' }}
                  />
                </div>

                {/* Starter Code Templates */}
                <div
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-elevated)',
                    marginBottom: '1.15rem',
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
                      <div style={{ display: 'flex', gap: '0.4rem', margin: '0.6rem 0', flexWrap: 'wrap' }}>
                        {CODE_LANGUAGES.map((lang) => {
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
                                borderColor: isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
                                backgroundColor: isSelected ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                                color: isSelected ? 'var(--accent-text)' : 'var(--text-secondary)',
                                cursor: 'pointer'
                              }}
                            >
                              {lang.label}{hasContent ? ' •' : ''}
                            </button>
                          );
                        })}
                      </div>

                      <textarea
                        rows={5}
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
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '6px',
                          padding: '0.65rem',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.82rem',
                          lineHeight: 1.5,
                          resize: 'vertical'
                        }}
                      />
                      {!(starterCodeMap[activeStarterLang] || '').trim() && (
                        <div style={{ marginTop: '0.4rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          No starter template set for {activeStarterLang} — candidates switching to {activeStarterLang} will receive a minimal comment stub (<code>{getDefaultStub(activeStarterLang).trim()}</code>), never another language&apos;s code.
                        </div>
                      )}
                      {(() => {
                        const missingDrivers = getMissingDriverLanguages(starterCodeMap, driverCodeMap);
                        if (missingDrivers.length === 0) return null;
                        return (
                          <div
                            style={{
                              marginTop: '0.55rem',
                              padding: '0.55rem 0.75rem',
                              borderRadius: '6px',
                              border: '1px solid var(--verdict-warn-border)',
                              backgroundColor: 'var(--verdict-warn-bg)',
                              color: 'var(--verdict-warn)',
                              fontSize: '0.78rem',
                              lineHeight: 1.5
                            }}
                          >
                            <strong>Note:</strong> {missingDrivers.join(', ')} {missingDrivers.length === 1 ? 'defines' : 'define'} a function/class starter stub without a matching <strong>Hidden Driver Code</strong> harness. Without a driver, code runs directly against <code>stdin</code>/<code>stdout</code> (no auto-wrapper is injected), so candidates will need to read stdin and print output unless you add a hidden driver below.
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Collapsible Hidden Driver Code (Judge0 Harness — Optional) */}
                <div
                  style={{
                    border: '1px solid var(--verdict-warn-border)',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--verdict-warn-bg)',
                    marginBottom: '1.15rem',
                    overflow: 'hidden'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setDriverExpanded((prev) => !prev)}
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.9rem',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--verdict-warn)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      cursor: 'pointer',
                      fontSize: '0.86rem',
                      fontWeight: 600
                    }}
                  >
                    <span>Hidden Driver Code (Judge0 Harness — Optional)</span>
                    <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      {driverExpanded ? '▾ Hide' : '▸ Configure'}
                    </span>
                  </button>

                  {driverExpanded && (
                    <div style={{ padding: '0 0.9rem 0.9rem', borderTop: '1px solid var(--verdict-warn-border)' }}>
                      <p style={{ margin: '0.6rem 0', fontSize: '0.77rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                        Never shown to candidates. Include <code style={{ color: 'var(--verdict-warn)' }}>{'{{USER_CODE}}'}</code> where candidate code should be injected (recommended so C++/Java headers and <code style={{ color: 'var(--verdict-warn)' }}>main()</code> wrap cleanly). If omitted, driver code is appended below the candidate&apos;s code. Standalone scripts reading stdin or defining <code style={{ color: 'var(--verdict-warn)' }}>main()</code> bypass driver wrapping automatically.
                      </p>
                      <div style={{ display: 'flex', gap: '0.4rem', margin: '0.5rem 0 0.6rem', flexWrap: 'wrap' }}>
                        {CODE_LANGUAGES.map((lang) => {
                          const isSelected = activeDriverLang === lang.id;
                          const hasContent = (driverCodeMap[lang.id] || '').trim().length > 0;
                          return (
                            <button
                              key={lang.id}
                              type="button"
                              onClick={() => setActiveDriverLang(lang.id)}
                              style={{
                                width: 'auto',
                                flex: '0 0 auto',
                                padding: '0.28rem 0.65rem',
                                fontSize: '0.78rem',
                                borderRadius: '4px',
                                border: '1px solid',
                                borderColor: isSelected ? 'var(--verdict-warn-border)' : 'var(--border-subtle)',
                                backgroundColor: isSelected ? 'var(--bg-surface)' : 'transparent',
                                color: isSelected ? 'var(--verdict-warn)' : 'var(--text-secondary)',
                                fontWeight: isSelected ? 600 : 500,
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
                        value={driverCodeMap[activeDriverLang] || ''}
                        onChange={(e) =>
                          setDriverCodeMap((prev) => ({
                            ...prev,
                            [activeDriverLang]: e.target.value
                          }))
                        }
                        disabled={saving}
                        placeholder={`Optional hidden ${activeDriverLang} driver harness using {{USER_CODE}}...`}
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--verdict-warn-border)',
                          borderRadius: '6px',
                          padding: '0.65rem',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.82rem',
                          lineHeight: 1.5,
                          resize: 'vertical'
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* Dynamic Test Cases Builder */}
                <div
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-elevated)',
                    padding: '0.85rem 0.95rem',
                    marginBottom: '1.25rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <strong style={{ fontSize: '0.88rem' }}>Test Cases ({testCases.length})</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        Public cases are shown to candidates; hidden cases remain strictly redacted.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddTestCase}
                      disabled={saving}
                      style={{ ...secondaryCompactButtonStyle, padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                    >
                      + Add Test Case
                    </button>
                  </div>

                  {loadingEditDetails ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Loading test cases...</div>
                  ) : testCases.length === 0 ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      No test cases added yet. Click &ldquo;+ Add Test Case&rdquo; to add sample or hidden cases.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {testCases.map((tc, idx) => (
                        <div
                          key={tc.key}
                          style={{
                            padding: '0.65rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.5rem'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: tc.is_hidden ? 'var(--verdict-warn)' : 'var(--verdict-pass)' }}>
                              Case {idx + 1} ({tc.is_hidden ? 'Hidden' : 'Public'})
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={tc.is_hidden}
                                  onChange={(e) => handleUpdateTestCase(tc.key, 'is_hidden', e.target.checked)}
                                  disabled={saving}
                                />
                                Hidden
                              </label>
                              <button
                                type="button"
                                onClick={() => handleRemoveTestCase(tc.key)}
                                disabled={saving}
                                style={{
                                  width: 'auto',
                                  background: 'none',
                                  border: 'none',
                                  color: '#f87171',
                                  fontSize: '0.76rem',
                                  cursor: 'pointer'
                                }}
                              >
                                Remove
                              </button>
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.55rem' }}>
                            <div>
                              <label style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>
                                stdin
                              </label>
                              <textarea
                                rows={2}
                                value={tc.input}
                                onChange={(e) => handleUpdateTestCase(tc.key, 'input', e.target.value)}
                                disabled={saving}
                                placeholder="e.g. 2 7 11 15&#10;9"
                                style={{
                                  width: '100%',
                                  boxSizing: 'border-box',
                                  backgroundColor: 'var(--bg-elevated)',
                                  color: 'var(--text-primary)',
                                  border: '1px solid var(--border-subtle)',
                                  borderRadius: '4px',
                                  padding: '0.4rem 0.5rem',
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: '0.8rem',
                                  resize: 'vertical'
                                }}
                              />
                            </div>
                            <div>
                              <label style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.2rem' }}>
                                expected_output
                              </label>
                              <textarea
                                rows={2}
                                value={tc.expected_output}
                                onChange={(e) => handleUpdateTestCase(tc.key, 'expected_output', e.target.value)}
                                disabled={saving}
                                placeholder="e.g. 0 1"
                                style={{
                                  width: '100%',
                                  boxSizing: 'border-box',
                                  backgroundColor: 'var(--bg-elevated)',
                                  color: 'var(--text-primary)',
                                  border: '1px solid var(--border-subtle)',
                                  borderRadius: '4px',
                                  padding: '0.4rem 0.5rem',
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: '0.8rem',
                                  resize: 'vertical'
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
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
