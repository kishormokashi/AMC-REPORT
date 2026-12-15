"use client";

import React, { useEffect, useId, useRef } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert, CircleHelp, Clock, X } from "lucide-react";
import type { ToastAction } from "@/lib/app-types";
import type { ClientHealth, HealthLevel } from "@/lib/client-health";

const btnBase =
  "inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50";

export const btn = {
  primary: `${btnBase} bg-brand-gradient text-white hover:opacity-90`,
  secondary: `${btnBase} border border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50`,
  soft: `${btnBase} bg-lavender text-brand hover:bg-ink-200`,
  danger: `${btnBase} bg-rose-700 text-white hover:bg-rose-800`,
  icon: "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-400 transition hover:bg-lavender hover:text-brand",
};

export const field =
  "min-h-9 rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-800 placeholder:text-ink-400 focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/25";

export const card = "rounded-xl border border-ink-200 bg-white";

/** Native modal dialog: traps focus, closes on Escape, returns focus to the opener. */
export function Modal({
  title,
  description,
  actions,
  size = "max-w-lg",
  closeOnBackdrop = true,
  onClose,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  size?: string;
  closeOnBackdrop?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    opener.current ??= document.activeElement as HTMLElement | null;
    if (ref.current && !ref.current.open) ref.current.showModal();
    return () => opener.current?.focus?.();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl bg-white p-0 text-sm text-ink-700 shadow-2xl open:flex ${size}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="break-words text-base font-semibold text-brand">
            {title}
          </h2>
          {description && <div className="mt-1 text-xs text-ink-500">{description}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={`${btn.icon} order-2 sm:order-3`}>
          <X className="h-5 w-5" />
        </button>
        {actions && <div className="order-3 flex w-full flex-wrap gap-2 sm:order-2 sm:w-auto">{actions}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}

export interface ToastMessage {
  id: number;
  type: "ok" | "err";
  text: string;
  action?: ToastAction;
}

/** A popover, so it also shows above an open modal. Errors stay up longer. */
export function Toast({ toast, onDone }: { toast: ToastMessage; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    ref.current?.showPopover?.();
    const timer = setTimeout(() => done.current(), toast.action ? 12000 : toast.type === "err" ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const Icon = toast.type === "ok" ? CheckCircle2 : CircleAlert;
  return (
    <div
      ref={ref}
      popover="manual"
      role={toast.type === "err" ? "alert" : "status"}
      className={`fixed inset-auto bottom-5 right-5 m-0 w-[min(24rem,calc(100vw-2.5rem))] rounded-xl border bg-white p-4 text-sm text-ink-800 shadow-xl ${
        toast.type === "ok" ? "border-emerald-300" : "border-rose-300"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <Icon
          aria-hidden
          className={`mt-0.5 h-4 w-4 shrink-0 ${toast.type === "ok" ? "text-emerald-700" : "text-rose-700"}`}
        />
        <span className="min-w-0 flex-1 break-words">{toast.text}</span>
        {toast.action && (
          <button
            onClick={() => {
              done.current();
              toast.action?.run();
            }}
            className={`${btn.soft} -my-1.5 shrink-0`}
          >
            {toast.action.label}
          </button>
        )}
      </div>
    </div>
  );
}

const levelStyle: Record<HealthLevel, { cls: string; Icon: typeof Clock }> = {
  over: { cls: "bg-rose-50 text-rose-800", Icon: CircleAlert },
  expired: { cls: "bg-rose-50 text-rose-800", Icon: CircleAlert },
  low: { cls: "bg-amber-50 text-amber-900", Icon: AlertTriangle },
  expiring: { cls: "bg-amber-50 text-amber-900", Icon: Clock },
  unset: { cls: "bg-ink-100 text-ink-700", Icon: CircleHelp },
  removed: { cls: "bg-ink-100 text-ink-700", Icon: CircleHelp },
  ok: { cls: "bg-emerald-50 text-emerald-800", Icon: CheckCircle2 },
};

export function HealthBadge({ health }: { health: ClientHealth }) {
  const { cls, Icon } = levelStyle[health.level];
  return (
    <span
      title={health.reason}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}
    >
      <Icon aria-hidden className="h-3.5 w-3.5" />
      {health.label}
    </span>
  );
}

export function UsageBar({ pct, className = "" }: { pct: number | null; className?: string }) {
  const value = pct ?? 0;
  const fill = value > 100 ? "bg-rose-600" : value >= 90 ? "bg-amber-500" : "bg-brand";
  return (
    <div aria-hidden className={`h-2 overflow-hidden rounded-full bg-ink-100 ${className}`}>
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.min(100, value)}%` }} />
    </div>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-ink-100 ${className}`} />;
}
