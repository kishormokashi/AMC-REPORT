"use client";

import { useEffect, useMemo, useState } from "react";
import { btn, card, Skeleton } from "@/components/ui";
import { api, ClientItem, countLabel } from "@/lib/app-types";
import { formatDateShort, toLocalIsoDate } from "@/lib/date-utils";

interface Bucket {
  mins: number;
  count: number;
}

interface Activity {
  from: string;
  to: string;
  total: Bucket;
  previous: Bucket;
  days: (Bucket & { date: string })[];
  clients: (Bucket & { id: string })[];
}

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

const hrs = (mins: number) => Number((mins / 60).toFixed(1)).toLocaleString("en-IN");
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function ActivityCard({
  clients,
  refreshKey,
  onOpenRange,
  onOpenClient,
}: {
  clients: ClientItem[];
  refreshKey: number;
  onOpenRange: (from: string, to: string) => void;
  onOpenClient: (client: ClientItem) => void;
}) {
  const [range, setRange] = useState<Range>(7);
  const [data, setData] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem("amc.activityRange")) as Range;
    if (RANGES.includes(saved)) setRange(saved);
  }, []);

  useEffect(() => {
    let current = true;
    api<Activity>(`/api/activity?days=${range}&to=${toLocalIsoDate(new Date())}`)
      .then((res) => {
        if (!current) return;
        setData(res);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [range, refreshKey, retry]);

  // 90 daily bars are unreadable, so the long view groups by week, ending today.
  const bars = useMemo(() => {
    if (!data) return [];
    const size = data.days.length > 31 ? 7 : 1;
    const out: (Bucket & { from: string; to: string })[] = [];
    for (let end = data.days.length; end > 0; end -= size) {
      const part = data.days.slice(Math.max(0, end - size), end);
      out.unshift({
        from: part[0].date,
        to: part[part.length - 1].date,
        mins: part.reduce((s, d) => s + d.mins, 0),
        count: part.reduce((s, d) => s + d.count, 0),
      });
    }
    return out;
  }, [data]);

  const ready = data && data.days.length === range;
  const max = Math.max(60, ...bars.map((b) => b.mins));
  const labelEvery = bars.length > 14 ? 5 : bars.length > 7 ? 2 : 1;
  const change =
    data && data.previous.mins > 0
      ? Math.round(((data.total.mins - data.previous.mins) / data.previous.mins) * 100)
      : null;
  const top = (data?.clients || [])
    .map((c) => ({ ...c, client: clients.find((x) => x.id === c.id) }))
    .filter((c): c is typeof c & { client: ClientItem } => Boolean(c.client))
    .slice(0, 6);

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-brand">Work logged</h2>
          <p className="mt-0.5 text-xs text-ink-500" role="status">
            {ready
              ? `${hrs(data.total.mins)} hrs across ${countLabel(data.total.count, "task")}${
                  change === null
                    ? ""
                    : change === 0
                      ? `, same as the ${range} days before`
                      : `, ${Math.abs(change)}% ${change > 0 ? "more" : "less"} hours than the ${range} days before`
                }`
              : failed
                ? "Could not load."
                : "Loading…"}
          </p>
        </div>
        <div role="group" aria-label="Chart period" className="inline-flex gap-1 rounded-lg border border-ink-200 p-1">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => {
                setRange(r);
                window.localStorage.setItem("amc.activityRange", String(r));
              }}
              aria-pressed={range === r}
              className={`min-h-8 rounded-md px-3 text-xs font-medium transition ${
                range === r ? "bg-brand text-white" : "text-ink-600 hover:bg-lavender"
              }`}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>

      {failed && !ready ? (
        <div className="py-12 text-center">
          <button onClick={() => setRetry((n) => n + 1)} className={btn.secondary}>
            Try again
          </button>
        </div>
      ) : !ready ? (
        <Skeleton className="mt-5 h-56 w-full" />
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div className="flex h-56 items-stretch gap-0.5 sm:gap-1">
              {bars.map((b, i) => {
                const single = b.from === b.to;
                const label = single ? formatDateShort(b.from) : `${shortDay(b.from)} to ${shortDay(b.to)}`;
                const last = bars.length - 1;
                const edge = i < bars.length * 0.2 ? "left-0" : i > bars.length * 0.8 ? "right-0" : "left-1/2 -translate-x-1/2";
                return (
                  <button
                    key={b.from}
                    onClick={() => onOpenRange(b.from, b.to)}
                    aria-label={`${label}: ${hrs(b.mins)} hours, ${countLabel(b.count, "task")}. Open in task log`}
                    className="group relative flex min-w-0 flex-1 flex-col rounded-md hover:bg-ink-50"
                  >
                    <span
                      aria-hidden
                      className={`pointer-events-none absolute -top-4 z-10 hidden whitespace-nowrap rounded-md bg-ink-800 px-2 py-1 text-xs text-white group-hover:block group-focus-visible:block ${edge}`}
                    >
                      {label}: {hrs(b.mins)} hrs, {countLabel(b.count, "task")}
                    </span>
                    <span aria-hidden className="relative block w-full flex-1 border-b border-ink-300">
                      <span
                        className="absolute bottom-0 left-1/2 w-full max-w-6 -translate-x-1/2 rounded-t bg-brand group-hover:bg-brand-end"
                        style={{ height: b.mins > 0 ? `${Math.max(1.5, (b.mins / max) * 82)}%` : 0 }}
                      >
                        {bars.length <= 14 && b.mins > 0 && (
                          <span className="absolute bottom-full left-1/2 -translate-x-1/2 pb-1 text-xs text-ink-600">
                            {hrs(b.mins)}
                          </span>
                        )}
                      </span>
                    </span>
                    <span aria-hidden className="relative block h-6 w-full text-xs text-ink-500">
                      {(last - i) % labelEvery === 0 && (
                        <span
                          className={`absolute left-1/2 top-1.5 -translate-x-1/2 whitespace-nowrap ${
                            i === last ? "font-semibold text-brand" : ""
                          }`}
                        >
                          {i === last
                            ? single
                              ? "Today"
                              : "Now"
                            : range === 7
                              ? new Date(`${b.from}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" })
                              : shortDay(b.from)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-ink-500">
              Hours per {range > 31 ? "week" : "day"}. Select a bar to see its tasks.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-medium text-ink-600">Most time spent on</h3>
            {top.length === 0 ? (
              <p className="py-10 text-center text-ink-500">No work logged in this period.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {top.map(({ client, mins, count }) => (
                  <li key={client.id}>
                    <button
                      onClick={() => onOpenClient(client)}
                      className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-ink-50"
                    >
                      <span className="flex justify-between gap-3 text-xs">
                        <span className="truncate font-medium text-ink-800">{client.name}</span>
                        <span className="shrink-0 text-ink-600">
                          {hrs(mins)} hrs, {countLabel(count, "task")}
                        </span>
                      </span>
                      <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink-100">
                        <span
                          className="block h-full rounded-full bg-brand"
                          style={{ width: `${Math.max(1, (mins / top[0].mins) * 100)}%` }}
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
