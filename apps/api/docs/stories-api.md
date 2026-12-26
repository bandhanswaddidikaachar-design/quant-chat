# Stories

Visible to the author's friends for 24 hours. Base URL, `token` header and `{success, code, msg, data}` envelope as usual.

To post a photo or video: `GET system/anyTenant/ossToken?scene=story&fileName=x.jpg`, `PUT` the file to `uploadUrl`,
then send `downloadUrl` as `url`. Files from other scenes are refused. Limit 25 MB.

| Route | Input | `data` |
|---|---|---|
| `POST im/story` | `{mediaType, url?, content?}`; 0 text (content required), 1 image, 2 video; content max 500 | `{storyId, expireTime}` |
| `DELETE im/story` | `{storyId}` (author) | true |
| `GET im/story/feed` | | authors: yourself first, then those with unseen stories |
| `PUT im/story/view` | `{storyId}` | true. Call when a story is shown |
| `GET im/story/viewers` | `storyId` (author) | `[{uid, userName, userAvatar, viewTime}]` |

Feed entry: `{uid, userName, userAvatar, hasUnviewed, stories: [{storyId, content, mediaType, url, createTime,
expireTime, viewed, viewCount}]}`. Stories are oldest first. `viewCount` is null unless the story is yours.

20 stories per 24 hours. Nothing is pushed over the socket; refresh the feed when the screen opens.

At expiry or deletion the row is emptied and the file deleted. A reported story's file is kept privately for review.
A client that downloaded the file keeps its copy. Story files are served with a 5 minute cache, so clients must
not save them for longer.

`POST im/report` accepts `targetType: "story"`. Operator: `admin/story/remove {storyId}`.
