import { useState, type KeyboardEvent } from "react";
import { Check, Pencil, Square, Trash2, X } from "lucide-react";
import type { Project, TaskDto, TimeEntryDto } from "../types/island";
import {
  formatCompactDuration,
  formatDateShort,
  formatTimeOfDay,
  resolveEditedTimeRange,
} from "../utils/format";

export interface EntryUpdateInput {
  entryId: string;
  origStartTs: number;
  origEndTs: number | null;
  origTaskId: string;
  origTaskTitle: string;
  origProjectId: string | null;
  startTs: number;
  endTs: number | null;
  taskId: string;
  projectId: string | null;
}

interface Props {
  entries: TimeEntryDto[];
  tasks: TaskDto[];
  projects: Project[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[]) => void;
  onStopTimer: () => Promise<void>;
  onUpdateEntry: (input: EntryUpdateInput) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
}

export function ManagerLogsTable({
  entries,
  tasks,
  projects,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onStopTimer,
  onUpdateEntry,
  onDeleteEntry,
}: Props) {
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editStartStr, setEditStartStr] = useState("");
  const [editEndStr, setEditEndStr] = useState("");
  const [editBaseStart, setEditBaseStart] = useState(0);
  const [editBaseEnd, setEditBaseEnd] = useState<number | null>(null);
  const [editTaskId, setEditTaskId] = useState("");
  const [editProjectId, setEditProjectId] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const startEditing = (entry: TimeEntryDto) => {
    setEditingEntryId(entry.id);
    setEditBaseStart(entry.start_ts);
    setEditBaseEnd(entry.end_ts);
    setEditStartStr(formatTimeOfDay(entry.start_ts));
    setEditEndStr(entry.end_ts !== null ? formatTimeOfDay(entry.end_ts) : "");
    setEditTaskId(entry.task_id);
    setEditProjectId(entry.project_id ?? "");
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingEntryId(null);
    setEditError(null);
  };

  const saveEntryEdit = async (entry: TimeEntryDto) => {
    if (!editingEntryId || saving) return;
    const resolved = resolveEditedTimeRange(
      editBaseStart,
      editBaseEnd,
      editStartStr,
      editEndStr
    );
    if (!resolved.ok) {
      setEditError(resolved.error);
      return;
    }

    setSaving(true);
    setEditError(null);
    try {
      await onUpdateEntry({
        entryId: entry.id,
        origStartTs: entry.start_ts,
        origEndTs: entry.end_ts,
        origTaskId: entry.task_id,
        origTaskTitle: entry.task_title,
        origProjectId: entry.project_id,
        startTs: resolved.startTs,
        endTs: resolved.endTs,
        taskId: editTaskId || entry.task_id,
        projectId: editProjectId || null,
      });
      setEditingEntryId(null);
    } catch (err) {
      setEditError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEditKeyDown = (
    e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    entry: TimeEntryDto
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void saveEntryEdit(entry);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
    }
  };

  const editPreview =
    editingEntryId !== null
      ? resolveEditedTimeRange(editBaseStart, editBaseEnd, editStartStr, editEndStr)
      : null;

  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 z-10 bg-[var(--surface-sidebar)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
        <tr>
          <th className="w-9 p-2.5">
            <input
              type="checkbox"
              aria-label="Select all entries"
              checked={entries.length > 0 && selectedIds.length === entries.length}
              onChange={() => onToggleSelectAll(entries.map((e) => e.id))}
              className="h-3.5 w-3.5 cursor-pointer accent-[#3B82F6]"
            />
          </th>
          <th className="p-2.5">Date</th>
          <th className="p-2.5">Window</th>
          <th className="p-2.5">Task</th>
          <th className="p-2.5">Project</th>
          <th className="p-2.5 text-right">Duration</th>
          <th className="w-20 p-2.5 text-right">Actions</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-subtle)]">
        {entries.length === 0 ? (
          <tr>
            <td colSpan={7} className="p-8 text-center text-[var(--text-muted)]">
              No entries found for this filter.
            </td>
          </tr>
        ) : (
          entries.map((entry) => {
            const isEditing = editingEntryId === entry.id;
            const visibleProjects = projects.filter(
              (p) => !p.is_archived || p.id === entry.project_id
            );
            const hasEntryTaskInList = tasks.some((t) => t.id === entry.task_id);

            return (
              <tr key={entry.id} className="hover:bg-[var(--surface-elevated)]">
                <td className="p-2.5">
                  <input
                    type="checkbox"
                    aria-label={`Select entry ${entry.task_title}`}
                    checked={selectedIds.includes(entry.id)}
                    onChange={() => onToggleSelect(entry.id)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[#3B82F6]"
                  />
                </td>
                <td className="tabular-nums-mono p-2.5 text-[var(--text-muted)]">
                  {formatDateShort(entry.start_ts)}
                </td>
                <td className="tabular-nums-mono p-2.5 text-[var(--text-secondary)]">
                  {isEditing ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={editStartStr}
                          onChange={(e) => {
                            setEditStartStr(e.target.value);
                            setEditError(null);
                          }}
                          onKeyDown={(e) => handleEditKeyDown(e, entry)}
                          placeholder="HH:MM"
                          className="h-6 w-14 rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-1 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
                        />
                        <span>-</span>
                        <input
                          type="text"
                          value={editEndStr}
                          disabled={entry.end_ts === null}
                          onChange={(e) => {
                            setEditEndStr(e.target.value);
                            setEditError(null);
                          }}
                          onKeyDown={(e) => handleEditKeyDown(e, entry)}
                          placeholder={entry.end_ts === null ? "Now" : "HH:MM"}
                          className="h-6 w-14 rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-1 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6] disabled:opacity-40"
                        />
                      </div>
                      {editError && (
                        <span className="text-[10px] text-[var(--accent-red-text)]">
                          {editError}
                        </span>
                      )}
                    </div>
                  ) : (
                    <>
                      {formatTimeOfDay(entry.start_ts)} -{" "}
                      {entry.end_ts !== null ? formatTimeOfDay(entry.end_ts) : "Now"}
                    </>
                  )}
                </td>
                <td className="p-2.5 font-medium text-[var(--text-primary)]">
                  {isEditing ? (
                    <select
                      value={editTaskId}
                      onChange={(e) => {
                        const nextTid = e.target.value;
                        setEditTaskId(nextTid);
                        const matched = tasks.find((t) => t.id === nextTid);
                        if (matched) {
                          setEditProjectId(matched.project_id ?? "");
                        }
                      }}
                      onKeyDown={(e) => handleEditKeyDown(e, entry)}
                      className="h-6 max-w-[170px] rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
                    >
                      {!hasEntryTaskInList && (
                        <option
                          value={entry.task_id}
                          className="bg-[var(--surface-select-option)] text-[var(--text-primary)]"
                        >
                          {entry.task_title}
                        </option>
                      )}
                      {tasks.map((t) => (
                        <option
                          key={t.id}
                          value={t.id}
                          className="bg-[var(--surface-select-option)] text-[var(--text-primary)]"
                        >
                          {t.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    entry.task_title
                  )}
                </td>
                <td className="p-2.5 text-[var(--text-secondary)]">
                  {isEditing ? (
                    <select
                      value={editProjectId}
                      onChange={(e) => setEditProjectId(e.target.value)}
                      onKeyDown={(e) => handleEditKeyDown(e, entry)}
                      title="Sets the project for this log's task"
                      className="h-6 max-w-[140px] rounded border border-[var(--border-default)] bg-[var(--surface-input)] px-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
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
                      title="Click to edit log time & project"
                      onClick={() => startEditing(entry)}
                      className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-[var(--surface-hover)]"
                    >
                      {entry.project_name && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.project_color || "#3B82F6" }}
                        />
                      )}
                      <span>{entry.project_name || "-"}</span>
                    </button>
                  )}
                </td>
                <td className="tabular-nums-mono p-2.5 text-right text-[var(--text-primary)]">
                  {isEditing ? (
                    <span
                      className={
                        editPreview?.ok
                          ? "text-[var(--accent-blue-text)]"
                          : "text-[var(--accent-red-text)]"
                      }
                    >
                      {editPreview?.ok
                        ? formatCompactDuration(editPreview.previewDurationSeconds)
                        : "Invalid"}
                    </span>
                  ) : (
                    formatCompactDuration(entry.duration_seconds)
                  )}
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
                          onClick={() => void saveEntryEdit(entry)}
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
                        {entry.end_ts === null && (
                          <button
                            type="button"
                            title="Stop active log"
                            onClick={() => void onStopTimer()}
                            className="rounded p-1 text-[var(--accent-red-text)] hover:bg-[var(--accent-red-bg)]"
                          >
                            <Square className="h-3.5 w-3.5 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Edit entry time, task & project"
                          onClick={() => startEditing(entry)}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete entry"
                          onClick={() => void onDeleteEntry(entry.id)}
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
