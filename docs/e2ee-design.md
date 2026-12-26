# QuantChat end-to-end encryption: design note (not implemented)

Status: **design only.** No E2EE is built, shipped, or claimed. Every message body is stored and read by the server today. This note records the choices to make before the message schema is frozen, so E2EE can be added later without a rewrite. It does not contain a cryptographic design of our own.

Scope: direct messages and groups in the QuantChat client (`apps/client`) and API (`apps/api`). It does not cover channels, Moments, or stories, which are public or audience-scoped by design.

## 1. Current state (facts from the repo)

| Item | Where | Fact |
|---|---|---|
| Message body storage | `apps/api/migrations/0001_init.sql`, table `messages` | `body TEXT NOT NULL`, plaintext |
| Server reads bodies | `apps/api/src/do/room.ts` (lines 79 to 88) | Reads `body.content` to build reply quotes; recall scrubs them |
| Forwarded history | `apps/api/README.md` | Forwarded copies keep the original text in `body.content` |
| Attachments | R2 bucket `quantchat-media` | Stored as uploaded. Not encrypted at rest by the app. |
| Auth | `apps/api/src/auth.ts` (password hash, session token) | Account login. Not a key for message encryption. |

Consequence: the operator can read every DM and group message. Any user-facing claim of privacy must wait for E2EE, and this note does not make that claim.

## 2. Requirements

1. The server stores only ciphertext for DM and group bodies. Metadata that the server needs for routing (sender, recipient or room ID, timestamp, message ID, order) stays visible. Its scope is written out in section 6.
2. Each device holds its own keys. A new device needs an explicit, user-visible approval from an existing device, or a recovery step.
3. Lost or revoked devices stop receiving new messages once revoked.
4. The existing features keep working on ciphertext: recall, reply, forward, read receipts, unread counts, and history sync.
5. Plaintext messages written before E2EE stay readable, and the migration boundary is explicit (section 5).

## 3. Library choices

Only maintained, permissively licensed libraries are candidates. Licences below come from the GitHub repository API on 2026-12-26. Each library must be verified again at the version we pin.

| Library | Licence (GitHub API) | Language and platforms | Use it for | Notes |
|---|---|---|---|---|
| `matrix-org/matrix-rust-sdk` (`matrix-sdk-crypto`) | Apache-2.0 (repository API) | Rust core. Kotlin and Swift bindings are in the repo (`bindings/`, not yet inspected by path). | Olm and Megolm sessions, device keys, cross-signing, key backup | Used by Element X, per the project. The Tauri client is Rust, so it can use the crate directly. The web build would need a WASM binding. I did not confirm that a maintained WASM package exists or its licence (see open items). |
| `matrix-org/vodozemac` | Apache-2.0 | Pure Rust, Olm and Megolm | Lower-level Olm and Megolm primitives | Used under `matrix-sdk-crypto`. Use directly only if the higher-level crate does not fit. |
| `openmls/openmls` | MIT (repository API) | Rust, RFC 9420 MLS; `openmls-wasm` folder in the repo | Group E2EE, if we choose MLS | An alternative to Megolm for groups. The `openmls-wasm` folder's last commit is 2026-10-02, so its upkeep is older than the main crate (pushed 2026-12-22). Check before relying on it. |
| `libsignal` (`signalapp/libsignal`) | AGPL-3.0 | Rust, Java, Swift, Node | Not usable | ADR-023 bars AGPL in linked code. ADR-032 (the Signal exception) is superseded by ADR-033 and does not apply. |

Recommendation for the owner to decide: use `matrix-sdk-crypto` (Olm/Megolm, Apache-2.0) for DMs and groups, and compare MLS (`openmls`, MIT) for groups before the schema freezes. Both options use established libraries. We do not write our own primitives.

Open verification items before adopting any library:
- Confirm the licence of each transitive crate and npm package with the license firewall (ADR-002, ADR-023). The firewall currently runs in CI.
- Check the platform support for Android (Kotlin bindings), iOS (Swift bindings), desktop (Rust), and web (WASM) for the chosen version.
- Check the security audit history and the advisory list for the pinned version.
- Confirm a WASM binding for the web client exists and is maintained. The npm page `@matrix-org/matrix-sdk-crypto-wasm` returned 403 to the check, so its licence is unverified here.

## 4. Device and session consent UX

