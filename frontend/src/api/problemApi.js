import { apiClient } from './client';

export const problemApi = {
  getProblems: async () => {
    return apiClient('/problems');
  },

  getProblemById: async (id) => {
    return apiClient(`/problems/${id}`);
  },

  createProblem: async (data) => {
    return apiClient('/problems', {
      method: 'POST',
      body: data
    });
  },

  updateProblem: async (id, data) => {
    return apiClient(`/problems/${id}`, {
      method: 'PUT',
      body: data
    });
  },

  deleteProblem: async (id) => {
    return apiClient(`/problems/${id}`, {
      method: 'DELETE'
    });
  }
};
