import { request } from './client.js';

export const fetchCategories = () => request({ method: 'get', url: '/meta/categories' }).then((d) => d.categories);
export const fetchServiceArea = () => request({ method: 'get', url: '/meta/service-area' }).then((d) => d.serviceArea);
