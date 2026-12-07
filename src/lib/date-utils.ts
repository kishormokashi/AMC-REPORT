export function isLastFridayOfMonth(date: Date = new Date()): boolean {
  // Friday is day 5 (0 = Sunday, 5 = Friday)
  if (date.getDay() !== 5) return false;
  const nextWeek = new Date(date);
  nextWeek.setDate(date.getDate() + 7);
  return nextWeek.getMonth() !== date.getMonth();
}

export function getMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatMinutesToHours(mins: number): string {
  const hours = mins / 60;
  return hours.toFixed(2).replace(/\.00$/, "");
}

export function formatDateShort(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
