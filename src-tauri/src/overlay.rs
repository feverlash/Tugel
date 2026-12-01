use crate::models::AppSettings;
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};

pub const WINDOW_LOGICAL_WIDTH: f64 = 460.0;
pub const WINDOW_LOGICAL_HEIGHT: f64 = 460.0;

pub struct OverlayInner {
    pub pill_left: f64,
    pub pill_top: f64,
    pub pill_width: f64,
    pub pill_height: f64,
    pub ignoring_cursor: bool,
    pub hidden_by_anchor: bool,
    pub hidden_by_context: bool,
    pub manually_hidden: bool,
    pub auto_hide_fullscreen: bool,
    pub ignored_apps: Vec<String>,
}

pub struct OverlayState(pub Arc<Mutex<OverlayInner>>);

impl OverlayState {
    pub fn new(settings: &AppSettings) -> Self {
        Self(Arc::new(Mutex::new(OverlayInner {
            pill_left: (WINDOW_LOGICAL_WIDTH - 36.0) / 2.0,
            pill_top: 4.0,
            pill_width: 36.0,
            pill_height: 24.0,
            ignoring_cursor: true,
            hidden_by_anchor: settings.position_anchor == "hide",
            hidden_by_context: false,
            manually_hidden: false,
            auto_hide_fullscreen: settings.auto_hide_fullscreen,
            ignored_apps: settings.ignored_apps.clone(),
        })))
    }
}

pub fn is_hidden_by_anchor(app: &AppHandle) -> bool {
    let state = app.state::<OverlayState>();
    let hidden = state
        .0
        .lock()
        .map(|inner| inner.hidden_by_anchor)
        .unwrap_or(false);
    hidden
}

pub fn apply_island_settings(app: &AppHandle, settings: &AppSettings) {
    let hide_by_anchor = settings.position_anchor == "hide";
    let mut should_show = true;
    {
        let state = app.state::<OverlayState>();
        if let Ok(mut inner) = state.0.lock() {
            inner.auto_hide_fullscreen = settings.auto_hide_fullscreen;
            inner.ignored_apps = settings.ignored_apps.clone();
            inner.hidden_by_anchor = hide_by_anchor;
            should_show =
                !inner.hidden_by_anchor && !inner.hidden_by_context && !inner.manually_hidden;
        };
    }

    if let Some(window) = app.get_webview_window("main") {
        if !hide_by_anchor {
            position_window(&window, settings);
        }
        if should_show {
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }

    if should_show {
        sync_cursor_passthrough(app, true);
    } else {
        set_cursor_passthrough(app, true);
    }
}

pub fn position_window(window: &WebviewWindow, settings: &AppSettings) {
    let monitors = window.available_monitors().unwrap_or_default();
    let target = monitors
        .get(settings.monitor_index)
        .cloned()
        .or_else(|| window.primary_monitor().ok().flatten());

    let Some(monitor) = target else {
        return;
    };

    let scale = monitor.scale_factor();
    let work = monitor.work_area();

    let win_phys_width = (WINDOW_LOGICAL_WIDTH * scale).round() as i32;
    let win_phys_height = (WINDOW_LOGICAL_HEIGHT * scale).round() as i32;

    let x = work.position.x
        + (work.size.width as i32 - win_phys_width) / 2
        + (settings.offset_x as f64 * scale).round() as i32;

    let y = if settings.position_anchor == "bottom" {
        work.position.y + work.size.height as i32 - win_phys_height
            - (settings.offset_y as f64 * scale).round() as i32
    } else {
        work.position.y + (settings.offset_y as f64 * scale).round() as i32
    };

    let _ = window.set_position(PhysicalPosition::new(x, y));
}

pub fn set_cursor_passthrough(app: &AppHandle, ignore: bool) {
    let state = app.state::<OverlayState>();
    let changed = if let Ok(mut inner) = state.0.lock() {
        if inner.ignoring_cursor == ignore {
            false
        } else {
            inner.ignoring_cursor = ignore;
            true
        }
    } else {
        true
    };
    if changed {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_ignore_cursor_events(ignore);
        }
    }
}

pub fn pill_screen_rect(
    win_x: i32,
    win_y: i32,
    scale: f64,
    pill_left: f64,
    pill_top: f64,
    pill_width: f64,
    pill_height: f64,
) -> (i32, i32, i32, i32) {
    let left = win_x + (pill_left * scale).round() as i32;
    let right = left + (pill_width * scale).round() as i32;
    let top = win_y + (pill_top * scale).round() as i32;
    let bottom = top + (pill_height * scale).round() as i32;
    (left, top, right, bottom)
}

