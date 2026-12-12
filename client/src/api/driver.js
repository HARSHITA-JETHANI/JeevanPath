import { request } from './client.js';

// Driver API (session cookie). Every call returns the fresh dashboard: { serverNow, ambulance, request, mission }.
export const fetchDashboard = () => request({ method: 'get', url: '/driver/dashboard' });
export const setAvailability = (available) => request({ method: 'patch', url: '/driver/availability', data: { available } });
export const acceptRequest = (id) => request({ method: 'post', url: `/driver/emergencies/${id}/accept`, data: {} });
export const declineRequest = (id) => request({ method: 'post', url: `/driver/emergencies/${id}/decline`, data: {} });
export const updateMissionStatus = (id, status) =>
  request({ method: 'post', url: `/driver/emergencies/${id}/status`, data: { status } });

// Hospital step (Stage 5)
export const fetchHospitalOptions = (id) => request({ method: 'get', url: `/driver/emergencies/${id}/hospital-options` });
export const chooseHospital = (id, hospitalId) => request({ method: 'post', url: `/driver/emergencies/${id}/hospital`, data: { hospitalId } });
export const withdrawHospital = (id) => request({ method: 'post', url: `/driver/emergencies/${id}/hospital/withdraw`, data: {} });

// Live location (Stage 6): { lat, lng, source: 'GPS' | 'SIMULATED' } -> { accepted, location, eta }
export const sendLocation = (data) => request({ method: 'post', url: '/driver/location', data });
