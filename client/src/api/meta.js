import { request } from './client.js';

export const fetchCategories = () => request({ method: 'get', url: '/meta/categories' }).then((d) => d.categories);
export const fetchServiceArea = () => request({ method: 'get', url: '/meta/service-area' }).then((d) => d.serviceArea);

/** Typed address or landmark -> [{ label, lat, lng }] inside Jaipur (OpenStreetMap search via our server). */
export const geocodeAddress = (q) => request({ method: 'get', url: '/meta/geocode', params: { q } }).then((d) => d.results);
