import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { GoogleAuth } from "google-auth-library";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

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

function parseExcelDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (typeof val === "number") {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed) return new Date(parsed.y, parsed.m - 1, parsed.d);
  }
  const str = String(val).trim();
  if (!str) return null;
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

function findColumnValue(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const found = keys.find((k) => k.toLowerCase().includes(cand));
    if (found && row[found] !== undefined && row[found] !== "") {
      return row[found];
    }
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

    let syncedCount = 0;
    for (const row of rows) {
      const rawName = findColumnValue(row, ["client", "project", "company", "website", "url", "name"]);
      const name = String(rawName || "").trim();
      if (!name || name.toLowerCase() === "total") continue;

      const rawHours = findColumnValue(row, ["man", "hour", "hrs", "allocated"]);
      const totalHours = Number.parseFloat(String(rawHours || "0").replace(/[^0-9.]/g, "")) || 0;

      const rawStart = findColumnValue(row, ["start", "from"]);
      const rawEnd = findColumnValue(row, ["end", "expiry", "to", "valid"]);
      const rawEmail = findColumnValue(row, ["email", "mail"]);

      const amcStartDate = parseExcelDate(rawStart);
      const amcEndDate = parseExcelDate(rawEnd);

      const { error } = await supabase.from("clients").upsert(
        {
          name,
          ...(totalHours > 0 ? { total_hours: totalHours } : {}),
          ...(amcStartDate ? { amc_start_date: amcStartDate.toISOString() } : {}),
          ...(amcEndDate ? { amc_end_date: amcEndDate.toISOString() } : {}),
          ...(rawEmail ? { contact_email: String(rawEmail).trim() } : {}),
          status: "ACTIVE",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "name" }
      );

      if (error) throw error;
      syncedCount++;
    }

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
      message: `Synced ${syncedCount} clients from Google Sheet.`,
    });
  } catch (error) {
    console.error("POST /api/sync-clients error:", error);
    return NextResponse.json({ error: "Failed to sync Google Sheet" }, { status: 500 });
  }
}