This is a UX proposal to test with the owner. It is not implemented.

1. **First device:** on signup, the app generates keys on the device. The user sees a one-time recovery phrase or a recovery key and is asked to store it.
2. **Second device:** the new device shows a verification code or QR code. An existing device approves it. The approval screen shows the device name, the time, and the approximate location. Approval is the only path. Nothing is auto-approved.
3. **Device list:** Settings lists each device with its name, last active time, and a "Remove device" action. Removing a device revokes its keys and stops delivery to it.
4. **Key change warning:** if a contact's device set changes, the chat shows a notice. The user can verify the contact in person with a safety number or a QR code.
5. **Web sessions:** a web session is a separate device. It needs the same approval step. Logging out of a web session revokes it.

Each step must be tested in the device checks listed in the plan (two Android devices, plus iOS). No step is treated as working until it is tested.

## 5. Migration and plaintext boundary

- Messages stored before E2EE is enabled stay plaintext. The UI must label them as not end-to-end encrypted. The label must stay until the user sees it on the screen (no silent migration).
- The server must not transform old plaintext into ciphertext in place. Re-encryption of history is not planned.
- New messages in a room where E2EE is on are stored as ciphertext only. The server must reject plaintext bodies for those rooms.
- A room switches to E2EE only at a clear point. Members see a notice before the first encrypted message.
- Forwarded copies and quoted replies must not copy plaintext into a new row. Forwarding a plaintext message creates a plaintext row. The UI must warn about this.
- Recall: the current scrub deletes the stored body and the quoted copies. With ciphertext, recall deletes the ciphertext row and any copy of the ciphertext in the inbox. Recall cannot remove a plaintext copy already saved by a recipient's device.

## 6. Metadata the server will still see

E2EE protects message bodies. The server still sees, and must be honest about, at least:

- sender ID, recipient or room ID, and timestamps
- message ID, order, and size of each message
- group membership and when it changes
- device IDs and public keys
- read receipts and typing events, if the protocol sends them in clear
- attachment size and upload time, and the R2 object key

These fields must be listed in the privacy text (which is a placeholder until the operator provides one). They also decide the rate limits and abuse reports, so reports can only include what the reporter saw.

## 7. Rollback

- E2EE ships behind a per-room flag. The flag is off by default.
- Turning it off stops new encrypted sends. Existing ciphertext stays unreadable by the server. Clients keep their local keys so old ciphertext stays readable on devices that have it.
- Disabling E2EE never converts ciphertext to plaintext on the server. If a user loses keys, those messages are lost. The UI must say so before the flag is turned on.
- Schema changes are additive: new columns for ciphertext, device keys, and key backup. The migrations must be reversible with a backup taken first.

## 8. Things this note does not decide

- Which library to use (section 3 lists the candidates; the owner decides after comparing).
- Group size limit under E2EE. The API caps groups at 100 members (`GROUP_MAX = 100` in `apps/api/src/groups.ts:9`, stated in `apps/api/README.md`). Key rotation cost grows with group size, and a test is needed at that cap before E2EE ships.
- Key backup: where the encrypted backup lives and who can restore it.
- Push notifications under E2EE: the push payload must not contain plaintext, and the push provider must not receive message content. This depends on the push design.
- Reporting an encrypted message: the reporter can share a copy. The server cannot scan it.
- Independent security review: required before any claim of end-to-end encryption (blueprint section 14).

## 9. Sources

- ADR-002, ADR-023 (licence rules), ADR-032 (superseded), ADR-033 (current base): `C:\antigravity\quant-os\.brain\DECISIONS.md`
- Plan milestone 10 (E2EE) and the plaintext-first decision: `quantchat_plan.md` in the QuantChat planning folder
- Feature matrix, E2EE rows: `scratch\reports\feature-matrix.md` in the same folder
- Schema and message storage: `apps/api/migrations/0001_init.sql` (`messages.body`), `apps/api/src/do/room.ts`
- Forwarded copies and recall: `apps/api/README.md`
- Licence data: GitHub repository API on 2026-12-26 (`openmls/openmls` MIT, `matrix-org/vodozemac` Apache-2.0, `matrix-org/matrix-rust-sdk` Apache-2.0, `signalapp/libsignal` AGPL-3.0)
- Not verified against source: the WASM package licence and maintenance, and the Olm/Megolm web path.
