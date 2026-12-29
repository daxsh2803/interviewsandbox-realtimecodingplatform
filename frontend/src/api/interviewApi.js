import { apiClient } from './client';

export const interviewApi = {
  createInterview: async (data) => {
    return apiClient('/interviews', {
      method: 'POST',
      body: data
    });
  },

  getInterviews: async () => {
    return apiClient('/interviews');
  },

  getInterviewById: async (id) => {
    return apiClient(`/interviews/${id}`);
  },

  assignProblem: async (interviewId, problemId) => {
    return apiClient(`/interviews/${interviewId}/problems`, {
      method: 'POST',
      body: { problem_id: problemId }
    });
  },

  addParticipant: async (interviewId, data) => {
    return apiClient(`/interviews/${interviewId}/participants`, {
      method: 'POST',
      body: data
    });
  },

  updateStatus: async (id, status) => {
    return apiClient(`/interviews/${id}/status`, {
      method: 'PATCH',
      body: { status }
    });
  },

  setLock: async (id, locked) => {
    return apiClient(`/interviews/${id}/lock`, {
      method: 'POST',
      body: { locked }
    });
  },

  getLock: async (id) => {
    return apiClient(`/interviews/${id}/lock`);
  },

  setActiveProblem: async (id, problemId) => {
    return apiClient(`/interviews/${id}/active-problem`, {
      method: 'POST',
      body: { problemId }
    });
  },

  getActiveProblem: async (id) => {
    return apiClient(`/interviews/${id}/active-problem`);
  },

  setProblemLanguage: async (id, problemId, language) => {
    return apiClient(`/interviews/${id}/problems/${problemId}/language`, {
      method: 'PUT',
      body: { language }
    });
  },

  extendTimer: async (id, minutes = 5) => {
    return apiClient(`/interviews/${id}/timer/extend`, {
      method: 'POST',
      body: { minutes }
    });
  },

  // History & Report APIs
  getReport: async (id) => {
    return apiClient(`/interviews/${id}/report`);
  },

  getSubmissions: async (id, problemId) => {
    const query = problemId ? `?problemId=${encodeURIComponent(problemId)}` : '';
    return apiClient(`/interviews/${id}/submissions${query}`);
  },

  getSnapshots: async (id) => {
    return apiClient(`/interviews/${id}/snapshots`);
  },

  getNotes: async (id) => {
    return apiClient(`/interviews/${id}/notes`);
  },

  updateNotes: async (id, notes) => {
    return apiClient(`/interviews/${id}/notes`, {
      method: 'PUT',
      body: { notes }
    });
  },

  getIntegrityEvents: async (id) => {
    return apiClient(`/interviews/${id}/integrity-events`);
  },

  getEvaluation: async (id) => {
    return apiClient(`/interviews/${id}/evaluation`);
  },

  upsertEvaluation: async (id, data) => {
    return apiClient(`/interviews/${id}/evaluation`, {
      method: 'PUT',
      body: data
    });
  },

  getPlayback: async (id, problemId) => {
    const query = problemId ? `?problemId=${encodeURIComponent(problemId)}` : '';
    return apiClient(`/interviews/${id}/playback${query}`);
  },

  getWhiteboard: async (id) => {
    return apiClient(`/interviews/${id}/whiteboard`);
  },

  saveWhiteboard: async (id, payload) => {
    return apiClient(`/interviews/${id}/whiteboard`, {
      method: 'PUT',
      body: payload
    });
  },

  // Interviewer-only AI Rubric Draft APIs
  getAiDraft: async (id) => {
    return apiClient(`/interviews/${id}/ai-draft`);
  },

  generateAiDraft: async (id) => {
    return apiClient(`/interviews/${id}/ai-draft`, {
      method: 'POST',
      timeoutMs: 35000
    });
  },

  // Test Case Management APIs (INTERVIEWER only)
  getTestCases: async (interviewId, problemId) => {
    return apiClient(`/interviews/${interviewId}/problems/${problemId}/test-cases`);
  },

  createTestCase: async (interviewId, problemId, data) => {
    return apiClient(`/interviews/${interviewId}/problems/${problemId}/test-cases`, {
      method: 'POST',
      body: data
    });
  },

  deleteTestCase: async (interviewId, problemId, testCaseId) => {
    return apiClient(`/interviews/${interviewId}/problems/${problemId}/test-cases/${testCaseId}`, {
      method: 'DELETE'
    });
  }
};
