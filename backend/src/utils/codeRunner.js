const { wrapCode: wrapWithDriver } = require('../services/codeWrapper');
const { normalizeLanguageId } = require('../config/languages');

/**
 * Strips string literals and comments (replaced with spaces preserving newlines)
 * so structural scanning is not misled by text inside strings or comments.
 */
function stripCommentsAndStrings(code, lang) {
  let out = '';
  let i = 0;
  const n = code.length;
  const isPython = lang === 'python';

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    // Single-line comment
    if ((!isPython && ch === '/' && next === '/') || (isPython && ch === '#')) {
      while (i < n && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Block comment (C-like)
    if (!isPython && ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < n) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Python triple-quoted strings
    if (isPython && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const quote = code.slice(i, i + 3);
      out += '   ';
      i += 3;
      while (i < n && !code.startsWith(quote, i)) {
        if (code[i] === '\\' && i + 1 < n) {
          out += '  ';
          i += 2;
        } else {
          out += code[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      if (i < n) {
        out += '   ';
        i += 3;
      }
      continue;
    }

    // Standard single/double/template strings
    if (ch === '"' || ch === "'" || (!isPython && ch === '`')) {
      const quote = ch;
      out += ' ';
      i++;
      while (i < n && code[i] !== quote) {
        if (code[i] === '\\' && i + 1 < n) {
          out += '  ';
          i += 2;
        } else {
          out += code[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      if (i < n) {
        out += ' ';
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Checks whether JS code contains top-level console.log / process.stdout.write
 * outside any function body (depth 0, not in a single-line arrow expression).
 */
function hasTopLevelJsOutput(cleanedCode) {
  let depth = 0;
  let inSingleLineArrow = false;
  let i = 0;
  const n = cleanedCode.length;

  while (i < n) {
    const ch = cleanedCode[i];
    if (ch === '=' && cleanedCode[i + 1] === '>') {
      let j = i + 2;
      while (j < n && /\s/.test(cleanedCode[j])) j++;
      if (cleanedCode[j] !== '{') {
        inSingleLineArrow = true;
      }
      i += 2;
      continue;
    }
    if (ch === '{') {
      depth++;
      inSingleLineArrow = false;
      i++;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (ch === ';' || ch === '\n') {
      if (depth === 0) inSingleLineArrow = false;
    }

    if (depth === 0 && !inSingleLineArrow) {
      if (
        cleanedCode.startsWith('console.log', i) ||
        cleanedCode.startsWith('process.stdout.write', i)
      ) {
        const prev = i > 0 ? cleanedCode[i - 1] : '';
        if (!/[A-Za-z0-9_$]/.test(prev)) {
          return true;
        }
      }
    }
    i++;
  }
  return false;
}

/**
 * Detects whether user sourceCode is already a standalone executable program.
 * @param {string} sourceCode
 * @param {string} language
 * @returns {boolean}
 */
function isStandaloneCode(sourceCode, language) {
  if (!sourceCode || typeof sourceCode !== 'string') return false;
  const lang = normalizeLanguageId(language);
  const cleaned = stripCommentsAndStrings(sourceCode, lang);

  if (lang === 'cpp' || lang === 'c') {
    if (/\b(?:int|void|auto)?\s*main\s*\(/.test(cleaned)) {
      return true;
    }
    if (/\bstd::cout\b|\bcout\s*<<|\bprintf\s*\(/.test(cleaned) && !/\b(?:class|struct)\b/.test(cleaned) && !/\{[\s\S]*\}/.test(cleaned)) {
      return true;
    }
    return false;
  }

  if (lang === 'java') {
    if (/\bpublic\s+static\s+void\s+main\s*\(/.test(cleaned)) {
      return true;
    }
    if (/System\.out\.(?:print|println)/.test(cleaned) && !/\bclass\b/.test(cleaned) && !/\{[\s\S]*\}/.test(cleaned)) {
      return true;
    }
    return false;
  }

  if (lang === 'javascript') {
    if (/readFileSync|process\.stdin|readline/i.test(cleaned)) {
      return true;
    }
    if (hasTopLevelJsOutput(cleaned)) {
      return true;
    }
    return false;
  }

  if (lang === 'python') {
    if (/\binput\s*\(|\bsys\.stdin\b/.test(cleaned)) {
      return true;
    }
    if (/^if\s+__name__\s*==\s*['"]__main__['"]\s*:/m.test(sourceCode)) {
      return true;
    }
    const lines = cleaned.split(/\r?\n/);
    for (const line of lines) {
      if (/^print\s*\(/.test(line)) {
        return true;
      }
    }
    return false;
  }

  return false;
}

/**
 * Deterministic unified execution contract across all supported languages:
 *
 * - Standalone bypass: If sourceCode already reads stdin, defines main(),
 *   or prints at top level, execute it untouched.
 * - Mode A (Explicit driver_code[lang] present): Stitch user code and
 *   driverCode via {{USER_CODE}} placeholder (or fallback append after user code).
 * - Mode B (No driver_code[lang] provided): Execute sourceCode directly
 *   against stdin/stdout with NO speculative/auto-guessed wrapper injected.
 *
 * @param {Object} params
 * @param {string} params.sourceCode
 * @param {string} params.language
 * @param {string} [params.driverCode]
 * @returns {string}
 */
function prepareExecutableCode({ sourceCode, language, driverCode }) {
  if (!sourceCode || typeof sourceCode !== 'string') return '';

  const lang = normalizeLanguageId(language);

  // Standalone programs always execute untouched
  if (isStandaloneCode(sourceCode, lang)) {
    return sourceCode;
  }

  // Mode A: Explicit driver_code harness provided
  if (driverCode && typeof driverCode === 'string' && driverCode.trim() !== '') {
    return wrapWithDriver({ sourceCode, language: lang, driverCode });
  }

  // Mode B: No driver_code — execute sourceCode directly (zero auto-wrapping)
  return sourceCode;
}

module.exports = {
  isStandaloneCode,
  prepareExecutableCode,
};
