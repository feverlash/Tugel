import { Play } from "lucide-react";
import type { TaskDto } from "../types/island";
import { formatCompactDuration } from "../utils/format";

interface Props {
  suggestions: TaskDto[];
  highlightIndex: number;
  onSelect: (task: TaskDto) => void;
  onQuickPlay?: (task: TaskDto) => void;
  floating?: boolean;
}

export function TaskSuggestionList({
  suggestions,
  highlightIndex,
  onSelect,
  onQuickPlay,
  floating = false,
}: Props) {
  if (suggestions.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Task suggestions"
      className={
        floating
          ? "island-scroll absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-[180px] overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--surface-sidebar)] p-1 shadow-xl"
          : "island-scroll flex max-h-[132px] flex-col gap-0.5 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--surface-sidebar)] p-1 shadow-lg"
      }
    >
      <div className="px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Recommended from history
      </div>
      {suggestions.map((task, idx) => {
        const highlighted = idx === highlightIndex;
        return (
          <div
            key={task.id}
            role="option"
            aria-selected={highlighted}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(task)}
            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
              highlighted
                ? "bg-[var(--accent-blue-bg)] text-[var(--accent-blue-text)]"
                : "text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="truncate font-medium">{task.title}</span>
              {task.project_name && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: `${task.project_color || "#3B82F6"}22`,
                    color: task.project_color || "#3B82F6",
                  }}
                >
                  #{task.project_name}
                </span>
              )}
              {task.is_completed && (
                <span className="shrink-0 rounded bg-[var(--surface-elevated)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                  Done
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {task.total_seconds > 0 && (
                <span className="tabular-nums-mono text-[10px] text-[var(--text-muted)]">
                  {formatCompactDuration(task.total_seconds)}
                </span>
              )}
              {onQuickPlay && (
                <button
                  type="button"
                  title={
                    task.is_completed
                      ? "Create & start timer"
                      : "Start existing task"
                  }
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickPlay(task);
                  }}
                  className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent-blue-bg)] text-[var(--accent-blue-text)] hover:bg-[#3B82F6] hover:text-white"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
