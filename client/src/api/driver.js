import { request } from './client.js';

// Driver API (session cookie). Every call returns the fresh dashboard: { serverNow, ambulance, request, mission }.
export const fetchDashboard = () => request({ method: 'get', url: '/driver/dashboard' });
export const setAvailability = (available) => request({ method: 'patch', url: '/driver/availability', data: { available } });
export const acceptRequest = (id) => request({ method: 'post', url: `/driver/emergencies/${id}/accept`, data: {} });
export const declineRequest = (id) => request({ method: 'post', url: `/driver/emergencies/${id}/decline`, data: {} });
export const updateMissionStatus = (id, status) =>
  request({ method: 'post', url: `/driver/emergencies/${id}/status`, data: { status } });
