import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";
import { AUTO_SOURCE, DELETED_AUTO_SOURCE } from "@/lib/app-types";
import { dayOf, validDay } from "@/lib/date-utils";

const PAGE = 1000;

interface Values {
  clientId: string;
  date: string;
  description: string;
  mins: number;
}

interface StoredTask {
  id: string;
  client_id: string;
  date: string;
  description: string;
  duration_mins: number;
  source: string;
  month_key: string | null;
  created_at: string;
  updated_at: string;
}

const hash = (text: string) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Letters and digits only, so spacing and punctuation do not make a task look new. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || text.trim();

const valueKey = (clientId: string, date: string, description: string) =>
  `${clientId}|${date}|${plain(description)}`;

/**
 * Kept in month_key of pasted tasks (maintenance tasks use that column for the month): which line
 * of the notes the task came from, and what that line said when it was last saved. Pasting the
 * same notes again then changes only what was changed in the notes, not what was edited in the app.
 */
const PREFIX = "note";
const makeMark = (line: string, v: Values) =>
  [PREFIX, hash(line), v.clientId, v.date, v.mins, hash(plain(v.description))].join("|");

function readMark(mark: string | null) {
  const parts = mark?.split("|") ?? [];
  if (parts.length !== 6 || parts[0] !== PREFIX) return null;
  return { line: parts[1], clientId: parts[2], date: parts[3], mins: Number(parts[4]), text: parts[5] };
}

/** Older versions kept only the first line of a bullet and dropped any time from the text. */
const oldStyle = (text: string) =>
  plain(text.split("\n")[0].replace(/\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b/gi, ""));

export async function GET() {
  try {
    if (!(await isAdminRequest())) return NextResponse.json({ dailyNotesDraft: "" });
    const { data, error } = await getSupabaseServer()
      .from("app_settings")
      .select("daily_notes_draft")
      .eq("id", "default")
      .maybeSingle();
    // The column is optional: without it the draft lives in the browser only.
    if (error) return NextResponse.json({ dailyNotesDraft: "" });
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
    const now = new Date().toISOString();

    const items: (Values & { line: string })[] = [];
    for (const raw of Array.isArray(body.tasks) ? body.tasks : []) {
      const clientId = String(raw?.clientId || "");
      const description = String(raw?.description || "").trim();
      const date = validDay(raw?.date);
      const mins = Math.round(Number(raw?.durationMins));
      if (!clientId || !description || !date || !(mins > 0)) {
        return NextResponse.json(
          { error: "Every task needs a client, a valid date, a description and minutes. Nothing was saved." },
          { status: 400 }
        );
      }
      const line = String(raw.line || "") || valueKey(clientId, date, description);
      items.push({ clientId, date, description, mins, line });
    }
    if (items.length === 0) return NextResponse.json({ error: "No tasks to save." }, { status: 400 });

    const byLine = new Map<string, StoredTask>();
    const byValue = new Map<string, StoredTask>();
    const byOldText = new Map<string, StoredTask>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, client_id, date, description, duration_mins, source, month_key, created_at, updated_at")
        .neq("source", AUTO_SOURCE)
        .neq("source", DELETED_AUTO_SOURCE)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      for (const t of (data || []) as StoredTask[]) {
        const mark = readMark(t.month_key);
        if (mark) byLine.set(mark.line, t);
        byValue.set(valueKey(t.client_id, dayOf(t.date), t.description), t);
        if (!mark && !t.description.includes("\n")) {
          byOldText.set(`${t.client_id}|${dayOf(t.date)}|${oldStyle(t.description)}`, t);
        }
      }
      if ((data || []).length < PAGE) break;
    }

    const toInsert = new Map<string, Record<string, unknown>>();
    const claimed = new Set<string>();
    let updatedCount = 0;
    let skippedCount = 0;
    let keptCount = 0;

    for (const item of items) {
      const key = valueKey(item.clientId, item.date, item.description);
      const exact = byLine.get(hash(item.line)) ?? byValue.get(key);
      const found = exact ?? byOldText.get(`${item.clientId}|${item.date}|${oldStyle(item.description)}`);

      if (!found) {
        if (toInsert.has(key)) {
          skippedCount++;
          continue;
        }
        toInsert.set(key, {
          client_id: item.clientId,
          date: `${item.date}T00:00:00.000Z`,
          description: item.description,
          duration_mins: item.mins,
          source: "SMART_PASTE",
          month_key: makeMark(item.line, item),
        });
        continue;
      }
      if (claimed.has(found.id)) {
        skippedCount++;
        continue;
      }
      claimed.add(found.id);

      const mark = readMark(found.month_key);
      const changes: Record<string, unknown> = {};
      if (mark) {
        if (item.clientId !== mark.clientId) changes.client_id = item.clientId;
        if (item.date !== mark.date) changes.date = `${item.date}T00:00:00.000Z`;
        if (item.mins !== mark.mins) changes.duration_mins = item.mins;
        if (hash(plain(item.description)) !== mark.text) changes.description = item.description;
      } else if (found.duration_mins !== item.mins && exact) {
        // Saved before lines were tracked. Leave it alone if it was edited or added by hand.
        const edited = Date.parse(found.updated_at) - Date.parse(found.created_at) > 2000;
        if (edited || found.source !== "SMART_PASTE") keptCount++;
        else changes.duration_mins = item.mins;
      }
      if (Object.keys(changes).length === 0) {
        skippedCount++;
        continue;
      }
      const { error } = await supabase
        .from("tasks")
        .update({ ...changes, month_key: makeMark(item.line, item), updated_at: now })
        .eq("id", found.id);
      if (error) throw error;
      updatedCount++;
    }

    const rows = [...toInsert.values()];
    if (rows.length > 0) {
      const { error } = await supabase.from("tasks").insert(rows);
      if (error) throw error;
    }

    const { error: draftError } = await supabase
      .from("app_settings")
      .upsert({ id: "default", daily_notes_draft: String(body.rawNote || ""), updated_at: now }, { onConflict: "id" });

    const parts = [`${rows.length} added`, `${updatedCount} updated`, `${skippedCount} already there`];
    return NextResponse.json({
      addedCount: rows.length,
      updatedCount,
      skippedCount,
      draftSaved: !draftError,
      message: `Saved: ${parts.join(", ")}.${
        keptCount > 0 ? ` ${keptCount} kept the time that was set in the app.` : ""
      }`,
    });
  } catch (error) {
    console.error("POST /api/notes-sync error:", error);
    return NextResponse.json(
      { error: "Some tasks could not be saved. It is safe to press Save again." },
      { status: 500 }
    );
  }
}
