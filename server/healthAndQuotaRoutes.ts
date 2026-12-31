import type express from 'express';

export interface HealthAndQuotaDeps {
  getProviderHealthSummary: () => any;
  getInfrastructureReadinessSummary: () => any;
  getFirebaseProjectId: () => string;
  getStagingConfigSummary: () => any;
  requireFirebaseAuth: express.RequestHandler;
  ensureBillingUserHydrated: (uid: string) => Promise<any>;
  hydrateServerQuotaFromFirestore: (req: express.Request) => Promise<any>;
  getServerQuotaSnapshot: (req: express.Request) => any;
  syncServerQuotaFromClient: (req: express.Request, body: any) => any;
  getAuthoritativePlanForUid: (uid: string) => string;
  sendNormalizedError: (
    res: express.Response,
    status: number,
    code: string,
    message: string
  ) => any;
}

export function registerHealthAndQuotaRoutes(
  app: express.Express,
  deps: HealthAndQuotaDeps
): void {
  const {
    getProviderHealthSummary,
    getInfrastructureReadinessSummary,
    getFirebaseProjectId,
    getStagingConfigSummary,
    requireFirebaseAuth,
    ensureBillingUserHydrated,
    hydrateServerQuotaFromFirestore,
    getServerQuotaSnapshot,
    syncServerQuotaFromClient,
    getAuthoritativePlanForUid,
    sendNormalizedError,
  } = deps;

  // Intentionally Public Route: Health
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: '1.0.0',
    });
  });

  // Public Readiness & Sanitized Upstream Health Probe (zero secrets exposed)
  app.get('/api/health/ready', (_req, res) => {
    const providers = getProviderHealthSummary();
    const infrastructure = getInfrastructureReadinessSummary();
    res.json({
      status: 'ready',
      version: '1.0.0',
      uptimeSec: Math.floor(process.uptime()),
      infrastructure: {
        sharedPersistenceBackend: infrastructure.sharedPersistenceBackend,
        rateLimitBackend: infrastructure.rateLimitBackend,
        sentryConfigured: infrastructure.sentryConfigured,
        strictAuthRequired: infrastructure.strictAuthRequired,
      },
      providers: {
        totalTracked: providers.totalTracked,
        healthyCount: providers.healthyCount,
        degradedCount: providers.degradedCount,
        openCircuits: providers.openCircuits,
      },
    });
  });

  app.get('/api/health/details', (req, res) => {
    const adminKey = String(req.headers['x-admin-secret'] || req.headers['x-admin-key'] || '').trim();
    const expectedKey = String(
      process.env.ADMIN_SECRET || process.env.ADMIN_SECRET_KEY || process.env.KINICH_ADMIN_KEY || ''
    ).trim();
    if (process.env.NODE_ENV === 'production' && (!expectedKey || adminKey !== expectedKey)) {
      return res.status(403).json({ status: 'error', error: 'Forbidden' });
    }
    return res.json({
      status: 'ok',
      version: '1.0.0',
      projectId: getFirebaseProjectId(),
      staging: getStagingConfigSummary(),
      infrastructure: getInfrastructureReadinessSummary(),
      providers: getProviderHealthSummary(),
    });
  });

  // Protected Route: Cryptographic Token Verification & Identity Endpoint
  app.get('/api/auth/verify', requireFirebaseAuth, (req, res) => {
    res.json({
      success: true,
      authenticated: true,
      uid: req.auth!.uid,
      email: req.auth!.email || null,
      emailVerified: req.auth!.emailVerified,
      projectId: req.auth!.projectId,
    });
  });

  app.post('/api/auth/verify', requireFirebaseAuth, (req, res) => {
    res.json({
      success: true,
      authenticated: true,
      uid: req.auth!.uid,
      email: req.auth!.email || null,
      emailVerified: req.auth!.emailVerified,
      projectId: req.auth!.projectId,
    });
  });

  // Protected Route: Authenticated User Quota & Rate Limit Status (UID derived strictly from verified token)
  app.get('/api/user/quota', requireFirebaseAuth, async (req, res) => {
    if (req.auth?.uid) {
      await Promise.all([
        ensureBillingUserHydrated(req.auth.uid),
        hydrateServerQuotaFromFirestore(req),
      ]);
    }
    const snapshot = getServerQuotaSnapshot(req);
    res.json({
      success: true,
      uid: req.auth!.uid,
      projectId: req.auth!.projectId,
      tier: 'authenticated',
      quota: snapshot,
    });
  });

  // Server-Authoritative Daily Quota & Tier Endpoints (supports both authenticated UID and IP fallback)
  app.get('/api/quota/status', async (req, res) => {
    if (req.auth?.uid) {
      await Promise.all([
        ensureBillingUserHydrated(req.auth.uid),
        hydrateServerQuotaFromFirestore(req),
      ]);
    }
    const snapshot = getServerQuotaSnapshot(req);
    res.json({
      success: true,
      authenticated: Boolean(req.auth?.uid),
      uid: req.auth?.uid || null,
      quota: snapshot,
    });
  });

  app.post('/api/quota/sync', async (req, res) => {
    if (req.auth?.uid) {
      await Promise.all([
        ensureBillingUserHydrated(req.auth.uid),
        hydrateServerQuotaFromFirestore(req),
      ]);
    }
    const snapshot = syncServerQuotaFromClient(req, req.body || {});
    res.json({
      success: true,
      authenticated: Boolean(req.auth?.uid),
      uid: req.auth?.uid || null,
      quota: snapshot,
    });
  });

  app.post('/api/quota/upgrade', async (req, res) => {
    const { plan } = req.body || {};
    if (plan !== 'spark' && plan !== 'fire') {
      return sendNormalizedError(
        res,
        400,
        'quota/invalid-plan',
        'Plan must be one of: spark ($3/mo), fire ($9/mo)'
      );
    }
    if (!req.auth?.uid) {
      return sendNormalizedError(
        res,
        401,
        'auth/missing-token',
        'Sign in and complete checkout to upgrade your plan.'
      );
    }
    await Promise.all([
      ensureBillingUserHydrated(req.auth.uid),
      hydrateServerQuotaFromFirestore(req),
    ]);
    const authoritativePlan = getAuthoritativePlanForUid(req.auth.uid);
    if (authoritativePlan !== plan && authoritativePlan !== 'fire') {
      return sendNormalizedError(
        res,
        403,
        'billing/verification_required',
        'Plan changes require a verified active subscription from checkout.'
      );
    }
    const snapshot = getServerQuotaSnapshot(req);
    res.json({
      success: true,
      authenticated: true,
      uid: req.auth.uid,
      quota: snapshot,
    });
  });
}
