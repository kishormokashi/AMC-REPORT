export function formatMinutesToHours(mins: number): string {
  const hours = mins / 60;
  return hours.toFixed(2).replace(/\.00$/, "");
}

/** Dates are stored as midnight UTC, so they are read back in UTC wherever the viewer is. */
export function formatDateShort(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** YYYY-MM-DD in the viewer's own timezone (toISOString would shift early-morning IST to yesterday). */
export function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const DAY_MS = 86_400_000;

/** The calendar day (YYYY-MM-DD) of a stored date. */
export const dayOf = (date: string): string => String(date).slice(0, 10);

/** Today in India, whatever timezone the server or the viewer is in. */
export function todayInIndia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

/** Whole days from one calendar day to another; 0 when they are the same day. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${dayOf(to)}T00:00:00Z`) - Date.parse(`${dayOf(from)}T00:00:00Z`)) / DAY_MS);
}

/** YYYY-MM-DD for a real calendar day; null for anything else, such as 31 February. */
export function validDay(value: unknown): string | null {
  const day = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day ? day : null;
}

/** Where a day falls in an AMC. The start and end dates themselves are part of it. */
export function amcPosition(
  date: string,
  amcStart: string | null,
  amcEnd: string | null
): "before" | "during" | "after" {
  const day = dayOf(date);
  if (amcEnd && day > dayOf(amcEnd)) return "after";
  if (amcStart && day < dayOf(amcStart)) return "before";
  return "during";
}
