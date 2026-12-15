"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Calendar, FileSpreadsheet, Plus, Trash2, X } from "lucide-react";
import { TaskRow } from "@/components/task-parts";
import { btn, card, field, Modal, Skeleton } from "@/components/ui";
import {
  api,
  AUTO_SOURCE,
  ClientItem,
  countLabel,
  fetchAllTasks,
  errorText,
  formatDuration,
  NO_FILTERS,
  ShowToast,
  TaskFilters,
  TaskItem,
} from "@/lib/app-types";
import { formatDateShort, formatMinutesToHours, toLocalIsoDate } from "@/lib/date-utils";
import { exportTaskListExcel } from "@/lib/export-reports";

const STEP = 100;
const MAX_SHOWN = 1000;
const MAX_BULK = 200;

function toQuery(filters: TaskFilters, extra: Record<string, string | number>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value !== "") params.set(key, String(value));
  }
  return `/api/tasks?${params}`;
}

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toLocalIsoDate(d);
};

export function TaskLog({
  clients,
  isAdmin,
  filters,
  onFilters,
  refreshKey,
  onChanged,
  onOpenClient,
  onCopy,
  onAdd,
  onEdit,
  onDelete,
  showToast,
}: {
  clients: ClientItem[];
  isAdmin: boolean;
  filters: TaskFilters;
  onFilters: (filters: TaskFilters) => void;
  refreshKey: number;
  onChanged: () => void;
  onOpenClient: (client: ClientItem) => void;
  onCopy: (task: TaskItem) => void;
  onAdd: (clientId: string) => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
  showToast: ShowToast;
}) {
  const [search, setSearch] = useState(filters.q);
  const [limit, setLimit] = useState(STEP);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [total, setTotal] = useState<{ count: number; mins: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filterKey = JSON.stringify(filters);

  const change = (patch: Partial<TaskFilters>) => {
    setLimit(STEP);
    setSelected(new Set());
    onFilters({ ...filters, q: search.trim(), ...patch });
  };

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const timer = setTimeout(() => change({}), 350);
    return () => clearTimeout(timer);
  }, [search, filterKey]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    api<{ tasks: TaskItem[]; total: { count: number; mins: number } }>(toQuery(filters, { limit, summary: 1 }))
      .then((res) => {
        if (!current) return;
        setTasks(res.tasks);
        setTotal(res.total);
        setFailed(false);
        const ids = new Set(res.tasks.map((t) => t.id));
        setSelected((prev) => new Set([...prev].filter((id) => ids.has(id))));
      })
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [filterKey, limit, refreshKey]);

  const days = useMemo(() => {
    const byDay = new Map<string, Map<string, TaskItem[]>>();
    for (const t of tasks) {
      const day = String(t.date).slice(0, 10);
      const groups = byDay.get(day) || new Map<string, TaskItem[]>();
      groups.set(t.clientId, [...(groups.get(t.clientId) || []), t]);
      byDay.set(day, groups);
    }
    return [...byDay].map(([day, groups]) => ({ day, groups: [...groups.values()] }));
  }, [tasks]);

  const minutes = (list: TaskItem[]) => list.reduce((s, t) => s + t.durationMins, 0);
  const selectable = tasks.filter((t) => t.source !== AUTO_SOURCE).slice(0, MAX_BULK);
  const chosen = tasks.filter((t) => selected.has(t.id));
  const allSelected = selectable.length > 0 && selectable.every((t) => selected.has(t.id));
  const filtered = filterKey !== JSON.stringify(NO_FILTERS);

  const toggle = (task: TaskItem) => {
    if (!selected.has(task.id) && selected.size >= MAX_BULK) {
      showToast("err", `You can change up to ${MAX_BULK} tasks at a time.`);
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(task.id)) next.add(task.id);
      return next;
    });
  };

  const undoMove = async (moved: TaskItem[]) => {
    const byClient = new Map<string, string[]>();
    for (const t of moved) byClient.set(t.clientId, [...(byClient.get(t.clientId) || []), t.id]);
    try {
      for (const [clientId, ids] of byClient) await api("/api/tasks", "PATCH", { ids, clientId });
      showToast("ok", `${countLabel(moved.length, "task")} moved back.`);
    } catch (err) {
      showToast("err", errorText(err, "Could not undo the move."));
    }
    onChanged();
  };

  const move = async () => {
    const client = clients.find((c) => c.id === moveTo);
    const moving = chosen.filter((t) => t.clientId !== moveTo);
    if (!client) return;
    if (moving.length === 0) {
      showToast("err", `These tasks already belong to ${client.name}.`);
      return;
    }
    setBusy(true);
    try {
      const { count } = await api<{ count: number }>("/api/tasks", "PATCH", {
        ids: moving.map((t) => t.id),
        clientId: moveTo,
      });
      showToast("ok", `${countLabel(count, "task")} moved to ${client.name}.`, {
        label: "Undo",
        run: () => undoMove(moving),
      });
      setSelected(new Set());
      setMoveTo("");
      onChanged();
    } catch (err) {
      showToast("err", errorText(err, "Could not move the tasks."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const { count } = await api<{ count: number }>("/api/tasks", "DELETE", { ids: chosen.map((t) => t.id) });
      showToast("ok", `${countLabel(count, "task")} deleted.`);
      setSelected(new Set());
      setConfirmDelete(false);
      onChanged();
    } catch (err) {
      showToast("err", errorText(err, "Could not delete the tasks."));
    } finally {
      setBusy(false);
    }
  };

  const exportAll = async () => {
    setExporting(true);
    try {
      const all = await fetchAllTasks(toQuery(filters, {}).split("?")[1]);
      exportTaskListExcel(all);
      showToast("ok", `${countLabel(all.length, "task")} exported to Excel.`);
    } catch (err) {
      showToast("err", errorText(err, "Could not export the tasks."));
    } finally {
      setExporting(false);
    }
  };

  const quickRanges = [
    { label: "Today", from: daysAgo(0), to: daysAgo(0) },
    { label: "Yesterday", from: daysAgo(1), to: daysAgo(1) },
    { label: "Last 7 days", from: daysAgo(6), to: daysAgo(0) },
    { label: "This month", from: `${daysAgo(0).slice(0, 8)}01`, to: daysAgo(0) },
  ];
  const label = "text-xs font-medium text-ink-600";

  return (
    <section className="space-y-4">
      <div className={`${card} space-y-3 p-4 sm:p-5`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <label className={`${label} col-span-2`}>
            Search all tasks
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Task text or client"
              className={`${field} mt-1 block w-full font-normal`}
            />
          </label>
          <label className={label}>
            Client
            <select
              value={filters.clientId}
              onChange={(e) => change({ clientId: e.target.value })}
              className={`${field} mt-1 block w-full font-normal`}
            >
              <option value="">All clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Type
            <select
              value={filters.source}
              onChange={(e) => change({ source: e.target.value })}
              className={`${field} mt-1 block w-full font-normal`}
            >
              <option value="">All types</option>
              <option value="SMART_PASTE">From pasted notes</option>
              <option value="MANUAL">Added by hand</option>
              <option value={AUTO_SOURCE}>Auto maintenance</option>
            </select>
          </label>
          <label className={label}>
            From
            <input
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => change({ from: e.target.value })}
              className={`${field} mt-1 block w-full font-normal`}
            />
          </label>
          <label className={label}>
            To
            <input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => change({ to: e.target.value })}
              className={`${field} mt-1 block w-full font-normal`}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {quickRanges.map((r) => {
            const on = filters.from === r.from && filters.to === r.to;
            return (
              <button
                key={r.label}
                onClick={() => change(on ? { from: "", to: "" } : { from: r.from, to: r.to })}
                aria-pressed={on}
                className={on ? btn.primary : btn.secondary}
              >
                {r.label}
              </button>
            );
          })}
          {filtered && (
            <button
              onClick={() => {
                setSearch("");
                change(NO_FILTERS);
              }}
              className={btn.soft}
            >
              <X aria-hidden className="h-3.5 w-3.5" />
              Clear filters
            </button>
          )}
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <p role="status" className="text-xs text-ink-600">
              {total ? `${countLabel(total.count, "task")}, ${formatMinutesToHours(total.mins)} hrs` : "Loading…"}
            </p>
            <button onClick={exportAll} disabled={exporting || !total?.count} className={btn.secondary}>
              <FileSpreadsheet aria-hidden className="h-4 w-4 text-emerald-700" />
              {exporting ? "Exporting…" : "Excel"}
            </button>
            {isAdmin && (
              <button onClick={() => onAdd(filters.clientId)} className={btn.primary}>
                <Plus aria-hidden className="h-4 w-4" />
                Add task
              </button>
            )}
          </div>
        </div>
      </div>

      {isAdmin && selectable.length > 0 && (
        <div
          className={`${card} sticky top-[72px] z-[5] flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5 ${
            chosen.length ? "!border-brand/40 shadow-md" : ""
          }`}
        >
          <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-ink-700">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((t) => t.id)))}
              className="h-4 w-4 accent-brand"
            />
            {chosen.length
              ? `${countLabel(chosen.length, "task")} selected, ${formatDuration(minutes(chosen))}`
              : `Select ${selectable.length === MAX_BULK ? "the first " : "all "}${selectable.length} shown`}
          </label>
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <select
                aria-label="Move selected tasks to"
                value={moveTo}
                onChange={(e) => setMoveTo(e.target.value)}
                className={`${field} max-w-56`}
              >
                <option value="">Move to client…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button onClick={move} disabled={busy || !moveTo} className={btn.primary}>
                Move
                <ArrowRight aria-hidden className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => setConfirmDelete(true)} disabled={busy} className={btn.secondary}>
                <Trash2 aria-hidden className="h-4 w-4 text-rose-700" />
                Delete
              </button>
              <button onClick={() => setSelected(new Set())} className={btn.secondary}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {failed && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-900"
        >
          Could not load these tasks.
          <button onClick={onChanged} className={btn.secondary}>
            Try again
          </button>
        </div>
      )}

      <div className={`space-y-4 transition-opacity ${loading && tasks.length ? "opacity-60" : ""}`}>
        {days.map(({ day, groups }) => {
          const dayTasks = groups.flat();
          return (
            <section key={day} className={`${card} p-4 sm:p-5`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3">
                <h2 className="inline-flex items-center gap-2 text-base font-semibold text-brand">
                  <Calendar aria-hidden className="h-4 w-4 text-brand-end" />
                  {formatDateShort(day)}
                </h2>
                <span className="text-xs text-ink-500">
                  {countLabel(groups.length, "client")}, {countLabel(dayTasks.length, "task")},{" "}
                  {formatMinutesToHours(minutes(dayTasks))} hrs
                </span>
              </div>
              <div className="space-y-5">
                {groups.map((items) => {
                  const client = clients.find((c) => c.id === items[0].clientId);
                  return (
                    <div key={items[0].clientId}>
                      <h3 className="mb-1 flex items-center justify-between gap-3 px-2">
                        <button
                          onClick={() => client && onOpenClient(client)}
                          className="text-left font-semibold text-ink-800 hover:text-brand hover:underline"
                        >
                          {items[0].client?.name || "Unknown"}
                        </button>
                        <span className="shrink-0 text-xs text-ink-500">Total {formatDuration(minutes(items))}</span>
                      </h3>
                      <ul className="space-y-0.5">
                        {items.map((t) => (
                          <TaskRow
                            key={t.id}
                            task={t}
                            isAdmin={isAdmin}
                            selected={selected.has(t.id)}
                            onSelect={isAdmin ? toggle : undefined}
                            onCopy={onCopy}
                            onEdit={onEdit}
                            onDelete={onDelete}
                          />
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {loading && tasks.length === 0 && <Skeleton className="h-60 w-full" />}
      {!loading && !failed && tasks.length === 0 && (
        <p className={`${card} px-5 py-14 text-center text-ink-500`}>
          {filtered ? "No tasks match these filters." : "No tasks logged yet."}
        </p>
      )}
      {total && tasks.length < total.count && tasks.length > 0 && (
        <div className="flex flex-col items-center gap-2 text-xs text-ink-500">
          Showing {tasks.length} of {total.count.toLocaleString("en-IN")}.
          {limit < MAX_SHOWN ? (
            <button
              disabled={loading}
              onClick={() => setLimit((n) => Math.min(MAX_SHOWN, n + STEP))}
              className={btn.secondary}
            >
              {loading ? "Loading…" : "Load more tasks"}
            </button>
          ) : (
            " Use the filters to narrow the list, or export to Excel to get all of them."
          )}
        </div>
      )}

      {confirmDelete && (
        <Modal
          title={`Delete ${countLabel(chosen.length, "task")}?`}
          size="max-w-md"
          onClose={() => setConfirmDelete(false)}
        >
          <p className="text-ink-600">
            This removes {formatDuration(minutes(chosen))} of logged work from{" "}
            {countLabel(new Set(chosen.map((t) => t.clientId)).size, "client")}. It can&apos;t be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setConfirmDelete(false)} className={btn.secondary}>
              Keep tasks
            </button>
            <button onClick={remove} disabled={busy} className={btn.danger}>
              {busy ? "Deleting…" : "Delete tasks"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
