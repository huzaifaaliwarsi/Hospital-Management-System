import { Router } from 'express';
import { checkDatabaseConnection } from '@/db/client';
import { pharmacyBridgeClient } from '@/shared/pharmacyBridgeClient';
import { env } from '@/config/env';

/** §7.16 — liveness/readiness probes. Public, no auth. */
const router = Router();

// Liveness probe — instant, zero DB, zero external network calls, lightweight JSON (~100 bytes)
router.get('/', (_req, res) => {
  res.status(200).json({
    data: {
      status: 'ok',
      service: 'hms-backend',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
  });
});

// Readiness probe — checks database connection
router.get('/ready', async (_req, res) => {
  const dbOk = await checkDatabaseConnection();
  res.status(dbOk ? 200 : 503).json({
    data: {
      status: dbOk ? 'ready' : 'not_ready',
      database: dbOk,
      timestamp: new Date().toISOString(),
    },
  });
});

// Protected diagnostic probe — lightweight Pharmacy bridge health check (<200 bytes, short timeout)
router.get('/bridge', async (req, res) => {
  const bridgeToken = req.headers['x-bridge-token'] || req.query.token;
  if (env.INTERNAL_BRIDGE_SECRET && bridgeToken !== env.INTERNAL_BRIDGE_SECRET) {
    res.status(401).json({ error: { message: 'Unauthorized bridge diagnostic access' } });
    return;
  }

  const result = await pharmacyBridgeClient.checkConnectivity();
  res.status(result.connected ? 200 : 503).json({
    data: {
      status: result.connected ? 'ok' : 'degraded',
      bridge: result.connected ? 'connected' : 'disconnected',
      latencyMs: result.latencyMs,
      timestamp: new Date().toISOString(),
    },
  });
});

export default router;
