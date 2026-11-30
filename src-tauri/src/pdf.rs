use crate::models::{ProjectSummary, TimeEntryDto};
use chrono::{DateTime, Local};

fn escape_pdf_str(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let ascii = if ch.is_ascii() && !ch.is_ascii_control() {
            ch
        } else {
            '?'
        };
        match ascii {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            _ => out.push(ascii),
        }
    }
    out
}

fn truncate_str(input: &str, max_chars: usize) -> String {
    let chars: Vec<char> = input.chars().collect();
    if chars.len() <= max_chars {
        input.to_string()
    } else if max_chars > 3 {
        let mut s: String = chars[..max_chars - 3].iter().collect();
        s.push_str("...");
        s
    } else {
        chars[..max_chars].iter().collect()
    }
}

fn format_hms(secs: i64) -> String {
    let s = secs.max(0);
    let h = s / 3600;
    let m = (s % 3600) / 60;
    let sec = s % 60;
    format!("{:02}:{:02}:{:02}", h, m, sec)
}

fn format_date_local(ts: i64) -> String {
    DateTime::from_timestamp(ts, 0)
        .map(|d| d.with_timezone(&Local).format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| "-".to_string())
}

fn format_hm_local(ts: i64) -> String {
    DateTime::from_timestamp(ts, 0)
        .map(|d| d.with_timezone(&Local).format("%H:%M").to_string())
        .unwrap_or_else(|| "--:--".to_string())
}

fn draw_text(stream: &mut String, font: &str, size: u32, x: i32, y: i32, text: &str) {
    stream.push_str(&format!(
        "BT /{} {} Tf {} {} Td ({}) Tj ET\n",
        font,
        size,
        x,
        y,
        escape_pdf_str(text)
    ));
}

