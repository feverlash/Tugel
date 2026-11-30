use super::{
    create_manual_entry, create_project, create_task, get_entries_range, summarize_range,
};
use chrono::{DateTime, Local, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};

fn escape_csv_cell(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn format_local_iso(ts: i64) -> String {
    DateTime::from_timestamp(ts, 0)
        .map(|dt| dt.with_timezone(&Local).to_rfc3339())
        .unwrap_or_else(|| ts.to_string())
}

pub fn export_entries_bytes(
    conn: &Connection,
    format: &str,
    range_start: i64,
    range_end: i64,
    now_ts: i64,
) -> Result<Vec<u8>, String> {
    let entries = get_entries_range(conn, range_start, range_end, None, now_ts)?;

    if format.eq_ignore_ascii_case("pdf") {
        let summary = summarize_range(conn, range_start, range_end, now_ts)?;
        let start_str = DateTime::from_timestamp(range_start, 0)
            .map(|d| d.with_timezone(&Local).format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| "Start".to_string());
        let end_str = DateTime::from_timestamp((range_end - 1).max(range_start), 0)
            .map(|d| d.with_timezone(&Local).format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| "End".to_string());
        let period = format!("{start_str} to {end_str}");
        Ok(crate::pdf::build_report_pdf(
            &period,
            summary.total_seconds,
            &summary.by_project,
            &entries,
        ))
    } else if format.eq_ignore_ascii_case("json") {
        let json_rows: Vec<serde_json::Value> = entries
            .into_iter()
            .map(|e| {
                serde_json::json!({
                    "id": e.id,
                    "task_title": e.task_title,
                    "project_name": e.project_name,
                    "start_iso": format_local_iso(e.start_ts),
                    "end_iso": e.end_ts.map(format_local_iso),
                    "duration_seconds": e.duration_seconds,
                })
            })
            .collect();
        serde_json::to_vec_pretty(&json_rows).map_err(|e| e.to_string())
    } else {
        let mut out = String::from("id,task_title,project_name,start_iso,end_iso,duration_seconds\n");
        for e in entries.into_iter().rev() {
            let end_str = e.end_ts.map(format_local_iso).unwrap_or_default();
            out.push_str(&format!(
                "{},{},{},{},{},{}\n",
                escape_csv_cell(&e.id),
                escape_csv_cell(&e.task_title),
                escape_csv_cell(e.project_name.as_deref().unwrap_or("")),
                escape_csv_cell(&format_local_iso(e.start_ts)),
                escape_csv_cell(&end_str),
                e.duration_seconds
            ));
        }
        Ok(out.into_bytes())
    }
}

pub fn csv_template_bytes() -> Vec<u8> {
    let template = "task_title,project_name,start_iso,end_iso\nImplement login flow,Backend,2026-11-26T09:00:00+07:00,2026-11-26T10:30:00+07:00\n";
    template.as_bytes().to_vec()
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut cur = String::new();
    let mut chars = line.chars().peekable();
    let mut in_quotes = false;

    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cur.push(c);
            }
        } else if c == '"' {
            in_quotes = true;
        } else if c == ',' {
            fields.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(c);
        }
    }
    fields.push(cur.trim().to_string());
    fields
}

fn parse_flexible_timestamp(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.timestamp());
    }
    for fmt in ["%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M"] {
        if let Ok(naive) = chrono::NaiveDateTime::parse_from_str(trimmed, fmt) {
            if let Some(local_dt) = Local
                .from_local_datetime(&naive)
                .earliest()
                .or_else(|| Local.from_local_datetime(&naive).latest())
            {
                return Some(local_dt.timestamp());
            }
        }
    }
    None
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ImportCsvResult {
    pub tasks_created: usize,
    pub entries_created: usize,
    pub rows_skipped: usize,
}

