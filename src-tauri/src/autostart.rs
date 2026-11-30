#[cfg(target_os = "windows")]
mod win_autostart {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
    };

    const RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const APP_VALUE_NAME: &str = "Tugel";

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn is_enabled() -> bool {
        let subkey = to_wide(RUN_SUBKEY);
        let val_name = to_wide(APP_VALUE_NAME);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                0,
                KEY_READ,
                &mut hkey,
            )
            .is_err()
            {
                return false;
            }
            let exists = RegQueryValueExW(
                hkey,
                PCWSTR(val_name.as_ptr()),
                None,
                None,
                None,
                None,
            )
            .is_ok();
            let _ = RegCloseKey(hkey);
            exists
        }
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let subkey = to_wide(RUN_SUBKEY);
        let val_name = to_wide(APP_VALUE_NAME);
        let mut hkey = HKEY::default();

        unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                0,
                KEY_WRITE,
                &mut hkey,
            )
            .ok()
            .map_err(|e| format!("Failed opening Run registry key: {e}"))?;

            let res = if enabled {
                let exe = std::env::current_exe()
                    .map_err(|e| format!("Failed locating executable path: {e}"))?;
                let quoted = format!("\"{}\"", exe.to_string_lossy());
                let wide = to_wide(&quoted);
                let byte_slice = std::slice::from_raw_parts(
                    wide.as_ptr() as *const u8,
                    wide.len() * std::mem::size_of::<u16>(),
                );
                RegSetValueExW(
                    hkey,
                    PCWSTR(val_name.as_ptr()),
                    0,
                    REG_SZ,
                    Some(byte_slice),
                )
                .ok()
                .map_err(|e| format!("Failed writing autostart registry value: {e}"))
            } else {
                let _ = RegDeleteValueW(hkey, PCWSTR(val_name.as_ptr()));
                Ok(())
            };

            let _ = RegCloseKey(hkey);
            res
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod win_autostart {
    pub fn is_enabled() -> bool {
        false
    }
    pub fn set_enabled(_enabled: bool) -> Result<(), String> {
        Ok(())
    }
}

pub fn sync_autostart(enabled: bool) -> Result<(), String> {
    win_autostart::set_enabled(enabled)
}

pub fn is_autostart_enabled() -> bool {
    win_autostart::is_enabled()
}
