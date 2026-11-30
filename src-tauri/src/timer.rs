use crate::db::{self, DbState};
use crate::models::{ActiveSession, SleepGapPayload, TickPayload};
use chrono::Utc;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub struct TimerRuntime {
    pub active: Option<ActiveSession>,
    pub last_tick_ts: i64,
    pub sleep_prompt: Option<SleepGapPayload>,
}

pub struct TimerState(pub Arc<Mutex<TimerRuntime>>);

impl TimerState {
    pub fn new(active: Option<ActiveSession>, sleep_prompt: Option<SleepGapPayload>) -> Self {
        Self(Arc::new(Mutex::new(TimerRuntime {
            active,
            last_tick_ts: Utc::now().timestamp(),
            sleep_prompt,
        })))
    }
}

pub fn spawn_ticker_thread(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));

        let now_ts = Utc::now().timestamp();
        let timer_state = app.state::<TimerState>();
        let db_state = app.state::<DbState>();

        // Snapshot state and release TimerState lock BEFORE touching DbState (prevents AB-BA deadlock)
        let (active_snap, tick_delta, has_prompt) = {
            let mut rt = match timer_state.0.lock() {
                Ok(g) => g,
                Err(_) => continue,
            };
            let delta = now_ts - rt.last_tick_ts;
            rt.last_tick_ts = now_ts;
            (rt.active.clone(), delta, rt.sleep_prompt.is_some())
        };

        let Some(active) = active_snap else {
            continue;
        };

        if has_prompt {
            continue;
        }

        // Detect sleep / hibernate / suspend gap (> 120 seconds between 1s ticks)
        if tick_delta > 120 {
            let behavior = db_state
                .0
                .lock()
                .ok()
                .and_then(|c| db::get_settings(&c).ok())
                .map(|s| s.sleep_behavior)
                .unwrap_or_else(|| "ask".to_string());

            if behavior == "discard" {
                if let Ok(conn) = db_state.0.lock() {
                    let _ = db::resolve_sleep_gap(&conn, &active.entry_id, "discard", now_ts);
                }
                if let Ok(mut rt) = timer_state.0.lock() {
                    if rt.active.as_ref().map(|a| &a.entry_id) == Some(&active.entry_id) {
                        rt.active = None;
                    }
                }
                let _ = app.emit("island://timer-stopped", ());
                let _ = app.emit("tasks-changed", ());
                continue;
            } else if behavior == "keep" {
                let updated = db_state
                    .0
                    .lock()
                    .ok()
                    .map(|conn| db::update_heartbeat(&conn, &active.entry_id, now_ts).is_ok())
                    .unwrap_or(false);
                if updated {
                    if let Ok(mut rt) = timer_state.0.lock() {
                        if let Some(ref mut s) = rt.active {
                            if s.entry_id == active.entry_id {
                                s.last_heartbeat_ts = now_ts;
                            }
                        }
                    }
                }
            } else {
                let payload = SleepGapPayload {
                    entry_id: active.entry_id.clone(),
                    task_title: active.task_title.clone(),
                    gap_seconds: (now_ts - active.last_heartbeat_ts).max(tick_delta),
                    last_heartbeat_ts: active.last_heartbeat_ts,
                    is_crash_recovery: false,
                };
                if let Ok(mut rt) = timer_state.0.lock() {
                    if rt.active.as_ref().map(|a| &a.entry_id) == Some(&active.entry_id) {
                        rt.sleep_prompt = Some(payload.clone());
                    }
                }
                let _ = app.emit("island://sleep-detected", payload);
                continue;
            }
        }

        // Periodic DB heartbeat (every 30s) + live totals read under DbState lock only
        let mut heartbeat_saved = false;
        let (today_total_seconds, active_task_today_seconds) = match db_state.0.lock() {
            Ok(conn) => {
                if now_ts - active.last_heartbeat_ts >= 30
                    && db::update_heartbeat(&conn, &active.entry_id, now_ts).is_ok()
                {
                    heartbeat_saved = true;
                }
                let today_total = db::get_daily_summary(&conn, now_ts)
                    .map(|s| s.total_seconds)
                    .unwrap_or(0);
                let task_today = db::get_task_today_seconds(&conn, &active.task_id, now_ts)
                    .unwrap_or(0);
                (today_total, task_today)
            }
            Err(_) => (0, 0),
        };

        if heartbeat_saved {
            if let Ok(mut rt) = timer_state.0.lock() {
                if let Some(ref mut s) = rt.active {
                    if s.entry_id == active.entry_id {
                        s.last_heartbeat_ts = now_ts;
                    }
                }
            }
        }

        let elapsed_seconds = (now_ts - active.start_ts).max(0);
        let _ = app.emit(
            "island://tick",
            TickPayload {
                entry_id: active.entry_id.clone(),
                elapsed_seconds,
                active_task_today_seconds: active_task_today_seconds.max(elapsed_seconds),
                today_total_seconds: today_total_seconds.max(elapsed_seconds),
            },
        );
    });
}
