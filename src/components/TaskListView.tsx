import { useMemo, useState, type FormEvent } from "react";
import { Check, Pencil, Play, Plus, Square, Trash2, X } from "lucide-react";
import { motion } from "framer-motion";
import { useIslandStore } from "../store/useIslandStore";
import type { TaskDto } from "../types/island";
import { formatCompactDuration } from "../utils/format";
import { getTaskRecommendations } from "../utils/taskRecommendations";
import { TaskSuggestionList } from "./TaskSuggestionList";

export function TaskListView() {
  const tasks = useIslandStore((s) => s.tasks);
  const taskHistory = useIslandStore((s) => s.taskHistory);
  const projects = useIslandStore((s) => s.projects);
  const activeSession = useIslandStore((s) => s.activeSession);
  const elapsedSeconds = useIslandStore((s) => s.elapsedSeconds);
  const activeTaskTodaySeconds = useIslandStore((s) => s.activeTaskTodaySeconds);
  const setInputFocused = useIslandStore((s) => s.setInputFocused);
  const createTask = useIslandStore((s) => s.createTask);
  const updateTask = useIslandStore((s) => s.updateTask);
  const startTimer = useIslandStore((s) => s.startTimer);
  const stopTimer = useIslandStore((s) => s.stopTimer);
  const toggleTaskComplete = useIslandStore((s) => s.toggleTaskComplete);
  const deleteTask = useIslandStore((s) => s.deleteTask);

  const [newTitle, setNewTitle] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [pickedTask, setPickedTask] = useState<TaskDto | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editProjectId, setEditProjectId] = useState<string>("");

  const suggestions = useMemo(
    () => getTaskRecommendations(newTitle, taskHistory.length > 0 ? taskHistory : tasks, 5),
    [newTitle, taskHistory, tasks]
  );
  const showSuggestions = suggestionsOpen && suggestions.length > 0;

  const applySuggestion = (task: TaskDto) => {
    setNewTitle(task.title);
    setSelectedProjectId(task.project_id ?? "");
    setPickedTask(task);
    setSuggestionsOpen(false);
    setHighlightIndex(-1);
  };

  const quickPlaySuggestion = async (task: TaskDto) => {
    setNewTitle("");
    setPickedTask(null);
    setSuggestionsOpen(false);
    setHighlightIndex(-1);
    if (!task.is_completed && tasks.some((t) => t.id === task.id)) {
      await startTimer(task.id);
    } else {
      await createTask(task.title, task.project_id, true);
    }
  };

  const submitNewTask = async (autoStart: boolean) => {
    const clean = newTitle.trim();
    if (!clean) return;
    const reuseActive =
      autoStart &&
      pickedTask &&
      !pickedTask.is_completed &&
      pickedTask.title.trim() === clean &&
      (pickedTask.project_id ?? "") === selectedProjectId &&
      tasks.some((t) => t.id === pickedTask.id);

    setNewTitle("");
    setPickedTask(null);
    setSuggestionsOpen(false);
    setHighlightIndex(-1);

    if (reuseActive && pickedTask) {
      await startTimer(pickedTask.id);
      return;
    }
    await createTask(clean, selectedProjectId || null, autoStart);
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitNewTask(true);
  };

  const startEditing = (id: string, title: string, projectId: string | null) => {
    setEditingTaskId(id);
    setEditTitle(title);
    setEditProjectId(projectId ?? "");
  };

  const saveEdit = async () => {
    if (!editingTaskId) return;
    const clean = editTitle.trim();
    if (clean) {
      await updateTask(editingTaskId, clean, editProjectId || null);
    }
    setEditingTaskId(null);
    setInputFocused(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={handleFormSubmit} className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => {
              setNewTitle(e.target.value);
              setPickedTask(null);
              setSuggestionsOpen(true);
              setHighlightIndex(-1);
            }}
            onFocus={() => {
              setInputFocused(true);
              if (newTitle.trim()) setSuggestionsOpen(true);
            }}
            onBlur={() => {
              setInputFocused(false);
              setSuggestionsOpen(false);
              setHighlightIndex(-1);
            }}
            onKeyDown={(e) => {
              if (showSuggestions && e.key === "ArrowDown") {
                e.preventDefault();
                setHighlightIndex((prev) =>
                  prev < suggestions.length - 1 ? prev + 1 : 0
                );
                return;
              }
              if (showSuggestions && e.key === "ArrowUp") {
                e.preventDefault();
                setHighlightIndex((prev) =>
                  prev > 0 ? prev - 1 : suggestions.length - 1
                );
                return;
              }
              if (
                showSuggestions &&
                highlightIndex >= 0 &&
                (e.key === "Tab" || e.key === "Enter")
              ) {
                e.preventDefault();
                const chosen = suggestions[highlightIndex];
                if (chosen) applySuggestion(chosen);
                return;
              }
              if (showSuggestions && e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setSuggestionsOpen(false);
                setHighlightIndex(-1);
                return;
              }
              if (e.key === "Enter" && e.shiftKey) {
                e.preventDefault();
                void submitNewTask(false);
              }
            }}
            placeholder="+ Type task (#project) & Enter to play..."
            className="h-8 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition-colors focus:border-[#3B82F6]/70 focus:bg-[var(--surface-hover)]"
          />
        </div>

        <select
          value={selectedProjectId}
          onChange={(e) => setSelectedProjectId(e.target.value)}
          onFocus={() => setInputFocused(true)}
          onBlur={() => setInputFocused(false)}
          title="Project"
          className="h-8 max-w-[96px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 text-[11px] text-[var(--text-secondary)] outline-none focus:border-[#3B82F6]/70"
        >
          <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
            #Auto
          </option>
          {projects.map((p) => (
            <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              {p.name}
            </option>
          ))}
        </select>

        <button
          type="submit"
          title="Add & Start (Shift+Enter to add only)"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-blue-bg)] text-[var(--accent-blue-text)] transition-colors hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {showSuggestions && (
        <TaskSuggestionList
          suggestions={suggestions}
          highlightIndex={highlightIndex}
          onSelect={applySuggestion}
          onQuickPlay={(task) => void quickPlaySuggestion(task)}
        />
      )}

      <div className="island-scroll flex max-h-[178px] flex-col gap-1 overflow-y-auto pr-0.5">
        {tasks.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-[var(--text-muted)]">
            No active tasks yet - type one above to start tracking.
          </div>
        ) : (
          tasks.map((task, idx) => {
            const isRunning = activeSession?.task_id === task.id;
            const liveSeconds = isRunning
              ? Math.max(task.today_seconds, activeTaskTodaySeconds, elapsedSeconds)
              : task.today_seconds;

            if (editingTaskId === task.id) {
              return (
                <div
                  key={task.id}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-hover)] p-1.5"
                >
                  <input
                    type="text"
                    value={editTitle}
                    autoFocus
                    onChange={(e) => setEditTitle(e.target.value)}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void saveEdit();
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setEditingTaskId(null);
                        setInputFocused(false);
                      }
                    }}
                    className="h-6 min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-input)] px-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <select
                    value={editProjectId}
                    onChange={(e) => setEditProjectId(e.target.value)}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    className="h-6 max-w-[80px] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-input)] px-1 text-[10px] text-[var(--text-secondary)] outline-none"
                  >
                    <option value="" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                      None
                    </option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void saveEdit()}
                    className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-emerald-bg)] text-[var(--accent-emerald-text)] hover:opacity-90"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTaskId(null);
                      setInputFocused(false);
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            }

            return (
              <motion.div
                key={task.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  delay: Math.min(idx * 0.025, 0.15),
                  duration: 0.16,
                }}
                className={`group flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 transition-colors ${
                  isRunning
                    ? "border border-[var(--accent-emerald-border)] bg-[var(--accent-emerald-bg)]"
                    : "border border-transparent hover:bg-[var(--surface-elevated)]"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    title="Mark task completed"
                    onClick={() => void toggleTaskComplete(task.id, true)}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] text-transparent transition-colors hover:border-[#3B82F6] hover:bg-[var(--accent-blue-bg)] hover:text-[var(--accent-blue-text)]"
                  >
                    <Check className="h-2.5 w-2.5" />
                  </button>

                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {task.title}
                    </span>
                    {task.project_name && (
                      <span
                        className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: `${task.project_color || "#3B82F6"}22`,
                          color: task.project_color || "#3B82F6",
                        }}
                      >
                        #{task.project_name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="Edit task"
                      onClick={() =>
                        startEditing(task.id, task.title, task.project_id)
                      }
                      className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete task"
                      onClick={() => void deleteTask(task.id)}
                      className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-red-bg)] hover:text-[var(--accent-red-text)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  <span className="tabular-nums-mono min-w-[40px] text-right text-[10px] text-[var(--text-muted)]">
                    {formatCompactDuration(liveSeconds)}
                  </span>

                  {isRunning ? (
                    <button
                      type="button"
                      title="Stop timer"
                      onClick={() => void stopTimer()}
                      className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-red-bg)] text-[var(--accent-red-text)] transition-colors hover:opacity-90"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="Start timer"
                      onClick={() => void startTimer(task.id)}
                      className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--surface-hover)] text-[var(--text-secondary)] transition-colors hover:bg-[#3B82F6] hover:text-white"
                    >
                      <Play className="h-3 w-3 fill-current" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}
