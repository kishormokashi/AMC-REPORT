"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

export interface Command {
  id: string;
  label: string;
  hint: string;
  icon?: React.ReactNode;
  run: () => void;
}

/** Ctrl/Cmd+K search across pages, actions and clients. */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    opener.current ??= document.activeElement as HTMLElement | null;
    if (ref.current && !ref.current.open) ref.current.showModal();
    return () => opener.current?.focus?.();
  }, []);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands
      .filter((c) => words.every((w) => `${c.label} ${c.hint}`.toLowerCase().includes(w)))
      .slice(0, 50);
  }, [commands, query]);

  useEffect(() => {
    document.getElementById(`cmd-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active]);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-label="Search clients and pages"
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="mx-auto mt-[12dvh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-2xl bg-white p-0 text-sm text-ink-700 shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b border-ink-100 px-4">
        <Search aria-hidden className="h-4 w-4 shrink-0 text-ink-400" />
        <input
          autoFocus
          role="combobox"
          aria-label="Search clients and pages"
          aria-expanded="true"
          aria-controls="cmd-list"
          aria-activedescendant={results.length ? `cmd-${active}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search clients, pages, or try “over limit”"
          className="min-h-14 w-full bg-transparent text-base text-ink-800 outline-none placeholder:text-ink-400"
        />
      </div>
      <ul id="cmd-list" role="listbox" aria-label="Results" className="max-h-[50dvh] overflow-y-auto p-2">
        {results.map((c, i) => (
          <li
            key={c.id}
            id={`cmd-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => setActive(i)}
            onClick={() => choose(c)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${i === active ? "bg-lavender text-brand" : ""}`}
          >
            <span aria-hidden className="shrink-0 text-brand">
              {c.icon}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
            <span className="shrink-0 text-xs text-ink-500">{c.hint}</span>
          </li>
        ))}
      </ul>
      {results.length === 0 && (
        <p className="px-4 pb-6 pt-2 text-center text-ink-500">Nothing matches “{query}”.</p>
      )}
    </dialog>
  );
}
