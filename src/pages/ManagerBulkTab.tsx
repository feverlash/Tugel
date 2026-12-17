import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FileSpreadsheet, Play, Plus, Upload } from "lucide-react";
import { TaskSuggestionList } from "../components/TaskSuggestionList";
import type { Project, TaskDto, TimeEntryDto } from "../types/island";
import { daysAgoDateStr, parseDateTimeLocalToUnix } from "../utils/format";
import { invokeWithStateRetry } from "../utils/tauri";
import { getTaskRecommendations } from "../utils/taskRecommendations";
import { ManagerLogsTable, type EntryUpdateInput } from "./ManagerLogsTable";
import { ManagerTasksTable, type TaskUpdateInput } from "./ManagerTasksTable";

interface Props {
  projects: Project[];
  activeTaskId: string | null;
  onStartTimer: (taskId: string) => Promise<void>;
  onStopTimer: () => Promise<void>;
  refreshTick: number;
}

interface ImportCsvResult {
  tasks_created: number;
  entries_created: number;
  rows_skipped: number;
}

export function ManagerBulkTab({
  projects,
  activeTaskId,
  onStartTimer,
  onStopTimer,
  refreshTick,
}: Props) {
  const [subTab, setSubTab] = useState<"logs" | "tasks">("logs");
  const [startDate, setStartDate] = useState(daysAgoDateStr(6));
  const [endDate, setEndDate] = useState(daysAgoDateStr(0));
  const [projectFilter, setProjectFilter] = useState("");
  const [showCompleted, setShowCompleted] = useState(true);

  const [entries, setEntries] = useState<TimeEntryDto[]>([]);
  const [allTasks, setAllTasks] = useState<TaskDto[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkTaskTarget, setBulkTaskTarget] = useState("");
  const [bulkProjectTarget, setBulkProjectTarget] = useState("");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProjectId, setNewTaskProjectId] = useState("");
  const [taskSuggestOpen, setTaskSuggestOpen] = useState(false);
  const [taskHighlightIdx, setTaskHighlightIdx] = useState(-1);

  const [manualTaskId, setManualTaskId] = useState("__new__");
  const [manualNewTaskTitle, setManualNewTaskTitle] = useState("");
  const [manualNewTaskProjectId, setManualNewTaskProjectId] = useState("");
  const [manualSuggestOpen, setManualSuggestOpen] = useState(false);
  const [manualHighlightIdx, setManualHighlightIdx] = useState(-1);
  const [manualDate, setManualDate] = useState(daysAgoDateStr(0));
  const [manualStart, setManualStart] = useState("09:00");
  const [manualEnd, setManualEnd] = useState("10:00");

  const taskSuggestions = useMemo(
    () => getTaskRecommendations(newTaskTitle, allTasks, 5),
    [newTaskTitle, allTasks]
  );
  const manualSuggestions = useMemo(
    () => getTaskRecommendations(manualNewTaskTitle, allTasks, 5),
    [manualNewTaskTitle, allTasks]
  );

  const showStatus = (msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  const loadData = useCallback(async () => {
    const [eRows, tRows] = await Promise.all([
      invokeWithStateRetry<TimeEntryDto[]>("get_entries_range", {
        startDate,
        endDate,
        projectId: projectFilter || null,
      }),
      invokeWithStateRetry<TaskDto[]>("get_all_tasks", { includeCompleted: true }),
    ]);
    setEntries(eRows);
    setAllTasks(tRows);
    setManualTaskId((prev) => {
      if (prev !== "__new__" && tRows.some((t) => t.id === prev)) return prev;
      return tRows.length > 0 ? tRows[0].id : "__new__";
    });
  }, [startDate, endDate, projectFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshTick]);

  useEffect(() => {
    setSelectedIds([]);
  }, [subTab]);

  const filteredTasks = allTasks.filter((t) => {
    if (!showCompleted && t.is_completed) return false;
    if (!projectFilter) return true;
    if (projectFilter === "__none__") return t.project_id === null;
    return t.project_id === projectFilter;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = (ids: string[]) => {
    setSelectedIds((prev) => (prev.length === ids.length ? [] : ids));
  };

  const handleBulkEntries = async (action: "delete" | "set_task" | "set_project") => {
    if (selectedIds.length === 0) return;
    if (action === "set_project") {
      const targetTaskIds = Array.from(
        new Set(
          entries
            .filter((entry) => selectedIds.includes(entry.id))
            .map((entry) => entry.task_id)
        )
      );
      if (targetTaskIds.length > 0) {
        await invoke("bulk_update_tasks", {
          taskIds: targetTaskIds,
          action: "set_project",
          projectId: bulkProjectTarget || null,
        });
      }
    } else {
      await invoke("bulk_update_entries", {
        entryIds: selectedIds,
        action,
        taskId: action === "set_task" ? bulkTaskTarget || null : null,
      });
    }
    setSelectedIds([]);
    await loadData();
  };

  const handleBulkTasks = async (
    action: "complete" | "reopen" | "set_project" | "delete"
  ) => {
    if (selectedIds.length === 0) return;
    await invoke("bulk_update_tasks", {
      taskIds: selectedIds,
      action,
      projectId: action === "set_project" ? bulkProjectTarget || null : null,
    });
    setSelectedIds([]);
    await loadData();
  };

  const handleUpdateEntryRow = async (input: EntryUpdateInput) => {
    if (input.startTs !== input.origStartTs || input.endTs !== input.origEndTs) {
      await invoke("update_time_entry", {
        entryId: input.entryId,
        startTs: input.startTs,
        endTs: input.endTs,
      });
    }

    if (input.taskId !== input.origTaskId) {
      await invoke("bulk_update_entries", {
        entryIds: [input.entryId],
        action: "set_task",
        taskId: input.taskId,
      });
    }

    const targetTask = allTasks.find((t) => t.id === input.taskId);
    const currentTaskProjectId = targetTask ? targetTask.project_id : input.origProjectId;
    if (input.projectId !== (currentTaskProjectId ?? null)) {
      await invoke("update_task", {
        taskId: input.taskId,
        title: targetTask?.title ?? input.origTaskTitle,
        projectId: input.projectId,
      });
    }

    await loadData();
  };

  const handleUpdateTaskRow = async (input: TaskUpdateInput) => {
    await invoke("update_task", {
      taskId: input.taskId,
      title: input.title,
      projectId: input.projectId,
    });
    await loadData();
  };

  const handleAddTask = async (autoStart: boolean) => {
    const clean = newTaskTitle.trim();
    if (!clean) return;
    setNewTaskTitle("");
    await invoke("create_task", {
      title: clean,
      projectId: newTaskProjectId || null,
      autoStart,
    });
  };

  const handleAddManual = async (e: FormEvent) => {
    e.preventDefault();
    const sTs = parseDateTimeLocalToUnix(manualDate, manualStart);
    const eTs = parseDateTimeLocalToUnix(manualDate, manualEnd);
    if (sTs === null || eTs === null || eTs < sTs) {
      showStatus("Invalid time window (ensure HH:MM and end >= start).");
      return;
    }

    let targetTaskId = manualTaskId;
    if (targetTaskId === "__new__") {
      const cleanTitle = manualNewTaskTitle.trim();
      if (!cleanTitle) {
        showStatus("Type a task name for the new log.");
        return;
      }
      const created = await invoke<TaskDto>("create_task", {
        title: cleanTitle,
        projectId: manualNewTaskProjectId || null,
        autoStart: false,
      });
      targetTaskId = created.id;
      setManualNewTaskTitle("");
      setManualNewTaskProjectId("");
    }

    await invoke("create_manual_entry", {
      taskId: targetTaskId,
      startTs: sTs,
      endTs: eTs,
    });
    showStatus("Manual log added.");
  };

  const handleDownloadTemplate = async () => {
    try {
      const savedPath = await invoke<string | null>(
        "download_csv_template_dialog"
      );
      if (!savedPath) return;
      showStatus(`CSV template saved to ${savedPath}`);
    } catch (err) {
      showStatus(String(err));
    }
  };

  const handleImportCsv = async () => {
    try {
      const res = await invoke<ImportCsvResult | null>("import_csv_dialog");
      if (!res) return;
      showStatus(
        `Imported ${res.tasks_created} task(s) & ${res.entries_created} log(s)${
          res.rows_skipped > 0 ? ` (${res.rows_skipped} skipped)` : ""
        }.`
      );
    } catch (err) {
      showStatus(String(err));
    }
  };

  return (
    <div className="flex h-full flex-col gap-3.5">
      {/* Top Filter, Sub-tab & CSV Import Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("logs")}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              subTab === "logs"
                ? "bg-[#3B82F6] text-white"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Time Logs ({entries.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("tasks")}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              subTab === "tasks"
                ? "bg-[#3B82F6] text-white"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Tasks ({filteredTasks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {subTab === "logs" ? (
            <>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
              />
              <span className="text-[var(--text-muted)]">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
              />
            </>
          ) : (
            <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(e) => setShowCompleted(e.target.checked)}
                className="accent-[#3B82F6]"
              />
              Show completed
            </label>
          )}

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2.5 text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
          >
            <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              All Projects
            </option>
            <option value="__none__" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              No Project
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleDownloadTemplate()}
            title="Download CSV template with 1 example row"
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            CSV Template
          </button>

          <button
            type="button"
            onClick={() => void handleImportCsv()}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-blue-bg)] px-2.5 font-medium text-[var(--accent-blue-text)] hover:opacity-90"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="rounded-xl border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-1.5 text-xs text-[var(--accent-blue-text)]">
          {statusBanner}
        </div>
      )}

      {/* Add Manual Entry Bar (Logs mode) or Add Task Bar (Tasks mode) */}
      {subTab === "logs" ? (
        <form
          onSubmit={handleAddManual}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 text-xs"
        >
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            Add Log:
          </span>
          <select
            value={manualTaskId}
            onChange={(e) => setManualTaskId(e.target.value)}
            className="h-7 min-w-[140px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
          >
            <option value="__new__" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              + New Task...
            </option>
            {allTasks.map((t) => (
              <option key={t.id} value={t.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                {t.title}
                {t.project_name ? ` (#${t.project_name})` : ""}
              </option>
            ))}
          </select>
          {manualTaskId === "__new__" && (
            <>
              <div className="relative min-w-[160px] flex-1">
                <input
                  type="text"
                  value={manualNewTaskTitle}
                  onChange={(e) => {
                    setManualNewTaskTitle(e.target.value);
                    setManualSuggestOpen(true);
                    setManualHighlightIdx(-1);
                  }}
                  onFocus={() => {
                    if (manualNewTaskTitle.trim()) setManualSuggestOpen(true);
                  }}
                  onBlur={() => {
                    setManualSuggestOpen(false);
                    setManualHighlightIdx(-1);
                  }}
                  onKeyDown={(e) => {
                    if (manualSuggestOpen && manualSuggestions.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setManualHighlightIdx((prev) =>
                          prev < manualSuggestions.length - 1 ? prev + 1 : 0
                        );
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setManualHighlightIdx((prev) =>
                          prev > 0 ? prev - 1 : manualSuggestions.length - 1
                        );
                        return;
                      }
                      if (
                        manualHighlightIdx >= 0 &&
                        (e.key === "Tab" || e.key === "Enter")
                      ) {
                        e.preventDefault();
                        const chosen = manualSuggestions[manualHighlightIdx];
                        if (chosen) {
                          setManualTaskId(chosen.id);
                          setManualNewTaskTitle("");
                          setManualNewTaskProjectId("");
                          setManualSuggestOpen(false);
                          setManualHighlightIdx(-1);
                        }
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setManualSuggestOpen(false);
                        setManualHighlightIdx(-1);
                      }
                    }
                  }}
                  placeholder="New task name (#project)..."
                  className="h-7 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2.5 text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[#3B82F6]"
                />
                {manualSuggestOpen && (
                  <TaskSuggestionList
                    suggestions={manualSuggestions}
                    highlightIndex={manualHighlightIdx}
                    floating
                    onSelect={(chosen) => {
                      setManualTaskId(chosen.id);
                      setManualNewTaskTitle("");
                      setManualNewTaskProjectId("");
                      setManualSuggestOpen(false);
                      setManualHighlightIdx(-1);
                    }}
                  />
                )}
              </div>
              <select
                value={manualNewTaskProjectId}
                onChange={(e) => setManualNewTaskProjectId(e.target.value)}
                className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
              >
                <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                  #Auto
                </option>
                {projects
                  .filter((p) => !p.is_archived)
                  .map((p) => (
                    <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                      {p.name}
                    </option>
                  ))}
              </select>
            </>
          )}
          <input
            type="date"
            value={manualDate}
            onChange={(e) => setManualDate(e.target.value)}
            className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
          />
          <input
            type="text"
            value={manualStart}
            onChange={(e) => setManualStart(e.target.value)}
            placeholder="09:00"
            className="tabular-nums-mono h-7 w-14 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] text-center text-[var(--text-primary)] outline-none"
          />
          <span className="text-[var(--text-muted)]">-</span>
          <input
            type="text"
            value={manualEnd}
            onChange={(e) => setManualEnd(e.target.value)}
            placeholder="10:00"
            className="tabular-nums-mono h-7 w-14 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] text-center text-[var(--text-primary)] outline-none"
          />
          <button
            type="submit"
            className="flex h-7 items-center gap-1 rounded-lg bg-[#3B82F6] px-2.5 font-medium text-white hover:bg-[#2563EB]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Log
          </button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddTask(false);
          }}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 text-xs"
        >
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            Add Task:
          </span>
          <div className="relative min-w-[200px] flex-1">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => {
                setNewTaskTitle(e.target.value);
                setTaskSuggestOpen(true);
                setTaskHighlightIdx(-1);
              }}
              onFocus={() => {
                if (newTaskTitle.trim()) setTaskSuggestOpen(true);
              }}
              onBlur={() => {
                setTaskSuggestOpen(false);
                setTaskHighlightIdx(-1);
              }}
              onKeyDown={(e) => {
                if (taskSuggestOpen && taskSuggestions.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setTaskHighlightIdx((prev) =>
                      prev < taskSuggestions.length - 1 ? prev + 1 : 0
                    );
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setTaskHighlightIdx((prev) =>
                      prev > 0 ? prev - 1 : taskSuggestions.length - 1
                    );
                    return;
                  }
                  if (
                    taskHighlightIdx >= 0 &&
                    (e.key === "Tab" || e.key === "Enter")
                  ) {
                    e.preventDefault();
                    const chosen = taskSuggestions[taskHighlightIdx];
                    if (chosen) {
                      setNewTaskTitle(chosen.title);
                      setNewTaskProjectId(chosen.project_id ?? "");
                      setTaskSuggestOpen(false);
                      setTaskHighlightIdx(-1);
                    }
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setTaskSuggestOpen(false);
                    setTaskHighlightIdx(-1);
                  }
                }
              }}
              placeholder="Task title (#project)..."
              className="h-7 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2.5 text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[#3B82F6]"
            />
            {taskSuggestOpen && (
              <TaskSuggestionList
                suggestions={taskSuggestions}
                highlightIndex={taskHighlightIdx}
                floating
                onSelect={(chosen) => {
                  setNewTaskTitle(chosen.title);
                  setNewTaskProjectId(chosen.project_id ?? "");
                  setTaskSuggestOpen(false);
                  setTaskHighlightIdx(-1);
                }}
              />
            )}
          </div>
          <select
            value={newTaskProjectId}
            onChange={(e) => setNewTaskProjectId(e.target.value)}
            className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
          >
            <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              #Auto
            </option>
            {projects
              .filter((p) => !p.is_archived)
              .map((p) => (
                <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                  {p.name}
                </option>
              ))}
          </select>
          <button
            type="submit"
            className="flex h-7 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] px-2.5 font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Task
          </button>
          <button
            type="button"
            onClick={() => void handleAddTask(true)}
            className="flex h-7 items-center gap-1 rounded-lg bg-[#3B82F6] px-2.5 font-medium text-white hover:bg-[#2563EB]"
          >
            <Play className="h-3 w-3 fill-current" />
            Add & Play
          </button>
        </form>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--accent-blue-text)]">
            {selectedIds.length} selected
          </span>
          {subTab === "logs" ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkTaskTarget}
                onChange={(e) => setBulkTaskTarget(e.target.value)}
                className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
              >
                <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                  Reassign to task...
                </option>
                {allTasks.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                    {t.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!bulkTaskTarget}
                onClick={() => void handleBulkEntries("set_task")}
                className="h-7 rounded-lg bg-[#3B82F6] px-2.5 font-medium text-white disabled:opacity-40"
              >
                Apply Task
              </button>
              <select
                value={bulkProjectTarget}
                onChange={(e) => setBulkProjectTarget(e.target.value)}
                className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
              >
                <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                  No Project
                </option>
                {projects
                  .filter((p) => !p.is_archived)
                  .map((p) => (
                    <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                      {p.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => void handleBulkEntries("set_project")}
                className="h-7 rounded-lg bg-[#3B82F6] px-2.5 font-medium text-white"
              >
                Set Project
              </button>
              <button
                type="button"
                onClick={() => void handleBulkEntries("delete")}
                className="h-7 rounded-lg bg-[var(--accent-red-bg)] px-2.5 font-medium text-[var(--accent-red-text)] hover:opacity-90"
              >
                Delete Selected
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <select
                value={bulkProjectTarget}
                onChange={(e) => setBulkProjectTarget(e.target.value)}
                className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
              >
                <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                  No Project
                </option>
                {projects
                  .filter((p) => !p.is_archived)
                  .map((p) => (
                    <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                      {p.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => void handleBulkTasks("set_project")}
                className="h-7 rounded-lg bg-[#3B82F6] px-2.5 font-medium text-white"
              >
                Set Project
              </button>
              <button
                type="button"
                onClick={() => void handleBulkTasks("complete")}
                className="h-7 rounded-lg bg-[var(--accent-emerald-bg)] px-2.5 font-medium text-[var(--accent-emerald-text)]"
              >
                Complete
              </button>
              <button
                type="button"
                onClick={() => void handleBulkTasks("reopen")}
                className="h-7 rounded-lg bg-[var(--surface-hover)] px-2.5 font-medium text-[var(--text-primary)]"
              >
                Reopen
              </button>
              <button
                type="button"
                onClick={() => void handleBulkTasks("delete")}
                className="h-7 rounded-lg bg-[var(--accent-red-bg)] px-2.5 font-medium text-[var(--accent-red-text)]"
              >
                Delete
              </button>
            </div>
          )}
        </div>
      )}

      {/* Table Content */}
      <div className="island-scroll flex-1 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
        {subTab === "logs" ? (
          <ManagerLogsTable
            entries={entries}
            tasks={allTasks}
            projects={projects}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            onStopTimer={onStopTimer}
            onUpdateEntry={handleUpdateEntryRow}
            onDeleteEntry={async (entryId) => {
              await invoke("delete_time_entry", { entryId });
              await loadData();
            }}
          />
        ) : (
          <ManagerTasksTable
            tasks={filteredTasks}
            projects={projects}
            selectedIds={selectedIds}
            activeTaskId={activeTaskId}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            onStartTimer={onStartTimer}
            onStopTimer={onStopTimer}
            onUpdateTask={handleUpdateTaskRow}
            onToggleComplete={async (taskId, isCompleted) => {
              await invoke("toggle_task_complete", { taskId, isCompleted });
              await loadData();
            }}
            onDeleteTask={async (taskId) => {
              await invoke("delete_task", { taskId });
              await loadData();
            }}
          />
        )}
      </div>
    </div>
  );
}
