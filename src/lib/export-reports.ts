import * as XLSX from "xlsx-js-style";
import { formatDateShort, formatMinutesToHours } from "./date-utils";
import { buildClientReportPDF } from "./report-pdf";
import { showReport } from "./report-tab";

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

/** The days a report covers, both included. */
export interface ReportRange {
  start: string;
  end: string;
  /** True when that is the whole AMC period rather than a part of it. */
  isWholeAmc: boolean;
}

const fileName = (client: ReportClient, label: string, extension: string) =>
  `${client.name.replace(/[^a-zA-Z0-9_-]/g, "_")}_Timesheet_${label.replace(/\s+/g, "_")}.${extension}`;

/** Shows the report in `tab`, or downloads it when there is no tab. */
export async function exportClientReportPDF(
  client: ReportClient,
  tasks: ReportTask[],
  periodLabel: string,
  range: ReportRange,
  tab: Window | null
) {
  const doc = await buildClientReportPDF(client, tasks, range);
  const name = fileName(client, periodLabel, "pdf");
  if (tab && !tab.closed) showReport(tab, doc.output("blob"), name);
  else doc.save(name);
}

const THIN = { style: "thin", color: { rgb: "E1DEEF" } };
const FONT = { name: "Sora", sz: 10, color: { rgb: "25242A" } };
const HEAD = {
  font: { ...FONT, bold: true, color: { rgb: "FFFFFF" } },
  fill: { patternType: "solid", fgColor: { rgb: "17008A" } },
  alignment: { vertical: "center", wrapText: true },
};

/** IKF colours for a sheet whose first row is the header: indigo header, thin lines, light bands. */
function styleTable(sheet: XLSX.WorkSheet) {
  const area = XLSX.utils.decode_range(sheet["!ref"] || "A1");
  for (let r = area.s.r; r <= area.e.r; r++) {
    for (let c = area.s.c; c <= area.e.c; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      const cell = (sheet[ref] ??= { t: "s", v: "" });
      cell.s =
        r === 0
          ? HEAD
          : {
              font: FONT,
              alignment: { vertical: "top", wrapText: true },
              border: { bottom: THIN },
              ...(r % 2 === 0 ? { fill: { patternType: "solid", fgColor: { rgb: "F8F7FD" } } } : {}),
            };
    }
  }
  sheet["!rows"] = [{ hpt: 24 }];
  sheet["!autofilter"] = { ref: sheet["!ref"] || "A1" };
}

export function exportClientReportExcel(
  client: ReportClient,
  tasks: ReportTask[],
  periodLabel: string,
  range: ReportRange
) {
  const periodMins = tasks.reduce((sum, t) => sum + t.durationMins, 0);
  const summary = XLSX.utils.aoa_to_sheet([
    ["AMC timesheet report", ""],
    [client.name, ""],
    ["Period", `${formatDateShort(range.start)} to ${formatDateShort(range.end)}`],
    ["Total AMC hours", client.totalHours],
    ["Hours used in this AMC", client.usedHours],
    [client.remainingHours < 0 ? "Hours over limit" : "Hours left", Math.abs(client.remainingHours)],
    ["Tasks in this report", tasks.length],
    ["Hours in this report", Number(formatMinutesToHours(periodMins))],
  ]);
  for (let r = 0; r < 8; r++) {
    for (const c of ["A", "B"]) {
      const cell = summary[`${c}${r + 1}`];
      if (!cell) continue;
      if (r < 2) {
        cell.s = { ...HEAD, font: { ...HEAD.font, sz: r === 0 ? 11 : 16, bold: r === 1 } };
      } else {
        cell.s = {
          font: c === "B" ? { ...FONT, bold: true, color: { rgb: "17008A" } } : FONT,
          alignment: { horizontal: "left", vertical: "center" },
          border: { bottom: THIN },
        };
      }
    }
  }
  summary["!cols"] = [{ wch: 30 }, { wch: 32 }];
  summary["!rows"] = [{ hpt: 24 }, { hpt: 32 }, ...Array.from({ length: 6 }, () => ({ hpt: 22 }))];

  const tasksSheet = XLSX.utils.json_to_sheet(
    tasks.map((t) => ({
      Date: formatDateShort(t.date),
      Client: client.name,
      "Task Description": t.description,
      "Minutes Consumed": t.durationMins,
      "Hours Consumed": Number(formatMinutesToHours(t.durationMins)),
    }))
  );
  tasksSheet["!cols"] = [{ wch: 14 }, { wch: 24 }, { wch: 75 }, { wch: 14 }, { wch: 14 }];
  styleTable(tasksSheet);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summary, "Summary");
  XLSX.utils.book_append_sheet(wb, tasksSheet, "Timesheet");
  XLSX.writeFile(wb, fileName(client, periodLabel, "xlsx"));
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
  styleTable(sheet);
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
  styleTable(sheet);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Tasks");
  XLSX.writeFile(wb, "AMC_Task_Log.xlsx");
}
