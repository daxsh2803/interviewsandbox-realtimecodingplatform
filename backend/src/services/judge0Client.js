const config = require('../config');

// Language ID mapping for Judge0 (Common CE defaults)
const LANGUAGE_MAP = {
  javascript: 63,
  python: 71,
  java: 62,
  cpp: 54,
  c: 50,
};

function getLanguageId(appLanguage) {
  const id = LANGUAGE_MAP[appLanguage.toLowerCase()];
  if (!id) throw new Error(`Unsupported language: ${appLanguage}`);
  return id;
}

// Maps Judge0 Status ID to Application Status
const STATUS_MAP = {
  1: 'Processing', // In Queue
  2: 'Processing', // Processing
  3: 'Accepted',
  4: 'Wrong Answer',
  5: 'Time Limit Exceeded',
  6: 'Compilation Error',
  7: 'Runtime Error', // SIGSEGV
  8: 'Runtime Error', // SIGXFSZ
  9: 'Runtime Error', // SIGFPE
  10: 'Runtime Error', // SIGABRT
  11: 'Runtime Error', // NZEC
  12: 'Runtime Error', // Other
  13: 'Internal Error',
  14: 'Internal Error',
};

function mapJudge0Status(statusId) {
  return STATUS_MAP[statusId] || 'Internal Error';
}

function getJudge0Headers() {
  const headers = {};
  if (config.judge0.apiKey) {
    headers['X-Auth-Token'] = config.judge0.apiKey;
    if (config.judge0.baseUrl && config.judge0.baseUrl.includes('rapidapi')) {
      headers['X-RapidAPI-Key'] = config.judge0.apiKey;
      try {
        headers['X-RapidAPI-Host'] = new URL(config.judge0.baseUrl).host;
      } catch (_) {}
    }
  }
  return headers;
}

/**
 * Submits code to Judge0 for asynchronous execution.
 * @param {Object} params - { sourceCode, language, stdin, executionId }
 * @returns {Promise<string>} judge0 submission token
 */
async function submitCode({ sourceCode, language, stdin, executionId, callbackUrlOverride }) {
  const language_id = getLanguageId(language);
  const baseUrl = config.judge0.baseUrl ? config.judge0.baseUrl.replace(/\/+$/, '') : 'http://localhost:2358';
  const url = `${baseUrl}/submissions?base64_encoded=false&wait=false`;

  const body = {
    source_code: sourceCode,
    language_id,
    stdin: stdin || '',
    cpu_time_limit: config.judge0.cpuTimeLimit,
    wall_time_limit: config.judge0.wallTimeLimit,
    memory_limit: config.judge0.memoryLimit,
    callback_url: callbackUrlOverride !== undefined 
      ? callbackUrlOverride 
      : (config.judge0.callbackUrl 
        ? `${config.judge0.callbackUrl}?secret=${encodeURIComponent(config.judge0.callbackSecret)}`
        : undefined)
  };

  const headers = {
    'Content-Type': 'application/json',
    ...getJudge0Headers(),
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const text = await response.text();
    console.error(`Judge0 Submission Failed: ${response.status} - ${text}`);
    const err = new Error(`Judge0 API error: ${response.statusText}`);
    err.status = response.status;
    err.isTransient = response.status === 429 || response.status >= 500;
    throw err;
  }

  const data = await response.json();
  return data.token;
}

/**
 * Fetches submission status and output from Judge0.
 * @param {string} token - Judge0 submission token
 * @returns {Promise<Object>} submission details with Base64-encoded fields
 */
async function getSubmission(token) {
  if (!token) {
    throw new Error('Submission token is required');
  }

  const baseUrl = config.judge0.baseUrl ? config.judge0.baseUrl.replace(/\/+$/, '') : 'http://localhost:2358';
  const url = `${baseUrl}/submissions/${token}?base64_encoded=true`;

  const headers = getJudge0Headers();

  const response = await fetch(url, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const text = await response.text();
    console.error(`Judge0 getSubmission Failed: ${response.status} - ${text}`);
    const err = new Error(`Judge0 API error: ${response.statusText}`);
    err.status = response.status;
    err.isTransient = response.status === 429 || response.status >= 500;
    throw err;
  }

  return await response.json();
}

module.exports = {
  submitCode,
  getSubmission,
  getLanguageId,
  mapJudge0Status,
};
