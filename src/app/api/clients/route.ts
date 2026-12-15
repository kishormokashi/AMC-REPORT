import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";
import { DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { amcPosition, todayInIndia } from "@/lib/date-utils";

export async function GET() {
  try {
    const supabase = getSupabaseServer();
    const { data: clients, error: cErr } = await supabase
      .from("clients")
      .select("*")
      .order("name", { ascending: true });

    if (cErr) throw cErr;

    const tasks: { client_id: string; date: string; duration_mins: number }[] = [];
    let from = 0;
    while (true) {
      const { data: batch, error: tErr } = await supabase
        .from("tasks")
        .select("client_id, date, duration_mins")
        .neq("source", DELETED_AUTO_SOURCE)
        .order("id")
        .range(from, from + 999);
      if (tErr) throw tErr;
      if (!batch || batch.length === 0) break;
      tasks.push(...batch);
      if (batch.length < 1000) break;
      from += 1000;
    }

    const periods = new Map<string, { start: string | null; end: string | null }>();
    for (const c of clients || []) periods.set(c.id, { start: c.amc_start_date, end: c.amc_end_date });

    const minsByClient = new Map<string, { mins: number; afterEndMins: number; count: number }>();
    for (const t of tasks) {
      const period = periods.get(t.client_id);
      const position = amcPosition(t.date, period?.start ?? null, period?.end ?? null);
      const stats = minsByClient.get(t.client_id) || { mins: 0, afterEndMins: 0, count: 0 };
      if (position === "during") stats.mins += t.duration_mins || 0;
      if (position === "after") stats.afterEndMins += t.duration_mins || 0;
      stats.count += 1;
      minsByClient.set(t.client_id, stats);
    }

    const isAdmin = await isAdminRequest();
    const today = todayInIndia();
    const enriched = (clients || []).map((c) => {
      const stats = minsByClient.get(c.id) || { mins: 0, afterEndMins: 0, count: 0 };
      const usedHours = Number((stats.mins / 60).toFixed(2));
      const totalHours = Number(c.total_hours || 0);
      const remainingHours = Number((totalHours - usedHours).toFixed(2));

      // INACTIVE is set by the sync for clients that are no longer in the Google Sheet.
      let computedStatus = c.status === "INACTIVE" ? "REMOVED" : "ACTIVE";
      if (computedStatus === "ACTIVE" && amcPosition(today, null, c.amc_end_date) === "after") {
        computedStatus = "EXPIRED";
      }

      return {
        id: c.id,
        name: c.name,
        amcStartDate: c.amc_start_date,
        amcEndDate: c.amc_end_date,
        totalHours,
        usedMinutes: stats.mins,
        usedHours,
        remainingHours,
        afterEndHours: Number((stats.afterEndMins / 60).toFixed(2)),
        status: computedStatus,
        // Contact details and internal notes are not for read-only visitors.
        contactEmail: isAdmin ? c.contact_email : null,
        notes: isAdmin ? c.notes : null,
        taskCount: stats.count,
      };
    });

    return NextResponse.json({ clients: enriched });
  } catch (error) {
    console.error("GET /api/clients error:", error);
    return NextResponse.json({ error: "Failed to load clients" }, { status: 500 });
  }
}

