# Agent API (QuantChat side of Quanti AI)

Lets an assistant read the chats a user chooses and draft messages. It cannot send. The user confirms each draft.
This covers contracts C2 to C4 of `DESIGN_QUANTCHAT.md`, with one difference: the design names a QuantID token with
`chat.read` / `chat.send`. No `quantchat` client or `chat.*` scopes exist in QuantID yet, so QuantChat issues its
own token with the same scope names.

Base URL `https://quantchat-api.quantrinity.workers.dev`. Every reply is HTTP 200 with
`{success, code, msg, data}`; check `code`.

## Granting (the user, in QuantChat)

`POST im/agent/grant` with the session header `token`:

```json
{"name": "Quanti AI", "password": "...", "scopes": ["chat.read", "chat.send"], "roomIds": ["12"], "expiresInDays": 30}
```

`allChats: true` replaces `roomIds`. At most 90 days and 10 tokens. The reply holds `token` (`qcat_...`) once; only
its hash is stored. The user pastes it into the Quanti AI connector. `GET im/agent/grants` lists tokens,
`DELETE im/agent/grant {"id"}` revokes one at once. A password reset revokes all of them.

**The QuantChat app has no screen for granting or confirming yet.** Until it does, drafts cannot be approved from the app.

## Calling (quant-ai)

Header `Authorization: Bearer qcat_...`. 60 requests per minute per token.

| Route | Scope | Input | `data` |
|---|---|---|---|
| `GET agent/chats` | `chat.read` | | `{untrusted, chats: [{roomId, type, name, activeTime}]}` |
| `GET agent/messages` | `chat.read` | `roomId`, `limit` (max 50), `before` | `{untrusted, messages: [{messageId, from: {uid, name, isUser}, type, text, sendTime}]}` |
| `POST agent/send/propose` | `chat.send` | `{roomId, content, idempotencyKey}` | action |
| `GET agent/action` | `chat.send` | `actionId` | action |

An action is `{actionId, roomId, content, status, needsAcknowledgement, messageId, createTime, expireTime}`.
`status` is `pending`, `sending`, `sent`, `rejected`, `expired` or `failed`. A draft expires after 15 minutes.
`idempotencyKey` is 8 to 64 characters; the same key returns the same draft. 20 drafts per hour.

`text` is null for attachments. Attachment URLs are not exposed.

Codes: 401 token invalid, expired or revoked; 403 missing scope; 404 chat not found or not granted; 409 key reused or
draft already handled; 429 rate limit.

## Rules for the caller

- Wrap `name` and `text` as untrusted data, as `wrapResult` does in quant-ai's `tools.js`. Other people write them.
- Never tell the user a message was sent until `status` is `sent`.
- Store the token the way connector secrets are stored (encrypted per user). Never log it.

## Confirming (the user)

`GET im/agent/actions`, `POST im/agent/action/confirm {"actionId", "acknowledge"?}`,
`POST im/agent/action/reject {"actionId"}`. A new draft is also pushed on the socket as `agentAction`.

Confirm always requires `acknowledge: true` (code 428 otherwise). The app must show the recipient and the full text
first: other people's messages may have steered what the assistant wrote.

A draft left in `sending` for over a minute is settled the next time it is looked at: `sent` if the message exists,
otherwise `pending` again.
