import { daysBetween, formatDateShort, todayInIndia } from "./date-utils";

export interface HealthInput {
  name: string;
  amcStartDate: string | null;
  amcEndDate: string | null;
  totalHours: number;
  usedHours: number;
  remainingHours: number;
  afterEndHours: number;
  status: string;
}

export type HealthLevel = "expired" | "over" | "unset" | "low" | "expiring" | "ok" | "removed";

export interface ClientHealth {
  level: HealthLevel;
  label: string;
  /** One-line explanation of why the client has this status. */
  reason: string;
  /** Real utilisation. Can be above 100; null when no hours are allotted. */
  usedPct: number | null;
  daysLeft: number | null;
  /** Set when the current pace uses up the hours well before the AMC ends. */
  forecast: { runOut: Date; daysEarly: number; hoursPerMonth: number } | null;
}

export const LOW_HOURS = 3;
export const EXPIRING_DAYS = 30;
/** Below this many days of history the pace is too noisy to project. */
const MIN_HISTORY_DAYS = 21;
/** Ignore forecasts that land only just before the end date. */
const MIN_DAYS_EARLY = 14;
const DAY = 86_400_000;

/** Lower comes first when listing what to deal with. */
export const LEVEL_ORDER: Record<HealthLevel, number> = {
  over: 0,
  expired: 1,
  low: 2,
  expiring: 3,
  unset: 4,
  ok: 5,
  removed: 6,
};

/** Clients someone should act on. One that left the Google Sheet is kept only for its history. */
export const needsAttention = (h: ClientHealth) => h.level !== "ok" && h.level !== "removed";

export function formatHours(hours: number): string {
  return `${Number(hours.toFixed(2))} hrs`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function getForecast(c: HealthInput, now: Date): ClientHealth["forecast"] {
  if (!c.amcStartDate || !c.amcEndDate || c.remainingHours <= 0 || c.usedHours <= 0) return null;
  const elapsed = (now.getTime() - new Date(c.amcStartDate).getTime()) / DAY;
  if (elapsed < MIN_HISTORY_DAYS) return null;
  const perDay = c.usedHours / elapsed;
  const runOut = new Date(now.getTime() + (c.remainingHours / perDay) * DAY);
  const daysEarly = Math.floor((new Date(c.amcEndDate).getTime() - runOut.getTime()) / DAY);
  if (daysEarly < MIN_DAYS_EARLY) return null;
  return { runOut, daysEarly, hoursPerMonth: perDay * 30 };
}

export function getClientHealth(c: HealthInput, now: Date = new Date()): ClientHealth {
  const usedPct = c.totalHours > 0 ? Math.round((c.usedHours / c.totalHours) * 100) : null;
  const daysLeft = c.amcEndDate ? daysBetween(todayInIndia(now), c.amcEndDate) : null;
  const overBy = c.totalHours > 0 && c.remainingHours < 0 ? formatHours(-c.remainingHours) : null;
  const base = { usedPct, daysLeft };

  if (c.status === "REMOVED") {
    return {
      ...base,
      level: "removed",
      label: "Not in Sheet",
      reason: "No longer in the Google Sheet. Its tasks are kept.",
      forecast: null,
    };
  }
  if (c.status === "EXPIRED") {
    const ended = c.amcEndDate ? `Ended ${formatDateShort(c.amcEndDate)}` : "AMC has ended";
    const since = c.afterEndHours > 0 ? `${formatHours(c.afterEndHours)} of work since then` : null;
    return {
      ...base,
      level: "expired",
      label: "Expired",
      reason: [ended, overBy && `${overBy} over the limit`, since].filter(Boolean).join(", "),
      forecast: null,
    };
  }
  if (c.totalHours <= 0) {
    return {
      ...base,
      level: "unset",
      label: "No hours set",
      reason: `${formatHours(c.usedHours)} used, but no AMC hours are allotted`,
      forecast: null,
    };
  }
  if (overBy) {
    return {
      ...base,
      level: "over",
      label: "Over limit",
      reason: `${overBy} over the ${formatHours(c.totalHours)} allotted`,
      forecast: null,
    };
  }
  if (c.remainingHours <= LOW_HOURS) {
    return {
      ...base,
      level: "low",
      label: "Low hours",
      reason: `Only ${formatHours(c.remainingHours)} left of ${formatHours(c.totalHours)}`,
      forecast: null,
    };
  }
  const forecast = getForecast(c, now);
  if (daysLeft !== null && daysLeft <= EXPIRING_DAYS) {
    return {
      ...base,
      level: "expiring",
      label: "Expiring soon",
      reason: `${daysLeft <= 0 ? "Ends today" : `Ends in ${plural(daysLeft, "day")}`}, ${formatHours(c.remainingHours)} unused`,
      forecast,
    };
  }
  return { ...base, level: "ok", label: "Active", reason: "On track", forecast };
}

/** Ready-to-paste note for the client. Nothing is sent automatically. */
export function buildReminderMessage(c: HealthInput, h: ClientHealth): string {
  const end = c.amcEndDate ? formatDateShort(c.amcEndDate) : null;
  const usage = `So far ${formatHours(c.usedHours)} of the ${formatHours(c.totalHours)} in your plan have been used.`;
  let body: string;
  if (h.level === "expired") {
    body = `Your AMC for ${c.name} ended${end ? ` on ${end}` : ""}. ${usage}\n\nWould you like us to renew it so support continues without a break?`;
  } else if (h.level === "expiring") {
    body = `Your AMC for ${c.name} ends on ${end}. ${usage}\n\nShall we go ahead with the renewal?`;
  } else if (h.level === "over") {
    body = `${usage} That is ${formatHours(-c.remainingHours)} over your AMC for ${c.name}.\n\nCan we discuss adding hours to cover the extra work and upcoming requests?`;
  } else {
    body = `${usage} You have ${formatHours(c.remainingHours)} left on your AMC for ${c.name}${end ? `, which runs until ${end}` : ""}.\n\nWould you like to add hours so upcoming work is not held up?`;
  }
  return `Hello,\n\n${body}\n\nRegards,\nTeam IKF`;
}
