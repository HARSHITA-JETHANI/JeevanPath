import { listCategoriesForClient } from '../config/emergencyCategories.js';
import { SERVICE_AREA } from '../config/serviceArea.js';
import { isDbConnected } from '../config/db.js';
import { searchJaipurAddress } from '../services/routing/geocodingService.js';
import { sendSuccess } from '../utils/respond.js';

export function getCategories(_req, res) {
  sendSuccess(res, { categories: listCategoriesForClient() });
}

export function getServiceArea(_req, res) {
  sendSuccess(res, { serviceArea: SERVICE_AREA });
}

export function getHealth(_req, res) {
  sendSuccess(res, { status: 'ok', database: isDbConnected() ? 'connected' : 'disconnected', time: new Date().toISOString() });
}

// GET /api/meta/geocode?q=Hawa+Mahal -> { results: [{ label, lat, lng }] } (Jaipur only)
export async function geocode(req, res) {
  sendSuccess(res, { results: await searchJaipurAddress(req.validated.query.q) });
}