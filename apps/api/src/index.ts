/** QuantChat API Worker, speaking the HuLa client's wire contract. */
import * as agent from "./agent";
import * as auth from "./auth";
import * as channels from "./channels";
import * as chat from "./chat";
import type { AuthedCtx, Ctx } from "./context";
import { preflight, withCors } from "./cors";
import { userStub, type Env } from "./env";
import * as extras from "./extras";
import * as feeds from "./feeds";
import * as exportData from "./export";
import * as groups from "./groups";
import { ApiError, fail, ok, type Input } from "./http";
import { describeError, logRequest, routeName } from "./log";
import { handleDownload, handleUpload, uploadToken } from "./media";
import * as qr from "./qr";
import * as quantid from "./quantid";
import * as safety from "./safety";
import * as stories from "./stories";
import * as users from "./users";

export { GuardDO } from "./do/guard";
export { RoomDO } from "./do/room";
export { UserDO } from "./do/user";

const MAX_JSON_BYTES = 64 * 1024;
// 1x1 transparent PNG. Signup is invite-only, so there is no real captcha.
const BLANK_CAPTCHA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

type Public = (c: Ctx) => unknown;
type Authed = (c: AuthedCtx) => unknown;

const open: Record<string, Public> = {
  "POST oauth/anyTenant/login": auth.login,
  "POST oauth/anyTenant/refresh": auth.refresh,
  "POST oauth/anyTenant/registerByEmail": auth.register,
  "PUT oauth/anyTenant/password": auth.resetPassword,
  // No mail is sent: the invite code handed out by the operator is the "email code".
  "POST oauth/anyTenant/sendEmailCode": () => null,
  "GET oauth/anyTenant/captcha": () => ({ uuid: "invite-only", img: BLANK_CAPTCHA }),
};

const admin: Record<string, Public> = {
  "POST admin/invite": auth.adminInvite,
  "POST admin/user": auth.adminSetStatus,
  "POST admin/user/delete": safety.adminDeleteUser,
  "POST admin/reports": safety.adminReports,
  "POST admin/report/resolve": safety.adminResolveReport,
  "POST admin/message/remove": safety.adminRemoveMessage,
  "POST admin/file/remove": safety.adminRemoveFile,
  "POST admin/group/remove": safety.adminRemoveGroup,
  "POST admin/feed/remove": safety.adminRemoveFeed,
  "POST admin/comment/remove": safety.adminRemoveComment,
  "POST admin/story/remove": stories.adminRemoveStory,
  "POST admin/channel/verify": channels.adminVerifyChannel,
  "POST admin/channel/remove": channels.adminRemoveChannel,
  "POST admin/channel/post/remove": channels.adminRemovePost,
};

/** For an assistant holding a token the user granted. See docs/agent-api.md. */
const agentRoutes: Record<string, (c: agent.AgentCtx) => unknown> = {
  "GET agent/chats": agent.chats,
  "GET agent/messages": agent.messages,
  "POST agent/send/propose": agent.propose,
  "GET agent/action": agent.actionStatus,
};

const empty: Authed = () => [];

