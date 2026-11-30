use crate::db::{self, AppPathsState, DbState};
use crate::models::{
    ActiveSession, AppSettings, DailySummary, InitialData, Project, ReportSummary, TaskDto,
    TimeEntryDto,
};
use crate::overlay::{self, OverlayState};
use crate::timer::TimerState;
use chrono::{Duration as ChronoDuration, Local, NaiveDate, TimeZone, Utc};
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State, Theme};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

fn notify_tasks_changed(app: &AppHandle) {
    let _ = app.emit("tasks-changed", ());
}

pub fn apply_native_window_theme(app: &AppHandle, theme: &str) {
    if let Some(win) = app.get_webview_window("manager") {
        let native = match theme {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        };
        let _ = win.set_theme(native);
    }
}

fn active_dir_string(paths_state: &AppPathsState) -> String {
    paths_state
        .active_dir
        .lock()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default()
}

/// Refreshes cached `TimerState.active` from DB snapshot after task/project/entry edits.
/// Caller must drop `DbState` lock before calling this function.
fn sync_active_session_from_db(app: &AppHandle, fresh_session: Option<ActiveSession>) {
    let timer_state = app.state::<TimerState>();
    let (had_active, updated) = if let Ok(mut rt) = timer_state.0.lock() {
        let had = rt.active.is_some();
        rt.active = fresh_session.clone();
        (had, fresh_session)
    } else {
        (false, None)
    };

    if let Some(s) = updated {
        let _ = app.emit("island://timer-started", &s);
    } else if had_active {
        let _ = app.emit("island://timer-stopped", ());
    }
}

fn parse_range_bounds(
    start_date: Option<String>,
    end_date: Option<String>,
    now_ts: i64,
) -> (i64, i64) {
    let today = Local
        .timestamp_opt(now_ts, 0)
        .single()
        .unwrap_or_else(Local::now)
        .date_naive();

    let s_date = start_date
        .and_then(|s| NaiveDate::parse_from_str(&s, "%Y-%m-%d").ok())
        .unwrap_or(today - ChronoDuration::days(6));

    let e_date = end_date
        .and_then(|s| NaiveDate::parse_from_str(&s, "%Y-%m-%d").ok())
        .unwrap_or(today);

    let (start_ts, _) = db::local_day_bounds_for_date(s_date.min(e_date));
    let (_, end_ts) = db::local_day_bounds_for_date(e_date.max(s_date));
    (start_ts, end_ts)
}

enum DialogMode {
    Save {
        file_name: String,
        filter_label: String,
        ext: String,
    },
    PickFile {
        filter_label: String,
        ext: String,
    },
    PickFolder,
}

async fn run_manager_file_dialog(
    app: &AppHandle,
    mode: DialogMode,
    start_dir: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let app_clone = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app_clone.dialog().file();
        let default_dir = start_dir.or_else(|| app_clone.path().document_dir().ok());
        if let Some(dir) = default_dir {
            if dir.exists() {
                dialog = dialog.set_directory(dir);
            }
        }
        if let Some(win) = app_clone.get_webview_window("manager") {
            dialog = dialog.set_parent(&win);
        }

        match mode {
            DialogMode::Save {
                file_name,
                filter_label,
                ext,
            } => dialog
                .set_file_name(&file_name)
                .add_filter(&filter_label, &[ext.as_str()])
                .blocking_save_file(),
            DialogMode::PickFile { filter_label, ext } => dialog
                .add_filter(&filter_label, &[ext.as_str()])
                .blocking_pick_file(),
            DialogMode::PickFolder => dialog.blocking_pick_folder(),
        }
    })
    .await
    .map_err(|e| format!("Dialog task failed: {e}"))?;

    let Some(fp) = picked else {
        return Ok(None);
    };
    fp.into_path()
        .map(Some)
        .map_err(|e| format!("Invalid path selected: {e}"))
}

#[tauri::command]
pub fn get_initial_data(
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    paths_state: State<AppPathsState>,
) -> Result<InitialData, String> {
    let now_ts = Utc::now().timestamp();
    let (settings, projects, tasks, daily_summary) = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        let mut settings = db::get_settings(&conn)?;
        settings.data_dir = active_dir_string(&paths_state);
        let projects = db::get_projects(&conn, false)?;
        let tasks = db::get_tasks_with_durations(&conn, false, now_ts)?;
        let daily_summary = db::get_daily_summary(&conn, now_ts)?;
        (settings, projects, tasks, daily_summary)
    };

    let (active_session, recovery_gap) = timer_state
        .0
        .lock()
        .map(|rt| (rt.active.clone(), rt.sleep_prompt.clone()))
        .unwrap_or((None, None));

    Ok(InitialData {
        tasks,
        projects,
        active_session,
        recovery_gap,
        daily_summary,
        settings,
    })
}

