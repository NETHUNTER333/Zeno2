import express from 'express';
import DodoPayments from 'dodopayments';
import {
  getDodoPaymentsApiKey,
  getDodoPaymentsEnvironment,
  sendNormalizedError,
} from './config';
import { upgradeServerSubscriptionPlan } from './rateLimiter';

export interface PaymentsRoutesDeps {
  keysAndRouters: Record<string, any>;
}

let cachedDodoClient: DodoPayments | null = null;
const cachedDodoProductIds: Record<string, string> = {};

export function getDodoPaymentsClient(): DodoPayments | null {
  if (cachedDodoClient) return cachedDodoClient;
  const bearerToken = getDodoPaymentsApiKey();
  if (!bearerToken) return null;
  const environment = getDodoPaymentsEnvironment();
  cachedDodoClient = new DodoPayments({
    bearerToken,
    environment,
    baseURL: null,
    timeout: 20 * 1000,
    maxRetries: 2,
  });
  return cachedDodoClient;
}

export async function resolveDodoProductIdForPlan(
  client: DodoPayments,
  plan: 'spark' | 'fire',
  keysAndRouters: Record<string, any>,
  explicitProductId?: string
): Promise<string> {
  if (explicitProductId && explicitProductId.trim()) {
    return explicitProductId.trim();
  }
  const envKey = plan === 'fire' ? process.env.DODO_FIRE_PRODUCT_ID : process.env.DODO_SPARK_PRODUCT_ID;
  if (envKey && envKey.trim()) {
    return envKey.trim();
  }
  const routerProdId =
    plan === 'fire'
      ? keysAndRouters?.dodoPayments?.fireProductId
      : keysAndRouters?.dodoPayments?.sparkProductId;
  if (routerProdId && String(routerProdId).trim()) {
    return String(routerProdId).trim();
  }
  if (cachedDodoProductIds[plan]) {
    return cachedDodoProductIds[plan];
  }

  try {
    const page = await client.products.list({ page_size: 20 });
    const items = Array.isArray((page as any)?.items) ? (page as any).items : [];
    const matched = items.find((p: any) =>
      String(p?.name || '')
        .toLowerCase()
        .includes(plan)
    );
    const chosen = matched || items[0];
    if (chosen?.product_id) {
      cachedDodoProductIds[plan] = String(chosen.product_id);
      return cachedDodoProductIds[plan];
    }
  } catch {}

  try {
    const priceCents = plan === 'fire' ? 700 : 300;
    const created = await client.products.create({
      name: plan === 'fire' ? 'Kinich Fire ($7/mo)' : 'Kinich Spark ($3/mo)',
      tax_category: 'saas',
      price: {
        type: 'one_time_price',
        price: priceCents,
        currency: 'USD',
        discount: 0,
        purchasing_power_parity: false,
      } as any,
    });
    if ((created as any)?.product_id) {
      cachedDodoProductIds[plan] = String((created as any).product_id);
      return cachedDodoProductIds[plan];
    }
  } catch {}

  return plan === 'fire' ? 'pdt_kinich_fire' : 'pdt_kinich_spark';
}

