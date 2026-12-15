import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { isAdminRequest } from "@/lib/auth";
import { escapeHtml, mailError } from "@/lib/html";

export async function POST(req: Request) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ error: "Admin login required" }, { status: 401 });
    }

    const body = await req.json();
    const to = String(body.to || "").trim();
    const clientName = String(body.clientName || "").trim();
    const summary = String(body.summary || "").trim();

    if (!to || !clientName) {
      return NextResponse.json({ error: "Recipient email and client name required" }, { status: 400 });
    }

    const gmailUser = process.env.GMAIL_USER || process.env.SMTP_USER || "";
    const gmailPass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "";
    if (!gmailUser || !gmailPass) {
      return NextResponse.json({ error: "Gmail credentials not configured" }, { status: 400 });
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailPass },
    });

    await transporter.sendMail({
      from: gmailUser,
      to,
      subject: `AMC Timesheet Summary — ${clientName}`,
      html: `
        <div style="font-family:Arial,sans-serif;color:#1e293b;max-width:600px;margin:0 auto;">
          <div style="background:#17008a;padding:16px 20px;color:#fff;border-radius:8px 8px 0 0;">
            <h2 style="margin:0;font-size:16px;">AMC Timesheet Summary — ${escapeHtml(clientName)}</h2>
          </div>
          <div style="padding:20px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">
            <p style="font-size:14px;line-height:1.6;">${escapeHtml(summary).replace(/\n/g, "<br/>")}</p>
          </div>
        </div>
      `,
    });

    return NextResponse.json({ sent: true, message: `Report summary emailed to ${to}.` });
  } catch (error) {
    console.error("POST /api/reports/email error:", error);
    return NextResponse.json({ error: mailError(error, "Failed to send email") }, { status: 500 });
  }
}
