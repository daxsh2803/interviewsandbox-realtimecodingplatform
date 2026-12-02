const { wrapCode: wrapWithDriver } = require('../services/codeWrapper');

const normalizeLanguage = (language) => {
  const lang = typeof language === 'string' ? language.trim().toLowerCase() : '';
  if (lang === 'js') return 'javascript';
  if (lang === 'py') return 'python';
  if (lang === 'c++') return 'cpp';
  return lang;
};

/**
 * Strips string literals and comments (replaced with spaces preserving newlines)
 * so structural brace/signature scanning is not misled by text inside strings or comments.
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
      // Look ahead past spaces to see if arrow uses braces or single expression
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
        // Ensure word boundary before match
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
 * Rule 1: Detects whether user sourceCode is already a standalone executable program.
 * @param {string} sourceCode
 * @param {string} language
 * @returns {boolean}
 */
function isStandaloneCode(sourceCode, language) {
  if (!sourceCode || typeof sourceCode !== 'string') return false;
  const lang = normalizeLanguage(language);
  const cleaned = stripCommentsAndStrings(sourceCode, lang);

  if (lang === 'cpp') {
    if (/\b(?:int|void|auto)?\s*main\s*\(/.test(cleaned)) {
      return true;
    }
    if (/\bstd::cout\b|\bcout\s*<</.test(cleaned) && !/\b(?:class|struct)\b/.test(cleaned) && !/\{[\s\S]*\}/.test(cleaned)) {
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
    // Top-level (column-0, non-indented) print(...) call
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
 * Extracts top-level function names in JavaScript (at brace depth 0).
 */
function extractLastJsTarget(sourceCode) {
  const cleaned = stripCommentsAndStrings(sourceCode, 'javascript');
  const targets = [];

  // Scan top-level statements by walking brace depth 0
  let depth = 0;
  let topLevelSegments = [];
  let currentStart = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '{') {
      if (depth === 0) {
        topLevelSegments.push(cleaned.slice(currentStart, i));
      }
      depth++;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        currentStart = i + 1;
      }
    }
  }
  if (depth === 0 && currentStart < cleaned.length) {
    topLevelSegments.push(cleaned.slice(currentStart));
  }

  const headerText = topLevelSegments.join('\n');

  const combinedRegex = /(?:(?:^|[;\n])\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|(?:^|[;\n])\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>))/gm;
  let match;
  while ((match = combinedRegex.exec(headerText)) !== null) {
    const fnName = match[1] || match[2];
    if (fnName) targets.push({ kind: 'function', name: fnName });
  }

  if (targets.length > 0) {
    return targets[targets.length - 1];
  }

  // Optional class Solution fallback if no top-level functions
  const classMatch = cleaned.match(/\bclass\s+Solution\s*\{([\s\S]*)\}/);
  if (classMatch) {
    const methodMatch = classMatch[1].match(/\b([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/);
    if (methodMatch && methodMatch[1] !== 'constructor') {
      return { kind: 'solutionMethod', name: methodMatch[1] };
    }
  }

  return null;
}

function wrapJavaScriptAuto(sourceCode) {
  const target = extractLastJsTarget(sourceCode);
  if (!target) {
    return sourceCode;
  }

  const resolveExpr = target.kind === 'solutionMethod'
    ? `(typeof Solution === 'function' ? (() => { const __s = new Solution(); return typeof __s.${target.name} === 'function' ? __s.${target.name}.bind(__s) : null; })() : null)`
    : `(typeof ${target.name} === 'function' ? ${target.name} : null)`;

  return `${sourceCode}

;(() => {
  const __runnerFn = ${resolveExpr};
  if (!__runnerFn) return;
  const __runnerFs = require('fs');
  let __rawInput = '';
  try {
    __rawInput = __runnerFs.readFileSync(0, 'utf8');
  } catch (_) {
    __rawInput = '';
  }
  const __trimmed = __rawInput.replace(/\\r\\n/g, '\\n').trim();
  const __parseLine = (line) => {
    const s = line.trim();
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s === 'null') return null;
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}')) || (s.startsWith('"') && s.endsWith('"'))) {
      try { return JSON.parse(s); } catch (_) {}
    }
    const tokens = s.split(/\\s+/);
    if (tokens.length > 1 && tokens.every((t) => /^-?\\d+(?:\\.\\d+)?$/.test(t))) {
      return tokens.map(Number);
    }
    if (tokens.length === 1 && /^-?\\d+(?:\\.\\d+)?$/.test(s)) {
      return Number(s);
    }
    return s;
  };
  const __lines = __trimmed === '' ? [] : __trimmed.split('\\n').filter((l) => l.trim() !== '');
  const __parsedArgs = __lines.map(__parseLine);
  const __argCount = __runnerFn.length;
  const __callArgs = __argCount > 0 ? __parsedArgs.slice(0, __argCount) : __parsedArgs;
  const __result = __runnerFn(...__callArgs);
  if (__result === undefined) return;
  if (Array.isArray(__result)) {
    console.log(__result.join(' '));
  } else if (typeof __result === 'boolean') {
    console.log(__result ? 'true' : 'false');
  } else if (typeof __result === 'object' && __result !== null) {
    console.log(JSON.stringify(__result));
  } else {
    console.log(String(__result));
  }
})();`;
}

function wrapPythonAuto(sourceCode) {
  return `${sourceCode}

def __runner_invoke():
    import sys as __sys
    import json as __json
    import types as __types
    import inspect as __inspect
    import re as __re

    __main_mod = globals().get('__name__', '__main__')
    __target_fn = None

    for __sym_name, __sym_obj in list(globals().items()):
        if __sym_name.startswith('__') or __sym_name == '__runner_invoke':
            continue
        if isinstance(__sym_obj, __types.FunctionType) and getattr(__sym_obj, '__module__', None) == __main_mod:
            __target_fn = __sym_obj
        elif isinstance(__sym_obj, type) and __sym_name == 'Solution' and getattr(__sym_obj, '__module__', None) == __main_mod:
            try:
                __sol = __sym_obj()
                for __mname, __mobj in __inspect.getmembers(__sol, predicate=__inspect.ismethod):
                    if not __mname.startswith('_'):
                        __target_fn = __mobj
            except Exception:
                pass

    if __target_fn is None:
        return

    try:
        __raw = __sys.stdin.read()
    except Exception:
        __raw = ''
    __trimmed = __raw.replace('\\r\\n', '\\n').strip()

    __num_re = __re.compile(r'^-?\\d+(?:\\.\\d+)?$')
    def __parse_line(__line):
        __s = __line.strip()
        if __s == 'true':
            return True
        if __s == 'false':
            return False
        if __s == 'null':
            return None
        if (__s.startswith('[') and __s.endswith(']')) or (__s.startswith('{') and __s.endswith('}')) or (__s.startswith('"') and __s.endswith('"')):
            try:
                return __json.loads(__s)
            except Exception:
                pass
        __tokens = __s.split()
        if len(__tokens) > 1 and all(__num_re.match(__t) for __t in __tokens):
            return [float(__t) if '.' in __t else int(__t) for __t in __tokens]
        if len(__tokens) == 1 and __num_re.match(__s):
            return float(__s) if '.' in __s else int(__s)
        return __s

    __lines = [__l for __l in __trimmed.split('\\n') if __l.strip() != ''] if __trimmed else []
    __parsed_args = [__parse_line(__l) for __l in __lines]

    try:
        __params = list(__inspect.signature(__target_fn).parameters.values())
        __has_varargs = any(__p.kind == __inspect.Parameter.VAR_POSITIONAL for __p in __params)
        __call_args = __parsed_args if __has_varargs else __parsed_args[:len(__params)]
    except Exception:
        __call_args = __parsed_args

    __res = __target_fn(*__call_args)
    if __res is None:
        return
    if isinstance(__res, bool):
        print('true' if __res else 'false')
    elif isinstance(__res, (list, tuple)):
        print(' '.join(str(__x).lower() if isinstance(__x, bool) else str(__x) for __x in __res))
    elif isinstance(__res, dict):
        print(__json.dumps(__res))
    else:
        print(__res)

__runner_invoke()`;
}

const normalizeCppType = (rawType) => {
  let t = rawType
    .replace(/\bconst\b/g, '')
    .replace(/&/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  t = t.replace(/\bstd::vector\s*<\s*(int|string|std::string)\s*>/g, (_, inner) =>
    inner.includes('string') ? 'vector<string>' : 'vector<int>'
  );
  t = t.replace(/\bvector\s*<\s*(int|string|std::string)\s*>/g, (_, inner) =>
    inner.includes('string') ? 'vector<string>' : 'vector<int>'
  );
  if (t === 'std::string') t = 'string';
  return t;
};

const CPP_SUPPORTED_RETURN_TYPES = new Set([
  'void', 'int', 'long long', 'long', 'double', 'bool', 'string', 'vector<int>', 'vector<string>'
]);
const CPP_SUPPORTED_PARAM_TYPES = new Set([
  'int', 'long long', 'long', 'double', 'bool', 'string', 'vector<int>', 'vector<string>'
]);

function parseCppParams(paramsRaw) {
  const trimmed = paramsRaw.trim();
  if (!trimmed || trimmed === 'void') return [];
  const parts = trimmed.split(',');
  const types = [];
  for (const part of parts) {
    // Drop default value if any
    const noDefault = part.split('=')[0].trim();
    // Strip trailing parameter identifier (if present)
    const match = noDefault.match(/^(.+?)(?:\s+[A-Za-z_]\w*)?$/);
    if (!match) return null;
    let candidate = normalizeCppType(match[1]);
    // Handle case like "int" (without var name) vs "vector<int> nums"
    if (!CPP_SUPPORTED_PARAM_TYPES.has(candidate)) {
      const fullNormalized = normalizeCppType(noDefault);
      if (CPP_SUPPORTED_PARAM_TYPES.has(fullNormalized)) {
        candidate = fullNormalized;
      } else {
        return null;
      }
    }
    types.push(candidate);
  }
  return types;
}

function wrapCppAuto(sourceCode) {
  const cleaned = stripCommentsAndStrings(sourceCode, 'cpp');
  const sigRegex = /(std::vector\s*<\s*(?:std::)?(?:int|string)\s*>|vector\s*<\s*(?:std::)?(?:int|string)\s*>|long\s+long|std::string|void|int|long|double|bool|string)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:const\s*)?\{/g;

  const candidates = [];
  let match;
  while ((match = sigRegex.exec(cleaned)) !== null) {
    const returnType = normalizeCppType(match[1]);
    const fnName = match[2];
    const paramsRaw = match[3];
    if (fnName === 'main') continue;
    if (!CPP_SUPPORTED_RETURN_TYPES.has(returnType)) continue;
    const paramTypes = parseCppParams(paramsRaw);
    if (!paramTypes) continue;

    // Determine brace depth at signature start so we distinguish top-level vs Solution method
    const prefix = cleaned.slice(0, match.index);
    let depth = 0;
    for (const ch of prefix) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }

    const inSolutionClass = depth === 1 && /\b(?:class|struct)\s+Solution\b/.test(prefix);
    if (depth === 0 || inSolutionClass) {
      candidates.push({ returnType, fnName, paramTypes, inSolutionClass });
    }
  }

  if (candidates.length === 0) {
    return sourceCode;
  }

  const target = candidates[candidates.length - 1];

  const requiredHeaders = ['<iostream>', '<vector>', '<string>', '<sstream>', '<algorithm>'];
  const missingIncludes = requiredHeaders
    .filter((hdr) => !new RegExp(`#include\\s*${hdr.replace('<', '<').replace('>', '>')}`).test(sourceCode))
    .map((hdr) => `#include ${hdr}`)
    .join('\n');

  const needsUsingStd =
    !/\busing\s+namespace\s+std\b/.test(sourceCode) &&
    !/\bstd::/.test(sourceCode) &&
    /\b(?:vector|string|pair|map|unordered_map|set|unordered_set|stack|queue|min|max|sort)\b/.test(sourceCode);

  const argDeclLines = [];
  const argNames = [];
  target.paramTypes.forEach((pType, idx) => {
    const lineVar = `__line_${idx}`;
    const argVar = `__arg_${idx}`;
    argNames.push(argVar);

    argDeclLines.push(`    std::string ${lineVar};`);
    argDeclLines.push(`    std::getline(std::cin, ${lineVar});`);

    if (pType === 'int') {
      argDeclLines.push(`    int ${argVar} = ${lineVar}.empty() ? 0 : std::stoi(${lineVar});`);
    } else if (pType === 'long long') {
      argDeclLines.push(`    long long ${argVar} = ${lineVar}.empty() ? 0LL : std::stoll(${lineVar});`);
    } else if (pType === 'long') {
      argDeclLines.push(`    long ${argVar} = ${lineVar}.empty() ? 0L : std::stol(${lineVar});`);
    } else if (pType === 'double') {
      argDeclLines.push(`    double ${argVar} = ${lineVar}.empty() ? 0.0 : std::stod(${lineVar});`);
    } else if (pType === 'bool') {
      argDeclLines.push(`    bool ${argVar} = (${lineVar}.find("true") != std::string::npos || ${lineVar}.find('1') != std::string::npos);`);
    } else if (pType === 'string') {
      argDeclLines.push(`    std::string ${argVar} = ${lineVar};`);
    } else if (pType === 'vector<int>') {
      argDeclLines.push(`    std::vector<int> ${argVar};`);
      argDeclLines.push(`    { std::istringstream __iss(${lineVar}); int __v; while (__iss >> __v) ${argVar}.push_back(__v); }`);
    } else if (pType === 'vector<string>') {
      argDeclLines.push(`    std::vector<std::string> ${argVar};`);
      argDeclLines.push(`    { std::istringstream __iss(${lineVar}); std::string __v; while (__iss >> __v) ${argVar}.push_back(__v); }`);
    }
  });

  const callPrefix = target.inSolutionClass ? 'Solution __sol; ' : '';
  const callExpr = `${target.inSolutionClass ? '__sol.' : ''}${target.fnName}(${argNames.join(', ')})`;

  let invokeLines = '';
  if (target.returnType === 'void') {
    invokeLines = `    ${callPrefix}${callExpr};`;
  } else if (target.returnType === 'bool') {
    invokeLines = `    ${callPrefix}bool __res = ${callExpr};\n    std::cout << (__res ? "true" : "false") << std::endl;`;
  } else if (target.returnType === 'vector<int>' || target.returnType === 'vector<string>') {
    const cppRet = target.returnType === 'vector<int>' ? 'std::vector<int>' : 'std::vector<std::string>';
    invokeLines = `    ${callPrefix}${cppRet} __res = ${callExpr};\n    for (size_t __i = 0; __i < __res.size(); ++__i) {\n        if (__i > 0) std::cout << " ";\n        std::cout << __res[__i];\n    }\n    std::cout << std::endl;`;
  } else {
    const cppRet = target.returnType === 'string' ? 'std::string' : target.returnType;
    invokeLines = `    ${callPrefix}${cppRet} __res = ${callExpr};\n    std::cout << __res << std::endl;`;
  }

  const preamble = [missingIncludes, needsUsingStd ? 'using namespace std;' : '']
    .filter(Boolean)
    .join('\n');

  return `${preamble ? preamble + '\n\n' : ''}${sourceCode}

int main() {
${argDeclLines.join('\n')}
${invokeLines}
    return 0;
}`;
}

const JAVA_SUPPORTED_RETURN_TYPES = new Set([
  'void', 'int', 'long', 'double', 'boolean', 'String', 'int[]', 'String[]'
]);
const JAVA_SUPPORTED_PARAM_TYPES = new Set([
  'int', 'long', 'double', 'boolean', 'String', 'int[]', 'String[]'
]);

function parseJavaParams(paramsRaw) {
  const trimmed = paramsRaw.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(',');
  const types = [];
  for (const part of parts) {
    const cleanPart = part.replace(/\bfinal\b/g, '').trim();
    const match = cleanPart.match(/^(int\s*\[\s*\]|String\s*\[\s*\]|int|long|double|boolean|String)\s+[A-Za-z_]\w*$/);
    if (!match) return null;
    const normalized = match[1].replace(/\s+/g, '');
    if (!JAVA_SUPPORTED_PARAM_TYPES.has(normalized)) return null;
    types.push(normalized);
  }
  return types;
}

function wrapJavaAuto(sourceCode) {
  const cleaned = stripCommentsAndStrings(sourceCode, 'java');
  const sigRegex = /(?:(?:public|private|protected|static|final)\s+)*(int\s*\[\s*\]|String\s*\[\s*\]|void|int|long|double|boolean|String)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:throws\s+[^{]+)?\{/g;

  const candidates = [];
  let match;
  while ((match = sigRegex.exec(cleaned)) !== null) {
    const fullSig = match[0];
    const returnType = match[1].replace(/\s+/g, '');
    const fnName = match[2];
    const paramsRaw = match[3];
    if (fnName === 'main') continue;
    if (!JAVA_SUPPORTED_RETURN_TYPES.has(returnType)) continue;
    const paramTypes = parseJavaParams(paramsRaw);
    if (!paramTypes) continue;

    const prefix = cleaned.slice(0, match.index);
    let depth = 0;
    for (const ch of prefix) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }

    const classMatches = [...prefix.matchAll(/\b(?:public\s+)?class\s+([A-Za-z_]\w*)/g)];
    const enclosingClass = classMatches.length > 0 ? classMatches[classMatches.length - 1][1] : null;
    const isStatic = /\bstatic\b/.test(fullSig);

    if (depth === 0 || (depth === 1 && enclosingClass)) {
      candidates.push({ returnType, fnName, paramTypes, enclosingClass, depth, isStatic });
    }
  }

  if (candidates.length === 0) {
    return sourceCode;
  }

  const target = candidates[candidates.length - 1];

  // Separate top-level imports so injected classes never sit above import statements
  const importLines = [];
  const bodyLines = [];
  for (const line of sourceCode.split(/\r?\n/)) {
    if (/^\s*import\s+[^;]+;\s*$/.test(line)) {
      importLines.push(line.trim());
    } else {
      bodyLines.push(line);
    }
  }
  const hasUtilImport = importLines.some((l) => l === 'import java.util.*;');
  const hasIoImport = importLines.some((l) => l === 'import java.io.*;');
  if (!hasUtilImport) importLines.unshift('import java.util.*;');
  if (!hasIoImport) importLines.unshift('import java.io.*;');

  const bodySource = bodyLines.join('\n').trim();

  const argSetupLines = ['        BufferedReader __br = new BufferedReader(new InputStreamReader(System.in));'];
  const argNames = [];
  target.paramTypes.forEach((pType, idx) => {
    const lineVar = `__line${idx}`;
    const argVar = `__arg${idx}`;
    argNames.push(argVar);
    argSetupLines.push(`        String ${lineVar} = __br.readLine();`);

    if (pType === 'int') {
      argSetupLines.push(`        int ${argVar} = (${lineVar} == null || ${lineVar}.trim().isEmpty()) ? 0 : Integer.parseInt(${lineVar}.trim());`);
    } else if (pType === 'long') {
      argSetupLines.push(`        long ${argVar} = (${lineVar} == null || ${lineVar}.trim().isEmpty()) ? 0L : Long.parseLong(${lineVar}.trim());`);
    } else if (pType === 'double') {
      argSetupLines.push(`        double ${argVar} = (${lineVar} == null || ${lineVar}.trim().isEmpty()) ? 0.0 : Double.parseDouble(${lineVar}.trim());`);
    } else if (pType === 'boolean') {
      argSetupLines.push(`        boolean ${argVar} = (${lineVar} != null && ("true".equalsIgnoreCase(${lineVar}.trim()) || "1".equals(${lineVar}.trim())));`);
    } else if (pType === 'String') {
      argSetupLines.push(`        String ${argVar} = ${lineVar} != null ? ${lineVar} : "";`);
    } else if (pType === 'int[]') {
      argSetupLines.push(`        int[] ${argVar} = new int[0];`);
      argSetupLines.push(`        if (${lineVar} != null && !${lineVar}.trim().isEmpty()) {`);
      argSetupLines.push(`            String[] __parts${idx} = ${lineVar}.trim().split("\\\\s+");`);
      argSetupLines.push(`            ${argVar} = new int[__parts${idx}.length];`);
      argSetupLines.push(`            for (int __i = 0; __i < __parts${idx}.length; __i++) ${argVar}[__i] = Integer.parseInt(__parts${idx}[__i]);`);
      argSetupLines.push('        }');
    } else if (pType === 'String[]') {
      argSetupLines.push(`        String[] ${argVar} = (${lineVar} == null || ${lineVar}.trim().isEmpty()) ? new String[0] : ${lineVar}.trim().split("\\\\s+");`);
    }
  });

  const needsInstance = Boolean(target.enclosingClass) && !target.isStatic;
  const targetRef = target.enclosingClass
    ? (needsInstance ? '__sol.' : `${target.enclosingClass}.`)
    : '';
  const callExpr = `${targetRef}${target.fnName}(${argNames.join(', ')})`;

  const invokeLines = [];
  if (needsInstance) {
    invokeLines.push(`        ${target.enclosingClass} __sol = new ${target.enclosingClass}();`);
  }

  if (target.returnType === 'void') {
    invokeLines.push(`        ${callExpr};`);
  } else if (target.returnType === 'boolean') {
    invokeLines.push(`        boolean __res = ${callExpr};`);
    invokeLines.push('        System.out.println(__res ? "true" : "false");');
  } else if (target.returnType === 'int[]') {
    invokeLines.push(`        int[] __res = ${callExpr};`);
    invokeLines.push('        StringBuilder __sb = new StringBuilder();');
    invokeLines.push('        for (int __i = 0; __i < __res.length; __i++) {');
    invokeLines.push('            if (__i > 0) __sb.append(" ");');
    invokeLines.push('            __sb.append(__res[__i]);');
    invokeLines.push('        }');
    invokeLines.push('        System.out.println(__sb.toString());');
  } else if (target.returnType === 'String[]') {
    invokeLines.push(`        String[] __res = ${callExpr};`);
    invokeLines.push('        System.out.println(String.join(" ", __res));');
  } else {
    invokeLines.push(`        ${target.returnType} __res = ${callExpr};`);
    invokeLines.push('        System.out.println(__res);');
  }

  const mainMethod = `    public static void main(String[] args) throws Exception {\n${argSetupLines.join('\n')}\n${invokeLines.join('\n')}\n    }`;

  // Case A: Bare method with no enclosing class
  if (!target.enclosingClass) {
    const normalizedMethod = target.isStatic
      ? bodySource
      : bodySource.replace(/^(\s*)(?:(?:public|private|protected)\s+)?/, '$1public static ');
    return `${importLines.join('\n')}\n\npublic class Main {\n${normalizedMethod}\n\n${mainMethod}\n}`;
  }

  // Case B: User already wrote class Main (without main method)
  if (target.enclosingClass === 'Main') {
    const lastBrace = bodySource.lastIndexOf('}');
    if (lastBrace !== -1) {
      const updatedMainClass = `${bodySource.slice(0, lastBrace)}\n${mainMethod}\n${bodySource.slice(lastBrace)}`;
      return `${importLines.join('\n')}\n\n${updatedMainClass}`;
    }
  }

  // Case C: User wrote class Solution (or another non-Main class)
  const sanitizedBody = bodySource.replace(/\bpublic\s+(class\s+(?!Main\b))/g, '$1');
  return `${importLines.join('\n')}\n\n${sanitizedBody}\n\npublic class Main {\n${mainMethod}\n}`;
}

/**
 * Prepares code for execution by following three precedence rules:
 * 1. Standalone executable detection (returned untouched)
 * 2. Problem-specific driverCode harness (when provided)
 * 3. Generic auto-invoker for custom problems without driverCode
 *
 * @param {Object} params
 * @param {string} params.sourceCode
 * @param {string} params.language
 * @param {string} [params.driverCode]
 * @returns {string}
 */
function prepareExecutableCode({ sourceCode, language, driverCode }) {
  if (!sourceCode || typeof sourceCode !== 'string') return '';

  const lang = normalizeLanguage(language);

  // Rule 1: Standalone programs never get wrapped
  if (isStandaloneCode(sourceCode, lang)) {
    return sourceCode;
  }

  // Rule 2: Existing problem-specific driverCode harness
  if (driverCode && typeof driverCode === 'string' && driverCode.trim() !== '') {
    return wrapWithDriver({ sourceCode, language: lang, driverCode });
  }

  // Rule 3: Generic Auto-Invoker for function-only code without driverCode
  if (lang === 'javascript') return wrapJavaScriptAuto(sourceCode);
  if (lang === 'python') return wrapPythonAuto(sourceCode);
  if (lang === 'cpp') return wrapCppAuto(sourceCode);
  if (lang === 'java') return wrapJavaAuto(sourceCode);

  return sourceCode;
}

module.exports = {
  isStandaloneCode,
  prepareExecutableCode,
};
