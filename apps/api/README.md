# quantchat-api

Cloudflare Worker backend for QuantChat, speaking the HuLa client's wire contract.

| Piece | Holds |
|---|---|
| Worker | Auth, REST, media upload/download |
| `UserDO` (per user) | Hibernatable sockets, 14-day inbox, per-device ack cursor, rate limits |
| `RoomDO` (per room) | Message ordering, membership checks, dedupe, fan-out |
| `GuardDO` (per email / IP) | Password hashing (scrypt) and login/signup rate limits |
| D1 `quantchat` | Users, sessions, friends, rooms, messages |
| R2 `quantchat-media` | Uploaded files |

## Test

```
pnpm install --frozen-lockfile
npm run typecheck
npm test
```

## Deploy

Live at https://quantchat-api.quantrinity.workers.dev (D1 `quantchat`, R2 `quantchat-media`).

```
cf auth login
npm run migrate                       # applies migrations/ to the remote D1
npm run deploy                        # reads cloudflare.config.ts
QC_URL=https://... QC_ADMIN_TOKEN=... npm run smoke
```

First deploy only: `cf deploy --secrets-file <file>` with `TOKEN_SECRET` and `ADMIN_TOKEN` (long random strings).
Keep that file outside the repository.

`cloudflare.config.ts` is what gets deployed. `wrangler.jsonc` is used by tests and `wrangler dev`.
Change bindings in both.

## Signup

Invite-only. The operator creates a six-character code for an email address:

```
POST /admin/invite   header x-admin-token   {"email":"person@example.com"}
```

The user types it as the "email code" on HuLa's signup screen. No mail is sent. The same code type resets a password.
`POST /admin/user {"uid":"1","disabled":true}` blocks an account and drops its connections.

## Limits and known gaps

- Sync returns at most the newest 2000 messages from the last 14 days, across all chats.
- Groups are capped at 100 members. Each group message makes one Durable Object call per member, so large groups use up the free request quota quickly. Not load tested. Uploads are capped at 25 MB each and 200 MB per user per day.
- Media URLs are unguessable capability URLs: anyone holding a URL can read that file.
- Recall removes the text from the message and from replies quoting it. It does not delete an uploaded file, and forwarded copies stay.
- Announcements are not pushed live; they appear when the screen loads.
- Calls get a STUN server only. There is no TURN and no call signalling.
- Not implemented yet: Moments, joining a group by search, location map tiles, QR login, calls, push notifications, online/offline events, report/block.
- Access tokens last 24 hours; every request and socket connect also checks that the session is not revoked.
