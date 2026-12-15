import { formatMinutesToHours } from "./date-utils";

export interface ClientItem {
  id: string;
  name: string;
  amcStartDate: string | null;
  amcEndDate: string | null;
  totalHours: number;
  usedMinutes: number;
  usedHours: number;
  remainingHours: number;
  /** Work logged after the AMC end date. Not part of usedHours. */
  afterEndHours: number;
  status: string;
  contactEmail: string | null;
  notes: string | null;
  taskCount: number;
}

export interface TaskItem {
  id: string;
  clientId: string;
  date: string;
  description: string;
  durationMins: number;
  source: string;
  client: { id: string; name: string };
}

export interface TaskFilters {
  q: string;
  clientId: string;
  from: string;
  to: string;
  source: string;
}

export const NO_FILTERS: TaskFilters = { q: "", clientId: "", from: "", to: "", source: "" };

/** Logged by the monthly job, once per client and month. */
export const AUTO_SOURCE = "AUTO_MAINTENANCE";

/** A single task longer than a working day is usually minutes typed as hours. */
export const LONG_TASK_MINS = 8 * 60;

/**
 * A deleted maintenance task. The row stays, hidden everywhere, so the monthly job knows not to
 * add it again.
 */
export const DELETED_AUTO_SOURCE = "AUTO_MAINTENANCE_DELETED";

export interface ToastAction {
  label: string;
  run: () => void;
}

export type ShowToast = (type: "ok" | "err", text: string, action?: ToastAction) => void;

export const formatDuration = (mins: number) =>
  mins >= 60 ? `${formatMinutesToHours(mins)} hrs` : `${mins} min`;

export const countLabel = (n: number, word: string) =>
  `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

/** Calls the API and throws the server's own error message when it fails. */
export async function api<T = Record<string, unknown>>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

export const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

/** Every task that matches the query string, however many there are. */
export async function fetchAllTasks(query: string): Promise<TaskItem[]> {
  const all: TaskItem[] = [];
  for (;;) {
    const params = new URLSearchParams(query);
    params.set("limit", "1000");
    params.set("offset", String(all.length));
    const { tasks } = await api<{ tasks: TaskItem[] }>(`/api/tasks?${params}`);
    all.push(...tasks);
    if (tasks.length < 1000) return all;
  }
}
