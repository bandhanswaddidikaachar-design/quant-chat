#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_SPDX = new Set([
  'MIT',
  'APACHE-2.0',
  'BSD-2-CLAUSE',
  'BSD-3-CLAUSE',
  'ISC',
  'OFL-1.1',
  'MPL-2.0',
]);

// ADR-032 (owner directive 2026-12-18): narrow, named exception for the
// standalone QuantChat Signal deep-fork repos. They live OUTSIDE this repo,
// remain AGPL-3.0-only, and are NOT exempted from AGPL obligations; this
// allowlist is documentation only and never relaxes the default AGPL/GPL
// ban enforced below for quant-chat and every other repo.
export const ALLOWED_AGPL_REPOS = new Set([
  'bandhanswaddidikaachar-design/quant-chat-android',
  'bandhanswaddidikaachar-design/quant-chat-desktop',
  'bandhanswaddidikaachar-design/quant-chat-server',
  'bandhanswaddidikaachar-design/quant-chat-ios',
]);

export function isAdr032AllowedAgplRepo(repoFullName) {
  return ALLOWED_AGPL_REPOS.has(String(repoFullName ?? '').trim().toLowerCase());
}

export const BANNED_LICENSE_PATTERNS = [
  /\bAGPL(?:-|\b)/i,
  /\bGPL(?:-|\b)/i,
  /\bSSPL(?:-|\b)/i,
  /\bRSAL(?:v?\d|\b)/i,
  /\bBSL(?:-|\b)/i,
  /\bBUSL(?:-|\b)/i,
  /\bUNLICENSED\b/i,
  /\bPROPRIETARY\b/i,
  /\bELASTIC-2\.0\b/i,
];

export const BANNED_PACKAGES_AND_SYMBOLS = [
  { id: 'openim-sdk-core (AGPL-3.0)', pattern: /openimsdk\/openim-sdk-core|openim-sdk-core/i },
  { id: 'element-x (AGPL-3.0)', pattern: /(?:^|[/._-])element-x(?:$|[/._-])/i },
  { id: 'minio (AGPL/BSL)', pattern: /(?:^|[/@._-])minio(?:$|[/._-])/i },
  { id: 'grafana (AGPL-3.0)', pattern: /(?:^|[/@._-])grafana(?:$|[/._-])/i },
  { id: 'searxng (AGPL-3.0)', pattern: /(?:^|[/@._-])searxng(?:$|[/._-])/i },
  { id: 'matrix-synapse (AGPL/GPL)', pattern: /(?:matrix-org|element-hq)\/synapse/i },
  { id: 'stalwart (AGPL-3.0)', pattern: /(?:^|[/._-])stalwart(?:labs)?(?:$|[/._-])/i },
  { id: 'forgejo (GPL-3.0)', pattern: /(?:^|[/@._-])forgejo(?:$|[/._-])/i },
  { id: 'typesense (GPL-3.0)', pattern: /(?:^|[/@._-])typesense(?:$|[/._-])/i },
  { id: 'openobserve (AGPL-3.0)', pattern: /(?:^|[/@._-])openobserve(?:$|[/._-])/i },
  { id: 'affine-ee (Enterprise)', pattern: /toeverything\/affine/i },
];

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.turbo',
  'coverage',
  'target',
]);

function walk(dir, visitor) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (/^(ee|enterprise)$/i.test(entry.name)) {
        visitor({ type: 'dir', path: full, name: entry.name });
      }
      walk(full, visitor);
    } else if (entry.isFile()) {
      visitor({ type: 'file', path: full, name: entry.name });
    }
  }
}

function checkLicenseString(raw) {
  if (!raw || typeof raw !== 'string') {
    return { ok: false, reason: 'Missing license identifier' };
  }
  const trimmed = raw.trim();
  for (const pat of BANNED_LICENSE_PATTERNS) {
    if (pat.test(trimmed)) {
      return { ok: false, reason: `Banned license "${trimmed}"` };
    }
  }
  const parts = trimmed
    .replace(/[()]/g, ' ')
    .split(/\s+(?:OR|AND)\s+/i)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0) {
    return { ok: false, reason: `Empty license "${trimmed}"` };
  }
  for (const p of parts) {
    if (!ALLOWED_SPDX.has(p)) {
      return { ok: false, reason: `Disallowed license "${p}"` };
    }
  }
  return { ok: true };
}

function checkBannedIdentifier(value) {
  for (const rule of BANNED_PACKAGES_AND_SYMBOLS) {
    if (rule.pattern.test(value)) {
      return rule.id;
    }
  }
  return null;
}

