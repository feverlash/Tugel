use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub color: String,
    pub is_archived: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskDto {
    pub id: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub project_color: Option<String>,
    pub title: String,
    pub is_completed: bool,
    pub today_seconds: i64,
    pub total_seconds: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimeEntryDto {
    pub id: String,
    pub task_id: String,
    pub task_title: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub project_color: Option<String>,
    pub start_ts: i64,
    pub end_ts: Option<i64>,
    pub last_heartbeat_ts: i64,
    pub duration_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveSession {
    pub entry_id: String,
    pub task_id: String,
    pub task_title: String,
    pub project_name: Option<String>,
    pub project_color: Option<String>,
    pub start_ts: i64,
    pub last_heartbeat_ts: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SleepGapPayload {
    pub entry_id: String,
    pub task_title: String,
    pub gap_seconds: i64,
    pub last_heartbeat_ts: i64,
    pub is_crash_recovery: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSummary {
    pub project_id: Option<String>,
    pub project_name: String,
    pub project_color: String,
    pub total_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailySummary {
    pub total_seconds: i64,
    pub by_project: Vec<ProjectSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DayBreakdown {
    pub date_label: String,
    pub total_seconds: i64,
    pub by_project: Vec<ProjectSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportSummary {
    pub start_ts: i64,
    pub end_ts: i64,
    pub total_seconds: i64,
    pub by_project: Vec<ProjectSummary>,
    pub by_day: Vec<DayBreakdown>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme: String,
    pub trigger_mode: String,
    pub hover_dwell_ms: u64,
    pub micro_delay_sec: i64,
    pub position_anchor: String,
    pub auto_hide_fullscreen: bool,
    pub autostart: bool,
    pub ignored_apps: Vec<String>,
    pub sleep_behavior: String,
    pub hotkey: String,
    pub offset_x: i32,
    pub offset_y: i32,
    pub monitor_index: usize,
    pub data_dir: String,
    pub auto_check_updates: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            trigger_mode: "hover".to_string(),
            hover_dwell_ms: 150,
            micro_delay_sec: 4,
            position_anchor: "top".to_string(),
            auto_hide_fullscreen: true,
            autostart: false,
            ignored_apps: Vec::new(),
            sleep_behavior: "ask".to_string(),
            hotkey: "Ctrl+Shift+Space".to_string(),
            offset_x: 0,
            offset_y: 4,
            monitor_index: 0,
            data_dir: String::new(),
            auto_check_updates: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InitialData {
    pub tasks: Vec<TaskDto>,
    pub projects: Vec<Project>,
    pub active_session: Option<ActiveSession>,
    pub recovery_gap: Option<SleepGapPayload>,
    pub daily_summary: DailySummary,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize)]
pub struct TickPayload {
    pub entry_id: String,
    pub elapsed_seconds: i64,
    pub active_task_today_seconds: i64,
    pub today_total_seconds: i64,
}
