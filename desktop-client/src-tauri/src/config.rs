use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use url::Url;

pub const DEFAULT_URL: &str = "https://chart.154034.xyz";
pub const DEFAULT_TITLE: &str = "GZchart";
const CONFIG_FILE_NAME: &str = "config.json";
const APP_DIR_NAME: &str = "GZchart";

fn default_custom_titlebar() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub url: String,
    pub window_title: String,
    pub always_on_top: bool,
    pub close_to_tray: bool,
    #[serde(default = "default_custom_titlebar")]
    pub custom_titlebar: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            url: DEFAULT_URL.to_string(),
            window_title: DEFAULT_TITLE.to_string(),
            always_on_top: false,
            close_to_tray: true,
            custom_titlebar: true,
        }
    }
}

#[derive(Debug, Clone)]
pub struct LoadedConfig {
    pub config: AppConfig,
    pub target_url: Url,
    pub config_dir: PathBuf,
}

pub fn normalize_target_url(raw: &str) -> Url {
    let trimmed = raw.trim();
    if let Ok(parsed) = Url::parse(trimmed) {
        if matches!(parsed.scheme(), "http" | "https") && parsed.has_host() {
            return parsed;
        }
    }
    Url::parse(DEFAULT_URL).expect("DEFAULT_URL must be valid")
}

pub fn roaming_config_dir() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata).join(APP_DIR_NAME);
    }
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn webview2_user_data_dir() -> PathBuf {
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local).join(APP_DIR_NAME).join("WebView2");
    }
    roaming_config_dir().join("WebView2")
}

enum ConfigReadError {
    NotFound,
    Invalid(String),
}

fn read_config_file(path: &Path) -> Result<AppConfig, ConfigReadError> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Err(ConfigReadError::NotFound);
        }
        Err(err) => {
            return Err(ConfigReadError::Invalid(format!("IO error: {err}")));
        }
    };
    let mut parsed: AppConfig =
        serde_json::from_str(&text).map_err(|err| ConfigReadError::Invalid(err.to_string()))?;
    if parsed.window_title.trim().is_empty() {
        parsed.window_title = DEFAULT_TITLE.to_string();
    }
    Ok(parsed)
}

fn write_default_config(dir: &Path, cfg: &AppConfig) -> std::io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let path = dir.join(CONFIG_FILE_NAME);
    let json = serde_json::to_string_pretty(cfg).unwrap_or_else(|_| "{}".to_string());
    fs::write(&path, format!("{json}\n"))?;
    Ok(dir.to_path_buf())
}

pub fn load_or_create_config_in_dirs(exe_dir: Option<&Path>, roaming_dir: &Path) -> LoadedConfig {
    let mut invalid_config_dir: Option<PathBuf> = None;

    if let Some(dir) = exe_dir {
        let exe_cfg_path = dir.join(CONFIG_FILE_NAME);
        match read_config_file(&exe_cfg_path) {
            Ok(cfg) => {
                let target_url = normalize_target_url(&cfg.url);
                return LoadedConfig {
                    config: cfg,
                    target_url,
                    config_dir: dir.to_path_buf(),
                };
            }
            Err(ConfigReadError::NotFound) => {}
            Err(ConfigReadError::Invalid(msg)) => {
                eprintln!(
                    "[GZchart] Failed to parse {}: {msg} (preserving file)",
                    exe_cfg_path.display()
                );
                invalid_config_dir = Some(dir.to_path_buf());
            }
        }
    }

    let roaming_cfg_path = roaming_dir.join(CONFIG_FILE_NAME);
    match read_config_file(&roaming_cfg_path) {
        Ok(cfg) => {
            let target_url = normalize_target_url(&cfg.url);
            return LoadedConfig {
                config: cfg,
                target_url,
                config_dir: roaming_dir.to_path_buf(),
            };
        }
        Err(ConfigReadError::NotFound) => {}
        Err(ConfigReadError::Invalid(msg)) => {
            eprintln!(
                "[GZchart] Failed to parse {}: {msg} (preserving file)",
                roaming_cfg_path.display()
            );
            invalid_config_dir.get_or_insert_with(|| roaming_dir.to_path_buf());
        }
    }

    let defaults = AppConfig::default();
    let target_url = normalize_target_url(&defaults.url);
    if let Some(dir) = invalid_config_dir {
        return LoadedConfig {
            config: defaults,
            target_url,
            config_dir: dir,
        };
    }

    let config_dir = if let Some(dir) = exe_dir {
        write_default_config(dir, &defaults)
            .or_else(|_| write_default_config(roaming_dir, &defaults))
            .unwrap_or_else(|_| roaming_dir.to_path_buf())
    } else {
        write_default_config(roaming_dir, &defaults).unwrap_or_else(|_| roaming_dir.to_path_buf())
    };

    LoadedConfig {
        config: defaults,
        target_url,
        config_dir,
    }
}

