import crypto from "node:crypto";
import { cookies, headers } from "next/headers";

export const ADMIN_COOKIE_NAME = "amc_admin_session";

/** A login lasts this long, in the cookie and on the server. */
export const SESSION_DAYS = 7;

/** Null until ADMIN_PASSWORD is set: there is no built-in password, so nobody can log in before that. */
export function adminPassword(): string | null {
  return process.env.ADMIN_PASSWORD?.trim() || null;
}

function sign(payload: string): string | null {
  const password = adminPassword();
  if (!password) return null;
  // The password is part of the key, so changing it logs everyone out.
  return crypto
    .createHmac("sha256", `${process.env.AUTH_SECRET || ""}|${password}`)
    .update(payload)
    .digest("hex");
}

/** Compares without giving away, through timing, how much of the value was right. */
export function sameText(a: string, b: string): boolean {
  const digest = (text: string) => crypto.createHash("sha256").update(text).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

export function signAdminToken(email: string): string | null {
  const payload = `${email}|${Date.now()}`;
  const sig = sign(payload);
  return sig && `${payload}|${sig}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  const parts = token?.split("|") ?? [];
  if (parts.length !== 3) return false;
  const [email, ts, sig] = parts;
  const expected = sign(`${email}|${ts}`);
  if (!expected || !sameText(sig, expected)) return false;
  const age = Date.now() - Number(ts);
  return age >= 0 && age < SESSION_DAYS * 86_400_000;
}

/** Vercel Cron sends this header when CRON_SECRET is set in the project. */
export async function isCronRequest(): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && (await headers()).get("authorization") === `Bearer ${secret}`;
}

export async function isAdminRequest(): Promise<boolean> {
  if (await isCronRequest()) return true;
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminToken(token);
}
