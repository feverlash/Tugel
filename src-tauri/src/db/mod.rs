pub mod csv;
pub mod storage;

use crate::autostart;
use crate::models::{
    ActiveSession, AppSettings, DailySummary, DayBreakdown, Project, ProjectSummary,
    ReportSummary, TaskDto, TimeEntryDto,
};
use chrono::{Duration as ChronoDuration, Local, NaiveDate, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use uuid::Uuid;

pub use csv::{csv_template_bytes, export_entries_bytes, import_csv_content, ImportCsvResult};
pub use storage::{
    migrate_or_switch_db, resolve_data_dir, save_custom_data_dir, AppPathsState,
};

pub struct DbState(pub Mutex<Connection>);

// Blue-first palette (no pink default)
const PROJECT_PALETTE: &[&str] = &[
    "#3B82F6", "#0EA5E9", "#10B981", "#6366F1", "#F59E0B", "#06B6D4", "#8B5CF6",
];

pub fn open_and_init(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating db directory: {e}"))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("Failed opening SQLite db: {e}"))?;
    init_schema(&conn)?;
    Ok(conn)
}

pub fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            color TEXT NOT NULL DEFAULT '#3B82F6',
            is_archived INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            project_id TEXT,
            title TEXT NOT NULL,
            is_completed INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS time_entries (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            start_ts INTEGER NOT NULL,
            end_ts INTEGER,
            last_heartbeat_ts INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(is_completed);
        CREATE INDEX IF NOT EXISTS idx_time_entries_task ON time_entries(task_id);
        CREATE INDEX IF NOT EXISTS idx_time_entries_start ON time_entries(start_ts);
        ",
    )
    .map_err(|e| format!("Failed initialising SQLite schema: {e}"))?;

    // Safe migration for existing databases created before `is_archived` existed
    let mut col_stmt = conn
        .prepare("PRAGMA table_info(projects)")
        .map_err(|e| e.to_string())?;
    let cols: Vec<String> = col_stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();
    if !cols.iter().any(|c| c == "is_archived") {
        conn.execute(
            "ALTER TABLE projects ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0",
            [],
        )
        .map_err(|e| format!("Failed migrating projects.is_archived: {e}"))?;
    }

    Ok(())
}

pub fn local_day_bounds_for_date(date: NaiveDate) -> (i64, i64) {
    let start_naive = date.and_hms_opt(0, 0, 0).expect("valid midnight");
    let next_date = date.succ_opt().unwrap_or(date);
    let end_naive = next_date.and_hms_opt(0, 0, 0).expect("valid next midnight");

    let start_ts = Local
        .from_local_datetime(&start_naive)
        .earliest()
        .or_else(|| Local.from_local_datetime(&start_naive).latest())
        .map(|d| d.timestamp())
        .unwrap_or(0);

    let end_ts = Local
        .from_local_datetime(&end_naive)
        .earliest()
        .or_else(|| Local.from_local_datetime(&end_naive).latest())
        .map(|d| d.timestamp())
        .unwrap_or(start_ts + 86_400);

    (start_ts, end_ts)
}

/// Returns inclusive start and exclusive end UTC epoch seconds for the local calendar day.
pub fn local_day_bounds(now_ts: i64) -> (i64, i64) {
    let dt_local = Local
        .timestamp_opt(now_ts, 0)
        .single()
        .unwrap_or_else(Local::now);
    local_day_bounds_for_date(dt_local.date_naive())
}

pub fn clamped_overlap(start_ts: i64, end_ts: i64, range_start: i64, range_end: i64) -> i64 {
    let s = start_ts.max(range_start);
    let e = end_ts.min(range_end);
    (e - s).max(0)
}

pub fn parse_task_and_project_tag(raw: &str) -> (String, Option<String>) {
    let mut project_tag: Option<String> = None;
    let mut words = Vec::new();
    for token in raw.split_whitespace() {
        if project_tag.is_none() && token.starts_with('#') && token.len() > 1 {
            let candidate =
                token[1..].trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-');
            if !candidate.is_empty() {
                project_tag = Some(candidate.to_string());
                continue;
            }
        }
        words.push(token);
    }
    let cleaned = words.join(" ");
    if cleaned.is_empty() {
        (raw.trim().to_string(), project_tag)
    } else {
        (cleaned, project_tag)
    }
}

