import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { GoogleAuth } from "google-auth-library";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";
import { validDay } from "@/lib/date-utils";

const DEFAULT_SHEET_URL =
  "https://docs.google.com/spreadsheets/d/1qZ8y_asPHIfTlmjoZ-6y5Bks_qyoKgYdYqQVqoKZGfU/edit?gid=0#gid=0";

function buildExportUrl(sheetUrl: string): string {
  const idMatch = sheetUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
  const gidMatch = sheetUrl.match(/[?&#]gid=(\d+)/);
  if (!idMatch) throw new Error("Invalid Google Sheet URL");
  const id = idMatch[1];
  const gid = gidMatch ? gidMatch[1] : "0";
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx&gid=${gid}`;
}

/** The day in a cell as midnight UTC. Null when the cell is empty; undefined when it is not a date. */
function parseSheetDate(val: unknown): string | null | undefined {
  const iso = (y: number, m: number, d: number) => {
    const two = (n: number) => String(n).padStart(2, "0");
    const day = validDay(`${y < 100 ? y + 2000 : y}-${two(m)}-${two(d)}`);
    return day ? `${day}T00:00:00.000Z` : undefined;
  };
  if (typeof val === "number") {
    const parsed = XLSX.SSF.parse_date_code(val);
    return parsed && parsed.y >= 2000 ? iso(parsed.y, parsed.m, parsed.d) : undefined;
  }
  const str = String(val ?? "").trim();
  if (!str || /^[-–]+$/.test(str)) return null;
  // Written the Indian way, day first. JavaScript would read 04/03/2027 as 3 April.
  const dmy = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})$/);
  if (dmy) return iso(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) return iso(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? undefined : iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** The hours in a cell. Null when the cell is empty; undefined when it is not a number. */
function parseHours(val: unknown): number | null | undefined {
  const str = String(val ?? "").trim();
  if (!str || /^[-–]+$/.test(str)) return null;
  const match = str.replace(/,/g, "").match(/^\D*?(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : undefined;
}

/** Columns are found once, by heading, so an empty cell is never filled from another column. */
function findColumn(headers: string[], candidates: RegExp[], taken: (string | undefined)[] = []): string | undefined {
  for (const pattern of candidates) {
    const found = headers.find((h) => !taken.includes(h) && pattern.test(h));
    if (found) return found;
  }
  return undefined;
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const body = await req.json().catch(() => ({}));
    const sheetUrl = String(body.sheetUrl || DEFAULT_SHEET_URL).trim();
    const exportUrl = buildExportUrl(sheetUrl);

    const headers: Record<string, string> = {};
    const saEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const saKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");

    if (saEmail && saKey) {
      const auth = new GoogleAuth({
        credentials: {
          client_email: saEmail,
          private_key: saKey,
        },
        scopes: ["https://www.googleapis.com/auth/drive.readonly"],
      });
      const client = await auth.getClient();
      const tokenRes = await client.getAccessToken();
      if (tokenRes.token) {
        headers.Authorization = `Bearer ${tokenRes.token}`;
      }
    }

    const response = await fetch(exportUrl, { cache: "no-store", headers });
    if (!response.ok) {
      return NextResponse.json(
        {
          error:
            "Could not fetch Google Sheet. Please check Service Account sharing or 'Anyone with the link' access.",
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

    const columns = Object.keys(rows[0] || {});
    const nameCol = findColumn(columns, [/client/i, /project/i, /company/i, /website/i, /url/i, /name/i]);
    const startCol = findColumn(columns, [/start/i, /\bfrom\b/i], [nameCol]);
    const endCol = findColumn(columns, [/\bend/i, /expiry/i, /valid/i, /\bto\b/i], [nameCol, startCol]);
    const hoursCol = findColumn(columns, [/hour/i, /hrs/i, /allot?ted|allocated/i], [nameCol, startCol, endCol]);
    const emailCol = findColumn(columns, [/mail/i], [nameCol]);

    if (!nameCol || !hoursCol || !startCol || !endCol) {
      return NextResponse.json(
        { error: "The Google Sheet needs columns for the client, AMC start, AMC end and hours. Nothing was changed." },
        { status: 400 }
      );
    }

    const { data: existing, error: readError } = await supabase.from("clients").select("id, name, status");
    if (readError) throw readError;
    const byName = new Map((existing || []).map((c) => [String(c.name).trim().toLowerCase(), c]));

    const seen = new Set<string>();
    const problems: string[] = [];
    const updates: Record<string, unknown>[] = [];
    const now = new Date().toISOString();

    for (const row of rows) {
      const name = String(row[nameCol] || "").trim();
      const key = name.toLowerCase();
      if (!name || key === "total" || key === "grand total") continue;
      if (seen.has(key)) {
        problems.push(`${name} is listed twice; the first row was used`);
        continue;
      }
      seen.add(key);

      const hours = parseHours(row[hoursCol]);
      const start = parseSheetDate(row[startCol]);
      const end = parseSheetDate(row[endCol]);
      if (hours === undefined) problems.push(`${name}: hours not understood`);
      if (start === undefined) problems.push(`${name}: start date not understood`);
      if (end === undefined) problems.push(`${name}: end date not understood`);
      const email = emailCol ? String(row[emailCol] || "").trim() : "";

      // An emptied cell is cleared in the app too. One that cannot be read keeps its old value.
      updates.push({
        name: byName.get(key)?.name ?? name,
        ...(hours !== undefined ? { total_hours: hours ?? 0 } : {}),
        ...(start !== undefined ? { amc_start_date: start } : {}),
        ...(end !== undefined ? { amc_end_date: end } : {}),
        ...(email ? { contact_email: email } : {}),
        status: "ACTIVE",
        updated_at: now,
      });
    }

    // Clients missing from the Sheet are set aside with their tasks, never deleted. When most of
    // them are missing the Sheet itself is probably broken, so then nothing is touched.
    const current = (existing || []).filter((c) => c.status !== "INACTIVE");
    const missing = current.filter((c) => !seen.has(String(c.name).trim().toLowerCase()));
    if (seen.size === 0 || missing.length > Math.max(3, current.length / 2)) {
      return NextResponse.json(
        {
          error: `${missing.length} of ${current.length} clients are missing from the Google Sheet, so nothing was changed. Check the Sheet.`,
        },
        { status: 400 }
      );
    }

    for (const update of updates) {
      const { error } = await supabase.from("clients").upsert(update, { onConflict: "name" });
      if (error) throw error;
    }
    if (missing.length > 0) {
      const { error } = await supabase
        .from("clients")
        .update({ status: "INACTIVE", updated_at: now })
        .in("id", missing.map((c) => c.id));
      if (error) throw error;
    }
    const syncedCount = updates.length;

    await supabase.from("app_settings").upsert(
      {
        id: "default",
        google_sheet_url: sheetUrl,
        last_sheet_sync_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    return NextResponse.json({
      syncedCount,
      removed: missing.map((c) => c.name),
      problems,
      message: [
        `Synced ${syncedCount} clients from the Google Sheet.`,
        missing.length > 0 && `No longer in it: ${missing.map((c) => c.name).join(", ")}.`,
        problems.length > 0 && `Check: ${problems.join("; ")}.`,
      ]
        .filter(Boolean)
        .join(" "),
    });
  } catch (error) {
    console.error("POST /api/sync-clients error:", error);
    return NextResponse.json({ error: "Failed to sync Google Sheet" }, { status: 500 });
  }
}
