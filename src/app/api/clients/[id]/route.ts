import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

/**
 * Updates the details that live only in this app. Name, hours and AMC dates come from the
 * Google Sheet and would be overwritten by the next sync, so they are not editable here.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const { id } = await params;
    const body = await req.json();
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (body.contactEmail !== undefined) {
      const email = String(body.contactEmail || "").trim();
      if (email && !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) {
        return NextResponse.json({ error: "Enter one valid email address" }, { status: 400 });
      }
      updates.contact_email = email || null;
    }
    if (body.notes !== undefined) {
      updates.notes = String(body.notes || "").trim().slice(0, 5000) || null;
    }

    const { data, error } = await getSupabaseServer()
      .from("clients")
      .update(updates)
      .eq("id", id)
      .select("id, contact_email, notes")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "Client not found" }, { status: 404 });

    return NextResponse.json({ contactEmail: data.contact_email, notes: data.notes });
  } catch (error) {
    console.error("PATCH /api/clients/[id] error:", error);
    return NextResponse.json({ error: "Failed to save client" }, { status: 500 });
  }
}
