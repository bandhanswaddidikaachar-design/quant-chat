/** HuLa envelope and input validation. */

export class ApiError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export const bad = (msg: string): never => {
  throw new ApiError(400, msg);
};

// HuLa reads `code` from the body (406 = refresh the token, 401 = log in again), so HTTP status stays 200.
export const ok = (data: unknown = null): Response => Response.json({ success: true, code: 200, msg: "ok", data });
export const fail = (code: number, msg: string): Response => Response.json({ success: false, code, msg, data: null });

export type Input = Record<string, unknown>;

/** Accepts the numeric-string ids HuLa sends, and plain numbers. */
export function id(value: unknown, field: string): number {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) bad(`Invalid ${field}`);
  return n;
}

export function idList(value: unknown, field: string, max: number): number[] {
  if (!Array.isArray(value) || value.length > max) bad(`Invalid ${field}`);
  return [...new Set((value as unknown[]).map((v) => id(v, field)))];
}

export function str(value: unknown, field: string, max: number, min = 0): string {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") return bad(`Invalid ${field}`);
  if (value.length > max || value.trim().length < min) bad(`Invalid ${field}`);
  return value;
}

export const bool = (value: unknown): boolean => value === true || value === "true" || value === 1;