pub fn get_settings(conn: &Connection) -> Result<AppSettings, String> {
    let mut stmt = conn
        .prepare("SELECT key, value FROM app_settings")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;

    let mut settings = AppSettings {
        autostart: autostart::is_autostart_enabled(),
        ..AppSettings::default()
    };

    for row in rows {
        let (k, v) = row.map_err(|e| e.to_string())?;
        match k.as_str() {
            "theme" if matches!(v.as_str(), "system" | "light" | "dark") => settings.theme = v,
            "trigger_mode" if v == "hover" || v == "click" => settings.trigger_mode = v,
            "hover_dwell_ms" => {
                if let Ok(ms) = v.parse::<u64>() {
                    settings.hover_dwell_ms = ms.min(2000);
                }
            }
            "micro_delay_sec" => {
                if let Ok(sec) = v.parse::<i64>() {
                    settings.micro_delay_sec = if sec < 0 { -1 } else { sec.min(3600) };
                }
            }
            "position_anchor" if matches!(v.as_str(), "top" | "bottom" | "hide") => {
                settings.position_anchor = v;
            }
            "auto_hide_fullscreen" => {
                if let Ok(b) = v.parse::<bool>() {
                    settings.auto_hide_fullscreen = b;
                }
            }
            "autostart" => {
                if let Ok(b) = v.parse::<bool>() {
                    settings.autostart = b;
                }
            }
            "ignored_apps" => {
                if let Ok(list) = serde_json::from_str::<Vec<String>>(&v) {
                    settings.ignored_apps = list
                        .into_iter()
                        .map(|s| s.trim().to_lowercase())
                        .filter(|s| !s.is_empty())
                        .collect();
                } else {
                    settings.ignored_apps = v
                        .split(',')
                        .map(|s| s.trim().to_lowercase())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
            }
            "sleep_behavior" if matches!(v.as_str(), "ask" | "discard" | "keep") => {
                settings.sleep_behavior = v;
            }
            "hotkey" if !v.trim().is_empty() => settings.hotkey = v,
            "offset_x" => {
                if let Ok(x) = v.parse::<i32>() {
                    settings.offset_x = x;
                }
            }
            "offset_y" => {
                if let Ok(y) = v.parse::<i32>() {
                    settings.offset_y = y.max(0);
                }
            }
            "monitor_index" => {
                if let Ok(idx) = v.parse::<usize>() {
                    settings.monitor_index = idx;
                }
            }
            "auto_check_updates" => {
                if let Ok(b) = v.parse::<bool>() {
                    settings.auto_check_updates = b;
                }
            }
            _ => {}
        }
    }
    Ok(settings)
}

pub fn update_settings(
    conn: &mut Connection,
    updates: &HashMap<String, String>,
) -> Result<AppSettings, String> {
    if let Some(autostart_val) = updates.get("autostart") {
        if let Ok(enabled) = autostart_val.parse::<bool>() {
            autostart::sync_autostart(enabled)?;
        }
    }

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for (k, v) in updates {
        tx.execute(
            "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    get_settings(conn)
}

pub fn get_projects(conn: &Connection, include_archived: bool) -> Result<Vec<Project>, String> {
    let sql = if include_archived {
        "SELECT id, name, color, is_archived, created_at FROM projects ORDER BY is_archived ASC, name COLLATE NOCASE ASC"
    } else {
        "SELECT id, name, color, is_archived, created_at FROM projects WHERE is_archived = 0 ORDER BY name COLLATE NOCASE ASC"
    };
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                is_archived: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn create_project(
    conn: &Connection,
    name: &str,
    color: Option<&str>,
    now_ts: i64,
) -> Result<Project, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Project name cannot be empty".to_string());
    }

    if let Some(existing) = conn
        .query_row(
            "SELECT id, name, color, is_archived, created_at FROM projects WHERE LOWER(name) = LOWER(?1)",
            params![clean_name],
            |row| {
                Ok(Project {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    color: row.get(2)?,
                    is_archived: row.get::<_, i64>(3)? != 0,
                    created_at: row.get(4)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        return Ok(existing);
    }

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0))
        .unwrap_or(0);
    let chosen_color = color
        .filter(|c| !c.trim().is_empty())
        .map(|c| c.trim().to_string())
        .unwrap_or_else(|| PROJECT_PALETTE[(count as usize) % PROJECT_PALETTE.len()].to_string());

    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO projects (id, name, color, is_archived, created_at) VALUES (?1, ?2, ?3, 0, ?4)",
        params![id, clean_name, chosen_color, now_ts],
    )
    .map_err(|e| e.to_string())?;

    Ok(Project {
        id,
        name: clean_name.to_string(),
        color: chosen_color,
        is_archived: false,
        created_at: now_ts,
    })
}

pub fn update_project(
    conn: &Connection,
    project_id: &str,
    name: &str,
    color: &str,
) -> Result<Project, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Project name cannot be empty".to_string());
    }
    let clean_color = if color.trim().is_empty() {
        "#3B82F6"
    } else {
        color.trim()
    };

    conn.execute(
        "UPDATE projects SET name = ?1, color = ?2 WHERE id = ?3",
        params![clean_name, clean_color, project_id],
    )
    .map_err(|e| e.to_string())?;

    conn.query_row(
        "SELECT id, name, color, is_archived, created_at FROM projects WHERE id = ?1",
        params![project_id],
        |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                is_archived: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
            })
        },
    )
    .map_err(|e| format!("Project not found: {e}"))
}

