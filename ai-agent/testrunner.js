// ─── Test Runner Integration ─────────────────────────────────────────────────
// Runs project tests after code changes and parses results for auto-feedback.

import { runShellCommand } from './lib.js';

/**
 * Run the project's test suite and return structured results.
 * @param {string} workspaceRoot  Project root directory
 * @param {string} [command]      Custom test command (defaults to 'npm test')
 * @returns {Promise<{success: boolean, output: string, summary: string, exitCode: number}>}
 */
export async function runTests(workspaceRoot, command = 'npm test') {
  const result = await runShellCommand(command, workspaceRoot);
  const output = [result.stdout ?? '', result.stderr ?? ''].join('\n').trim();
  const success = result.code === 0;

  // Attempt to parse common test framework outputs
  const summary = parseTestSummary(output, success);

  return {
    success,
    exitCode: result.code,
    output: output.slice(0, 8000), // Cap output length
    summary
  };
}

/**
 * Parse test output from common frameworks (Jest, Mocha, tap, node:test).
 */
function parseTestSummary(output, success) {
  if (!output) return success ? 'Tests passed' : 'Tests failed (no output)';

  // Jest-style: Tests: 5 passed, 2 failed, 7 total
  const jestMatch = output.match(/Tests:\s*(.+?total)/i);
  if (jestMatch) return jestMatch[1];

  // Mocha-style: 5 passing, 2 failing
  const mochaPass = output.match(/(\d+)\s+passing/i);
  const mochaFail = output.match(/(\d+)\s+failing/i);
  if (mochaPass) {
    return `${mochaPass[1]} passing${mochaFail ? `, ${mochaFail[1]} failing` : ''}`;
  }

  // node:test style: # tests 7 # pass 5 # fail 2
  const nodeTests = output.match(/# tests (\d+)/i);
  const nodePass = output.match(/# pass (\d+)/i);
  const nodeFail = output.match(/# fail (\d+)/i);
  if (nodeTests) {
    return `${nodeTests[1]} tests: ${nodePass?.[1] ?? '?'} pass, ${nodeFail?.[1] ?? '0'} fail`;
  }

  // Fallback
  return success ? 'Tests passed' : 'Tests failed';
}

/**
 * Build a feedback message for the LLM based on test results.
 * @param {{success: boolean, output: string, summary: string}} testResult
 * @returns {string|null} Null if tests passed (no feedback needed)
 */
export function buildTestFeedback(testResult) {
  if (testResult.success) return null;

  // Extract the most relevant error lines
  const lines = testResult.output.split('\n');
  const errorLines = lines.filter(l =>
    /error|fail|assert|expect|throw|exception|TypeError|ReferenceError|SyntaxError/i.test(l)
  ).slice(0, 15);

  return `[TEST FAILURE — ${testResult.summary}]\n` +
    `Los tests fallaron después de tus cambios. Errores relevantes:\n\n` +
    errorLines.join('\n') +
    `\n\nCorrige los errores y vuelve a intentar.`;
}
