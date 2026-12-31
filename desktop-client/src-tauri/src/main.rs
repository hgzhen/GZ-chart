#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod titlebar;

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use url::Url;

const MAIN_WINDOW_LABEL: &str = "main";
const TRAY_ID: &str = "gzchart-tray";
const MENU_SHOW_HIDE: &str = "tray_show_hide";
const MENU_NEW_WINDOW: &str = "tray_new_window";
const MENU_ALWAYS_ON_TOP: &str = "tray_always_on_top";
const MENU_RELOAD: &str = "tray_reload";
const MENU_OPEN_CONFIG_DIR: &str = "tray_open_config_dir";
const MENU_QUIT: &str = "tray_quit";

const WEBVIEW2_BACKGROUND_ARGS: &str = "--autoplay-policy=no-user-gesture-required \
--disable-background-timer-throttling";

static ALWAYS_ON_TOP: AtomicBool = AtomicBool::new(false);
static RENDER_PAUSED_MAP: OnceLock<Mutex<HashMap<String, bool>>> = OnceLock::new();
static NEXT_WINDOW_SEQ: AtomicU64 = AtomicU64::new(1);
static LAST_RELOAD_MS_MAP: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();

#[derive(Clone)]
struct WindowLaunchContext {
    base_url: Url,
    cfg: config::AppConfig,
    user_data_dir: PathBuf,
}

fn last_reload_ms_map() -> &'static Mutex<HashMap<String, u64>> {
    LAST_RELOAD_MS_MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn should_throttle_reload(label: &str, now_ms: u64) -> bool {
    if now_ms == 0 {
        return false;
    }
    if let Ok(mut map) = last_reload_ms_map().lock() {
        if let Some(prev) = map.get(label).copied() {
            if now_ms.saturating_sub(prev) < 250 {
                return true;
            }
        }
        map.insert(label.to_string(), now_ms);
    }
    false
}

fn clear_window_reload_throttle(label: &str) {
    if let Ok(mut map) = last_reload_ms_map().lock() {
        map.remove(label);
    }
}

fn render_paused_map() -> &'static Mutex<HashMap<String, bool>> {
    RENDER_PAUSED_MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn is_window_render_paused(label: &str) -> bool {
    render_paused_map()
        .lock()
        .ok()
        .and_then(|m| m.get(label).copied())
        .unwrap_or(false)
}

fn store_window_render_paused(label: &str, paused: bool) {
    if let Ok(mut map) = render_paused_map().lock() {
        map.insert(label.to_string(), paused);
    }
}

fn clear_window_render_paused(label: &str) {
    if let Ok(mut map) = render_paused_map().lock() {
        map.remove(label);
    }
}

fn set_webview_render_paused(window: &WebviewWindow, paused: bool) {
    let label = window.label().to_string();
    if is_window_render_paused(&label) == paused {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        let win_for_resume = window.clone();
        let label_for_store = label.clone();
        let _ = window.with_webview(move |platform_webview| {
            let ok = unsafe { platform_webview.controller().SetIsVisible(!paused).is_ok() };
            if ok {
                store_window_render_paused(&label_for_store, paused);
                if !paused {
                    let _ = win_for_resume.eval(
                        "requestAnimationFrame(function(){ window.dispatchEvent(new Event('resize')); });",
                    );
                }
            }
        });
    }

    #[cfg(not(target_os = "windows"))]
    {
        store_window_render_paused(&label, paused);
        if !paused {
            let _ = window.eval(
                "requestAnimationFrame(function(){ window.dispatchEvent(new Event('resize')); });",
            );
        }
    }
}

fn window_state_flags() -> StateFlags {
    StateFlags::all() - StateFlags::VISIBLE - StateFlags::DECORATIONS
}

