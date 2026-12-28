mod sidecar;
mod tray;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use sidecar::{resolve_data_dir, SidecarState};
use tray::{build_tray, show_main_window, ExitFlag};

#[derive(Serialize)]
struct DesktopInfo {
    version: String,
    port: u16,
    data_dir: String,
}

#[derive(Clone, Serialize)]
struct StartupStatus {
    status: String,
    url: Option<String>,
    error: Option<String>,
}

struct StartupState(Mutex<StartupStatus>);

#[tauri::command]
fn get_startup_status(state: tauri::State<'_, StartupState>) -> StartupStatus {
    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

#[tauri::command]
fn pick_directory(app: AppHandle, title: Option<String>) -> Option<String> {
    let mut dialog = app.dialog().file();
    if let Some(t) = title {
        if !t.trim().is_empty() {
            dialog = dialog.set_title(t);
        }
    }
    dialog
        .blocking_pick_folder()
        .and_then(|fp| fp.into_path().ok())
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn open_data_folder(app: AppHandle, state: tauri::State<'_, SidecarState>) -> Result<(), String> {
    std::fs::create_dir_all(&state.data_dir)
        .map_err(|e| format!("无法创建数据目录: {}", e))?;
    app.opener()
        .open_path(state.data_dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("无法打开数据目录: {}", e))
}

#[tauri::command]
fn get_desktop_info(state: tauri::State<'_, SidecarState>) -> DesktopInfo {
    DesktopInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        port: state.current_port(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
    }
}

fn escape_js_string(input: &str) -> String {
    serde_json::to_string(input).unwrap_or_else(|_| "\"启动失败\"".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = resolve_data_dir();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(SidecarState::new(data_dir))
        .manage(StartupState(Mutex::new(StartupStatus {
            status: "starting".to_string(),
            url: None,
            error: None,
        })))
        .manage(ExitFlag(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            pick_directory,
            open_data_folder,
            get_desktop_info,
            get_startup_status
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let initial_port = sidecar::DEFAULT_PORT;
            let _ = build_tray(&handle, initial_port);

            std::thread::spawn(move || {
                let state = handle.state::<SidecarState>();
                match state.start_or_reuse(&handle) {
                    Ok(port) => {
                        let url_str = format!("http://127.0.0.1:{}/", port);
                        if let Some(startup) = handle.try_state::<StartupState>() {
                            if let Ok(mut guard) = startup.0.lock() {
                                *guard = StartupStatus {
                                    status: "ready".to_string(),
                                    url: Some(url_str.clone()),
                                    error: None,
                                };
                            }
                        }
                        if let Some(win) = handle.get_webview_window("main") {
                            if let Ok(parsed) = url_str.parse() {
                                let _ = win.navigate(parsed);
                            }
                        }
                    }
                    Err(err_msg) => {
                        if let Some(startup) = handle.try_state::<StartupState>() {
                            if let Ok(mut guard) = startup.0.lock() {
                                *guard = StartupStatus {
                                    status: "error".to_string(),
                                    url: None,
                                    error: Some(err_msg.clone()),
                                };
                            }
                        }
                        if let Some(win) = handle.get_webview_window("main") {
                            let script = format!(
                                "if (window.__repocvSetError) {{ window.__repocvSetError({}); }}",
                                escape_js_string(&err_msg)
                            );
                            let _ = win.eval(&script);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let exiting = app
                    .try_state::<ExitFlag>()
                    .map(|f| f.0.load(Ordering::SeqCst))
                    .unwrap_or(false);
                if !exiting {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("构建 RepoCV 桌面应用程序失败");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<SidecarState>() {
                state.stop();
            }
        }
    });
}
