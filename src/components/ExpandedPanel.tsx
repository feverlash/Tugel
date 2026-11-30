import { ExternalLink, Settings, Square, X } from "lucide-react";
import { useIslandStore } from "../store/useIslandStore";
import { formatCompactDuration, formatStopwatch } from "../utils/format";
import { TaskListView } from "./TaskListView";
import { LogsView } from "./LogsView";

export function ExpandedPanel({ onClose }: { onClose: () => void }) {
  const activeSession = useIslandStore((s) => s.activeSession);
  const elapsedSeconds = useIslandStore((s) => s.elapsedSeconds);
  const todayTotalSeconds = useIslandStore((s) => s.todayTotalSeconds);
  const activeTab = useIslandStore((s) => s.activeTab);
  const setActiveTab = useIslandStore((s) => s.setActiveTab);
  const stopTimer = useIslandStore((s) => s.stopTimer);
  const sleepPrompt = useIslandStore((s) => s.sleepPrompt);
  const resolveSleepGap = useIslandStore((s) => s.resolveSleepGap);
  const openManager = useIslandStore((s) => s.openManager);
  const error = useIslandStore((s) => s.error);
  const clearError = useIslandStore((s) => s.clearError);

  const launchManager = (tab: "bulk" | "reports" | "settings") => {
    void openManager(tab);
    onClose();
  };

  return (
    <div className="flex w-[420px] flex-col gap-3 p-3.5 text-[var(--text-primary)]">
      {/* Header & Tabs */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              activeSession ? "bg-[#10B981]" : "bg-[#3B82F6]"
            }`}
          />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {activeSession ? "Active Session" : "Tugel"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setActiveTab("tasks")}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                activeTab === "tasks"
                  ? "bg-[var(--accent-blue-bg)] font-medium text-[var(--accent-blue-text)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Tasks
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("logs")}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                activeTab === "logs"
                  ? "bg-[var(--accent-blue-bg)] font-medium text-[var(--accent-blue-text)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Logs
            </button>
          </div>

          <button
            type="button"
            title="Open Settings & Manager"
            onClick={() => launchManager("settings")}
            className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--accent-blue-bg)] hover:text-[var(--accent-blue-text)]"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Close (Esc)"
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Active Session Card */}
      {activeSession && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent-emerald-border)] bg-[var(--accent-emerald-bg)] px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {activeSession.task_title}
            </div>
            {activeSession.project_name && (
              <span
                className="mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: `${activeSession.project_color || "#3B82F6"}22`,
                  color: activeSession.project_color || "#3B82F6",
                }}
              >
                #{activeSession.project_name}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <span className="tabular-nums-mono text-[20px] font-bold tracking-tight text-[var(--text-primary)]">
              {formatStopwatch(elapsedSeconds)}
            </span>
            <button
              type="button"
              onClick={() => void stopTimer()}
              className="flex items-center gap-1 rounded-xl bg-[var(--accent-red-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-red-text)] transition-colors hover:opacity-90"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              Stop
            </button>
          </div>
        </div>
      )}

      {/* Sleep / Crash Recovery Prompt */}
      {sleepPrompt && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] p-2.5 text-[11px]">
          <div className="font-medium text-[var(--accent-amber-text)]">
            {sleepPrompt.is_crash_recovery ? "Recovered session" : "Sleep gap"}{" "}
            ({formatCompactDuration(sleepPrompt.gap_seconds)}) on &ldquo;
            {sleepPrompt.task_title}&rdquo;
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void resolveSleepGap(sleepPrompt.entry_id, "discard")
              }
              className="rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] px-2 py-1 text-[10px] font-semibold text-[var(--accent-amber-text)] hover:opacity-90"
            >
              Cut at Last Active
            </button>
            <button
              type="button"
              onClick={() => void resolveSleepGap(sleepPrompt.entry_id, "keep")}
              className="rounded-lg bg-[var(--surface-hover)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-active)]"
            >
              Keep Time
            </button>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="flex items-center justify-between rounded-xl border border-[var(--accent-red-border)] bg-[var(--accent-red-bg)] px-2.5 py-1.5 text-[11px] text-[var(--accent-red-text)]">
          <span className="truncate">{error}</span>
          <button type="button" onClick={clearError} className="ml-2 text-[var(--accent-red-text)]">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Body (Tasks or Today's Quick Logs) */}
      {activeTab === "tasks" ? <TaskListView /> : <LogsView />}

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--text-muted)]">
        <span>
          Today:{" "}
          <strong className="tabular-nums-mono font-semibold text-[var(--text-secondary)]">
            {formatCompactDuration(todayTotalSeconds)}
          </strong>
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => launchManager("reports")}
            className="flex items-center gap-1 text-[var(--accent-blue-text)] transition-colors hover:opacity-85"
          >
            <ExternalLink className="h-3 w-3" />
            Open Manager
          </button>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
