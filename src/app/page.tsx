"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Copy,
  Edit3,
  FileSpreadsheet,
  FileText,
  Hourglass,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  StickyNote,
  TrendingUp,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { amcPosition, dayOf, formatDateShort, formatMinutesToHours, todayInIndia } from "@/lib/date-utils";
import {
  api,
  ClientItem,
  countLabel,
  fetchAllTasks,
  formatDuration,
  NO_FILTERS,
  ShowToast,
  TaskFilters,
  TaskItem,
} from "@/lib/app-types";
import {
  exportAllClientsMasterExcel,
  exportClientReportExcel,
  exportClientReportPDF,
  type ReportRange,
} from "@/lib/export-reports";
import { openReportTab } from "@/lib/report-tab";
import {
  buildReminderMessage,
  ClientHealth,
  getClientHealth,
  HealthLevel,
  needsAttention,
  LEVEL_ORDER,
} from "@/lib/client-health";
import { btn, card, field, HealthBadge, Modal, Skeleton, Toast, ToastMessage, UsageBar } from "@/components/ui";
import { Command, CommandPalette } from "@/components/command-palette";
import { ActivityCard } from "@/components/activity-card";
import { PasteTasks } from "@/components/paste-tasks";
import { TaskLog } from "@/components/task-log";
import { ClientDetailsModal, TaskFormModal, TaskRow } from "@/components/task-parts";

type ReportPeriod = "monthly" | "quarterly" | "yearly" | "custom";
type ClientStatusFilter = "ALL" | "ATTENTION" | "EARLY" | HealthLevel;
type ClientSortBy = "name" | "urgency" | "remaining" | "used";
type ActiveTab = "dashboard" | "smart-tasks" | "clients" | "task-log";
type ClientWithHealth = ClientItem & { health: ClientHealth };

const TABS: ActiveTab[] = ["dashboard", "smart-tasks", "clients", "task-log"];

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  monthly: "This month",
  quarterly: "Last 3 months",
  yearly: "This year",
  custom: "Custom",
};

const FILTER_LABELS: Record<ClientStatusFilter, string> = {
  ALL: "All statuses",
  ATTENTION: "Needs attention",
  EARLY: "Running out early",
  over: "Over limit",
  expired: "Expired",
  low: "Low hours",
  expiring: "Expiring soon",
  unset: "No hours set",
  ok: "Active",
  removed: "Not in Sheet",
};

const readTabFromHash = (): ActiveTab | null => {
  const hash = window.location.hash.replace("#", "") as ActiveTab;
  return TABS.includes(hash) ? hash : null;
};

/** Refresh in the background this often while the page is visible. */
const REFRESH_MS = 5 * 60_000;
/** On returning to the tab, refresh only if the data is older than this. */
const STALE_MS = 60_000;

type TaskScope = "period" | "after" | "all";

const SCOPE_LABELS: Record<TaskScope, string> = {
  period: "This AMC period",
  after: "After AMC ended",
  all: "All history",
};

const isWithinAmcPeriod = (date: string, client: ClientItem): boolean =>
  amcPosition(date, client.amcStartDate, client.amcEndDate) === "during";

