import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BrokerSecurityError,
  CONSENT_CAPABILITIES,
  CryptoSecurityError,
  ManifestValidationError,
  QuantMiniBroker,
  REVOCATION_LEVELS,
  RevocationError,
  RevocationRegistry,
  ZipSecurityError,
  buildQminiappZip,
  exportEd25519Jwk,
  parseQminiappZip,
  signBundleEnvelope,
  signConsentGrant,
} from './index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WEB_ROOT = path.resolve(__dirname, '../../../apps/web');

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export const DEFAULT_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
});

const STATIC_CSP = [
  "default-src 'none'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function createCatalogSpecs() {
  return [
    {
      developerId: 'dev-citybite-01',
      trustScore: 0.98,
      trustBadge: {
        tier: 'verified_business',
        label: 'Verified Business',
        issuer: 'QuantOfficial',
      },
      accent: '#07C160',
      categoryLabel: 'Food & Local',
      manifest: {
        manifest_version: 1,
        app_id: 'city-bite',
        version: '2.4.1',
        build_id: '2026.12.10-1',
        display_name: 'CityBite',
        tagline: 'Fresh local dining & instant table checkout',
        category: 'lifestyle',
        capabilities: [
          'profile.nickname',
          'avatar',
          'location.city',
          'camera.capture',
          'file.read',
          'payment.inapp',
          'storage.local',
          'network.https_only',
        ],
        network: {
          https_only: true,
          domains: ['api.citybite.example'],
          allowed_origins: ['https://api.citybite.example'],
        },
        storage: { quota_mb: 16 },
        entry: 'build/app.js',
        min_runtime: '1.0.0',
        age_rating: '12+',
        privacy: {
          collects_pii: true,
          shares_with_third_parties: false,
          policy_url: 'https://api.citybite.example/privacy',
        },
        declarations: {
          no_background_location: true,
          no_ads_sdk: true,
          no_external_analytics: true,
        },
      },
      buildJs: 'export function init() { return { app: "city-bite", mode: "sandboxed" }; }',
    },
    {
      developerId: 'dev-transit-in',
      trustScore: 0.99,
      trustBadge: {
        tier: 'verified_business',
        label: 'Verified Business',
        issuer: 'QuantOfficial',
      },
      accent: '#0284C7',
      categoryLabel: 'Transit & Passes',
      manifest: {
        manifest_version: 1,
        app_id: 'metro-pass',
        version: '1.8.0',
        build_id: '2026.12.09-4',
        display_name: 'MetroPass',
        tagline: 'QR metro gates, smart cards & route passes',
        category: 'travel',
        capabilities: [
          'profile.nickname',
          'location.city',
          'payment.inapp',
          'storage.local',
          'network.https_only',
        ],
        network: {
          https_only: true,
          domains: ['transit.quantrinity.example'],
          allowed_origins: ['https://transit.quantrinity.example'],
        },
        storage: { quota_mb: 8 },
        entry: 'build/app.js',
        min_runtime: '1.0.0',
        age_rating: '12+',
        declarations: {
          no_background_location: true,
          no_ads_sdk: true,
          no_external_analytics: true,
        },
      },
      buildJs: 'export function init() { return { app: "metro-pass", mode: "sandboxed" }; }',
    },
    {
      developerId: 'dev-creator-studio',
      trustScore: 0.94,
      trustBadge: {
        tier: 'verified_creator',
        label: 'Verified Creator',
        issuer: 'QuantOfficial',
      },
      accent: '#7C3AED',
      categoryLabel: 'AR & Media',
      manifest: {
        manifest_version: 1,
        app_id: 'lens-craft',
        version: '3.1.0',
        build_id: '2026.12.08-2',
        display_name: 'LensCraft Studio',
        tagline: 'On-device spatial filters & frame presets',
        category: 'tools',
        capabilities: [
          'profile.nickname',
          'avatar',
          'camera.capture',
          'album.pick',
          'storage.local',
          'network.https_only',
        ],
        network: {
          https_only: true,
          domains: ['cdn.lenscraft.example'],
          allowed_origins: ['https://cdn.lenscraft.example'],
        },
        storage: { quota_mb: 20 },
        entry: 'build/app.js',
        min_runtime: '1.0.0',
        age_rating: '4+',
        declarations: {
          no_background_location: true,
          no_ads_sdk: true,
          no_external_analytics: true,
        },
      },
      buildJs: 'export function init() { return { app: "lens-craft", mode: "sandboxed" }; }',
    },
    {
      developerId: 'dev-fintech-tools',
      trustScore: 0.96,
      trustBadge: {
        tier: 'verified_business',
        label: 'Verified Business',
        issuer: 'QuantOfficial',
      },
      accent: '#0D9488',
      categoryLabel: 'Group Bills',
      manifest: {
        manifest_version: 1,
        app_id: 'split-ledger',
        version: '1.2.4',
        build_id: '2026.12.07-9',
        display_name: 'SplitLedger',
        tagline: 'Shared trip expenses & merchant receipt splits',
        category: 'finance',
        capabilities: [
          'profile.nickname',
          'file.read',
          'payment.inapp',
          'storage.local',
          'network.https_only',
        ],
        network: {
          https_only: true,
          domains: ['api.splitledger.example'],
          allowed_origins: ['https://api.splitledger.example'],
        },
        storage: { quota_mb: 12 },
        entry: 'build/app.js',
        min_runtime: '1.0.0',
        age_rating: '12+',
        declarations: {
          no_background_location: true,
          no_ads_sdk: true,
          no_external_analytics: true,
        },
      },
      buildJs: 'export function init() { return { app: "split-ledger", mode: "sandboxed" }; }',
    },
  ];
}