fn sync_titlebar_state(window: &WebviewWindow) {
    let maximized = window.is_maximized().unwrap_or(false);
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let is_secondary = window.label() != MAIN_WINDOW_LABEL;
    let script = format!(
        "window.__gzchartDesktopSyncState && window.__gzchartDesktopSyncState({maximized}, {fullscreen}, {is_secondary});"
    );
    let _ = window.eval(script);
}

#[cfg(target_os = "windows")]
fn start_resize_north(window: &WebviewWindow) {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
    use windows::Win32::UI::WindowsAndMessaging::{SendMessageW, HTTOP, WM_NCLBUTTONDOWN};

    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let _ = ReleaseCapture();
            let _ = SendMessageW(
                HWND(hwnd.0),
                WM_NCLBUTTONDOWN,
                Some(WPARAM(HTTOP as usize)),
                Some(LPARAM(0)),
            );
        }
    }
}

fn show_and_focus_all(app: &AppHandle) {
    let windows = app.webview_windows();
    for window in windows.values() {
        let _ = window.unminimize();
        let _ = window.show();
        set_webview_render_paused(window, false);
    }
    if let Some(main) = windows.get(MAIN_WINDOW_LABEL).or_else(|| windows.values().next()) {
        let _ = main.set_focus();
    }
}

fn toggle_all_visibility(app: &AppHandle) {
    let windows = app.webview_windows();
    let any_visible = windows.values().any(|w| {
        let visible = w.is_visible().unwrap_or(true);
        let minimized = w.is_minimized().unwrap_or(false);
        visible && !minimized
    });
    if any_visible {
        for window in windows.values() {
            set_webview_render_paused(window, true);
            let _ = window.hide();
        }
    } else {
        for window in windows.values() {
            let _ = window.unminimize();
            let _ = window.show();
            set_webview_render_paused(window, false);
        }
        if let Some(main) = windows.get(MAIN_WINDOW_LABEL).or_else(|| windows.values().next()) {
            let _ = main.set_focus();
        }
    }
}

fn reload_main_webview(window: &WebviewWindow) {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if should_throttle_reload(window.label(), now_ms) {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        let fallback_needed = std::sync::Arc::new(AtomicBool::new(false));
        let flag_for_closure = fallback_needed.clone();
        let res = window.with_webview(move |platform_webview| unsafe {
            match platform_webview.controller().CoreWebView2() {
                Ok(webview) => {
                    if webview.Reload().is_err() {
                        flag_for_closure.store(true, Ordering::Relaxed);
                    }
                }
                Err(_) => {
                    flag_for_closure.store(true, Ordering::Relaxed);
                }
            }
        });
        if res.is_err() || fallback_needed.load(Ordering::Relaxed) {
            let _ = window.eval("window.location.reload()");
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window.eval("window.location.reload()");
    }
}

fn open_directory_in_explorer(dir: &PathBuf) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe").arg(dir).spawn();
    }
}

