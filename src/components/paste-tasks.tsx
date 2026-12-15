"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { btn, field } from "@/components/ui";
import { api, ClientItem, countLabel, errorText, formatDuration, LONG_TASK_MINS, ShowToast } from "@/lib/app-types";
import { formatMinutesToHours, todayInIndia } from "@/lib/date-utils";
import { ParsedTaskItem, parseSmartTasks } from "@/lib/smart-parser";

/** Dropdown value, and saved alias, for work that should not be logged. */
const SKIP = "__skip__";

const DRAFT_KEY = "amc.dailyNotesDraft";
const ALIAS_KEY = "amc.clientAliases";
const EDITS_KEY = "amc.previewEdits";

const SAMPLE =
  "03/12/2026\n- ador: Contact form bug fix (30 min)\n- advik: Homepage banner update\n- praj: Plugin compatibility check (1 hr)";

/** What the user changed on a row. `client` is a client id, SKIP, or "" for not chosen. */
interface RowEdit {
  date?: string;
  description?: string;
  durationMins?: number;
  client?: string;
}

interface Row extends ParsedTaskItem {
  key: string;
  skipped: boolean;
  edited: boolean;
}

function readStore<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(window.localStorage.getItem(key) || "{}") || {};
  } catch {
    return {};
  }
}