export default function DashboardPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [taskFilters, setTaskFilters] = useState<TaskFilters>(NO_FILTERS);
  /** Goes up after every reload, so the task log and chart fetch again too. */
  const [refreshKey, setRefreshKey] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [runningMaint, setRunningMaint] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertRecipients, setAlertRecipients] = useState("");
  const [alertDays, setAlertDays] = useState("5");
  const [savingAlertConfig, setSavingAlertConfig] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Report filter state
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("monthly");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<ClientStatusFilter>("ALL");
  const [sortBy, setSortBy] = useState<ClientSortBy>("name");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClientForView, setSelectedClientForView] = useState<ClientItem | null>(null);
  const [clientModalTasks, setClientModalTasks] = useState<TaskItem[]>([]);
  const [clientModalSearch, setClientModalSearch] = useState("");
  const [taskScope, setTaskScope] = useState<TaskScope>("period");
  const [loadingClientTasks, setLoadingClientTasks] = useState(false);
  /** The open add/edit task form: a task to edit, or a client (possibly "") to add one for. */
  const [taskForm, setTaskForm] = useState<{ task?: TaskItem; clientId?: string } | null>(null);
  const [detailsClient, setDetailsClient] = useState<ClientItem | null>(null);
  const [deletingTask, setDeletingTask] = useState<TaskItem | null>(null);
  const [emailClient, setEmailClient] = useState<ClientItem | null>(null);
  const [emailTo, setEmailTo] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);


  const toastId = useRef(0);
  const showToast: ShowToast = (type, text, action) => {
    toastId.current += 1;
    setToast({ id: toastId.current, type, text, action });
  };

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast("ok", message);
    } catch {
      showToast("err", "Could not copy. Your browser blocked clipboard access.");
    }
  };

  const goTo = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.localStorage.setItem("amc.activeTab", tab);
    if (window.location.hash !== `#${tab}`) {
      window.history.pushState({ tab }, "", `#${tab}`);
    }
  }, []);

  /**
   * Returns whether the visitor is signed in as admin. A quiet reload (the timer, or coming back
   * to the tab) shows no loading state and leaves half-typed settings alone.
   */
  const loadData = async (quiet = false): Promise<boolean> => {
    try {
      if (!quiet) setLoading(true);
      const [cData, aData, authData] = await Promise.all([
        api<{ clients: ClientItem[] }>("/api/clients"),
        api<{ alertEmail?: string; alertDays?: number }>("/api/alerts/config"),
        api<{ isAdmin: boolean }>("/api/auth"),
      ]);
      const admin = Boolean(authData.isAdmin);
      const list = cData.clients || [];
      setClients(list);
      setSelectedClientForView((open) => (open && list.find((c) => c.id === open.id)) || open);
      setIsAdmin(admin);
      setLoadFailed(false);
      if (!admin) setActiveTab((tab) => (tab === "smart-tasks" ? "dashboard" : tab));
      if (!quiet && aData.alertEmail !== undefined) {
        setAlertRecipients(aData.alertEmail);
        setAlertDays(String(aData.alertDays ?? 5));
      }
      setUpdatedAt(Date.now());
      setClock(Date.now());
      setRefreshKey((n) => n + 1);
      return admin;
    } catch {
      setLoadFailed(true);
      return false;
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    const savedTab = window.localStorage.getItem("amc.activeTab") as ActiveTab | null;
    const initialTab = readTabFromHash() || (savedTab && TABS.includes(savedTab) ? savedTab : null);
    if (initialTab) setActiveTab(initialTab);

    // Show existing data first, then (admins only) refresh from the sheet and
    // run any due maintenance in the background.
    loadData().then((admin) => {
      if (!admin) return;
      api("/api/sync-clients", "POST")
        .then(() => loadData(true))
        .catch(() => null);
      api("/api/maintenance", "POST", { force: false }).catch(() => null);
    });
  }, []);

  // Keep the page current without a manual reload.
  const lastLoad = useRef(0);
  lastLoad.current = updatedAt ?? 0;
  useEffect(() => {
    const refreshIfOlder = (age: number) => {
      setClock(Date.now());
      if (document.visibilityState === "visible" && lastLoad.current && Date.now() - lastLoad.current >= age) {
        loadData(true);
      }
    };
    const timer = setInterval(() => refreshIfOlder(REFRESH_MS), 30_000);
    const onVisible = () => refreshIfOlder(STALE_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const tab = readTabFromHash() || "dashboard";
      setActiveTab(tab === "smart-tasks" && !isAdmin ? "dashboard" : tab);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isAdmin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoggingIn(true);
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invalid credentials");
      setIsAdmin(true);
      setShowLoginModal(false);
      setLoginPassword("");
      showToast("ok", "Logged in as Super Admin.");
      loadData();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleAdminLogout = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    setIsAdmin(false);
    if (activeTab === "smart-tasks") goTo("dashboard");
    showToast("ok", "Logged out (Read-Only mode).");
  };

  const handleSyncSheet = async () => {
    try {
      setSyncing(true);
      const res = await fetch("/api/sync-clients", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed");
      showToast("ok", data.message || "Google Sheet synced!");
      await loadData();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleRunMaintenance = async () => {
    try {
      setRunningMaint(true);
      const res = await fetch("/api/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Maintenance failed");
      showToast("ok", data.message || "Monthly maintenance completed!");
      await loadData();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Maintenance failed");
    } finally {
      setRunningMaint(false);
    }
  };

  const handleSaveAlertRecipients = async () => {
    try {
      setSavingAlertConfig(true);
      const res = await fetch("/api/alerts/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertEmail: alertRecipients, alertDays: Number(alertDays) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save");
      showToast("ok", data.message || "Alert recipients saved!");
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingAlertConfig(false);
    }
  };

  const handleSendAlertEmail = async () => {
    try {
      setSendingAlert(true);
      const res = await fetch("/api/alerts/run", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send alert");
      showToast("ok", data.message || "Alert email sent!");
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to send alert");
    } finally {
      setSendingAlert(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!deletingTask) return;
    const { id } = deletingTask;
    try {
      setConfirmBusy(true);
      const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      showToast("ok", "Task deleted.");
      setDeletingTask(null);
      setClientModalTasks((prev) => prev.filter((t) => t.id !== id));
      await loadData();
    } catch {
      showToast("err", "Could not delete task.");
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleEmailReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailClient) return;
    try {
      setConfirmBusy(true);
      const res = await fetch("/api/reports/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: emailTo,
          clientName: emailClient.name,
          summary: `Total AMC Hours: ${emailClient.totalHours} hrs\nConsumed Hours: ${emailClient.usedHours} hrs\nPending Hours: ${emailClient.remainingHours} hrs\nTotal Tasks Logged: ${clientModalTasks.filter((t) => isWithinAmcPeriod(t.date, emailClient)).length}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send email");
      showToast("ok", data.message || "Report emailed.");
      setEmailClient(null);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setConfirmBusy(false);
    }
  };

  /** Calendar days, both included. */
  const getPeriodRange = (period: ReportPeriod): { start: string; end: string; label: string } => {
    const today = todayInIndia();
    const [year, month] = today.split("-").map(Number);
    const monthStart = (back: number) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10);
    if (period === "monthly") return { start: monthStart(0), end: today, label: "Monthly" };
    if (period === "quarterly") return { start: monthStart(2), end: today, label: "3 Months" };
    if (period === "yearly") return { start: `${year}-01-01`, end: today, label: "Yearly" };
    return {
      start: customFrom || "0000-00-00",
      end: customTo || today,
      label: `${customFrom || "Start"} to ${customTo || "Today"}`,
    };
  };

  const handleDownloadReport = async (
    client: ClientItem,
    format: "pdf" | "excel",
    allHistory = false
  ) => {
    const tab = format === "pdf" ? openReportTab(client.name) : null;
    try {
      const { start, end, label } = getPeriodRange(reportPeriod);
      const allClientTasks = await fetchAllTasks(`clientId=${client.id}`);

      const amcScopedTasks = allClientTasks.filter((t) => isWithinAmcPeriod(t.date, client));

      const filtered = allHistory
        ? amcScopedTasks
        : amcScopedTasks.filter((t) => {
            const day = dayOf(t.date);
            return day >= start && day <= end;
          });

      const clientTasks = filtered.map((t) => ({
        id: t.id,
        date: t.date,
        description: t.description,
        durationMins: t.durationMins,
        source: t.source,
      }));

      const finalLabel = allHistory ? "All History" : label;

      if (clientTasks.length === 0) {
        tab?.close();
        showToast("err", `No tasks found for ${client.name} in "${finalLabel}".`);
        return;
      }

      // Only work inside the AMC is reported, so the dates shown never go beyond it either.
      const days = clientTasks.map((t) => dayOf(t.date)).sort();
      const amcStart = client.amcStartDate ? dayOf(client.amcStartDate) : days[0];
      const amcEnd = client.amcEndDate ? dayOf(client.amcEndDate) : todayInIndia();
      const range: ReportRange = allHistory
        ? { start: amcStart, end: amcEnd, isWholeAmc: true }
        : {
            start: start > amcStart ? start : amcStart,
            end: end < amcEnd ? end : amcEnd,
            isWholeAmc: start <= amcStart && end >= amcEnd,
          };

      if (format === "pdf") {
        await exportClientReportPDF(client, clientTasks, finalLabel, range, tab);
      } else {
        exportClientReportExcel(client, clientTasks, finalLabel, range);
      }
      showToast("ok", `${format === "pdf" ? "PDF" : "Excel"} report for ${client.name} ${tab ? "opened in a new tab" : "downloaded"}.`);
    } catch (err) {
      tab?.close();
      console.error("Report failed:", err);
      showToast("err", "Failed to generate report.");
    }
  };

  const healthClients = useMemo<ClientWithHealth[]>(() => {
    const now = new Date();
    return clients.map((c) => ({ ...c, health: getClientHealth(c, now) }));
  }, [clients]);

  const attention = useMemo(
    () =>
      healthClients
        .filter((c) => needsAttention(c.health))
        .sort(
          (a, b) =>
            LEVEL_ORDER[a.health.level] - LEVEL_ORDER[b.health.level] ||
            (a.health.level === "expiring"
              ? (a.health.daysLeft ?? 0) - (b.health.daysLeft ?? 0)
              : a.remainingHours - b.remainingHours)
        ),
    [healthClients]
  );

  const runningOutEarly = useMemo(
    () =>
      healthClients
        .filter((c) => c.health.forecast)
        .sort((a, b) => a.health.forecast!.runOut.getTime() - b.health.forecast!.runOut.getTime()),
    [healthClients]
  );

  const kpis = useMemo(() => {
    const listed = clients.filter((c) => c.status !== "REMOVED");
    const totalPool = listed.reduce((s, c) => s + c.totalHours, 0);
    const totalUsed = listed.reduce((s, c) => s + c.usedHours, 0);
    const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
    return {
      active: clients.filter((c) => c.status === "ACTIVE").length,
      totalPool: fmt(totalPool),
      totalUsed: fmt(totalUsed),
      usedPct: totalPool > 0 ? Math.round((totalUsed / totalPool) * 100) : 0,
    };
  }, [clients]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = healthClients.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q)) return false;
      if (statusFilter === "ALL") return true;
      if (statusFilter === "ATTENTION") return needsAttention(c.health);
      if (statusFilter === "EARLY") return Boolean(c.health.forecast);
      return c.health.level === statusFilter;
    });

    return list.sort((a, b) => {
      if (sortBy === "remaining") return a.remainingHours - b.remainingHours;
      if (sortBy === "used") return b.usedHours - a.usedHours;
      if (sortBy === "urgency") {
        return (
          LEVEL_ORDER[a.health.level] - LEVEL_ORDER[b.health.level] || a.remainingHours - b.remainingHours
        );
      }
      return a.name.localeCompare(b.name);
    });
  }, [healthClients, searchQuery, statusFilter, sortBy]);

  const scopedTasks = useMemo(() => {
    const client = selectedClientForView;
    if (!client || taskScope === "all") return clientModalTasks;
    return clientModalTasks.filter((t) =>
      taskScope === "period"
        ? isWithinAmcPeriod(t.date, client)
        : amcPosition(t.date, client.amcStartDate, client.amcEndDate) === "after"
    );
  }, [clientModalTasks, selectedClientForView, taskScope]);

  /** Hours per month for the tasks in view, oldest first, without gaps. */
  const monthlyHours = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const t of scopedTasks) {
      const month = String(t.date).slice(0, 7);
      byMonth.set(month, (byMonth.get(month) || 0) + t.durationMins);
    }
    const keys = [...byMonth.keys()].sort();
    if (keys.length === 0) return [];
    const out: { month: string; hours: number }[] = [];
    let [year, month] = keys[0].split("-").map(Number);
    for (;;) {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      out.push({ month: key, hours: Number(((byMonth.get(key) || 0) / 60).toFixed(1)) });
      if (key >= keys[keys.length - 1]) break;
      if (++month > 12) {
        month = 1;
        year += 1;
      }
    }
    return out.slice(-24);
  }, [scopedTasks]);

  const modalTasksByDate = useMemo(() => {
    const q = clientModalSearch.trim().toLowerCase();
    const days = new Map<string, TaskItem[]>();
    for (const t of scopedTasks) {
      if (q && !t.description.toLowerCase().includes(q)) continue;
      const dateLabel = formatDateShort(t.date);
      days.set(dateLabel, [...(days.get(dateLabel) || []), t]);
    }
    return [...days];
  }, [scopedTasks, clientModalSearch]);

  const showClients = (filter: ClientStatusFilter, sort: ClientSortBy = "urgency") => {
    setSearchQuery("");
    setStatusFilter(filter);
    setSortBy(sort);
    goTo("clients");
  };

  const openTaskLog = (filters: Partial<TaskFilters>) => {
    setTaskFilters({ ...NO_FILTERS, ...filters });
    setSelectedClientForView(null);
    goTo("task-log");
  };

  const copyTask = (t: TaskItem) => copyText(t.description, "Task copied to clipboard.");

  /** After any change to tasks: refresh totals, and the open client's list if there is one. */
  const onTasksChanged = () => {
    loadData(true);
    if (selectedClientForView) reloadClientTasks(selectedClientForView.id);
  };

  const reloadClientTasks = (id: string) =>
    fetchAllTasks(`clientId=${id}`)
      .then(setClientModalTasks)
      .catch(() => showToast("err", "Could not refresh this client's tasks."));

  const handleOpenClientTasks = async (client: ClientItem) => {
    setSelectedClientForView(client);
    setTaskScope("period");
    setClientModalSearch("");
    setClientModalTasks([]);
    setLoadingClientTasks(true);
    try {
      setClientModalTasks(await fetchAllTasks(`clientId=${client.id}`));
    } catch {
      setClientModalTasks([]);
    } finally {
      setLoadingClientTasks(false);
    }
  };

  const selectedHealth = selectedClientForView ? getClientHealth(selectedClientForView) : null;
  const firstLoad = loading && clients.length === 0;

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard aria-hidden className="h-4 w-4 shrink-0" /> },
    ...(isAdmin
      ? [{ id: "smart-tasks" as ActiveTab, label: "Add Daily Tasks", icon: <Sparkles aria-hidden className="h-4 w-4 shrink-0" /> }]
      : []),
    { id: "clients", label: "Clients & Reports", icon: <Users aria-hidden className="h-4 w-4 shrink-0" /> },
    { id: "task-log", label: "Task Log", icon: <Clock aria-hidden className="h-4 w-4 shrink-0" /> },
  ];
  const pageTitle = navItems.find((n) => n.id === activeTab)?.label || "AMC Vista";

  const commands: Command[] = [
    ...navItems.map((n) => ({ id: `nav-${n.id}`, label: n.label, hint: "Page", icon: n.icon, run: () => goTo(n.id) })),
    {
      id: "attention",
      label: "Clients that need attention",
      hint: String(attention.length),
      icon: <AlertTriangle className="h-4 w-4" />,
      run: () => showClients("ATTENTION"),
    },
    {
      id: "early",
      label: "Clients running out early",
      hint: String(runningOutEarly.length),
      icon: <TrendingUp className="h-4 w-4" />,
      run: () => showClients("EARLY", "remaining"),
    },
    ...(isAdmin
      ? [
          {
            id: "add-task",
            label: "Add a single task",
            hint: "Action",
            icon: <Plus className="h-4 w-4" />,
            run: () => setTaskForm({ clientId: "" }),
          },
        ]
      : []),
    {
      id: "export",
      label: "Export all clients to Excel",
      hint: "Action",
      icon: <FileSpreadsheet className="h-4 w-4" />,
      run: () => exportAllClientsMasterExcel(clients),
    },
    ...healthClients.map((c) => ({
      id: c.id,
      label: c.name,
      hint: c.health.label,
      icon: <Users className="h-4 w-4" />,
      run: () => handleOpenClientTasks(c),
    })),
  ];

  const logo = (
    <button
      onClick={() => goTo("dashboard")}
      aria-label="IKF AMC Vista, go to dashboard"
      className="flex items-center gap-3 rounded-lg text-left"
    >
      <img src="/ikf-white-logo.svg" alt="" width={78} height={44} className="h-11 w-auto" />
      <span className="border-l border-white/30 pl-3 text-sm font-semibold leading-tight text-white">
        AMC
        <br />
        Vista
      </span>
    </button>
  );

  const nav = (
    <nav aria-label="Main" className="flex-1 space-y-1 px-3 py-4">
      {navItems.map((item) => {
        const current = activeTab === item.id;
        return (
          <button
            key={item.id}
            onClick={() => goTo(item.id)}
            aria-current={current ? "page" : undefined}
            className={`relative flex min-h-11 w-full items-center gap-3 rounded-lg px-3.5 text-left text-sm transition ${
              current ? "bg-white/15 font-semibold text-white" : "text-white/85 hover:bg-white/10 hover:text-white"
            }`}
          >
            {current && <span aria-hidden className="absolute inset-y-2.5 left-0 w-1 rounded-full bg-gold" />}
            {item.icon}
            <span className="whitespace-nowrap">{item.label}</span>
            {item.id === "clients" && attention.length > 0 && (
              <span
                title={`${attention.length} need attention`}
                className="ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-brand"
              >
                {attention.length}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="flex h-dvh overflow-hidden text-sm text-ink-700">
      <aside className="on-brand hidden w-64 shrink-0 bg-brand-panel lg:flex lg:flex-col">
        <div className="flex h-[72px] shrink-0 items-center px-5">{logo}</div>
        {nav}
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          onKeyDown={(e) => e.key === "Escape" && setMobileMenuOpen(false)}
        >
          <div aria-hidden className="fixed inset-0 bg-brand/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="on-brand relative z-10 flex w-64 flex-col bg-brand-panel shadow-xl">
            <div className="flex h-[72px] shrink-0 items-center justify-between pl-5 pr-2">
              {logo}
              <button
                autoFocus
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        {/* Brand-coloured on small screens, where the sidebar and its logo are hidden */}
        <header className="sticky top-0 z-10 flex min-h-[72px] shrink-0 items-center justify-between gap-3 bg-brand-panel px-4 py-3 sm:px-6 lg:border-b lg:border-ink-200 lg:bg-white lg:bg-none">
          <div className="on-brand lg:hidden">{logo}</div>
          <h1 className="hidden truncate text-xl font-semibold text-brand lg:block">{pageTitle}</h1>

          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => setPaletteOpen(true)}
              aria-label="Search clients and pages"
              className={`${btn.secondary} min-h-11 text-ink-500 md:min-w-52 md:justify-start lg:min-h-9`}
            >
              <Search aria-hidden className="h-4 w-4" />
              <span className="hidden md:inline">Find a client</span>
              <kbd className="ml-auto hidden rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 font-sans text-xs md:inline">
                Ctrl K
              </kbd>
            </button>
            {updatedAt && (
              <button
                onClick={() => loadData(true).then(() => null)}
                title="Refreshes by itself every 5 minutes. Select to refresh now."
                className="hidden min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-500 hover:bg-lavender hover:text-brand lg:inline-flex"
              >
                <span aria-hidden className={`h-2 w-2 rounded-full ${loadFailed ? "bg-rose-600" : "bg-emerald-600"}`} />
                {clock - updatedAt < 60_000 ? "Updated just now" : `Updated ${Math.floor((clock - updatedAt) / 60_000)} min ago`}
              </button>
            )}
            {isAdmin ? (
              <>
                <button
                  onClick={handleSyncSheet}
                  disabled={syncing}
                  aria-label="Sync Google Sheet"
                  title="Sync Google Sheet"
                  className={`${btn.secondary} max-sm:hidden`}
                >
                  <RefreshCw aria-hidden className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                  <span className="hidden xl:inline">{syncing ? "Syncing…" : "Sync Google Sheet"}</span>
                </button>
                <button onClick={handleAdminLogout} aria-label="Log out" title="Log out" className={`${btn.secondary} min-h-11 lg:min-h-9`}>
                  <LogOut aria-hidden className="h-4 w-4" />
                  <span className="hidden xl:inline">Log out</span>
                </button>
                <button onClick={() => goTo("smart-tasks")} className={`${btn.primary} max-sm:hidden`}>
                  <Sparkles aria-hidden className="h-4 w-4" />
                  Add tasks
                </button>
              </>
            ) : (
              <button
                onClick={() => setShowLoginModal(true)}
                aria-label="Admin login"
                className={`${btn.secondary} min-h-11 lg:hidden`}
              >
                <LogIn aria-hidden className="h-4 w-4" />
              </button>
            )}
            {!isAdmin && (
              <button onClick={() => setShowLoginModal(true)} className={`${btn.primary} max-lg:hidden`}>
                <LogIn aria-hidden className="h-4 w-4" />
                Admin login
              </button>
            )}
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1500px] space-y-5 p-4 sm:p-6">
          <h1 className="text-lg font-semibold text-brand lg:hidden">{pageTitle}</h1>
          {loadFailed && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-900"
            >
              <span>
                Could not load the latest data.
                {clients.length > 0 ? " You are looking at the last loaded version." : ""}
              </span>
              <button onClick={() => loadData()} disabled={loading} className={btn.secondary}>
                {loading ? "Retrying…" : "Try again"}
              </button>
            </div>
          )}

          {activeTab === "dashboard" && (
            <>
              <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                {[
                  {
                    label: "Active clients",
                    value: kpis.active,
                    note: `of ${clients.length} in total`,
                    icon: <Users aria-hidden className="h-4 w-4" />,
                    run: () => showClients("ALL", "name"),
                  },
                  {
                    label: "AMC hours allotted",
                    value: kpis.totalPool,
                    note: "including expired AMCs",
                    icon: <Hourglass aria-hidden className="h-4 w-4" />,
                    run: () => showClients("ALL", "remaining"),
                  },
                  {
                    label: "Hours used",
                    value: kpis.totalUsed,
                    note: `${kpis.usedPct}% of allotted`,
                    icon: <Clock aria-hidden className="h-4 w-4" />,
                    run: () => showClients("ALL", "used"),
                  },
                  {
                    label: "Need attention",
                    value: attention.length,
                    note: "over, low, expired or expiring",
                    icon: <AlertTriangle aria-hidden className="h-4 w-4" />,
                    run: () => showClients("ATTENTION"),
                    highlight: true,
                  },
                ].map((k) => (
                  <button
                    key={k.label}
                    onClick={k.run}
                    className={`flex flex-col justify-start rounded-xl p-4 text-left transition sm:p-5 ${
                      k.highlight
                        ? "bg-brand-gradient text-white hover:opacity-95"
                        : "border border-ink-200 bg-white hover:border-brand/40"
                    }`}
                  >
                    <span className={`flex items-start justify-between gap-2 text-xs ${k.highlight ? "text-white" : "text-ink-600"}`}>
                      {k.label}
                      <span className={k.highlight ? "text-gold" : "text-brand-end"}>{k.icon}</span>
                    </span>
                    {firstLoad ? (
                      <Skeleton className="mt-3 h-8 w-20" />
                    ) : (
                      <span className={`mt-2 block text-2xl font-semibold sm:text-3xl ${k.highlight ? "" : "text-brand"}`}>
                        {k.value}
                      </span>
                    )}
                    <span className={`mt-1 block text-xs ${k.highlight ? "text-white/90" : "text-ink-500"}`}>{k.note}</span>
                  </button>
                ))}
              </section>

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                <section className={`${card} p-5 xl:col-span-2`}>
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold text-brand">Needs attention</h2>
                    {attention.length > 6 && (
                      <button onClick={() => showClients("ATTENTION")} className={btn.soft}>
                        View all {attention.length}
                        <ArrowRight aria-hidden className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {firstLoad ? (
                    <div className="mt-4 space-y-3">
                      {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} className="h-12 w-full" />
                      ))}
                    </div>
                  ) : attention.length === 0 ? (
                    <p className="py-10 text-center text-ink-500">
                      {clients.length ? "Every client is on track." : "No clients yet."}
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-ink-100">
                      {attention.slice(0, 6).map((c) => (
                        <li key={c.id} className="flex items-center gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <button
                              onClick={() => handleOpenClientTasks(c)}
                              className="max-w-full truncate text-left font-medium text-ink-800 hover:text-brand hover:underline"
                            >
                              {c.name}
                            </button>
                            <p className="text-xs text-ink-500">{c.health.reason}</p>
                          </div>
                          <HealthBadge health={c.health} />
                          {c.health.level !== "unset" && (
                            <button
                              onClick={() =>
                                copyText(
                                  buildReminderMessage(c, c.health),
                                  `Reminder for ${c.name} copied. Paste it into an email or chat.`
                                )
                              }
                              aria-label={`Copy reminder message for ${c.name}`}
                              title="Copy a ready-to-send reminder"
                              className={btn.icon}
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={`${card} p-5`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-brand">Running out early</h2>
                      <p className="mt-0.5 text-xs text-ink-500">
                        Estimate: at the average pace so far, hours end before the AMC does.
                      </p>
                    </div>
                    {runningOutEarly.length > 5 && (
                      <button onClick={() => showClients("EARLY", "remaining")} className={btn.soft}>
                        View all {runningOutEarly.length}
                      </button>
                    )}
                  </div>
                  {firstLoad ? (
                    <Skeleton className="mt-4 h-40 w-full" />
                  ) : runningOutEarly.length === 0 ? (
                    <p className="py-10 text-center text-ink-500">No client is using hours faster than planned.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-ink-100">
                      {runningOutEarly.slice(0, 5).map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <button
                              onClick={() => handleOpenClientTasks(c)}
                              className="max-w-full truncate text-left font-medium text-ink-800 hover:text-brand hover:underline"
                            >
                              {c.name}
                            </button>
                            <p className="text-xs text-ink-500">
                              {c.remainingHours} hrs left, using about {Math.round(c.health.forecast!.hoursPerMonth)} a month
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-medium text-ink-800">~{formatDateShort(c.health.forecast!.runOut)}</p>
                            <p className="text-xs text-ink-500">{countLabel(c.health.forecast!.daysEarly, "day")} early</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <ActivityCard
                clients={clients}
                refreshKey={refreshKey}
                onOpenRange={(from, to) => openTaskLog({ from, to })}
                onOpenClient={handleOpenClientTasks}
              />

              <section className={`${card} p-5`}>
                <h2 className="text-base font-semibold text-brand">Most hours used</h2>
                <p className="mt-0.5 text-xs text-ink-500">Share of each client&apos;s allotted AMC hours</p>
                <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-4 lg:grid-cols-2">
                  {firstLoad && <Skeleton className="h-40 w-full" />}
                  {healthClients
                      .filter((c) => c.health.level !== "removed")
                    .sort((a, b) => b.usedHours - a.usedHours)
                    .slice(0, 6)
                    .map((c) => (
                      <div key={c.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <button
                            onClick={() => handleOpenClientTasks(c)}
                            className="truncate font-medium text-ink-800 hover:text-brand hover:underline"
                          >
                            {c.name}
                          </button>
                          <span className="shrink-0 text-ink-600">
                            {c.usedHours} / {c.totalHours} hrs
                            {c.health.usedPct !== null && (
                              <strong
                                className={`ml-2 font-semibold ${c.health.usedPct > 100 ? "text-rose-700" : "text-ink-800"}`}
                              >
                                {c.health.usedPct}%
                              </strong>
                            )}
                          </span>
                        </div>
                        <UsageBar pct={c.health.usedPct} />
                      </div>
                    ))}
                </div>
              </section>

              <section className={`${card} grid grid-cols-1 gap-5 p-5 ${isAdmin ? "lg:grid-cols-2" : ""}`}>
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-brand">
                    <Wrench aria-hidden className="h-4 w-4 text-brand-end" />
                    Monthly auto-maintenance
                  </h2>
                  <p className="mt-1 text-xs text-ink-600">
                    On the last Friday of each month, two 45-minute tasks are logged for every active AMC client: WordPress
                    core upgrade, and plugin upgrades with a compatibility check.
                  </p>
                  {isAdmin && (
                    <button onClick={handleRunMaintenance} disabled={runningMaint} className={`${btn.soft} mt-3`}>
                      {runningMaint ? "Running…" : "Run maintenance now"}
                    </button>
                  )}
                </div>
                {isAdmin && (
                  <div>
                    <label htmlFor="alert-recipients" className="block text-base font-semibold text-brand">
                      AMC expiry alert emails
                    </label>
                    <p id="alert-help" className="mt-1 text-xs text-ink-600">
                      One email a day while an AMC is close to its end. Separate several addresses with commas.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        id="alert-recipients"
                        type="text"
                        inputMode="email"
                        aria-describedby="alert-help"
                        value={alertRecipients}
                        onChange={(e) => setAlertRecipients(e.target.value)}
                        placeholder="amc@ikf.co.in, manager@ikf.co.in"
                        className={`${field} min-w-48 flex-1`}
                      />
                      <label className="flex items-center gap-2 text-xs text-ink-600">
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={alertDays}
                          onChange={(e) => setAlertDays(e.target.value)}
                          className={`${field} w-20`}
                        />
                        days before
                      </label>
                      <button onClick={handleSaveAlertRecipients} disabled={savingAlertConfig} className={btn.secondary}>
                        {savingAlertConfig ? "Saving…" : "Save"}
                      </button>
                      <button onClick={handleSendAlertEmail} disabled={sendingAlert} className={btn.soft}>
                        <Mail aria-hidden className="h-4 w-4" />
                        {sendingAlert ? "Sending…" : "Send alert now"}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === "smart-tasks" && isAdmin && (
            <PasteTasks clients={clients} showToast={showToast} onSaved={onTasksChanged} />
          )}

          {activeTab === "clients" && (
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-end gap-3 border-b border-ink-100 p-4 sm:p-5">
                <label className="w-full text-xs font-medium text-ink-600 sm:w-60">
                  Search
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Client name"
                    className={`${field} mt-1 block w-full font-normal`}
                  />
                </label>
                <label className="w-[calc(50%-0.375rem)] text-xs font-medium text-ink-600 sm:w-auto">
                  Status
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as ClientStatusFilter)}
                    className={`${field} mt-1 block w-full font-normal`}
                  >
                    {(Object.keys(FILTER_LABELS) as ClientStatusFilter[]).map((f) => (
                      <option key={f} value={f}>
                        {FILTER_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="w-[calc(50%-0.375rem)] text-xs font-medium text-ink-600 sm:w-auto">
                  Sort by
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as ClientSortBy)}
                    className={`${field} mt-1 block w-full font-normal`}
                  >
                    <option value="name">Name</option>
                    <option value="urgency">Most urgent</option>
                    <option value="used">Most used</option>
                    <option value="remaining">Fewest hours left</option>
                  </select>
                </label>
                {(searchQuery || statusFilter !== "ALL" || sortBy !== "name") && (
                  <button
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("ALL");
                      setSortBy("name");
                    }}
                    className={btn.secondary}
                  >
                    Reset
                  </button>
                )}
                <button
                  onClick={() => exportAllClientsMasterExcel(filteredClients)}
                  disabled={filteredClients.length === 0}
                  className={`${btn.secondary} sm:ml-auto`}
                >
                  <FileSpreadsheet aria-hidden className="h-4 w-4 text-emerald-700" />
                  Export list ({filteredClients.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-ink-50 px-4 py-3 text-xs sm:px-5">
                <span id="period-label" className="font-medium text-ink-600">
                  Period for PDF and Excel reports
                </span>
                <div
                  role="group"
                  aria-labelledby="period-label"
                  className="inline-flex flex-wrap gap-1 rounded-lg border border-ink-200 bg-white p-1"
                >
                  {(Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => setReportPeriod(p)}
                      aria-pressed={reportPeriod === p}
                      className={`min-h-8 rounded-md px-3 font-medium transition ${
                        reportPeriod === p ? "bg-brand text-white" : "text-ink-600 hover:bg-lavender"
                      }`}
                    >
                      {PERIOD_LABELS[p]}
                    </button>
                  ))}
                </div>
                {reportPeriod === "custom" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      aria-label="Report from date"
                      value={customFrom}
                      max={customTo || undefined}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className={field}
                    />
                    <span className="text-ink-500">to</span>
                    <input
                      type="date"
                      aria-label="Report to date"
                      value={customTo}
                      min={customFrom || undefined}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className={field}
                    />
                  </div>
                )}
              </div>

              {firstLoad ? (
                <div className="space-y-3 p-5">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : filteredClients.length === 0 ? (
                <p className="px-5 py-14 text-center text-ink-500">
                  {clients.length
                    ? "No clients match these filters."
                    : isAdmin
                    ? "No clients yet. Use Sync Google Sheet to bring them in."
                    : "No clients yet. An admin can bring them in from the Google Sheet."}
                </p>
              ) : (
                <>
                  <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full text-left">
                      <thead className="border-b border-ink-200 text-xs text-ink-600">
                        <tr>
                          <th scope="col" className="py-3 pl-5 pr-3 font-medium">Client</th>
                          <th scope="col" className="px-3 py-3 font-medium">AMC period</th>
                          <th scope="col" className="px-3 py-3 font-medium">Hours used</th>
                          <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Hours left</th>
                          <th scope="col" className="px-3 py-3 font-medium">Status</th>
                          <th scope="col" className="py-3 pl-3 pr-5 text-right font-medium">Report</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {filteredClients.map((c) => (
                          <tr key={c.id} className="hover:bg-ink-50">
                            <td className="py-3 pl-5 pr-3">
                              <button
                                onClick={() => handleOpenClientTasks(c)}
                                className="break-words text-left font-medium text-brand hover:underline"
                              >
                                {c.name}
                              </button>
                              <div className="text-xs text-ink-500">{countLabel(c.taskCount, "task")}</div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs text-ink-600">
                              {c.amcStartDate || c.amcEndDate ? (
                                <>
                                  {formatDateShort(c.amcStartDate || "")}
                                  <br />
                                  to {formatDateShort(c.amcEndDate || "")}
                                </>
                              ) : (
                                "Not set"
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-baseline justify-between gap-3 whitespace-nowrap text-xs text-ink-600">
                                <span>
                                  <span className="text-sm text-ink-800">{c.usedHours}</span> of {c.totalHours}
                                </span>
                                {c.health.usedPct !== null && <span>{c.health.usedPct}%</span>}
                              </div>
                              <UsageBar pct={c.health.usedPct} className="mt-1.5 min-w-32" />
                              {c.afterEndHours > 0 && (
                                <div className="mt-1.5 max-w-32 text-xs font-medium text-amber-900">
                                  + {c.afterEndHours} hrs after AMC ended
                                </div>
                              )}
                            </td>
                            <td
                              className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${
                                c.remainingHours < 0 ? "font-semibold text-rose-700" : "text-ink-800"
                              }`}
                            >
                              {c.remainingHours}
                            </td>
                            <td className="px-3 py-3">
                              <HealthBadge health={c.health} />
                              {c.health.forecast && (
                                <div className="mt-1 whitespace-nowrap text-xs text-ink-500">
                                  Runs out ~{formatDateShort(c.health.forecast.runOut)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pl-3 pr-5">
                              <div className="flex justify-end gap-1.5">
                                <button
                                  onClick={() => handleDownloadReport(c, "pdf")}
                                  aria-label={`Download PDF report for ${c.name}`}
                                  className={btn.secondary}
                                >
                                  <FileText aria-hidden className="h-4 w-4 text-rose-700" />
                                  PDF
                                </button>
                                <button
                                  onClick={() => handleDownloadReport(c, "excel")}
                                  aria-label={`Download Excel report for ${c.name}`}
                                  className={btn.secondary}
                                >
                                  <FileSpreadsheet aria-hidden className="h-4 w-4 text-emerald-700" />
                                  Excel
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <ul className="divide-y divide-ink-100 lg:hidden">
                    {filteredClients.map((c) => (
                      <li key={c.id} className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <button
                              onClick={() => handleOpenClientTasks(c)}
                              className="max-w-full break-words text-left font-medium text-brand hover:underline"
                            >
                              {c.name}
                            </button>
                            <p className="text-xs text-ink-500">
                              {c.health.level === "ok" && c.amcEndDate
                                ? `Until ${formatDateShort(c.amcEndDate)}`
                                : c.health.reason}
                            </p>
                          </div>
                          <HealthBadge health={c.health} />
                        </div>
                        <div>
                          <div className="mb-1.5 flex justify-between text-xs text-ink-600">
                            <span>
                              {c.usedHours} of {c.totalHours} hrs used
                            </span>
                            <span className={c.remainingHours < 0 ? "font-semibold text-rose-700" : ""}>
                              {c.remainingHours} left
                            </span>
                          </div>
                          <UsageBar pct={c.health.usedPct} />
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => handleOpenClientTasks(c)} className={`${btn.soft} min-h-11 flex-1`}>
                            View tasks
                          </button>
                          <button
                            onClick={() => handleDownloadReport(c, "pdf")}
                            aria-label={`Download PDF report for ${c.name}`}
                            className={`${btn.secondary} min-h-11`}
                          >
                            <FileText aria-hidden className="h-4 w-4 text-rose-700" />
                            PDF
                          </button>
                          <button
                            onClick={() => handleDownloadReport(c, "excel")}
                            aria-label={`Download Excel report for ${c.name}`}
                            className={`${btn.secondary} min-h-11`}
                          >
                            <FileSpreadsheet aria-hidden className="h-4 w-4 text-emerald-700" />
                            Excel
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {activeTab === "task-log" && (
            <TaskLog
              clients={clients}
              isAdmin={isAdmin}
              filters={taskFilters}
              onFilters={setTaskFilters}
              refreshKey={refreshKey}
              onChanged={onTasksChanged}
              onOpenClient={handleOpenClientTasks}
              onCopy={copyTask}
              onAdd={(clientId) => setTaskForm({ clientId })}
              onEdit={(task) => setTaskForm({ task })}
              onDelete={setDeletingTask}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {selectedClientForView && selectedHealth && (
        <Modal
          title={selectedClientForView.name}
          size="max-w-5xl"
          onClose={() => {
            setSelectedClientForView(null);
            setClientModalSearch("");
          }}
          actions={
            <>
              <button onClick={() => handleDownloadReport(selectedClientForView, "pdf", true)} className={btn.secondary}>
                <FileText aria-hidden className="h-4 w-4 text-rose-700" />
                PDF
              </button>
              <button onClick={() => handleDownloadReport(selectedClientForView, "excel", true)} className={btn.secondary}>
                <FileSpreadsheet aria-hidden className="h-4 w-4 text-emerald-700" />
                Excel
              </button>
              {selectedHealth.level !== "ok" && selectedHealth.level !== "unset" && (
                <button
                  onClick={() =>
                    copyText(
                      buildReminderMessage(selectedClientForView, selectedHealth),
                      "Reminder copied. Paste it into an email or chat."
                    )
                  }
                  className={btn.secondary}
                >
                  <Copy aria-hidden className="h-4 w-4" />
                  Copy reminder
                </button>
              )}
              {isAdmin && (
                <>
                  <button onClick={() => setDetailsClient(selectedClientForView)} className={btn.secondary}>
                    <StickyNote aria-hidden className="h-4 w-4" />
                    Details
                  </button>
                  <button onClick={() => setTaskForm({ clientId: selectedClientForView.id })} className={btn.secondary}>
                    <Plus aria-hidden className="h-4 w-4" />
                    Add task
                  </button>
                </>
              )}
              {isAdmin && (
                <button
                  onClick={() => {
                    setEmailTo(selectedClientForView.contactEmail || "");
                    setEmailClient(selectedClientForView);
                  }}
                  className={btn.soft}
                >
                  <Mail aria-hidden className="h-4 w-4" />
                  Email report
                </button>
              )}
            </>
          }
        >
          <div className="mb-5 rounded-xl bg-lavender p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink-800">
                {selectedClientForView.usedHours} of {selectedClientForView.totalHours} hrs used
                {selectedHealth.usedPct !== null && ` (${selectedHealth.usedPct}%)`}
              </span>
              <HealthBadge health={selectedHealth} />
            </div>
            <UsageBar pct={selectedHealth.usedPct} className="mt-2.5 !bg-white" />
            <p className="mt-2.5 text-xs text-ink-600">
              {selectedHealth.level === "ok" ? `${selectedClientForView.remainingHours} hrs left` : selectedHealth.reason}
              {selectedHealth.level !== "expired" &&
                selectedClientForView.amcEndDate &&
                `. AMC ends ${formatDateShort(selectedClientForView.amcEndDate)}`}
              {selectedHealth.forecast &&
                `. At the average pace so far, hours run out around ${formatDateShort(selectedHealth.forecast.runOut)}`}
              .
            </p>
          </div>

          {isAdmin && (selectedClientForView.notes || selectedClientForView.contactEmail) && (
            <div className="mb-5 space-y-1 rounded-xl border border-ink-200 p-4">
              {selectedClientForView.contactEmail && (
                <p className="text-xs text-ink-600">Contact: {selectedClientForView.contactEmail}</p>
              )}
              {selectedClientForView.notes && <p className="whitespace-pre-line break-words">{selectedClientForView.notes}</p>}
            </div>
          )}

          {!loadingClientTasks && clientModalTasks.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label="Which tasks to show" className="inline-flex flex-wrap gap-1 rounded-lg border border-ink-200 p-1">
                {(Object.keys(SCOPE_LABELS) as TaskScope[])
                  .filter((scope) => scope !== "after" || selectedClientForView.afterEndHours > 0)
                  .map((scope) => (
                    <button
                      key={scope}
                      onClick={() => setTaskScope(scope)}
                      aria-pressed={taskScope === scope}
                      className={`min-h-8 rounded-md px-3 text-xs font-medium transition ${
                        taskScope === scope ? "bg-brand text-white" : "text-ink-600 hover:bg-lavender"
                      }`}
                    >
                      {SCOPE_LABELS[scope]}
                    </button>
                  ))}
              </div>
              <p role="status" className="text-xs text-ink-600">
                {countLabel(scopedTasks.length, "task")},{" "}
                {formatMinutesToHours(scopedTasks.reduce((sum, t) => sum + t.durationMins, 0))} hrs
              </p>
            </div>
          )}

          {!loadingClientTasks && monthlyHours.length > 1 && (
            <figure className="mb-5">
              <figcaption className="text-xs font-medium text-ink-600">Hours per month</figcaption>
              <div className="mt-2 flex items-end gap-1 overflow-x-auto">
                {monthlyHours.map((m) => {
                  const date = new Date(`${m.month}-01T00:00:00`);
                  return (
                    <div key={m.month} className="flex min-w-9 flex-1 flex-col items-center text-xs text-ink-600">
                      {m.hours}
                      <span
                        aria-hidden
                        className="mt-1 w-full max-w-6 rounded-t bg-brand"
                        style={{ height: m.hours > 0 ? Math.max(2, (m.hours / Math.max(...monthlyHours.map((x) => x.hours))) * 72) : 0 }}
                      />
                      <span className="min-h-9 w-full whitespace-nowrap border-t border-ink-300 pt-1 text-center text-ink-500">
                        {date.toLocaleDateString("en-IN", { month: "short" })}
                        {(date.getMonth() === 0 || m === monthlyHours[0]) && <span className="block">{date.getFullYear()}</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </figure>
          )}

          {scopedTasks.length > 0 && !loadingClientTasks && (
            <input
              type="search"
              aria-label="Search this client's tasks"
              value={clientModalSearch}
              onChange={(e) => setClientModalSearch(e.target.value)}
              placeholder="Search this client's tasks"
              className={`${field} mb-4 w-full`}
            />
          )}
          {loadingClientTasks ? (
            <div role="status" aria-label="Loading tasks" className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : scopedTasks.length === 0 ? (
            <p className="py-10 text-center text-ink-500">
              {taskScope === "period" ? "No tasks logged in this AMC period." : "No tasks logged."}
            </p>
          ) : modalTasksByDate.length === 0 ? (
            <p className="py-10 text-center text-ink-500">No tasks match “{clientModalSearch}”.</p>
          ) : (
            <div className="space-y-4">
              {modalTasksByDate.map(([dateLabel, dayTasks]) => (
                <section key={dateLabel} className="overflow-hidden rounded-xl border border-ink-200">
                  <h3 className="flex items-center justify-between bg-ink-50 px-4 py-2.5 text-xs font-medium text-ink-700">
                    <span>{dateLabel}</span>
                    <span className="text-ink-500">
                      {countLabel(dayTasks.length, "task")},{" "}
                      {formatMinutesToHours(dayTasks.reduce((s, x) => s + x.durationMins, 0))} hrs
                    </span>
                  </h3>
                  <ul className="divide-y divide-ink-100 px-2">
                    {dayTasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        isAdmin={isAdmin}
                        onCopy={copyTask}
                        onEdit={(task) => setTaskForm({ task })}
                        onDelete={setDeletingTask}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Modal>
      )}

      {taskForm && (
        <TaskFormModal
          task={taskForm.task}
          clientId={taskForm.clientId}
          clients={clients}
          showToast={showToast}
          onSaved={onTasksChanged}
          onClose={() => setTaskForm(null)}
        />
      )}

      {detailsClient && (
        <ClientDetailsModal
          client={detailsClient}
          showToast={showToast}
          onSaved={(details) => {
            const update = (c: ClientItem) => (c.id === detailsClient.id ? { ...c, ...details } : c);
            setClients((prev) => prev.map(update));
            setSelectedClientForView((open) => open && update(open));
          }}
          onClose={() => setDetailsClient(null)}
        />
      )}

      {deletingTask && (
        <Modal title="Delete this task?" size="max-w-md" onClose={() => setDeletingTask(null)}>
          <p className="line-clamp-4 whitespace-pre-line rounded-lg bg-ink-50 p-3 text-ink-700">{deletingTask.description}</p>
          <p className="mt-3 text-ink-600">
            {deletingTask.client?.name} gets {formatDuration(deletingTask.durationMins)} back. This can&apos;t be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setDeletingTask(null)} className={btn.secondary}>
              Keep task
            </button>
            <button onClick={handleDeleteTask} disabled={confirmBusy} className={btn.danger}>
              {confirmBusy ? "Deleting…" : "Delete task"}
            </button>
          </div>
        </Modal>
      )}

      {emailClient && (
        <Modal
          title={`Email report for ${emailClient.name}`}
          description="Sends a summary of total, used and pending hours."
          size="max-w-md"
          closeOnBackdrop={false}
          onClose={() => setEmailClient(null)}
        >
          <form onSubmit={handleEmailReport} className="space-y-4">
            <label className="block text-xs font-medium text-ink-600">
              Send to
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                className={`${field} mt-1 block w-full font-normal`}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEmailClient(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={confirmBusy} className={btn.primary}>
                {confirmBusy ? "Sending…" : "Send report"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showLoginModal && (
        <Modal
          title="Admin login"
          description="Sign in to add tasks, sync the sheet and manage alerts."
          size="max-w-sm"
          closeOnBackdrop={false}
          onClose={() => setShowLoginModal(false)}
        >
          <form onSubmit={handleAdminLogin} className="space-y-4">
            <label className="block text-xs font-medium text-ink-600">
              Email
              <input
                type="email"
                required
                autoFocus
                autoComplete="username"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className={`${field} mt-1 block w-full font-normal`}
              />
            </label>
            <label className="block text-xs font-medium text-ink-600">
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className={`${field} mt-1 block w-full font-normal`}
              />
            </label>
            <button type="submit" disabled={loggingIn} className={`${btn.primary} min-h-11 w-full`}>
              {loggingIn ? "Signing in…" : "Log in"}
            </button>
          </form>
        </Modal>
      )}

      {paletteOpen && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}
      {toast && <Toast key={toast.id} toast={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