const authed: Record<string, Authed> = {
  "POST oauth/check": () => true,
  "POST oauth/anyUser/logout": auth.logout,

  "GET system/anyTenant/config/init": (c) => ({
    name: "QuantChat",
    logo: "",
    roomGroupId: "0",
    qiNiu: { ossDomain: `${c.origin}/files/`, fragmentSize: "4", turnSharSize: "10" },
    // STUN only. Calls between strict NATs need TURN, which is not set up.
    iceServer: { urls: ["stun:stun.cloudflare.com:3478"], username: "", credential: "" },
  }),
  "GET system/anyTenant/storage/provider": () => ({ provider: "minio" }),
  "GET system/anyTenant/ossToken": uploadToken,
  "GET system/model/list": empty,

  "POST im/agent/grant": agent.grant,
  "GET im/agent/grants": agent.grants,
  "DELETE im/agent/grant": agent.revoke,
  "GET im/agent/actions": agent.pending,
  "POST im/agent/action/confirm": agent.confirm,
  "POST im/agent/action/reject": agent.reject,

  "PUT im/user/black": safety.block,
  "DELETE im/user/black": safety.unblock,
  "GET im/user/black/list": safety.blockList,
  "POST im/report": safety.report,
  "POST im/user/export": exportData.exportAccount,
  "POST im/user/deleteAccount": safety.deleteAccount,

  "GET im/qr/user": qr.userCode,
  "DELETE im/qr/user": qr.revokeUserCodes,
  "GET im/qr/group": qr.groupCode,
  "DELETE im/qr/group": qr.revokeGroupCodes,
  "POST im/qr/resolve": qr.resolve,
  "POST im/qr/join": qr.join,

  "POST im/story": stories.publishStory,
  "DELETE im/story": stories.deleteStory,
  "GET im/story/feed": stories.storyFeed,
  "PUT im/story/view": stories.viewStory,
  "GET im/story/viewers": stories.storyViewers,

  "POST im/channel": channels.createChannel,
  "DELETE im/channel": channels.deleteChannel,
  "POST im/channel/update": channels.updateChannel,
  "GET im/channel/detail": channels.channelDetail,
  "GET im/channel/following": channels.following,
  "GET im/channel/search": channels.searchChannels,
  "PUT im/channel/follow": channels.follow,
  "DELETE im/channel/follow": channels.unfollow,
  "PUT im/channel/read": channels.markChannelRead,
  "GET im/channel/posts": channels.channelPosts,
  "POST im/channel/post": channels.publishPost,
  "DELETE im/channel/post": channels.deletePost,

  "GET im/user/userInfo": users.userInfo,
  "PUT im/user/info": users.updateInfo,
  "POST im/user/avatar": users.updateAvatar,
  "POST im/user/getUserByIds": users.usersByIds,
  "GET im/user/state/list": empty,
  "GET im/user/emoji/list": extras.emojiList,
  "POST im/user/emoji": extras.addEmoji,
  "DELETE im/user/emoji": extras.deleteEmoji,
  "GET im/user/badges": empty,
  "POST im/user/badges/batch": empty,

  "GET im/user/friend/search": users.searchUsers,
  "GET im/user/friend/page": users.friendPage,
  "DELETE im/user/friend": users.deleteFriend,
  "POST im/user/friend/updateRemark": users.updateRemark,
  "POST im/room/apply/apply": users.applyFriend,
  "POST im/room/apply/handler/apply": users.handleApply,
  "GET im/room/notice/unread": users.noticeUnread,
  "GET im/room/notice/page": users.noticePage,

  "GET im/chat/contact/list": chat.contactList,
  "GET im/chat/contact/detail": chat.contactDetail,
  "GET im/chat/contact/detail/friend": chat.contactDetailByFriend,
  "DELETE im/chat/delete": chat.deleteSession,
  "POST im/chat/setTop": chat.setTop,
  "POST im/chat/setHide": chat.setHide,
  "POST im/chat/setShield": chat.setShield,
  "POST im/chat/notification": chat.setNotification,
  "POST im/chat/msg": chat.send,
  "POST im/chat/msg/list": chat.messageList,
  "PUT im/chat/msg/read": chat.markRead,
  "GET im/chat/msg/read": chat.readCounts,
  "PUT im/chat/msg/recall": chat.recall,

  "POST im/room/group": groups.createGroup,
  "POST im/room/group/member": groups.inviteMembers,
  "DELETE im/room/group/member": groups.removeMembers,
  "DELETE im/room/group/member/exit": groups.exitGroup,
  "GET im/room/group/list": groups.groupList,
  "GET im/room/group/detail": groups.groupDetail,
  "GET im/room/group/info": groups.groupDetail,
  "GET im/room/group/listMember": groups.groupMembers,
  "POST im/room/updateRoomInfo": groups.updateRoomInfo,
  "POST im/room/updateMyRoomInfo": groups.updateMyRoomInfo,
  "PUT im/room/group/admin": groups.addAdmin,
  "DELETE im/room/group/admin": groups.revokeAdmin,
  "GET im/room/announcement/list": extras.announcementList,
  "GET im/room/announcement": extras.announcementDetail,
  "POST im/room/announcement/push": extras.pushAnnouncement,
  "POST im/room/announcement/edit": extras.editAnnouncement,
  "POST im/room/announcement/delete": extras.deleteAnnouncement,
  "PUT im/chat/msg/mark": extras.mark,
  "POST im/room/mergeMessage": extras.forward,

  // Not built yet. Answer so the screens show empty results instead of errors.
  "POST im/feed/list": feeds.feedList,
  "GET im/feed/detail": feeds.feedDetail,
  "POST im/feed/pushFeed": feeds.publish,
  "POST im/feed/edit": feeds.editFeed,
  "POST im/feed/del": feeds.deleteFeed,
  "GET im/feed/getFeedPermission": feeds.feedPermission,
  "POST im/feed/like/toggle": feeds.toggleLike,
  "GET im/feed/like/list": feeds.likeList,
  "GET im/feed/like/count": feeds.likeCount,
  "GET im/feed/like/hasLiked": feeds.hasLiked,
  "POST im/feed/comment/add": feeds.addComment,
  "POST im/feed/comment/delete": feeds.deleteComment,
  "GET im/feed/comment/all": feeds.commentAll,
  "GET im/feed/comment/count": feeds.commentCount,
  "GET im/room/search": empty,
  "POST im/room/apply/group": () => {
    throw new ApiError(400, "Ask a group member to invite you");
  },
};

