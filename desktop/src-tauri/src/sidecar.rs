use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const DEFAULT_PORT: u16 = 8765;

pub struct SidecarState {
    pub data_dir: PathBuf,
    pub port: Mutex<u16>,
    child: Mutex<Option<Child>>,
}

impl SidecarState {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            port: Mutex::new(DEFAULT_PORT),
            child: Mutex::new(None),
        }
    }

    pub fn current_port(&self) -> u16 {
        *self.port.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn start_or_reuse(&self, app: &AppHandle) -> Result<u16, String> {
        std::fs::create_dir_all(&self.data_dir)
            .map_err(|e| format!("无法创建本地数据目录 {}: {}", self.data_dir.display(), e))?;

        // 若 8765 上已有健康的 RepoCV 服务，直接复用
        if probe_health(DEFAULT_PORT, Duration::from_millis(400)) {
            *self.port.lock().unwrap_or_else(|e| e.into_inner()) = DEFAULT_PORT;
            return Ok(DEFAULT_PORT);
        }

        // 优先使用 8765（便于 Boss 浏览器扩展零配置直连），冲突则自动分配空闲端口
        let port = choose_port(DEFAULT_PORT)?;
        let exe_path = locate_sidecar_exe(app)?;

        let mut cmd = Command::new(&exe_path);
        cmd.arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("--data-dir")
            .arg(&self.data_dir)
            .env("REPOCV_DATA_DIR", &self.data_dir)
            .env("REPOCV_HOST", "127.0.0.1")
            .env("REPOCV_PORT", port.to_string())
            .env("PYTHONUTF8", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        if let Some(parent) = exe_path.parent() {
            cmd.current_dir(parent);
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("启动本地后端引擎失败 ({}): {}", exe_path.display(), e))?;

        *self.port.lock().unwrap_or_else(|e| e.into_inner()) = port;
        *self.child.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);

        wait_until_healthy(port, Duration::from_secs(30), &self.child)?;
        Ok(port)
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

impl Drop for SidecarState {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn resolve_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("REPOCV_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let trimmed = local.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("RepoCV").join("data");
            }
        }
    }
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        return PathBuf::from(home).join(".local").join("share").join("RepoCV").join("data");
    }
    PathBuf::from("data")
}

fn locate_sidecar_exe(app: &AppHandle) -> Result<PathBuf, String> {
    let bin_name = if cfg!(target_os = "windows") {
        "repocv-backend.exe"
    } else {
        "repocv-backend"
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("backend").join(bin_name));
        candidates.push(res_dir.join("resources").join("backend").join(bin_name));
        candidates.push(res_dir.join("repocv-backend").join(bin_name));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("backend").join(bin_name));
            candidates.push(dir.join("resources").join("backend").join(bin_name));
        }
    }
    candidates.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("backend")
            .join(bin_name),
    );

    for path in &candidates {
        if path.is_file() {
            return Ok(path.clone());
        }
    }

    let tried = candidates
        .iter()
        .map(|p| p.display().to_string())
        .collect::<Vec<_>>()
        .join(" | ");
    Err(format!("未找到内置后端程序 {}（已检查：{}）", bin_name, tried))
}

fn choose_port(preferred: u16) -> Result<u16, String> {
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", preferred)) {
        drop(listener);
        return Ok(preferred);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("无法分配本地可用端口: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("读取本地端口失败: {}", e))?
        .port();
    drop(listener);
    Ok(port)
}

pub fn probe_health(port: u16, timeout: Duration) -> bool {
    let addr = match format!("127.0.0.1:{}", port).parse() {
        Ok(a) => a,
        Err(_) => return false,
    };
    let mut stream = match TcpStream::connect_timeout(&addr, timeout) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    let req = format!(
        "GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = Vec::new();
    let _ = stream.read_to_end(&mut buf);
    if buf.is_empty() {
        return false;
    }
    let text = String::from_utf8_lossy(&buf);
    (text.contains("200 OK") || text.contains("HTTP/1.1 200") || text.contains("HTTP/1.0 200"))
        && text.contains("repocv-backend")
}

fn wait_until_healthy(
    port: u16,
    timeout: Duration,
    child_slot: &Mutex<Option<Child>>,
) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if probe_health(port, Duration::from_millis(500)) {
            return Ok(());
        }
        if let Ok(mut guard) = child_slot.lock() {
            if let Some(child) = guard.as_mut() {
                if let Ok(Some(status)) = child.try_wait() {
                    return Err(format!("本地后端引擎异常退出（状态码：{}）", status));
                }
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err(format!("等待本地后端服务就绪超时（端口 {}）", port))
}
