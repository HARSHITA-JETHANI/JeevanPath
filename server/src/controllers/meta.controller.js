import { listCategoriesForClient } from '../config/emergencyCategories.js';
import { SERVICE_AREA } from '../config/serviceArea.js';
import { isDbConnected } from '../config/db.js';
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
