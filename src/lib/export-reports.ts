import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { formatDateShort, formatMinutesToHours } from "./date-utils";

export interface ReportClient {
  id: string;
  name: string;
  totalHours: number;
  usedHours: number;
  remainingHours: number;
  amcStartDate?: string | null;
  amcEndDate?: string | null;
}

export interface ReportTask {
  id: string;
  date: string;
  description: string;
  durationMins: number;
  source: string;
}

export async function exportClientReportPDF(
  client: ReportClient,
  tasks: ReportTask[],
  periodLabel: string
) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top Branded Header Banner (IKF indigo #17008A)
  doc.setFillColor(23, 0, 138);
  doc.rect(0, 0, pageWidth, 28, "F");

  try {
    const svgRes = await fetch("/ikf-white-logo.svg");
    if (svgRes.ok) {
      const svgText = await svgRes.text();
      const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);
      const pngDataUrl = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 240;
          canvas.height = 120;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, 240, 120);
            resolve(canvas.toDataURL("image/png"));
          } else {
            resolve("");
          }
          URL.revokeObjectURL(url);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve("");
        };
        img.src = url;
      });
      if (pngDataUrl) {
        doc.addImage(pngDataUrl, "PNG", pageWidth - 44, 5, 30, 15);
      }
    }
  } catch {
    // Skip logo if unavailable
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text("AMC Timesheet Report", 14, 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(224, 231, 255);
  doc.text(`Client: ${client.name}   •   Period: ${periodLabel}`, 14, 21);

  // 3 Summary KPI Cards
  const periodMins = tasks.reduce((sum, t) => sum + t.durationMins, 0);
  const cards = [
    { label: "Total AMC Hours", value: `${client.totalHours} hrs` },
    { label: "Used (This AMC Period)", value: `${client.usedHours} hrs` },
    { label: "Pending Hours", value: `${client.remainingHours} hrs` },
  ];

  cards.forEach((card, i) => {
    const x = 14 + i * 62;
    doc.setFillColor(240, 239, 249);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 34, 58, 18, 2, 2, "FD");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 4, 40);
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text(card.value, x + 4, 48);
  });

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Tasks in Selected Period: ${tasks.length}   |   Hours in Selected Period: ${formatMinutesToHours(periodMins)} hrs`,
    14,
    60
  );

  autoTable(doc, {
    startY: 65,
    head: [["Date", "Task Description", "Time", "Hours"]],
    body: [
      ...tasks.map((t) => [
        formatDateShort(t.date),
        t.description,
        t.durationMins >= 60 ? `${formatMinutesToHours(t.durationMins)} hrs` : `${t.durationMins} min`,
        `${formatMinutesToHours(t.durationMins)} hrs`,
      ]),
      [
        "",
        "Total (Selected Period)",
        `${formatMinutesToHours(periodMins)} hrs`,
        `${formatMinutesToHours(periodMins)} hrs`,
      ],
    ],
    styles: { fontSize: 9, cellPadding: 3, overflow: "linebreak" },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 108 },
      2: { cellWidth: 24 },
      3: { cellWidth: 22 },
    },
    headStyles: { fillColor: [23, 0, 138], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 247, 253] },
    didDrawPage: (data) => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Generated on ${new Date().toLocaleDateString("en-IN")} • Page ${data.pageNumber} of ${pageCount}`,
        14,
        doc.internal.pageSize.height - 10
      );
    },
  });

  const safeName = client.name.replace(/[^a-zA-Z0-9_-]/g, "_");
  doc.save(`${safeName}_Timesheet_${periodLabel.replace(/\s+/g, "_")}.pdf`);
}

export function exportClientReportExcel(
  client: ReportClient,
  tasks: ReportTask[],
  periodLabel: string
) {
  const rows = tasks.map((t) => ({
    Date: formatDateShort(t.date),
    Client: client.name,
    "Task Description": t.description,
    "Minutes Consumed": t.durationMins,
    "Hours Consumed": Number(formatMinutesToHours(t.durationMins)),
  }));

  const summarySheet = XLSX.utils.json_to_sheet([
    {
      Client: client.name,
      Period: periodLabel,
      "Total AMC Hours": client.totalHours,
      "Used Hours (This AMC Period)": client.usedHours,
      "Pending Hours": client.remainingHours,
    },
  ]);

  const tasksSheet = XLSX.utils.json_to_sheet(rows);
  tasksSheet["!cols"] = [
    { wch: 14 },
    { wch: 24 },
    { wch: 65 },
    { wch: 16 },
    { wch: 16 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summarySheet, "Summary");
  XLSX.utils.book_append_sheet(wb, tasksSheet, "Timesheet");

  const safeName = client.name.replace(/[^a-zA-Z0-9_-]/g, "_");
  XLSX.writeFile(wb, `${safeName}_Timesheet_${periodLabel.replace(/\s+/g, "_")}.xlsx`);
}

export function exportAllClientsMasterExcel(
  clients: (ReportClient & { status: string; taskCount: number })[]
) {
  const rows = clients.map((c, idx) => ({
    "Sr. No.": idx + 1,
    "Client Name": c.name,
    "AMC Start": c.amcStartDate ? formatDateShort(c.amcStartDate) : "-",
    "AMC End": c.amcEndDate ? formatDateShort(c.amcEndDate) : "-",
    "Total Hours": c.totalHours,
    "Used Hours": c.usedHours,
    "Pending Hours": c.remainingHours,
    "Tasks Logged": c.taskCount,
    Status: c.status,
  }));

  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = [
    { wch: 8 },
    { wch: 28 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "AMC Clients Summary");
  XLSX.writeFile(wb, `AMC_All_Clients_Summary_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** The task log as filtered on screen, one row per task. */
export function exportTaskListExcel(tasks: (ReportTask & { client: { name: string } })[]) {
  const sheet = XLSX.utils.json_to_sheet(
    tasks.map((t) => ({
      Date: formatDateShort(t.date),
      Client: t.client?.name || "",
      Task: t.description,
      Minutes: t.durationMins,
      Hours: Number((t.durationMins / 60).toFixed(2)),
      Type: t.source === "AUTO_MAINTENANCE" ? "Auto maintenance" : t.source === "MANUAL" ? "Added by hand" : "Pasted notes",
    }))
  );
  sheet["!cols"] = [{ wch: 14 }, { wch: 26 }, { wch: 80 }, { wch: 10 }, { wch: 10 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Tasks");
  XLSX.writeFile(wb, "AMC_Task_Log.xlsx");
}
