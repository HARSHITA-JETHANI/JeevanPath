// Socket.IO server. Who joins which room:
//   - staff: authenticated from the same httpOnly session cookie as the REST API when connecting;
//            drivers join driver:<userId>, hospital staff join hospital:<hospitalId>
//   - patients: no account; they send 'emergency:subscribe' { publicId, token } and join emergency:<publicId>
//            only if the tracking token is correct (same check as the REST API).
// Sockets only announce changes; all details are loaded through the REST API.

import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { ROLES } from '../config/constants.js';
import { Emergency, User } from '../models/index.js';
import { SESSION_COOKIE, verifySessionToken } from '../services/authService.js';
import { verifyTrackingToken } from '../services/lifecycle/trackingToken.js';
import { PUBLIC_ID_PATTERN } from '../utils/publicId.js';
import { rooms, setIo } from './notify.js';

function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function staffFromHandshake(socket) {
  const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
  if (!token) return null;
  try {
    const { sub } = verifySessionToken(token);
    if (!mongoose.isValidObjectId(sub)) return null;
    const user = await User.findById(sub).lean();
    return user?.isActive ? user : null;
  } catch {
    return null; // expired/forged cookie: treat as an anonymous (patient) socket
  }
}

export function attachSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGIN, credentials: true },
    maxHttpBufferSize: 10_000,
  });

  io.on('connection', async (socket) => {
    const user = await staffFromHandshake(socket);
    if (user?.role === ROLES.DRIVER) socket.join(rooms.driver(String(user._id)));
    if (user?.role === ROLES.HOSPITAL_STAFF && user.hospital) socket.join(rooms.hospital(String(user.hospital)));

    socket.on('emergency:subscribe', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const { publicId, token } = payload ?? {};
        if (typeof publicId !== 'string' || !PUBLIC_ID_PATTERN.test(publicId) || typeof token !== 'string') {
          return reply({ ok: false });
        }
        const emergency = await Emergency.findOne({ publicId }).select('+trackingTokenHash').lean();
        if (!emergency || !verifyTrackingToken(token, emergency.trackingTokenHash)) return reply({ ok: false });
        socket.join(rooms.emergency(publicId));
        return reply({ ok: true });
      } catch {
        return reply({ ok: false });
      }
    });
  });

  setIo(io);
  return io;
}
