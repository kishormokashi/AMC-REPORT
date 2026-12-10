import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

export async function GET() {
  try {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("app_settings")
      .select("daily_notes_draft")
      .eq("id", "default")
      .maybeSingle();

    if (error) throw error;
    return NextResponse.json({ dailyNotesDraft: data?.daily_notes_draft || "" });
  } catch (error) {
    console.error("GET /api/notes-sync error:", error);
    return NextResponse.json({ dailyNotesDraft: "" });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const body = await req.json();
    const rawNote = String(body.rawNote || "");
    const items = Array.isArray(body.tasks) ? body.tasks : [];

    // 1. Save persistent draft note
    await supabase.from("app_settings").upsert(
      {
        id: "default",
        daily_notes_draft: rawNote,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    const validItems = items.filter(
      (item: { clientId?: string; description?: string }) =>
        item.clientId && String(item.description || "").trim()
    );

    if (validItems.length === 0) {
      return NextResponse.json({ addedCount: 0, updatedCount: 0, message: "Draft saved." });
    }

    // 2. Fetch ALL existing tasks (paginated) to deduplicate (Smart Diff)
    const existingMap = new Map<string, { id: string; duration_mins: number }>();
    let from = 0;
    while (true) {
      const { data: batch, error: eErr } = await supabase
        .from("tasks")
        .select("id, client_id, date, description, duration_mins")
        .range(from, from + 999);
      if (eErr) throw eErr;
      if (!batch || batch.length === 0) break;
      for (const t of batch) {
        const d = String(t.date || "").slice(0, 10);
        const key = `${t.client_id}|${d}|${String(t.description || "").trim().toLowerCase()}`;
        existingMap.set(key, { id: t.id, duration_mins: t.duration_mins });
      }
      if (batch.length < 1000) break;
      from += 1000;
    }

    const toInsert: {
      client_id: string;
      date: string;
      description: string;
      duration_mins: number;
      source: string;
    }[] = [];

    let updatedCount = 0;
    let skippedCount = 0;

    for (const item of validItems) {
      const dateStr = item.date ? String(item.date).slice(0, 10) : new Date().toISOString().slice(0, 10);
      const desc = String(item.description).trim();
      const mins = Number(item.durationMins) > 0 ? Number(item.durationMins) : 45;
      const key = `${item.clientId}|${dateStr}|${desc.toLowerCase()}`;

      const found = existingMap.get(key);
      if (!found) {
        toInsert.push({
          client_id: item.clientId,
          date: new Date(dateStr).toISOString(),
          description: desc,
          duration_mins: mins,
          source: "SMART_PASTE",
        });
        existingMap.set(key, { id: "pending", duration_mins: mins });
      } else if (found.id !== "pending" && found.duration_mins !== mins) {
        await supabase
          .from("tasks")
          .update({ duration_mins: mins, updated_at: new Date().toISOString() })
          .eq("id", found.id);
        updatedCount++;
      } else {
        skippedCount++;
      }
    }

    if (toInsert.length > 0) {
      const { error: iErr } = await supabase.from("tasks").insert(toInsert);
      if (iErr) throw iErr;
    }

    return NextResponse.json({
      addedCount: toInsert.length,
      updatedCount,
      skippedCount,
      message: `Saved! ${toInsert.length} new task(s) added, ${updatedCount} updated, ${skippedCount} duplicate(s) skipped.`,
    });
  } catch (error) {
    console.error("POST /api/notes-sync error:", error);
    return NextResponse.json({ error: "Failed to sync notes" }, { status: 500 });
  }
}