pub fn load_or_create_config() -> LoadedConfig {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));
    let roaming_dir = roaming_config_dir();
    load_or_create_config_in_dirs(exe_dir.as_deref(), &roaming_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gzchart-cfg-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn creates_default_config_in_exe_dir_when_missing() {
        let exe_dir = temp_dir("exe");
        let roaming_dir = temp_dir("roaming");

        let loaded = load_or_create_config_in_dirs(Some(&exe_dir), &roaming_dir);
        assert_eq!(loaded.config.url, DEFAULT_URL);
        assert_eq!(loaded.config.window_title, DEFAULT_TITLE);
        assert!(!loaded.config.always_on_top);
        assert!(loaded.config.close_to_tray);
        assert!(loaded.config.custom_titlebar);
        assert_eq!(loaded.config_dir, exe_dir);
        assert!(exe_dir.join("config.json").is_file());
        assert!(!roaming_dir.join("config.json").is_file());

        let _ = fs::remove_dir_all(exe_dir);
        let _ = fs::remove_dir_all(roaming_dir);
    }

    #[test]
    fn legacy_config_defaults_custom_titlebar_to_true_and_respects_false() {
        let exe_dir = temp_dir("legacy-exe");
        let roaming_dir = temp_dir("legacy-roaming");

        fs::write(
            exe_dir.join(CONFIG_FILE_NAME),
            r#"{"url":"https://chart.154034.xyz","window_title":"GZchart","always_on_top":false,"close_to_tray":true}"#,
        )
        .unwrap();
        let legacy = load_or_create_config_in_dirs(Some(&exe_dir), &roaming_dir);
        assert!(legacy.config.custom_titlebar);

        fs::write(
            exe_dir.join(CONFIG_FILE_NAME),
            r#"{"url":"https://chart.154034.xyz","custom_titlebar":false}"#,
        )
        .unwrap();
        let disabled = load_or_create_config_in_dirs(Some(&exe_dir), &roaming_dir);
        assert!(!disabled.config.custom_titlebar);

        let _ = fs::remove_dir_all(exe_dir);
        let _ = fs::remove_dir_all(roaming_dir);
    }

    #[test]
    fn falls_back_to_default_url_on_invalid_url() {
        assert_eq!(
            normalize_target_url("javascript:alert(1)").as_str(),
            "https://chart.154034.xyz/"
        );
        assert_eq!(
            normalize_target_url("http://127.0.0.1:3001").as_str(),
            "http://127.0.0.1:3001/"
        );
    }

    #[test]
    fn preserves_corrupt_config_without_overwriting() {
        let exe_dir = temp_dir("corrupt-exe");
        let roaming_dir = temp_dir("corrupt-roaming");
        let bad_exe = "{not valid json!!!";
        fs::write(exe_dir.join(CONFIG_FILE_NAME), bad_exe).unwrap();

        let loaded = load_or_create_config_in_dirs(Some(&exe_dir), &roaming_dir);
        assert_eq!(loaded.config.url, DEFAULT_URL);
        assert_eq!(loaded.config_dir, exe_dir);
        assert_eq!(
            fs::read_to_string(exe_dir.join(CONFIG_FILE_NAME)).unwrap(),
            bad_exe
        );
        assert!(!roaming_dir.join(CONFIG_FILE_NAME).exists());

        let _ = fs::remove_dir_all(exe_dir);

        let empty_exe = temp_dir("corrupt-empty-exe");
        let bad_roaming = r#"{"url": 12345}"#;
        fs::write(roaming_dir.join(CONFIG_FILE_NAME), bad_roaming).unwrap();
        let loaded2 = load_or_create_config_in_dirs(Some(&empty_exe), &roaming_dir);
        assert_eq!(loaded2.config.url, DEFAULT_URL);
        assert_eq!(loaded2.config_dir, roaming_dir);
        assert_eq!(
            fs::read_to_string(roaming_dir.join(CONFIG_FILE_NAME)).unwrap(),
            bad_roaming
        );
        assert!(!empty_exe.join(CONFIG_FILE_NAME).exists());

        let _ = fs::remove_dir_all(empty_exe);
        let _ = fs::remove_dir_all(roaming_dir);
    }
}
