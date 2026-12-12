const defaultApiUrl = import.meta.env.MODE === 'production' ? '/api' : 'http://localhost:5000/api';
export const API_BASE_URL = (import.meta.env.VITE_API_URL || defaultApiUrl).replace(/\/+$/, '');

const AUTH_TOKEN_KEY = 'interviewsandbox:auth_token';

export const getAuthToken = () => {
  try {
    return window.sessionStorage.getItem(AUTH_TOKEN_KEY) || null;
  } catch (_) {
    return null;
  }
};

export const setAuthToken = (token) => {
  try {
    if (token) {
      window.sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch (_) {}
};

export const clearAuthToken = () => {
  try {
    window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (_) {}
};

/**
 * Reusable fetch client that includes both credentials (HTTP-only cookies)
 * and a tab-isolated Bearer token fallback for cross-origin/Incognito sessions.
 */
export async function apiClient(endpoint, { method = 'GET', body, headers: customHeaders, timeoutMs = 20000, ...customConfig } = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(customHeaders || {}),
  };

  const controller = typeof AbortController !== 'undefined' && !customConfig.signal
    ? new AbortController()
    : null;
  let timeoutId = null;
  if (controller && timeoutMs > 0) {
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }

  const config = {
    method,
    headers,
    credentials: 'include', // Ensures HTTP-only cookie is sent when allowed
    ...(controller ? { signal: controller.signal } : {}),
    ...customConfig,
  };

  if (body) {
    config.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, config);
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    // Network errors (e.g. CORS, server down)
    throw new Error('Network error. Please try again later.');
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  // Handle empty responses
  if (response.status === 204) {
    return null;
  }

  let data = {};
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = { message: response.ok ? text : `Server error (${response.status})` };
    }
  }

  if (!response.ok) {
    // Standardize error throwing based on backend format
    const errorMessage = data.error || data.message || `Request failed (${response.status})`;
    const err = new Error(errorMessage);
    err.status = response.status;
    const retryAfterHeader = response.headers?.get?.('Retry-After');
    const retryAfter =
      data.retryAfterSeconds ??
      (retryAfterHeader ? parseInt(retryAfterHeader, 10) : null);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      err.retryAfterSeconds = retryAfter;
    }
    err.data = data;
    throw err;
  }

  return data;
}
