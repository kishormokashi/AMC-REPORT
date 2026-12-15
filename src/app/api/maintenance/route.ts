import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { AUTO_SOURCE, DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { amcPosition, dayOf, todayInIndia } from "@/lib/date-utils";
import { isAdminRequest, isCronRequest } from "@/lib/auth";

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

/** The last Friday of a month as YYYY-MM-DD. Month is 0-based. */
function lastFriday(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month + 1, 0));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - 5 + 7) % 7));
  return d.toISOString().slice(0, 10);
}

/** The same client, month and task always get the same id, so two runs at once cannot both add it. */
function taskId(key: string): string {
  const h = crypto.createHash("sha256").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Vercel Cron calls with GET. Cron only: a link must not be able to trigger this for a logged-in admin. */
export async function GET() {
  if (!(await isCronRequest())) {
    return NextResponse.json({ error: "Cron only" }, { status: 401 });
  }
  return POST();
}

export async function POST() {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const now = new Date();
    const today = todayInIndia(now);
    const [thisYear, thisMonth] = today.split("-").map(Number);

    const { data: allClients, error: cErr } = await supabase
      .from("clients")
      .select("id, amc_start_date, amc_end_date, status");
    if (cErr) throw cErr;
    const clients = (allClients || []).filter((c) => c.status !== "INACTIVE");

    // Deleted ones count as done, so they stay deleted.
    const done = new Map<string, string[]>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("tasks")
        .select("client_id, month_key, description")
        .in("source", [AUTO_SOURCE, DELETED_AUTO_SOURCE])
        .order("id")
        .range(from, from + 999);
      if (error) throw error;
      for (const t of data || []) {
        const key = `${t.client_id}|${t.month_key}`;
        done.set(key, [...(done.get(key) || []), t.description]);
      }
      if ((data || []).length < 1000) break;
    }

    const toInsert: {
      id: string;
      client_id: string;
      date: string;
      description: string;
      duration_mins: number;
      source: string;
      month_key: string;
    }[] = [];

    for (const client of clients) {
      const start = client.amc_start_date ? dayOf(client.amc_start_date) : null;
      // Without a start date, go back two months.
      let [year, month] = start ? start.split("-").map(Number) : [thisYear, thisMonth - 2];

      while (year * 12 + month <= thisYear * 12 + thisMonth) {
        const friday = lastFriday(year, month - 1);
        month += 1;
        // Only once the day has come, and only while the AMC runs.
        if (friday > today || amcPosition(friday, start, client.amc_end_date) !== "during") continue;

        const monthKey = friday.slice(0, 7);
        const logged = done.get(`${client.id}|${monthKey}`) || [];
        // Counting as well as comparing: a task whose text was edited is still that month's task.
        const missing = MAINTENANCE_TASKS.filter((m) => !logged.includes(m.description)).slice(
          0,
          Math.max(0, MAINTENANCE_TASKS.length - logged.length)
        );
        for (const task of missing) {
          toInsert.push({
            id: taskId(`${client.id}|${monthKey}|${task.description}`),
            client_id: client.id,
            date: `${friday}T00:00:00.000Z`,
            description: task.description,
            duration_mins: task.durationMins,
            source: AUTO_SOURCE,
            month_key: monthKey,
          });
        }
      }
    }

    for (let i = 0; i < toInsert.length; i += 200) {
      const { error } = await supabase
        .from("tasks")
        .upsert(toInsert.slice(i, i + 200), { onConflict: "id", ignoreDuplicates: true });
      if (error) throw error;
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
      clientCount: new Set(toInsert.map((t) => t.client_id)).size,
      message:
        toInsert.length > 0
          ? `Added ${toInsert.length} maintenance tasks for ${new Set(toInsert.map((t) => t.client_id)).size} clients.`
          : "Monthly maintenance is already up to date.",
    });
  } catch (error) {
    console.error("POST /api/maintenance error:", error);
    return NextResponse.json({ error: "Failed to run monthly maintenance" }, { status: 500 });
  }
}
