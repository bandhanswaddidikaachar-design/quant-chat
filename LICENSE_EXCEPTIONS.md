# QuantChat License Exceptions (ADR-032)

Status: ACCEPTED (owner directive 2026-12-18)
Reference: `C:\antigravity\quant-os\.brain\DECISIONS.md` ADR-032.

This is a narrow, named exception to ADR-023 for the standalone QuantChat
Signal deep-fork repos only. It does not change the default permissive
firewall for `quant-chat` or any other repository.

Allowed AGPL-3.0-only forks (separate repos, outside `quant-chat`):

- `bandhanswaddidikaachar-design/quant-chat-android` (fork of `signalapp/Signal-Android`)
- `bandhanswaddidikaachar-design/quant-chat-desktop` (fork of `signalapp/Signal-Desktop`, planned)
- `bandhanswaddidikaachar-design/quant-chat-server` (fork of `signalapp/Signal-Server`, planned)
- `bandhanswaddidikaachar-design/quant-chat-ios` (fork of `signalapp/Signal-iOS`, planned)

Conditions (summary):

1. Each fork remains AGPL-3.0-only with `LICENSE`, copyright headers, and a
   `NOTICES` file naming Signal Messenger, LLC, the upstream URL, and the
   pinned commit. Never relabel the license.
2. Complete corresponding source is published for every released binary and
   deployed server version, matching the release tag, with an in-app source link.
3. No Signal trademarks, logo, or domains in product UI, package ids, icons,
   notifications, store listings, or marketing; factual text attribution only
   in NOTICES/About.
4. No AGPL code is copied into `quant-chat` or any permissive repo. `quant-chat`
   remains Apache-2.0 and `scripts/license-firewall.mjs` stays fail-closed.
5. `signalapp/libsignal` (AGPL-3.0) is consumed pinned/unmodified; if ever
   patched, publish that fork too. `signalapp/Signal-TLS-Proxy` (MIT) is used
   unmodified.
6. This exception is product-specific, revocable, and does not weaken ADR-023
   for any other repo.
