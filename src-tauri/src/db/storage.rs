use super::open_and_init;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct AppPathsState {
    pub default_dir: PathBuf,
    pub active_dir: Mutex<PathBuf>,
}

const STORAGE_CONFIG_FILE: &str = "storage-config.json";

#[derive(serde::Serialize, serde::Deserialize)]
struct StorageConfig {
    data_dir: Option<String>,
}

pub fn resolve_data_dir(default_dir: &Path) -> PathBuf {
    let cfg_path = default_dir.join(STORAGE_CONFIG_FILE);
    if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
        if let Ok(cfg) = serde_json::from_str::<StorageConfig>(&raw) {
            if let Some(dir) = cfg.data_dir.filter(|s| !s.trim().is_empty()) {
                return PathBuf::from(dir);
            }
        }
    }
    default_dir.to_path_buf()
}

pub fn save_custom_data_dir(default_dir: &Path, custom_dir: Option<&Path>) -> Result<(), String> {
    std::fs::create_dir_all(default_dir)
        .map_err(|e| format!("Failed creating config dir: {e}"))?;
    let cfg_path = default_dir.join(STORAGE_CONFIG_FILE);
    let cfg = StorageConfig {
        data_dir: custom_dir.map(|p| p.to_string_lossy().to_string()),
    };
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    std::fs::write(cfg_path, json).map_err(|e| format!("Failed writing storage config: {e}"))
}

pub fn migrate_or_switch_db(
    conn_guard: &mut Connection,
    old_dir: &Path,
    new_dir: &Path,
) -> Result<(), String> {
    let old_db = old_dir.join("tracker.db");
    let new_db = new_dir.join("tracker.db");
    if old_db == new_db {
        return Ok(());
    }

    std::fs::create_dir_all(new_dir)
        .map_err(|e| format!("Failed creating target storage directory: {e}"))?;

    // Flush WAL into main db file before closing connection and copying
    let _ = conn_guard.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

    let dummy = Connection::open_in_memory().map_err(|e| e.to_string())?;
    let old_conn = std::mem::replace(conn_guard, dummy);
    drop(old_conn);

    if !new_db.exists() && old_db.exists() {
        std::fs::copy(&old_db, &new_db)
            .map_err(|e| format!("Failed copying tracker.db to new folder: {e}"))?;
    }

    let next_conn = open_and_init(&new_db)?;
    *conn_guard = next_conn;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_task, get_tasks_with_durations};
    use uuid::Uuid;

    #[test]
    fn switches_and_copies_storage_directory() {
        let base = std::env::temp_dir().join(format!("tugel_dir_test_{}", Uuid::new_v4()));
        let dir1 = base.join("dir1");
        let dir2 = base.join("dir2");
        let mut conn = open_and_init(&dir1.join("tracker.db")).unwrap();

        let now = 1_700_050_000;
        create_task(&conn, "Persist across move", None, now).unwrap();

        save_custom_data_dir(&dir1, Some(&dir2)).unwrap();
        assert_eq!(resolve_data_dir(&dir1), dir2);

        migrate_or_switch_db(&mut conn, &dir1, &dir2).unwrap();
        assert!(dir2.join("tracker.db").exists());
        let tasks = get_tasks_with_durations(&conn, false, now).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "Persist across move");

        drop(conn);
        let _ = std::fs::remove_dir_all(&base);
    }
}
