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

Logs, backup, restore, report review and load testing: [docs/operations.md](docs/operations.md).
Assistant access (Quanti AI): [docs/agent-api.md](docs/agent-api.md).
Channels and Official Accounts: [docs/channels-api.md](docs/channels-api.md).
Stories: [docs/stories-api.md](docs/stories-api.md).
QR codes: [docs/qr-api.md](docs/qr-api.md).

Payment links: [docs/payment-link.md](docs/payment-link.md).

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
- Recall removes the text from the message and from replies quoting it. It does not delete an uploaded file. Forwarded copies stay, including the text preview inside a forwarded "chat history" message.
- Announcements are not pushed live; they appear when the screen loads.
- 1:1 calls have signalling and a STUN server, but no TURN, so they can fail between strict NATs. An offline callee is not woken.
- Not implemented yet: Moment tags, joining a group by search, location map tiles, QR login, group calls, push notifications, online/offline events.

## Safety routes

HuLa has a screen only for the shield switch. Report, block list and account deletion need client screens.

| Route | Body |
|---|---|
| `PUT` / `DELETE im/user/black` | `{uid}` block, unblock |
| `GET im/user/black/list` | |
| `POST im/report` | `{targetType: "message"\|"user"\|"group", targetId, reason}` |
| `POST im/user/deleteAccount` | `{password}` |
| `POST admin/reports` | `{status?}` 0 open, 1 actioned, 2 dismissed |
| `POST admin/report/resolve` | `{id, status}` |
| `POST admin/message/remove` | `{msgId}` hides it for everyone and takes its file offline |
| `POST admin/file/remove` | `{url}` |
| `POST admin/group/remove` | `{roomId}` |
| `POST admin/feed/remove` | `{feedId}` |
| `POST admin/comment/remove` | `{commentId}` |
| `POST admin/user` | `{uid, disabled}` |
| `POST admin/user/delete` | `{uid}` |

Originals of removed content are kept in `removed_content` and under `_removed/` in R2.
Deleting your own Moment hides the post but keeps its files, so anyone who has a file URL can still open it.
Removing a message does not reach forwarded copies, including the text preview in a "chat history" message. Remove those separately.
Account deletion keeps delivered messages (shown as "Deleted user"), reports and uploaded files other than the avatar.
How long to keep any of these is a legal decision that is still open.
- Access tokens last 24 hours; every request and socket connect also checks that the session is not revoked.