#[tauri::command]
pub fn get_all_tasks(
    db_state: State<DbState>,
    include_completed: bool,
) -> Result<Vec<TaskDto>, String> {
    let now_ts = Utc::now().timestamp();
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_tasks_with_durations(&conn, include_completed, now_ts)
}

#[tauri::command]
pub fn start_timer(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    task_id: String,
) -> Result<ActiveSession, String> {
    let now_ts = Utc::now().timestamp();
    let session = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::start_timer(&mut conn, &task_id, now_ts)?
    };

    if let Ok(mut rt) = timer_state.0.lock() {
        rt.active = Some(session.clone());
        rt.last_tick_ts = now_ts;
        rt.sleep_prompt = None;
    }

    let _ = app.emit("island://timer-started", &session);
    notify_tasks_changed(&app);
    Ok(session)
}

#[tauri::command]
pub fn stop_timer(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
) -> Result<(), String> {
    let now_ts = Utc::now().timestamp();
    {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::stop_timer(&conn, now_ts)?;
    }

    if let Ok(mut rt) = timer_state.0.lock() {
        rt.active = None;
        rt.sleep_prompt = None;
    }

    let _ = app.emit("island://timer-stopped", ());
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn resolve_sleep_gap(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    entry_id: String,
    action: String,
) -> Result<Option<ActiveSession>, String> {
    let now_ts = Utc::now().timestamp();
    let session = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::resolve_sleep_gap(&conn, &entry_id, &action, now_ts)?
    };

    if let Ok(mut rt) = timer_state.0.lock() {
        rt.active = session.clone();
        rt.last_tick_ts = now_ts;
        rt.sleep_prompt = None;
    }

    if session.is_none() {
        let _ = app.emit("island://timer-stopped", ());
    }
    notify_tasks_changed(&app);
    Ok(session)
}

#[tauri::command]
pub fn create_task(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    title: String,
    project_id: Option<String>,
    auto_start: bool,
) -> Result<TaskDto, String> {
    let now_ts = Utc::now().timestamp();
    let (task, started_session) = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        let task = db::create_task(&conn, &title, project_id.as_deref(), now_ts)?;
        let session = if auto_start {
            Some(db::start_timer(&mut conn, &task.id, now_ts)?)
        } else {
            None
        };
        (task, session)
    };

    if let Some(session) = started_session {
        if let Ok(mut rt) = timer_state.0.lock() {
            rt.active = Some(session.clone());
            rt.last_tick_ts = now_ts;
            rt.sleep_prompt = None;
        }
        let _ = app.emit("island://timer-started", &session);
    }

    notify_tasks_changed(&app);
    Ok(task)
}

#[tauri::command]
pub fn update_task(
    app: AppHandle,
    db_state: State<DbState>,
    task_id: String,
    title: String,
    project_id: Option<String>,
) -> Result<(), String> {
    let fresh_session = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::update_task(&conn, &task_id, &title, project_id.as_deref())?;
        db::get_open_session(&conn)?
    };
    sync_active_session_from_db(&app, fresh_session);
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn toggle_task_complete(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    task_id: String,
    is_completed: bool,
) -> Result<(), String> {
    let now_ts = Utc::now().timestamp();
    let is_active_task = timer_state
        .0
        .lock()
        .ok()
        .and_then(|rt| rt.active.as_ref().map(|a| a.task_id == task_id))
        .unwrap_or(false);

    {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        if is_completed && is_active_task {
            db::stop_timer(&conn, now_ts)?;
        }
        db::toggle_task_complete(&conn, &task_id, is_completed)?;
    }

    if is_completed && is_active_task {
        if let Ok(mut rt) = timer_state.0.lock() {
            if rt.active.as_ref().map(|a| &a.task_id) == Some(&task_id) {
                rt.active = None;
            }
        }
        let _ = app.emit("island://timer-stopped", ());
    }

    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn delete_task(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    task_id: String,
) -> Result<(), String> {
    let was_active = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        let active_match = db::get_open_session(&conn)?
            .map(|s| s.task_id == task_id)
            .unwrap_or(false);
        db::delete_task(&conn, &task_id)?;
        active_match
    };

    if was_active {
        if let Ok(mut rt) = timer_state.0.lock() {
            if rt.active.as_ref().map(|a| &a.task_id) == Some(&task_id) {
                rt.active = None;
            }
        }
        let _ = app.emit("island://timer-stopped", ());
    }

    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn bulk_update_tasks(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    task_ids: Vec<String>,
    action: String,
    project_id: Option<String>,
) -> Result<(), String> {
    let now_ts = Utc::now().timestamp();
    let active_task_id = timer_state
        .0
        .lock()
        .ok()
        .and_then(|rt| rt.active.as_ref().map(|a| a.task_id.clone()));

    let active_targeted = active_task_id
        .as_ref()
        .map(|aid| task_ids.iter().any(|id| id == aid))
        .unwrap_or(false);

    let fresh_session = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        if action == "complete" && active_targeted {
            db::stop_timer(&conn, now_ts)?;
        }
        db::bulk_update_tasks(&mut conn, &task_ids, &action, project_id.as_deref())?;
        db::get_open_session(&conn)?
    };

    if (action == "complete" || action == "delete" || action == "set_project") && active_targeted {
        sync_active_session_from_db(&app, fresh_session);
    }

    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn get_projects(
    db_state: State<DbState>,
    include_archived: Option<bool>,
) -> Result<Vec<Project>, String> {
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_projects(&conn, include_archived.unwrap_or(false))
}

#[tauri::command]
pub fn create_project(
    app: AppHandle,
    db_state: State<DbState>,
    name: String,
    color: Option<String>,
) -> Result<Project, String> {
    let now_ts = Utc::now().timestamp();
    let project = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::create_project(&conn, &name, color.as_deref(), now_ts)?
    };
    notify_tasks_changed(&app);
    Ok(project)
}

