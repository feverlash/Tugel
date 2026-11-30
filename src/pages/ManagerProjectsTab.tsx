import { useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Archive, ArchiveRestore, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Project } from "../types/island";

const PALETTE = [
  "#3B82F6",
  "#0EA5E9",
  "#10B981",
  "#6366F1",
  "#F59E0B",
  "#06B6D4",
  "#8B5CF6",
  "#EF4444",
];

interface Props {
  projects: Project[];
}

export function ManagerProjectsTab({ projects }: Props) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(PALETTE[0]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setName("");
    await invoke("create_project", { name: clean, color });
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    const clean = editName.trim();
    if (!clean) return;
    await invoke("update_project", {
      projectId: editingId,
      name: clean,
      color: editColor,
    });
    setEditingId(null);
  };

  const activeProjects = projects.filter((p) => !p.is_archived);
  const archivedProjects = projects.filter((p) => p.is_archived);

  const renderRow = (p: Project) => (
    <div
      key={p.id}
      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2.5"
    >
      {editingId === p.id ? (
        <div className="flex flex-1 items-center gap-2">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="h-7 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2.5 text-xs text-[var(--text-primary)] outline-none"
          />
          <div className="flex items-center gap-1">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setEditColor(c)}
                className={`h-4 w-4 rounded-full ${
                  editColor === c
                    ? "ring-2 ring-[var(--text-primary)]"
                    : "opacity-70"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveEdit()}
            className="rounded-lg bg-[var(--accent-emerald-bg)] p-1.5 text-[var(--accent-emerald-text)] hover:opacity-90"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setEditingId(null)}
            className="rounded-lg bg-[var(--surface-hover)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2.5">
            <span
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: p.color }}
            />
            <span
              className={`text-sm font-medium ${
                p.is_archived
                  ? "text-[var(--text-muted)]"
                  : "text-[var(--text-primary)]"
              }`}
            >
              {p.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Rename & recolour"
              onClick={() => {
                setEditingId(p.id);
                setEditName(p.name);
                setEditColor(p.color);
              }}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={p.is_archived ? "Unarchive project" : "Archive project"}
              onClick={() =>
                void invoke("archive_project", {
                  projectId: p.id,
                  isArchived: !p.is_archived,
                })
              }
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--accent-blue-text)]"
            >
              {p.is_archived ? (
                <ArchiveRestore className="h-3.5 w-3.5" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              title="Delete project"
              onClick={() => void invoke("delete_project", { projectId: p.id })}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--accent-red-bg)] hover:text-[var(--accent-red-text)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col gap-5">
      <form
        onSubmit={handleCreate}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New project name..."
          className="h-9 min-w-[200px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-3 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[#3B82F6]"
        />
        <div className="flex items-center gap-1.5">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`h-5 w-5 rounded-full transition-transform ${
                color === c ? "scale-110 ring-2 ring-[var(--text-primary)]" : "opacity-75"
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <button
          type="submit"
          className="flex h-9 items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3.5 text-xs font-medium text-white hover:bg-[#2563EB]"
        >
          <Plus className="h-4 w-4" />
          Create Project
        </button>
      </form>

      <div className="island-scroll flex flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Active Projects ({activeProjects.length})
          </h3>
          <div className="flex flex-col gap-2">
            {activeProjects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-6 text-center text-xs text-[var(--text-muted)]">
                No active projects yet.
              </div>
            ) : (
              activeProjects.map(renderRow)
            )}
          </div>
        </div>

        {archivedProjects.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Archived ({archivedProjects.length})
            </h3>
            <div className="flex flex-col gap-2">
              {archivedProjects.map(renderRow)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
