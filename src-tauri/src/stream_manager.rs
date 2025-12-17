use anyhow::{anyhow, Context, Result};
use log::{error, info, warn};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Mutex, Notify};
use tokio::time::{sleep, Instant};

// =================================================================================
// 1. CẤU HÌNH & HELPER FUNCTIONS
// =================================================================================

#[derive(Clone, Debug)]
pub struct StreamConfig {
    pub id: String,
    pub input_file: String,
    pub stream_key: String,
    pub url: String,
}

// Hàm parse speed thủ công (Không dùng Regex)
fn parse_ffmpeg_speed(line: &str) -> Option<f64> {
    let key = "speed=";
    if let Some(start_idx) = line.find(key) {
        let content = &line[start_idx + key.len()..];
        if let Some(end_idx) = content.find('x') {
            let raw_num = &content[..end_idx].trim();
            return raw_num.parse::<f64>().ok();
        }
    }
    None
}

// =================================================================================
// 2. QUẢN LÝ TRẠNG THÁI (STATE)
// =================================================================================

struct StreamHealth {
    last_activity: Instant,
    low_speed_start: Option<Instant>,
}

impl StreamHealth {
    fn new() -> Self {
        Self {
            last_activity: Instant::now(),
            low_speed_start: None,
        }
    }

    fn update_activity(&mut self) {
        self.last_activity = Instant::now();
    }
}

// =================================================================================
// 3. STREAM MANAGER
// =================================================================================

struct StreamManager {
    config: StreamConfig,
    shutdown_notify: Arc<Notify>,
    restart_count: Arc<Mutex<u32>>, // Đếm số lần restart
}

impl StreamManager {
    pub fn new(config: StreamConfig, shutdown_notify: Arc<Notify>) -> Self {
        Self {
            config,
            shutdown_notify,
            restart_count: Arc::new(Mutex::new(0)),
        }
    }

    pub async fn start(&self) {
        info!("[{}] Khởi tạo Stream Manager.", self.config.id);

        loop {
            tokio::select! {
                _ = self.shutdown_notify.notified() => {
                    info!("[{}] Nhận lệnh dừng hệ thống. Bye bye!", self.config.id);
                    break;
                }
                result = self.run_single_session() => {
                    match result {
                        Ok(_) => {
                            let mut count = self.restart_count.lock().await;
                            *count += 1;
                            warn!("[{}] FFmpeg tự thoát. Restart lần #{}.", self.config.id, *count);
                        }
                        Err(e) => {
                            let mut count = self.restart_count.lock().await;
                            *count += 1;
                            error!("[{}] FFmpeg gặp lỗi: {}. Restart lần #{}.", self.config.id, e, *count);
                        }
                    }
                }
            }

            warn!("[{}] Đợi 5s trước khi restart...", self.config.id);
            tokio::select! {
                _ = sleep(Duration::from_secs(5)) => {},
                _ = self.shutdown_notify.notified() => {
                    info!("[{}] Dừng trong lúc chờ restart.", self.config.id);
                    break;
                }
            }
        }
    }

    async fn run_single_session(&self) -> Result<()> {
        let stream_url = format!("{}/{}", self.config.url, self.config.stream_key);
        
        let mut child = Command::new("ffmpeg")
            .arg("-nostdin")
            .args(&["-re", "-stream_loop", "-1", "-i", &self.config.input_file])
            // Ép FFmpeg in log dạng key=value xuống dòng ra stderr (pipe:2)
            .args(&["-progress", "pipe:2"])
            // Output 
            .args(&["-c", "copy", "-f", "flv", &stream_url])
            .stdout(Stdio::inherit())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .context("Không thể khởi chạy FFmpeg command")?;

        info!("[{}] FFmpeg started. PID: {:?}", self.config.id, child.id());

        let stderr = child.stderr.take().ok_or(anyhow!("Không bắt được stderr"))?;
        let reader = BufReader::new(stderr);
        let mut lines = reader.lines();

        let health = Arc::new(Mutex::new(StreamHealth::new()));
        let health_checker = health.clone();
        
        let (kill_tx, mut kill_rx) = tokio::sync::mpsc::channel::<String>(1);
        let log_id = self.config.id.clone();

        // --- TASK A: LOG MONITOR ---
        let log_task = tokio::spawn(async move {
            while let Ok(Some(line)) = lines.next_line().await {
                let mut h = health.lock().await;
                h.update_activity();

                if let Some(speed) = parse_ffmpeg_speed(&line) {
                    if speed < 0.95 {
                        if h.low_speed_start.is_none() {
                            warn!("[{}] Cảnh báo: Speed tụt xuống {}x", log_id, speed);
                            h.low_speed_start = Some(Instant::now());
                        }
                    } else {
                        if h.low_speed_start.is_some() {
                            info!("[{}] Speed đã ổn định: {}x", log_id, speed);
                            h.low_speed_start = None;
                        }
                    }
                }
            }
            Ok::<(), ()>(())
        });

        // --- TASK B: WATCHDOG ---
        // FIX: Đã xóa biến `wd_id` không dùng đến để fix warning
        let watchdog_task = tokio::spawn(async move {
            loop {
                sleep(Duration::from_secs(5)).await;
                let h = health_checker.lock().await;
                
                if h.last_activity.elapsed().as_secs() > 120 {
                    let _ = kill_tx.send(format!("Không có log trong 120s (Last active: {:?})", h.last_activity)).await;
                    break;
                }

                if let Some(start) = h.low_speed_start {
                    if start.elapsed().as_secs() > 300 {
                         let _ = kill_tx.send("Speed < 0.95x quá 5 phút".to_string()).await;
                         break;
                    }
                }
            }
        });

        // Main Wait
        tokio::select! {
            _ = child.wait() => {}
            Some(reason) = kill_rx.recv() => {
                error!("[{}] WATCHDOG TRIGGERED: {}", self.config.id, reason);
                let _ = child.start_kill();
                let _ = child.wait().await;
            }
            _ = self.shutdown_notify.notified() => {
                info!("[{}] Đang kill process để tắt hệ thống...", self.config.id);
                let _ = child.start_kill();
                let _ = child.wait().await;
            }
        }

        log_task.abort();
        watchdog_task.abort();
        
        Ok(())
    }
}


// =================================================================================
// 4. HÀM PUBLIC CHO TUAURI GỌI
// =================================================================================

pub async fn start_stream_manager(config: StreamConfig, shutdown_notify: Arc<Notify>) {
    let manager = StreamManager::new(config, shutdown_notify);
    manager.start().await;
}

