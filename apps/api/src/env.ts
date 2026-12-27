import type { GuardDO } from "./do/guard";
import type { RoomDO } from "./do/room";
import type { UserDO } from "./do/user";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      MEDIA: R2Bucket;
      USERS: DurableObjectNamespace<UserDO>;
      ROOMS: DurableObjectNamespace<RoomDO>;
      GUARD: DurableObjectNamespace<GuardDO>;
      TOKEN_SECRET: string;
      ADMIN_TOKEN: string;
      // QuantID sign-in. Off unless QUANTID_ENABLED is exactly "1". Issuer, client id and redirect URI are fail-closed HTTPS config.
      QUANTID_ENABLED?: string;
      QUANTID_ISSUER?: string;
      QUANTID_CLIENT_ID?: string;
      QUANTID_REDIRECT_URI?: string;
    }
  }
}

export type Env = Cloudflare.Env;

export const userStub = (env: Env, uid: number) => env.USERS.get(env.USERS.idFromName(String(uid)));
export const roomStub = (env: Env, roomId: number) => env.ROOMS.get(env.ROOMS.idFromName(String(roomId)));
export const guardStub = (env: Env, key: string) => env.GUARD.get(env.GUARD.idFromName(key));
