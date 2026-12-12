import axios from 'axios';

// One Axios instance for the whole app. Requests go to /api on the same origin (Vite proxies them in dev),
// and the httpOnly session cookie is sent automatically.
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

/** Turns any Axios error into { status, code, message, details } using the server's error format. */
export function toApiError(error) {
  const status = error?.response?.status ?? 0;
  const serverError = error?.response?.data?.error;
  if (serverError) {
    return { status, code: serverError.code, message: serverError.message, details: serverError.details ?? null };
  }
  if (error?.code === 'ECONNABORTED') {
    return { status, code: 'TIMEOUT', message: 'The server took too long to respond. Please try again.', details: null };
  }
  return { status, code: 'NETWORK_ERROR', message: 'Cannot reach the JeevanPath server. Check your connection.', details: null };
}

/** Calls the API and returns `data` from { success: true, data }, or throws the normalised error. */
export async function request(config) {
  try {
    const response = await api.request(config);
    return response.data.data;
  } catch (error) {
    throw toApiError(error);
  }
}
