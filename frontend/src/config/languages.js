/**
 * Canonical supported-language registry (Frontend).
 * Keep aligned with backend/src/config/languages.js.
 */

export const SUPPORTED_LANGUAGES = [
  {
    id: 'javascript',
    label: 'JavaScript',
    monacoId: 'javascript',
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'python',
    label: 'Python',
    monacoId: 'python',
    commentPrefix: '#',
    defaultStub: '# Write your solution here\n',
  },
  {
    id: 'java',
    label: 'Java',
    monacoId: 'java',
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'cpp',
    label: 'C++',
    monacoId: 'cpp',
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
  {
    id: 'c',
    label: 'C',
    monacoId: 'c',
    commentPrefix: '//',
    defaultStub: '// Write your solution here\n',
  },
];

export const LANGUAGE_IDS = SUPPORTED_LANGUAGES.map((l) => l.id);

export const DEFAULT_STUBS = SUPPORTED_LANGUAGES.reduce((acc, lang) => {
  acc[lang.id] = lang.defaultStub;
  return acc;
}, {});

export const getDefaultStub = (lang) =>
  DEFAULT_STUBS[lang] || '// Write your solution here\n';