pub fn archive_project(
    conn: &Connection,
    project_id: &str,
    is_archived: bool,
) -> Result<(), String> {
    conn.execute(
        "UPDATE projects SET is_archived = ?1 WHERE id = ?2",
        params![if is_archived { 1 } else { 0 }, project_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_project(conn: &Connection, project_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM projects WHERE id = ?1", params![project_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_task_today_seconds(conn: &Connection, task_id: &str, now_ts: i64) -> Result<i64, String> {
    let (day_start, day_end) = local_day_bounds(now_ts);
    let mut stmt = conn
        .prepare(
            "SELECT start_ts, end_ts FROM time_entries
             WHERE task_id = ?1 AND start_ts < ?2 AND COALESCE(end_ts, ?3) > ?4",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![task_id, day_end, now_ts, day_start], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Option<i64>>(1)?))
        })
        .map_err(|e| e.to_string())?;

    let mut total = 0_i64;
    for r in rows {
        let (s, e) = r.map_err(|err| err.to_string())?;
        total += clamped_overlap(s, e.unwrap_or(now_ts), day_start, day_end);
    }
    Ok(total)
}

pub fn get_tasks_with_durations(
    conn: &Connection,
    include_completed: bool,
    now_ts: i64,
) -> Result<Vec<TaskDto>, String> {
    let (day_start, day_end) = local_day_bounds(now_ts);

    // Compute today_seconds using indexed date-range filter
    let mut today_stmt = conn
        .prepare(
            "SELECT task_id, start_ts, end_ts FROM time_entries
             WHERE start_ts < ?1 AND COALESCE(end_ts, ?2) > ?3",
        )
        .map_err(|e| e.to_string())?;
    let mut today_by_task: HashMap<String, i64> = HashMap::new();
    let today_rows = today_stmt
        .query_map(params![day_end, now_ts, day_start], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, Option<i64>>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in today_rows {
        let (task_id, s, e) = row.map_err(|err| err.to_string())?;
        let secs = clamped_overlap(s, e.unwrap_or(now_ts), day_start, day_end);
        *today_by_task.entry(task_id).or_insert(0) += secs;
    }

    // Aggregate all-time durations directly inside SQLite only when requested (Manager view)
    let mut total_by_task: HashMap<String, i64> = HashMap::new();
    if include_completed {
        let mut total_stmt = conn
            .prepare(
                "SELECT task_id, SUM(MAX(0, COALESCE(end_ts, ?1) - start_ts))
                 FROM time_entries GROUP BY task_id",
            )
            .map_err(|e| e.to_string())?;
        let total_rows = total_stmt
            .query_map(params![now_ts], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in total_rows {
            let (tid, secs) = row.map_err(|err| err.to_string())?;
            total_by_task.insert(tid, secs);
        }
    }

    let sql = if include_completed {
        "SELECT t.id, t.project_id, p.name, p.color, t.title, t.is_completed, t.created_at
         FROM tasks t LEFT JOIN projects p ON t.project_id = p.id
         ORDER BY t.is_completed ASC, t.created_at DESC"
    } else {
        "SELECT t.id, t.project_id, p.name, p.color, t.title, t.is_completed, t.created_at
         FROM tasks t LEFT JOIN projects p ON t.project_id = p.id
         WHERE t.is_completed = 0
         ORDER BY t.created_at DESC"
    };

    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let today_seconds = *today_by_task.get(&id).unwrap_or(&0);
            let total_seconds = if include_completed {
                *total_by_task.get(&id).unwrap_or(&0)
            } else {
                today_seconds
            };
            Ok(TaskDto {
                id,
                project_id: row.get(1)?,
                project_name: row.get(2)?,
                project_color: row.get(3)?,
                title: row.get(4)?,
                is_completed: row.get::<_, i64>(5)? != 0,
                today_seconds,
                total_seconds,
                created_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut tasks = Vec::new();
    for r in rows {
        tasks.push(r.map_err(|e| e.to_string())?);
    }
    Ok(tasks)
}

pub fn create_task(
    conn: &Connection,
    raw_title: &str,
    explicit_project_id: Option<&str>,
    now_ts: i64,
) -> Result<TaskDto, String> {
    let trimmed = raw_title.trim();
    if trimmed.is_empty() {
        return Err("Task title cannot be empty".to_string());
    }

    let (title, tag) = if explicit_project_id.is_some() {
        (trimmed.to_string(), None)
    } else {
        parse_task_and_project_tag(trimmed)
    };

    let project = match (explicit_project_id, tag) {
        (Some(pid), _) if !pid.trim().is_empty() => conn
            .query_row(
                "SELECT id, name, color, is_archived, created_at FROM projects WHERE id = ?1",
                params![pid],
                |row| {
                    Ok(Project {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        color: row.get(2)?,
                        is_archived: row.get::<_, i64>(3)? != 0,
                        created_at: row.get(4)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?,
        (_, Some(tag_name)) => Some(create_project(conn, &tag_name, None, now_ts)?),
        _ => None,
    };

    let id = Uuid::new_v4().to_string();
    let project_id = project.as_ref().map(|p| p.id.clone());

    conn.execute(
        "INSERT INTO tasks (id, project_id, title, is_completed, created_at) VALUES (?1, ?2, ?3, 0, ?4)",
        params![id, project_id, title, now_ts],
    )
    .map_err(|e| e.to_string())?;

    Ok(TaskDto {
        id,
        project_id,
        project_name: project.as_ref().map(|p| p.name.clone()),
        project_color: project.map(|p| p.color),
        title,
        is_completed: false,
        today_seconds: 0,
        total_seconds: 0,
        created_at: now_ts,
    })
}

pub fn update_task(
    conn: &Connection,
    task_id: &str,
    title: &str,
    project_id: Option<&str>,
) -> Result<(), String> {
    let clean = title.trim();
    if clean.is_empty() {
        return Err("Task title cannot be empty".to_string());
    }
    let normalized_pid = project_id.filter(|p| !p.trim().is_empty());
    conn.execute(
        "UPDATE tasks SET title = ?1, project_id = ?2 WHERE id = ?3",
        params![clean, normalized_pid, task_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn toggle_task_complete(
    conn: &Connection,
    task_id: &str,
    is_completed: bool,
) -> Result<(), String> {
    conn.execute(
        "UPDATE tasks SET is_completed = ?1 WHERE id = ?2",
        params![if is_completed { 1 } else { 0 }, task_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_task(conn: &Connection, task_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM tasks WHERE id = ?1", params![task_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn bulk_update_tasks(
    conn: &mut Connection,
    task_ids: &[String],
    action: &str,
    project_id: Option<&str>,
) -> Result<(), String> {
    if task_ids.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let norm_pid = project_id.filter(|p| !p.trim().is_empty());
    for id in task_ids {
        match action {
            "complete" => {
                tx.execute(
                    "UPDATE tasks SET is_completed = 1 WHERE id = ?1",
                    params![id],
                )
                .map_err(|e| e.to_string())?;
            }
            "reopen" => {
                tx.execute(
                    "UPDATE tasks SET is_completed = 0 WHERE id = ?1",
                    params![id],
                )
                .map_err(|e| e.to_string())?;
            }
            "set_project" => {
                tx.execute(
                    "UPDATE tasks SET project_id = ?1 WHERE id = ?2",
                    params![norm_pid, id],
                )
                .map_err(|e| e.to_string())?;
            }
            "delete" => {
                tx.execute("DELETE FROM tasks WHERE id = ?1", params![id])
                    .map_err(|e| e.to_string())?;
            }
            _ => return Err(format!("Unknown bulk task action: {action}")),
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

pub fn get_open_session(conn: &Connection) -> Result<Option<ActiveSession>, String> {
    conn.query_row(
        "SELECT te.id, te.task_id, t.title, p.name, p.color, te.start_ts, te.last_heartbeat_ts
         FROM time_entries te
         JOIN tasks t ON te.task_id = t.id
         LEFT JOIN projects p ON t.project_id = p.id
         WHERE te.end_ts IS NULL
         ORDER BY te.start_ts DESC
         LIMIT 1",
        [],
        |row| {
            Ok(ActiveSession {
                entry_id: row.get(0)?,
                task_id: row.get(1)?,
                task_title: row.get(2)?,
                project_name: row.get(3)?,
                project_color: row.get(4)?,
                start_ts: row.get(5)?,
                last_heartbeat_ts: row.get(6)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn start_timer(
    conn: &mut Connection,
    task_id: &str,
    now_ts: i64,
) -> Result<ActiveSession, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE time_entries SET end_ts = MAX(start_ts, ?1) WHERE end_ts IS NULL",
        params![now_ts],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE tasks SET is_completed = 0 WHERE id = ?1",
        params![task_id],
    )
    .map_err(|e| e.to_string())?;

    let entry_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO time_entries (id, task_id, start_ts, end_ts, last_heartbeat_ts, created_at)
         VALUES (?1, ?2, ?3, NULL, ?3, ?3)",
        params![entry_id, task_id, now_ts],
    )
    .map_err(|e| e.to_string())?;

    let session = tx
        .query_row(
            "SELECT te.id, te.task_id, t.title, p.name, p.color, te.start_ts, te.last_heartbeat_ts
             FROM time_entries te
             JOIN tasks t ON te.task_id = t.id
             LEFT JOIN projects p ON t.project_id = p.id
             WHERE te.id = ?1",
            params![entry_id],
            |row| {
                Ok(ActiveSession {
                    entry_id: row.get(0)?,
                    task_id: row.get(1)?,
                    task_title: row.get(2)?,
                    project_name: row.get(3)?,
                    project_color: row.get(4)?,
                    start_ts: row.get(5)?,
                    last_heartbeat_ts: row.get(6)?,
                })
            },
        )
        .map_err(|e| format!("Failed starting timer for task: {e}"))?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(session)
}

pub fn stop_timer(conn: &Connection, now_ts: i64) -> Result<Option<String>, String> {
    let open_id: Option<String> = conn
        .query_row(
            "SELECT id FROM time_entries WHERE end_ts IS NULL ORDER BY start_ts DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(ref id) = open_id {
        conn.execute(
            "UPDATE time_entries SET end_ts = MAX(start_ts, ?1), last_heartbeat_ts = MAX(start_ts, ?1) WHERE end_ts IS NULL",
            params![now_ts],
        )
        .map_err(|e| e.to_string())?;
        Ok(Some(id.clone()))
    } else {
        Ok(None)
    }
}

pub fn update_heartbeat(conn: &Connection, entry_id: &str, now_ts: i64) -> Result<(), String> {
    conn.execute(
        "UPDATE time_entries SET last_heartbeat_ts = ?1 WHERE id = ?2 AND end_ts IS NULL",
        params![now_ts, entry_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn resolve_sleep_gap(
    conn: &Connection,
    entry_id: &str,
    action: &str,
    now_ts: i64,
) -> Result<Option<ActiveSession>, String> {
    if action == "discard" {
        conn.execute(
            "UPDATE time_entries
             SET end_ts = MAX(start_ts, last_heartbeat_ts)
             WHERE id = ?1 AND end_ts IS NULL",
            params![entry_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(None)
    } else {
        conn.execute(
            "UPDATE time_entries SET last_heartbeat_ts = ?1 WHERE id = ?2 AND end_ts IS NULL",
            params![now_ts, entry_id],
        )
        .map_err(|e| e.to_string())?;
        get_open_session(conn)
    }
}

pub fn get_entries_range(
    conn: &Connection,
    range_start: i64,
    range_end: i64,
    project_id_filter: Option<&str>,
    now_ts: i64,
) -> Result<Vec<TimeEntryDto>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT te.id, te.task_id, t.title, t.project_id, p.name, p.color, te.start_ts, te.end_ts, te.last_heartbeat_ts
             FROM time_entries te
             JOIN tasks t ON te.task_id = t.id
             LEFT JOIN projects p ON t.project_id = p.id
             WHERE te.start_ts < ?1 AND COALESCE(te.end_ts, ?2) > ?3
             ORDER BY te.start_ts DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![range_end, now_ts, range_start], |row| {
            let start_ts: i64 = row.get(6)?;
            let end_ts: Option<i64> = row.get(7)?;
            let dur = clamped_overlap(start_ts, end_ts.unwrap_or(now_ts), range_start, range_end);
            Ok(TimeEntryDto {
                id: row.get(0)?,
                task_id: row.get(1)?,
                task_title: row.get(2)?,
                project_id: row.get(3)?,
                project_name: row.get(4)?,
                project_color: row.get(5)?,
                start_ts,
                end_ts,
                last_heartbeat_ts: row.get(8)?,
                duration_seconds: dur,
            })
        })
        .map_err(|e| e.to_string())?;

    let filter = project_id_filter.filter(|f| !f.trim().is_empty());
    let mut out = Vec::new();
    for r in rows {
        let dto = r.map_err(|e| e.to_string())?;
        if let Some(fid) = filter {
            if fid == "__none__" {
                if dto.project_id.is_some() {
                    continue;
                }
            } else if dto.project_id.as_deref() != Some(fid) {
                continue;
            }
        }
        out.push(dto);
    }
    Ok(out)
}

pub fn get_today_entries(conn: &Connection, now_ts: i64) -> Result<Vec<TimeEntryDto>, String> {
    let (day_start, day_end) = local_day_bounds(now_ts);
    get_entries_range(conn, day_start, day_end, None, now_ts)
}

pub fn create_manual_entry(
    conn: &Connection,
    task_id: &str,
    start_ts: i64,
    end_ts: i64,
    now_ts: i64,
) -> Result<(), String> {
    if start_ts < 0 || end_ts < start_ts {
        return Err("Invalid start or end time".to_string());
    }
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO time_entries (id, task_id, start_ts, end_ts, last_heartbeat_ts, created_at)
         VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
        params![id, task_id, start_ts, end_ts, now_ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_time_entry(
    conn: &Connection,
    entry_id: &str,
    start_ts: i64,
    end_ts: Option<i64>,
) -> Result<(), String> {
    if start_ts < 0 {
        return Err("Invalid start timestamp".to_string());
    }
    if let Some(e) = end_ts {
        if e < start_ts {
            return Err("End time cannot be earlier than start time".to_string());
        }
    }
    conn.execute(
        "UPDATE time_entries SET start_ts = ?1, end_ts = ?2 WHERE id = ?3",
        params![start_ts, end_ts, entry_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_time_entry(conn: &Connection, entry_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM time_entries WHERE id = ?1", params![entry_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn bulk_update_entries(
    conn: &mut Connection,
    entry_ids: &[String],
    action: &str,
    task_id: Option<&str>,
) -> Result<(), String> {
    if entry_ids.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for id in entry_ids {
        match action {
            "delete" => {
                tx.execute("DELETE FROM time_entries WHERE id = ?1", params![id])
                    .map_err(|e| e.to_string())?;
            }
            "set_task" => {
                let tid = task_id.ok_or_else(|| "Task ID is required".to_string())?;
                tx.execute(
                    "UPDATE time_entries SET task_id = ?1 WHERE id = ?2",
                    params![tid, id],
                )
                .map_err(|e| e.to_string())?;
            }
            _ => return Err(format!("Unknown bulk entry action: {action}")),
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

fn summarize_entries_slice(
    entries: &[TimeEntryDto],
    range_start: i64,
    range_end: i64,
    now_ts: i64,
) -> DailySummary {
    let mut total_seconds = 0_i64;
    let mut grouped: HashMap<Option<String>, ProjectSummary> = HashMap::new();

    for e in entries {
        let secs = clamped_overlap(e.start_ts, e.end_ts.unwrap_or(now_ts), range_start, range_end);
        if secs <= 0 {
            continue;
        }
        total_seconds += secs;
        let bucket = grouped
            .entry(e.project_id.clone())
            .or_insert_with(|| ProjectSummary {
                project_id: e.project_id.clone(),
                project_name: e
                    .project_name
                    .clone()
                    .unwrap_or_else(|| "No Project".to_string()),
                project_color: e
                    .project_color
                    .clone()
                    .unwrap_or_else(|| "#64748B".to_string()),
                total_seconds: 0,
            });
        bucket.total_seconds += secs;
    }

    let mut by_project: Vec<ProjectSummary> = grouped.into_values().collect();
    by_project.sort_by(|a, b| b.total_seconds.cmp(&a.total_seconds));

    DailySummary {
        total_seconds,
        by_project,
    }
}

pub(crate) fn summarize_range(
    conn: &Connection,
    range_start: i64,
    range_end: i64,
    now_ts: i64,
) -> Result<DailySummary, String> {
    let entries = get_entries_range(conn, range_start, range_end, None, now_ts)?;
    Ok(summarize_entries_slice(&entries, range_start, range_end, now_ts))
}

pub fn get_daily_summary(conn: &Connection, now_ts: i64) -> Result<DailySummary, String> {
    let (day_start, day_end) = local_day_bounds(now_ts);
    summarize_range(conn, day_start, day_end, now_ts)
}

pub fn get_report_summary(
    conn: &Connection,
    range_start: i64,
    range_end: i64,
    now_ts: i64,
) -> Result<ReportSummary, String> {
    // Single SQL query for the entire date window, then bucket per local day in memory
    let entries = get_entries_range(conn, range_start, range_end, None, now_ts)?;
    let summary = summarize_entries_slice(&entries, range_start, range_end, now_ts);

    let start_date = Local
        .timestamp_opt(range_start, 0)
        .single()
        .unwrap_or_else(Local::now)
        .date_naive();
    let end_inclusive_ts = (range_end - 1).max(range_start);
    let end_date = Local
        .timestamp_opt(end_inclusive_ts, 0)
        .single()
        .unwrap_or_else(Local::now)
        .date_naive();

    let mut by_day = Vec::new();
    let mut cursor = start_date;
    let mut guard = 0;
    while cursor <= end_date && guard < 62 {
        let (ds, de) = local_day_bounds_for_date(cursor);
        let day_sum = summarize_entries_slice(
            &entries,
            ds.max(range_start),
            de.min(range_end),
            now_ts,
        );
        by_day.push(DayBreakdown {
            date_label: cursor.format("%a %d/%m").to_string(),
            total_seconds: day_sum.total_seconds,
            by_project: day_sum.by_project,
        });
        cursor += ChronoDuration::days(1);
        guard += 1;
    }

    Ok(ReportSummary {
        start_ts: range_start,
        end_ts: range_end,
        total_seconds: summary.total_seconds,
        by_project: summary.by_project,
        by_day,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().expect("open memory db");
        init_schema(&conn).expect("init schema");
        conn
    }

    #[test]
    fn parses_inline_project_tag() {
        assert_eq!(
            parse_task_and_project_tag("#Backend Fix login auth"),
            ("Fix login auth".to_string(), Some("Backend".to_string()))
        );
        assert_eq!(
            parse_task_and_project_tag("Design landing #UI"),
            ("Design landing".to_string(), Some("UI".to_string()))
        );
        assert_eq!(
            parse_task_and_project_tag("Plain task"),
            ("Plain task".to_string(), None)
        );
    }

    #[test]
    fn start_timer_auto_switches_and_clamps_midnight() {
        let mut conn = setup_mem_db();
        let now = 1_700_050_000;
        let t1 = create_task(&conn, "#Coding Build API", None, now).unwrap();
        let t2 = create_task(&conn, "#Design Mockup", None, now).unwrap();

        let s1 = start_timer(&mut conn, &t1.id, now).unwrap();
        assert_eq!(s1.task_id, t1.id);

        let s2 = start_timer(&mut conn, &t2.id, now + 120).unwrap();
        assert_eq!(s2.task_id, t2.id);

        stop_timer(&conn, now + 300).unwrap();

        let entries = get_today_entries(&conn, now + 300).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(clamped_overlap(100, 300, 150, 250), 100);
        assert_eq!(get_task_today_seconds(&conn, &t1.id, now + 300).unwrap(), 120);
        assert_eq!(get_task_today_seconds(&conn, &t2.id, now + 300).unwrap(), 180);
    }

    #[test]
    fn project_archive_and_bulk_operations_work() {
        let mut conn = setup_mem_db();
        let now = 1_700_050_000;
        let p1 = create_project(&conn, "Client A", Some("#3B82F6"), now).unwrap();
        archive_project(&conn, &p1.id, true).unwrap();

        assert_eq!(get_projects(&conn, false).unwrap().len(), 0);
        assert_eq!(get_projects(&conn, true).unwrap().len(), 1);

        let t1 = create_task(&conn, "Task 1", None, now).unwrap();
        let t2 = create_task(&conn, "Task 2", None, now).unwrap();
        bulk_update_tasks(
            &mut conn,
            &[t1.id.clone(), t2.id.clone()],
            "set_project",
            Some(&p1.id),
        )
        .unwrap();
        bulk_update_tasks(&mut conn, &[t1.id.clone()], "complete", None).unwrap();

        let active = get_tasks_with_durations(&conn, false, now).unwrap();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].project_id, Some(p1.id));

        create_manual_entry(&conn, &t2.id, now, now + 300, now + 300).unwrap();
        let entries = get_entries_range(&conn, now - 10, now + 400, None, now + 400).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].duration_seconds, 300);

        bulk_update_entries(&mut conn, &[entries[0].id.clone()], "delete", None).unwrap();
        assert_eq!(
            get_entries_range(&conn, now - 10, now + 400, None, now + 400)
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn settings_theme_and_multiday_report_work() {
        let mut conn = setup_mem_db();
        let mut updates = HashMap::new();
        updates.insert("theme".to_string(), "light".to_string());
        updates.insert("trigger_mode".to_string(), "click".to_string());
        updates.insert("position_anchor".to_string(), "hide".to_string());
        updates.insert("micro_delay_sec".to_string(), "-1".to_string());
        updates.insert("auto_check_updates".to_string(), "false".to_string());
        updates.insert(
            "ignored_apps".to_string(),
            "[\"vlc.exe\",\"valorant.exe\"]".to_string(),
        );
        let saved = update_settings(&mut conn, &updates).unwrap();
        assert_eq!(saved.theme, "light");
        assert_eq!(saved.trigger_mode, "click");
        assert_eq!(saved.position_anchor, "hide");
        assert_eq!(saved.micro_delay_sec, -1);
        assert!(!saved.auto_check_updates);
        assert_eq!(saved.ignored_apps, vec!["vlc.exe", "valorant.exe"]);

        let now = 1_700_050_000;
        let t = create_task(&conn, "#Core Multi-day", None, now).unwrap();
        create_manual_entry(&conn, &t.id, now - 86_400, now - 85_000, now).unwrap();
        create_manual_entry(&conn, &t.id, now - 500, now, now).unwrap();

        let report = get_report_summary(&conn, now - 90_000, now + 100, now).unwrap();
        assert_eq!(report.total_seconds, 1900);
        assert!(report.by_day.len() >= 2);
    }

    #[test]
    fn sleep_gap_discard_and_keep() {
        let mut conn = setup_mem_db();
        let now = 1_700_050_000;
        let t = create_task(&conn, "Focus task", None, now).unwrap();
        let s = start_timer(&mut conn, &t.id, now).unwrap();
        update_heartbeat(&conn, &s.entry_id, now + 60).unwrap();

        let kept = resolve_sleep_gap(&conn, &s.entry_id, "keep", now + 600).unwrap();
        assert!(kept.is_some());
        assert_eq!(kept.unwrap().last_heartbeat_ts, now + 600);

        update_heartbeat(&conn, &s.entry_id, now + 700).unwrap();
        let discarded = resolve_sleep_gap(&conn, &s.entry_id, "discard", now + 2000).unwrap();
        assert!(discarded.is_none());

        let entries = get_today_entries(&conn, now + 2000).unwrap();
        assert_eq!(entries[0].end_ts, Some(now + 700));
    }
}
