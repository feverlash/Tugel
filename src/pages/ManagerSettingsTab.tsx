import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  X,
} from "lucide-react";
import type { UpdaterController } from "../hooks/useUpdater";
import type { AppSettings, ThemeMode } from "../types/island";

interface Props {
  settings: AppSettings;
  onUpdate: (updates: Record<string, string>) => Promise<void>;
  updater: UpdaterController;
}

function eventToTauriShortcut(e: KeyboardEvent<HTMLInputElement>): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");

  const ignoreKeys = ["Control", "Shift", "Alt", "Meta"];
  if (ignoreKeys.includes(e.key) || mods.length === 0) {
    return null;
  }

  let keyPart = e.key;
  if (e.code === "Space" || e.key === " ") {
    keyPart = "Space";
  } else if (keyPart.length === 1) {
    keyPart = keyPart.toUpperCase();
  }
  return [...mods, keyPart].join("+");
}

export function ManagerSettingsTab({ settings, onUpdate, updater }: Props) {
  const [hotkey, setHotkey] = useState(settings.hotkey);
  const [recordingHotkey, setRecordingHotkey] = useState(false);
  const [hotkeyStatus, setHotkeyStatus] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<string | null>(null);
  const [dwellInput, setDwellInput] = useState(String(settings.hover_dwell_ms));
  const [microInput, setMicroInput] = useState(
    settings.micro_delay_sec >= 0 ? String(settings.micro_delay_sec) : "4"
  );
  const [offsetXInput, setOffsetXInput] = useState(String(settings.offset_x));
  const [offsetYInput, setOffsetYInput] = useState(String(settings.offset_y));
  const [monitorInput, setMonitorInput] = useState(String(settings.monitor_index));
  const [newAppExe, setNewAppExe] = useState("");
  const [runningApps, setRunningApps] = useState<string[]>([]);

  useEffect(() => {
    setHotkey(settings.hotkey);
    setDwellInput(String(settings.hover_dwell_ms));
    setOffsetXInput(String(settings.offset_x));
    setOffsetYInput(String(settings.offset_y));
    setMonitorInput(String(settings.monitor_index));
    if (settings.micro_delay_sec >= 0) {
      setMicroInput(String(settings.micro_delay_sec));
    }
  }, [
    settings.hotkey,
    settings.hover_dwell_ms,
    settings.micro_delay_sec,
    settings.offset_x,
    settings.offset_y,
    settings.monitor_index,
  ]);

  const commitInt = (
    key:
      | "hover_dwell_ms"
      | "micro_delay_sec"
      | "offset_x"
      | "offset_y"
      | "monitor_index",
    raw: string,
    min: number,
    max: number,
    setLocal: (value: string) => void
  ) => {
    setLocal(raw);
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed === "-") return;
    const parsed = Number(trimmed);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, Math.round(parsed)));
      void onUpdate({ [key]: String(clamped) });
    }
  };

  const applyHotkey = async (nextShortcut: string) => {
    try {
      await onUpdate({ hotkey: nextShortcut });
      setHotkey(nextShortcut);
      setHotkeyStatus(`Active: ${nextShortcut}`);
      window.setTimeout(() => setHotkeyStatus(null), 3000);
    } catch (err) {
      setHotkeyStatus(String(err));
    }
  };

  const saveIgnoredApps = async (list: string[]) => {
    const clean = Array.from(
      new Set(list.map((s) => s.trim().toLowerCase()).filter(Boolean))
    );
    await onUpdate({ ignored_apps: JSON.stringify(clean) });
  };

  const handleAddApp = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newAppExe.trim().toLowerCase();
    if (!clean) return;
    setNewAppExe("");
    await saveIgnoredApps([...settings.ignored_apps, clean]);
  };

  const scanRunningApps = async () => {
    const apps = await invoke<string[]>("get_running_apps");
    setRunningApps(apps);
  };

  const themeOptions: { id: ThemeMode; label: string; icon: typeof Monitor }[] = [
    { id: "system", label: "Follow Windows", icon: Monitor },
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
  ];

  return (
    <div className="island-scroll flex h-full flex-col gap-5 overflow-y-auto pr-2 text-xs">
      {/* Appearance */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
          Appearance
        </h3>

        <div className="grid grid-cols-2 items-center gap-4">
          <div>
            <div className="text-[var(--text-primary)]">Theme Mode</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Defaults to your Windows light/dark preference
            </div>
          </div>
          <div className="flex justify-end gap-1">
            {themeOptions.map((option) => {
              const Icon = option.icon;
              const active = settings.theme === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => void onUpdate({ theme: option.id })}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                    active
                      ? "bg-[#3B82F6] text-white"
                      : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Island Behaviour & Position */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
          Island Position & Behaviour
        </h3>

        <div className="grid grid-cols-2 items-center gap-4">
          <div>
            <span className="text-[var(--text-secondary)]">Screen Position</span>
            {settings.position_anchor === "hide" && (
              <div className="text-[11px] text-[var(--text-muted)]">
                Island hidden completely; use Manager window or tray
              </div>
            )}
          </div>
          <div className="flex justify-end gap-1">
            {(["top", "bottom", "hide"] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => void onUpdate({ position_anchor: pos })}
                className={`rounded-lg px-3 py-1.5 capitalize transition-colors ${
                  settings.position_anchor === pos
                    ? "bg-[#3B82F6] text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 items-center gap-4">
          <span className="text-[var(--text-secondary)]">
            Offset (X / Y px) & Monitor
          </span>
          <div className="flex items-center justify-end gap-2">
            <input
              type="number"
              value={offsetXInput}
              onChange={(e) =>
                commitInt("offset_x", e.target.value, -4000, 4000, setOffsetXInput)
              }
              onBlur={() => setOffsetXInput(String(settings.offset_x))}
              title="Horizontal offset"
              className="tabular-nums-mono h-8 w-16 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
            />
            <input
              type="number"
              min={0}
              max={200}
              value={offsetYInput}
              onChange={(e) =>
                commitInt("offset_y", e.target.value, 0, 200, setOffsetYInput)
              }
              onBlur={() => setOffsetYInput(String(settings.offset_y))}
              title="Edge offset Y"
              className="tabular-nums-mono h-8 w-16 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
            />
            <input
              type="number"
              min={0}
              max={8}
              value={monitorInput}
              onChange={(e) =>
                commitInt("monitor_index", e.target.value, 0, 8, setMonitorInput)
              }
              onBlur={() => setMonitorInput(String(settings.monitor_index))}
              title="Monitor index"
              className="tabular-nums-mono h-8 w-14 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 items-center gap-4">
          <span className="text-[var(--text-secondary)]">Expand Trigger</span>
          <div className="flex justify-end gap-1">
            {(["hover", "click"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void onUpdate({ trigger_mode: mode })}
                className={`rounded-lg px-3 py-1.5 capitalize transition-colors ${
                  settings.trigger_mode === mode
                    ? "bg-[#3B82F6] text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {settings.trigger_mode === "hover" && (
          <div className="grid grid-cols-2 items-center gap-4">
            <span className="text-[var(--text-secondary)]">Hover Dwell Delay (ms)</span>
            <div className="flex items-center justify-end gap-2">
              <input
                type="number"
                min={0}
                max={2000}
                step={25}
                value={dwellInput}
                onChange={(e) =>
                  commitInt("hover_dwell_ms", e.target.value, 0, 2000, setDwellInput)
                }
                onBlur={() => setDwellInput(String(settings.hover_dwell_ms))}
                className="tabular-nums-mono h-8 w-20 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6]"
              />
              <span className="text-[var(--text-muted)]">ms</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 items-center gap-4">
          <span className="text-[var(--text-secondary)]">
            Auto-Shrink to Icon Pill After
          </span>
          <div className="flex items-center justify-end gap-2">
            <input
              type="number"
              min={0}
              max={3600}
              disabled={settings.micro_delay_sec < 0}
              value={settings.micro_delay_sec < 0 ? "" : microInput}
              placeholder="Never"
              onChange={(e) =>
                commitInt("micro_delay_sec", e.target.value, 0, 3600, setMicroInput)
              }
              onBlur={() => {
                if (settings.micro_delay_sec >= 0) {
                  setMicroInput(String(settings.micro_delay_sec));
                }
              }}
              className="tabular-nums-mono h-8 w-20 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-center text-[var(--text-primary)] outline-none focus:border-[#3B82F6] disabled:opacity-40"
            />
            <span className="text-[var(--text-muted)]">s</span>
            <button
              type="button"
              onClick={() =>
                void onUpdate({
                  micro_delay_sec:
                    settings.micro_delay_sec < 0
                      ? String(Math.max(1, Number(microInput) || 4))
                      : "-1",
                })
              }
              className={`h-8 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                settings.micro_delay_sec < 0
                  ? "bg-[#3B82F6] text-white"
                  : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Never
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 items-center gap-4">
            <span className="text-[var(--text-secondary)]">Global Hotkey</span>
            <div className="flex justify-end gap-1.5">
              <input
                type="text"
                readOnly={recordingHotkey}
                value={recordingHotkey ? "Press keys..." : hotkey}
                onFocus={() => setRecordingHotkey(true)}
                onBlur={() => setRecordingHotkey(false)}
                onKeyDown={(e) => {
                  e.preventDefault();
                  const combo = eventToTauriShortcut(e);
                  if (combo) {
                    setHotkey(combo);
                    setRecordingHotkey(false);
                    void applyHotkey(combo);
                  }
                }}
                title="Click and press shortcut keys (e.g. Ctrl+Shift+Space)"
                className={`h-8 w-40 cursor-pointer rounded-lg border px-2.5 text-center text-[var(--text-primary)] outline-none ${
                  recordingHotkey
                    ? "border-[#3B82F6] bg-[var(--accent-blue-bg)]"
                    : "border-[var(--border-default)] bg-[var(--surface-input)] focus:border-[#3B82F6]"
                }`}
              />
              <button
                type="button"
                title="Reset to Ctrl+Shift+Space"
                onClick={() => void applyHotkey("Ctrl+Shift+Space")}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {hotkeyStatus && (
            <div className="text-right text-[11px] text-[var(--accent-blue-text)]">
              {hotkeyStatus}
            </div>
          )}
        </div>
      </section>

      {/* System & Sleep */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
          System & Tracking Rules
        </h3>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[var(--text-primary)]">Start Automatically with Windows</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Registers HKCU Run entry for seamless startup
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void onUpdate({ autostart: String(!settings.autostart) })
            }
            className={`h-6 w-10 rounded-full p-0.5 transition-colors ${
              settings.autostart ? "bg-[#3B82F6]" : "bg-[var(--surface-active)]"
            }`}
          >
            <span
              className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                settings.autostart ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[var(--text-primary)]">Auto-Hide on Fullscreen Apps</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Hides the island during fullscreen videos, games, or slides
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void onUpdate({
                auto_hide_fullscreen: String(!settings.auto_hide_fullscreen),
              })
            }
            className={`h-6 w-10 rounded-full p-0.5 transition-colors ${
              settings.auto_hide_fullscreen ? "bg-[#3B82F6]" : "bg-[var(--surface-active)]"
            }`}
          >
            <span
              className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                settings.auto_hide_fullscreen ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-[var(--text-primary)]">Sleep / Idle Gap Handling</span>
          <select
            value={settings.sleep_behavior}
            onChange={(e) =>
              void onUpdate({ sleep_behavior: e.target.value })
            }
            className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2.5 text-[var(--text-primary)] outline-none"
          >
            <option value="ask" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              Ask in Island
            </option>
            <option value="discard" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              Cut at Last Active
            </option>
            <option value="keep" className="bg-[var(--surface-select-option)] text-[var(--text-primary)]">
              Keep Running
            </option>
          </select>
        </div>
      </section>

      {/* Database Storage Directory */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
              Database Storage Directory
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Existing tasks and logs are copied automatically when moving to an empty folder.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            title={settings.data_dir}
            className="tabular-nums-mono min-w-[200px] flex-1 truncate rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]"
          >
            {settings.data_dir ? `${settings.data_dir}\\tracker.db` : "Default AppData"}
          </div>
          <button
            type="button"
            onClick={() => {
              void invoke<AppSettings | null>("pick_storage_directory_dialog")
                .then((res) => {
                  if (res) {
                    setStorageStatus(`Database directory updated to ${res.data_dir}`);
                    window.setTimeout(() => setStorageStatus(null), 4000);
                  }
                })
                .catch((err) => setStorageStatus(String(err)));
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 font-medium text-white hover:bg-[#2563EB]"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Choose Folder
          </button>
          <button
            type="button"
            onClick={() => {
              void invoke<AppSettings>("change_storage_directory", {
                newDir: null,
              })
                .then((res) => {
                  setStorageStatus(`Reset to default: ${res.data_dir}`);
                  window.setTimeout(() => setStorageStatus(null), 4000);
                })
                .catch((err) => setStorageStatus(String(err)));
            }}
            className="flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3 w-3" />
            Default
          </button>
        </div>

        {storageStatus && (
          <div className="text-[11px] text-[var(--accent-blue-text)]">{storageStatus}</div>
        )}
      </section>

      {/* Avoided Apps List */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
              Avoided Apps (Auto-Hide When Active)
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Island hides automatically whenever any listed executable is in focus.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void scanRunningApps()}
            className="flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3 w-3" />
            Scan Open Apps
          </button>
        </div>

        <form onSubmit={handleAddApp} className="flex items-center gap-2">
          <input
            type="text"
            value={newAppExe}
            onChange={(e) => setNewAppExe(e.target.value)}
            placeholder="e.g. vlc.exe"
            className="h-8 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-3 text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[#3B82F6]"
          />
          <button
            type="submit"
            className="flex h-8 items-center gap-1 rounded-lg bg-[#3B82F6] px-3 font-medium text-white hover:bg-[#2563EB]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {settings.ignored_apps.length === 0 ? (
            <span className="text-[11px] text-[var(--text-muted)]">No apps listed yet.</span>
          ) : (
            settings.ignored_apps.map((exe) => (
              <span
                key={exe}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-primary)]"
              >
                {exe}
                <button
                  type="button"
                  onClick={() =>
                    void saveIgnoredApps(
                      settings.ignored_apps.filter((a) => a !== exe)
                    )
                  }
                  className="text-[var(--text-muted)] hover:text-[var(--accent-red-text)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))
          )}
        </div>

        {runningApps.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] pt-2.5">
            <div className="mb-1.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Click to add open app:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {runningApps
                .filter((a) => !settings.ignored_apps.includes(a))
                .map((exe) => (
                  <button
                    key={exe}
                    type="button"
                    onClick={() =>
                      void saveIgnoredApps([...settings.ignored_apps, exe])
                    }
                    className="rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-2 py-0.5 text-[10px] text-[var(--accent-blue-text)] hover:opacity-90"
                  >
                    + {exe}
                  </button>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* Updates & About */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-blue-text)]">
              Updates & About
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Current version: <span className="tabular-nums-mono font-semibold text-[var(--text-primary)]">v{updater.currentVersion}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={
              updater.status === "checking" ||
              updater.status === "downloading" ||
              updater.status === "installing"
            }
            onClick={() => void updater.checkForUpdates(false)}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-45"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${updater.status === "checking" ? "animate-spin" : ""}`}
            />
            {updater.status === "checking" ? "Checking..." : "Check for Updates"}
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[var(--text-primary)]">Check for Updates Automatically</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Checks GitHub Releases quietly on startup without touching your data
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void onUpdate({
                auto_check_updates: String(!settings.auto_check_updates),
              })
            }
            className={`h-6 w-10 rounded-full p-0.5 transition-colors ${
              settings.auto_check_updates ? "bg-[#3B82F6]" : "bg-[var(--surface-active)]"
            }`}
          >
            <span
              className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                settings.auto_check_updates ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {updater.status === "up-to-date" && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--accent-emerald-border)] bg-[var(--accent-emerald-bg)] px-3 py-2 text-[11px] text-[var(--accent-emerald-text)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>You are using the latest version (v{updater.currentVersion}).</span>
          </div>
        )}

        {(updater.status === "available" ||
          updater.status === "downloading" ||
          updater.status === "installing") && (
          <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] p-3 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-[var(--accent-blue-text)]">
                New version available: v{updater.availableVersion}
              </div>
              {updater.status === "available" && (
                <button
                  type="button"
                  onClick={() => void updater.installUpdate()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#2563EB]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download & Install
                </button>
              )}
            </div>

            {updater.releaseNotes && (
              <div className="whitespace-pre-line text-[var(--text-secondary)]">
                {updater.releaseNotes}
              </div>
            )}

            {(updater.status === "downloading" || updater.status === "installing") && (
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                  <span>
                    {updater.status === "installing"
                      ? "Installing update & restarting..."
                      : "Downloading update..."}
                  </span>
                  <span className="tabular-nums-mono">
                    {updater.downloadPercent !== null
                      ? `${updater.downloadPercent}%`
                      : `${(updater.downloadedBytes / (1024 * 1024)).toFixed(1)} MB`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-active)]">
                  <div
                    className="h-full rounded-full bg-[#3B82F6] transition-all"
                    style={{
                      width: `${
                        updater.status === "installing"
                          ? 100
                          : updater.downloadPercent ?? 35
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {updater.status === "error" && updater.error && (
          <div className="rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] px-3 py-2 text-[11px] text-[var(--accent-amber-text)]">
            Update check failed: {updater.error}
          </div>
        )}
      </section>
    </div>
  );
}
