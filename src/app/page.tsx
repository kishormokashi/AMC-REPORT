"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  AlertTriangle,
  X,
} from "lucide-react";
import { formatDateShort, formatMinutesToHours } from "@/lib/date-utils";
import { parseSmartTasks, ParsedTaskItem } from "@/lib/smart-parser";
import {
  exportAllClientsMasterExcel,
  exportClientReportExcel,
  exportClientReportPDF,
} from "@/lib/export-reports";

interface ClientItem {
  id: string;
  name: string;
  amcStartDate: string | null;
  amcEndDate: string | null;
  totalHours: number;
  usedMinutes: number;
  usedHours: number;
  remainingHours: number;
  status: string;
  contactEmail: string | null;
  taskCount: number;
}

interface TaskItem {
  id: string;
  clientId: string;
  date: string;
  description: string;
  durationMins: number;
  source: string;
  client: { id: string; name: string };
}

type ReportPeriod = "monthly" | "quarterly" | "yearly" | "custom";
type ClientStatusFilter = "ALL" | "ACTIVE" | "LOW" | "EXPIRED";
type ClientSortBy = "name" | "remaining" | "used";
type ActiveTab = "dashboard" | "smart-tasks" | "clients" | "task-log";

export default function DashboardPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showAlertsModal, setShowAlertsModal] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [taskSearch, setTaskSearch] = useState("");
  const [taskDateFilter, setTaskDateFilter] = useState("");
  const [taskLimit, setTaskLimit] = useState(25);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [runningMaint, setRunningMaint] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertRecipients, setAlertRecipients] = useState("");
  const [savingAlertConfig, setSavingAlertConfig] = useState(false);
  const [savingTasks, setSavingTasks] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Smart Quick-Paste state
  const [rawNote, setRawNote] = useState("");
  const [parsedPreview, setParsedPreview] = useState<ParsedTaskItem[]>([]);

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
  const [loadingClientTasks, setLoadingClientTasks] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editMins, setEditMins] = useState("45");
  const [editDate, setEditDate] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const showToast = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = async (limit = taskLimit, dateFilter = taskDateFilter) => {
    try {
      setLoading(true);
      const taskUrl = dateFilter
        ? `/api/tasks?from=${dateFilter}&to=${dateFilter}&limit=500`
        : `/api/tasks?limit=${limit}`;
      const [cRes, tRes, nRes, aRes, authRes] = await Promise.all([
        fetch("/api/clients"),
        fetch(taskUrl),
        fetch("/api/notes-sync"),
        fetch("/api/alerts/config"),
        fetch("/api/auth"),
      ]);
      const cData = await cRes.json();
      const tData = await tRes.json();
      const nData = await nRes.json();
      const aData = await aRes.json();
      const authData = await authRes.json();
      setClients(cData.clients || []);
      setTasks(tData.tasks || []);
      setIsAdmin(Boolean(authData.isAdmin));
      if (aData.alertEmail !== undefined) {
        setAlertRecipients(aData.alertEmail);
      }
      if (nData.dailyNotesDraft && !rawNote) {
        setRawNote(nData.dailyNotesDraft);
        window.localStorage.setItem("amc.dailyNotesDraft", nData.dailyNotesDraft);
      }
    } catch {
      showToast("err", "Failed to load dashboard data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const savedTab = window.localStorage.getItem("amc.activeTab") as ActiveTab | null;
    if (savedTab && ["dashboard", "smart-tasks", "clients", "task-log"].includes(savedTab)) {
      setActiveTab(savedTab);
    }

    const savedDraft = window.localStorage.getItem("amc.dailyNotesDraft");
    if (savedDraft) {
      setRawNote(savedDraft);
    }

    // 1. Load existing Supabase data immediately (zero delay)
    loadData(25);

    // 2. Silently sync Google Sheet & check Last Friday maintenance in background
    fetch("/api/sync-clients", { method: "POST" })
      .then((res) => (res.ok ? loadData(25) : null))
      .catch(() => null);

    fetch("/api/maintenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: false }),
    }).catch(() => null);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("amc.activeTab", activeTab);
    if (typeof window !== "undefined") {
      const targetHash = `#${activeTab}`;
      if (window.location.hash !== targetHash) {
        window.history.pushState({ tab: activeTab }, "", targetHash);
      }
    }
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const hash = window.location.hash.replace("#", "") as ActiveTab;
      if (["dashboard", "smart-tasks", "clients", "task-log"].includes(hash)) {
        if (hash === "smart-tasks" && !isAdmin) {
          setActiveTab("dashboard");
        } else {
          setActiveTab(hash);
        }
      } else {
        setActiveTab("dashboard");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isAdmin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedClientForView(null);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && activeTab === "smart-tasks") {
        e.preventDefault();
        handleSaveParsedTasks();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, parsedPreview, rawNote]);

  // Debounced parse for Smart Quick-Paste text (300ms)
  useEffect(() => {
    if (!rawNote.trim()) {
      setParsedPreview([]);
      return;
    }
    const timer = setTimeout(() => {
      const parsed = parseSmartTasks(
        rawNote,
        clients.map((c) => ({ id: c.id, name: c.name })),
        45
      );
      try {
        const savedAliases = JSON.parse(window.localStorage.getItem("amc.clientAliases") || "{}") as Record<string, string>;
        const withAliases = parsed.map((p) => {
          if (p.clientId) return p;
          const aliasClientId = savedAliases[p.clientName.toLowerCase()];
          const found = aliasClientId ? clients.find((c) => c.id === aliasClientId) : null;
          return found
            ? { ...p, clientId: found.id, clientName: found.name, matched: true }
            : p;
        });
        setParsedPreview(withAliases);
      } catch {
        setParsedPreview(parsed);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [rawNote, clients]);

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
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleAdminLogout = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    setIsAdmin(false);
    if (activeTab === "smart-tasks") setActiveTab("dashboard");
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
        body: JSON.stringify({ alertEmail: alertRecipients }),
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

  const handleSaveParsedTasks = async () => {
    const unmatched = parsedPreview.filter((p) => !p.clientId);
    if (unmatched.length > 0) {
      showToast(
        "err",
        `${unmatched.length} task(s) have unmatched clients. Please select the correct client from the dropdown before saving.`
      );
      return;
    }

    const ready = parsedPreview.filter((p) => p.clientId);
    if (ready.length === 0) {
      showToast("err", "No tasks to save.");
      return;
    }
    try {
      setSavingTasks(true);
      const res = await fetch("/api/notes-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawNote,
          tasks: ready.map((item) => ({
            clientId: item.clientId,
            date: item.date,
            description: item.description,
            durationMins: item.durationMins,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save tasks");
      showToast("ok", data.message || "Saved changes!");
      await loadData();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to save tasks");
    } finally {
      setSavingTasks(false);
    }
  };

  const handleOpenEditTask = (t: TaskItem) => {
    setEditingTask(t);
    setEditDesc(t.description);
    setEditMins(String(t.durationMins));
    setEditDate(String(t.date).slice(0, 10));
  };

  const handleSaveEditTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    try {
      setSavingEdit(true);
      const res = await fetch(`/api/tasks/${editingTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: editDesc,
          durationMins: Number(editMins) || 45,
          date: editDate,
        }),
      });
      if (!res.ok) throw new Error("Failed to update task");
      showToast("ok", "Task updated successfully.");
      setEditingTask(null);
      if (selectedClientForView) {
        handleOpenClientTasks(selectedClientForView);
      }
      await loadData();
    } catch {
      showToast("err", "Could not update task.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteTask = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this task?")) return;
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      showToast("ok", "Task deleted.");
      setClientModalTasks((prev) => prev.filter((t) => t.id !== id));
      await loadData();
    } catch {
      showToast("err", "Could not delete task.");
    }
  };



  const getPeriodRange = (period: ReportPeriod): { start: Date; end: Date; label: string } => {
    const now = new Date();
    if (period === "monthly") {
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now, label: "Monthly" };
    }
    if (period === "quarterly") {
      return { start: new Date(now.getFullYear(), now.getMonth() - 2, 1), end: now, label: "3 Months" };
    }
    if (period === "yearly") {
      return { start: new Date(now.getFullYear(), 0, 1), end: now, label: "Yearly" };
    }
    const start = customFrom ? new Date(customFrom) : new Date(now.getFullYear(), now.getMonth(), 1);
    const end = customTo ? new Date(`${customTo}T23:59:59.999Z`) : now;
    return {
      start,
      end,
      label: `${customFrom || "Start"} to ${customTo || "Today"}`,
    };
  };

  const handleDownloadReport = async (
    client: ClientItem,
    format: "pdf" | "excel",
    allHistory = false
  ) => {
    try {
      const { start, end, label } = getPeriodRange(reportPeriod);
      const res = await fetch(`/api/tasks?clientId=${client.id}`);
      const data = await res.json();
      const allClientTasks: TaskItem[] = data.tasks || [];

      const filtered = allHistory
        ? allClientTasks
        : allClientTasks.filter((t) => {
            const d = new Date(t.date);
            return d >= start && d <= end;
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
        showToast("err", `No tasks found for ${client.name} in "${finalLabel}".`);
        return;
      }

      if (format === "pdf") {
        exportClientReportPDF(client, clientTasks, finalLabel);
      } else {
        exportClientReportExcel(client, clientTasks, finalLabel);
      }
    } catch {
      showToast("err", "Failed to generate report.");
    }
  };

  const kpis = useMemo(() => {
    const active = clients.filter((c) => c.status === "ACTIVE").length;
    const totalPool = clients.reduce((s, c) => s + c.totalHours, 0);
    const totalUsed = clients.reduce((s, c) => s + c.usedHours, 0);
    const alerts = clients.filter(
      (c) => c.remainingHours <= 3 || c.status === "EXPIRED"
    ).length;
    return {
      active,
      totalPool: totalPool.toFixed(1),
      totalUsed: totalUsed.toFixed(1),
      alerts,
    };
  }, [clients]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = clients.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q)) return false;
      if (statusFilter === "EXPIRED") return c.status === "EXPIRED";
      if (statusFilter === "LOW") return c.status !== "EXPIRED" && c.remainingHours <= 3;
      if (statusFilter === "ACTIVE") return c.status !== "EXPIRED" && c.remainingHours > 3;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "remaining") return a.remainingHours - b.remainingHours;
      if (sortBy === "used") return b.usedHours - a.usedHours;
      return a.name.localeCompare(b.name);
    });
  }, [clients, searchQuery, statusFilter, sortBy]);

  const handleOpenClientTasks = async (client: ClientItem) => {
    setSelectedClientForView(client);
    setLoadingClientTasks(true);
    try {
      const res = await fetch(`/api/tasks?clientId=${client.id}`);
      const data = await res.json();
      setClientModalTasks(data.tasks || []);
    } catch {
      setClientModalTasks([]);
    } finally {
      setLoadingClientTasks(false);
    }
  };

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    ...(isAdmin
      ? [{ id: "smart-tasks" as ActiveTab, label: "Smart Daily Tasks", icon: <Sparkles className="h-4 w-4" /> }]
      : []),
    { id: "clients", label: "AMC Clients & Reports", icon: <Users className="h-4 w-4" /> },
    { id: "task-log", label: "Recent Task Log", icon: <Clock className="h-4 w-4" /> },
  ];

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-sm text-slate-700">
      {/* Desktop Sidebar (Fixed) */}
      <aside className="hidden h-screen w-64 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-100 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-medium text-white">
            A
          </div>
          <span className="text-base font-medium text-slate-800">AMC Vista</span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition ${
                activeTab === item.id
                  ? "bg-teal-50 font-medium text-teal-800"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.id === "clients" && clients.length > 0 && (
                <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                  {clients.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-4 text-xs text-slate-400">
          Default task time: 45 mins
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-medium text-white">
                  A
                </div>
                <span className="text-base font-medium text-slate-800">AMC Vista</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition ${
                    activeTab === item.id
                      ? "bg-teal-50 font-medium text-teal-800"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content (Independently Scrollable) */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        {/* Top Header */}
        <header className="sticky top-0 z-10 flex min-h-[72px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-base font-medium text-slate-800 sm:text-lg">
                {navItems.find((n) => n.id === activeTab)?.label || "AMC Client Vista"}
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                Hours tracking, smart task entry &amp; automated monthly maintenance
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isAdmin && (
              <button
                onClick={handleSyncSheet}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:px-4 sm:text-sm"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{syncing ? "Syncing..." : "Sync Google Sheet"}</span>
                <span className="sm:hidden">{syncing ? "..." : "Sync"}</span>
              </button>
            )}
            {isAdmin ? (
              <button
                onClick={handleAdminLogout}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 sm:text-sm"
              >
                Logout
              </button>
            ) : (
              <button
                onClick={() => setShowLoginModal(true)}
                className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 sm:px-4 sm:text-sm"
              >
                Admin Login
              </button>
            )}
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="mx-6 mt-4">
            <div
              className={`rounded-lg border px-4 py-2.5 text-xs ${
                toast.type === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {toast.text}
            </div>
          </div>
        )}

        <main className="w-full space-y-6 p-4 sm:p-6">
          {/* Dashboard Home Overview (No repeated full tables) */}
          {activeTab === "dashboard" && (
            <>
              <section id="overview" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Active AMC Clients</span>
                    <Users className="h-4 w-4 text-teal-600" />
                  </div>
                  <div className="mt-2 text-2xl font-normal text-slate-800">
                    {loading ? "-" : kpis.active}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Total Man-Hours Pool</span>
                    <Clock className="h-4 w-4 text-teal-600" />
                  </div>
                  <div className="mt-2 text-2xl font-normal text-slate-800">
                    {loading ? "-" : `${kpis.totalPool} hrs`}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Consumed Hours</span>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="mt-2 text-2xl font-normal text-slate-800">
                    {loading ? "-" : `${kpis.totalUsed} hrs`}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAlertsModal(true)}
                  className="w-full rounded-xl border border-amber-200 bg-white p-4 text-left transition hover:border-amber-300 hover:bg-amber-50/40"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Low Hours / Expired</span>
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-normal text-amber-700">
                      {loading ? "-" : `${kpis.alerts} Clients`}
                    </span>
                    <span className="text-xs text-amber-600 underline">View list</span>
                  </div>
                </button>
              </section>

              <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
                  <h2 className="text-base font-medium text-slate-800">Quick Actions</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Jump directly to your daily workflow without scrolling.
                  </p>
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {isAdmin ? (
                      <button
                        onClick={() => setActiveTab("smart-tasks")}
                        className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-left transition hover:bg-teal-50"
                      >
                        <Sparkles className="h-5 w-5 text-teal-700" />
                        <div>
                          <div className="font-medium text-teal-900">Paste Today&apos;s Tasks</div>
                          <div className="text-xs text-teal-700">Auto-detect client &amp; 45m time</div>
                        </div>
                      </button>
                    ) : (
                      <button
                        onClick={() => setActiveTab("task-log")}
                        className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-left transition hover:bg-teal-50"
                      >
                        <Clock className="h-5 w-5 text-teal-700" />
                        <div>
                          <div className="font-medium text-teal-900">Recent Task Log</div>
                          <div className="text-xs text-teal-700">View date-wise client work</div>
                        </div>
                      </button>
                    )}

                    <button
                      onClick={() => setActiveTab("clients")}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:bg-slate-100"
                    >
                      <Download className="h-5 w-5 text-slate-700" />
                      <div>
                        <div className="font-medium text-slate-800">Clients &amp; Timesheets</div>
                        <div className="text-xs text-slate-500">Download Monthly / Yearly PDF</div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Last Friday Auto-Maintenance Card */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-medium text-slate-800">
                        Monthly Auto-Maintenance
                      </h2>
                      <Wrench className="h-4 w-4 text-teal-600" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Runs on the last Friday of every month for all active AMC clients:
                    </p>
                    <ul className="mt-3 space-y-2 text-xs text-slate-600">
                      <li className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                        1. WordPress Core File Upgrade (45 min)
                      </li>
                      <li className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                        2. Plugins Upgrade &amp; Compatibility (45 min)
                      </li>
                    </ul>
                  </div>

                  {isAdmin && (
                    <>
                      <button
                        onClick={handleRunMaintenance}
                        disabled={runningMaint}
                        className="mt-4 w-full rounded-lg border border-teal-200 bg-teal-50 py-2 text-xs font-medium text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
                      >
                        {runningMaint ? "Running..." : "Run Monthly Maintenance Now"}
                      </button>

                      <div className="mt-4 border-t border-slate-100 pt-3">
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Alert Email Recipients (comma-separated)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={alertRecipients}
                            onChange={(e) => setAlertRecipients(e.target.value)}
                            placeholder="amc@ikf.co.in, manager@ikf.co.in"
                            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                          />
                          <button
                            onClick={handleSaveAlertRecipients}
                            disabled={savingAlertConfig}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            {savingAlertConfig ? "..." : "Save"}
                          </button>
                        </div>
                      </div>

                      <button
                        onClick={handleSendAlertEmail}
                        disabled={sendingAlert}
                        className="mt-2 w-full rounded-lg border border-amber-200 bg-amber-50 py-2 text-xs font-medium text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                      >
                        {sendingAlert ? "Sending Alert..." : "Send AMC Expiry Alert Email"}
                      </button>
                    </>
                  )}
                </div>
              </section>
              {/* Dashboard Charts: Top Clients & This Week Work Flow */}
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Top Clients by Consumed Hours */}
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-medium text-slate-800">
                    Top Clients (Consumed Hours)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Clients with highest AMC hours utilized
                  </p>
                  <div className="mt-4 space-y-3">
                    {[...clients]
                      .sort((a, b) => b.usedHours - a.usedHours)
                      .slice(0, 6)
                      .map((c) => {
                        const pct =
                          c.totalHours > 0
                            ? Math.min(100, Math.round((c.usedHours / c.totalHours) * 100))
                            : 0;
                        return (
                          <div key={c.id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <button
                                onClick={() => handleOpenClientTasks(c)}
                                className="font-medium text-slate-700 hover:text-teal-700 hover:underline"
                              >
                                {c.name}
                              </button>
                              <span className="text-slate-500">
                                {c.usedHours} / {c.totalHours} hrs ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  pct >= 90 ? "bg-amber-500" : "bg-teal-600"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    {clients.length === 0 && (
                      <p className="py-4 text-center text-xs text-slate-400">No client data yet.</p>
                    )}
                  </div>
                </div>

                {/* Last 7 Days Work Flow */}
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-medium text-slate-800">
                    This Week Work Flow (Last 7 Days)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Hours logged per day across all clients
                  </p>
                  <div className="mt-6 flex h-44 items-end justify-between gap-2 border-b border-slate-100 pb-2">
                    {(() => {
                      const days = Array.from({ length: 7 }).map((_, idx) => {
                        const d = new Date();
                        d.setDate(d.getDate() - (6 - idx));
                        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                        const dayMins = tasks
                          .filter((t) => String(t.date).slice(0, 10) === iso)
                          .reduce((s, t) => s + t.durationMins, 0);
                        const dayHrs = Number((dayMins / 60).toFixed(1));
                        const label = d.toLocaleDateString("en-IN", { weekday: "short" });
                        return { iso, dayHrs, label };
                      });
                      const maxHrs = Math.max(8, ...days.map((d) => d.dayHrs));
                      return days.map(({ iso, dayHrs, label }) => {
                        const barPct = Math.min(100, Math.round((dayHrs / maxHrs) * 100));
                        return (
                          <div key={iso} className="flex flex-1 flex-col items-center gap-1.5">
                            <span className="text-[11px] text-slate-500">
                              {dayHrs > 0 ? `${dayHrs}h` : ""}
                            </span>
                            <div className="flex h-28 w-full max-w-[36px] items-end rounded-md bg-slate-50">
                              <div
                                className="w-full rounded-md bg-teal-600 transition-all"
                                style={{ height: `${Math.max(barPct, dayHrs > 0 ? 8 : 0)}%` }}
                                title={`${iso}: ${dayHrs} hrs`}
                              />
                            </div>
                            <span className="text-xs text-slate-500">{label}</span>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              </section>
            </>
          )}

          {/* Smart Quick-Paste Daily Tasks Page */}
          {activeTab === "smart-tasks" && (
          <section id="smart-tasks" className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-medium text-slate-800">
                    Smart Quick-Paste Daily Tasks
                  </h2>
                  <p className="text-xs text-slate-500">
                    Paste date-wise notes from your Doc. Short client names &amp; time are auto-detected (blank = 45 min).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRawNote(
                        `03/12/2026\n- ador: Contact form bug fix (30 min)\n- advik: Homepage banner update\n- praj: Plugin compatibility check (1 hr)`
                      )
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Load Sample
                  </button>
                  {rawNote && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawNote("");
                        setParsedPreview([]);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={activeTab === "smart-tasks" ? 8 : 5}
                value={rawNote}
                onChange={(e) => {
                  setRawNote(e.target.value);
                  window.localStorage.setItem("amc.dailyNotesDraft", e.target.value);
                }}
                placeholder={`Paste your Google Doc notes here...\n\nExample:\n03/12/2026\n- ador: Contact form bug fix (30 min)\n- advik: Homepage banner update`}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />

              {parsedPreview.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span>Detected: <strong>{parsedPreview.length}</strong></span>
                  <span className="text-emerald-700">
                    Matched: <strong>{parsedPreview.filter((p) => p.clientId).length}</strong>
                  </span>
                  {parsedPreview.some((p) => !p.clientId) && (
                    <span className="text-amber-700">
                      Unmatched: <strong>{parsedPreview.filter((p) => !p.clientId).length}</strong>
                    </span>
                  )}
                  <span>
                    Total Time:{" "}
                    <strong>
                      {formatMinutesToHours(
                        parsedPreview.reduce((s, p) => s + p.durationMins, 0)
                      )}{" "}
                      hrs
                    </strong>
                  </span>
                </div>
              )}

              {parsedPreview.length > 0 && (
                <div className="mt-4 space-y-3">
                  <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Date</th>
                          <th className="px-3 py-2 font-medium">Matched Client</th>
                          <th className="px-3 py-2 font-medium">Task Description</th>
                          <th className="px-3 py-2 font-medium">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedPreview.map((item, idx) => (
                          <tr key={idx}>
                            <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                              {item.date}
                            </td>
                            <td className="px-3 py-2">
                              <select
                                value={item.clientId || ""}
                                onChange={(e) => {
                                  const selected = clients.find((c) => c.id === e.target.value);
                                  if (selected && item.clientName && item.clientName !== "Unmatched Client") {
                                    try {
                                      const aliases = JSON.parse(window.localStorage.getItem("amc.clientAliases") || "{}");
                                      aliases[item.clientName.toLowerCase()] = selected.id;
                                      window.localStorage.setItem("amc.clientAliases", JSON.stringify(aliases));
                                    } catch {}
                                  }
                                  setParsedPreview((prev) =>
                                    prev.map((p, i) =>
                                      i === idx
                                        ? {
                                            ...p,
                                            clientId: selected ? selected.id : null,
                                            clientName: selected ? selected.name : "Unmatched",
                                            matched: Boolean(selected),
                                          }
                                        : p
                                    )
                                  );
                                }}
                                className={`rounded border px-2 py-1 text-xs ${
                                  item.matched
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                                }`}
                              >
                                <option value="">-- Select Client --</option>
                                {clients.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 text-slate-700">{item.description}</td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                                {item.durationMins >= 60
                                  ? `${formatMinutesToHours(item.durationMins)} hrs`
                                  : `${item.durationMins} min`}
                              </span>
                              {item.isDefaultDuration && (
                                <span className="ml-1 text-[10px] text-slate-400">
                                  (auto)
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={handleSaveParsedTasks}
                      disabled={savingTasks}
                      className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition hover:bg-teal-800 disabled:opacity-50"
                    >
                      {savingTasks ? "Saving..." : `Save ${parsedPreview.filter((p) => p.clientId).length} Task(s)`}
                    </button>
                  </div>
                </div>
              )}
          </section>
          )}

          {/* Clients & Timesheet Reports Table */}
          {activeTab === "clients" && (
          <section id="clients-table" className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-medium text-slate-800">
                  AMC Clients &amp; Timesheet Reports
                </h2>
                <p className="text-xs text-slate-500">
                  Select report period and download client-ready PDF or Excel timesheets.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search client..."
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as ClientStatusFilter)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active</option>
                  <option value="LOW">Low Hours</option>
                  <option value="EXPIRED">Expired</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ClientSortBy)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                >
                  <option value="name">Sort: Name</option>
                  <option value="used">Sort: Most Used</option>
                  <option value="remaining">Sort: Lowest Pending</option>
                </select>

                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  {(["monthly", "quarterly", "yearly", "custom"] as ReportPeriod[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => setReportPeriod(p)}
                      className={`rounded-md px-2.5 py-1 capitalize transition ${
                        reportPeriod === p
                          ? "bg-white text-teal-800 shadow-xs"
                          : "text-slate-600 hover:text-slate-800"
                      }`}
                    >
                      {p === "quarterly" ? "3 Months" : p}
                    </button>
                  ))}
                </div>

                {reportPeriod === "custom" && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2 py-1"
                    />
                    <span className="text-slate-400">to</span>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2 py-1"
                    />
                  </div>
                )}

                <button
                  onClick={() => exportAllClientsMasterExcel(filteredClients)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Export All (Excel)
                </button>

                {(searchQuery || statusFilter !== "ALL" || sortBy !== "name") && (
                  <button
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("ALL");
                      setSortBy("name");
                    }}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Client Name</th>
                    <th className="px-4 py-3 font-medium">AMC Period</th>
                    <th className="px-4 py-3 font-medium">Total Hrs</th>
                    <th className="px-4 py-3 font-medium">Used Hrs</th>
                    <th className="px-4 py-3 font-medium">Pending Hrs</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="py-3 pl-4 text-right font-medium">Tasks &amp; Reports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClients.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No clients found. Click &quot;Sync Google Sheet&quot; or &quot;Add Client&quot; to get started.
                      </td>
                    </tr>
                  ) : (
                    filteredClients.map((c) => {
                      const pct =
                        c.totalHours > 0
                          ? Math.min(100, Math.round((c.usedHours / c.totalHours) * 100))
                          : 0;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 pr-4">
                            <button
                              onClick={() => handleOpenClientTasks(c)}
                              className="text-left font-medium text-teal-700 hover:underline"
                            >
                              {c.name}
                            </button>
                            <div className="text-xs text-slate-400">
                              {c.taskCount} task(s)
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                            {c.amcStartDate || c.amcEndDate
                              ? `${formatDateShort(c.amcStartDate || "")} – ${formatDateShort(c.amcEndDate || "")}`
                              : "—"}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{c.totalHours} hrs</td>
                          <td className="px-4 py-3 text-slate-700">{c.usedHours} hrs</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="w-16 text-slate-700">
                                {c.remainingHours} hrs
                              </span>
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${
                                    pct >= 90 ? "bg-amber-500" : "bg-teal-600"
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] ${
                                c.status === "EXPIRED"
                                  ? "bg-rose-50 text-rose-700"
                                  : c.remainingHours <= 3
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {c.status === "EXPIRED"
                                ? "Expired"
                                : c.remainingHours <= 3
                                ? "Low Hours"
                                : "Active"}
                            </span>
                          </td>
                          <td className="py-3.5 pl-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleOpenClientTasks(c)}
                                className="rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                              >
                                View Tasks
                              </button>
                              <button
                                onClick={() => handleDownloadReport(c, "pdf")}
                                title="Download PDF Timesheet"
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                              >
                                <FileText className="h-3.5 w-3.5 text-rose-600" />
                                PDF
                              </button>
                              <button
                                onClick={() => handleDownloadReport(c, "excel")}
                                title="Download Excel Timesheet"
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                              >
                                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                                Excel
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {tasks.length >= taskLimit && (
              <div className="mt-4 flex justify-center">
                <button
                  onClick={() => {
                    const next = taskLimit + 50;
                    setTaskLimit(next);
                    loadData(next);
                  }}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Load More Tasks
                </button>
              </div>
            )}
          </section>
          )}

          {/* Recent Tasks Log */}
          {activeTab === "task-log" && (
          <section id="recent-tasks" className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-medium text-slate-800">
                  Recent Daily Tasks
                </h2>
                {taskDateFilter && (
                  <p className="text-xs text-teal-700">
                    Showing {tasks.length} task(s) on {formatDateShort(taskDateFilter)} • Total:{" "}
                    {formatMinutesToHours(tasks.reduce((s, t) => s + t.durationMins, 0))} hrs
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10);
                    setTaskDateFilter(today);
                    loadData(taskLimit, today);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Today
                </button>
                <button
                  onClick={() => {
                    const y = new Date();
                    y.setDate(y.getDate() - 1);
                    const yIso = y.toISOString().slice(0, 10);
                    setTaskDateFilter(yIso);
                    loadData(taskLimit, yIso);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Yesterday
                </button>
                <input
                  type="date"
                  value={taskDateFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTaskDateFilter(val);
                    loadData(taskLimit, val);
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
                />
                {taskDateFilter && (
                  <button
                    onClick={() => {
                      setTaskDateFilter("");
                      loadData(taskLimit, "");
                    }}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Clear Date
                  </button>
                )}
                <input
                  type="text"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Search by client or task..."
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none sm:w-64"
                />
              </div>
            </div>
            <div className="space-y-5">
              {Object.entries(
                tasks
                  .filter((t) => {
                    const q = taskSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      t.description.toLowerCase().includes(q) ||
                      (t.client?.name || "").toLowerCase().includes(q)
                    );
                  })
                  .reduce<Record<string, Record<string, { clientName: string; items: TaskItem[] }>>>(
                    (acc, t) => {
                      const dateLabel = formatDateShort(t.date);
                      const clientName = t.client?.name || "Unknown";
                      if (!acc[dateLabel]) acc[dateLabel] = {};
                      if (!acc[dateLabel][t.clientId]) {
                        acc[dateLabel][t.clientId] = { clientName, items: [] };
                      }
                      acc[dateLabel][t.clientId].items.push(t);
                      return acc;
                    },
                    {}
                  )
              ).map(([dateLabel, clientsMap], dateIdx) => {
                const isEvenDate = dateIdx % 2 === 0;
                const clientGroups = Object.entries(clientsMap);
                const dayTotalMins = clientGroups.reduce(
                  (sum, [, g]) => sum + g.items.reduce((s, x) => s + x.durationMins, 0),
                  0
                );
                const dayTaskCount = clientGroups.reduce((sum, [, g]) => sum + g.items.length, 0);

                return (
                  <div
                    key={dateLabel}
                    className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                  >
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <span className="inline-flex items-center gap-2 text-base font-medium text-slate-800">
                        <Calendar className="h-4 w-4 text-teal-700" />
                        {dateLabel}
                      </span>
                      <span className="text-xs text-slate-500">
                        {clientGroups.length} client(s) • {dayTaskCount} task(s) •{" "}
                        {formatMinutesToHours(dayTotalMins)} hrs
                      </span>
                    </div>

                    <div className="space-y-6">
                      {clientGroups.map(([clientId, group]) => (
                        <div key={clientId}>
                          <div className="mb-2.5 flex items-center justify-between">
                            <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-800">
                              <span className="h-2 w-2 rounded-full bg-teal-600" />
                              {group.clientName}
                            </span>
                            <span className="text-xs text-slate-400">
                              {group.items.length} task(s) •{" "}
                              {formatMinutesToHours(
                                group.items.reduce((s, x) => s + x.durationMins, 0)
                              )}{" "}
                              hrs
                            </span>
                          </div>
                          <div className="space-y-1.5 pl-4">
                            {group.items.map((t, idx) => (
                              <div
                                key={t.id}
                                className="group flex items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-sm transition hover:bg-slate-50"
                              >
                                <div className="flex min-w-0 flex-1 gap-2 text-slate-700">
                                  <span className="shrink-0 font-medium text-slate-400">
                                    {idx + 1}.
                                  </span>
                                  <span className="min-w-0 break-words whitespace-pre-line">
                                    {t.description}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <span className="rounded bg-white px-2 py-0.5 text-xs text-slate-600">
                                    {t.durationMins >= 60
                                      ? `${formatMinutesToHours(t.durationMins)} hrs`
                                      : `${t.durationMins} min`}
                                  </span>
                                  <button
                                    onClick={() => {
                                      navigator.clipboard.writeText(t.description);
                                      showToast("ok", "Task copied to clipboard.");
                                    }}
                                    className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                                    title="Copy task"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                  {isAdmin && (
                                    <>
                                      <button
                                        onClick={() => handleOpenEditTask(t)}
                                        className="rounded p-1 text-slate-400 hover:bg-white hover:text-teal-700"
                                        title="Edit task"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteTask(t.id)}
                                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                        title="Delete task"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {tasks.length === 0 && (
                <div className="py-8 text-center text-sm text-slate-400">
                  No tasks logged yet.
                </div>
              )}
            </div>
            {tasks.length >= taskLimit && (
              <div className="mt-4 flex justify-center">
                <button
                  onClick={() => {
                    const next = taskLimit + 50;
                    setTaskLimit(next);
                    loadData(next);
                  }}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Load More Tasks
                </button>
              </div>
            )}
          </section>
          )}
        </main>
      </div>

      {/* Client Tasks Detail Modal (Wider + Clean URL Wrapping) */}
      {selectedClientForView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-base font-medium text-slate-800">
                  {selectedClientForView.name} — Task History
                </h3>
                <p className="mt-0.5 text-sm text-slate-500">
                  {(() => {
                    const liveUsed =
                      clientModalTasks.length > 0
                        ? Number(
                            (
                              clientModalTasks.reduce((s, t) => s + t.durationMins, 0) / 60
                            ).toFixed(2)
                          )
                        : selectedClientForView.usedHours;
                    const livePending = Number(
                      (selectedClientForView.totalHours - liveUsed).toFixed(2)
                    );
                    return (
                      <>
                        Total: {selectedClientForView.totalHours} hrs &nbsp;|&nbsp; Used:{" "}
                        {liveUsed} hrs &nbsp;|&nbsp; Pending: {livePending} hrs
                      </>
                    );
                  })()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownloadReport(selectedClientForView, "pdf", true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <FileText className="h-3.5 w-3.5 text-rose-600" />
                  PDF
                </button>
                <button
                  onClick={() => handleDownloadReport(selectedClientForView, "excel", true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  Excel
                </button>
                {isAdmin && (
                  <button
                    onClick={async () => {
                      const to = window.prompt(
                        "Enter recipient email for this report summary:",
                        selectedClientForView.contactEmail || ""
                      );
                      if (!to) return;
                      const res = await fetch("/api/reports/email", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          to,
                          clientName: selectedClientForView.name,
                          summary: `Total AMC Hours: ${selectedClientForView.totalHours} hrs\nConsumed Hours: ${selectedClientForView.usedHours} hrs\nPending Hours: ${selectedClientForView.remainingHours} hrs\nTotal Tasks Logged: ${clientModalTasks.length}`,
                        }),
                      });
                      const data = await res.json();
                      showToast(res.ok ? "ok" : "err", data.message || data.error || "Done");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
                  >
                    Email Report
                  </button>
                )}
                <button
                  onClick={() => setSelectedClientForView(null)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {clientModalTasks.length > 0 && (
                <div className="mb-4">
                  <input
                    type="text"
                    value={clientModalSearch}
                    onChange={(e) => setClientModalSearch(e.target.value)}
                    placeholder="Search tasks in history..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              )}
              {loadingClientTasks ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Loading tasks...
                </p>
              ) : clientModalTasks.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No tasks logged yet for {selectedClientForView.name}.
                </p>
              ) : (
                <div className="space-y-5">
                  {Object.entries(
                    clientModalTasks
                      .filter((t) =>
                        !clientModalSearch.trim()
                          ? true
                          : t.description
                              .toLowerCase()
                              .includes(clientModalSearch.trim().toLowerCase())
                      )
                      .reduce<Record<string, TaskItem[]>>((acc, t) => {
                      const dKey = formatDateShort(t.date);
                      if (!acc[dKey]) acc[dKey] = [];
                      acc[dKey].push(t);
                      return acc;
                    }, {})
                  ).map(([dateLabel, dayTasks]) => (
                    <div key={dateLabel} className="rounded-lg border border-slate-200">
                      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700">
                        <span>{dateLabel}</span>
                        <span className="text-slate-500">
                          {dayTasks.length} task(s) •{" "}
                          {formatMinutesToHours(
                            dayTasks.reduce((s, x) => s + x.durationMins, 0)
                          )}{" "}
                          hrs
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {dayTasks.map((t, idx) => (
                          <div
                            key={t.id}
                            className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm"
                          >
                            <div className="flex min-w-0 flex-1 gap-2.5 text-slate-700">
                              <span className="shrink-0 font-medium text-slate-400">{idx + 1}.</span>
                              <span className="min-w-0 break-words whitespace-pre-line">{t.description}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                                {t.durationMins >= 60
                                  ? `${formatMinutesToHours(t.durationMins)} hrs`
                                  : `${t.durationMins} min`}
                              </span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(t.description);
                                  showToast("ok", "Task copied to clipboard.");
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                title="Copy task description"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                              {isAdmin && (
                                <>
                                  <button
                                    onClick={() => handleOpenEditTask(t)}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-teal-700"
                                    title="Edit task"
                                  >
                                    <Edit3 className="h-4 w-4" />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteTask(t.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Delete task"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-medium text-slate-800">Edit Task</h3>
            <form onSubmit={handleSaveEditTask} className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Date</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Duration (mins)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editMins}
                    onChange={(e) => setEditMins(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">Task Description</label>
                <textarea
                  rows={4}
                  required
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 p-3 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Low Hours / Expired Clients Modal */}
      {showAlertsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-base font-medium text-slate-800">
                  Low Hours &amp; Expired AMC Clients
                </h3>
                <p className="text-xs text-slate-500">
                  Clients with &le; 3 remaining hours or expired AMC dates
                </p>
              </div>
              <button
                onClick={() => setShowAlertsModal(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <div className="divide-y divide-slate-100">
                {clients
                  .filter((c) => c.remainingHours <= 3 || c.status === "EXPIRED")
                  .map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <button
                          onClick={() => {
                            setShowAlertsModal(false);
                            handleOpenClientTasks(c);
                          }}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          {c.name}
                        </button>
                        <div className="text-xs text-slate-500">
                          AMC End: {c.amcEndDate ? formatDateShort(c.amcEndDate) : "—"} • Used:{" "}
                          {c.usedHours} / {c.totalHours} hrs
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-700">
                          Pending: {c.remainingHours} hrs
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs ${
                            c.status === "EXPIRED"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {c.status === "EXPIRED" ? "Expired" : "Low Hours"}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Login Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-medium text-slate-800">Super Admin Login</h3>
            <p className="mt-1 text-xs text-slate-500">
              Sign in to add tasks, sync sheets, or manage alerts.
            </p>
            <form onSubmit={handleAdminLogin} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs text-slate-600">Admin Email</label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="amc@ikf.co.in"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">Password</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLoginModal(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loggingIn}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {loggingIn ? "Signing in..." : "Login"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
