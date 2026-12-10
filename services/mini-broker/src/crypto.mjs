import crypto from 'node:crypto';

export const MAX_LEAF_KEY_AGE_SECONDS = 30 * 86400; // 30 days
export const MAX_CONSENT_GRANT_TTL_SECONDS = 5 * 60; // 5 minutes
export const MAX_CAPABILITY_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const MAX_PAYMENT_TOKEN_TTL_SECONDS = 5 * 60; // 5 minutes

export class CryptoSecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CryptoSecurityError';
    this.code = code;
  }
}

export function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

export function base64UrlDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new CryptoSecurityError('CRYPTO_INVALID_B64URL', 'Malformed base64url segment');
  }
  return Buffer.from(str, 'base64url');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function exportEd25519Jwk(publicKey, { kid, createdAt = Math.floor(Date.now() / 1000), status = 'active' }) {
  const jwk = publicKey.export({ format: 'jwk' });
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x) {
    throw new CryptoSecurityError('CRYPTO_UNSUPPORTED_KEY', 'Only Ed25519 keys are supported');
  }
  return {
    kid,
    kty: 'OKP',
    crv: 'Ed25519',
    x: jwk.x,
    use: 'sig',
    alg: 'EdDSA',
    createdAt,
    status,
  };
}

function importVerifiedEd25519Jwk(jwkEntry, nowSeconds, maxKeyAgeSeconds) {
  if (!jwkEntry || jwkEntry.kty !== 'OKP' || jwkEntry.crv !== 'Ed25519' || !jwkEntry.x) {
    throw new CryptoSecurityError('CRYPTO_INVALID_JWK', 'Key entry is not a valid Ed25519 JWK');
  }
  if (jwkEntry.status !== 'active') {
    throw new CryptoSecurityError('CRYPTO_KEY_INACTIVE', `Signing key "${jwkEntry.kid}" is not active`);
  }
  if (
    typeof jwkEntry.createdAt !== 'number' ||
    nowSeconds < jwkEntry.createdAt ||
    nowSeconds - jwkEntry.createdAt > maxKeyAgeSeconds
  ) {
    throw new CryptoSecurityError(
      'CRYPTO_KEY_EXPIRED',
      `Signing key "${jwkEntry.kid}" exceeds max age (${maxKeyAgeSeconds}s)`,
    );
  }
  return crypto.createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: jwkEntry.x },
    format: 'jwk',
  });
}

/**
 * Sign a `.qminiapp` canonical digest payload as an Ed25519 JWS (RFC 8037).
 */
