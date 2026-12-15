import jsPDF from "jspdf";
import { dayOf, formatDateShort, formatMinutesToHours, todayInIndia } from "./date-utils";
import type { ReportClient, ReportRange, ReportTask } from "./export-reports";

/*
 * The client report: a cover in the IKF gradient, then the work done.
 * Sizes are in px on an A4 page of 794 x 1123, the same as in CSS.
 */
const W = 794;
const H = 1123;
const M = 48;
const BOTTOM = H - 70;

const INDIGO = "#17008a";
const PURPLE = "#8100ba";
const GOLD = "#d9a417";
const LAVENDER = "#f0eff9";
const LINE = "#e1deef";
const INK = "#25242a";
const MUTED = "#5b586f";

type Weight = 400 | 500 | 600 | 700;
const WEIGHTS: Weight[] = [400, 500, 600, 700];

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function load(path: string): Promise<string> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path}`);
  return toDataUrl(await res.blob());
}

/** Draws on a canvas and returns the picture. */
function paint(width: number, height: number, type: string, draw: (ctx: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  draw(ctx);
  return canvas.toDataURL(type, 0.95);
}

async function logo(path: string, width: number, height: number): Promise<string> {
  const img = new Image();
  img.src = await load(path);
  await img.decode();
  return paint(width, height, "image/png", (ctx) => ctx.drawImage(img, 0, 0, width, height));
}

let assets: Promise<{ fonts: string[]; white: string; blue: string }> | null = null;

/** Fonts and logos, loaded once. A failed load is tried again at the next download. */
function getAssets() {
  assets ??= Promise.all([
    Promise.all(WEIGHTS.map(async (w) => (await load(`/fonts/Sora-${w}.ttf`)).split(",")[1])),
    logo("/ikf-white-logo.svg", 704, 398),
    logo("/IKF.png", 600, 340),
  ]).then(([fonts, white, blue]) => ({ fonts, white, blue }));
  assets.catch(() => (assets = null));
  return assets;
}

/** Replaces the few signs that Sora does not have. */
const clean = (text: string) =>
  text
    .replace(/[\u200b-\u200d\u2060\ufe0f\ufeff]/g, "")
    .replace(/\u2192/g, "->")
    .replace(/\u20b9\s*/g, "Rs. ")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/[\u02b0-\u02b8\u1d2c-\u1d6a\u2070-\u209c]/g, (c) => c.normalize("NFKC"))
    .replace(/\p{Extended_Pictographic}/gu, (c) => (c.charCodeAt(0) < 256 ? c : ""))
    .replace(/[\t\u00a0]+/g, " ");

/** Sora covers Latin only. Other scripts, such as Marathi, are drawn with the computer's own font. */
const isOtherScript = (text: string) => /[^\u0000-\u024f\u2000-\u206f\u20a0-\u20bf\u2100-\u214f\u2200-\u22ff]/.test(text);
const systemFont = (size: number, weight: Weight) => `${weight} ${size}px "Nirmala UI", Mangal, "Noto Sans", sans-serif`;

function measureWithCanvas(text: string, size: number, weight: Weight): number {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return 0;
  ctx.font = systemFont(size, weight);
  return ctx.measureText(text).width;
}

/** A thin layer over jsPDF: CSS-like sizes, Sora, wrapping. */
function createPen(doc: jsPDF) {
  const setFont = (size: number, weight: Weight) => {
    doc.setFont(`Sora${weight}`, "normal");
    doc.setFontSize(size * 0.75);
  };

  const width = (text: string, size: number, weight: Weight): number => {
    if (isOtherScript(text)) return measureWithCanvas(text, size, weight);
    setFont(size, weight);
    return doc.getTextWidth(text);
  };

  /** `y` is the baseline. */
  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    weight: Weight,
    color: string,
    align: "left" | "center" | "right" = "left"
  ) => {
    if (!value) return;
    if (isOtherScript(value)) {
      const w = measureWithCanvas(value, size, weight) + 2;
      const scale = 4;
      const image = paint(w * scale, size * 1.8 * scale, "image/png", (ctx) => {
        ctx.scale(scale, scale);
        ctx.font = systemFont(size, weight);
        ctx.fillStyle = color;
        ctx.fillText(value, 0, size * 1.25);
      });
      const left = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
      doc.addImage(image, "PNG", left, y - size * 1.25, w, size * 1.8, undefined, "FAST");
      return;
    }
    setFont(size, weight);
    doc.setTextColor(color);
    doc.text(value, x, y, { align });
  };

  const wrap = (value: string, max: number, size: number, weight: Weight): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const word of value.split(/ +/)) {
      const joined = line ? `${line} ${word}` : word;
      if (width(joined, size, weight) <= max) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      // A word that is too long by itself, normally a link: break it after a / or - where possible.
      while (width(line, size, weight) > max) {
        let fits = 1;
        while (fits < line.length && width(line.slice(0, fits + 1), size, weight) <= max) fits++;
        const nice = Math.max(...["/", "-", "?", "&", "_"].map((c) => line.lastIndexOf(c, fits - 1))) + 1;
        const cut = nice > fits / 2 ? nice : fits;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  const rule = (x1: number, x2: number, y: number, color: string, thickness = 1) => {
    doc.setDrawColor(color);
    doc.setLineWidth(thickness);
    doc.line(x1, y, x2, y);
  };

  const box = (x: number, y: number, w: number, h: number, radius: number, color: string) => {
    doc.setFillColor(color);
    if (radius > 0) doc.roundedRect(x, y, w, h, radius, radius, "F");
    else doc.rect(x, y, w, h, "F");
  };

  return { text, width, wrap, rule, box };
}

const hours = (mins: number) => String(Number(formatMinutesToHours(mins)));
const timeSpent = (mins: number) => (mins < 60 ? `${mins} min` : `${hours(mins)} ${mins === 60 ? "hr" : "hrs"}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Minutes per month, months without work included, up to the current month; the last 12 at most. */
function monthTotals(tasks: ReportTask[], range: ReportRange) {
  const totals = new Map<string, number>();
  for (const t of tasks) {
    const key = dayOf(t.date).slice(0, 7);
    totals.set(key, (totals.get(key) ?? 0) + t.durationMins);
  }
  const today = todayInIndia().slice(0, 7);
  const worked = [...totals.keys()].sort();
  const first = [range.start.slice(0, 7), worked[0]].sort()[0];
  const wanted = range.end.slice(0, 7) < today ? range.end.slice(0, 7) : today;
  const last = [wanted, worked[worked.length - 1]].sort()[1];

  const months: { label: string; mins: number }[] = [];
  let [year, month] = first.split("-").map(Number);
  for (let key = first; key <= last; ) {
    const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    months.push({ label: label.slice(0, 3), mins: totals.get(key) ?? 0 });
    month++;
    if (month > 12) [year, month] = [year + 1, 1];
    key = `${year}-${String(month).padStart(2, "0")}`;
  }
  return { months: months.slice(-12), cut: months.length > 12 };
}

