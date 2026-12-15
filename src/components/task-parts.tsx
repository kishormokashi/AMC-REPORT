"use client";

import React, { useState } from "react";
import { Copy, Edit3, Trash2 } from "lucide-react";
import { btn, field, Modal } from "@/components/ui";
import {
  api,
  AUTO_SOURCE,
  ClientItem,
  errorText,
  formatDuration,
  LONG_TASK_MINS,
  ShowToast,
  TaskItem,
} from "@/lib/app-types";
import { toLocalIsoDate } from "@/lib/date-utils";

export function TaskRow({
  task,
  isAdmin,
  selected,
  onSelect,
  onCopy,
  onEdit,
  onDelete,
}: {
  task: TaskItem;
  isAdmin: boolean;
  selected?: boolean;
  /** Shows a checkbox. Not offered for auto-maintenance tasks. */
  onSelect?: (task: TaskItem) => void;
  onCopy: (task: TaskItem) => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
}) {
  const auto = task.source === AUTO_SOURCE;
  return (
    <li
      className={`flex flex-wrap items-start justify-between gap-x-2 rounded-lg px-2 py-1 sm:flex-nowrap ${
        selected ? "bg-lavender" : "hover:bg-ink-50"
      }`}
    >
      {onSelect && (
        <span className="flex h-9 w-6 shrink-0 items-center">
          {!auto && (
            <input
              type="checkbox"
              checked={Boolean(selected)}
              onChange={() => onSelect(task)}
              aria-label={`Select task: ${task.description.slice(0, 60)}`}
              className="h-4 w-4 accent-brand"
            />
          )}
        </span>
      )}
      <span className="min-w-0 flex-1 whitespace-pre-line break-words py-2">
        {task.description}
        {auto && (
          <span className="ml-2 whitespace-nowrap rounded bg-ink-100 px-1.5 py-0.5 text-xs text-ink-600">Auto</span>
        )}
      </span>
      <div className="flex w-full shrink-0 items-center justify-end gap-0.5 sm:w-auto">
        <span className="whitespace-nowrap px-2 text-xs text-ink-600">{formatDuration(task.durationMins)}</span>
        <button onClick={() => onCopy(task)} className={btn.icon} aria-label="Copy task" title="Copy task">
          <Copy className="h-4 w-4" />
        </button>
        {isAdmin && (
          <>
            <button onClick={() => onEdit(task)} className={btn.icon} aria-label="Edit task" title="Edit task">
              <Edit3 className="h-4 w-4" />
            </button>
            <button
              onClick={() => onDelete(task)}
              className={`${btn.icon} hover:!bg-rose-50 hover:!text-rose-700`}
              aria-label="Delete task"
              title="Delete task"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Adds a task, or edits one when `task` is given. */
export function TaskFormModal({
  task,
  clientId: initialClientId = "",
  clients,
  showToast,
  onSaved,
  onClose,
}: {
  task?: TaskItem;
  clientId?: string;
  clients: ClientItem[];
  showToast: ShowToast;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState(task?.clientId || initialClientId);
  const [date, setDate] = useState(task ? String(task.date).slice(0, 10) : toLocalIsoDate(new Date()));
  const [mins, setMins] = useState(String(task?.durationMins ?? 45));
  const [description, setDescription] = useState(task?.description || "");
  const [saving, setSaving] = useState(false);
  const auto = task?.source === AUTO_SOURCE;

  const client = clients.find((c) => c.id === clientId);
  const outside =
    client && date
      ? client.amcEndDate && date > client.amcEndDate.slice(0, 10)
        ? "after this client's AMC ended"
        : client.amcStartDate && date < client.amcStartDate.slice(0, 10)
          ? "before this client's AMC started"
          : null
      : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = description.trim();
    if (!text) return;
    setSaving(true);
    try {
      const values = { clientId, date, description: text, durationMins: Number(mins) };
      if (task) await api(`/api/tasks/${task.id}`, "PATCH", auto ? { ...values, clientId: undefined } : values);
      else await api("/api/tasks", "POST", { ...values, source: "MANUAL" });
      showToast("ok", task ? "Task updated." : `Task added to ${client?.name}.`);
      onSaved();
      onClose();
    } catch (err) {
      showToast("err", errorText(err, "Could not save the task."));
      setSaving(false);
    }
  };

  return (
    <Modal title={task ? "Edit task" : "Add a task"} closeOnBackdrop={false} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <label className="block text-xs font-medium text-ink-600">
          Client
          <select
            required
            disabled={auto}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className={`${field} mt-1 block w-full font-normal disabled:bg-ink-50`}
          >
            <option value="">Select a client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-ink-600">
            Date
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${field} mt-1 block w-full font-normal`}
            />
          </label>
          <label className="text-xs font-medium text-ink-600">
            Minutes
            <input
              type="number"
              min={1}
              step={1}
              required
              value={mins}
              onChange={(e) => setMins(e.target.value)}
              className={`${field} mt-1 block w-full font-normal`}
            />
          </label>
        </div>
        {(outside || Number(mins) > LONG_TASK_MINS) && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {outside && `This date is ${outside}, so the time will not count towards its used hours. `}
            {Number(mins) > LONG_TASK_MINS && `${formatDuration(Number(mins))} is long for one task. Check the minutes.`}
          </p>
        )}
        <label className="block text-xs font-medium text-ink-600">
          Description
          <textarea
            rows={4}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={`${field} mt-1 block w-full font-normal`}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={btn.primary}>
            {saving ? "Saving…" : task ? "Save changes" : "Add task"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Contact email and private notes. Hours and dates belong to the Google Sheet. */
export function ClientDetailsModal({
  client,
  showToast,
  onSaved,
  onClose,
}: {
  client: ClientItem;
  showToast: ShowToast;
  onSaved: (details: { contactEmail: string | null; notes: string | null }) => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState(client.contactEmail || "");
  const [notes, setNotes] = useState(client.notes || "");
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api<{ contactEmail: string | null; notes: string | null }>(
        `/api/clients/${client.id}`,
        "PATCH",
        { contactEmail: email, notes }
      );
      showToast("ok", "Client details saved.");
      onSaved(saved);
      onClose();
    } catch (err) {
      showToast("err", errorText(err, "Could not save the client."));
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Details for ${client.name}`}
      description="Change hours and AMC dates in the Google Sheet, then sync. Only admins see what you enter here."
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={save} className="space-y-4">
        <label className="block text-xs font-medium text-ink-600">
          Contact email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${field} mt-1 block w-full font-normal`}
          />
        </label>
        <label className="block text-xs font-medium text-ink-600">
          Notes
          <textarea
            rows={5}
            maxLength={5000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Renewal status, contact person, anything to remember"
            className={`${field} mt-1 block w-full font-normal`}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={btn.primary}>
            {saving ? "Saving…" : "Save details"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
