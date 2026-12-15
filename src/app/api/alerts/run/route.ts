import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest, isCronRequest } from "@/lib/auth";
import { daysBetween, formatDateShort, todayInIndia } from "@/lib/date-utils";
import { escapeHtml, mailError } from "@/lib/html";

/** Vercel Cron calls with GET. Cron only: a link must not be able to trigger this for a logged-in admin. */
export async function GET(req: Request) {
  if (!(await isCronRequest())) {
    return NextResponse.json({ error: "Cron only" }, { status: 401 });
  }
  return POST(req);
}

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }
    const supabase = getSupabaseServer();
    const body = await req.json().catch(() => ({}));

    const gmailUser = process.env.GMAIL_USER || process.env.SMTP_USER || "";
    const gmailPass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "";

    const { data: settings } = await supabase
      .from("app_settings")
      .select("alert_email, alert_window_days")
      .eq("id", "default")
      .maybeSingle();
    const windowDays = settings?.alert_window_days ?? 5;

    const recipient =
      String(body.recipientEmail || "").trim() ||
      String(settings?.alert_email || "").trim() ||
      process.env.AMC_ALERT_RECIPIENT_EMAIL ||
      gmailUser;

    if (!gmailUser || !gmailPass) {
      return NextResponse.json(
        {
          error:
            "Missing GMAIL_USER or GMAIL_APP_PASSWORD in .env.local. Please add them to send email alerts.",
        },
        { status: 400 }
      );
    }

    const { data: clients, error } = await supabase
      .from("clients")
      .select("id, name, amc_end_date, status")
      .order("amc_end_date", { ascending: true });

    if (error) throw error;

    const today = todayInIndia();
    const expiringSoon: { name: string; endDate: string; daysText: string }[] = [];

    for (const c of clients || []) {
      if (!c.amc_end_date || c.status === "INACTIVE") continue;
      const days = daysBetween(today, c.amc_end_date);
      if (days < 0 || days > windowDays) continue;
      expiringSoon.push({
        name: escapeHtml(c.name),
        endDate: formatDateShort(c.amc_end_date),
        daysText: days === 0 ? "Ends today" : `In ${days} day${days === 1 ? "" : "s"}`,
      });
    }

    const within = `${windowDays} day${windowDays === 1 ? "" : "s"}`;
    if (expiringSoon.length === 0) {
      return NextResponse.json({
        sent: false,
        message: `No AMC ends within the next ${within}.`,
      });
    }

    const renderRows = (items: typeof expiringSoon) =>
      items
        .map(
          (i) =>
            `<tr>
              <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:500;color:#0f172a;">${i.name}</td>
              <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">${i.endDate}</td>
              <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#b45309;font-weight:500;">${i.daysText}</td>
            </tr>`
        )
        .join("");

    const html = `
      <div style="background:#f8fafc;padding:24px;font-family:Arial,sans-serif;color:#1e293b;">
        <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          <div style="background:#17008a;padding:18px 24px;color:#ffffff;">
            <h2 style="margin:0;font-size:18px;font-weight:600;">AMC Renewal Reminder</h2>
            <p style="margin:4px 0 0;font-size:13px;color:#e5bbf7;">AMC Client Vista • Automated Expiry Notification</p>
          </div>
          <div style="padding:24px;">
            <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
              Hello Team,<br/><br/>
              This is an automated reminder that the Annual Maintenance Contract (AMC) for the following client(s) is scheduled to expire within the next <strong>${within}</strong>. Please initiate the renewal process and share the updated timesheet report with the client.
            </p>
            <table style="border-collapse:collapse;width:100%;margin-top:16px;font-size:13px;">
              <thead>
                <tr style="background:#f1f5f9;color:#475569;">
                  <th style="padding:10px 12px;text-align:left;border-bottom:2px solid #cbd5e1;">Client Name</th>
                  <th style="padding:10px 12px;text-align:left;border-bottom:2px solid #cbd5e1;">AMC End Date</th>
                  <th style="padding:10px 12px;text-align:left;border-bottom:2px solid #cbd5e1;">Remaining</th>
                </tr>
              </thead>
              <tbody>${renderRows(expiringSoon)}</tbody>
            </table>
          </div>
          <div style="background:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
            Sent automatically by <strong>AMC Client Vista</strong> • Please do not reply to this automated alert.
          </div>
        </div>
      </div>
    `;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailPass },
    });

    await transporter.sendMail({
      from: gmailUser,
      to: recipient,
      subject: `AMC Renewal Reminder: ${expiringSoon.length} Client(s) Expiring Within ${within}`,
      html,
    });

    return NextResponse.json({
      sent: true,
      expiringSoonCount: expiringSoon.length,
      message: `Alert email sent to ${recipient} (${expiringSoon.length} expiring within ${within}).`,
    });
  } catch (error) {
    console.error("POST /api/alerts/run error:", error);
    return NextResponse.json({ error: mailError(error, "Failed to send alert email") }, { status: 500 });
  }
}
