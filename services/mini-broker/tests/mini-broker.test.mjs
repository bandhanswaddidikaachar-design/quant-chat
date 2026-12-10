import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  QuantMiniBroker,
  REVOCATION_LEVELS,
  RevocationRegistry,
  buildQminiappZip,
  exportEd25519Jwk,
  parseQminiappZip,
  sha256Hex,
  signBundleEnvelope,
  signConsentGrant,
  validateManifestV1,
} from '../src/index.mjs';
import { createQuantChatServer } from '../src/server.mjs';
import { auditQuantChat } from '../../../scripts/license-firewall.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

const NOW = 1_765_350_000;
const TOKEN_SECRET = 'quantmini-broker-test-hmac-secret-minimum-32-bytes-long';

function createBaseManifest(overrides = {}) {
  return {
    manifest_version: 1,
    app_id: 'city-bite',
    version: '2.4.1',
    build_id: '2026.12.10-1',
    display_name: 'CityBite',
    tagline: 'Order local food in 60s',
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
    storage: { quota_mb: 20 },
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
    ...overrides,
  };
}

function createSignedFixture({
  manifestOverrides = {},
  buildJs = 'export function init() { return "city-bite-ok"; }',
  extraFiles = {},
  now = NOW,
} = {}) {
  const bundleKeys = crypto.generateKeyPairSync('ed25519');
  const consentKeys = crypto.generateKeyPairSync('ed25519');

  const bundleKid = 'quant-studio-sign-2026-q4';
  const consentKid = 'quant-host-consent-2026-q4';

  const manifest = createBaseManifest(manifestOverrides);
  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const buildBuf = Buffer.from(buildJs, 'utf8');

  const zipBuffer = buildQminiappZip({
    'manifest.json': manifestBuf,
    'build/app.js': buildBuf,
    'assets/icon.png': Buffer.from('PNG_ICON_STUB'),
    ...extraFiles,
  });

  const parsed = parseQminiappZip(zipBuffer);
  const envelope = signBundleEnvelope({
    appId: manifest.app_id,
    version: manifest.version,
    manifestSha256: parsed.manifestSha256,
    buildTreeSha256: parsed.buildTreeSha256,
    bundleSha256: parsed.bundleSha256,
    kid: bundleKid,
    privateKey: bundleKeys.privateKey,
    issuedAt: now,
  });

  const bundleJwks = {
    keys: [exportEd25519Jwk(bundleKeys.publicKey, { kid: bundleKid, createdAt: now - 3600 })],
  };
  const consentJwks = {
    keys: [exportEd25519Jwk(consentKeys.publicKey, { kid: consentKid, createdAt: now - 3600 })],
  };

  const revocationRegistry = new RevocationRegistry();
  const broker = new QuantMiniBroker({
    bundleJwks,
    consentJwks,
    tokenSecret: TOKEN_SECRET,
    revocationRegistry,
  });

  return {
    broker,
    revocationRegistry,
    manifest,
    zipBuffer,
    envelope: { ...envelope, expectedBundleSha256: parsed.bundleSha256 },
    bundleKeys,
    consentKeys,
    bundleKid,
    consentKid,
    bundleJwks,
    consentJwks,
  };
}

