# Channels and Official Accounts

One owner publishes; any signed-in user can find, read and follow. Both are the same object with `kind`
`channel` or `official`. Base URL and envelope are as for every other route: header `token`, reply
`{success, code, msg, data}` with HTTP 200.

`verified` is set only by the operator. **Show a badge only when `verified` is exactly `true`.** `kind: "official"`
alone means nothing: anyone can create one.

## Objects

Channel:
`{channelId, kind, handle, name, about, avatar, verified, followerCount, isFollowing, isOwner, unreadCount, lastPostTime}`.
`avatar` is a built-in number such as `"001"` or a file URL, as for users. `lastPostTime` is epoch ms or null.
The owner's user id is not exposed.

Post: `{postId, channelId, content, mediaType, urls, createTime}`. `mediaType` 0 text, 1 images (1 to 9), 2 video (1).
Upload files first through `system/anyTenant/ossToken`; only this server's `/files/` URLs are accepted.

## Routes

| Route | Input | `data` |
|---|---|---|
| `POST im/channel` | `{kind?, handle, name, about?, avatar?}` | `{channelId}` |
| `POST im/channel/update` | `{channelId, name?, about?, avatar?}` | true. Changing name or avatar clears `verified` |
| `DELETE im/channel` | `{channelId}` | true |
| `GET im/channel/detail` | `channelId` | channel |
| `GET im/channel/following` | | followed and owned channels, newest activity first |
| `GET im/channel/search` | `key` (2+ characters: exact handle or start of name) | channels, verified first |
| `PUT` / `DELETE im/channel/follow` | `{channelId}` | true |
| `PUT im/channel/read` | `{channelId}` | true; resets `unreadCount` |
| `GET im/channel/posts` | `channelId, cursor?, pageSize?` (max 30) | `{cursor, isLast, list}` newest first |
| `POST im/channel/post` | `{channelId, content?, mediaType?, urls?}` (owner) | `{postId}` |
| `DELETE im/channel/post` | `{postId}` (owner) | true |

`handle` is 3 to 32 of `a-z 0-9 _`, unique, and never reused. Words that imitate the operator are refused.
Limits: 5 channels per user, 30 posts per hour. Codes: 400 invalid input, 403 not the owner, 404 not found or
blocked, 409 handle taken, 429 rate limit.

Nothing is pushed over the socket. Refresh `following` when the screen opens to get unread counts.

## Reports and operator routes

`POST im/report` accepts `targetType` `channel` and `channelPost`.
Operator (`x-admin-token`): `admin/channel/verify {channelId, verified}`, `admin/channel/remove {channelId}`,
`admin/channel/post/remove {postId}` (also takes the files offline).