#[cfg(target_os = "windows")]
fn same_origin(target_origin: &url::Origin, candidate_uri: &str) -> bool {
    Url::parse(candidate_uri)
        .map(|u| &u.origin() == target_origin)
        .unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn configure_windows_webview2(window: &WebviewWindow, ctx: WindowLaunchContext) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN, COREWEBVIEW2_PERMISSION_KIND,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::{
        take_pwstr, AcceleratorKeyPressedEventHandler, PermissionRequestedEventHandler,
        WebMessageReceivedEventHandler,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetKeyState, VK_CONTROL, VK_F11, VK_F5, VK_MENU, VK_R, VK_SHIFT,
    };
    use windows_core::PWSTR;

    let allowed_origin = ctx.base_url.origin();
    let custom_titlebar = ctx.cfg.custom_titlebar;
    let win_for_keys = window.clone();
    let win_for_msg_outer = window.clone();
    let _ = window.with_webview(move |platform_webview| unsafe {
        let controller = platform_webview.controller();
        let Ok(webview) = controller.CoreWebView2() else {
            return;
        };

        // 1. Auto-allow Notifications and ClipboardRead ONLY for our configured remote origin.
        let origin_for_perm = allowed_origin.clone();
        let mut perm_token: i64 = 0;
        let _ = webview.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                if kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS
                    || kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
                {
                    let mut raw_uri = PWSTR::null();
                    args.Uri(&mut raw_uri)?;
                    let uri = take_pwstr(raw_uri);
                    if same_origin(&origin_for_perm, &uri) {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                    }
                }
                Ok(())
            })),
            &mut perm_token,
        );

        // 2. Intercept only F5 / Ctrl+R (reload) and F11 (native fullscreen).
        //    Defer calls onto the Tauri main thread to avoid WebView2 AcceleratorKeyPressed re-entrancy.
        //    Leave Shift+F, Alt+A, Alt+G, Ctrl+K, Ctrl+C/V/Z, Space, ArrowRight, Esc untouched for the webpage.
        let mut accel_token: i64 = 0;
        let _ = controller.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
                args.KeyEventKind(&mut kind)?;
                if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                    && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
                {
                    return Ok(());
                }

                let mut vk: u32 = 0;
                args.VirtualKey(&mut vk)?;

                let ctrl_down = (GetKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0;
                let shift_down = (GetKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0;
                let alt_down = (GetKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0;

                if vk == u32::from(VK_F5.0) && !alt_down {
                    let _ = args.SetHandled(true);
                    let win_reload = win_for_keys.clone();
                    let _ = win_for_keys.run_on_main_thread(move || {
                        reload_main_webview(&win_reload);
                    });
                } else if vk == u32::from(VK_R.0) && ctrl_down && !alt_down {
                    let _ = args.SetHandled(true);
                    let win_reload = win_for_keys.clone();
                    let _ = win_for_keys.run_on_main_thread(move || {
                        reload_main_webview(&win_reload);
                    });
                } else if vk == u32::from(VK_F11.0) && !ctrl_down && !alt_down && !shift_down {
                    let _ = args.SetHandled(true);
                    let win_fs = win_for_keys.clone();
                    let _ = win_for_keys.run_on_main_thread(move || {
                        if let Ok(is_fs) = win_fs.is_fullscreen() {
                            let _ = win_fs.set_fullscreen(!is_fs);
                            if custom_titlebar {
                                sync_titlebar_state(&win_fs);
                            }
                        }
                    });
                }

                Ok(())
            })),
            &mut accel_token,
        );

        // 3. Handle whitelisted titlebar actions sent from the injected UI script without exposing Tauri IPC.
        if custom_titlebar {
            let origin_for_msg = allowed_origin.clone();
            let mut msg_token: i64 = 0;
            let _ = webview.add_WebMessageReceived(
                &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut raw_src = PWSTR::null();
                    args.Source(&mut raw_src)?;
                    let source_uri = take_pwstr(raw_src);
                    if !titlebar::is_allowed_titlebar_source(&origin_for_msg, &source_uri) {
                        return Ok(());
                    }

                    let mut raw_msg = PWSTR::null();
                    if args.TryGetWebMessageAsString(&mut raw_msg).is_err() {
                        return Ok(());
                    }
                    let msg = take_pwstr(raw_msg);
                    let Some(action) = titlebar::parse_action(&msg) else {
                        return Ok(());
                    };

                    if let titlebar::TitlebarAction::NewWindow(query) = action {
                        // Spawn off the WebView2 WebMessageReceived callback to avoid Tauri/WebView2 deadlock.
                        let app_handle = win_for_msg_outer.app_handle().clone();
                        let ctx_msg = ctx.clone();
                        let url = titlebar::build_window_url(&ctx_msg.base_url, query.as_deref());
                        spawn_chart_window_async(app_handle, url, ctx_msg);
                        return Ok(());
                    }

                    let win_action = win_for_msg_outer.clone();
                    let _ = win_for_msg_outer.run_on_main_thread(move || match action {
                        titlebar::TitlebarAction::StartDrag => {
                            let _ = win_action.start_dragging();
                        }
                        titlebar::TitlebarAction::Reload => {
                            reload_main_webview(&win_action);
                        }
                        titlebar::TitlebarAction::Minimize => {
                            set_webview_render_paused(&win_action, true);
                            let _ = win_action.minimize();
                        }
                        titlebar::TitlebarAction::ToggleMaximize => {
                            if win_action.is_maximized().unwrap_or(false) {
                                let _ = win_action.unmaximize();
                            } else {
                                let _ = win_action.maximize();
                            }
                            sync_titlebar_state(&win_action);
                        }
                        titlebar::TitlebarAction::Close => {
                            let _ = win_action.close();
                        }
                        titlebar::TitlebarAction::ResizeNorth => {
                            start_resize_north(&win_action);
                        }
                        titlebar::TitlebarAction::QueryState => {
                            sync_titlebar_state(&win_action);
                        }
                        titlebar::TitlebarAction::NewWindow(_) => {}
                    });

                    Ok(())
                })),
                &mut msg_token,
            );
        }
    });
}

