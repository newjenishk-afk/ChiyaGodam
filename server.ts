import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { ChiyaGodamStore, DomainError, type Actor } from './src/server/store';
import type { DataMode, Profile } from './src/types/domain';

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.resolve(process.cwd(), process.env.CHIYA_DATA_FILE || '.data/chiya-godam-store.json');
const ACTIVE_MODE: DataMode =
  process.env.VITE_DATA_MODE === 'supabase'
    ? 'supabase'
    : process.env.VITE_DATA_MODE === 'demo'
    ? 'demo'
    : 'shared-demo';

const store = new ChiyaGodamStore(DATA_FILE);

interface SessionEntry {
  token: string;
  userId: string;
  role: 'admin' | 'waiter';
  displayName: string;
  createdAt: number;
}

const staffSessions = new Map<string, SessionEntry>();

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function getAuthToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.chiya_session) return cookies.chiya_session;
  return null;
}

function resolveActor(req: express.Request): Actor | null {
  const token = getAuthToken(req);
  if (!token) return null;
  const entry = staffSessions.get(token);
  if (!entry) return null;
  const profile = store.getStateClone().staffProfiles.find((p) => p.id === entry.userId && p.isActive);
  if (!profile) {
    staffSessions.delete(token);
    return null;
  }
  return { id: profile.id, name: profile.displayName, role: profile.role };
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || forwardedProto === 'https';
  const attrs = [
    `chiya_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${12 * 3600}`,
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || forwardedProto === 'https';
  res.setHeader(
    'Set-Cookie',
    `chiya_session=; Path=/; HttpOnly; Max-Age=0; ${isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax'}`
  );
}

function handleError(res: express.Response, err: unknown): void {
  if (err instanceof DomainError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message || 'Invalid input.', code: 'VALIDATION_ERROR' });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function isOriginTrusted(req: express.Request): boolean {
  if (!req.headers.origin) return true;
  if (req.headers['x-requested-with']) return true;
  try {
    const originHost = new URL(req.headers.origin).host;
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return originHost === reqHost;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Live API endpoints must never be served from stale caches
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Basic security check for mutating cookie-authenticated requests
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.headers.authorization && req.headers.cookie) {
      if (!isOriginTrusted(req)) {
        res.status(403).json({ error: 'Cross-origin mutation blocked.', code: 'CSRF_BLOCKED' });
        return;
      }
    }
    next();
  });

  // Lightweight per-IP rate limit for public guest endpoints (120 req/min)
  const guestRate = new Map<string, { count: number; resetAt: number }>();
  function limitGuest(req: express.Request, res: express.Response, next: express.NextFunction) {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const bucket = guestRate.get(key);
    if (!bucket || bucket.resetAt < now) {
      guestRate.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > 180) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.', code: 'RATE_LIMITED' });
      return;
    }
    next();
  }

  // ==================== HEALTH & CONFIG ====================
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: ACTIVE_MODE, businessDate: store.getBusinessDate(), at: new Date().toISOString() });
  });

  // ==================== AUTH ====================
  app.get('/api/auth/session', (req, res) => {
    const token = getAuthToken(req);
    const actor = resolveActor(req);
    if (!actor || !token) {
      res.json({ session: null });
      return;
    }
    const profile = store.getStateClone().staffProfiles.find((p) => p.id === actor.id) as Profile;
    res.json({ session: { token, user: profile, mode: ACTIVE_MODE } });
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const schema = z.object({
        role: z.enum(['admin', 'waiter']).optional(),
        username: z.string().trim().optional(),
        passcode: z.string().optional(),
      });
      const body = schema.parse(req.body || {});
      const state = store.getStateClone();

      let profile: Profile | undefined;
      if (body.username) {
        profile = state.staffProfiles.find((p) => p.username === body.username?.toLowerCase() && p.isActive);
      } else if (body.role) {
        profile = state.staffProfiles.find((p) => p.role === body.role && p.isActive);
      }
      if (!profile) {
        res.status(401).json({ error: 'No active staff account found for that login.', code: 'INVALID_LOGIN' });
        return;
      }

      // Enforce optional server-side passcode when configured in env
      const configuredPasscode =
        profile.role === 'admin'
          ? process.env.CHIYA_DEMO_ADMIN_PASSCODE
          : process.env.CHIYA_DEMO_WAITER_PASSCODE;
      if (configuredPasscode && configuredPasscode.trim().length > 0) {
        if (!body.passcode || !safeEqual(body.passcode, configuredPasscode.trim())) {
          res.status(401).json({ error: 'Incorrect staff passcode.', code: 'INVALID_PASSCODE' });
          return;
        }
      }

      const token = crypto.randomBytes(24).toString('base64url');
      staffSessions.set(token, {
        token,
        userId: profile.id,
        role: profile.role,
        displayName: profile.displayName,
        createdAt: Date.now(),
      });
      setSessionCookie(req, res, token);
      res.json({ session: { token, user: profile, mode: ACTIVE_MODE } });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = getAuthToken(req);
    if (token) staffSessions.delete(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ==================== PUBLIC / GUEST ====================
  app.get('/api/menu', limitGuest, (_req, res) => {
    res.json(store.getPublicMenuSnapshot(ACTIVE_MODE));
  });

  app.post('/api/guest/open-table', limitGuest, async (req, res) => {
    try {
      const schema = z.object({
        tableToken: z.string().min(4),
        guestSessionId: z.string().nullable().optional(),
      });
      const body = schema.parse(req.body);
      const snap = await store.openGuestTableSession(body.tableToken, body.guestSessionId || null, ACTIVE_MODE);
      res.json(snap);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/guest/snapshot', limitGuest, (req, res) => {
    try {
      const guestSessionId = String(req.query.guestSessionId || '');
      const tableToken = String(req.query.tableToken || '');
      if (!guestSessionId || !tableToken) {
        res.status(400).json({ error: 'Missing guest session or table token.', code: 'BAD_REQUEST' });
        return;
      }
      res.json(store.getGuestSnapshot(guestSessionId, tableToken, ACTIVE_MODE));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/guest/orders', limitGuest, async (req, res) => {
    try {
      const schema = z.object({
        guestSessionId: z.string().min(4),
        tableToken: z.string().min(4),
        idempotencyKey: z.string().min(6),
        items: z.array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(50),
            optionIds: z.array(z.string()).optional(),
            notes: z.string().max(120).optional(),
          })
        ).min(1),
        notes: z.string().max(160).optional(),
      });
      const body = schema.parse(req.body);
      const order = await store.placeOrder({
        source: 'qr',
        guestSessionId: body.guestSessionId,
        tableToken: body.tableToken,
        actor: { id: body.guestSessionId, name: 'QR Guest', role: 'guest' },
        items: body.items,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey,
        // Disable free-text notes in public shared-demo mode per specification
        disallowFreeText: ACTIVE_MODE === 'shared-demo',
      });
      res.status(201).json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/guest/requests', limitGuest, async (req, res) => {
    try {
      const schema = z.object({
        guestSessionId: z.string().min(4),
        tableToken: z.string().min(4),
        reason: z.enum(['take_order', 'bring_water', 'need_assistance', 'modify_order', 'request_bill']),
      });
      const body = schema.parse(req.body);
      const created = await store.createWaiterRequest(body);
      res.status(201).json(created);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== STAFF ====================
  function requireStaff(req: express.Request, res: express.Response): Actor | null {
    const actor = resolveActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Please sign in to continue.', code: 'UNAUTHORIZED' });
      return null;
    }
    return actor;
  }

  app.get('/api/staff/snapshot', (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    res.json(store.getStaffSnapshot(actor, ACTIVE_MODE));
  });

  app.post('/api/staff/orders', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const schema = z.object({
        tableId: z.string().min(1),
        source: z.enum(['waiter', 'admin_pos']),
        idempotencyKey: z.string().min(6),
        items: z.array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(50),
            optionIds: z.array(z.string()).optional(),
            notes: z.string().max(120).optional(),
          })
        ).min(1),
        notes: z.string().max(160).optional(),
      });
      const body = schema.parse(req.body);
      const order = await store.placeOrder({
        source: body.source,
        tableId: body.tableId,
        actor,
        items: body.items,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey,
        disallowFreeText: ACTIVE_MODE === 'shared-demo',
      });
      res.status(201).json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/staff/orders/:id/status', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const schema = z.object({
        status: z.enum(['pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled']),
        reason: z.string().max(120).optional(),
      });
      const body = schema.parse(req.body);
      const order = await store.updateOrderStatus(req.params.id, body.status, actor, body.reason);
      res.json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/staff/orders/:id/items/:itemId', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const schema = z.object({
        quantity: z.number().int().min(1).max(50).optional(),
        isCancelled: z.boolean().optional(),
        reason: z.string().max(120).optional(),
      });
      const body = schema.parse(req.body);
      const order = await store.editOrderItem(req.params.id, req.params.itemId, body, actor);
      res.json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/staff/orders/:id/transfer', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { targetTableId } = z.object({ targetTableId: z.string().min(1) }).parse(req.body);
      res.json(await store.transferOrder(req.params.id, targetTableId, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/staff/requests/:id', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { status } = z.object({ status: z.enum(['open', 'acknowledged', 'completed']) }).parse(req.body);
      res.json(await store.updateWaiterRequestStatus(req.params.id, status, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/staff/notifications/read', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { id } = z.object({ id: z.string().optional() }).parse(req.body || {});
      await store.markNotificationsRead(actor, id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN OPERATIONS ====================
  app.post('/api/admin/tables', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({ name: z.string().max(40).optional(), seats: z.number().int().min(1).max(20).default(4) }).parse(req.body);
      res.status(201).json(await store.createTable(body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/tables/:id', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        name: z.string().min(1).max(40).optional(),
        nameNe: z.string().min(1).max(40).optional(),
        seats: z.number().int().min(1).max(20).optional(),
        lifecycleStatus: z.enum(['active', 'disabled', 'archived']).optional(),
      }).parse(req.body);
      res.json(await store.updateTable(req.params.id, body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/tables/:id/rotate-qr', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      res.json(await store.rotateTableQr(req.params.id, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/tables/:id/visit', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { action } = z.object({ action: z.enum(['open', 'close']) }).parse(req.body);
      res.json(await store.openOrCloseEmptyVisit(req.params.id, action, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/tables/merge', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { sourceTableId, targetTableId } = z.object({
        sourceTableId: z.string().min(1),
        targetTableId: z.string().min(1),
      }).parse(req.body);
      res.json(await store.mergeVisits(sourceTableId, targetTableId, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/billing/:tableId/lock', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      res.json(await store.lockTableForCheckout(req.params.tableId, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/billing/:tableId/reopen', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      res.json(await store.reopenTableCheckout(req.params.tableId, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/billing/:tableId/discount', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        discountType: z.enum(['none', 'fixed', 'percent']),
        discountValue: z.number().int().min(0),
      }).parse(req.body);
      res.json(await store.setSessionDiscount(req.params.tableId, body.discountType, body.discountValue, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/billing/:tableId/settle', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        method: z.enum(['cash', 'esewa', 'khalti', 'bank_qr', 'other']),
        amountReceivedPaisa: z.number().int().min(0),
        digitalVerified: z.boolean().optional(),
        idempotencyKey: z.string().min(6),
      }).parse(req.body);
      res.json(await store.settleCheckout({
        tableId: req.params.tableId,
        ...body,
        isSimulated: ACTIVE_MODE !== 'supabase',
        actor,
      }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/billing/:tableId/credit', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        customerRef: z.string().min(1).max(60),
        dueDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
        paidNowPaisa: z.number().int().min(0).optional(),
        paidNowMethod: z.enum(['cash', 'esewa', 'khalti', 'bank_qr', 'other']).optional(),
        digitalVerified: z.boolean().optional(),
        idempotencyKey: z.string().min(6),
      }).parse(req.body);
      res.json(await store.issueCredit({
        tableId: req.params.tableId,
        ...body,
        dueDate: body.dueDate || null,
        isSimulated: ACTIVE_MODE !== 'supabase',
        actor,
        isSharedDemo: ACTIVE_MODE === 'shared-demo',
      }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/credits/manual', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        customerName: z.string().min(2).max(80),
        customerPhone: z.string().max(25).nullable().optional(),
        amountPaisa: z.number().int().min(1),
        dueDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(''), z.null()]).optional(),
        notes: z.string().max(180).optional(),
        idempotencyKey: z.string().min(6),
      }).parse(req.body);
      res.status(201).json(await store.createManualCredit({
        customerName: body.customerName,
        customerPhone: body.customerPhone || null,
        amountPaisa: body.amountPaisa,
        dueDate: body.dueDate || null,
        notes: body.notes || '',
        idempotencyKey: body.idempotencyKey,
        actor,
      }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/credits/:creditId/settle', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        method: z.enum(['cash', 'esewa', 'khalti', 'bank_qr', 'other']),
        digitalVerified: z.boolean().optional(),
        idempotencyKey: z.string().min(6),
      }).parse(req.body);
      res.json(await store.settleCredit({
        creditId: req.params.creditId,
        ...body,
        isSimulated: ACTIVE_MODE !== 'supabase',
        actor,
      }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/products', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        id: z.string().optional(),
        categoryId: z.string().min(1),
        name: z.string().min(1).max(80),
        nameNe: z.string().max(80).optional(),
        description: z.string().max(240).optional(),
        descriptionNe: z.string().max(240).optional(),
        priceRs: z.number().min(0).max(100000).optional(),
        pricePaisa: z.number().int().min(0).optional(),
        imageUrl: z.string().nullable().optional(),
        visualKey: z.string().optional(),
        isAvailable: z.boolean().optional(),
        isFeatured: z.boolean().optional(),
        isArchived: z.boolean().optional(),
        supportsTeaOptions: z.boolean().optional(),
        supportsSugarOptions: z.boolean().optional(),
      }).parse(req.body);
      res.json(await store.upsertProduct(body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/categories', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        id: z.string().optional(),
        name: z.string().min(1).max(60),
        nameNe: z.string().max(60).optional(),
        sortOrder: z.number().int().optional(),
        isActive: z.boolean().optional(),
        isArchived: z.boolean().optional(),
      }).parse(req.body);
      res.json(await store.upsertCategory(body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/staff', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        id: z.string().optional(),
        username: z.string().min(3).max(40),
        displayName: z.string().min(2).max(60),
        role: z.enum(['admin', 'waiter']),
        isActive: z.boolean().default(true),
      }).parse(req.body);
      res.json(await store.upsertStaff(body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/settings', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const body = z.object({
        shopName: z.string().min(1).max(80).optional(),
        shopNameNe: z.string().max(80).optional(),
        tagline: z.string().max(180).optional(),
        taglineNe: z.string().max(180).optional(),
        address: z.string().max(180).optional(),
        addressNe: z.string().max(180).optional(),
        phone: z.string().max(40).optional(),
        openingHours: z.string().max(60).optional(),
        defaultLanguage: z.enum(['en', 'ne']).optional(),
        taxEnabled: z.boolean().optional(),
        vatRateBps: z.number().int().min(0).max(5000).optional(),
        serviceEnabled: z.boolean().optional(),
        serviceRateBps: z.number().int().min(0).max(5000).optional(),
        merchantQrUrl: z.string().max(400000).optional(),
        receiptFooter: z.string().max(240).optional(),
        receiptFooterNe: z.string().max(240).optional(),
        soundEnabled: z.boolean().optional(),
        publicOrigin: z.string().max(200).optional(),
        shopOpen: z.boolean().optional(),
        onlineOrderingEnabled: z.boolean().optional(),
      }).parse(req.body);
      res.json(await store.updateSettings(body, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/demo/advance-clock', async (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    try {
      const { days } = z.object({ days: z.number().int().min(1).max(14) }).parse(req.body);
      res.json(await store.advanceDemoClock(days, actor));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/demo/reset', (req, res) => {
    const actor = requireStaff(req, res);
    if (!actor) return;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Admin permission required.', code: 'FORBIDDEN' });
      return;
    }
    if (ACTIVE_MODE === 'supabase') {
      res.status(403).json({ error: 'Demo reset is disabled in production.', code: 'FORBIDDEN' });
      return;
    }
    store.resetToSeed();
    res.json({ ok: true });
  });

  // ==================== VITE / STATIC ====================
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  store.subscribe((event) => {
    const payload = JSON.stringify({ type: 'event', event });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(payload);
        } catch {
          // Ignore send errors
        }
      }
    }
  });

  wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'connected', at: new Date().toISOString(), mode: ACTIVE_MODE }));
    socket.on('error', () => {
      // Ignore client errors
    });
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));
  if (isProd) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Chiya Godam (${ACTIVE_MODE}) running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chiya Godam server:', err);
  process.exit(1);
});
