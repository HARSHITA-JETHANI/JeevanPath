import { request } from './client.js';

// Patient API. Every call after creation needs the secret tracking token in the X-Tracking-Token header.
const auth = (token) => ({ 'X-Tracking-Token': token });

export const createEmergency = (payload) => request({ method: 'post', url: '/emergencies', data: payload });

export const fetchEmergency = (publicId, token) =>
  request({ method: 'get', url: `/emergencies/${encodeURIComponent(publicId)}`, headers: auth(token) }).then((d) => d.emergency);

export const fetchTimeline = (publicId, token) =>
  request({ method: 'get', url: `/emergencies/${encodeURIComponent(publicId)}/timeline`, headers: auth(token) }).then((d) => d.timeline);

export const fetchAmbulanceOptions =(publicId, token) =>
  request({ method: 'get', url: `/emergencies/${encodeURIComponent(publicId)}/ambulance-options`, headers: auth(token) });
