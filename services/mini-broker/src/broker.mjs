import crypto from 'node:crypto';
import {
  BASIC_CAPABILITIES,
  BLOCKED_CAPABILITIES_V1,
  CONSENT_CAPABILITIES,
  ManifestValidationError,
  validateManifestV1,
} from './manifest.mjs';
import {
  CryptoSecurityError,
  MAX_CAPABILITY_TOKEN_TTL_SECONDS,
  mintCapabilityToken,
  verifyBundleEnvelope,
  verifyCapabilityToken,
  verifyConsentGrant,
} from './crypto.mjs';
import { validateEgressUrl } from './egress.mjs';
import { REVOCATION_LEVELS, RevocationError, RevocationRegistry } from './revocation.mjs';
import { parseQminiappZip } from './zip.mjs';

export class BrokerSecurityError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'BrokerSecurityError';
    this.code = code;
    this.details = details;
  }
}

export class QuantMiniBroker {
  constructor({
    bundleJwks,
    consentJwks,
    tokenSecret,
    revocationRegistry = new RevocationRegistry(),
    hostRuntimeVersion = '1.0.0',
    minTrustScore = 0.7,
  }) {
    if (!tokenSecret || Buffer.byteLength(tokenSecret) < 32) {
      throw new BrokerSecurityError('BROKER_WEAK_SECRET', 'tokenSecret must be >= 32 bytes');
    }
    this.bundleJwks = bundleJwks;
    this.consentJwks = consentJwks;
    this.tokenSecret = tokenSecret;
    this.revocationRegistry = revocationRegistry;
    this.hostRuntimeVersion = hostRuntimeVersion;
    this.minTrustScore = minTrustScore;
    this.sessions = new Map();
    this.quarantinedBundles = [];

    this.revocationRegistry.onRevoke((entry) => {
      this.#terminateSessionsForRevocation(entry);
    });
  }

  #terminateSessionsForRevocation(entry) {
    if (
      entry.level !== REVOCATION_LEVELS.L3_KILL &&
      entry.level !== REVOCATION_LEVELS.L4_PURGE &&
      entry.level !== REVOCATION_LEVELS.L2_SUSPEND
    ) {
      return;
    }

