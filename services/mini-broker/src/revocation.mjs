export const REVOCATION_LEVELS = {
  L1_UNLIST: 'L1_UNLIST',
  L2_SUSPEND: 'L2_SUSPEND',
  L3_KILL: 'L3_KILL',
  L4_PURGE: 'L4_PURGE',
};

const LEVEL_SEVERITY = {
  L1_UNLIST: 1,
  L2_SUSPEND: 2,
  L3_KILL: 3,
  L4_PURGE: 4,
};

const VALID_TARGET_TYPES = new Set(['app_id', 'developer_id', 'kid', 'bundle_sha256']);

export class RevocationError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'RevocationError';
    this.code = code;
    this.details = details;
  }
}

export class RevocationRegistry {
  constructor(options = {}) {
    this.requireDualControlForCritical = options.requireDualControlForCritical ?? false;
    this.entries = [];
    this.listeners = new Set();
  }

  onRevoke(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  revoke({
    targetType,
    targetId,
    version = '*',
    level,
    reason,
    evidenceRef = null,
    operators = [],
    revokedAt = Math.floor(Date.now() / 1000),
  }) {
    if (!VALID_TARGET_TYPES.has(targetType)) {
      throw new RevocationError('CRL_INVALID_TARGET', `Invalid CRL targetType "${targetType}"`);
    }
    if (typeof targetId !== 'string' || targetId.trim().length === 0) {
      throw new RevocationError('CRL_INVALID_TARGET', 'targetId must be a non-empty string');
    }
    if (!LEVEL_SEVERITY[level]) {
      throw new RevocationError('CRL_INVALID_LEVEL', `Invalid revocation level "${level}"`);
    }
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new RevocationError('CRL_MISSING_REASON', 'Revocation reason is required');
    }

    if (
      this.requireDualControlForCritical &&
      (level === REVOCATION_LEVELS.L3_KILL || level === REVOCATION_LEVELS.L4_PURGE)
    ) {
      const uniqueOps = new Set((operators ?? []).filter(Boolean));
      if (uniqueOps.size < 2) {
        throw new RevocationError(
          'CRL_DUAL_CONTROL_REQUIRED',
          `${level} requires 2 distinct operators`,
        );
      }
    }

    const entry = {
      targetType,
      targetId: targetId.trim(),
      version: targetType === 'app_id' ? version : '*',
      level,
      severity: LEVEL_SEVERITY[level],
      reason: reason.trim(),
      evidenceRef,
      operators: [...(operators ?? [])],
      revokedAt,
    };

    this.entries.push(entry);

    for (const listener of this.listeners) {
      listener(entry);
    }

    return entry;
  }

  /**
   * Check CRL for an app_id, developer_id, kid, or bundle_sha256.
   * Returns highest-severity matching entry or { revoked: false }.
   */
  check({ appId, version, developerId, kid, bundleSha256 }, options = {}) {
    const mode = options.mode ?? 'runtime'; // 'runtime' | 'discover'
    let highest = null;

    for (const entry of this.entries) {
      let matched = false;
      if (entry.targetType === 'app_id' && appId && entry.targetId === appId) {
        matched = entry.version === '*' || (version && entry.version === version);
      } else if (entry.targetType === 'developer_id' && developerId && entry.targetId === developerId) {
        matched = true;
      } else if (entry.targetType === 'kid' && kid && entry.targetId === kid) {
        matched = true;
      } else if (
        entry.targetType === 'bundle_sha256' &&
        bundleSha256 &&
        entry.targetId === bundleSha256
      ) {
        matched = true;
      }

      if (matched && (!highest || entry.severity > highest.severity)) {
        highest = entry;
      }
    }

    if (!highest) {
      return { revoked: false, blocked: false, entry: null };
    }

    const blocked =
      highest.level === REVOCATION_LEVELS.L3_KILL ||
      highest.level === REVOCATION_LEVELS.L4_PURGE ||
      highest.level === REVOCATION_LEVELS.L2_SUSPEND ||
      (mode === 'discover' && highest.level === REVOCATION_LEVELS.L1_UNLIST);

    return {
      revoked: true,
      blocked,
      level: highest.level,
      purgeStorage: highest.level === REVOCATION_LEVELS.L4_PURGE,
      entry: highest,
    };
  }
}
