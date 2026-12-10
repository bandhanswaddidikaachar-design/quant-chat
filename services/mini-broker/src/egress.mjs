import net from 'node:net';

export class EgressSecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'EgressSecurityError';
    this.code = code;
  }
}

function isBlockedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, RFC1918, loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isBlockedIpOrHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipType = net.isIP(lower);
  if (ipType === 4) return isBlockedIpv4(lower);
  if (ipType === 6) {
    if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    return true; // All raw IP literals blocked in QuantMini egress
  }
  return false;
}

/**
 * Enforce HTTPS-only, SSRF-blocked, manifest-allowlisted egress.
 */
export function validateEgressUrl(rawUrl, allowedOrigins = []) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new EgressSecurityError('EGRESS_INVALID_URL', 'Target URL must be a non-empty string');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new EgressSecurityError('EGRESS_INVALID_URL', `Malformed URL "${rawUrl}"`);
  }

  if (parsed.protocol !== 'https:') {
    throw new EgressSecurityError(
      'EGRESS_NON_HTTPS_BLOCKED',
      `Protocol "${parsed.protocol}" is forbidden (HTTPS only)`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new EgressSecurityError('EGRESS_CREDENTIALS_BLOCKED', 'URL embedded credentials are forbidden');
  }
  if (isBlockedIpOrHost(parsed.hostname)) {
    throw new EgressSecurityError(
      'EGRESS_SSRF_BLOCKED',
      `Target host "${parsed.hostname}" is a blocked loopback/private/metadata address`,
    );
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  if (!allowedOrigins.includes(normalizedOrigin)) {
    throw new EgressSecurityError(
      'EGRESS_ORIGIN_UNDECLARED',
      `Origin "${normalizedOrigin}" is not declared in manifest.network`,
    );
  }

  return parsed.toString();
}
