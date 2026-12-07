import crypto from "node:crypto";
import { cookies, headers } from "next/headers";

export const ADMIN_COOKIE_NAME = "amc_admin_session";

function getSecret(): string {
  return process.env.AUTH_SECRET || process.env.GMAIL_APP_PASSWORD || "amc-vista-secret-key";
}

export function signAdminToken(email: string): string {
  const payload = `${email}|${Date.now()}`;
  const sig = crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
  return `${payload}|${sig}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split("|");
  if (parts.length !== 3) return false;
  const [email, ts, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(`${email}|${ts}`)
    .digest("hex");
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export async function isAdminRequest(): Promise<boolean> {
  const hdrs = await headers();
  const authHeader = hdrs.get("authorization");
  if (
    process.env.CRON_SECRET &&
    authHeader === `Bearer ${process.env.CRON_SECRET}`
  ) {
    return true;
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminToken(token);
}
