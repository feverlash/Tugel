# Tugel

Tugel is an offline-first personal time tracker for Windows built as a lightweight floating **Dynamic Island** pill paired with a dedicated **Manager** window. Keep focus sessions one hover or shortcut away without leaving your workspace, while keeping full control over logs, projects, reports, and exports.

---

## Key Features

### Floating Island (`#/island`)
- **Micro Mode**: Automatically shrinks to a compact status icon (`Play` pulse when tracking, subtle clock icon when idle) after a configurable idle delay (or set to **Never**). Hovering directly expands straight to the full task panel.
- **Compact Tracking Pill**: Displays the active task, project name, live stopwatch, and a quick Stop button.
- **Quick Task Creation**: Type a task with inline `#Project` tags (`Enter` to save and play immediately, `Shift+Enter` to add without starting).
- **Today's Quick Logs**: View and edit today's time entries directly inside the island.
- **Crash & Sleep Recovery**: Periodic SQLite heartbeat detects unexpected shutdowns or sleep gaps and lets you keep time or cut at the last active moment.
- **Click-Through Overlay**: Transparent surrounding region passes mouse clicks straight to apps underneath using a DPI-aware Rust cursor watcher.
- **Right-Click Context Menu**: Right-click the island to **Open Manager** or **Exit** the application cleanly.

### Manager Window (`#/manager`)
Opens automatically when Tugel starts, or can be re-opened anytime from the island Gear button, island right-click menu, or System Tray (**Open Manager**):
- **Tasks & Logs (Bulk Workspace)**:
  - Add new tasks or manual time entries.
  - Filter logs by date range and project, edit time windows inline, or select multiple rows for bulk reassign/complete/delete.
  - **CSV Import & Template**: Download a sample CSV template (`task_title,project_name,start_iso,end_iso`) and import time logs/tasks in bulk.
- **Projects**: Create, rename, pick colours, archive/unarchive, or delete projects.
- **Reports & Export**: View daily activity charts and project breakdowns across custom date ranges, then export to **CSV**, **JSON**, or **PDF**.
- **Settings**:
  - **Appearance / Theme Mode**: Follows Windows Light/Dark mode by default (`Follow Windows`) with instant manual toggle to **Light** or **Dark** synced across both the Island and Manager window.
  - **Auto-Update**: Checks GitHub Releases (`feverlash/Tugel`) automatically on startup or manually via **Updates & About**, then downloads and installs updates cleanly without erasing `tracker.db`.
  - Editable **Global Hotkey** (default `Ctrl+Shift+Space`) to toggle the island from anywhere.
  - Screen position (**Top**, **Bottom** strictly above the taskbar, or **Hide** to disable the floating pill completely), horizontal/vertical offset, and monitor index.
  - Hover vs Click-only trigger, editable Hover Dwell Delay (`ms`), and Auto-Shrink Timer (`s` or **Never**).
  - Configurable **Database Storage Directory** (`tracker.db`) with automatic database migration when moving to an empty folder.
  - Windows **Autostart** toggle (`HKCU\...\Run`).
  - **Auto-Hide on Fullscreen** and an **Avoided Apps** (`.exe`) list with an open-app scanner.

---

## Tech Stack
- **Desktop Shell & Backend**: Tauri v2 (Rust)
- **Database**: Embedded SQLite (`rusqlite` with WAL mode) stored locally in `%APPDATA%\com.tugel.app\tracker.db`
- **Frontend**: React 18, TypeScript, TailwindCSS v4, Framer Motion, Zustand, Lucide Icons
- **Windows Integration**: Native Win32 cursor tracking, DPI scaling, taskbar-safe work area positioning, fullscreen/process detection, and registry autostart (`windows` crate)

---

## Prerequisites
- **Node.js** (v20+ recommended) & **npm**
- **Rust** (`rustc` & `cargo` via `rustup`)
- **Visual Studio 2022 Build Tools** with **Desktop development with C++** (`MSVC v143` + Windows SDK)
- **WebView2 Runtime** (pre-installed on Windows 10/11)

---

## Getting Started

Install frontend dependencies:
```powershell
npm install
```

Run in development mode:
```powershell
npm run tauri dev
```

Build Windows installer (`.msi` / `.exe` with install-mode & folder **Browse...** selection):
```powershell
npm run tauri build
```

### Publishing Auto-Update Releases
1. Copy the generated private key content from `.tauri/tugel.key` into your GitHub repository secret `TAURI_SIGNING_PRIVATE_KEY` (and set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if using a passphrase, or leave blank if none).
2. Bump the version consistently across `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` (e.g. `0.1.0` -> `0.1.1`).
3. Commit and push a release tag (`git tag v0.1.1 && git push origin v0.1.1`). GitHub Actions (`.github/workflows/release.yml`) automatically runs tests, builds signed installers + `latest.json`, and publishes the GitHub Release for the in-app updater.

---

## Running Tests

Frontend typecheck & unit tests:
```powershell
npx tsc --noEmit
node --test tests/format.test.ts
```

Backend Rust unit tests (SQLite queries, midnight clamping, CSV import/export, PDF generation):
```powershell
cd src-tauri
cargo test
```

---

## Project Structure

```text
.github/workflows/release.yml # GitHub Actions CI/release build & updater signing
src/
  App.tsx                     # Multi-window hash/label router (#/island & #/manager)
  hooks/useTheme.ts           # System/Light/Dark theme resolver & live Windows sync
  hooks/useUpdater.ts         # GitHub Releases updater state, progress & relaunch
  store/useIslandStore.ts     # Zustand store + Tauri IPC event sync
  components/                 # Island capsule views (Micro, Idle, Compact, Expanded, Tasks, Logs)
  pages/                      # Manager workspace tabs (Bulk Tasks/Logs, Projects, Reports, Settings)
  utils/format.ts             # Stopwatch, compact duration, and local time parsing helpers
src-tauri/
  installer/custom.nsi        # NSIS installer template enabling custom destination Browse...
  src/
    lib.rs                    # Tauri builder, tray icon, window close-to-hide hook
    commands.rs               # IPC commands & native file/folder dialogs
    db/                       # SQLite schema, storage relocation, queries, CSV import/export
    timer.rs                  # Wall-clock ticker, 30s heartbeat, sleep gap detection
    overlay.rs                # Work-area positioning, DPI hitbox watcher, fullscreen/app filter
    pdf.rs                    # Pure-Rust multi-page PDF report generator
    autostart.rs              # Windows HKCU Run registry integration
tests/
  format.test.ts              # Node built-in unit tests for frontend helpers
```