export function PasteTasks({
  clients,
  showToast,
  onSaved,
}: {
  clients: ClientItem[];
  showToast: ShowToast;
  onSaved: () => void;
}) {
  const [rawNote, setRawNote] = useState("");
  const [parsed, setParsed] = useState<ParsedTaskItem[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAliases(readStore<string>(ALIAS_KEY));
    setEdits(readStore<RowEdit>(EDITS_KEY));
    const saved = window.localStorage.getItem(DRAFT_KEY);
    if (saved) {
      setRawNote(saved);
      return;
    }
    api<{ dailyNotesDraft: string }>("/api/notes-sync")
      .then(({ dailyNotesDraft }) => dailyNotesDraft && setRawNote((now) => now || dailyNotesDraft))
      .catch(() => null);
  }, []);

  // Background refreshes hand over a new array each time; only re-read when the names change.
  const clientKey = clients.map((c) => `${c.id}:${c.name}`).join("|");
  useEffect(() => {
    const timer = setTimeout(
      () => setParsed(rawNote.trim() ? parseSmartTasks(rawNote, clients.map(({ id, name }) => ({ id, name })), 45) : []),
      300
    );
    return () => clearTimeout(timer);
  }, [rawNote, clientKey]);

  // Edits are kept against the original line, so they survive a reload or more text being added.
  // Saving the same notes twice then finds the same tasks instead of logging them again.
  const rows = useMemo<Row[]>(() => {
    const seen = new Map<string, number>();
    return parsed.map((p) => {
      const base = `${p.date}|${p.sourceName ?? p.clientId ?? ""}|${p.rawLine}`;
      const nth = (seen.get(base) || 0) + 1;
      seen.set(base, nth);
      const key = nth > 1 ? `${base}#${nth}` : base;
      const edit = edits[key] || {};
      const choice =
        edit.client ?? (p.clientId || (p.sourceName ? aliases[p.sourceName.toLowerCase()] : undefined) || "");
      const client = clients.find((c) => c.id === choice);
      return {
        ...p,
        key,
        date: edit.date ?? p.date,
        description: edit.description ?? p.description,
        durationMins: edit.durationMins ?? p.durationMins,
        isDefaultDuration: p.isDefaultDuration && edit.durationMins === undefined,
        clientId: client?.id ?? null,
        clientName: client?.name ?? p.sourceName ?? "Unmatched Client",
        matched: Boolean(client),
        skipped: choice === SKIP,
        edited: Object.keys(edit).length > 0,
      };
    });
  }, [parsed, edits, aliases, clientKey]);

  const ready = rows.filter((r) => r.clientId && !r.skipped);
  const unmatched = rows.filter((r) => !r.clientId && !r.skipped);
  const skipped = rows.filter((r) => r.skipped);

  const storeEdits = (next: Record<string, RowEdit>) => {
    setEdits(next);
    window.localStorage.setItem(EDITS_KEY, JSON.stringify(next));
  };
  const editRow = (key: string, patch: RowEdit) => storeEdits({ ...edits, [key]: { ...edits[key], ...patch } });

  const chooseClient = (row: Row, value: string) => {
    if (!row.sourceName) {
      editRow(row.key, { client: value });
      return;
    }
    // A name written in the notes: remember the choice for every row that uses it.
    const next = { ...aliases };
    if (value) next[row.sourceName.toLowerCase()] = value;
    else delete next[row.sourceName.toLowerCase()];
    setAliases(next);
    window.localStorage.setItem(ALIAS_KEY, JSON.stringify(next));
  };

  const updateNote = (text: string) => {
    setRawNote(text);
    window.localStorage.setItem(DRAFT_KEY, text);
  };

  const save = async () => {
    if (saving) return;
    if (unmatched.length > 0) {
      showToast(
        "err",
        `${countLabel(unmatched.length, "task")} still ${unmatched.length === 1 ? "needs" : "need"} a client. Choose one, or "Skip" to leave the task out.`
      );
      return;
    }
    const invalid = ready.find((r) => !r.description.trim() || !(r.durationMins > 0) || !r.date);
    if (invalid) {
      showToast("err", `Every task needs a date, a description and minutes. Check ${invalid.clientName}.`);
      return;
    }
    if (ready.length === 0) {
      showToast("err", "No tasks to save.");
      return;
    }
    setSaving(true);
    try {
      const { message } = await api<{ message?: string }>("/api/notes-sync", "POST", {
        rawNote,
        tasks: ready.map(({ key, clientId, date, description, durationMins }) => ({
          // Without a date in the notes the line alone does not say which day it belongs to.
          line: key.startsWith("|") ? `${date}${key}` : key,
          clientId,
          date,
          description,
          durationMins,
        })),
      });
      showToast("ok", message || "Saved changes!");
      onSaved();
    } catch (err) {
      showToast("err", errorText(err, "Failed to save tasks"));
    } finally {
      setSaving(false);
    }
  };

  const latestSave = useRef(save);
  latestSave.current = save;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        latestSave.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const today = todayInIndia();
  const cell = "w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-xs text-ink-800 hover:border-ink-300 focus:border-brand focus:bg-white";

  return (
    <section className="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-brand">Paste the day&apos;s notes</h2>
          <p className="text-xs text-ink-500">
            Clients and times are detected for you, even from short names. Tasks without a time count as 45 minutes.
          </p>
        </div>
        {rawNote ? (
          <button
            type="button"
            onClick={() => {
              setRawNote("");
              setParsed([]);
              storeEdits({});
              window.localStorage.removeItem(DRAFT_KEY);
            }}
            className={btn.secondary}
          >
            Clear
          </button>
        ) : (
          <button type="button" onClick={() => setRawNote(SAMPLE)} className={btn.secondary}>
            Load sample
          </button>
        )}
      </div>

      <textarea
        aria-label="Daily notes"
        rows={10}
        value={rawNote}
        onChange={(e) => updateNote(e.target.value)}
        placeholder={`Paste your Google Doc notes here...\n\nExample:\n03/12/2026\n- ador: Contact form bug fix (30 min)\n- advik: Homepage banner update`}
        className={`${field} w-full p-3 leading-relaxed`}
      />

      {rows.length > 0 && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
            <span>
              Detected: <strong>{rows.length}</strong>
            </span>
            <span className="text-emerald-700">
              Ready: <strong>{ready.length}</strong>
            </span>
            {unmatched.length > 0 && (
              <span className="text-amber-900">
                Need a client: <strong>{unmatched.length}</strong>
              </span>
            )}
            {skipped.length > 0 && (
              <span>
                Skipped: <strong>{skipped.length}</strong>
              </span>
            )}
            <span>
              Total time: <strong>{formatMinutesToHours(ready.reduce((s, r) => s + r.durationMins, 0))} hrs</strong>
            </span>
            <span className="text-ink-500 sm:ml-auto">Select any date, description or minutes to change it.</span>
          </div>

          <div className="mt-4 max-h-[60vh] overflow-auto rounded-lg border border-ink-200">
            <table className="w-full min-w-[46rem] text-left text-xs">
              <thead className="sticky top-0 z-[1] bg-ink-50 text-ink-500">
                <tr>
                  <th className="w-36 px-2 py-2 font-medium">Date</th>
                  <th className="w-56 px-2 py-2 font-medium">Client</th>
                  <th className="px-2 py-2 font-medium">Task</th>
                  <th className="w-40 px-2 py-2 font-medium">Minutes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((row) => {
                  const what = row.description.slice(0, 60);
                  return (
                    <tr key={row.key} className={`align-top ${row.skipped ? "opacity-60" : ""}`}>
                      <td className="px-1 py-2">
                        <input
                          type="date"
                          aria-label={`Date for: ${what}`}
                          value={row.date}
                          onChange={(e) => e.target.value && editRow(row.key, { date: e.target.value })}
                          className={`${cell} ${row.date ? "" : "!border-rose-400 !bg-rose-50"}`}
                        />
                        {!row.date && <p className="px-2 pt-1 font-medium text-rose-700">No such date in the notes. Choose one.</p>}
                        {row.date > today && <p className="px-2 pt-1 font-medium text-amber-900">This date is in the future</p>}
                      </td>
                      <td className="px-2 py-2">
                        <select
                          aria-label={`Client for: ${what}`}
                          value={row.skipped ? SKIP : row.clientId || ""}
                          onChange={(e) => chooseClient(row, e.target.value)}
                          className={`min-h-9 w-full rounded-lg border px-2 py-1 text-xs ${
                            row.skipped
                              ? "border-ink-200 bg-ink-50 text-ink-600"
                              : row.matched
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-amber-200 bg-amber-50 text-amber-900"
                          }`}
                        >
                          <option value="">Select a client</option>
                          <option value={SKIP}>Skip, do not log</option>
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {row.sourceName && <div className="mt-1 text-ink-500">In notes: {row.sourceName}</div>}
                      </td>
                      <td className="px-1 py-2">
                        <textarea
                          aria-label={`Task: ${what}`}
                          rows={Math.min(6, Math.max(1, Math.ceil(row.description.length / 60), row.description.split("\n").length))}
                          value={row.description}
                          onChange={(e) => editRow(row.key, { description: e.target.value })}
                          className={`${cell} resize-y leading-relaxed`}
                        />
                      </td>
                      <td className="px-1 py-2">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            aria-label={`Minutes for: ${what}`}
                            value={row.durationMins || ""}
                            onChange={(e) => editRow(row.key, { durationMins: Math.round(Number(e.target.value)) || 0 })}
                            className={`${cell} !w-20 !border-ink-200`}
                          />
                          {row.isDefaultDuration && <span className="text-ink-500">default</span>}
                          {row.edited && (
                            <button
                              type="button"
                              onClick={() => {
                                const { [row.key]: _, ...rest } = edits;
                                storeEdits(rest);
                              }}
                              aria-label={`Undo changes to: ${what}`}
                              title="Undo changes to this row"
                              className={btn.icon}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {row.isDefaultDuration && row.ignoredTime && (
                          <p className="px-1 pt-1 text-ink-600">“{row.ignoredTime}” was read as part of the task</p>
                        )}
                        {row.durationMins > LONG_TASK_MINS && (
                          <span className="mt-1 flex items-start gap-1 px-1 font-medium text-amber-900">
                            <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {formatDuration(row.durationMins)}, check the unit
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex justify-end">
            <button onClick={save} disabled={saving} title="Ctrl+S" className={btn.primary}>
              {saving ? "Saving…" : `Save ${countLabel(ready.length, "task")}`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
