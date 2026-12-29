const { isStandaloneCode, prepareExecutableCode } = require('../utils/codeRunner');

describe('codeRunner Utility (Deterministic Mode A / Mode B Contract)', () => {
  describe('Standalone Program Detection', () => {
    it('passes standalone JavaScript programs untouched even when driverCode exists', () => {
      const driverCode = '{{USER_CODE}}\n// seeded driver';
      const fsCode = "const fs = require('fs');\nconsole.log(fs.readFileSync(0, 'utf8').trim());";
      const logCode = 'console.log("hello standalone");';
      const topLevelWithFn = 'function helper(x) { return x * 2; }\nconsole.log(helper(5));';

      expect(isStandaloneCode(fsCode, 'javascript')).toBe(true);
      expect(isStandaloneCode(logCode, 'javascript')).toBe(true);
      expect(isStandaloneCode(topLevelWithFn, 'javascript')).toBe(true);

      expect(prepareExecutableCode({ sourceCode: fsCode, language: 'javascript', driverCode })).toBe(fsCode);
      expect(prepareExecutableCode({ sourceCode: logCode, language: 'javascript', driverCode })).toBe(logCode);
      expect(prepareExecutableCode({ sourceCode: topLevelWithFn, language: 'javascript', driverCode })).toBe(topLevelWithFn);
    });

    it('passes standalone Python programs untouched even when driverCode exists', () => {
      const driverCode = '{{USER_CODE}}\n# seeded driver';
      const inputCode = 'n = int(input())\nprint(n * 2)';
      const sysCode = 'import sys\nprint(sys.stdin.read().strip())';
      const topLevelPrint = 'def helper(x):\n    return x + 1\nprint(helper(4))';

      expect(isStandaloneCode(inputCode, 'python')).toBe(true);
      expect(isStandaloneCode(sysCode, 'python')).toBe(true);
      expect(isStandaloneCode(topLevelPrint, 'python')).toBe(true);

      expect(prepareExecutableCode({ sourceCode: inputCode, language: 'python', driverCode })).toBe(inputCode);
      expect(prepareExecutableCode({ sourceCode: sysCode, language: 'python', driverCode })).toBe(sysCode);
      expect(prepareExecutableCode({ sourceCode: topLevelPrint, language: 'python', driverCode })).toBe(topLevelPrint);
    });

    it('passes standalone C++, C, and Java programs untouched even when driverCode exists', () => {
      const driverCode = '{{USER_CODE}}\n// seeded driver';
      const cppMain = '#include <iostream>\nint main() { std::cout << 42 << std::endl; return 0; }';
      const cMain = '#include <stdio.h>\nint main() { printf("42\\n"); return 0; }';
      const javaMain = 'public class Main {\n  public static void main(String[] args) {\n    System.out.println(42);\n  }\n}';

      expect(isStandaloneCode(cppMain, 'cpp')).toBe(true);
      expect(isStandaloneCode(cMain, 'c')).toBe(true);
      expect(isStandaloneCode(javaMain, 'java')).toBe(true);

      expect(prepareExecutableCode({ sourceCode: cppMain, language: 'cpp', driverCode })).toBe(cppMain);
      expect(prepareExecutableCode({ sourceCode: cMain, language: 'c', driverCode })).toBe(cMain);
      expect(prepareExecutableCode({ sourceCode: javaMain, language: 'java', driverCode })).toBe(javaMain);
    });

    it('does NOT misclassify uncalled functions containing console.log/print inside body as standalone', () => {
      expect(isStandaloneCode('function solve(x) { console.log("dbg"); return x; }', 'javascript')).toBe(false);
      expect(isStandaloneCode('const solve = (x) => { console.log("dbg"); return x; };', 'javascript')).toBe(false);
      expect(isStandaloneCode('def solve(x):\n    print("dbg")\n    return x', 'python')).toBe(false);
    });
  });

  describe('Mode A: Explicit driver_code Harness', () => {
    it('stitches function-only user code using {{USER_CODE}} across all 5 languages', () => {
      const cases = [
        {
          language: 'javascript',
          userCode: 'function merge(intervals) { return intervals; }',
          driverCode: '{{USER_CODE}}\nconsole.log(JSON.stringify(merge([[1,3]])));',
          expected: 'function merge(intervals) { return intervals; }\nconsole.log(JSON.stringify(merge([[1,3]])));',
        },
        {
          language: 'python',
          userCode: 'def merge(intervals):\n    return intervals',
          driverCode: 'import json\n{{USER_CODE}}\nprint(json.dumps(merge([[1,3]])))',
          expected: 'import json\ndef merge(intervals):\n    return intervals\nprint(json.dumps(merge([[1,3]])))',
        },
        {
          language: 'cpp',
          userCode: 'class Solution { public: int f(int x) { return x; } };',
          driverCode: '#include <iostream>\n{{USER_CODE}}\nint main() { Solution s; std::cout << s.f(5); }',
          expected: '#include <iostream>\nclass Solution { public: int f(int x) { return x; } };\nint main() { Solution s; std::cout << s.f(5); }',
        },
        {
          language: 'java',
          userCode: 'class Solution { int f(int x) { return x; } }',
          driverCode: 'import java.util.*;\n{{USER_CODE}}\npublic class Main { public static void main(String[] a) { System.out.println(new Solution().f(5)); } }',
          expected: 'import java.util.*;\nclass Solution { int f(int x) { return x; } }\npublic class Main { public static void main(String[] a) { System.out.println(new Solution().f(5)); } }',
        },
        {
          language: 'c',
          userCode: 'int square(int x) { return x * x; }',
          driverCode: '#include <stdio.h>\n{{USER_CODE}}\nint main() { printf("%d", square(4)); return 0; }',
          expected: '#include <stdio.h>\nint square(int x) { return x * x; }\nint main() { printf("%d", square(4)); return 0; }',
        },
      ];

      for (const tc of cases) {
        expect(
          prepareExecutableCode({
            sourceCode: tc.userCode,
            language: tc.language,
            driverCode: tc.driverCode,
          })
        ).toBe(tc.expected);
      }
    });

    it('appends driver_code below user code when {{USER_CODE}} placeholder is omitted', () => {
      const userCode = 'function add(a, b) { return a + b; }';
      const driverCode = 'console.log(add(2, 3));';

      expect(
        prepareExecutableCode({
          sourceCode: userCode,
          language: 'javascript',
          driverCode,
        })
      ).toBe(`${userCode}\n\n${driverCode}`);
    });
  });

  describe('Mode B: No driver_code (Direct Execution, Zero Auto-Wrapping)', () => {
    it('returns sourceCode untouched without injecting any speculative wrapper across all languages', () => {
      const jsFn = 'var mergeIntervals = function(intervals) {\n  return intervals.map((x) => x);\n};';
      const pyFn = 'def merge_intervals(intervals):\n    return intervals';
      const cppFn = 'class Solution { public: int solve(int x) { return x; } };';
      const javaFn = 'class Solution { public int solve(int x) { return x; } }';
      const cFn = 'int solve(int x) { return x; }';

      expect(prepareExecutableCode({ sourceCode: jsFn, language: 'javascript' })).toBe(jsFn);
      expect(prepareExecutableCode({ sourceCode: pyFn, language: 'python' })).toBe(pyFn);
      expect(prepareExecutableCode({ sourceCode: cppFn, language: 'cpp' })).toBe(cppFn);
      expect(prepareExecutableCode({ sourceCode: javaFn, language: 'java' })).toBe(javaFn);
      expect(prepareExecutableCode({ sourceCode: cFn, language: 'c' })).toBe(cFn);

      // Explicitly verify no heuristic __runnerFn or __runner_invoke is injected
      expect(prepareExecutableCode({ sourceCode: jsFn, language: 'javascript', driverCode: '' })).not.toContain('__runnerFn');
      expect(prepareExecutableCode({ sourceCode: pyFn, language: 'python', driverCode: '   ' })).not.toContain('__runner_invoke');
    });
  });
});
