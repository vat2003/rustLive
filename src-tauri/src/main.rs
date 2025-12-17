// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::sync::Arc;

use tauri::{State};
use tokio::sync::{Mutex, Notify};

mod stream_manager;
use stream_manager::{StreamConfig, start_stream_manager};

#[derive(Default)]
struct GlobalState {
    streams: Mutex<HashMap<String, Arc<Notify>>>, // id -> shutdown_notify
}

/// ===============================
///  COMMAND: START STREAM
/// ===============================
#[tauri::command(rename_all = "camelCase")]
async fn start_stream(
    id: String,
    input_file: String,
    stream_key: String,
    url: String,
    state: State<'_, GlobalState>,
) -> Result<String, String> {
    let mut map = state.streams.lock().await;

    // Nếu stream đã chạy thì không chạy lại
    if map.contains_key(&id) {
        return Ok(format!("Stream `{}` đang chạy rồi.", id));
    }

    let shutdown_notify = Arc::new(Notify::new());
    let notify_clone = shutdown_notify.clone();

    map.insert(id.clone(), shutdown_notify);

    let config = StreamConfig {
        id: id.clone(),
        input_file,
        stream_key,
        url,
    };

    // Spawn background task
    tokio::spawn(async move {
        start_stream_manager(config, notify_clone).await;
    });

    Ok(format!("Đã start stream `{}`", id))
}

/// ===============================
///  COMMAND: STOP STREAM
/// ===============================
#[tauri::command]
async fn stop_stream(id: String, state: State<'_, GlobalState>) -> Result<String, String> {
    let mut map = state.streams.lock().await;

    if let Some(notify) = map.remove(&id) {
        notify.notify_waiters();
        return Ok(format!("Đã gửi lệnh dừng stream `{}`", id));
    }

    Err(format!("Stream `{}` không tồn tại hoặc chưa chạy.", id))
}

/// ===============================
///  COMMAND: STOP ALL STREAMS
/// ===============================
#[tauri::command]
async fn stop_all_streams(state: State<'_, GlobalState>) -> Result<String, String> {
    let mut map = state.streams.lock().await;

    for (_, notify) in map.drain() {
        notify.notify_waiters();
    }

    Ok("Đã gửi lệnh dừng toàn bộ stream.".into())
}

/// ===============================
///  MAIN Tauri entry point
/// ===============================
fn main() {
    tauri::Builder::default()
        .manage(GlobalState::default())
        .invoke_handler(tauri::generate_handler![
            start_stream,
            stop_stream,
            stop_all_streams
        ])
        .run(tauri::generate_context!())
        .expect("error running tauri application");
}
