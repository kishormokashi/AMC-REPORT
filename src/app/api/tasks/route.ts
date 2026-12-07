import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const supabase = getSupabaseServer();
    const { searchParams } = new URL(req.url);
    const clientId = searchParams.get("clientId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const limitParam = Number.parseInt(searchParams.get("limit") || "", 10);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : clientId ? 500 : 50;

    let query = supabase
      .from("tasks")
      .select("id, client_id, date, description, duration_mins, source, clients(id, name)")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (clientId) query = query.eq("client_id", clientId);
    if (from) query = query.gte("date", new Date(from).toISOString());
    if (to) query = query.lte("date", new Date(`${to}T23:59:59.999Z`).toISOString());

    const { data, error } = await query;
    if (error) throw error;

    const tasks = (data || []).map((t) => ({
      id: t.id,
      clientId: t.client_id,
      date: t.date,
      description: t.description,
      durationMins: t.duration_mins,
      source: t.source,
      client: Array.isArray(t.clients) ? t.clients[0] : t.clients,
    }));

    return NextResponse.json({ tasks });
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

    const rows = validItems.map(
      (item: {
        clientId: string;
        date?: string;
        description: string;
        durationMins?: number;
        source?: string;
      }) => ({
        client_id: item.clientId,
        date: item.date ? new Date(item.date).toISOString() : new Date().toISOString(),
        description: String(item.description).trim(),
        duration_mins: Number(item.durationMins) > 0 ? Number(item.durationMins) : 45,
        source: item.source || "SMART_PASTE",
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