pub fn sync_cursor_passthrough(app: &AppHandle, fallback_ignore: bool) {
    #[cfg(target_os = "windows")]
    {
        let _ = fallback_ignore;
        let Some(window) = app.get_webview_window("main") else {
            return;
        };

        let (ignoring, pill_l, pill_t, pill_w, pill_h, visible) = {
            let state = app.state::<OverlayState>();
            let res = match state.0.lock() {
                Ok(inner) => (
                    inner.ignoring_cursor,
                    inner.pill_left,
                    inner.pill_top,
                    inner.pill_width,
                    inner.pill_height,
                    !inner.hidden_by_anchor && !inner.hidden_by_context && !inner.manually_hidden,
                ),
                Err(_) => return,
            };
            res
        };

        if !visible {
            return;
        }

        if let (Some((cx, cy)), Ok(win_pos), Ok(scale)) = (
            win_native::cursor_pos(),
            window.outer_position(),
            window.scale_factor(),
        ) {
            let (left, top, right, bottom) =
                pill_screen_rect(win_pos.x, win_pos.y, scale, pill_l, pill_t, pill_w, pill_h);
            let inside = cx >= left && cx <= right && cy >= top && cy <= bottom;
            let desired_ignore = !inside;

            if desired_ignore != ignoring {
                set_cursor_passthrough(app, desired_ignore);
                if desired_ignore {
                    let _ = window.emit("island://cursor-left", ());
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        set_cursor_passthrough(app, fallback_ignore);
    }
}

pub fn toggle_manual_visibility(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let mut should_show = true;
    if let Ok(mut inner) = state.0.lock() {
        inner.manually_hidden = !inner.manually_hidden;
        should_show =
            !inner.manually_hidden && !inner.hidden_by_context && !inner.hidden_by_anchor;
    };
    if let Some(window) = app.get_webview_window("main") {
        if should_show {
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }
}

pub fn list_running_apps() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        win_native::enumerate_running_exes()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "windows")]
mod win_native {
    use super::BTreeSet;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE,
        QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowRect,
        GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible,
    };

    pub fn cursor_pos() -> Option<(i32, i32)> {
        let mut pt = POINT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_ok() {
                Some((pt.x, pt.y))
            } else {
                None
            }
        }
    }

    pub fn exe_name_for_hwnd(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return None;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || len == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            std::path::Path::new(&full)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_lowercase())
        }
    }

    pub fn should_auto_hide(
        own_hwnd_raw: isize,
        auto_hide_fullscreen: bool,
        ignored_apps: &[String],
    ) -> bool {
        unsafe {
            if auto_hide_fullscreen {
                if let Ok(state) = SHQueryUserNotificationState() {
                    if state == QUNS_RUNNING_D3D_FULL_SCREEN
                        || state == QUNS_PRESENTATION_MODE
                        || state == QUNS_BUSY
                    {
                        return true;
                    }
                }
            }

            let fg: HWND = GetForegroundWindow();
            if fg.0.is_null() || fg.0 as isize == own_hwnd_raw || !IsWindowVisible(fg).as_bool() {
                return false;
            }

            if !ignored_apps.is_empty() {
                if let Some(exe) = exe_name_for_hwnd(fg) {
                    if ignored_apps.iter().any(|a| a == &exe) {
                        return true;
                    }
                }
            }

            if !auto_hide_fullscreen {
                return false;
            }

            let mut class_buf = [0u16; 64];
            let len = GetClassNameW(fg, &mut class_buf);
            if len > 0 {
                let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
                if matches!(
                    class_name.as_str(),
                    "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
                ) {
                    return false;
                }
            }

            let mut fg_rect = RECT::default();
            if GetWindowRect(fg, &mut fg_rect).is_err() {
                return false;
            }

            let monitor = MonitorFromWindow(fg, MONITOR_DEFAULTTOPRIMARY);
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(monitor, &mut mi).as_bool() {
                return false;
            }

            fg_rect.left <= mi.rcMonitor.left
                && fg_rect.top <= mi.rcMonitor.top
                && fg_rect.right >= mi.rcMonitor.right
                && fg_rect.bottom >= mi.rcMonitor.bottom
        }
    }

    unsafe extern "system" fn enum_win_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd).as_bool() && GetWindowTextLengthW(hwnd) > 0 {
            if let Some(exe) = exe_name_for_hwnd(hwnd) {
                let set = &mut *(lparam.0 as *mut BTreeSet<String>);
                if !matches!(exe.as_str(), "explorer.exe" | "applicationframehost.exe") {
                    set.insert(exe);
                }
            }
        }
        BOOL(1)
    }

    pub fn enumerate_running_exes() -> Vec<String> {
        let mut set: BTreeSet<String> = BTreeSet::new();
        unsafe {
            let _ = EnumWindows(
                Some(enum_win_cb),
                LPARAM(&mut set as *mut BTreeSet<String> as isize),
            );
        }
        set.into_iter().collect()
    }
}

pub fn spawn_overlay_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut tick_count: u64 = 0;

        loop {
            std::thread::sleep(Duration::from_millis(20));
            tick_count = tick_count.wrapping_add(1);

            let Some(window) = app.get_webview_window("main") else {
                continue;
            };

            #[cfg(target_os = "windows")]
            {
                if tick_count % 22 == 0 {
                    let (auto_hide, ignored_apps) = {
                        let state = app.state::<OverlayState>();
                        let res = match state.0.lock() {
                            Ok(inner) => (inner.auto_hide_fullscreen, inner.ignored_apps.clone()),
                            Err(_) => (true, Vec::new()),
                        };
                        res
                    };

                    let own_hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                    let hide_now =
                        win_native::should_auto_hide(own_hwnd, auto_hide, &ignored_apps);

                    let state = app.state::<OverlayState>();
                    let mut action: Option<bool> = None;
                    if let Ok(mut inner) = state.0.lock() {
                        if inner.hidden_by_context != hide_now {
                            inner.hidden_by_context = hide_now;
                            if !inner.manually_hidden && !inner.hidden_by_anchor {
                                action = Some(!hide_now);
                            }
                        }
                    };
                    if let Some(show) = action {
                        if show {
                            let _ = window.show();
                        } else {
                            let _ = window.hide();
                        }
                    }
                }

                sync_cursor_passthrough(&app, true);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::pill_screen_rect;

    #[test]
    fn pill_screen_rect_maps_shrunk_bounds_without_ghost_margin() {
        let (l, t, r, b) = pill_screen_rect(500, 0, 1.5, 213.0, 4.0, 34.0, 22.0);
        assert_eq!((l, t, r, b), (820, 6, 871, 39));
    }
}
