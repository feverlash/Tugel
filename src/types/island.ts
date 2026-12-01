export interface Project {
  id: string;
  name: string;
  color: string;
  is_archived: boolean;
  created_at: number;
}

export interface TaskDto {
  id: string;
  project_id: string | null;
  project_name: string | null;
  project_color: string | null;
  title: string;
  is_completed: boolean;
  today_seconds: number;
  total_seconds: number;
  created_at: number;
}

export interface TimeEntryDto {
  id: string;
  task_id: string;
  task_title: string;
  project_id: string | null;
  project_name: string | null;
  project_color: string | null;
  start_ts: number;
  end_ts: number | null;
  last_heartbeat_ts: number;
  duration_seconds: number;
}

export interface ActiveSession {
  entry_id: string;
  task_id: string;
  task_title: string;
  project_name: string | null;
  project_color: string | null;
  start_ts: number;
  last_heartbeat_ts: number;
}

export interface SleepGapPayload {
  entry_id: string;
  task_title: string;
  gap_seconds: number;
  last_heartbeat_ts: number;
  is_crash_recovery: boolean;
}

export interface ProjectSummary {
  project_id: string | null;
  project_name: string;
  project_color: string;
  total_seconds: number;
}

export interface DailySummary {
  total_seconds: number;
  by_project: ProjectSummary[];
}

export interface DayBreakdown {
  date_label: string;
  total_seconds: number;
  by_project: ProjectSummary[];
}

export interface ReportSummary {
  start_ts: number;
  end_ts: number;
  total_seconds: number;
  by_project: ProjectSummary[];
  by_day: DayBreakdown[];
}

export type ThemeMode = "system" | "light" | "dark";

export interface AppSettings {
  trigger_mode: "hover" | "click";
  hover_dwell_ms: number;
  micro_delay_sec: number;
  position_anchor: "top" | "bottom" | "hide";
  auto_hide_fullscreen: boolean;
  autostart: boolean;
  ignored_apps: string[];
  sleep_behavior: "ask" | "discard" | "keep";
  hotkey: string;
  offset_x: number;
  offset_y: number;
  monitor_index: number;
  data_dir: string;
  theme: ThemeMode;
  auto_check_updates: boolean;
}

export interface InitialData {
  tasks: TaskDto[];
  projects: Project[];
  active_session: ActiveSession | null;
  recovery_gap: SleepGapPayload | null;
  daily_summary: DailySummary;
  settings: AppSettings;
}

export interface TickPayload {
  entry_id: string;
  elapsed_seconds: number;
  active_task_today_seconds: number;
  today_total_seconds: number;
}

export type IslandTab = "tasks" | "logs";
export type ManagerTab = "bulk" | "projects" | "reports" | "settings";
