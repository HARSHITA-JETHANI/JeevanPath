// Push notifications over Socket.IO. Services call these after a state change; clients then reload the
// details through the REST API (REST is the source of truth, sockets only say "something changed").
// When no Socket.IO server is attached (tests, scripts) every function is a silent no-op.

let io = null;

export function setIo(server) {
  io = server;
}

export const rooms = {
  emergency: (publicId) => `emergency:${publicId}`,
  driver: (userId) => `driver:${userId}`,
  hospital: (hospitalId) => `hospital:${hospitalId}`,
};

function emit(room, event, payload) {
  if (!io) return;
  io.to(room).emit(event, { ...payload, at: new Date().toISOString() });
}

/** Status/dispatch change visible to the patient (and, later, the hospital tracking the emergency). */
export const notifyEmergency = (publicId, event, payload = {}) => emit(rooms.emergency(publicId), event, { publicId, ...payload });

export const notifyDriver = (userId, event, payload = {}) => emit(rooms.driver(String(userId)), event, payload);

export const notifyHospital = (hospitalId, event, payload = {}) => emit(rooms.hospital(String(hospitalId)), event, payload);