export function signBundleEnvelope({
  appId,
  version,
  manifestSha256,
  buildTreeSha256,
  bundleSha256,
  kid,
  privateKey,
  issuedAt = Math.floor(Date.now() / 1000),
}) {
  const header = { alg: 'EdDSA', typ: 'application/quantmini+jws', kid, iat: issuedAt };
  const payload = {
    app_id: appId,
    version,
    manifest_sha256: manifestSha256,
    build_tree_sha256: buildTreeSha256,
    bundle_sha256: bundleSha256,
  };
  const headerB64 = base64UrlEncode(canonicalJson(header));
  const payloadB64 = base64UrlEncode(canonicalJson(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKey);
  const sigB64 = base64UrlEncode(sig);

  return {
    jws: `${signingInput}.${sigB64}`,
    detachedJws: `${headerB64}..${sigB64}`,
    kid,
    payload,
    bundleSha256,
  };
}

/**
 * Verify a `.qminiapp` Ed25519 JWS (compact or detached) against pinned JWKS.
 */
export function verifyBundleEnvelope({
  jws,
  detachedJws,
  expectedPayload,
  jwks,
  now = Math.floor(Date.now() / 1000),
  maxKeyAgeSeconds = MAX_LEAF_KEY_AGE_SECONDS,
}) {
  const token = jws ?? detachedJws;
  if (typeof token !== 'string' || token.length === 0) {
    throw new CryptoSecurityError('SIG_MISSING', 'Missing bundle Ed25519 JWS signature');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new CryptoSecurityError('SIG_MALFORMED', 'JWS must have 3 dot-separated segments');
  }

  const [headerB64, rawPayloadB64, sigB64] = parts;
  let header;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
  } catch {
    throw new CryptoSecurityError('SIG_MALFORMED_HEADER', 'Invalid JWS header JSON');
  }

  if (header?.alg !== 'EdDSA') {
    throw new CryptoSecurityError(
      'SIG_UNSUPPORTED_ALG',
      `Only EdDSA (Ed25519) JWS is permitted (got "${header?.alg}")`,
    );
  }
  if (typeof header.kid !== 'string' || header.kid.length === 0) {
    throw new CryptoSecurityError('SIG_MISSING_KID', 'JWS header missing kid');
  }

  const jwkList = Array.isArray(jwks?.keys) ? jwks.keys : [];
  const keyEntry = jwkList.find((k) => k.kid === header.kid);
  if (!keyEntry) {
    throw new CryptoSecurityError('SIG_UNKNOWN_KID', `Signing key "${header.kid}" is not in pinned JWKS`);
  }

  const publicKey = importVerifiedEd25519Jwk(keyEntry, now, maxKeyAgeSeconds);

  const payloadB64 =
    rawPayloadB64.length > 0 ? rawPayloadB64 : base64UrlEncode(canonicalJson(expectedPayload));

  let decodedPayload;
  try {
    decodedPayload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new CryptoSecurityError('SIG_MALFORMED_PAYLOAD', 'Invalid JWS payload JSON');
  }

  const sigBytes = base64UrlDecode(sigB64);
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const validSig = crypto.verify(null, signingInput, publicKey, sigBytes);

  if (!validSig) {
    throw new CryptoSecurityError('SIG_INVALID', 'Ed25519 bundle signature verification failed');
  }

  const fieldsToMatch = ['app_id', 'version', 'manifest_sha256', 'build_tree_sha256', 'bundle_sha256'];
  for (const field of fieldsToMatch) {
    const actual = String(decodedPayload?.[field] ?? '');
    const expected = String(expectedPayload?.[field] ?? '');
    if (actual.length === 0 || actual !== expected) {
      throw new CryptoSecurityError(
        'SIG_DIGEST_MISMATCH',
        `Signed bundle ${field} mismatch (expected "${expected}", got "${actual}")`,
      );
    }
  }

  return {
    verified: true,
    kid: header.kid,
    payload: decodedPayload,
  };
}

/**
 * Sign a user Consent Grant (Ed25519 JWS) issued by the host Consent Sheet.
 */