export async function buildClientReportPDF(
  client: ReportClient,
  tasks: ReportTask[],
  range: ReportRange
): Promise<jsPDF> {
  const { fonts, white, blue } = await getAssets();
  const doc = new jsPDF({ unit: "px", format: [W, H], hotfixes: ["px_scaling"], compress: true });
  WEIGHTS.forEach((w, i) => {
    doc.addFileToVFS(`Sora-${w}.ttf`, fonts[i]);
    doc.addFont(`Sora-${w}.ttf`, `Sora${w}`, "normal");
  });
  doc.setProperties({ title: `AMC timesheet report, ${client.name}`, author: "I Knowledge Factory" });

  const pen = createPen(doc);
  const name = clean(client.name);
  const period = `${formatDateShort(range.start)} to ${formatDateShort(range.end)}`;
  const periodMins = tasks.reduce((sum, t) => sum + t.durationMins, 0);

  // ---- Cover
  const cover = paint(W, H, "image/jpeg", (ctx) => {
    const gradient = ctx.createLinearGradient(W * 0.25, 0, W * 0.75, H);
    gradient.addColorStop(0.1, INDIGO);
    gradient.addColorStop(1, PURPLE);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
    // Part of the picture because the Windows PDF viewer sometimes shows a drawn line in the wrong colour.
    ctx.fillStyle = GOLD;
    ctx.fillRect(60, 485, 72, 5);
  });
  doc.addImage(cover, "JPEG", 0, 0, W, H);
  doc.addImage(white, "PNG", 60, 64, 176, 99.5, "logo-white", "FAST");

  pen.text("AMC timesheet report", 60, 388, 17, 400, LAVENDER);
  let titleSize = 46;
  while (titleSize > 18 && pen.width(name, titleSize, 600) > W - 120) titleSize--;
  pen.text(name, 60, 446, titleSize, 600, "#ffffff");
  pen.text(period, 60, 520, 15, 400, LAVENDER);
  if (!range.isWholeAmc && client.amcStartDate && client.amcEndDate) {
    const amc = `AMC period: ${formatDateShort(client.amcStartDate)} to ${formatDateShort(client.amcEndDate)}`;
    pen.text(amc, 60, 545, 12, 400, LAVENDER);
  }

  pen.rule(60, W - 60, 917, "#b48fd6");
  const over = client.remainingHours < 0;
  const stats: [string, string][] = [
    [String(client.totalHours), "Total AMC hours"],
    [String(client.usedHours), range.isWholeAmc ? "Hours used" : "Hours used in AMC"],
    [String(Math.abs(client.remainingHours)), over ? "Hours over limit" : "Hours left"],
    [String(tasks.length), range.isWholeAmc ? "Tasks completed" : "Tasks in this report"],
  ];
  stats.forEach(([value, label], i) => {
    const x = 60 + i * 168.5;
    pen.text(value, x, 971, 30, 700, "#ffffff");
    pen.text(label, x, 995, 11.5, 400, LAVENDER);
  });
  pen.text("www.ikf.co.in", 60, 1054, 11, 400, LAVENDER);

  // ---- Work completed
  const DATE_X = M + 16;
  const TASK_X = M + 124;
  const TIME_X = W - M - 16;
  const TASK_W = TIME_X - 80 - TASK_X;
  const LINE_H = 16.5;
  const PAD = 10;
  let y = 0;

  const tableHead = () => {
    pen.box(M, y, W - 2 * M, 36, 8, INDIGO);
    pen.text("Date", DATE_X, y + 22, 11, 600, "#ffffff");
    pen.text("Task", TASK_X, y + 22, 11, 600, "#ffffff");
    pen.text("Time", TIME_X, y + 22, 11, 600, "#ffffff", "right");
    y += 36;
  };
  const nextPage = () => {
    doc.addPage([W, H]);
    doc.addImage(blue, "PNG", W - M - 76, 30, 76, 43, "logo-blue", "FAST");
    pen.text("Work completed", M, 57, 14, 600, INDIGO);
    y = 90;
    tableHead();
  };

  doc.addPage([W, H]);
  doc.addImage(blue, "PNG", W - M - 100, 34, 100, 56.7, "logo-blue", "FAST");
  pen.text("Work completed", M, 62, 22, 600, INDIGO);
  pen.text(`${plural(tasks.length, "task")}, ${timeSpent(periodMins)}`, M, 84, 12, 400, MUTED);
  y = 110;

  const { months, cut } = monthTotals(tasks, range);
  if (months.length > 1) {
    const BAR_AREA = 90;
    const base = y + 144;
    const max = Math.max(...months.map((m) => m.mins), 1);
    const slot = (W - 2 * M - 40) / months.length;
    pen.box(M, y, W - 2 * M, 179, 14, LAVENDER);
    pen.text(cut ? "Hours per month, last 12 months" : "Hours per month", M + 20, y + 28, 12, 600, INDIGO);
    months.forEach((m, i) => {
      const x = Math.round(M + 20 + slot * (i + 0.5));
      const h = m.mins > 0 ? Math.max(2, Math.round((m.mins / max) * BAR_AREA)) : 0;
      if (h > 0) {
        const r = Math.min(4, h / 2);
        pen.box(x - 11, base - h, 22, h, r, INDIGO);
        pen.box(x - 11, base - h + r, 22, h - r, 0, INDIGO); // square where the bar stands on the line
      }
      pen.text(hours(m.mins), x, base - h - 6, 9.5, 600, INK, "center");
      pen.text(m.label, x, base + 17, 9.5, 400, MUTED, "center");
    });
    y += 199;
  }
  tableHead();

  for (const task of tasks) {
    const [first = "", ...rest] = task.description
      .split(/\r?\n/)
      .map((l) => clean(l).replace(/ +/g, " ").trim())
      .filter(Boolean);
    const lines: { text: string; weight: Weight; color: string }[] = [
      ...pen.wrap(first, TASK_W, 11, 500).map((text) => ({ text, weight: 500 as Weight, color: INK })),
      ...rest.flatMap((l) => pen.wrap(l, TASK_W, 11, 400)).map((text) => ({ text, weight: 400 as Weight, color: MUTED })),
    ];
    const height = Math.max(lines.length, 1) * LINE_H + 2 * PAD;

    // Keep a task together, unless it is so long that this would leave a large gap.
    if (y + height > BOTTOM && (lines.length <= 12 || y + 2 * PAD + 4 * LINE_H > BOTTOM)) nextPage();

    const baseline = y + PAD + 12;
    pen.text(formatDateShort(task.date), DATE_X, baseline, 11, 400, INK);
    pen.text(timeSpent(task.durationMins), TIME_X, baseline, 11, 400, INK, "right");
    y += PAD;
    for (const line of lines) {
      if (y + LINE_H > BOTTOM) {
        nextPage();
        y += PAD;
      }
      pen.text(line.text, TASK_X, y + 12, 11, line.weight, line.color);
      y += LINE_H;
    }
    if (lines.length === 0) y += LINE_H;
    y += PAD;
    pen.rule(M, W - M, y, LINE);
  }

  if (y + 50 > BOTTOM) nextPage();
  pen.box(M, y + 10, W - 2 * M, 36, 8, LAVENDER);
  pen.text(`Total for ${plural(tasks.length, "task")}`, TASK_X, y + 32, 11, 600, INDIGO);
  pen.text(timeSpent(periodMins), TIME_X, y + 32, 11, 600, INDIGO, "right");

  // The number of pages is known only now.
  const pages = doc.getNumberOfPages();
  for (let page = 2; page <= pages; page++) {
    doc.setPage(page);
    pen.rule(M, W - M, H - 52, LINE);
    pen.text(`AMC report for ${name}`, M, H - 32, 9.5, 400, MUTED);
    pen.text("www.ikf.co.in", W / 2, H - 32, 9.5, 400, MUTED, "center");
    pen.text(`Page ${page} of ${pages}`, W - M, H - 32, 9.5, 400, MUTED, "right");
  }
  return doc;
}
