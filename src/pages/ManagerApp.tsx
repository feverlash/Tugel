import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  BarChart3,
  FolderKanban,
  ListChecks,
  Settings,
  Square,
} from "lucide-react";
import type {
  ActiveSession,
  AppSettings,
  InitialData,
  ManagerTab,
  Project,
  TickPayload,
} from "../types/island";
import { DEFAULT_SETTINGS } from "../store/useIslandStore";
import { useTheme } from "../hooks/useTheme";
import { useUpdater } from "../hooks/useUpdater";
import { formatStopwatch } from "../utils/format";
import { invokeWithStateRetry } from "../utils/tauri";
import { ManagerBulkTab } from "./ManagerBulkTab";
import { ManagerProjectsTab } from "./ManagerProjectsTab";
import { ManagerReportsTab } from "./ManagerReportsTab";
import { ManagerSettingsTab } from "./ManagerSettingsTab";

export function ManagerApp() {
  const [tab, setTab] = useState<ManagerTab>("bulk");
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useTheme(settings.theme);
  const updater = useUpdater(settingsLoaded, settings.auto_check_updates);

  const loadSharedState = useCallback(async () => {
    const [initial, allProjects] = await Promise.all([
      invokeWithStateRetry<InitialData>("get_initial_data"),
      invokeWithStateRetry<Project[]>("get_projects", { includeArchived: true }),
    ]);
    const now = Math.floor(Date.now() / 1000);
    setActiveSession(initial.active_session);
    setElapsedSeconds(
      initial.active_session
        ? Math.max(0, now - initial.active_session.start_ts)
        : 0
    );
    setSettings(initial.settings);
    setSettingsLoaded(true);
    setProjects(allProjects);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    void loadSharedState();

    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const pushListener = async <T,>(
      event: string,
      handler: (payload: T) => void
    ) => {
      const unlisten = await listen<T>(event, (e) => handler(e.payload));
      if (disposed) {
        unlisten();
      } else {
        unlisteners.push(unlisten);
      }
    };

    const setup = async () => {
      await pushListener<TickPayload>("island://tick", (payload) => {
        setElapsedSeconds(payload.elapsed_seconds);
      });
      await pushListener<ActiveSession>("island://timer-started", (payload) => {
        const now = Math.floor(Date.now() / 1000);
        setActiveSession(payload);
        setElapsedSeconds(Math.max(0, now - payload.start_ts));
      });
      await pushListener("island://timer-stopped", () => {
        setActiveSession(null);
        setElapsedSeconds(0);
      });
      await pushListener("tasks-changed", () => {
        void loadSharedState();
      });
      await pushListener<AppSettings>("island://settings-updated", (payload) => {
        setSettings(payload);
      });
      await pushListener<string>("manager://switch-tab", (payload) => {
        if (
          payload === "bulk" ||
          payload === "projects" ||
          payload === "reports" ||
          payload === "settings"
        ) {
          setTab(payload);
        }
      });
    };
    void setup();

    return () => {
      disposed = true;
      for (const u of unlisteners) u();
    };
  }, [loadSharedState]);

  const handleUpdateSettings = async (updates: Record<string, string>) => {
    const updated = await invoke<AppSettings>("update_settings", { updates });
    setSettings(updated);
  };

  const handleStartTimer = async (taskId: string) => {
    await invoke("start_timer", { taskId });
  };

  const handleStopTimer = async () => {
    await invoke("stop_timer");
  };

  const navItems: { id: ManagerTab; label: string; icon: typeof ListChecks }[] = [
    { id: "bulk", label: "Tasks & Logs", icon: ListChecks },
    { id: "projects", label: "Projects", icon: FolderKanban },
    { id: "reports", label: "Reports & Export", icon: BarChart3 },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className="flex h-screen w-screen bg-[var(--surface-window)] text-[var(--text-primary)]">
      {/* Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--surface-sidebar)] p-4">
        <div>
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <img
              src="/logo.png"
              alt="Tugel logo"
              className="h-7 w-7 rounded-lg object-cover"
            />
            <div>
              <div className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Tugel
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">Manager Workspace</div>
            </div>
          </div>

          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const hasUpdateBadge =
                item.id === "settings" &&
                (updater.status === "available" ||
                  updater.status === "downloading" ||
                  updater.status === "installing");
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent-blue-bg)] text-[var(--accent-blue-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {hasUpdateBadge && (
                    <span
                      title={`Update v${updater.availableVersion ?? ""} available`}
                      className="rounded-full bg-[#3B82F6] px-1.5 py-0.5 text-[9px] font-semibold text-white"
                    >
                      New
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Live Synchronised Timer Card */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-xs">
          {activeSession ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-emerald-text)]">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                Running
              </div>
              <div className="truncate font-medium text-[var(--text-primary)]">
                {activeSession.task_title}
              </div>
              {activeSession.project_name && (
                <div className="truncate text-[11px] text-[var(--accent-blue-text)]">
                  Project: {activeSession.project_name}
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="tabular-nums-mono text-sm font-bold text-[var(--text-primary)]">
                  {formatStopwatch(elapsedSeconds)}
                </span>
                <button
                  type="button"
                  onClick={() => void handleStopTimer()}
                  className="flex items-center gap-1 rounded-lg bg-[var(--accent-red-bg)] px-2 py-1 text-[10px] font-semibold text-[var(--accent-red-text)] hover:opacity-90"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  Stop
                </button>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[var(--text-muted)]">
              No active timer running.
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden p-6">
        <div className="mb-5 flex items-center justify-between">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            {navItems.find((i) => i.id === tab)?.label}
          </h1>
        </div>

        <div className="min-h-0 flex-1">
          {tab === "bulk" && (
            <ManagerBulkTab
              projects={projects}
              activeTaskId={activeSession?.task_id ?? null}
              onStartTimer={handleStartTimer}
              onStopTimer={handleStopTimer}
              refreshTick={refreshTick}
            />
          )}
          {tab === "projects" && <ManagerProjectsTab projects={projects} />}
          {tab === "reports" && <ManagerReportsTab refreshTick={refreshTick} />}
          {tab === "settings" && (
            <ManagerSettingsTab
              settings={settings}
              onUpdate={handleUpdateSettings}
              updater={updater}
            />
          )}
        </div>
      </main>
    </div>
  );
}
