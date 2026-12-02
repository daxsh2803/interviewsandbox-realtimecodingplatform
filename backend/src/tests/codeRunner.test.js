const { spawnSync } = require('child_process');
const { isStandaloneCode, prepareExecutableCode } = require('../utils/codeRunner');

describe('codeRunner Utility', () => {
  describe('Rule 1: Standalone Program Detection', () => {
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

    it('passes standalone C++ and Java programs untouched even when driverCode exists', () => {
      const driverCode = '{{USER_CODE}}\n// seeded driver';
      const cppMain = '#include <iostream>\nint main() { std::cout << 42 << std::endl; return 0; }';
      const javaMain = 'public class Main {\n  public static void main(String[] args) {\n    System.out.println(42);\n  }\n}';

      expect(isStandaloneCode(cppMain, 'cpp')).toBe(true);
      expect(isStandaloneCode(javaMain, 'java')).toBe(true);

      expect(prepareExecutableCode({ sourceCode: cppMain, language: 'cpp', driverCode })).toBe(cppMain);
      expect(prepareExecutableCode({ sourceCode: javaMain, language: 'java', driverCode })).toBe(javaMain);
    });

    it('does NOT misclassify uncalled functions containing console.log/print inside body as standalone', () => {
      expect(isStandaloneCode('function solve(x) { console.log("dbg"); return x; }', 'javascript')).toBe(false);
      expect(isStandaloneCode('const solve = (x) => { console.log("dbg"); return x; };', 'javascript')).toBe(false);
      expect(isStandaloneCode('def solve(x):\n    print("dbg")\n    return x', 'python')).toBe(false);
    });
  });

  describe('Rule 2: Existing Seeded driverCode', () => {
    it('uses driverCode verbatim when provided and source is function-only', () => {
      const driverCode = '// HEADER\n{{USER_CODE}}\n// FOOTER';
      const userCode = 'var twoSum = function(nums, target) { return [0, 1]; };';

      const prepared = prepareExecutableCode({
        sourceCode: userCode,
        language: 'javascript',
        driverCode,
      });

      expect(prepared).toBe('// HEADER\nvar twoSum = function(nums, target) { return [0, 1]; };\n// FOOTER');
    });
  });

  describe('Rule 3: Generic Auto-Invoker (No driverCode)', () => {
    it('executes function-only JS (var expression & arbitrary function names) cleanly via Node', () => {
      const solveCode = `var solve = function(nums) {
  return [...nums].sort((a, b) => a - b);
};`;
      const wrappedSolve = prepareExecutableCode({
        sourceCode: solveCode,
        language: 'javascript',
      });
      const proc1 = spawnSync('node', ['-e', wrappedSolve], {
        input: '7 3 4 5',
        encoding: 'utf8',
      });
      expect(proc1.status).toBe(0);
      expect(proc1.stdout.trim()).toBe('3 4 5 7');

      const bubbleCode = `function swapHelper(a, i, j) {
  const t = a[i]; a[i] = a[j]; a[j] = t;
}
function bubbleSort(arr) {
  const res = [...arr];
  for (let i = 0; i < res.length; i++) {
    for (let j = 0; j + 1 < res.length - i; j++) {
      if (res[j] > res[j + 1]) swapHelper(res, j, j + 1);
    }
  }
  return res;
}`;
      const wrappedBubble = prepareExecutableCode({
        sourceCode: bubbleCode,
        language: 'javascript',
      });
      const proc2 = spawnSync('node', ['-e', wrappedBubble], {
        input: '7 3 4 5',
        encoding: 'utf8',
      });
      expect(proc2.status).toBe(0);
      expect(proc2.stdout.trim()).toBe('3 4 5 7');
    });

    it('supports JS arrow functions, multi-arg inputs, booleans, and leaves plain scripts unchanged', () => {
      const arrowCode = 'const addAndCompare = (nums, target) => nums[0] + nums[1] === target;';
      const wrappedArrow = prepareExecutableCode({
        sourceCode: arrowCode,
        language: 'javascript',
      });
      const proc = spawnSync('node', ['-e', wrappedArrow], {
        input: '2 7\n9',
        encoding: 'utf8',
      });
      expect(proc.status).toBe(0);
      expect(proc.stdout.trim()).toBe('true');

      const plainScript = 'const x = 1 + 2;';
      expect(prepareExecutableCode({ sourceCode: plainScript, language: 'javascript' })).toBe(plainScript);
    });

    it('generates valid Python auto-invoker and executes cleanly when Python is installed', () => {
      const pyCode = `def bubble_sort(arr):
    res = list(arr)
    n = len(res)
    for i in range(n):
        for j in range(0, n - i - 1):
            if res[j] > res[j + 1]:
                res[j], res[j + 1] = res[j + 1], res[j]
    return res`;

      const wrappedPy = prepareExecutableCode({
        sourceCode: pyCode,
        language: 'python',
      });

      expect(wrappedPy).toContain('def __runner_invoke():');
      expect(wrappedPy).toContain('__inspect.signature');

      const pyCheck = spawnSync('python', ['--version'], { encoding: 'utf8' });
      if (pyCheck.status === 0) {
        const proc = spawnSync('python', ['-c', wrappedPy], {
          input: '7 3 4 5',
          encoding: 'utf8',
        });
        expect(proc.status).toBe(0);
        expect(proc.stdout.trim()).toBe('3 4 5 7');
      }
    });

    it('generates valid C++ auto-invoker for arbitrary top-level & Solution functions and leaves unrecognized untouched', () => {
      const cppFreeFn = `vector<int> customSort(vector<int>& nums) {
    sort(nums.begin(), nums.end());
    return nums;
}`;
      const wrappedCpp = prepareExecutableCode({
        sourceCode: cppFreeFn,
        language: 'cpp',
      });

      expect(wrappedCpp).toContain('#include <iostream>');
      expect(wrappedCpp).toContain('#include <vector>');
      expect(wrappedCpp).toContain('using namespace std;');
      expect(wrappedCpp).toContain('int main()');
      expect(wrappedCpp).toContain('customSort(__arg_0)');

      const cppBoolFn = `class Solution {
public:
    bool checkEven(int n) { return n % 2 == 0; }
};`;
      const wrappedCppBool = prepareExecutableCode({
        sourceCode: cppBoolFn,
        language: 'cpp',
      });
      expect(wrappedCppBool).toContain('Solution __sol;');
      expect(wrappedCppBool).toContain('__sol.checkEven(__arg_0)');
      expect(wrappedCppBool).toContain('(__res ? "true" : "false")');

      const unrecognizedCpp = `struct CustomNode { int val; };
CustomNode makeNode(CustomNode a) { return a; }`;
      expect(prepareExecutableCode({ sourceCode: unrecognizedCpp, language: 'cpp' })).toBe(unrecognizedCpp);
    });

    it('generates valid Java auto-invoker for arbitrary class/bare methods and leaves unrecognized untouched', () => {
      const javaSolution = `class Solution {
    public int[] sortNums(int[] nums) {
        Arrays.sort(nums);
        return nums;
    }
}`;
      const wrappedJava = prepareExecutableCode({
        sourceCode: javaSolution,
        language: 'java',
      });
      expect(wrappedJava).toContain('import java.util.*;');
      expect(wrappedJava).toContain('public class Main');
      expect(wrappedJava).toContain('public static void main(String[] args)');
      expect(wrappedJava).toContain('Solution __sol = new Solution();');
      expect(wrappedJava).toContain('__sol.sortNums(__arg0)');

      const publicJavaSolution = `public class Solution {
    public int addOne(int x) {
        return x + 1;
    }
}`;
      const wrappedPublicJava = prepareExecutableCode({
        sourceCode: publicJavaSolution,
        language: 'java',
      });
      expect(wrappedPublicJava).not.toMatch(/\bpublic\s+class\s+Solution\b/);
      expect(wrappedPublicJava).toMatch(/\bclass\s+Solution\b/);
      expect(wrappedPublicJava).toContain('public class Main');
      expect(wrappedPublicJava).toContain('__sol.addOne(__arg0)');

      const javaBareMethod = `public static boolean isPositive(int x) {
    return x > 0;
}`;
      const wrappedBareJava = prepareExecutableCode({
        sourceCode: javaBareMethod,
        language: 'java',
      });
      expect(wrappedBareJava).toContain('public class Main');
      expect(wrappedBareJava).toContain('isPositive(__arg0)');
      expect(wrappedBareJava).toContain('__res ? "true" : "false"');

      const unrecognizedJava = `class Helper {
    public Object transform(Map<String, Object> m) { return m; }
}`;
      expect(prepareExecutableCode({ sourceCode: unrecognizedJava, language: 'java' })).toBe(unrecognizedJava);
    });
  });
});