export function auditQuantChat(rootDir) {
  const resolved = path.resolve(rootDir);
  const violations = [];

  for (const requiredFile of ['LICENSE', 'NOTICES.txt', 'REPO_MANIFEST.json']) {
    const p = path.join(resolved, requiredFile);
    if (!fs.existsSync(p)) {
      violations.push({
        type: 'MISSING_GOVERNANCE_FILE',
        file: p,
        message: `Missing required governance file ${requiredFile}`,
      });
    }
  }

  const manifestPath = path.join(resolved, 'REPO_MANIFEST.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!Array.isArray(manifest.upstreams) || manifest.upstreams.length === 0) {
      violations.push({
        type: 'INVALID_MANIFEST',
        file: manifestPath,
        message: 'REPO_MANIFEST.json must declare non-empty upstreams[]',
      });
    } else {
      for (const up of manifest.upstreams) {
        const banned = checkBannedIdentifier(up.repo ?? '');
        if (banned) {
          violations.push({
            type: 'BANNED_UPSTREAM',
            file: manifestPath,
            message: `Upstream "${up.repo}" matches banned project: ${banned}`,
          });
        }
        const lic = checkLicenseString(up.license);
        if (!lic.ok) {
          violations.push({
            type: 'BANNED_LICENSE',
            file: manifestPath,
            message: `Upstream "${up.repo}": ${lic.reason}`,
          });
        }
      }
    }
  }

  walk(resolved, (item) => {
    if (item.type === 'dir') {
      violations.push({
        type: 'BANNED_EE_DIRECTORY',
        file: item.path,
        message: `Commercial/EE directory "${item.name}/" is forbidden`,
      });
      return;
    }

    const name = item.name;
    const rel = path.relative(resolved, item.path);

    if (name === 'package.json') {
      const pkg = JSON.parse(fs.readFileSync(item.path, 'utf8'));
      const lic = checkLicenseString(pkg.license);
      if (!lic.ok) {
        violations.push({
          type: 'BANNED_LICENSE',
          file: item.path,
          message: `package.json (${pkg.name ?? rel}): ${lic.reason}`,
        });
      }
      for (const section of [
        pkg.dependencies,
        pkg.devDependencies,
        pkg.peerDependencies,
        pkg.optionalDependencies,
      ]) {
        if (!section || typeof section !== 'object') continue;
        for (const [dep, spec] of Object.entries(section)) {
          const banned = checkBannedIdentifier(`${dep} ${spec}`);
          if (banned) {
            violations.push({
              type: 'BANNED_DEPENDENCY',
              file: item.path,
              message: `Dependency "${dep}": matches ${banned}`,
            });
          }
        }
      }
      return;
    }

    if (
      /^(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.toml|Cargo\.lock|go\.mod|Podfile|Podfile\.lock|Package\.swift)$/i.test(
        name,
      ) ||
      /\.gradle(?:\.kts)?$/i.test(name)
    ) {
      const content = fs.readFileSync(item.path, 'utf8');
      const banned = checkBannedIdentifier(content);
      if (banned) {
        violations.push({
          type: 'BANNED_DEPENDENCY',
          file: item.path,
          message: `Manifest/lockfile matches banned project: ${banned}`,
        });
      }
      return;
    }

    if (/^.*compose.*\.ya?ml$/i.test(name)) {
      const lines = fs.readFileSync(item.path, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const clean = line.replace(/#.*$/, '');
        const match = /^\s*image\s*:\s*['"]?([^'"\s]+)['"]?\s*$/i.exec(clean);
        if (!match) return;
        const img = match[1];
        const banned = checkBannedIdentifier(img);
        if (banned) {
          violations.push({
            type: 'BANNED_IMAGE',
            file: `${item.path}:${idx + 1}`,
            message: `Container image "${img}" matches banned project: ${banned}`,
          });
        }
        if (/:latest$/i.test(img) || !/:/.test(img.split('/').pop() ?? '')) {
          violations.push({
            type: 'UNPINNED_IMAGE',
            file: `${item.path}:${idx + 1}`,
            message: `Container image "${img}" must pin an explicit version tag or digest`,
          });
        }
        if (/^(?:docker\.io\/(?:library\/)?)?redis:(?:7\.[4-9]|8\.|latest)/i.test(img)) {
          violations.push({
            type: 'BANNED_IMAGE',
            file: `${item.path}:${idx + 1}`,
            message: `Redis >= 7.4 ("${img}") is banned (RSAL/SSPL); use Valkey`,
          });
        }
      });
      return;
    }

    if (
      /\.(?:mjs|cjs|js|ts|tsx|rs|go|kt|swift)$/i.test(name) &&
      !rel.replace(/\\/g, '/').startsWith('scripts/license-firewall.mjs') &&
      !rel.replace(/\\/g, '/').endsWith('.test.mjs')
    ) {
      const content = fs.readFileSync(item.path, 'utf8');
      if (/openimsdk\/openim-sdk-core|openim-sdk-core/i.test(content)) {
        violations.push({
          type: 'BANNED_SYMBOL',
          file: item.path,
          message: 'Forbidden AGPL-3.0 reference to openim-sdk-core detected',
        });
      }
      if (/['"](?:\.\.\/)*(?:ee|enterprise)\//i.test(content)) {
        violations.push({
          type: 'BANNED_EE_IMPORT',
          file: item.path,
          message: 'Forbidden commercial ee/ or enterprise/ import detected',
        });
      }
    }
  });

  return {
    ok: violations.length === 0,
    rootDir: resolved,
    violations,
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const rootArgIdx = process.argv.indexOf('--root');
  const rootDir =
    rootArgIdx !== -1 && process.argv[rootArgIdx + 1]
      ? process.argv[rootArgIdx + 1]
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  const report = auditQuantChat(rootDir);
  if (!report.ok) {
    console.error(`[FAIL-CLOSED] quant-chat license firewall failed (${report.violations.length} violation(s)):`);
    for (const v of report.violations) {
      console.error(`  - [${v.type}] ${v.file}: ${v.message}`);
    }
    process.exit(1);
  }
  console.log(`[PASS] quant-chat license firewall clean (${report.rootDir})`);
}