/** Query parameters plus, for non-GET methods, the JSON body. HuLa also sends bodies on GET; they are ignored. */
async function readInput(request: Request, url: URL): Promise<Input> {
  const input: Input = Object.fromEntries(url.searchParams);
  if (request.method === "GET") return input;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_JSON_BYTES) throw new ApiError(413, "Request too large");
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, "Request too large");
  if (!text) return input;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, "Invalid JSON");
  }
  return typeof body === "object" && body !== null && !Array.isArray(body) ? { ...input, ...body } : input;
}

async function websocket(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected WebSocket", { status: 426 });
  let session;
  try {
    session = await auth.authenticate(env, url.searchParams.get("Token") ?? "");
  } catch (error) {
    if (error instanceof ApiError) return new Response(error.message, { status: 401 });
    throw error;
  }
  const headers = new Headers(request.headers);
  headers.set("x-uid", String(session.uid));
  headers.set("x-sid", String(session.sid));
  headers.set("x-client-id", session.clientId);
  return userStub(env, session.uid).fetch(new Request("https://user/ws", { headers }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return preflight(request);
    const started = Date.now();
    const response = await handle(request, env);
    logRequest(request, response, Date.now() - started);
    return withCors(request, response);
  },
} satisfies ExportedHandler<Env>;

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "");
  try {
    if (path === "") return ok({ name: "quantchat-api" });
    if (path === "api/ws/ws") return await websocket(request, env, url);
    if (path.startsWith("upload/") && request.method === "PUT") return await handleUpload(env, request, path.slice(7));
    if (path.startsWith("files/") && request.method === "GET") return await handleDownload(env, request, path.slice(6));

    // QuantID browser sign-in. Disabled unless QUANTID_ENABLED is "1". These are browser navigations, so they bypass the JSON envelope.
    if (path === "auth/quantid/start" && request.method === "GET") return await quantid.start(env);
    if (path === "auth/quantid/callback" && request.method === "GET") return await quantid.callback(env, request);

    const route = `${request.method} ${path}`;
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    const base = async (): Promise<Ctx> => ({ env, ip, origin: url.origin, input: await readInput(request, url) });

    if (Object.hasOwn(open, route)) return ok(await open[route](await base()));
    if (Object.hasOwn(admin, route)) {
      await auth.requireAdmin(env, ip, request.headers.get("x-admin-token") ?? "");
      return ok(await admin[route](await base()));
    }
    if (Object.hasOwn(agentRoutes, route)) {
      const context = await agent.authenticateAgent(await base(), request.headers.get("authorization") ?? "");
      return ok(await agentRoutes[route](context));
    }
    if (Object.hasOwn(authed, route)) {
      const session = await auth.authenticate(env, request.headers.get("token") ?? "");
      const result = await authed[route]({ ...(await base()), session });
      // A handler that builds its own response (the account export, for no-store) is passed through unchanged.
      return result instanceof Response ? result : ok(result);
    }
    return fail(404, "Not implemented");
  } catch (error) {
    if (error instanceof ApiError) return fail(error.code, error.message);
    console.error(JSON.stringify({ event: "exception", route: routeName(request), ...describeError(error) }));
    return fail(500, "Server error");
  }
}
