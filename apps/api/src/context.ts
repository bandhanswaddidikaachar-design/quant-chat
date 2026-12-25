import { userStub, type Env } from "./env";
import { ApiError, type Input } from "./http";

export interface Session {
  uid: number;
  sid: number;
  clientId: string;
}

export interface Ctx {
  env: Env;
  input: Input;
  origin: string;
  ip: string;
}

export interface AuthedCtx extends Ctx {
  session: Session;
}

export async function limit(env: Env, uid: number, bucket: string, max: number, windowMs: number): Promise<void> {
  if (!(await userStub(env, uid).hit(bucket, max, windowMs))) throw new ApiError(429, "Too many requests, try again later");
}
