import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { getSupabaseServer } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/auth";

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
      .select("alert_email")
      .eq("id", "default")
      .maybeSingle();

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
      .select("id, name, amc_end_date, total_hours")
      .order("amc_end_date", { ascending: true });

    if (error) throw error;

    const now = new Date();
    const msPerDay = 1000 * 60 * 60 * 24;

    const expiringSoon: { name: string; endDate: string; daysText: string }[] = [];

    for (const c of clients || []) {
      if (!c.amc_end_date) continue;
      const end = new Date(c.amc_end_date);
      const diffDays = Math.ceil((end.getTime() - now.getTime()) / msPerDay);
      if (diffDays >= 0 && diffDays <= 3) {
        const formattedDate = end.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });
        expiringSoon.push({
          name: c.name,
          endDate: formattedDate,
          daysText: diffDays === 0 ? "Expires Today" : `In ${diffDays} day(s)`,
        });
      }
    }

    if (expiringSoon.length === 0) {
      return NextResponse.json({
        sent: false,
        message: "No AMC clients are expiring within the next 3 days.",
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
          <div style="background:#0f766e;padding:18px 24px;color:#ffffff;">
            <h2 style="margin:0;font-size:18px;font-weight:600;">AMC Renewal Reminder</h2>
            <p style="margin:4px 0 0;font-size:13px;color:#ccfbf1;">AMC Client Vista • Automated Expiry Notification</p>
          </div>
          <div style="padding:24px;">
            <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
              Hello Team,<br/><br/>
              This is an automated reminder that the Annual Maintenance Contract (AMC) for the following client(s) is scheduled to expire within the next <strong>3 days</strong>. Please initiate the renewal process and share the updated timesheet report with the client.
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
      subject: `AMC Renewal Reminder: ${expiringSoon.length} Client(s) Expiring Within 3 Days`,
      html,
    });

    return NextResponse.json({
      sent: true,
      expiringSoonCount: expiringSoon.length,
      message: `Alert email sent to ${recipient} (${expiringSoon.length} expiring within 3 days).`,
    });
  } catch (error) {
    console.error("POST /api/alerts/run error:", error);
    return NextResponse.json({ error: "Failed to send alert email" }, { status: 500 });
  }
}
