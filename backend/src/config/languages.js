/**
 * Canonical supported-language registry (Backend).
 * Keep aligned with frontend/src/config/languages.js.
 */

const SUPPORTED_LANGUAGES = [
  {
    id: 'javascript',
    label: 'JavaScript',
    monacoId: 'javascript',
    judge0Id: 63,
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'python',
    label: 'Python',
    monacoId: 'python',
    judge0Id: 71,
    commentPrefix: '#',
    defaultStub: '# Write your solution here\n',
  },
  {
    id: 'java',
    label: 'Java',
    monacoId: 'java',
    judge0Id: 62,
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'cpp',
    label: 'C++',
    monacoId: 'cpp',
    judge0Id: 54,
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'c',
    label: 'C',
    monacoId: 'c',
    judge0Id: 50,
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
];

const LANGUAGE_IDS = SUPPORTED_LANGUAGES.map((l) => l.id);

const JUDGE0_LANGUAGE_MAP = SUPPORTED_LANGUAGES.reduce((acc, lang) => {
  acc[lang.id] = lang.judge0Id;
  return acc;
}, {});

const DEFAULT_STUBS = SUPPORTED_LANGUAGES.reduce((acc, lang) => {
  acc[lang.id] = lang.defaultStub;
  return acc;
}, {});

const normalizeLanguageId = (raw) => {
  const lang = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (lang === 'js') return 'javascript';
  if (lang === 'py') return 'python';
  if (lang === 'c++') return 'cpp';
  return lang;
};

const isSupportedLanguage = (raw) => LANGUAGE_IDS.includes(normalizeLanguageId(raw));

const getDefaultStub = (raw) => {
  const id = normalizeLanguageId(raw);
  return DEFAULT_STUBS[id] || '// Write your solution here\n';
};

module.exports = {
  SUPPORTED_LANGUAGES,
  LANGUAGE_IDS,
  JUDGE0_LANGUAGE_MAP,
  DEFAULT_STUBS,
  normalizeLanguageId,
  isSupportedLanguage,
  getDefaultStub,
};