    for (const session of this.sessions.values()) {
      const matches =
        (entry.targetType === 'app_id' &&
          session.appId === entry.targetId &&
          (entry.version === '*' || entry.version === session.version)) ||
        (entry.targetType === 'developer_id' && session.developerId === entry.targetId) ||
        (entry.targetType === 'kid' && session.kid === entry.targetId) ||
        (entry.targetType === 'bundle_sha256' && session.bundleSha256 === entry.targetId);

      if (matches) {
        session.status = entry.level === REVOCATION_LEVELS.L4_PURGE ? 'PURGED' : 'TERMINATED';
        session.terminatedReason = `${entry.level}: ${entry.reason}`;
      }
    }
  }

  #assertNotRevoked(target, mode = 'runtime') {
    const check = this.revocationRegistry.check(target, { mode });
    if (check.blocked) {
      throw new RevocationError(
        `REVOKED_${check.level}`,
        `Mini-App rejected by ${check.level} kill-switch: ${check.entry.reason}`,
        {
          level: check.level,
          targetType: check.entry.targetType,
          targetId: check.entry.targetId,
          purgeStorage: check.purgeStorage,
        },
      );
    }
    return check;
  }

  /**
   * 6-step fail-closed verification pipeline for `.qminiapp` bundles.
   */
  verifyBundle({
    bundleBuffer,
    envelope,
    developerId,
    trustScore = 1.0,
    mode = 'runtime',
    now = Math.floor(Date.now() / 1000),
  }) {
    if (typeof developerId !== 'string' || developerId.trim().length === 0) {
      throw new BrokerSecurityError('DEVELOPER_ID_REQUIRED', 'developerId is required');
    }

    try {
      // Step 1: ZIP integrity, path traversal, zip-bomb & asset size bounds
      const parsedZip = parseQminiappZip(bundleBuffer);
      if (envelope?.expectedBundleSha256 && envelope.expectedBundleSha256 !== parsedZip.bundleSha256) {
        throw new CryptoSecurityError(
          'BUNDLE_SHA256_MISMATCH',
          'Whole-archive SHA-256 does not match envelope expectedBundleSha256',
        );
      }

      // Step 2: Strict manifest.json v1 validation (additionalProperties: false)
      let manifestJson;
      try {
        manifestJson = JSON.parse(parsedZip.manifestBuffer.toString('utf8'));
      } catch (err) {
        throw new ManifestValidationError('MANIFEST_INVALID_JSON', `manifest.json parse error: ${err.message}`);
      }
      const validated = validateManifestV1(manifestJson, {
        hostRuntimeVersion: this.hostRuntimeVersion,
      });

      if (!parsedZip.entries.has(validated.manifest.entry)) {
        throw new ManifestValidationError(
          'MANIFEST_MISSING_ENTRY_FILE',
          `Declared entry "${validated.manifest.entry}" not found inside bundle`,
        );
      }

      // Step 3: Ed25519 JWS signature verification against pinned JWKS
      const sigResult = verifyBundleEnvelope({
        jws: envelope?.jws,
        detachedJws: envelope?.detachedJws,
        expectedPayload: {
          app_id: validated.manifest.app_id,
          version: validated.manifest.version,
          manifest_sha256: parsedZip.manifestSha256,
          build_tree_sha256: parsedZip.buildTreeSha256,
          bundle_sha256: parsedZip.bundleSha256,
        },
        jwks: this.bundleJwks,
        now,
      });

      // Step 4: L1-L4 CRL revocation check (app_id, developer_id, kid, bundle_sha256)
      const crlStatus = this.#assertNotRevoked(
        {
          appId: validated.manifest.app_id,
          version: validated.manifest.version,
          developerId,
          kid: sigResult.kid,
          bundleSha256: parsedZip.bundleSha256,
        },
        mode,
      );

      // Step 5: QuantTrust score gate
      if (typeof trustScore !== 'number' || Number.isNaN(trustScore) || trustScore < this.minTrustScore) {
        throw new BrokerSecurityError(
          'TRUST_SCORE_BELOW_THRESHOLD',
          `Trust score ${trustScore} below threshold ${this.minTrustScore}`,
        );
      }

      // Step 6: Verified artifact descriptor ready for capability broker
      return {
        verified: true,
        appId: validated.manifest.app_id,
        version: validated.manifest.version,
        developerId,
        kid: sigResult.kid,
        bundleSha256: parsedZip.bundleSha256,
        manifestSha256: parsedZip.manifestSha256,
        buildTreeSha256: parsedZip.buildTreeSha256,
        manifest: validated.manifest,
        declaredCapabilities: validated.capabilities,
        allowedOrigins: validated.allowedOrigins,
        enforcedCsp: validated.enforcedCsp,
        storageQuotaMb: validated.storageQuotaMb,
        crlStatus,
      };
    } catch (err) {
      this.quarantinedBundles.push({
        developerId,
        rejectedAt: now,
        code: err.code ?? 'VERIFICATION_FAILED',
        reason: err.message,
      });
      throw err;
    }
  }

  /**
   * Launch an isolated runtime session after full 6-step verification.
   */
  launchSession({
    bundleBuffer,
    envelope,
    developerId,
    sub,
    deviceId,
    trustScore = 1.0,
    now = Math.floor(Date.now() / 1000),
  }) {
    if (!sub || !deviceId) {
      throw new BrokerSecurityError('SESSION_IDENTITY_REQUIRED', 'sub and deviceId are required');
    }

    const verified = this.verifyBundle({
      bundleBuffer,
      envelope,
      developerId,
      trustScore,
      mode: 'runtime',
      now,
    });

    const sessionId = crypto.randomUUID();
    const session = {
      sessionId,
      status: 'ACTIVE',
      sub,
      deviceId,
      developerId,
      appId: verified.appId,
      version: verified.version,
      kid: verified.kid,
      bundleSha256: verified.bundleSha256,
      manifest: verified.manifest,
      declaredCapabilities: new Set(verified.declaredCapabilities),
      allowedOrigins: verified.allowedOrigins,
      enforcedCsp: verified.enforcedCsp,
      createdAt: now,
    };

    this.sessions.set(sessionId, session);

    return {
      sessionId,
      status: session.status,
      appId: session.appId,
      version: session.version,
      developerId: session.developerId,
      enforcedCsp: session.enforcedCsp,
      allowedOrigins: session.allowedOrigins,
      basicCapabilities: verified.declaredCapabilities.filter((c) => BASIC_CAPABILITIES.has(c)),
    };
  }

  /**
   * Fail-closed Capability Broker: issues <=15m scoped JWT only for declared
   * capabilities; sensitive capabilities MUST present a valid signed Consent Grant.
   */
  requestCapabilityToken({
    sessionId,
    capabilities,
    consentGrant = null,
    ttlSeconds = MAX_CAPABILITY_TOKEN_TTL_SECONDS,
    now = Math.floor(Date.now() / 1000),
  }) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new BrokerSecurityError('SESSION_NOT_FOUND', `Unknown session "${sessionId}"`);
    }
    if (session.status !== 'ACTIVE') {
      throw new BrokerSecurityError(
        'SESSION_TERMINATED',
        `Session "${sessionId}" is ${session.status}: ${session.terminatedReason ?? 'inactive'}`,
      );
    }

    this.#assertNotRevoked({
      appId: session.appId,
      version: session.version,
      developerId: session.developerId,
      kid: session.kid,
      bundleSha256: session.bundleSha256,
    });

    if (!Array.isArray(capabilities) || capabilities.length === 0) {
      throw new BrokerSecurityError('CAPABILITY_EMPTY', 'Requested capabilities must be non-empty');
    }

    const sensitiveRequested = [];
    for (const cap of capabilities) {
      if (BLOCKED_CAPABILITIES_V1.has(cap)) {
        throw new BrokerSecurityError(
          'CAPABILITY_BLOCKED_IN_V1',
          `Capability "${cap}" is explicitly blocked in QuantMini v1`,
        );
      }
      if (!session.declaredCapabilities.has(cap)) {
        throw new BrokerSecurityError(
          'CAPABILITY_UNDECLARED',
          `Capability "${cap}" was not declared in manifest.json`,
        );
      }
      if (CONSENT_CAPABILITIES.has(cap)) {
        sensitiveRequested.push(cap);
      }
    }

    if (sensitiveRequested.length > 0) {
      verifyConsentGrant(consentGrant, {
        expectedSub: session.sub,
        expectedDeviceId: session.deviceId,
        expectedAppId: session.appId,
        expectedVersion: session.version,
        expectedDeveloperId: session.developerId,
        requiredCapabilities: sensitiveRequested,
        consentJwks: this.consentJwks,
        now,
      });
    }

    return mintCapabilityToken({
      secret: this.tokenSecret,
      sessionId: session.sessionId,
      sub: session.sub,
      deviceId: session.deviceId,
      appId: session.appId,
      version: session.version,
      developerId: session.developerId,
      capabilities,
      allowedOrigins: session.allowedOrigins,
      enforcedCsp: session.enforcedCsp,
      ttlSeconds,
      now,
    });
  }

  /**
   * Runtime enforcement gate for every Mini-App bridge or network call.
   */
  authorizeRuntimeCall({
    token,
    requiredCapability,
    expectedAppId,
    expectedSub,
    expectedDeviceId,
    targetUrl = null,
    now = Math.floor(Date.now() / 1000),
  }) {
    if (BLOCKED_CAPABILITIES_V1.has(requiredCapability)) {
      throw new BrokerSecurityError(
        'CAPABILITY_BLOCKED_IN_V1',
        `Capability "${requiredCapability}" is explicitly blocked in QuantMini v1`,
      );
    }

    const claims = verifyCapabilityToken(token, {
      secret: this.tokenSecret,
      requiredCapability,
      expectedAppId,
      expectedSub,
      expectedDeviceId,
      now,
    });

    this.#assertNotRevoked({
      appId: claims.app_id,
      version: claims.version,
      developerId: claims.developer_id,
    });

    const session = this.sessions.get(claims.session_id);
    if (session && session.status !== 'ACTIVE') {
      throw new BrokerSecurityError(
        'SESSION_TERMINATED',
        `Session "${claims.session_id}" was terminated (${session.terminatedReason})`,
      );
    }

    let validatedUrl = null;
    if (targetUrl !== null) {
      validatedUrl = validateEgressUrl(targetUrl, claims.allowed_origins ?? []);
    }

    return {
      authorized: true,
      claims,
      validatedUrl,
    };
  }

  revoke(params) {
    return this.revocationRegistry.revoke(params);
  }
}