function buildSignedCatalog(bundlePrivateKey, bundleKid, issuedAt) {
  const catalog = new Map();
  for (const spec of createCatalogSpecs()) {
    const zipBuffer = buildQminiappZip({
      'manifest.json': Buffer.from(JSON.stringify(spec.manifest), 'utf8'),
      'build/app.js': Buffer.from(spec.buildJs, 'utf8'),
      'assets/icon.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>', 'utf8'),
    });
    const parsed = parseQminiappZip(zipBuffer);
    const envelope = signBundleEnvelope({
      appId: spec.manifest.app_id,
      version: spec.manifest.version,
      manifestSha256: parsed.manifestSha256,
      buildTreeSha256: parsed.buildTreeSha256,
      bundleSha256: parsed.bundleSha256,
      kid: bundleKid,
      privateKey: bundlePrivateKey,
      issuedAt,
    });
    catalog.set(spec.manifest.app_id, {
      ...spec,
      zipBuffer,
      envelope: {
        ...envelope,
        expectedBundleSha256: parsed.bundleSha256,
      },
    });
  }
  return catalog;
}

function applySecurityHeaders(res, csp) {
  for (const [k, v] of Object.entries(DEFAULT_SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
  res.setHeader('Content-Security-Policy', csp);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  applySecurityHeaders(res, API_CSP);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        const err = new BrokerSecurityError('BODY_TOO_LARGE', 'Request payload exceeds 2 MB limit');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new BrokerSecurityError('INVALID_JSON_OBJECT', 'JSON body must be an object');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new BrokerSecurityError('INVALID_JSON', 'Malformed JSON request body');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function mapBrokerErrorStatus(err) {
  if (typeof err?.statusCode === 'number') return err.statusCode;
  if (
    err instanceof ZipSecurityError ||
    err instanceof ManifestValidationError ||
    err instanceof CryptoSecurityError ||
    err instanceof RevocationError
  ) {
    return 403;
  }
  if (err instanceof BrokerSecurityError) {
    if (err.code === 'SESSION_NOT_FOUND') return 404;
    if (
      err.code === 'CAPABILITY_EMPTY' ||
      err.code === 'DEVELOPER_ID_REQUIRED' ||
      err.code === 'SESSION_IDENTITY_REQUIRED' ||
      err.code === 'INVALID_REQUEST'
    ) {
      return 400;
    }
    return 403;
  }
  return 500;
}

export function createQuantChatServer(options = {}) {
  const webRoot = path.resolve(options.webRoot ?? DEFAULT_WEB_ROOT);
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const initTime = nowSeconds();

  const bundleKeys = options.bundleKeys ?? crypto.generateKeyPairSync('ed25519');
  const consentKeys = options.consentKeys ?? crypto.generateKeyPairSync('ed25519');
  const bundleKid = options.bundleKid ?? 'quant-studio-sign-2026-q4';
  const consentKid = options.consentKid ?? 'quant-host-consent-2026-q4';

  const bundleJwks = options.bundleJwks ?? {
    keys: [exportEd25519Jwk(bundleKeys.publicKey, { kid: bundleKid, createdAt: initTime - 60 })],
  };
  const consentJwks = options.consentJwks ?? {
    keys: [exportEd25519Jwk(consentKeys.publicKey, { kid: consentKid, createdAt: initTime - 60 })],
  };

  const tokenSecret =
    options.tokenSecret ?? crypto.randomBytes(32).toString('hex');

  const revocationRegistry = options.revocationRegistry ?? new RevocationRegistry();
  if (!options.revocationRegistry && options.seedDefaultCrl !== false) {
    revocationRegistry.revoke({
      targetType: 'app_id',
      targetId: 'shady-scraper',
      version: '*',
      level: REVOCATION_LEVELS.L3_KILL,
      reason: 'Undeclared contact harvesting blocked by QuantTrust automated gate',
      evidenceRef: 'QT-INC-2026-0419',
      operators: ['quant-trust-bot', 'sec-ops-lead'],
      revokedAt: initTime - 3600,
    });
  }

  const broker =
    options.broker ??
    new QuantMiniBroker({
      bundleJwks,
      consentJwks,
      tokenSecret,
      revocationRegistry,
      hostRuntimeVersion: options.hostRuntimeVersion ?? '1.0.0',
      minTrustScore: options.minTrustScore ?? 0.7,
    });

  const catalog = buildSignedCatalog(bundleKeys.privateKey, bundleKid, initTime - 60);

  async function handleApi(req, res, pathname) {
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'quant-chat/mini-broker',
        hostRuntimeVersion: broker.hostRuntimeVersion,
        activeSessions: broker.sessions.size,
        crlCount: broker.revocationRegistry.entries.length,
        catalogCount: catalog.size,
        timestamp: new Date().toISOString(),
      });
    }

    if (req.method === 'GET' && pathname === '/v1/mini/crl') {
      return sendJson(res, 200, {
        ok: true,
        count: broker.revocationRegistry.entries.length,
        entries: broker.revocationRegistry.entries,
        generatedAt: nowSeconds(),
      });
    }

    if (req.method === 'GET' && pathname === '/v1/mini/catalog') {
      const items = [...catalog.values()].map((item) => ({
        appId: item.manifest.app_id,
        displayName: item.manifest.display_name,
        tagline: item.manifest.tagline,
        version: item.manifest.version,
        category: item.manifest.category,
        categoryLabel: item.categoryLabel,
        accent: item.accent,
        developerId: item.developerId,
        trustScore: item.trustScore,
        trustBadge: item.trustBadge,
        capabilities: item.manifest.capabilities,
        domains: item.manifest.network.domains,
      }));
      return sendJson(res, 200, { ok: true, items });
    }

    if (req.method === 'POST' && pathname === '/v1/mini/verify') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, mapBrokerErrorStatus(err), {
          ok: false,
          verified: false,
          error: { code: err.code ?? 'BAD_REQUEST', message: err.message },
        });
      }

      const sub = typeof body.sub === 'string' && body.sub.trim() ? body.sub.trim() : 'qid-arpita-01';
      const deviceId =
        typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : 'web-shell-01';
      const now = nowSeconds();

      try {
        let bundleBuffer;
        let envelope;
        let developerId;
        let trustScore;
        let trustBadge = {
          tier: 'verified_business',
          label: 'Verified Business',
          issuer: 'QuantOfficial',
        };

        if (typeof body.bundleBase64 === 'string' && body.bundleBase64.length > 0) {
          bundleBuffer = Buffer.from(body.bundleBase64, 'base64');
          envelope = body.envelope ?? {};
          developerId = body.developerId;
          trustScore = body.trustScore ?? 1.0;
        } else if (typeof body.appId === 'string' && body.appId.trim().length > 0) {
          const item = catalog.get(body.appId.trim());
          if (!item) {
            return sendJson(res, 404, {
              ok: false,
              verified: false,
              error: {
                code: 'MINIAPP_NOT_FOUND',
                message: `Unknown QuantMini app "${body.appId}"`,
              },
            });
          }
          bundleBuffer = Buffer.from(item.zipBuffer);
          if (body.tamperTest === true) {
            const mid = Math.floor(bundleBuffer.length / 2);
            bundleBuffer[mid] ^= 0xff;
          }
          envelope = item.envelope;
          developerId = body.developerId ?? item.developerId;
          trustScore = body.trustScore ?? item.trustScore;
          trustBadge = item.trustBadge;
        } else {
          return sendJson(res, 400, {
            ok: false,
            verified: false,
            error: {
              code: 'INVALID_VERIFY_PAYLOAD',
              message: 'Provide either appId or bundleBase64 + envelope',
            },
          });
        }

        const shouldLaunch = body.launch !== false;
        const verified = broker.verifyBundle({
          bundleBuffer,
          envelope,
          developerId,
          trustScore,
          mode: 'runtime',
          now,
        });

        let session = null;
        if (shouldLaunch) {
          session = broker.launchSession({
            bundleBuffer,
            envelope,
            developerId,
            sub,
            deviceId,
            trustScore,
            now,
          });
        }

        const consentCapabilities = verified.declaredCapabilities.filter((c) => CONSENT_CAPABILITIES.has(c));

        return sendJson(res, 200, {
          ok: true,
          verified: true,
          sessionId: session?.sessionId ?? null,
          status: session?.status ?? 'VERIFIED',
          appId: verified.appId,
          version: verified.version,
          displayName: verified.manifest.display_name,
          tagline: verified.manifest.tagline ?? '',
          developerId: verified.developerId,
          kid: verified.kid,
          bundleSha256: verified.bundleSha256,
          manifestSha256: verified.manifestSha256,
          enforcedCsp: verified.enforcedCsp,
          allowedOrigins: verified.allowedOrigins,
          declaredCapabilities: verified.declaredCapabilities,
          basicCapabilities: session?.basicCapabilities ?? [],
          consentCapabilities,
          storageQuotaMb: verified.storageQuotaMb,
          crlStatus: verified.crlStatus,
          trustBadge,
        });
      } catch (err) {
        return sendJson(res, mapBrokerErrorStatus(err), {
          ok: false,
          verified: false,
          error: {
            code: err.code ?? 'VERIFICATION_FAILED',
            message: err.message,
            details: err.details ?? {},
          },
        });
      }
    }

    if (req.method === 'POST' && pathname === '/v1/mini/consent') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, mapBrokerErrorStatus(err), {
          ok: false,
          decision: 'denied',
          error: { code: err.code ?? 'BAD_REQUEST', message: err.message },
        });
      }

      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      const session = broker.sessions.get(sessionId);
      if (!session) {
        return sendJson(res, 404, {
          ok: false,
          decision: 'denied',
          error: {
            code: 'SESSION_NOT_FOUND',
            message: `Unknown QuantMini session "${sessionId}"`,
          },
        });
      }

      if (body.decision !== 'approve') {
        return sendJson(res, 403, {
          ok: false,
          decision: 'denied',
          error: {
            code: 'CONSENT_USER_DENIED',
            message: 'User denied explicit consent request (fail-closed)',
          },
        });
      }

      const capabilities = Array.isArray(body.capabilities) ? body.capabilities : [];
      if (capabilities.length === 0) {
        return sendJson(res, 400, {
          ok: false,
          decision: 'denied',
          error: {
            code: 'CAPABILITY_EMPTY',
            message: 'capabilities must be a non-empty array',
          },
        });
      }

      const now = nowSeconds();
      const sub = typeof body.sub === 'string' && body.sub.trim() ? body.sub.trim() : session.sub;
      const deviceId =
        typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : session.deviceId;
      const reason =
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : 'Explicit user consent granted via QuantMini Consent Sheet';
      const remember = Boolean(body.remember);
      const isPayment = capabilities.includes('payment.inapp');
      const defaultTtl = isPayment ? 300 : 900;
      const ttlSeconds = Number.isInteger(body.ttlSeconds) ? body.ttlSeconds : defaultTtl;

      try {
        let consentGrant = body.consentGrant ?? null;
        const grantId = crypto.randomUUID();

        if (!consentGrant) {
          const needsConsent = capabilities.some((c) => CONSENT_CAPABILITIES.has(c));
          if (needsConsent) {
            consentGrant = signConsentGrant(
              {
                grantId,
                sub,
                deviceId,
                appId: session.appId,
                version: session.version,
                developerId: session.developerId,
                capabilities,
                reason,
                issuedAt: now,
                expiresAt: now + 300,
                remember,
              },
              consentKeys.privateKey,
              consentKid,
            );
          }
        }

        const minted = broker.requestCapabilityToken({
          sessionId,
          capabilities,
          consentGrant,
          ttlSeconds,
          now,
        });

        let egressCheck = null;
        if (typeof body.targetUrl === 'string' && body.targetUrl.trim().length > 0) {
          egressCheck = broker.authorizeRuntimeCall({
            token: minted.token,
            requiredCapability: capabilities[0],
            expectedAppId: session.appId,
            expectedSub: session.sub,
            expectedDeviceId: session.deviceId,
            targetUrl: body.targetUrl.trim(),
            now,
          });
        }

        return sendJson(res, 200, {
          ok: true,
          decision: 'approved',
          grantId,
          token: minted.token,
          claims: {
            jti: minted.payload.jti,
            session_id: minted.payload.session_id,
            app_id: minted.payload.app_id,
            caps: minted.payload.caps,
            iat: minted.payload.iat,
            exp: minted.payload.exp,
            ttl_seconds: minted.payload.exp - minted.payload.iat,
          },
          egressCheck: egressCheck
            ? { authorized: egressCheck.authorized, validatedUrl: egressCheck.validatedUrl }
            : null,
        });
      } catch (err) {
        return sendJson(res, mapBrokerErrorStatus(err), {
          ok: false,
          decision: 'denied',
          error: {
            code: err.code ?? 'CONSENT_FAILED',
            message: err.message,
            details: err.details ?? {},
          },
        });
      }
    }

    return sendJson(res, 404, {
      ok: false,
      error: { code: 'NOT_FOUND', message: `Unknown endpoint ${req.method} ${pathname}` },
    });
  }

  function handleStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, {
        ok: false,
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and HEAD are supported for static assets' },
      });
    }

    const mapped = pathname === '/' ? '/index.html' : pathname;
    let decoded;
    try {
      decoded = decodeURIComponent(mapped);
    } catch {
      return sendJson(res, 400, { ok: false, error: { code: 'BAD_PATH', message: 'Malformed URI path' } });
    }

    if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) {
      return sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN_PATH', message: 'Path traversal forbidden' } });
    }

    const candidate = path.resolve(webRoot, `.${decoded}`);
    const relative = path.relative(webRoot, candidate);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN_PATH', message: 'Access outside web root denied' } });
    }

    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      return sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: `Asset not found: ${pathname}` } });
    }

    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const content = fs.readFileSync(candidate);

    res.statusCode = 200;
    applySecurityHeaders(res, STATIC_CSP);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=300');
    res.setHeader('Content-Length', content.length);

    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(content);
  }

  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const rawPath = rawUrl.split('?')[0];
    if (/(?:\.\.|%2e%2e|\\|%5c|\0|%00)/i.test(rawPath)) {
      return sendJson(res, 403, {
        ok: false,
        error: { code: 'FORBIDDEN_PATH', message: 'Path traversal forbidden' },
      });
    }

    const reqUrl = new URL(rawUrl, 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (pathname === '/health' || pathname.startsWith('/v1/')) {
      Promise.resolve(handleApi(req, res, pathname)).catch((err) => {
        sendJson(res, 500, {
          ok: false,
          error: { code: 'INTERNAL_ERROR', message: err?.message ?? 'Unexpected server error' },
        });
      });
      return;
    }

    handleStatic(req, res, pathname);
  });

  return {
    server,
    broker,
    catalog,
    bundleJwks,
    consentJwks,
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const port = Number(process.env.PORT ?? 4281);
  const host = process.env.HOST ?? '127.0.0.1';
  const { server } = createQuantChatServer();
  server.listen(port, host, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`QuantChat + QuantMini Broker listening on http://${host}:${boundPort}`);
  });
}
