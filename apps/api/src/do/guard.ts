import { DurableObject } from "cloudflare:workers";
import { hashPassword, verifyPassword } from "../crypto";
import type { Env } from "../env";
import { createLimiter } from "./limiter";

/** Unauthenticated rate limits and password hashing. Keyed by email or IP. */
export class GuardDO extends DurableObject<Env> {
  private limiter: ReturnType<typeof createLimiter>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.limiter = createLimiter(ctx.storage.sql);
  }

  hit(bucket: string, limit: number, windowMs: number): boolean {
    return this.limiter(bucket, limit, windowMs);
  }

  hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  /** A null `stored` still costs one derivation, so unknown accounts are not faster to reject. */
  async verify(password: string, stored: string | null): Promise<boolean> {
    if (stored) return verifyPassword(password, stored);
    await hashPassword(password);
    return false;
  }
}