export function signConsentGrant(
  {
    grantId = crypto.randomUUID(),
    sub,
    deviceId,
    appId,
    version,
    developerId,
    capabilities,
    reason = 'User approved capability access',
    issuedAt = Math.floor(Date.now() / 1000),
    expiresAt = issuedAt + MAX_CONSENT_GRANT_TTL_SECONDS,
    remember = false,
  },
  privateKey,
  kid,
) {
  const header = { alg: 'EdDSA', typ: 'application/quantmini-consent+jws', kid };
  const payload = {
    grant_id: grantId,
    sub,
    device_id: deviceId,
    app_id: appId,
    version,
    developer_id: developerId,
    capabilities: [...capabilities],
    reason,
    iat: issuedAt,
    exp: expiresAt,
    remember: Boolean(remember),
  };
  const headerB64 = base64UrlEncode(canonicalJson(header));
  const payloadB64 = base64UrlEncode(canonicalJson(payload));
  const sig = crypto.sign(null, Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'), privateKey);
  return `${headerB64}.${payloadB64}.${base64UrlEncode(sig)}`;
}

/**
 * Verify a user Consent Grant (Ed25519 JWS) fail-closed.
 */
export function verifyConsentGrant(
  consentToken,
  {
    expectedSub,
    expectedDeviceId,
    expectedAppId,
    expectedVersion,
    expectedDeveloperId,
    requiredCapabilities,
    consentJwks,
    now = Math.floor(Date.now() / 1000),
  },
) {
  if (typeof consentToken !== 'string' || consentToken.length === 0) {
    throw new CryptoSecurityError('CONSENT_REQUIRED', 'Missing signed user Consent Grant');
  }

  const parts = consentToken.split('.');
  if (parts.length !== 3) {
    throw new CryptoSecurityError('CONSENT_MALFORMED', 'Consent Grant must be a compact JWS');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new CryptoSecurityError('CONSENT_MALFORMED', 'Invalid Consent Grant encoding');
  }

  if (header?.alg !== 'EdDSA' || !header?.kid) {
    throw new CryptoSecurityError('CONSENT_INVALID_ALG', 'Consent Grant must use EdDSA with kid');
  }

  const keyEntry = (consentJwks?.keys ?? []).find((k) => k.kid === header.kid);
  if (!keyEntry) {
    throw new CryptoSecurityError('CONSENT_UNKNOWN_KID', `Unknown Consent Grant kid "${header.kid}"`);
  }
  const publicKey = importVerifiedEd25519Jwk(keyEntry, now, MAX_LEAF_KEY_AGE_SECONDS);

  const validSig = crypto.verify(
    null,
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKey,
    base64UrlDecode(sigB64),
  );
  if (!validSig) {
    throw new CryptoSecurityError('CONSENT_INVALID_SIGNATURE', 'Consent Grant signature invalid');
  }

  if (payload.sub !== expectedSub || payload.device_id !== expectedDeviceId) {
    throw new CryptoSecurityError('CONSENT_SUBJECT_MISMATCH', 'Consent Grant user/device binding mismatch');
  }
  if (
    payload.app_id !== expectedAppId ||
    payload.version !== expectedVersion ||
    payload.developer_id !== expectedDeveloperId
  ) {
    throw new CryptoSecurityError('CONSENT_APP_MISMATCH', 'Consent Grant app/version/developer mismatch');
  }
  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
    throw new CryptoSecurityError('CONSENT_INVALID_TIMESTAMPS', 'Consent Grant missing iat/exp');
  }
  if (now < payload.iat || now >= payload.exp) {
    throw new CryptoSecurityError('CONSENT_EXPIRED', 'Consent Grant has expired or is not yet valid');
  }
  if (payload.exp - payload.iat > MAX_CONSENT_GRANT_TTL_SECONDS) {
    throw new CryptoSecurityError(
      'CONSENT_TTL_TOO_LONG',
      `Consent Grant TTL exceeds ${MAX_CONSENT_GRANT_TTL_SECONDS}s limit`,
    );
  }

  const grantedCaps = new Set(Array.isArray(payload.capabilities) ? payload.capabilities : []);
  if (requiredCapabilities.includes('payment.inapp') && payload.remember === true) {
    throw new CryptoSecurityError(
      'CONSENT_PAYMENT_REMEMBER_FORBIDDEN',
      'payment.inapp cannot use persistent/remembered consent',
    );
  }
  for (const cap of requiredCapabilities) {
    if (!grantedCaps.has(cap)) {
      throw new CryptoSecurityError(
        'CONSENT_SCOPE_MISSING',
        `User Consent Grant does not cover requested capability "${cap}"`,
      );
    }
  }

  return payload;
}

/**
 * Mint a short-lived (<= 15m) scoped HS256 JWT capability token.
 */
