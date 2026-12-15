import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";
import { AUTO_SOURCE, DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { validDay } from "@/lib/date-utils";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const { id } = await context.params;
    const body = await req.json();

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (!description) return NextResponse.json({ error: "Enter a description" }, { status: 400 });
      updates.description = description;
    }
    if (body.durationMins !== undefined) {
      const mins = Math.round(Number(body.durationMins));
      if (!(mins > 0)) return NextResponse.json({ error: "Enter the minutes" }, { status: 400 });
      updates.duration_mins = mins;
    }
    if (body.clientId) {
      updates.client_id = String(body.clientId);
    }
    if (body.date !== undefined) {
      const day = validDay(body.date);
      if (!day) return NextResponse.json({ error: "Enter a valid date" }, { status: 400 });
      updates.date = `${day}T00:00:00.000Z`;
    }

    const { data, error } = await supabase
      .from("tasks")
      .update(updates)
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    return NextResponse.json({ task: data });
  } catch (error) {
    console.error("PATCH /api/tasks/[id] error:", error);
    return NextResponse.json({ error: "Failed to update task" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const { id } = await context.params;
    // Maintenance tasks are hidden, not removed, or the monthly job would add them again.
    const { error: hideError } = await supabase
      .from("tasks")
      .update({ source: DELETED_AUTO_SOURCE, duration_mins: 0, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("source", AUTO_SOURCE);
    if (hideError) throw hideError;
    const { error } = await supabase.from("tasks").delete().eq("id", id).neq("source", DELETED_AUTO_SOURCE);
    if (error) throw error;
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("DELETE /api/tasks/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete task" }, { status: 500 });
  }
}
