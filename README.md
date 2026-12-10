# QuantChat (`quant-chat`)

Standalone repository for **QuantChat** — Quantrinity's high-speed communication, ephemeral Snap, LiveKit calling, and `QuantMini` Mini-App runtime shell.

## Architectural Boundary (ADR-031)

- `quant-chat` lives strictly outside `quant-platform` (`C:\antigravity\quant-os\quant-chat`).
- Zero UI, messaging clients, or Mini-App runtime shells live inside `quant-platform`.
- `quant-platform` supplies only shared spine contracts (`@quant/id-sdk`, `@quant/sign`, `@quant/trust-sdk`, `@quant/pay`, `@quant/notify`, reusable CI workflows, and spine infra).
- **100% Permissive Stack (ADR-023):** Built exclusively on Apache-2.0 / MIT components (`centrifugal/centrifugo`, `matrix-construct/tuwunel`, `livekit/livekit`, `didi/dimina`, `matrix-org/matrix-js-sdk`). `openimsdk/openim-sdk-core` (AGPL-3.0) and all AGPL/GPL/SSPL/RSAL/BSL packages are strictly banned and enforced by CI.

## Directory Layout

- `infra/spike-compose.yml` — Pinned Stage-1 spike (`S1-06`) sidecar stack (`Centrifugo` + `Tuwunel` + `LiveKit`, 100% Apache-2.0).
- `services/mini-broker/` — Zero-dependency Node 24 ESM `QuantMini` Security Sandbox Broker:
  - Real `node:crypto` Ed25519 `.qminiapp` ZIP bundle signature & integrity verifier.
  - Strict `manifest.json` v1 validator (`app_id`, SemVer, closed capability allowlist, HTTPS-only `network.domains`/`allowed_origins`, immutable CSP enforcement, `<= 20 MB` storage quota).
  - Fail-closed Capability Permission Broker (sensitive scopes require a valid signed user Consent Grant; issues `<= 15m` HS256 JWT capability tokens; rejects undeclared, v1-blocked, or expired permissions).
  - `L1–L4` CRL Revocation Kill-Switch (instant fail-closed rejection and active session termination on revoked `app_id`, `developer_id`, `kid`, or `bundle_sha256`).
  - SSRF & egress URL guard (blocks non-HTTPS, loopback, RFC1918, cloud metadata, and undeclared origins).
- `scripts/license-firewall.mjs` — Local `LIC-001..010` AGPL/EE firewall scanner.
- `.github/workflows/ci.yml` — Runs `quant-platform` reusable license/EE firewall and `mini-broker` unit tests.

## Quick Start

### 1. Run `QuantMini` Sandbox Security Tests (Node 24+)

```bash
node --test services/mini-broker/tests/mini-broker.test.mjs
```

### 2. Run Local License & AGPL Firewall

```bash
node scripts/license-firewall.mjs
```

### 3. Start Stage-1 Spike Sidecars (`S1-06`)

```bash
docker compose -f infra/spike-compose.yml up -d
```

Sidecar endpoints (loopback-bound):
- **Centrifugo** (Apache-2.0): `http://127.0.0.1:8000`
- **Tuwunel** (Apache-2.0): `http://127.0.0.1:6167` (client) / `127.0.0.1:8448` (federation)
- **LiveKit SFU** (Apache-2.0): `ws://127.0.0.1:7880`

To tear down the spike stack:

```bash
docker compose -f infra/spike-compose.yml down -v
```

## Owner, Runbook & Rollback

- **Owner:** QuantChat / Superapp Platform Team (`quantrinitylab/quant-chat`)
- **Port Allocation (Collision-Free):** Web `:3013`, API `:4280`, Mini-Broker `:4281`
- **Rollback Procedure:**
  1. Trigger `L3_KILL` or `L4_PURGE` in `mini-broker` CRL for any compromised Mini-App or developer ID (`<= 60s` propagation).
  2. Roll back `quant-chat` deployment to previous signed container/release SHA and re-verify `node --test` + license firewall before re-enabling traffic.
