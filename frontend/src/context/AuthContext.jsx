import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiClient, setAuthToken, clearAuthToken } from '../api/client';
import { disconnectSocket } from '../api/socketClient';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // Initial load to check session

  // Check session on startup
  useEffect(() => {
    const checkSession = async () => {
      try {
        const data = await apiClient('/auth/me');
        setUser(data.user);
      } catch (error) {
        clearAuthToken();
        setUser(null); // Unauthenticated or expired
      } finally {
        setLoading(false);
      }
    };
    
    checkSession();
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await apiClient('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    if (data?.token) {
      setAuthToken(data.token);
    }
    setUser(data.user);
    return data;
  }, []);

  const register = useCallback(async (name, email, password) => {
    const data = await apiClient('/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
    return data;
  }, []);

  const demoLogin = useCallback(async () => {
    const data = await apiClient('/auth/demo', {
      method: 'POST',
    });
    if (data?.token) {
      setAuthToken(data.token);
    }
    setUser(data.user);
    return data;
  }, []);

  const demoCandidateJoin = useCallback(async (interviewId) => {
    const data = await apiClient('/auth/demo-candidate', {
      method: 'POST',
      body: { interviewId },
    });
    if (data?.token) {
      setAuthToken(data.token);
    }
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient('/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error('Logout error:', e);
    } finally {
      clearAuthToken();
      disconnectSocket();
      setUser(null);
    }
  }, []);

  const value = {
    user,
    loading,
    login,
    register,
    demoLogin,
    demoCandidateJoin,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
