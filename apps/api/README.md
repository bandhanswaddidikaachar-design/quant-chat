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

```
wrangler d1 create quantchat          # put the id into wrangler.jsonc
wrangler r2 bucket create quantchat-media
npm run migrate
npm run deploy
wrangler secret put TOKEN_SECRET      # long random string
wrangler secret put ADMIN_TOKEN       # long random string
QC_URL=https://... QC_ADMIN_TOKEN=... npm run smoke
```

## Signup

Invite-only. The operator creates a six-character code for an email address:

```
POST /admin/invite   header x-admin-token   {"email":"person@example.com"}
```

The user types it as the "email code" on HuLa's signup screen. No mail is sent. The same code type resets a password.
`POST /admin/user {"uid":"1","disabled":true}` blocks an account and drops its connections.

## Limits and known gaps

- Sync returns at most the newest 2000 messages from the last 14 days, across all chats.
- Groups are capped at 500 members. Uploads are capped at 25 MB each and 200 MB per user per day.
- Media URLs are unguessable capability URLs: anyone holding a URL can read that file.
- Not implemented yet: reactions, announcements, Moments, QR login, calls, push notifications, online/offline events, report/block.
- Access tokens last 24 hours; every request and socket connect also checks that the session is not revoked.
