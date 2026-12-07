import { NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, isAdminRequest, signAdminToken } from "@/lib/auth";

export async function GET() {
  const isAdmin = await isAdminRequest();
  return NextResponse.json({ isAdmin });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    const expectedEmail = (process.env.ADMIN_EMAIL || process.env.GMAIL_USER || "amc@ikf.co.in")
      .trim()
      .toLowerCase();
    const expectedPassword = process.env.ADMIN_PASSWORD || "admin123";

    if (email !== expectedEmail || password !== expectedPassword) {
      return NextResponse.json({ error: "Invalid admin credentials" }, { status: 401 });
    }

    const token = signAdminToken(email);
    const res = NextResponse.json({ isAdmin: true });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ isAdmin: false });
  res.cookies.delete(ADMIN_COOKIE_NAME);
  return res;
}
