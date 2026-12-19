import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_AGPL_REPOS,
  ALLOWED_SPDX,
  auditQuantChat,
  isAdr032AllowedAgplRepo,
} from './license-firewall.mjs';

test('ADR-032 allowlist is narrow and does not alter default AGPL ban', () => {
  assert.deepEqual([...ALLOWED_AGPL_REPOS].sort(), [
    'bandhanswaddidikaachar-design/quant-chat-android',
    'bandhanswaddidikaachar-design/quant-chat-desktop',
    'bandhanswaddidikaachar-design/quant-chat-ios',
    'bandhanswaddidikaachar-design/quant-chat-server',
  ]);
  assert.equal(ALLOWED_SPDX.has('AGPL-3.0-only'), false);
  assert.equal(isAdr032AllowedAgplRepo('bandhanswaddidikaachar-design/quant-chat-android'), true);
  assert.equal(isAdr032AllowedAgplRepo('signalapp/Signal-Android'), false);
  assert.equal(isAdr032AllowedAgplRepo('quantrinitylab/quant-chat'), false);
});

test('current quant-chat tree passes the permissive firewall', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const report = auditQuantChat(root);
  assert.equal(report.ok, true, JSON.stringify(report.violations, null, 2));
});

test('AGPL package.json is still rejected (default ban unchanged)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quantchat-fw-'));
  try {
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'Apache-2.0\n');
    fs.writeFileSync(path.join(dir, 'NOTICES.txt'), 'notices\n');
    fs.writeFileSync(
      path.join(dir, 'REPO_MANIFEST.json'),
      JSON.stringify({ upstreams: [{ repo: 'didi/dimina', license: 'Apache-2.0' }] }),
    );
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', license: 'AGPL-3.0-only' }));
    const report = auditQuantChat(dir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.type === 'BANNED_LICENSE'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Signal fork upstream is still rejected if dropped into quant-chat', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quantchat-fw-'));
  try {
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'Apache-2.0\n');
    fs.writeFileSync(path.join(dir, 'NOTICES.txt'), 'notices\n');
    fs.writeFileSync(
      path.join(dir, 'REPO_MANIFEST.json'),
      JSON.stringify({ upstreams: [{ repo: 'signalapp/Signal-Android', license: 'AGPL-3.0-only' }] }),
    );
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', license: 'Apache-2.0' }));
    const report = auditQuantChat(dir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.type === 'BANNED_LICENSE'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('banned copyleft identifiers remain blocked', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quantchat-fw-'));
  try {
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'Apache-2.0\n');
    fs.writeFileSync(path.join(dir, 'NOTICES.txt'), 'notices\n');
    fs.writeFileSync(
      path.join(dir, 'REPO_MANIFEST.json'),
      JSON.stringify({ upstreams: [{ repo: 'element-hq/synapse', license: 'Apache-2.0' }] }),
    );
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', license: 'Apache-2.0' }));
    const report = auditQuantChat(dir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.type === 'BANNED_UPSTREAM'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