pub fn build_report_pdf(
    period_label: &str,
    total_seconds: i64,
    by_project: &[ProjectSummary],
    entries: &[TimeEntryDto],
) -> Vec<u8> {
    let mut pages_streams: Vec<String> = Vec::new();
    let mut current = String::new();

    // Header banner
    current.push_str("0.231 0.510 0.965 rg\n40 770 515 36 re f\n0 0 0 rg\n");
    current.push_str("1 1 1 rg\n");
    draw_text(&mut current, "F2", 14, 52, 784, "Tugel - Time Report");
    current.push_str("0 0 0 rg\n");
    let mut y = 746_i32;

    draw_text(
        &mut current,
        "F1",
        10,
        40,
        y,
        &format!(
            "Period: {}    |    Total Tracked: {}",
            period_label,
            format_hms(total_seconds)
        ),
    );
    y -= 24;

    // Project summary table
    draw_text(&mut current, "F2", 11, 40, y, "Summary by Project");
    y -= 16;

    for proj in by_project {
        if y < 90 {
            pages_streams.push(current);
            current = String::new();
            y = 780;
        }
        let share = if total_seconds > 0 {
            (proj.total_seconds as f64 / total_seconds as f64) * 100.0
        } else {
            0.0
        };
        draw_text(
            &mut current,
            "F1",
            9,
            48,
            y,
            &truncate_str(&proj.project_name, 34),
        );
        draw_text(
            &mut current,
            "F1",
            9,
            340,
            y,
            &format!("{}  ({:.1}%)", format_hms(proj.total_seconds), share),
        );
        y -= 14;
    }

    y -= 14;
    if y < 110 {
        pages_streams.push(current);
        current = String::new();
        y = 780;
    }

    // Detailed entries table
    draw_text(&mut current, "F2", 11, 40, y, "Time Entries");
    y -= 16;
    draw_text(&mut current, "F2", 9, 40, y, "Date");
    draw_text(&mut current, "F2", 9, 108, y, "Window");
    draw_text(&mut current, "F2", 9, 192, y, "Duration");
    draw_text(&mut current, "F2", 9, 255, y, "Task");
    draw_text(&mut current, "F2", 9, 455, y, "Project");
    y -= 6;
    current.push_str("0.8 0.8 0.8 RG 40 ");
    current.push_str(&format!("{} m 555 {} l S 0 0 0 RG\n", y, y));
    y -= 13;

    for entry in entries {
        if y < 56 {
            pages_streams.push(current);
            current = String::new();
            y = 785;
            draw_text(&mut current, "F2", 9, 40, y, "Date");
            draw_text(&mut current, "F2", 9, 108, y, "Window");
            draw_text(&mut current, "F2", 9, 192, y, "Duration");
            draw_text(&mut current, "F2", 9, 255, y, "Task");
            draw_text(&mut current, "F2", 9, 455, y, "Project");
            y -= 16;
        }
        let end_hm = entry
            .end_ts
            .map(format_hm_local)
            .unwrap_or_else(|| "Now".to_string());
        let window_str = format!("{} - {}", format_hm_local(entry.start_ts), end_hm);
        let proj_str = entry.project_name.as_deref().unwrap_or("-");

        draw_text(&mut current, "F1", 8, 40, y, &format_date_local(entry.start_ts));
        draw_text(&mut current, "F1", 8, 108, y, &window_str);
        draw_text(&mut current, "F1", 8, 192, y, &format_hms(entry.duration_seconds));
        draw_text(&mut current, "F1", 8, 255, y, &truncate_str(&entry.task_title, 34));
        draw_text(&mut current, "F1", 8, 455, y, &truncate_str(proj_str, 16));
        y -= 14;
    }

    pages_streams.push(current);

    // Assemble PDF 1.4 objects cleanly
    let page_count = pages_streams.len();
    let mut objects: Vec<(usize, Vec<u8>)> = Vec::new();
    let mut kids_refs = String::new();

    for i in 0..page_count {
        let page_obj_id = 5 + i * 2;
        kids_refs.push_str(&format!("{} 0 R ", page_obj_id));
    }

    objects.push((1, b"<< /Type /Catalog /Pages 2 0 R >>".to_vec()));
    objects.push((
        2,
        format!("<< /Type /Pages /Kids [ {}] /Count {} >>", kids_refs, page_count).into_bytes(),
    ));
    objects.push((
        3,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    ));
    objects.push((
        4,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec(),
    ));

    for (i, stream_str) in pages_streams.into_iter().enumerate() {
        let page_obj_id = 5 + i * 2;
        let content_obj_id = 6 + i * 2;
        let page_body = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {} 0 R >>",
            content_obj_id
        );
        let stream_bytes = stream_str.into_bytes();
        let mut content_body = format!("<< /Length {} >>\nstream\n", stream_bytes.len()).into_bytes();
        content_body.extend_from_slice(&stream_bytes);
        content_body.extend_from_slice(b"endstream");

        objects.push((page_obj_id, page_body.into_bytes()));
        objects.push((content_obj_id, content_body));
    }

    let mut pdf: Vec<u8> = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n");

    let mut offsets: Vec<usize> = vec![0; objects.len() + 1];
    for (id, body) in &objects {
        offsets[*id] = pdf.len();
        pdf.extend_from_slice(format!("{} 0 obj\n", id).as_bytes());
        pdf.extend_from_slice(body);
        pdf.extend_from_slice(b"\nendobj\n");
    }

    let xref_offset = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for offset in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{:010} 00000 n \n", offset).as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            objects.len() + 1,
            xref_offset
        )
        .as_bytes(),
    );

    pdf
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_multipage_pdf_with_escaping() {
        let projects = vec![ProjectSummary {
            project_id: Some("p1".into()),
            project_name: "Core (Backend)".into(),
            project_color: "#3B82F6".into(),
            total_seconds: 5400,
        }];
        let entries: Vec<TimeEntryDto> = (0..60)
            .map(|i| TimeEntryDto {
                id: format!("e{i}"),
                task_id: "t1".into(),
                task_title: format!("Task ({i}) \\ test"),
                project_id: Some("p1".into()),
                project_name: Some("Core".into()),
                project_color: Some("#3B82F6".into()),
                start_ts: 1_700_050_000 + i * 100,
                end_ts: Some(1_700_050_090 + i * 100),
                last_heartbeat_ts: 1_700_050_090 + i * 100,
                duration_seconds: 90,
            })
            .collect();

        let bytes = build_report_pdf("2026-11-20 to 2026-11-26", 5400, &projects, &entries);
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.starts_with("%PDF-1.4\n"));
        assert!(text.ends_with("%%EOF\n"));
        assert!(text.contains("/Count 2"));
        assert!(text.contains("Task \\(0\\) \\\\ test"));
    }
}
