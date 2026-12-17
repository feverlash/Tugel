mod autostart;
mod commands;
mod db;
mod models;
mod overlay;
mod pdf;
mod timer;

use crate::db::{AppPathsState, DbState};
use crate::models::SleepGapPayload;
use crate::overlay::OverlayState;
use crate::timer::TimerState;
use chrono::Utc;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, WindowEvent,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_menu_event(|app, event| match event.id().as_ref() {
            "ctx_open_manager" => {
                let _ = commands::open_manager(app.clone(), None);
            }
            "ctx_exit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            if window.label() == "manager" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let default_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            let active_dir = db::resolve_data_dir(&default_dir);
            let db_path = active_dir.join("tracker.db");

            let conn = db::open_and_init(&db_path)?;
            let mut settings = db::get_settings(&conn)?;
            settings.data_dir = active_dir.to_string_lossy().to_string();

            // Perform startup crash recovery once here instead of inside get_initial_data
            let now_ts = Utc::now().timestamp();
            let mut open_session = db::get_open_session(&conn)?;
            let mut recovery_gap: Option<SleepGapPayload> = None;

            if let Some(ref session) = open_session {
                let gap = now_ts - session.last_heartbeat_ts;
                if gap > 60 {
                    if settings.sleep_behavior == "discard" {
                        let _ = db::resolve_sleep_gap(&conn, &session.entry_id, "discard", now_ts);
                        open_session = None;
                    } else if settings.sleep_behavior == "keep" {
                        let _ = db::resolve_sleep_gap(&conn, &session.entry_id, "keep", now_ts);
                        open_session = db::get_open_session(&conn)?;
                    } else {
                        recovery_gap = Some(SleepGapPayload {
                            entry_id: session.entry_id.clone(),
                            task_title: session.task_title.clone(),
                            gap_seconds: gap,
                            last_heartbeat_ts: session.last_heartbeat_ts,
                            is_crash_recovery: true,
                        });
                    }
                }
            }

            app.manage(AppPathsState {
                default_dir,
                active_dir: Mutex::new(active_dir),
            });
            app.manage(DbState(Mutex::new(conn)));
            app.manage(TimerState::new(open_session, recovery_gap));
            app.manage(OverlayState::new(&settings));

            overlay::apply_island_settings(app.handle(), &settings);
            commands::apply_native_window_theme(app.handle(), &settings.theme);
            let _ = commands::open_manager(app.handle().clone(), None);

            let _ = commands::register_global_shortcut_str(app.handle(), &settings.hotkey);

            // System Tray setup
            let open_manager_item =
                MenuItem::with_id(app, "open_manager", "Open Manager", true, None::<&str>)?;
            let toggle_panel =
                MenuItem::with_id(app, "toggle_panel", "Open / Close Island", true, None::<&str>)?;
            let toggle_vis =
                MenuItem::with_id(app, "toggle_vis", "Show / Hide Island", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&open_manager_item, &toggle_panel, &toggle_vis, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Tugel")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_manager" | "ctx_open_manager" => {
                        let _ = commands::open_manager(app.clone(), None);
                    }
                    "toggle_panel" => {
                        if overlay::is_hidden_by_anchor(app) {
                            let _ = commands::open_manager(app.clone(), None);
                            return;
                        }
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                        overlay::sync_cursor_passthrough(app, false);
                        let _ = app.emit("island://toggle-pin", ());
                    }
                    "toggle_vis" => {
                        overlay::toggle_manual_visibility(app);
                    }
                    "quit" | "ctx_exit" => {
                        app.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            timer::spawn_ticker_thread(app.handle().clone());
            overlay::spawn_overlay_watcher(app.handle().clone());
            let _ = app.emit("tasks-changed", ());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_initial_data,
            commands::get_all_tasks,
            commands::start_timer,
            commands::stop_timer,
            commands::resolve_sleep_gap,
            commands::create_task,
            commands::update_task,
            commands::toggle_task_complete,
            commands::delete_task,
            commands::bulk_update_tasks,
            commands::get_projects,
            commands::create_project,
            commands::update_project,
            commands::archive_project,
            commands::delete_project,
            commands::get_today_entries,
            commands::get_entries_range,
            commands::create_manual_entry,
            commands::update_time_entry,
            commands::delete_time_entry,
            commands::bulk_update_entries,
            commands::get_daily_summary,
            commands::get_report_summary,
            commands::export_report_dialog,
            commands::download_csv_template_dialog,
            commands::import_csv_dialog,
            commands::get_settings,
            commands::update_settings,
            commands::change_storage_directory,
            commands::pick_storage_directory_dialog,
            commands::set_pill_bounds,
            commands::open_manager,
            commands::get_running_apps,
            commands::show_island_context_menu,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
