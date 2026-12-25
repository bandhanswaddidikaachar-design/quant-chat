# QR codes: add friend, join group

Base URL, `token` header and `{success, code, msg, data}` envelope as usual.

The QR image holds `payload` as returned, a JSON string:

- `{"type":"addFriend","uid":"15","code":"..."}`
- `{"type":"scanEnterGroup","roomId":"1000000001","code":"..."}`

`type`, `uid` and `roomId` are what HuLa's scanner already reads. `code` is new and is what the server trusts.
The app's current screens build payloads without a code: switch them to these routes.

| Route | Input | `data` |
|---|---|---|
| `GET im/qr/user` | | `{payload, expireTime}`, 30 days |
| `DELETE im/qr/user` | | true; all your codes stop working |
| `GET im/qr/group` | `roomId` (owner or admin) | `{payload, expireTime}`, 7 days |
| `DELETE im/qr/group` | `{roomId}` (owner or admin) | true |
| `POST im/qr/resolve` | `{code}` | `{kind:"user", uid, name, avatar, account, isFriend}` or `{kind:"group", roomId, name, avatar, memberNum, isMember}` |
| `POST im/qr/join` | `{code}` (group) | `{roomId}`; joins at once |

After scanning a user: `resolve`, show the profile, then the usual `im/room/apply/apply {targetUid, msg}`.
After scanning a group: `resolve`, show it, then `join` when the person confirms. Do not call
`im/room/group/detail` first: it is for members only.

Anyone who holds a group code can join until it expires or is revoked. A code also stops working when its maker
is no longer an owner or admin, and removing any member revokes the group's codes. Both `GET`s make a new code each
time (30 per hour); earlier ones stay valid. 404 means expired, revoked, or blocked.