#[tauri::command]
pub fn update_project(
    app: AppHandle,
    db_state: State<DbState>,
    project_id: String,
    name: String,
    color: String,
) -> Result<Project, String> {
    let (project, fresh_session) = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        let proj = db::update_project(&conn, &project_id, &name, &color)?;
        let open = db::get_open_session(&conn)?;
        (proj, open)
    };
    sync_active_session_from_db(&app, fresh_session);
    notify_tasks_changed(&app);
    Ok(project)
}

#[tauri::command]
pub fn archive_project(
    app: AppHandle,
    db_state: State<DbState>,
    project_id: String,
    is_archived: bool,
) -> Result<(), String> {
    {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::archive_project(&conn, &project_id, is_archived)?;
    }
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn delete_project(
    app: AppHandle,
    db_state: State<DbState>,
    project_id: String,
) -> Result<(), String> {
    let fresh_session = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::delete_project(&conn, &project_id)?;
        db::get_open_session(&conn)?
    };
    sync_active_session_from_db(&app, fresh_session);
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn get_today_entries(db_state: State<DbState>) -> Result<Vec<TimeEntryDto>, String> {
    let now_ts = Utc::now().timestamp();
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_today_entries(&conn, now_ts)
}

#[tauri::command]
pub fn get_entries_range(
    db_state: State<DbState>,
    start_date: Option<String>,
    end_date: Option<String>,
    project_id: Option<String>,
) -> Result<Vec<TimeEntryDto>, String> {
    let now_ts = Utc::now().timestamp();
    let (range_start, range_end) = parse_range_bounds(start_date, end_date, now_ts);
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_entries_range(&conn, range_start, range_end, project_id.as_deref(), now_ts)
}

#[tauri::command]
pub fn create_manual_entry(
    app: AppHandle,
    db_state: State<DbState>,
    task_id: String,
    start_ts: i64,
    end_ts: i64,
) -> Result<(), String> {
    let now_ts = Utc::now().timestamp();
    {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::create_manual_entry(&conn, &task_id, start_ts, end_ts, now_ts)?;
    }
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn update_time_entry(
    app: AppHandle,
    db_state: State<DbState>,
    entry_id: String,
    start_ts: i64,
    end_ts: Option<i64>,
) -> Result<(), String> {
    let fresh_session = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::update_time_entry(&conn, &entry_id, start_ts, end_ts)?;
        db::get_open_session(&conn)?
    };
    sync_active_session_from_db(&app, fresh_session);
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn delete_time_entry(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    entry_id: String,
) -> Result<(), String> {
    {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::delete_time_entry(&conn, &entry_id)?;
    }
    let stopped = if let Ok(mut rt) = timer_state.0.lock() {
        if rt.active.as_ref().map(|a| &a.entry_id) == Some(&entry_id) {
            rt.active = None;
            true
        } else {
            false
        }
    } else {
        false
    };
    if stopped {
        let _ = app.emit("island://timer-stopped", ());
    }
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn bulk_update_entries(
    app: AppHandle,
    db_state: State<DbState>,
    timer_state: State<TimerState>,
    entry_ids: Vec<String>,
    action: String,
    task_id: Option<String>,
) -> Result<(), String> {
    let active_entry_id = timer_state
        .0
        .lock()
        .ok()
        .and_then(|rt| rt.active.as_ref().map(|a| a.entry_id.clone()));

    let active_targeted = active_entry_id
        .as_ref()
        .map(|aid| entry_ids.iter().any(|id| id == aid))
        .unwrap_or(false);

    let fresh_session = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::bulk_update_entries(&mut conn, &entry_ids, &action, task_id.as_deref())?;
        db::get_open_session(&conn)?
    };

    if active_targeted {
        sync_active_session_from_db(&app, fresh_session);
    }
    notify_tasks_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn get_daily_summary(db_state: State<DbState>) -> Result<DailySummary, String> {
    let now_ts = Utc::now().timestamp();
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_daily_summary(&conn, now_ts)
}

#[tauri::command]
pub fn get_report_summary(
    db_state: State<DbState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<ReportSummary, String> {
    let now_ts = Utc::now().timestamp();
    let (range_start, range_end) = parse_range_bounds(start_date, end_date, now_ts);
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    db::get_report_summary(&conn, range_start, range_end, now_ts)
}

#[tauri::command]
pub async fn export_report_dialog(
    app: AppHandle,
    db_state: State<'_, DbState>,
    format: String,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<Option<String>, String> {
    let now_ts = Utc::now().timestamp();
    let s_label = start_date.clone().unwrap_or_else(|| "report".to_string());
    let e_label = end_date.clone().unwrap_or_else(|| "latest".to_string());
    let (range_start, range_end) = parse_range_bounds(start_date, end_date, now_ts);
    let bytes = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::export_entries_bytes(&conn, &format, range_start, range_end, now_ts)?
    };

    let ext = format.to_lowercase();
    let picked = run_manager_file_dialog(
        &app,
        DialogMode::Save {
            file_name: format!("tugel-report-{s_label}-to-{e_label}.{ext}"),
            filter_label: ext.to_uppercase(),
            ext,
        },
        None,
    )
    .await?;

    let Some(path) = picked else {
        return Ok(None);
    };
    std::fs::write(&path, bytes).map_err(|e| format!("Failed writing export file: {e}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn download_csv_template_dialog(app: AppHandle) -> Result<Option<String>, String> {
    let picked = run_manager_file_dialog(
        &app,
        DialogMode::Save {
            file_name: "tugel-template.csv".to_string(),
            filter_label: "CSV".to_string(),
            ext: "csv".to_string(),
        },
        None,
    )
    .await?;

    let Some(path) = picked else {
        return Ok(None);
    };
    std::fs::write(&path, db::csv_template_bytes())
        .map_err(|e| format!("Failed writing template file: {e}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn import_csv_dialog(
    app: AppHandle,
    db_state: State<'_, DbState>,
) -> Result<Option<db::ImportCsvResult>, String> {
    let picked = run_manager_file_dialog(
        &app,
        DialogMode::PickFile {
            filter_label: "CSV".to_string(),
            ext: "csv".to_string(),
        },
        None,
    )
    .await?;

    let Some(path) = picked else {
        return Ok(None);
    };
    let content =
        std::fs::read_to_string(&path).map_err(|e| format!("Failed reading CSV file: {e}"))?;
    let now_ts = Utc::now().timestamp();
    let res = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::import_csv_content(&mut conn, &content, now_ts)?
    };
    notify_tasks_changed(&app);
    Ok(Some(res))
}

#[tauri::command]
pub fn get_settings(
    db_state: State<DbState>,
    paths_state: State<AppPathsState>,
) -> Result<AppSettings, String> {
    let conn = db_state.0.lock().map_err(|e| e.to_string())?;
    let mut settings = db::get_settings(&conn)?;
    settings.data_dir = active_dir_string(&paths_state);
    Ok(settings)
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    db_state: State<DbState>,
    paths_state: State<AppPathsState>,
    updates: HashMap<String, String>,
) -> Result<AppSettings, String> {
    let prev_hotkey = {
        let conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::get_settings(&conn)?.hotkey
    };

    if let Some(new_hotkey) = updates.get("hotkey") {
        if let Err(err) = register_global_shortcut_str(&app, new_hotkey) {
            let _ = register_global_shortcut_str(&app, &prev_hotkey);
            return Err(err);
        }
    }

    let mut settings = {
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;
        db::update_settings(&mut conn, &updates)?
    };
    settings.data_dir = active_dir_string(&paths_state);

    if let Some(window) = app.get_webview_window("main") {
        overlay::position_window(&window, &settings);
    }
    overlay::update_context_rules(&app, &settings);

    if updates.contains_key("theme") {
        apply_native_window_theme(&app, &settings.theme);
    }

    let _ = app.emit("island://settings-updated", &settings);
    Ok(settings)
}

fn switch_storage_directory_inner(
    app: &AppHandle,
    new_dir_opt: Option<PathBuf>,
) -> Result<AppSettings, String> {
    let paths_state = app.state::<AppPathsState>();
    let db_state = app.state::<DbState>();
    let timer_state = app.state::<TimerState>();

    let target_dir = new_dir_opt
        .clone()
        .unwrap_or_else(|| paths_state.default_dir.clone());

    let (open_session, settings) = {
        let mut active_guard = paths_state.active_dir.lock().map_err(|e| e.to_string())?;
        let mut conn = db_state.0.lock().map_err(|e| e.to_string())?;

        db::migrate_or_switch_db(&mut conn, &active_guard, &target_dir)?;
        db::save_custom_data_dir(&paths_state.default_dir, new_dir_opt.as_deref())?;
        *active_guard = target_dir.clone();

        let open_session = db::get_open_session(&conn)?;
        let mut settings = db::get_settings(&conn)?;
        settings.data_dir = target_dir.to_string_lossy().to_string();
        (open_session, settings)
    };

    if let Ok(mut rt) = timer_state.0.lock() {
        rt.active = open_session.clone();
        rt.sleep_prompt = None;
    }

    overlay::update_context_rules(app, &settings);
    apply_native_window_theme(app, &settings.theme);
    if let Some(window) = app.get_webview_window("main") {
        overlay::position_window(&window, &settings);
    }

    if let Some(s) = open_session {
        let _ = app.emit("island://timer-started", &s);
    } else {
        let _ = app.emit("island://timer-stopped", ());
    }
    let _ = app.emit("island://settings-updated", &settings);
    notify_tasks_changed(app);
    Ok(settings)
}

#[tauri::command]
pub fn change_storage_directory(
    app: AppHandle,
    new_dir: Option<String>,
) -> Result<AppSettings, String> {
    let parsed = new_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    switch_storage_directory_inner(&app, parsed)
}

#[tauri::command]
pub async fn pick_storage_directory_dialog(app: AppHandle) -> Result<Option<AppSettings>, String> {
    let current_dir = app
        .state::<AppPathsState>()
        .active_dir
        .lock()
        .ok()
        .map(|p| p.clone());

    let picked = run_manager_file_dialog(&app, DialogMode::PickFolder, current_dir).await?;
    let Some(path) = picked else {
        return Ok(None);
    };
    let settings = switch_storage_directory_inner(&app, Some(path))?;
    Ok(Some(settings))
}

#[tauri::command]
pub fn set_pill_bounds(
    app: AppHandle,
    overlay_state: State<OverlayState>,
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    ignore_cursor: bool,
) -> Result<(), String> {
    if let Ok(mut inner) = overlay_state.0.lock() {
        inner.pill_left = left;
        inner.pill_top = top;
        inner.pill_width = width;
        inner.pill_height = height;
    }
    overlay::set_cursor_passthrough(&app, ignore_cursor);
    Ok(())
}

#[tauri::command]
pub fn open_manager(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("manager") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        if let Some(t) = tab {
            let _ = app.emit("manager://switch-tab", t);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_running_apps() -> Vec<String> {
    overlay::list_running_apps()
}

#[tauri::command]
pub fn show_island_context_menu(app: AppHandle) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem};
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let open_mgr = MenuItem::with_id(&app, "ctx_open_manager", "Open Manager", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let exit_item = MenuItem::with_id(&app, "ctx_exit", "Exit", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let menu = Menu::with_items(&app, &[&open_mgr, &exit_item]).map_err(|e| e.to_string())?;

    window.popup_menu(&menu).map_err(|e| e.to_string())
}

pub fn register_global_shortcut_str(app: &AppHandle, shortcut_str: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let shortcut: Shortcut = shortcut_str
        .parse()
        .map_err(|e| format!("Invalid shortcut '{shortcut_str}': {e:?}"))?;

    let app_handle = app.clone();
    gs.on_shortcut(shortcut, move |_app, _shortcut, event| {
        if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
            if let Some(win) = app_handle.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
            overlay::set_cursor_passthrough(&app_handle, false);
            let _ = app_handle.emit("island://toggle-pin", ());
        }
    })
    .map_err(|e| format!("Failed registering shortcut: {e}"))
}
