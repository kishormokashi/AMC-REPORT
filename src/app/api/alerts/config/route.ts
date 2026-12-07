import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

export async function GET() {
  try {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("app_settings")
      .select("alert_email")
      .eq("id", "default")
      .maybeSingle();

    if (error) throw error;
    return NextResponse.json({ alertEmail: data?.alert_email || "" });
  } catch (error) {
    console.error("GET /api/alerts/config error:", error);
    return NextResponse.json({ alertEmail: "" });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const body = await req.json();
    const alertEmail = String(body.alertEmail || "").trim();

    const { error } = await supabase.from("app_settings").upsert(
      {
        id: "default",
        alert_email: alertEmail,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (error) throw error;
    return NextResponse.json({ alertEmail, message: "Alert recipients saved!" });
  } catch (error) {
    console.error("POST /api/alerts/config error:", error);
    return NextResponse.json({ error: "Failed to save alert recipients" }, { status: 500 });
  }
}
