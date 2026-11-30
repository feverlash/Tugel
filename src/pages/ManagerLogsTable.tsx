import { useState } from "react";
import { Check, Pencil, Square, Trash2, X } from "lucide-react";
import type { TimeEntryDto } from "../types/island";
import {
  applyTimeOfDay,
  formatCompactDuration,
  formatDateShort,
  formatTimeOfDay,
} from "../utils/format";

interface Props {
  entries: TimeEntryDto[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[]) => void;
  onStopTimer: () => Promise<void>;
  onUpdateEntry: (entryId: string, startTs: number, endTs: number | null) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
}

export function ManagerLogsTable({
  entries,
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

  const saveEntryEdit = async () => {
    if (!editingEntryId) return;
    const nextStart = applyTimeOfDay(editBaseStart, editStartStr);
    if (nextStart === null) return;
    let nextEnd: number | null = editBaseEnd;
    if (editEndStr.trim()) {
      const parsedEnd = applyTimeOfDay(editBaseEnd ?? editBaseStart, editEndStr);
      if (parsedEnd === null) return;
      nextEnd = parsedEnd;
    }
    await onUpdateEntry(editingEntryId, nextStart, nextEnd);
    setEditingEntryId(null);
  };

  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-[var(--surface-sidebar)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
        <tr>
          <th className="w-9 p-2.5">
            <input
              type="checkbox"
              checked={entries.length > 0 && selectedIds.length === entries.length}
              onChange={() => onToggleSelectAll(entries.map((e) => e.id))}
              className="accent-[#3B82F6]"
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
          entries.map((entry) => (
            <tr key={entry.id} className="hover:bg-[var(--surface-elevated)]">
              <td className="p-2.5">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(entry.id)}
                  onChange={() => onToggleSelect(entry.id)}
                  className="accent-[#3B82F6]"
                />
              </td>
              <td className="tabular-nums-mono p-2.5 text-[var(--text-muted)]">
                {formatDateShort(entry.start_ts)}
              </td>
              <td className="tabular-nums-mono p-2.5 text-[var(--text-secondary)]">
                {editingEntryId === entry.id ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={editStartStr}
                      onChange={(e) => setEditStartStr(e.target.value)}
                      className="h-6 w-12 rounded border border-[var(--border-default)] bg-[var(--surface-input)] text-center text-[var(--text-primary)] outline-none"
                    />
                    <span>-</span>
                    <input
                      type="text"
                      value={editEndStr}
                      disabled={entry.end_ts === null}
                      onChange={(e) => setEditEndStr(e.target.value)}
                      className="h-6 w-12 rounded border border-[var(--border-default)] bg-[var(--surface-input)] text-center text-[var(--text-primary)] outline-none disabled:opacity-40"
                    />
                  </div>
                ) : (
                  <>
                    {formatTimeOfDay(entry.start_ts)} -{" "}
                    {entry.end_ts !== null ? formatTimeOfDay(entry.end_ts) : "Now"}
                  </>
                )}
              </td>
              <td className="p-2.5 font-medium text-[var(--text-primary)]">
                {entry.task_title}
              </td>
              <td className="p-2.5 text-[var(--text-secondary)]">
                {entry.project_name || "-"}
              </td>
              <td className="tabular-nums-mono p-2.5 text-right text-[var(--text-primary)]">
                {formatCompactDuration(entry.duration_seconds)}
              </td>
              <td className="p-2.5 text-right">
                <div className="flex justify-end gap-1">
                  {editingEntryId === entry.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void saveEntryEdit()}
                        className="rounded p-1 text-[var(--accent-emerald-text)] hover:bg-[var(--accent-emerald-bg)]"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingEntryId(null)}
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
                        onClick={() => {
                          setEditingEntryId(entry.id);
                          setEditBaseStart(entry.start_ts);
                          setEditBaseEnd(entry.end_ts);
                          setEditStartStr(formatTimeOfDay(entry.start_ts));
                          setEditEndStr(
                            entry.end_ts !== null ? formatTimeOfDay(entry.end_ts) : ""
                          );
                        }}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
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
          ))
        )}
      </tbody>
    </table>
  );
}
