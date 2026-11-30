import { useState, type KeyboardEvent } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useIslandStore } from "../store/useIslandStore";
import {
  formatCompactDuration,
  formatTimeOfDay,
  resolveEditedTimeRange,
} from "../utils/format";

export function LogsView() {
  const dailySummary = useIslandStore((s) => s.dailySummary);
  const todayEntries = useIslandStore((s) => s.todayEntries);
  const setInputFocused = useIslandStore((s) => s.setInputFocused);
  const updateTimeEntry = useIslandStore((s) => s.updateTimeEntry);
  const deleteTimeEntry = useIslandStore((s) => s.deleteTimeEntry);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [startStr, setStartStr] = useState("");
  const [endStr, setEndStr] = useState("");
  const [baseStartTs, setBaseStartTs] = useState(0);
  const [baseEndTs, setBaseEndTs] = useState<number | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const beginEdit = (
    id: string,
    startTs: number,
    endTs: number | null
  ) => {
    setEditingId(id);
    setBaseStartTs(startTs);
    setBaseEndTs(endTs);
    setStartStr(formatTimeOfDay(startTs));
    setEndStr(endTs !== null ? formatTimeOfDay(endTs) : "");
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
    setInputFocused(false);
  };

  const commitEdit = async () => {
    if (!editingId || saving) return;
    const resolved = resolveEditedTimeRange(
      baseStartTs,
      baseEndTs,
      startStr,
      endStr
    );
    if (!resolved.ok) {
      setEditError(resolved.error);
      return;
    }

    setSaving(true);
    const errMsg = await updateTimeEntry(
      editingId,
      resolved.startTs,
      resolved.endTs
    );
    setSaving(false);

    if (errMsg) {
      setEditError(errMsg);
      return;
    }

    setEditingId(null);
    setEditError(null);
    setInputFocused(false);
  };

  const handleEditKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    }
  };

  const editPreview =
    editingId !== null
      ? resolveEditedTimeRange(baseStartTs, baseEndTs, startStr, endStr)
      : null;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Project Breakdown */}
      {dailySummary.by_project.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {dailySummary.by_project.map((p) => (
            <div
              key={p.project_id ?? "none"}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-1 text-[10px]"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: p.project_color }}
              />
              <span className="text-[var(--text-secondary)]">{p.project_name}</span>
              <span className="tabular-nums-mono text-[var(--text-muted)]">
                {formatCompactDuration(p.total_seconds)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Time Entries List */}
      <div className="island-scroll flex max-h-[175px] flex-col gap-1 overflow-y-auto pr-0.5">
        {todayEntries.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-[var(--text-muted)]">
            No time entries recorded today.
          </div>
        ) : (
          todayEntries.map((entry) => {
            if (editingId === entry.id) {
              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-hover)] px-2 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
                      {entry.task_title}
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={startStr}
                      onChange={(e) => {
                        setStartStr(e.target.value);
                        setEditError(null);
                      }}
                      onKeyDown={handleEditKeyDown}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      placeholder="HH:MM"
                      className="tabular-nums-mono h-6 w-12 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-input)] px-1 text-center text-[10px] text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
                    />
                    <span className="text-[var(--text-muted)]">-</span>
                    <input
                      type="text"
                      value={endStr}
                      disabled={entry.end_ts === null}
                      onChange={(e) => {
                        setEndStr(e.target.value);
                        setEditError(null);
                      }}
                      onKeyDown={handleEditKeyDown}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      placeholder={entry.end_ts === null ? "Now" : "HH:MM"}
                      className="tabular-nums-mono h-6 w-12 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-input)] px-1 text-center text-[10px] text-[var(--text-primary)] outline-none focus:border-[#3B82F6] disabled:opacity-40"
                    />
                    <span className="tabular-nums-mono min-w-[34px] text-right text-[10px] text-[var(--text-muted)]">
                      {editPreview && editPreview.ok
                        ? formatCompactDuration(editPreview.previewDurationSeconds)
                        : "-"}
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      title="Save (Enter)"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitEdit()}
                      className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-emerald-bg)] text-[var(--accent-emerald-text)] hover:opacity-90 disabled:opacity-40"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Cancel (Esc)"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={cancelEdit}
                      className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  {editError && (
                    <div className="text-[10px] text-[var(--accent-red-text)]">
                      {editError}
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div
                key={entry.id}
                className="group flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-xs hover:bg-[var(--surface-elevated)]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: entry.project_color || "#71717A",
                    }}
                  />
                  <span className="truncate text-[var(--text-primary)]">
                    {entry.task_title}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums-mono text-[10px] text-[var(--text-muted)]">
                    {formatTimeOfDay(entry.start_ts)} -{" "}
                    {entry.end_ts !== null
                      ? formatTimeOfDay(entry.end_ts)
                      : "Now"}
                  </span>
                  <span className="tabular-nums-mono min-w-[38px] text-right text-[10px] font-medium text-[var(--text-secondary)]">
                    {formatCompactDuration(entry.duration_seconds)}
                  </span>
                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="Edit entry times"
                      onClick={() =>
                        beginEdit(entry.id, entry.start_ts, entry.end_ts)
                      }
                      className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete entry"
                      onClick={() => void deleteTimeEntry(entry.id)}
                      className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-red-bg)] hover:text-[var(--accent-red-text)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
