import { io } from 'socket.io-client';
import { API_BASE_URL, getAuthToken } from './client';

let socket = null;

export const getSocket = () => {
  if (!socket) {
    // Prefer explicit VITE_SOCKET_URL when set (ignoring empty or root '/');
    // otherwise strip trailing '/api' from API_BASE_URL so '/api' becomes same-origin.
    const envSocketUrl = (import.meta.env.VITE_SOCKET_URL || '').trim().replace(/\/+$/, '');
    const derivedSocketUrl = API_BASE_URL.replace(/\/api\/?$/, '').replace(/\/+$/, '');
    const targetUrl = envSocketUrl || derivedSocketUrl;

    socket = io(targetUrl || undefined, {
      path: '/socket.io',
      withCredentials: true,
      auth: (cb) => {
        cb({ token: getAuthToken() || undefined });
      },
      autoConnect: false, // We'll connect manually when entering the workspace
    });
  }
  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
  }
};
