import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { getMonthKey } from "@/lib/date-utils";
import { isAdminRequest } from "@/lib/auth";

const MAINTENANCE_TASKS = [
  {
    description: "Wordpress Core File upgrade to latest version",
    durationMins: 45,
  },
  {
    description: "Plugins upgraded to latest version and checked the compatibility issues",
    durationMins: 45,
  },
];

function getLastFridayOfMonth(refDate: Date): Date {
  const year = refDate.getFullYear();
  const month = refDate.getMonth();
  const lastDay = new Date(year, month + 1, 0);
  const diff = (lastDay.getDay() - 5 + 7) % 7;
  lastDay.setDate(lastDay.getDate() - diff);
  lastDay.setHours(12, 0, 0, 0);
  return lastDay;
}

export async function POST() {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const now = new Date();

    const { data: allClients, error: cErr } = await supabase
      .from("clients")
      .select("id, amc_start_date, amc_end_date");

    if (cErr) throw cErr;

    const validClients = allClients || [];

    const { data: existingMaint, error: eErr } = await supabase
      .from("tasks")
      .select("client_id, month_key, description")
      .eq("source", "AUTO_MAINTENANCE");

    if (eErr) throw eErr;

    const existingSet = new Set<string>();
    for (const t of existingMaint || []) {
      existingSet.add(`${t.client_id}|${t.month_key}|${t.description}`);
    }

    const toInsert: {
      client_id: string;
      date: string;
      description: string;
      duration_mins: number;
      source: string;
      month_key: string;
    }[] = [];

    for (const client of validClients) {
      const startDate = client.amc_start_date
        ? new Date(client.amc_start_date)
        : new Date(now.getFullYear(), now.getMonth() - 2, 1);

      const endDate = client.amc_end_date ? new Date(client.amc_end_date) : now;

      let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);

      while (cursor <= currentMonthStart) {
        const lastFriday = getLastFridayOfMonth(cursor);

        // Only add if the last Friday has ALREADY arrived/passed and is within the client's AMC period
        if (lastFriday <= now && lastFriday >= startDate && lastFriday <= endDate) {
          const monthKey = getMonthKey(lastFriday);
          for (const mTask of MAINTENANCE_TASKS) {
            const key = `${client.id}|${monthKey}|${mTask.description}`;
            if (!existingSet.has(key)) {
              toInsert.push({
                client_id: client.id,
                date: lastFriday.toISOString(),
                description: mTask.description,
                duration_mins: mTask.durationMins,
                source: "AUTO_MAINTENANCE",
                month_key: monthKey,
              });
              existingSet.add(key);
            }
          }
        }

        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
    }

    for (let i = 0; i < toInsert.length; i += 200) {
      const { error: iErr } = await supabase.from("tasks").insert(toInsert.slice(i, i + 200));
      if (iErr) throw iErr;
    }

    await supabase.from("app_settings").upsert(
      {
        id: "default",
        last_maintenance_at: now.toISOString(),
        updated_at: now.toISOString(),
      },
      { onConflict: "id" }
    );

    return NextResponse.json({
      addedCount: toInsert.length,
      clientCount: validClients.length,
      message:
        toInsert.length > 0
          ? `Added ${toInsert.length} past-due maintenance tasks across ${validClients.length} active clients.`
          : "All past-due monthly maintenance tasks are already up to date.",
    });
  } catch (error) {
    console.error("POST /api/maintenance error:", error);
    return NextResponse.json({ error: "Failed to run monthly maintenance" }, { status: 500 });
  }
}