describe('QuantMini Security Sandbox & Mini-Broker', () => {
  describe('1. Ed25519 .qminiapp Bundle Signature & Integrity Verification', () => {
    it('verifies a valid signed .qminiapp bundle and enforces immutable CSP', () => {
      const fx = createSignedFixture();
      const verified = fx.broker.verifyBundle({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        trustScore: 0.95,
        now: NOW,
      });

      assert.equal(verified.verified, true);
      assert.equal(verified.appId, 'city-bite');
      assert.equal(verified.version, '2.4.1');
      assert.equal(verified.kid, fx.bundleKid);
      assert.deepEqual(verified.allowedOrigins, ['https://api.citybite.example']);
      assert.match(verified.enforcedCsp, /default-src 'none'/);
      assert.match(verified.enforcedCsp, /script-src 'self'/);
      assert.match(verified.enforcedCsp, /connect-src https:\/\/api\.citybite\.example/);
    });

    it('supports detached Ed25519 JWS envelope verification', () => {
      const fx = createSignedFixture();
      const verified = fx.broker.verifyBundle({
        bundleBuffer: fx.zipBuffer,
        envelope: { detachedJws: fx.envelope.detachedJws },
        developerId: 'dev-citybite-01',
        now: NOW,
      });
      assert.equal(verified.verified, true);
    });

    it('rejects 1-byte tampered ZIP payload fail-closed and quarantines', () => {
      const fx = createSignedFixture();
      const tampered = Buffer.from(fx.zipBuffer);
      // Flip 1 byte in the compressed build payload region
      const mid = Math.floor(tampered.length / 2);
      tampered[mid] ^= 0xff;

      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: tampered,
            envelope: fx.envelope,
            developerId: 'dev-citybite-01',
            now: NOW,
          }),
        (err) => {
          assert.ok(err.code);
          return true;
        },
      );
      assert.equal(fx.broker.quarantinedBundles.length, 1);
    });

    it('rejects re-packed ZIP with modified build/app.js against original Ed25519 signature', () => {
      const fx = createSignedFixture();
      const repack = buildQminiappZip({
        'manifest.json': JSON.stringify(fx.manifest),
        'build/app.js': 'export function init() { return "evil-exfil"; }',
        'assets/icon.png': Buffer.from('PNG_ICON_STUB'),
      });

      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: repack,
            envelope: { jws: fx.envelope.jws },
            developerId: 'dev-citybite-01',
            now: NOW,
          }),
        (err) => err.code === 'SIG_DIGEST_MISMATCH',
      );
    });

    it('rejects JWS signed by an untrusted Ed25519 key or alg confusion', () => {
      const fx = createSignedFixture();
      const attackerKeys = crypto.generateKeyPairSync('ed25519');
      const parsed = parseQminiappZip(fx.zipBuffer);
      const forged = signBundleEnvelope({
        appId: fx.manifest.app_id,
        version: fx.manifest.version,
        manifestSha256: parsed.manifestSha256,
        buildTreeSha256: parsed.buildTreeSha256,
        bundleSha256: parsed.bundleSha256,
        kid: fx.bundleKid, // claims legitimate kid, signed with attacker key
        privateKey: attackerKeys.privateKey,
        issuedAt: NOW,
      });

      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: fx.zipBuffer,
            envelope: { jws: forged.jws },
            developerId: 'dev-citybite-01',
            now: NOW,
          }),
        (err) => err.code === 'SIG_INVALID',
      );

      // alg: none attack
      const parts = fx.envelope.jws.split('.');
      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', kid: fx.bundleKid })).toString('base64url');
      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: fx.zipBuffer,
            envelope: { jws: `${noneHeader}.${parts[1]}.` },
            developerId: 'dev-citybite-01',
            now: NOW,
          }),
        (err) => err.code === 'SIG_UNSUPPORTED_ALG',
      );
    });

    it('rejects expired signing key (>30 days leaf age) and path traversal in ZIP', () => {
      const fx = createSignedFixture();
      // Advance clock 31 days past key creation
      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: fx.zipBuffer,
            envelope: fx.envelope,
            developerId: 'dev-citybite-01',
            now: NOW + 31 * 86400,
          }),
        (err) => err.code === 'CRYPTO_KEY_EXPIRED',
      );

      // Construct ZIP with path traversal preserving exact filename byte length (12 bytes)
      const cleanZip = buildQminiappZip({
        'manifest.json': JSON.stringify(fx.manifest),
        'build/app.js': 'console.log(1)',
      });
      const traversalZip = Buffer.from(
        cleanZip.toString('binary').replace(/build\/app\.js/g, '../../evi.js'),
        'binary',
      );
      assert.throws(
        () => parseQminiappZip(traversalZip),
        (err) => err.code === 'ZIP_PATH_TRAVERSAL',
      );
    });
  });

  describe('2. Strict manifest.json v1 Validator', () => {
    it('rejects unknown keys (additionalProperties: false) including embedded signature', () => {
      assert.throws(
        () => validateManifestV1(createBaseManifest({ signature: 'forged-inline-sig' })),
        (err) => err.code === 'MANIFEST_UNKNOWN_KEY',
      );
      assert.throws(
        () => validateManifestV1(createBaseManifest({ unknown_flag: true })),
        (err) => err.code === 'MANIFEST_UNKNOWN_KEY',
      );
    });

    it('rejects blocked v1 capabilities, invalid semver, unsafe CSP, and private/http origins', () => {
      assert.throws(
        () => validateManifestV1(createBaseManifest({ capabilities: ['contact.read'] })),
        (err) => err.code === 'MANIFEST_BLOCKED_CAPABILITY',
      );
      assert.throws(
        () => validateManifestV1(createBaseManifest({ capabilities: ['sms.read'] })),
        (err) => err.code === 'MANIFEST_BLOCKED_CAPABILITY',
      );
      assert.throws(
        () => validateManifestV1(createBaseManifest({ version: 'v2.4.1' })),
        (err) => err.code === 'MANIFEST_INVALID_SEMVER',
      );
      assert.throws(
        () =>
          validateManifestV1(
            createBaseManifest({ csp: "default-src 'self'; script-src 'self' 'unsafe-eval'" }),
          ),
        (err) => err.code === 'MANIFEST_UNSAFE_CSP',
      );
      assert.throws(
        () =>
          validateManifestV1(
            createBaseManifest({
              network: { https_only: true, domains: ['127.0.0.1'] },
            }),
          ),
        (err) => err.code === 'MANIFEST_INVALID_DOMAIN',
      );
      assert.throws(
        () =>
          validateManifestV1(
            createBaseManifest({
              network: {
                https_only: true,
                domains: ['api.citybite.example'],
                allowed_origins: ['http://api.citybite.example'],
              },
            }),
          ),
        (err) => err.code === 'MANIFEST_INVALID_ORIGIN',
      );
      assert.throws(
        () => validateManifestV1(createBaseManifest({ age_rating: '4+' })),
        (err) => err.code === 'MANIFEST_AGE_RATING_POLICY',
      );
      assert.throws(
        () => validateManifestV1(createBaseManifest({ storage: { quota_mb: 25 } })),
        (err) => err.code === 'MANIFEST_STORAGE_QUOTA_EXCEEDED',
      );
    });
  });

  describe('3. Fail-Closed Capability Permission Broker & <=15m Scoped JWTs', () => {
    it('denies camera, contacts, location, files, and pay without a valid signed Consent Grant', () => {
      const fx = createSignedFixture();
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });

      for (const cap of ['camera.capture', 'location.city', 'file.read', 'payment.inapp']) {
        assert.throws(
          () =>
            fx.broker.requestCapabilityToken({
              sessionId: session.sessionId,
              capabilities: [cap],
              consentGrant: null,
              ttlSeconds: 300,
              now: NOW,
            }),
          (err) => err.code === 'CONSENT_REQUIRED',
          `Expected ${cap} without Consent Grant to fail closed`,
        );
      }

      for (const blockedContactCap of ['contact.read', 'contacts']) {
        assert.throws(
          () =>
            fx.broker.requestCapabilityToken({
              sessionId: session.sessionId,
              capabilities: [blockedContactCap],
              consentGrant: null,
              ttlSeconds: 300,
              now: NOW,
            }),
          (err) => err.code === 'CAPABILITY_BLOCKED_IN_V1',
        );
      }
    });

    it('rejects undeclared capabilities and mismatched/expired/forged Consent Grants', () => {
      const fx = createSignedFixture({
        manifestOverrides: {
          capabilities: ['profile.nickname', 'location.city'],
        },
      });
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });

      // Undeclared camera.capture
      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['camera.capture'],
            now: NOW,
          }),
        (err) => err.code === 'CAPABILITY_UNDECLARED',
      );

      // Expired Consent Grant
      const expiredConsent = signConsentGrant(
        {
          sub: 'qid-user-101',
          deviceId: 'device-pixel-9',
          appId: 'city-bite',
          version: '2.4.1',
          developerId: 'dev-citybite-01',
          capabilities: ['location.city'],
          issuedAt: NOW - 400,
          expiresAt: NOW - 100,
        },
        fx.consentKeys.privateKey,
        fx.consentKid,
      );

      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['location.city'],
            consentGrant: expiredConsent,
            now: NOW,
          }),
        (err) => err.code === 'CONSENT_EXPIRED',
      );

      // Cross-user Consent Grant mismatch
      const wrongUserConsent = signConsentGrant(
        {
          sub: 'qid-other-user-999',
          deviceId: 'device-pixel-9',
          appId: 'city-bite',
          version: '2.4.1',
          developerId: 'dev-citybite-01',
          capabilities: ['location.city'],
          issuedAt: NOW,
          expiresAt: NOW + 300,
        },
        fx.consentKeys.privateKey,
        fx.consentKid,
      );

      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['location.city'],
            consentGrant: wrongUserConsent,
            now: NOW,
          }),
        (err) => err.code === 'CONSENT_SUBJECT_MISMATCH',
      );
    });

    it('issues <=15m scoped JWTs with valid consent and enforces strict expiry & TTL ceilings', () => {
      const fx = createSignedFixture();
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });

      // >15m (901s) MUST fail closed
      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['profile.nickname'],
            ttlSeconds: 901,
            now: NOW,
          }),
        (err) => err.code === 'TOKEN_TTL_EXCEEDS_15M',
      );

      // Valid 15m (900s) token for location.city + camera.capture + file.read with Consent Grant
      const consent = signConsentGrant(
        {
          sub: 'qid-user-101',
          deviceId: 'device-pixel-9',
          appId: 'city-bite',
          version: '2.4.1',
          developerId: 'dev-citybite-01',
          capabilities: ['location.city', 'camera.capture', 'file.read'],
          issuedAt: NOW,
          expiresAt: NOW + 300,
        },
        fx.consentKeys.privateKey,
        fx.consentKid,
      );

      const { token, payload } = fx.broker.requestCapabilityToken({
        sessionId: session.sessionId,
        capabilities: ['location.city', 'camera.capture', 'file.read'],
        consentGrant: consent,
        ttlSeconds: 900,
        now: NOW,
      });

      assert.equal(payload.exp - payload.iat, 900);

      // Authorized within TTL + allowed HTTPS origin
      const authOk = fx.broker.authorizeRuntimeCall({
        token,
        requiredCapability: 'location.city',
        expectedAppId: 'city-bite',
        expectedSub: 'qid-user-101',
        expectedDeviceId: 'device-pixel-9',
        targetUrl: 'https://api.citybite.example/v1/nearby',
        now: NOW + 899,
      });
      assert.equal(authOk.authorized, true);

      // Undeclared scope on same token fails closed
      assert.throws(
        () =>
          fx.broker.authorizeRuntimeCall({
            token,
            requiredCapability: 'payment.inapp',
            now: NOW + 10,
          }),
        (err) => err.code === 'TOKEN_SCOPE_DENIED',
      );

      // At exact expiry (NOW + 900), token fails closed
      assert.throws(
        () =>
          fx.broker.authorizeRuntimeCall({
            token,
            requiredCapability: 'location.city',
            now: NOW + 900,
          }),
        (err) => err.code === 'TOKEN_EXPIRED',
      );

      // payment.inapp enforces <=5m (300s) and rejects remember: true
      const rememberPayConsent = signConsentGrant(
        {
          sub: 'qid-user-101',
          deviceId: 'device-pixel-9',
          appId: 'city-bite',
          version: '2.4.1',
          developerId: 'dev-citybite-01',
          capabilities: ['payment.inapp'],
          issuedAt: NOW,
          expiresAt: NOW + 300,
          remember: true,
        },
        fx.consentKeys.privateKey,
        fx.consentKid,
      );

      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['payment.inapp'],
            consentGrant: rememberPayConsent,
            ttlSeconds: 300,
            now: NOW,
          }),
        (err) => err.code === 'CONSENT_PAYMENT_REMEMBER_FORBIDDEN',
      );

      const payConsent = signConsentGrant(
        {
          sub: 'qid-user-101',
          deviceId: 'device-pixel-9',
          appId: 'city-bite',
          version: '2.4.1',
          developerId: 'dev-citybite-01',
          capabilities: ['payment.inapp'],
          issuedAt: NOW,
          expiresAt: NOW + 300,
        },
        fx.consentKeys.privateKey,
        fx.consentKid,
      );

      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['payment.inapp'],
            consentGrant: payConsent,
            ttlSeconds: 301,
            now: NOW,
          }),
        (err) => err.code === 'TOKEN_PAYMENT_TTL_EXCEEDS_5M',
      );
    });
  });

  describe('4. L1–L4 CRL Revocation Kill-Switch & SSRF Egress Guard', () => {
    it('instantly terminates active sessions and rejects launches/tokens on L3_KILL for app_id', () => {
      const fx = createSignedFixture();
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });

      const { token } = fx.broker.requestCapabilityToken({
        sessionId: session.sessionId,
        capabilities: ['profile.nickname'],
        ttlSeconds: 600,
        now: NOW,
      });

      // Fire L3_KILL kill-switch
      fx.broker.revoke({
        targetType: 'app_id',
        targetId: 'city-bite',
        level: REVOCATION_LEVELS.L3_KILL,
        reason: 'Malicious exfiltration detected',
        operators: ['sec-op-1', 'sec-op-2'],
        revokedAt: NOW + 5,
      });

      // Existing un-expired capability JWT is immediately rejected!
      assert.throws(
        () =>
          fx.broker.authorizeRuntimeCall({
            token,
            requiredCapability: 'profile.nickname',
            now: NOW + 6,
          }),
        (err) => err.code === 'REVOKED_L3_KILL',
      );

      // New capability token requests on terminated session fail closed
      assert.throws(
        () =>
          fx.broker.requestCapabilityToken({
            sessionId: session.sessionId,
            capabilities: ['profile.nickname'],
            now: NOW + 6,
          }),
        (err) => err.code === 'SESSION_TERMINATED',
      );

      // New bundle launches fail closed
      assert.throws(
        () =>
          fx.broker.launchSession({
            bundleBuffer: fx.zipBuffer,
            envelope: fx.envelope,
            developerId: 'dev-citybite-01',
            sub: 'qid-user-202',
            deviceId: 'device-ios-17',
            now: NOW + 6,
          }),
        (err) => err.code === 'REVOKED_L3_KILL',
      );
    });

    it('instantly revokes all mini-apps on developer_id L4_PURGE and enforces L1/L2 levels', () => {
      const fx = createSignedFixture();
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-bad-actor-99',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });

      // L1_UNLIST hides from discover mode, allows existing runtime launch
      const r2 = new RevocationRegistry();
      r2.revoke({
        targetType: 'app_id',
        targetId: 'city-bite',
        level: REVOCATION_LEVELS.L1_UNLIST,
        reason: 'Soft metadata policy notice',
      });
      assert.equal(r2.check({ appId: 'city-bite' }, { mode: 'discover' }).blocked, true);
      assert.equal(r2.check({ appId: 'city-bite' }, { mode: 'runtime' }).blocked, false);

      // L2_SUSPEND blocks runtime
      r2.revoke({
        targetType: 'app_id',
        targetId: 'city-bite',
        level: REVOCATION_LEVELS.L2_SUSPEND,
        reason: 'Trust score drop',
      });
      assert.equal(r2.check({ appId: 'city-bite' }, { mode: 'runtime' }).blocked, true);

      // Developer-wide L4_PURGE on fx kills active session and blocks new apps from same developer
      fx.broker.revoke({
        targetType: 'developer_id',
        targetId: 'dev-bad-actor-99',
        level: REVOCATION_LEVELS.L4_PURGE,
        reason: 'Compromised publisher account',
        operators: ['sec-op-1', 'sec-op-2'],
      });

      assert.equal(fx.broker.sessions.get(session.sessionId).status, 'PURGED');
      assert.throws(
        () =>
          fx.broker.verifyBundle({
            bundleBuffer: fx.zipBuffer,
            envelope: fx.envelope,
            developerId: 'dev-bad-actor-99',
            now: NOW,
          }),
        (err) => err.code === 'REVOKED_L4_PURGE' && err.details.purgeStorage === true,
      );
    });

    it('blocks SSRF, non-HTTPS schemes, and undeclared origins at runtime', () => {
      const fx = createSignedFixture();
      const session = fx.broker.launchSession({
        bundleBuffer: fx.zipBuffer,
        envelope: fx.envelope,
        developerId: 'dev-citybite-01',
        sub: 'qid-user-101',
        deviceId: 'device-pixel-9',
        now: NOW,
      });
      const { token } = fx.broker.requestCapabilityToken({
        sessionId: session.sessionId,
        capabilities: ['network.https_only'],
        now: NOW,
      });

      const blockedUrls = [
        ['http://api.citybite.example/v1', 'EGRESS_NON_HTTPS_BLOCKED'],
        ['ws://api.citybite.example/socket', 'EGRESS_NON_HTTPS_BLOCKED'],
        ['file:///etc/passwd', 'EGRESS_NON_HTTPS_BLOCKED'],
        ['https://169.254.169.254/latest/meta-data/', 'EGRESS_SSRF_BLOCKED'],
        ['https://127.0.0.1:8080/internal', 'EGRESS_SSRF_BLOCKED'],
        ['https://10.0.0.12/admin', 'EGRESS_SSRF_BLOCKED'],
        ['https://evil-exfil.example/collect', 'EGRESS_ORIGIN_UNDECLARED'],
      ];

      for (const [url, expectedCode] of blockedUrls) {
        assert.throws(
          () =>
            fx.broker.authorizeRuntimeCall({
              token,
              requiredCapability: 'network.https_only',
              targetUrl: url,
              now: NOW,
            }),
          (err) => err.code === expectedCode,
          `Expected ${url} to fail with ${expectedCode}`,
        );
      }
    });
  });

  describe('5. License & AGPL Firewall (LIC-001..010)', () => {
    it('passes cleanly on quant-chat repo and rejects openim-sdk-core (AGPL-3.0) fixture', () => {
      const repoReport = auditQuantChat(REPO_ROOT);
      assert.equal(repoReport.ok, true, JSON.stringify(repoReport.violations, null, 2));

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qch-fw-test-'));
      try {
        fs.writeFileSync(path.join(tmpDir, 'LICENSE'), 'Apache-2.0');
        fs.writeFileSync(path.join(tmpDir, 'NOTICES.txt'), 'notices');
        fs.writeFileSync(
          path.join(tmpDir, 'REPO_MANIFEST.json'),
          JSON.stringify({ upstreams: [{ repo: 'centrifugal/centrifugo', license: 'Apache-2.0' }] }),
        );
        fs.writeFileSync(
          path.join(tmpDir, 'package.json'),
          JSON.stringify({
            name: '@quant-os/tainted-test',
            license: 'Apache-2.0',
            dependencies: {
              'openim-sdk-core': '^3.8.0',
            },
          }),
        );

        const badReport = auditQuantChat(tmpDir);
        assert.equal(badReport.ok, false);
        assert.ok(
          badReport.violations.some(
            (v) => v.type === 'BANNED_DEPENDENCY' && v.message.includes('openim-sdk-core'),
          ),
        );
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('6. QuantChat HTTP Server, Hardened Headers, Static Web UI & Live Broker Endpoints', () => {
    let server;
    let baseUrl;

    before(async () => {
      const created = createQuantChatServer();
      server = created.server;
      await new Promise((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    after(async () => {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it('serves hardened static apps/web/ assets with zero path traversal, zero emojis, and zero upstream trademarks', async () => {
      const indexRes = await fetch(`${baseUrl}/`);
      assert.equal(indexRes.status, 200);
      assert.equal(indexRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(indexRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(indexRes.headers.get('referrer-policy'), 'no-referrer');
      assert.match(indexRes.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
      assert.match(indexRes.headers.get('content-type') ?? '', /^text\/html/);

      const html = await indexRes.text();
      assert.match(html, /QuantChat/);
      assert.match(html, /\/styles\.css/);
      assert.match(html, /\/app\.mjs/);
      assert.match(html, /\/favicon\.svg/);

      for (const [assetPath, expectedType] of [
        ['/styles.css', 'text/css'],
        ['/app.mjs', 'application/javascript'],
        ['/favicon.svg', 'image/svg+xml'],
      ]) {
        const res = await fetch(`${baseUrl}${assetPath}`);
        assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(res.headers.get('x-frame-options'), 'DENY');
        assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
        assert.ok(
          (res.headers.get('content-type') ?? '').includes(expectedType),
          `Expected Content-Type to include ${expectedType}`,
        );
        const body = await res.text();
        assert.ok(body.length > 50, `Expected non-empty content for ${assetPath}`);
      }

      // Path traversal must fail closed (raw request bypassing client URL normalization)
      const addr = server.address();
      const traversalStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: addr.port, path: '/%2e%2e/package.json', method: 'GET' },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on('error', reject);
        req.end();
      });
      assert.equal(traversalStatus, 403);

      const missingRes = await fetch(`${baseUrl}/package.json`);
      assert.equal(missingRes.status, 404);

      // Zero emojis & zero upstream trademarks across apps/web/
      const webDir = path.join(REPO_ROOT, 'apps', 'web');
      const emojiRegex = /\p{Extended_Pictographic}/u;
      const trademarkRegex = /\b(?:wechat|snapchat|dimina|didi|openim|bluesky)\b/i;
      for (const file of ['index.html', 'styles.css', 'app.mjs', 'favicon.svg']) {
        const content = fs.readFileSync(path.join(webDir, file), 'utf8');
        assert.equal(emojiRegex.test(content), false, `Found Unicode emoji in apps/web/${file}`);
        assert.equal(trademarkRegex.test(content), false, `Found upstream trademark in apps/web/${file}`);
      }
    });

    it('serves /health and /v1/mini/crl with hardened security headers', async () => {
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.service, 'quant-chat/mini-broker');
      assert.ok(health.crlCount >= 1);

      const crlRes = await fetch(`${baseUrl}/v1/mini/crl`);
      assert.equal(crlRes.status, 200);
      const crl = await crlRes.json();
      assert.equal(crl.ok, true);
      assert.ok(Array.isArray(crl.entries));
      assert.ok(crl.entries.some((e) => e.targetId === 'shady-scraper' && e.level === 'L3_KILL'));
    });

    it('verifies signed bundles via /v1/mini/verify and rejects 1-byte tampered bundles fail-closed', async () => {
      const okRes = await fetch(`${baseUrl}/v1/mini/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'city-bite', sub: 'qid-arpita-01', deviceId: 'web-shell-01' }),
      });
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.ok, true);
      assert.equal(okBody.verified, true);
      assert.equal(okBody.appId, 'city-bite');
      assert.equal(okBody.trustBadge.label, 'Verified Business');
      assert.ok(okBody.sessionId);
      assert.match(okBody.enforcedCsp, /default-src 'none'/);

      // 1-byte tampered ZIP fails closed
      const tamperRes = await fetch(`${baseUrl}/v1/mini/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'city-bite', tamperTest: true }),
      });
      assert.equal(tamperRes.status, 403);
      const tamperBody = await tamperRes.json();
      assert.equal(tamperBody.ok, false);
      assert.equal(tamperBody.verified, false);
      assert.ok(tamperBody.error.code);
    });

    it('enforces fail-closed /v1/mini/consent and mints scoped capability JWTs on explicit approval', async () => {
      const verifyRes = await fetch(`${baseUrl}/v1/mini/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'city-bite', sub: 'qid-arpita-01', deviceId: 'web-shell-01' }),
      });
      const { sessionId } = await verifyRes.json();

      // Explicit deny fails closed
      const denyRes = await fetch(`${baseUrl}/v1/mini/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, capabilities: ['location.city'], decision: 'deny' }),
      });
      assert.equal(denyRes.status, 403);
      const denyBody = await denyRes.json();
      assert.equal(denyBody.decision, 'denied');
      assert.equal(denyBody.error.code, 'CONSENT_USER_DENIED');

      // Blocked v1 capability rejected fail-closed
      const blockedRes = await fetch(`${baseUrl}/v1/mini/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, capabilities: ['contact.read'], decision: 'approve' }),
      });
      assert.equal(blockedRes.status, 403);
      const blockedBody = await blockedRes.json();
      assert.equal(blockedBody.error.code, 'CAPABILITY_BLOCKED_IN_V1');

      // payment.inapp with remember: true rejected fail-closed
      const rememberPayRes = await fetch(`${baseUrl}/v1/mini/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          capabilities: ['payment.inapp'],
          decision: 'approve',
          remember: true,
        }),
      });
      assert.equal(rememberPayRes.status, 403);
      const rememberPayBody = await rememberPayRes.json();
      assert.equal(rememberPayBody.error.code, 'CONSENT_PAYMENT_REMEMBER_FORBIDDEN');

      // Approved location.city with declared HTTPS origin succeeds
      const approveRes = await fetch(`${baseUrl}/v1/mini/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          capabilities: ['location.city'],
          decision: 'approve',
          targetUrl: 'https://api.citybite.example/v1/nearby',
        }),
      });
      assert.equal(approveRes.status, 200);
      const approveBody = await approveRes.json();
      assert.equal(approveBody.ok, true);
      assert.equal(approveBody.decision, 'approved');
      assert.ok(approveBody.token);
      assert.equal(approveBody.claims.ttl_seconds, 900);
      assert.equal(approveBody.egressCheck.authorized, true);

      // Approved payment.inapp without remember succeeds with <=5m TTL (300s)
      const payRes = await fetch(`${baseUrl}/v1/mini/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          capabilities: ['payment.inapp'],
          decision: 'approve',
          remember: false,
        }),
      });
      assert.equal(payRes.status, 200);
      const payBody = await payRes.json();
      assert.equal(payBody.ok, true);
      assert.equal(payBody.claims.ttl_seconds, 300);
    });
  });
});
