/**
 * QuantID ID-token verification (contract v4). Used only by the callback, and only when enabled.
 * Signatures are checked by the pinned `jose` library (MIT, v6). No hand-written JWT code.
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

/** A JOSE key resolver. Tests pass a local key set. Production uses the remote JWKS. */
export type KeyResolver = Parameters<typeof jwtVerify>[1];

export interface VerifiedIdToken {
  sub: string;
  email?: string;
  phoneNumberVerified: boolean;
}

export type VerifyFailure =
  | "missing_id_token"
  | "bad_signature"
  | "bad_claims"
  | "nonce_mismatch"
  | "missing_sub"
  | "phone_not_verified";

export type VerifyResult = { ok: true; token: VerifiedIdToken } | { ok: false; reason: VerifyFailure };

/** One JWKS fetch per isolate, cached by jose. Cooldown stops a forged kid from forcing a refetch per request. */
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function keySet(jwksUrl: string) {
  let set = jwksCache.get(jwksUrl);
  if (!set) {
    set = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000, cooldownDuration: 30_000, cacheMaxAge: 600_000 });
    jwksCache.set(jwksUrl, set);
  }
  return set;
}

export interface VerifyInput {
  idToken: string | undefined;
  issuer: string;
  clientId: string;
  jwksUrl: string;
  /** Overrides the remote JWKS. Only tests set this. */
  keys?: KeyResolver;
  nonce: string;
  /** Strictly required. Missing or a string "true" is a refusal. */
  requirePhoneVerified: boolean;
}

/**
 * Checks signature (ES256 only), iss, aud, azp, exp, iat, nonce, sub, and phone_number_verified.
 * The phone claim is required when `requirePhoneVerified` is set, which enabled mode always does.
 * The raw phone number is never read or returned.
 */
export async function verifyIdToken(input: VerifyInput): Promise<VerifyResult> {
  if (!input.idToken) return { ok: false, reason: "missing_id_token" };

  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(input.idToken, input.keys ?? keySet(input.jwksUrl), {
      issuer: input.issuer,
      audience: input.clientId,
      algorithms: ["ES256"],
      requiredClaims: ["exp", "iat", "sub", "nonce"],
      maxTokenAge: "5 min",
    });
    payload = verified.payload;
  } catch {
    return { ok: false, reason: "bad_signature" };
  }

  // OIDC Core: azp must equal our client id when the token names more than one audience. A single-audience token may omit it.
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (audiences.length > 1 && payload["azp"] !== input.clientId) return { ok: false, reason: "bad_claims" };
  if (payload["azp"] !== undefined && payload["azp"] !== input.clientId) return { ok: false, reason: "bad_claims" };
  if (typeof payload.nonce !== "string" || payload.nonce !== input.nonce) return { ok: false, reason: "nonce_mismatch" };
  if (typeof payload.sub !== "string" || payload.sub.length === 0) return { ok: false, reason: "missing_sub" };

  const phoneVerified = payload["phone_number_verified"] === true;
  if (input.requirePhoneVerified && !phoneVerified) return { ok: false, reason: "phone_not_verified" };

  return {
    ok: true,
    token: {
      sub: payload.sub,
      email: typeof payload["email"] === "string" ? payload["email"] : undefined,
      phoneNumberVerified: phoneVerified,
    },
  };
}
