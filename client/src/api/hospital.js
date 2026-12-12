import { request } from './client.js';

// Hospital staff API (session cookie). Every call returns the fresh dashboard:
// { serverNow, hospital, incoming, active, recent }.
export const fetchHospitalDashboard = () => request({ method: 'get', url: '/hospital/dashboard' });
export const updateCapacity = (data) => request({ method: 'patch', url: '/hospital/capacity', data });
export const acknowledgeCase = (id) => request({ method: 'post', url: `/hospital/emergencies/${id}/acknowledge`, data: {} });
export const rejectCase = (id, reason) => request({ method: 'post', url: `/hospital/emergencies/${id}/reject`, data: { reason } });
export const completeCase = (id) => request({ method: 'post', url: `/hospital/emergencies/${id}/complete`, data: {} });
