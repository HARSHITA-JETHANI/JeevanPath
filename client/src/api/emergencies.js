import { request } from './client.js';

// Patient API. Every call after creation needs the secret tracking token in the X-Tracking-Token header.
const auth = (token) => ({ 'X-Tracking-Token': token });
const path = (publicId, suffix = '') => `/emergencies/${encodeURIComponent(publicId)}${suffix}`;

export const createEmergency = (payload) => request({ method: 'post', url: '/emergencies', data: payload });

export const fetchEmergency = (publicId, token) =>
  request({ method: 'get', url: path(publicId), headers: auth(token) }).then((d) => d.emergency);

export const fetchTimeline = (publicId, token) =>
  request({ method: 'get', url: path(publicId, '/timeline'), headers: auth(token) }).then((d) => d.timeline);

export const fetchAmbulanceOptions = (publicId, token) =>
  request({ method: 'get', url: path(publicId, '/ambulance-options'), headers: auth(token) });

export const selectAmbulance = (publicId, token, ambulanceId) =>
  request({ method: 'post', url: path(publicId, '/select-ambulance'), headers: auth(token), data: { ambulanceId } }).then((d) => d.emergency);

export const searchAgain = (publicId, token) =>
  request({ method: 'post', url: path(publicId, '/search-again'), headers: auth(token), data: {} }).then((d) => d.emergency);

export const cancelEmergency = (publicId, token, reason = '') =>
  request({ method: 'post', url: path(publicId, '/cancel'), headers: auth(token), data: { reason } }).then((d) => d.emergency);
