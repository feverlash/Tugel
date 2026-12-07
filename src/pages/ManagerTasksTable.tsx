import { useState, type KeyboardEvent } from "react";
import { Check, Pencil, Play, Square, Trash2, X } from "lucide-react";
import type { Project, TaskDto } from "../types/island";
import { formatCompactDuration } from "../utils/format";

export interface TaskUpdateInput {
  taskId: string;
  title: string;
  projectId: string | null;
}

interface Props {
  tasks: TaskDto[];
  projects: Project[];
  selectedIds: string[];
  activeTaskId: string | null;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[]) => void;
  onStartTimer: (taskId: string) => Promise<void>;
  onStopTimer: () => Promise<void>;
  onUpdateTask: (input: TaskUpdateInput) => Promise<void>;
  onToggleComplete: (taskId: string, isCompleted: boolean) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
}

export function ManagerTasksTable({
  tasks,
  projects,
  selectedIds,
  activeTaskId,
  onToggleSelect,
  onToggleSelectAll,
  onStartTimer,
  onStopTimer,
  onUpdateTask,
  onToggleComplete,
  onDeleteTask,
}: Props) {
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editProjectId, setEditProjectId] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const startEditing = (task: TaskDto) => {
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    setEditProjectId(task.project_id ?? "");
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingTaskId(null);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editingTaskId || saving) return;
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setEditError("Task title cannot be empty.");
      return;
    }

    setSaving(true);
    setEditError(null);
    try {
      await onUpdateTask({
        taskId: editingTaskId,
        title: cleanTitle,
        projectId: editProjectId || null,
      });
      setEditingTaskId(null);
    } catch (err) {
      setEditError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void saveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
    }
  };

  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 z-10 bg-[var(--surface-sidebar)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
        <tr>
          <th className="w-9 p-2.5">
            <input
              type="checkbox"
              aria-label="Select all tasks"
              checked={tasks.length > 0 && selectedIds.length === tasks.length}
              onChange={() => onToggleSelectAll(tasks.map((t) => t.id))}
              className="h-3.5 w-3.5 cursor-pointer accent-[#3B82F6]"
            />
          </th>
          <th className="p-2.5">Task</th>
          <th className="p-2.5">Project</th>
          <th className="p-2.5">Status</th>
          <th className="p-2.5 text-right">Today</th>
          <th className="p-2.5 text-right">All Time</th>
          <th className="w-28 p-2.5 text-right">Actions</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-subtle)]">
        {tasks.length === 0 ? (
          <tr>
            <td colSpan={7} className="p-8 text-center text-[var(--text-muted)]">
              No tasks found.
            </td>
          </tr>
        ) : (
          tasks.map((task) => {
            const isEditing = editingTaskId === task.id;
            const visibleProjects = projects.filter(
              (p) => !p.is_archived || p.id === task.project_id
            );

            return (
              <tr key={task.id} className="hover:bg-[var(--surface-elevated)]">
                <td className="p-2.5">
                  <input
                    type="checkbox"
                    aria-label={`Select task ${task.title}`}
                    checked={selectedIds.includes(task.id)}
                    onChange={() => onToggleSelect(task.id)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[#3B82F6]"
                  />
                </td>
                <td
                  className={`p-2.5 font-medium ${
                    task.is_completed
                      ? "text-[var(--text-muted)] line-through"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {isEditing ? (
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        autoFocus
                        value={editTitle}
                        onChange={(e) => {
                          setEditTitle(e.target.value);
                          setEditError(null);
                        }}
                        onKeyDown={handleKeyDown}
                        className="h-6 w-full min-w-[160px] rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
                      />
                      {editError && (
                        <span className="text-[10px] text-[var(--accent-red-text)]">
                          {editError}
                        </span>
                      )}
                    </div>
                  ) : (
                    task.title
                  )}
                </td>
                <td className="p-2.5 text-[var(--text-secondary)]">
                  {isEditing ? (
                    <select
                      value={editProjectId}
                      onChange={(e) => setEditProjectId(e.target.value)}
                      onKeyDown={handleKeyDown}
                      className="h-6 max-w-[150px] rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
                    >
                      <option
                        value=""
                        className="bg-[var(--surface-select-option)] text-[var(--text-primary)]"
                      >
                        No Project
                      </option>
                      {visibleProjects.map((p) => (
                        <option
                          key={p.id}
                          value={p.id}
                          className="bg-[var(--surface-select-option)] text-[var(--text-primary)]"
                        >
                          {p.name}
                          {p.is_archived ? " (Archived)" : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <button
                      type="button"
                      title="Click to edit task & project"
                      onClick={() => startEditing(task)}
                      className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-[var(--surface-hover)]"
                    >
                      {task.project_name && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: task.project_color || "#3B82F6" }}
                        />
                      )}
                      <span>{task.project_name || "-"}</span>
                    </button>
                  )}
                </td>
                <td className="p-2.5">
                  <span
                    className={
                      task.is_completed
                        ? "text-[var(--text-muted)]"
                        : activeTaskId === task.id
                        ? "font-medium text-[var(--accent-emerald-text)]"
                        : "text-[var(--text-secondary)]"
                    }
                  >
                    {task.is_completed
                      ? "Completed"
                      : activeTaskId === task.id
                      ? "Running"
                      : "Active"}
                  </span>
                </td>
                <td className="tabular-nums-mono p-2.5 text-right text-[var(--text-secondary)]">
                  {formatCompactDuration(task.today_seconds)}
                </td>
                <td className="tabular-nums-mono p-2.5 text-right text-[var(--text-primary)]">
                  {formatCompactDuration(task.total_seconds)}
                </td>
                <td className="p-2.5 text-right">
                  <div className="flex justify-end gap-1">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          disabled={saving}
                          title="Save (Enter)"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void saveEdit()}
                          className="rounded p-1 text-[var(--accent-emerald-text)] hover:bg-[var(--accent-emerald-bg)] disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Cancel (Esc)"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={cancelEditing}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        {activeTaskId === task.id ? (
                          <button
                            type="button"
                            title="Stop timer"
                            onClick={() => void onStopTimer()}
                            className="rounded p-1 text-[var(--accent-red-text)] hover:bg-[var(--accent-red-bg)]"
                          >
                            <Square className="h-3.5 w-3.5 fill-current" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            title="Play task"
                            onClick={() => void onStartTimer(task.id)}
                            className="rounded p-1 text-[var(--accent-blue-text)] hover:bg-[var(--accent-blue-bg)]"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Edit task & project"
                          onClick={() => startEditing(task)}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={task.is_completed ? "Reopen" : "Complete"}
                          onClick={() => void onToggleComplete(task.id, !task.is_completed)}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete task"
                          onClick={() => void onDeleteTask(task.id)}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--accent-red-bg)] hover:text-[var(--accent-red-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}