export function registerPaymentsRoutes(app: express.Express, deps: PaymentsRoutesDeps): void {
  app.get('/api/payments/status', (_req, res) => {
    const configured = Boolean(getDodoPaymentsApiKey());
    res.json({
      success: true,
      configured,
      environment: getDodoPaymentsEnvironment(),
    });
  });

  const handleCreateDodoCheckoutSession = async (req: express.Request, res: express.Response) => {
    try {
      const client = getDodoPaymentsClient();
      if (!client) {
        return sendNormalizedError(
          res,
          503,
          'payments/not-configured',
          'Dodo Payments SDK is not configured on the server'
        );
      }

      const {
        product_cart,
        product_id,
        quantity = 1,
        plan = 'spark',
        billingCycle = 'monthly',
        customer,
        return_url,
        metadata,
      } = req.body || {};

      const normalizedPlan: 'spark' | 'fire' = plan === 'fire' ? 'fire' : 'spark';
      let cart: Array<{ product_id: string; quantity: number }> = [];

      if (Array.isArray(product_cart) && product_cart.length > 0) {
        cart = product_cart.map((item: any) => ({
          product_id: String(item.product_id || '').trim(),
          quantity: Math.max(1, Number(item.quantity || 1)),
        }));
      } else {
        const resolvedProdId = await resolveDodoProductIdForPlan(
          client,
          normalizedPlan,
          deps.keysAndRouters,
          typeof product_id === 'string' ? product_id : undefined
        );
        cart = [{ product_id: resolvedProdId, quantity: Math.max(1, Number(quantity || 1)) }];
      }

      const origin =
        typeof req.headers.origin === 'string' && req.headers.origin.startsWith('http')
          ? req.headers.origin
          : process.env.APP_URL || 'http://localhost:3000';

      const sessionPayload: any = {
        product_cart: cart,
        return_url:
          typeof return_url === 'string' && return_url.startsWith('http')
            ? return_url
            : `${origin}/pricing?checkout=success&plan=${normalizedPlan}`,
        metadata: {
          plan: normalizedPlan,
          billing_cycle: String(billingCycle || 'monthly'),
          uid: String(req.auth?.uid || 'guest'),
          ...(metadata && typeof metadata === 'object' ? metadata : {}),
        },
      };

      if (customer && typeof customer === 'object') {
        sessionPayload.customer = customer;
      } else if (req.auth?.email) {
        sessionPayload.customer = { email: req.auth.email };
      }

      const checkoutSessionResponse = await client.checkoutSessions.create(sessionPayload, {
        timeout: 15 * 1000,
      });

      const snapshot = upgradeServerSubscriptionPlan(
        req,
        normalizedPlan,
        billingCycle === 'yearly' || billingCycle === 'annual' ? 'yearly' : 'monthly'
      );

      return res.json({
        success: true,
        session_id: checkoutSessionResponse.session_id,
        checkout_url: checkoutSessionResponse.checkout_url,
        plan: normalizedPlan,
        billingCycle,
        environment: getDodoPaymentsEnvironment(),
        quota: snapshot,
      });
    } catch (error: any) {
      return sendNormalizedError(
        res,
        error?.status && Number.isInteger(error.status) ? error.status : 500,
        'payments/checkout-failed',
        error?.message || 'Failed to create Dodo Payments checkout session'
      );
    }
  };

  app.post('/api/payments/checkout', handleCreateDodoCheckoutSession);
  app.post('/api/dodo/checkout-session', handleCreateDodoCheckoutSession);

  app.post('/api/payments/customer', async (req, res) => {
    try {
      const client = getDodoPaymentsClient();
      if (!client) {
        return sendNormalizedError(res, 503, 'payments/not-configured', 'Dodo Payments SDK not configured');
      }
      const { customer_id, email, name, metadata } = req.body || {};
      if (customer_id && typeof customer_id === 'string') {
        const retrieved = await client.customers.retrieve(customer_id.trim());
        return res.json({ success: true, customer: retrieved });
      }
      if (!email || typeof email !== 'string') {
        return sendNormalizedError(res, 400, 'payments/missing-email', 'Customer email is required');
      }
      const created = await client.customers.create({
        email: email.trim(),
        name: typeof name === 'string' && name.trim() ? name.trim() : email.split('@')[0],
        metadata: {
          user_id: String(req.auth?.uid || 'guest'),
          ...(metadata && typeof metadata === 'object' ? metadata : {}),
        },
      });
      return res.json({ success: true, customer: created });
    } catch (error: any) {
      return sendNormalizedError(
        res,
        error?.status || 500,
        'payments/customer-error',
        error?.message || 'Failed to manage Dodo Payments customer'
      );
    }
  });

  app.post('/api/payments/usage', async (req, res) => {
    try {
      const client = getDodoPaymentsClient();
      if (!client) {
        return sendNormalizedError(res, 503, 'payments/not-configured', 'Dodo Payments SDK not configured');
      }
      const { events } = req.body || {};
      if (!Array.isArray(events) || events.length === 0) {
        return sendNormalizedError(res, 400, 'payments/missing-events', 'events array is required');
      }
      await client.usageEvents.ingest({ events });
      return res.json({ success: true, ingested: events.length });
    } catch (error: any) {
      return sendNormalizedError(
        res,
        error?.status || 500,
        'payments/usage-error',
        error?.message || 'Failed to ingest usage events'
      );
    }
  });
}
