import { request } from './client.js';

export const login = (email, password) => request({ method: 'post', url: '/auth/login', data: { email, password } });
export const logout = () => request({ method: 'post', url: '/auth/logout' });
export const fetchMe = () => request({ method: 'get', url: '/auth/me' });
