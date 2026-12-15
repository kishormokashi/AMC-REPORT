import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  adminPassword,
  isAdminRequest,
  sameText,
  SESSION_DAYS,
  signAdminToken,
} from "@/lib/auth";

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
    const expectedPassword = adminPassword();
    if (!expectedPassword) {
      return NextResponse.json(
        { error: "Admin login is not set up. Add ADMIN_PASSWORD to the server settings." },
        { status: 503 }
      );
    }

    if (!sameText(email, expectedEmail) || !sameText(password, expectedPassword)) {
      // Slows down password guessing.
      await new Promise((resolve) => setTimeout(resolve, 800));
      return NextResponse.json({ error: "Invalid admin credentials" }, { status: 401 });
    }

    const token = signAdminToken(email);
    if (!token) throw new Error("Could not create a session");
    const res = NextResponse.json({ isAdmin: true });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * SESSION_DAYS,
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
