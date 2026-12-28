use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::sidecar::SidecarState;

pub struct ExitFlag(pub AtomicBool);

pub fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn build_tray(app: &AppHandle, port: u16) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "打开 RepoCV 工作台", true, None::<&str>)?;
    let data_item = MenuItem::with_id(app, "open_data", "打开本地数据目录", true, None::<&str>)?;
    let port_item = MenuItem::with_id(
        app,
        "port_status",
        format!("本地服务端口：{}", port),
        false,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "彻底退出 RepoCV", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&open_item, &data_item, &port_item, &sep, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("repocv-tray")
        .tooltip("RepoCV（码历）— 本地简历引擎运行中")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "open_data" => {
                if let Some(state) = app.try_state::<SidecarState>() {
                    let path_str = state.data_dir.to_string_lossy().to_string();
                    let _ = app.opener().open_path(path_str, None::<&str>);
                }
            }
            "quit" => {
                if let Some(flag) = app.try_state::<ExitFlag>() {
                    flag.0.store(true, Ordering::SeqCst);
                }
                if let Some(state) = app.try_state::<SidecarState>() {
                    state.stop();
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}
