import { Check, Play, Square, Trash2 } from "lucide-react";
import type { TaskDto } from "../types/island";
import { formatCompactDuration } from "../utils/format";

interface Props {
  tasks: TaskDto[];
  selectedIds: string[];
  activeTaskId: string | null;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[]) => void;
  onStartTimer: (taskId: string) => Promise<void>;
  onStopTimer: () => Promise<void>;
  onToggleComplete: (taskId: string, isCompleted: boolean) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
}

export function ManagerTasksTable({
  tasks,
  selectedIds,
  activeTaskId,
  onToggleSelect,
  onToggleSelectAll,
  onStartTimer,
  onStopTimer,
  onToggleComplete,
  onDeleteTask,
}: Props) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-[var(--surface-sidebar)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
        <tr>
          <th className="w-9 p-2.5">
            <input
              type="checkbox"
              checked={tasks.length > 0 && selectedIds.length === tasks.length}
              onChange={() => onToggleSelectAll(tasks.map((t) => t.id))}
              className="accent-[#3B82F6]"
            />
          </th>
          <th className="p-2.5">Task</th>
          <th className="p-2.5">Project</th>
          <th className="p-2.5">Status</th>
          <th className="p-2.5 text-right">Today</th>
          <th className="p-2.5 text-right">All Time</th>
          <th className="w-24 p-2.5 text-right">Actions</th>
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
          tasks.map((task) => (
            <tr key={task.id} className="hover:bg-[var(--surface-elevated)]">
              <td className="p-2.5">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(task.id)}
                  onChange={() => onToggleSelect(task.id)}
                  className="accent-[#3B82F6]"
                />
              </td>
              <td
                className={`p-2.5 font-medium ${
                  task.is_completed
                    ? "text-[var(--text-muted)] line-through"
                    : "text-[var(--text-primary)]"
                }`}
              >
                {task.title}
              </td>
              <td className="p-2.5 text-[var(--text-secondary)]">
                {task.project_name || "-"}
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
                </div>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
