# QuantChat (`quant-chat`)

QuantChat is a chat app being built on the HuLa client (Apache-2.0) with a backend on Cloudflare Workers. It is an invite-only test build. It is not a public service, and no mobile app is distributed yet.

## Status

| Area | State |
|---|---|
| Client | Vue 3 + Tauri 2 app in `apps/client`, derived from HuLa at commit `a709cab` (see [apps/client/NOTICE](apps/client/NOTICE)). Web build is a phone layout. |
| Backend | Cloudflare Worker + Durable Objects + D1 + R2 in `apps/api`. Accounts, friends, direct and group chat, read receipts, recall, media, moments, channels, stories, reports and a 1:1 call signal path. |
| Messages | **Plaintext.** The server stores and reads message bodies. End-to-end encryption is not built. The design note is in PR #44 and will be linked here once it merges. |
| QR login and QR add-friend | Not on main yet. |
| Push notifications | Not built. An offline callee is not woken. |
| Group calls | Not built. |
| TURN relay | Not configured. 1:1 calls can fail behind strict NAT. |
| Mini-apps | `services/mini-broker` is a Node service that checks signed `.qminiapp` bundles. It is not hosted or connected to the client. |
| Payments | Not built. |
| Public signup | Off. Accounts are created from an operator-issued invite code. |

Features are not verified on real devices. CI builds and browser tests run on GitHub Actions. See [the CI workflow](.github/workflows/ci.yml).

## Architecture

- `apps/client`: the app. Desktop and mobile share one Vue codebase. Native builds use Tauri. The web build (`vite.web.config.ts`) runs in a browser.
- `apps/api`: the backend Worker. Routes are in `src/`, and Durable Objects are in `src/do/`. Schema migrations are in `migrations/`.
- `services/mini-broker`: standalone Node service for mini-app bundle checks. Not part of the chat path.
- `infra/spike-compose.yml`: an early Docker stack from the first spike. It is kept for reference and is not the current backend.

The backend design and API contract are in [apps/api/README.md](apps/api/README.md) and `apps/api/docs/`.

### Earlier plans (legacy)

Some older files and planning notes described a different stack, including Centrifugo, Tuwunel (Matrix), LiveKit and Dimina. The project moved to the HuLa client and the Cloudflare backend under ADR-033 in the internal decision log. Those names remain in the history of this repository and in `infra/`, but they are not the current design.

## Development

Requirements: Node 22 (API, per CI) or 24 (client jobs, per CI), pnpm, and Rust 1.99.0 (pinned by `apps/client/rust-toolchain.toml`).

Client, from `apps/client`:

```sh
pnpm install --frozen-lockfile
pnpm dev                 # Vite dev server
pnpm build               # vue-tsc --noEmit && vite build
pnpm build:web           # web build for the browser (vite.web.config.ts)
pnpm test:run            # vitest
pnpm test:e2e:web        # Playwright, needs a running backend
```

Backend, from `apps/api`:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test                 # vitest, config check, deploy dry run
pnpm dev              # wrangler dev, local Worker
pnpm smoke            # needs QC_URL and an admin token; see apps/api/README.md
```

Do not put real admin tokens, passwords or account IDs in commits, issues or logs. The backend README explains the first deploy, secrets and the admin tools.

## Licensing

- Original QuantChat code: see [LICENSE](LICENSE).
- The client is derived from HuLa, Apache-2.0. The notice and upstream commit are in [apps/client/NOTICE](apps/client/NOTICE).
- Third-party components and their licences: [NOTICES.txt](NOTICES.txt). The CI license firewall checks dependencies against the permissive list in that file.
- [LICENSE_EXCEPTIONS.md](LICENSE_EXCEPTIONS.md) lists an older exception for Signal forks (ADR-032). ADR-033 replaces that direction, so the Signal exception is no longer planned. The file still needs its owner to update it.

This README is not legal advice. Privacy text, terms of service and any legal claim about data retention are placeholders until the operator provides them.

## Contributing

Open a pull request against `main`. CI must pass. Do not commit secrets. Keep changes to one area when possible, and describe what you tested.