pub fn import_csv_content(
    conn: &mut Connection,
    csv_text: &str,
    now_ts: i64,
) -> Result<ImportCsvResult, String> {
    let mut lines = csv_text.lines().filter(|l| !l.trim().is_empty());
    let Some(header_line) = lines.next() else {
        return Err("CSV file is empty".to_string());
    };
    let headers: Vec<String> = parse_csv_line(header_line)
        .into_iter()
        .map(|h| h.trim().trim_start_matches('\u{feff}').to_lowercase())
        .collect();

    let idx_task = headers
        .iter()
        .position(|h| h == "task_title" || h == "task" || h == "title")
        .ok_or_else(|| "CSV missing required 'task_title' column".to_string())?;
    let idx_proj = headers
        .iter()
        .position(|h| h == "project_name" || h == "project");
    let idx_start = headers
        .iter()
        .position(|h| h == "start_iso" || h == "start" || h == "start_time");
    let idx_end = headers
        .iter()
        .position(|h| h == "end_iso" || h == "end" || h == "end_time");

    let mut tasks_created = 0_usize;
    let mut entries_created = 0_usize;
    let mut rows_skipped = 0_usize;

    for line in lines {
        let cols = parse_csv_line(line);
        let task_title = cols.get(idx_task).map(|s| s.trim()).unwrap_or("");
        if task_title.is_empty() {
            rows_skipped += 1;
            continue;
        }

        let proj_name = idx_proj
            .and_then(|i| cols.get(i))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty());

        let project_id = match proj_name {
            Some(name) => Some(create_project(conn, name, None, now_ts)?.id),
            None => None,
        };

        let existing_task_id: Option<String> = conn
            .query_row(
                "SELECT id FROM tasks WHERE LOWER(title) = LOWER(?1) AND COALESCE(project_id, '') = COALESCE(?2, '') LIMIT 1",
                params![task_title, project_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let task_id = match existing_task_id {
            Some(id) => id,
            None => {
                let created = create_task(conn, task_title, project_id.as_deref(), now_ts)?;
                tasks_created += 1;
                created.id
            }
        };

        let start_opt = idx_start
            .and_then(|i| cols.get(i))
            .and_then(|s| parse_flexible_timestamp(s));
        let end_opt = idx_end
            .and_then(|i| cols.get(i))
            .and_then(|s| parse_flexible_timestamp(s));

        if let Some(s_ts) = start_opt {
            let e_ts = end_opt.unwrap_or(s_ts + 1800).max(s_ts);
            create_manual_entry(conn, &task_id, s_ts, e_ts, now_ts)?;
            entries_created += 1;
        }
    }

    Ok(ImportCsvResult {
        tasks_created,
        entries_created,
        rows_skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{get_projects, init_schema, start_timer, stop_timer};

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().expect("open memory db");
        init_schema(&conn).expect("init schema");
        conn
    }

    #[test]
    fn csv_and_pdf_exports_work() {
        let mut conn = setup_mem_db();
        let now = 1_700_050_000;
        let t = create_task(&conn, "Write \"quotes\", fast", None, now).unwrap();
        start_timer(&mut conn, &t.id, now).unwrap();
        stop_timer(&conn, now + 45).unwrap();

        let csv_bytes = export_entries_bytes(&conn, "csv", now - 10, now + 100, now + 100).unwrap();
        let csv = String::from_utf8(csv_bytes).unwrap();
        assert!(csv.contains("\"Write \"\"quotes\"\", fast\""));
        assert!(csv.contains(",45\n"));

        let pdf_bytes = export_entries_bytes(&conn, "pdf", now - 10, now + 100, now + 100).unwrap();
        assert!(pdf_bytes.starts_with(b"%PDF-1.4\n"));
        assert!(pdf_bytes.ends_with(b"%%EOF\n"));
    }

    #[test]
    fn imports_csv_template_and_custom_rows() {
        let mut conn = setup_mem_db();
        let now = 1_700_050_000;
        let tpl = String::from_utf8(csv_template_bytes()).unwrap();
        let res = import_csv_content(&mut conn, &tpl, now).unwrap();
        assert_eq!(res.tasks_created, 1);
        assert_eq!(res.entries_created, 1);
        assert_eq!(res.rows_skipped, 0);

        let extra = "task_title,project_name,start_iso,end_iso\n\"Review, code\",Backend,2026-11-26 11:00,2026-11-26 12:00\n";
        let res2 = import_csv_content(&mut conn, extra, now).unwrap();
        assert_eq!(res2.tasks_created, 1);
        assert_eq!(res2.entries_created, 1);
        assert_eq!(get_projects(&conn, true).unwrap().len(), 1);
    }
}