fn spawn_chart_window_async(app: AppHandle, url: Url, ctx: WindowLaunchContext) {
    std::thread::spawn(move || {
        let seq = NEXT_WINDOW_SEQ.fetch_add(1, Ordering::Relaxed);
        let label = format!("win-{seq}");
        if let Err(err) = spawn_chart_window(&app, &label, url, &ctx, false) {
            eprintln!("[GZchart] Failed to spawn window {label}: {err}");
        }
    });
}

fn spawn_chart_window(
    app: &AppHandle,
    label: &str,
    url: Url,
    ctx: &WindowLaunchContext,
    is_main: bool,
) -> tauri::Result<WebviewWindow> {
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title(&ctx.cfg.window_title)
        .inner_size(1440.0, 900.0)
        .min_inner_size(960.0, 600.0)
        .always_on_top(ALWAYS_ON_TOP.load(Ordering::Relaxed))
        .decorations(!ctx.cfg.custom_titlebar)
        .shadow(true)
        .data_directory(ctx.user_data_dir.clone())
        .additional_browser_args(WEBVIEW2_BACKGROUND_ARGS);

    if ctx.cfg.custom_titlebar {
        builder = builder.initialization_script(titlebar::TITLEBAR_INIT_SCRIPT);
    }

    let window = builder.build()?;

    #[cfg(target_os = "windows")]
    configure_windows_webview2(&window, ctx.clone());

    let close_to_tray = ctx.cfg.close_to_tray;
    let custom_titlebar = ctx.cfg.custom_titlebar;
    let label_owned = label.to_string();
    let win_for_events = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            if is_main && close_to_tray {
                api.prevent_close();
                set_webview_render_paused(&win_for_events, true);
                let _ = win_for_events.hide();
            }
        }
        WindowEvent::Destroyed => {
            clear_window_render_paused(&label_owned);
            clear_window_reload_throttle(&label_owned);
        }
        WindowEvent::Resized(_) => {
            let minimized = win_for_events.is_minimized().unwrap_or(false);
            let visible = win_for_events.is_visible().unwrap_or(true);
            set_webview_render_paused(&win_for_events, minimized || !visible);
            if custom_titlebar && !minimized && visible {
                sync_titlebar_state(&win_for_events);
            }
        }
        WindowEvent::Focused(true) => {
            let minimized = win_for_events.is_minimized().unwrap_or(false);
            let visible = win_for_events.is_visible().unwrap_or(true);
            if visible && !minimized {
                set_webview_render_paused(&win_for_events, false);
            }
        }
        _ => {}
    });

    Ok(window)
}

