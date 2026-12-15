import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";
import { AUTO_SOURCE, DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { todayInIndia, validDay } from "@/lib/date-utils";

const PAGE = 1000;
const MAX_BULK = 200;

/** Quotes a "contains" pattern for PostgREST, with the user's %, _ and \ taken literally. */
function containsPattern(q: string): string {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return `"${like.replace(/[\\"]/g, "\\$&")}"`;
}

/**
 * Filters: clientId, from, to (YYYY-MM-DD), source, q (task text or client name).
 * Paging: limit, offset. With summary=1 the reply also has the count and minutes of every match.
 */
export async function GET(req: Request) {
  try {
    const supabase = getSupabaseServer();
    const { searchParams } = new URL(req.url);
    const clientId = searchParams.get("clientId");
    const from = validDay(searchParams.get("from"));
    const to = validDay(searchParams.get("to"));
    const source = searchParams.get("source");
    const q = (searchParams.get("q") || "").trim().slice(0, 200);
    const limitParam = Number.parseInt(searchParams.get("limit") || "", 10);
    const limit = limitParam > 0 ? Math.min(limitParam, PAGE) : clientId ? PAGE : 50;
    const offset = Math.max(0, Number.parseInt(searchParams.get("offset") || "", 10) || 0);

    let textFilter = "";
    if (q) {
      const pattern = containsPattern(q);
      const { data: named, error } = await supabase
        .from("clients")
        .select("id")
        .ilike("name", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
      if (error) throw error;
      textFilter = `description.ilike.${pattern}`;
      if (named?.length) textFilter += `,client_id.in.(${named.map((c) => c.id).join(",")})`;
    }

    const select = (columns: string) => {
      let query = supabase.from("tasks").select(columns).neq("source", DELETED_AUTO_SOURCE);
      if (clientId) query = query.eq("client_id", clientId);
      if (source) query = query.eq("source", source);
      if (from) query = query.gte("date", `${from}T00:00:00.000Z`);
      if (to) query = query.lte("date", `${to}T23:59:59.999Z`);
      if (textFilter) query = query.or(textFilter);
      return query;
    };

    const { data, error } = await select("id, client_id, date, description, duration_mins, source, clients(id, name)")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + limit - 1);
    if (error) throw error;

    type Row = {
      id: string;
      client_id: string;
      date: string;
      description: string;
      duration_mins: number;
      source: string;
      clients: { id: string; name: string } | { id: string; name: string }[];
    };
    const tasks = ((data || []) as unknown as Row[]).map((t) => ({
      id: t.id,
      clientId: t.client_id,
      date: t.date,
      description: t.description,
      durationMins: t.duration_mins,
      source: t.source,
      client: Array.isArray(t.clients) ? t.clients[0] : t.clients,
    }));

    if (searchParams.get("summary") !== "1") return NextResponse.json({ tasks });

    let count = 0;
    let mins = 0;
    for (let start = 0; ; start += PAGE) {
      const { data: batch, error: sErr } = await select("duration_mins").order("id").range(start, start + PAGE - 1);
      if (sErr) throw sErr;
      const rows = (batch || []) as unknown as { duration_mins: number }[];
      count += rows.length;
      mins += rows.reduce((s, r) => s + (r.duration_mins || 0), 0);
      if (rows.length < PAGE) break;
    }
    return NextResponse.json({ tasks, total: { count, mins } });
  } catch (error) {
    console.error("GET /api/tasks error:", error);
    return NextResponse.json({ error: "Failed to load tasks" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const body = await req.json();
    const items = Array.isArray(body.tasks) ? body.tasks : [body];

    const validItems = items.filter(
      (item: { clientId?: string; description?: string }) =>
        item.clientId && String(item.description || "").trim()
    );

    if (validItems.length === 0) {
      return NextResponse.json(
        { error: "No valid tasks provided (clientId and description required)" },
        { status: 400 }
      );
    }

    if (validItems.some((item: { date?: string }) => item.date && !validDay(item.date))) {
      return NextResponse.json({ error: "Enter a valid date" }, { status: 400 });
    }

    const rows = validItems.map(
      (item: {
        clientId: string;
        date?: string;
        description: string;
        durationMins?: number;
        source?: string;
      }) => ({
        client_id: item.clientId,
        date: `${validDay(item.date) ?? todayInIndia()}T00:00:00.000Z`,
        description: String(item.description).trim(),
        duration_mins: Math.round(Number(item.durationMins)) > 0 ? Math.round(Number(item.durationMins)) : 45,
        source: item.source === "MANUAL" ? "MANUAL" : "SMART_PASTE",
      })
    );

    const { data, error } = await supabase.from("tasks").insert(rows).select();
    if (error) throw error;

    return NextResponse.json({ count: (data || []).length, tasks: data });
  } catch (error) {
    console.error("POST /api/tasks error:", error);
    return NextResponse.json({ error: "Failed to save tasks" }, { status: 500 });
  }
}

function readIds(body: { ids?: unknown }): string[] | null {
  if (!Array.isArray(body.ids)) return null;
  const ids = [...new Set(body.ids.filter((id): id is string => typeof id === "string" && id !== ""))];
  return ids.length > 0 && ids.length <= MAX_BULK ? ids : null;
}

const badIds = () =>
  NextResponse.json({ error: `Select between 1 and ${MAX_BULK} tasks` }, { status: 400 });

/**
 * Moves several tasks to another client: { ids, clientId }.
 * Auto-maintenance rows stay put; the monthly job would only add them again.
 */
export async function PATCH(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const body = await req.json();
    const ids = readIds(body);
    const clientId = String(body.clientId || "");
    if (!ids) return badIds();
    if (!clientId) return NextResponse.json({ error: "Choose a client" }, { status: 400 });

    const { data, error } = await getSupabaseServer()
      .from("tasks")
      .update({ client_id: clientId, updated_at: new Date().toISOString() })
      .in("id", ids)
      .neq("source", AUTO_SOURCE)
      .select("id");
    if (error) throw error;
    return NextResponse.json({ count: (data || []).length });
  } catch (error) {
    console.error("PATCH /api/tasks error:", error);
    return NextResponse.json({ error: "Failed to move tasks" }, { status: 500 });
  }
}

/** Deletes several tasks: { ids }. */
export async function DELETE(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const ids = readIds(await req.json());
    if (!ids) return badIds();

    const { data, error } = await getSupabaseServer()
      .from("tasks")
      .delete()
      .in("id", ids)
      .neq("source", AUTO_SOURCE)
      .select("id");
    if (error) throw error;
    return NextResponse.json({ count: (data || []).length });
  } catch (error) {
    console.error("DELETE /api/tasks error:", error);
    return NextResponse.json({ error: "Failed to delete tasks" }, { status: 500 });
  }
}
