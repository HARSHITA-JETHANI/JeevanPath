import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { attachSocketServer } from './realtime/socket.js';
import { startDemoHeartbeat } from './services/demo/demoHeartbeat.js';
import { recoverDispatch } from './services/lifecycle/dispatchService.js';
import { clearAllTimers } from './services/lifecycle/dispatchTimers.js';

async function start() {
  try {
    await connectDb(env.MONGODB_URI);
  } catch (err) {
    console.error(`Could not connect to MongoDB at ${env.MONGODB_URI}: ${err.message}`);
    console.error('Is the MongoDB Windows service running? Check with: Get-Service MongoDB');
    process.exit(1);
  }

  const server = http.createServer(createApp());
  const io = attachSocketServer(server);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${env.API_PORT} is already in use - another JeevanPath server is probably still running.`);
      console.error('Stop it (Ctrl+C in its terminal) or change API_PORT in server/.env, then try again.');
    } else {
      console.error(`Server error: ${err.message}`);
    }
    process.exit(1);
  });

  let stopHeartbeat = () => {};
  server.listen(env.API_PORT, async () => {
    console.log(`JeevanPath API listening on http://localhost:${env.API_PORT}/api (database: ${env.MONGODB_URI})`);
    if (env.DEMO_HEARTBEAT) stopHeartbeat = startDemoHeartbeat();
    try {
      const recovered = await recoverDispatch();
      if (Object.values(recovered).some(Boolean)) console.log('Dispatch recovery:', recovered);
    } catch (err) {
      console.error('Dispatch recovery failed:', err);
    }
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    clearAllTimers();
    stopHeartbeat();
    io.close();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