fn setup_tray(
    app: &AppHandle,
    title: &str,
    initial_on_top: bool,
    config_dir: PathBuf,
    launch_ctx: WindowLaunchContext,
) -> tauri::Result<()> {
    let show_hide_item =
        MenuItemBuilder::with_id(MENU_SHOW_HIDE, "显示 / 隐藏窗口").build(app)?;
    let new_window_item = MenuItemBuilder::with_id(MENU_NEW_WINDOW, "新建窗口").build(app)?;
    let on_top_item = CheckMenuItemBuilder::with_id(MENU_ALWAYS_ON_TOP, "窗口置顶")
        .checked(initial_on_top)
        .build(app)?;
    let reload_item = MenuItemBuilder::with_id(MENU_RELOAD, "刷新页面").build(app)?;
    let open_cfg_item =
        MenuItemBuilder::with_id(MENU_OPEN_CONFIG_DIR, "打开配置目录").build(app)?;
    let quit_item = MenuItemBuilder::with_id(MENU_QUIT, "彻底退出").build(app)?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &show_hide_item,
            &new_window_item,
            &on_top_item,
            &reload_item,
            &open_cfg_item,
        ])
        .separator()
        .item(&quit_item)
        .build()?;

    let on_top_handle = on_top_item.clone();
    let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(title)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_all_visibility(tray.app_handle());
            }
        })
        .on_menu_event(move |app, event| match event.id().as_ref() {
            MENU_SHOW_HIDE => toggle_all_visibility(app),
            MENU_NEW_WINDOW => {
                spawn_chart_window_async(
                    app.clone(),
                    launch_ctx.base_url.clone(),
                    launch_ctx.clone(),
                );
            }
            MENU_ALWAYS_ON_TOP => {
                let next = !ALWAYS_ON_TOP.load(Ordering::Relaxed);
                ALWAYS_ON_TOP.store(next, Ordering::Relaxed);
                let _ = on_top_handle.set_checked(next);
                for win in app.webview_windows().values() {
                    let _ = win.set_always_on_top(next);
                }
            }
            MENU_RELOAD => {
                let windows = app.webview_windows();
                if let Some(focused) = windows
                    .values()
                    .find(|w| w.is_focused().unwrap_or(false))
                {
                    reload_main_webview(focused);
                } else {
                    for win in windows.values() {
                        reload_main_webview(win);
                    }
                }
            }
            MENU_OPEN_CONFIG_DIR => open_directory_in_explorer(&config_dir),
            MENU_QUIT => {
                let _ = app.save_window_state(window_state_flags());
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    tray_builder.build(app)?;
    Ok(())
}

fn startup_log_candidates() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        paths.push(PathBuf::from(local).join("GZchart").join("desktop.log"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join("desktop.log"));
        }
    }
    paths.push(std::env::temp_dir().join("gzchart-desktop.log"));
    paths
}