export function mintCapabilityToken({
  secret,
  sessionId,
  sub,
  deviceId,
  appId,
  version,
  developerId,
  capabilities,
  allowedOrigins,
  enforcedCsp,
  ttlSeconds = MAX_CAPABILITY_TOKEN_TTL_SECONDS,
  now = Math.floor(Date.now() / 1000),
}) {
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new CryptoSecurityError('BROKER_WEAK_SECRET', 'Broker HMAC secret must be >= 32 bytes');
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new CryptoSecurityError('TOKEN_INVALID_TTL', 'Capability token TTL must be a positive integer');
  }
  if (ttlSeconds > MAX_CAPABILITY_TOKEN_TTL_SECONDS) {
    throw new CryptoSecurityError(
      'TOKEN_TTL_EXCEEDS_15M',
      `Capability token TTL ${ttlSeconds}s exceeds hard maximum ${MAX_CAPABILITY_TOKEN_TTL_SECONDS}s (15m)`,
    );
  }
  if (capabilities.includes('payment.inapp') && ttlSeconds > MAX_PAYMENT_TOKEN_TTL_SECONDS) {
    throw new CryptoSecurityError(
      'TOKEN_PAYMENT_TTL_EXCEEDS_5M',
      `payment.inapp token TTL ${ttlSeconds}s exceeds 5m (${MAX_PAYMENT_TOKEN_TTL_SECONDS}s) ceiling`,
    );
  }

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: 'quant-chat/mini-broker',
    aud: 'quantmini-runtime',
    jti: crypto.randomUUID(),
    session_id: sessionId,
    sub,
    device_id: deviceId,
    app_id: appId,
    version,
    developer_id: developerId,
    caps: [...capabilities],
    allowed_origins: [...allowedOrigins],
    csp: enforcedCsp,
    iat: now,
    exp: now + ttlSeconds,
  };

  const headerB64 = base64UrlEncode(canonicalJson(header));
  const payloadB64 = base64UrlEncode(canonicalJson(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest();

  return {
    token: `${signingInput}.${base64UrlEncode(sig)}`,
    payload,
  };
}

/**
 * Verify a scoped HS256 capability JWT fail-closed.
 */
export function verifyCapabilityToken(
  token,
  {
    secret,
    requiredCapability,
    expectedAppId,
    expectedSub,
    expectedDeviceId,
    now = Math.floor(Date.now() / 1000),
  },
) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new CryptoSecurityError('TOKEN_MISSING', 'Missing capability JWT');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new CryptoSecurityError('TOKEN_MALFORMED', 'Capability JWT must have 3 segments');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new CryptoSecurityError('TOKEN_MALFORMED', 'Invalid JWT JSON encoding');
  }

  if (header?.alg !== 'HS256' || header?.typ !== 'JWT') {
    throw new CryptoSecurityError('TOKEN_INVALID_ALG', `Unsupported JWT header alg "${header?.alg}"`);
  }

  const actualSig = base64UrlDecode(sigB64);
  const expectedSig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`, 'utf8').digest();
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    throw new CryptoSecurityError('TOKEN_INVALID_SIGNATURE', 'Capability token HMAC signature invalid');
  }

  if (payload.iss !== 'quant-chat/mini-broker' || payload.aud !== 'quantmini-runtime') {
    throw new CryptoSecurityError('TOKEN_INVALID_CLAIMS', 'Unexpected issuer/audience');
  }
  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
    throw new CryptoSecurityError('TOKEN_INVALID_CLAIMS', 'Missing iat/exp');
  }
  if (payload.exp - payload.iat > MAX_CAPABILITY_TOKEN_TTL_SECONDS) {
    throw new CryptoSecurityError('TOKEN_TTL_EXCEEDS_15M', 'Token lifetime exceeds 15m ceiling');
  }
  if (now < payload.iat || now >= payload.exp) {
    throw new CryptoSecurityError('TOKEN_EXPIRED', 'Capability token has expired');
  }
  if (expectedAppId && payload.app_id !== expectedAppId) {
    throw new CryptoSecurityError('TOKEN_APP_MISMATCH', 'Capability token app_id mismatch');
  }
  if (expectedSub && payload.sub !== expectedSub) {
    throw new CryptoSecurityError('TOKEN_SUBJECT_MISMATCH', 'Capability token subject mismatch');
  }
  if (expectedDeviceId && payload.device_id !== expectedDeviceId) {
    throw new CryptoSecurityError('TOKEN_DEVICE_MISMATCH', 'Capability token device_id mismatch');
  }

  const caps = Array.isArray(payload.caps) ? payload.caps : [];
  if (requiredCapability && !caps.includes(requiredCapability)) {
    throw new CryptoSecurityError(
      'TOKEN_SCOPE_DENIED',
      `Capability token does not include "${requiredCapability}"`,
    );
  }

  return payload;
}
