import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

const DEFAULT_WINDOW_DAYS = 5;

/** Recipients are only sent to admins. */
export async function GET() {
  try {
    if (!(await isAdminRequest())) return NextResponse.json({});
    const { data, error } = await getSupabaseServer()
      .from("app_settings")
      .select("alert_email, alert_window_days")
      .eq("id", "default")
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json({
      alertEmail: data?.alert_email || "",
      alertDays: data?.alert_window_days ?? DEFAULT_WINDOW_DAYS,
    });
  } catch (error) {
    console.error("GET /api/alerts/config error:", error);
    return NextResponse.json({ error: "Failed to load alert settings" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const body = await req.json();
    const emails = String(body.alertEmail || "")
      .split(/[,;]/)
      .map((email) => email.trim())
      .filter(Boolean);
    const invalid = emails.find((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    if (invalid) {
      return NextResponse.json({ error: `"${invalid}" is not a valid email address` }, { status: 400 });
    }
    const alertDays = Number(body.alertDays);
    if (!Number.isInteger(alertDays) || alertDays < 0 || alertDays > 60) {
      return NextResponse.json({ error: "Days before the AMC ends must be between 0 and 60" }, { status: 400 });
    }

    const { error } = await getSupabaseServer()
      .from("app_settings")
      .upsert(
        {
          id: "default",
          alert_email: emails.join(", "),
          alert_window_days: alertDays,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    if (error) throw error;
    return NextResponse.json({ alertEmail: emails.join(", "), alertDays, message: "Alert settings saved." });
  } catch (error) {
    console.error("POST /api/alerts/config error:", error);
    return NextResponse.json({ error: "Failed to save alert settings" }, { status: 500 });
  }
}