fn append_startup_log(message: &str) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let line = format!("[unix:{ts}] {message}\n");

    for path in startup_log_candidates() {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
            if file.write_all(line.as_bytes()).is_ok() {
                break;
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn show_error_dialog(title: &str, message: &str) {
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
    use windows_core::PCWSTR;

    let title_w: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    let msg_w: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR(msg_w.as_ptr()),
            PCWSTR(title_w.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_error_dialog(title: &str, message: &str) {
    eprintln!("[{title}] {message}");
}

fn verify_writable_dir(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let probe = dir.join(".gzchart-write-check");
    std::fs::write(&probe, b"ok")?;
    let _ = std::fs::remove_file(&probe);
    Ok(())
}

fn format_panic_message(info: &std::panic::PanicHookInfo<'_>) -> String {
    let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = info.payload().downcast_ref::<String>() {
        s.clone()
    } else {
        "unknown panic payload".to_string()
    };
    let location = info
        .location()
        .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
        .unwrap_or_else(|| "unknown location".to_string());
    format!("GZchart 客户端发生异常退出。\n位置: {location}\n详情: {payload}")
}

fn main() {
    std::panic::set_hook(Box::new(|info| {
        let msg = format_panic_message(info);
        append_startup_log(&msg);
        show_error_dialog("GZchart 启动异常", &msg);
    }));

    let loaded = config::load_or_create_config();
    let cfg = loaded.config.clone();
    let target_url = loaded.target_url.clone();
    let config_dir = loaded.config_dir.clone();
    let user_data_dir = config::webview2_user_data_dir();
    if let Err(err) = verify_writable_dir(&user_data_dir) {
        let msg = format!(
            "GZchart 无法写入 WebView2 用户数据目录：\n{}\n\n系统错误：{err}\n\n\
            常见原因：当前程序是从受 Windows 低完整性级别（Low Mandatory Level）限制的目录（例如工作区 E:\\Work\\agy）直接启动的，\
            导致系统阻止访问 %LOCALAPPDATA% 并引发 WebView2 闪退。\n\n\
            解决方法：\n\
            1. 将 gzchart-desktop.exe 复制到工作区外的普通目录（如 D:\\Apps\\GZchart\\）后运行；\n\
            2. 或运行安装包 GZchart_1.0.3_x64-setup.exe 安装后再启动。",
            user_data_dir.display()
        );
        append_startup_log(&msg);
        show_error_dialog("GZchart 无法启动", &msg);
        std::process::exit(1);
    }

    ALWAYS_ON_TOP.store(cfg.always_on_top, Ordering::Relaxed);

    let toggle_shortcut = Shortcut::new(Some(Modifiers::ALT), Code::KeyQ);

    if let Err(err) = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_and_focus_all(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(window_state_flags())
                .with_filter(|label| label == MAIN_WINDOW_LABEL)
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &toggle_shortcut && event.state() == ShortcutState::Pressed {
                        toggle_all_visibility(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let launch_ctx = WindowLaunchContext {
                base_url: target_url.clone(),
                cfg: cfg.clone(),
                user_data_dir: user_data_dir.clone(),
            };

            let _window = spawn_chart_window(
                app.handle(),
                MAIN_WINDOW_LABEL,
                target_url.clone(),
                &launch_ctx,
                true,
            )?;

            setup_tray(
                app.handle(),
                &cfg.window_title,
                cfg.always_on_top,
                config_dir.clone(),
                launch_ctx,
            )?;

            if let Err(err) = app.global_shortcut().register(toggle_shortcut) {
                eprintln!("[GZchart] Failed to register Alt+Q global shortcut: {err}");
            }

            Ok(())
        })
        .run(tauri::generate_context!())
    {
        let msg = format!("GZchart 运行失败：{err}");
        append_startup_log(&msg);
        show_error_dialog("GZchart 运行失败", &msg);
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::WEBVIEW2_BACKGROUND_ARGS;

    #[test]
    fn background_args_preserve_alerts_without_blocking_gpu_sleep() {
        assert!(WEBVIEW2_BACKGROUND_ARGS.contains("--autoplay-policy=no-user-gesture-required"));
        assert!(WEBVIEW2_BACKGROUND_ARGS.contains("--disable-background-timer-throttling"));
        assert!(!WEBVIEW2_BACKGROUND_ARGS.contains("--disable-renderer-backgrounding"));
        assert!(!WEBVIEW2_BACKGROUND_ARGS.contains("--disable-backgrounding-occluded-windows"));
    }

    #[test]
    fn reload_throttle_is_isolated_per_window_and_cleared_on_destroy() {
        let a = "test-reload-a";
        let b = "test-reload-b";
        super::clear_window_reload_throttle(a);
        super::clear_window_reload_throttle(b);
        assert!(!super::should_throttle_reload(a, 1000));
        assert!(super::should_throttle_reload(a, 1100));
        assert!(!super::should_throttle_reload(b, 1100));
        assert!(!super::should_throttle_reload(a, 1300));
        super::clear_window_reload_throttle(a);
        assert!(!super::should_throttle_reload(a, 1350));
        super::clear_window_reload_throttle(a);
        super::clear_window_reload_throttle(b);
    }
}
