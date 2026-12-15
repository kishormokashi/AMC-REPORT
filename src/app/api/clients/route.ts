import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";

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
        .range(from, from + 999);
      if (tErr) throw tErr;
      if (!batch || batch.length === 0) break;
      tasks.push(...batch);
      if (batch.length < 1000) break;
      from += 1000;
    }

    const clientMap = new Map<string, { start: Date | null; end: Date | null }>();
    for (const c of clients || []) {
      clientMap.set(c.id, {
        start: c.amc_start_date ? new Date(c.amc_start_date) : null,
        end: c.amc_end_date ? new Date(c.amc_end_date) : null,
      });
    }

    const minsByClient = new Map<string, { mins: number; count: number }>();
    for (const t of tasks || []) {
      const range = clientMap.get(t.client_id);
      const tDate = t.date ? new Date(t.date) : null;
      const inPeriod =
        !range ||
        !tDate ||
        ((!range.start || tDate >= range.start) && (!range.end || tDate <= range.end));

      const prev = minsByClient.get(t.client_id) || { mins: 0, count: 0 };
      minsByClient.set(t.client_id, {
        mins: prev.mins + (inPeriod ? t.duration_mins || 0 : 0),
        count: prev.count + 1,
      });
    }

    const now = new Date();
    const enriched = (clients || []).map((c) => {
      const stats = minsByClient.get(c.id) || { mins: 0, count: 0 };
      const usedHours = Number((stats.mins / 60).toFixed(2));
      const totalHours = Number(c.total_hours || 0);
      const remainingHours = Number((totalHours - usedHours).toFixed(2));

      let computedStatus = c.status || "ACTIVE";
      if (c.amc_end_date && new Date(c.amc_end_date) < now) {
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
        status: computedStatus,
        contactEmail: c.contact_email,
        taskCount: stats.count,
      };
    });

    return NextResponse.json({ clients: enriched });
  } catch (error) {
    console.error("GET /api/clients error:", error);
    return NextResponse.json({ error: "Failed to load clients" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const supabase = getSupabaseServer();
    const body = await req.json();
    const name = String(body.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "Client name is required" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("clients")
      .upsert(
        {
          name,
          total_hours: Number(body.totalHours || 0),
          amc_start_date: body.amcStartDate ? new Date(body.amcStartDate).toISOString() : null,
          amc_end_date: body.amcEndDate ? new Date(body.amcEndDate).toISOString() : null,
          contact_email: body.contactEmail ? String(body.contactEmail).trim() : null,
          status: body.status || "ACTIVE",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "name" }
      )
      .select()
      .single();

    if (error) throw error;
    return NextResponse.json({ client: data });
  } catch (error) {
    console.error("POST /api/clients error:", error);
    return NextResponse.json({ error: "Failed to save client" }, { status: 500 });
  }
}
