import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { todayInIndia, validDay } from "@/lib/date-utils";

const PAGE = 1000;
const DAY = 86_400_000;

/**
 * Work logged in the `days` days up to `to` (the viewer's own date), plus the total of the
 * same number of days before that for comparison.
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const days = Math.min(366, Math.max(1, Number.parseInt(searchParams.get("days") || "7", 10) || 7));
    const to = validDay(searchParams.get("to")) ?? todayInIndia();

    const toMs = Date.parse(`${to}T00:00:00Z`);
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const from = iso(toMs - (days - 1) * DAY);
    const previousFrom = iso(toMs - (2 * days - 1) * DAY);

    const byDay = new Map<string, { mins: number; count: number }>();
    const byClient = new Map<string, { mins: number; count: number }>();
    const total = { mins: 0, count: 0 };
    const previous = { mins: 0, count: 0 };

    const supabase = getSupabaseServer();
    for (let start = 0; ; start += PAGE) {
      const { data, error } = await supabase
        .from("tasks")
        .select("client_id, date, duration_mins")
        .neq("source", DELETED_AUTO_SOURCE)
        .gte("date", `${previousFrom}T00:00:00.000Z`)
        .lte("date", `${to}T23:59:59.999Z`)
        .order("id")
        .range(start, start + PAGE - 1);
      if (error) throw error;

      for (const t of data || []) {
        const day = String(t.date).slice(0, 10);
        const mins = t.duration_mins || 0;
        const add = (bucket: { mins: number; count: number }) => {
          bucket.mins += mins;
          bucket.count += 1;
        };
        if (day < from) {
          add(previous);
          continue;
        }
        add(total);
        for (const [map, key] of [[byDay, day], [byClient, t.client_id]] as const) {
          const bucket = map.get(key) || { mins: 0, count: 0 };
          add(bucket);
          map.set(key, bucket);
        }
      }
      if ((data || []).length < PAGE) break;
    }

    return NextResponse.json({
      from,
      to,
      total,
      previous,
      days: Array.from({ length: days }, (_, i) => {
        const date = iso(toMs - (days - 1 - i) * DAY);
        return { date, ...(byDay.get(date) || { mins: 0, count: 0 }) };
      }),
      clients: [...byClient]
        .map(([id, bucket]) => ({ id, ...bucket }))
        .sort((a, b) => b.mins - a.mins),
    });
  } catch (error) {
    console.error("GET /api/activity error:", error);
    return NextResponse.json({ error: "Failed to load activity" }, { status: 500 });
  }
}
