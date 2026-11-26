use serde::Serialize;
use tauri::{AppHandle, Manager};
#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
use tauri::Emitter;

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::state::AppState;

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
const UPDATE_STATE_EVENT: &str = "hop-update-state";

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, PartialEq, Eq, Default)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum UpdateNoticeState {
    #[default]
    Idle,
    Available {
        version: String,
    },
    Downloading {
        version: String,
        #[serde(rename = "downloadedBytes")]
        downloaded_bytes: u64,
        #[serde(rename = "totalBytes")]
        total_bytes: Option<u64>,
    },
    Ready {
        version: String,
    },
    Error {
        version: String,
        message: String,
    },
}

#[derive(Default)]
pub struct UpdateManagerState {
    notice: UpdateNoticeState,
    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    pending_update: Option<Update>,
}

impl UpdateManagerState {
    pub fn current_notice(&self) -> UpdateNoticeState {
        self.notice.clone()
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    fn set_available(&mut self, update: Update) {
        self.notice = UpdateNoticeState::Available {
            version: update.version.clone(),
        };
        self.pending_update = Some(update);
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    fn begin_install(&mut self) -> Result<(Update, String), String> {
        let version = match &self.notice {
            UpdateNoticeState::Available { version } | UpdateNoticeState::Error { version, .. } => {
                version.clone()
            }
            UpdateNoticeState::Idle => {
                return Err(crate::ui_text::text("update.notReady").to_string());
            }
            UpdateNoticeState::Downloading { .. } => {
                return Err(crate::ui_text::text("update.alreadyPreparing").to_string());
            }
            UpdateNoticeState::Ready { .. } => {
                return Err(crate::ui_text::text("update.alreadyReady").to_string());
            }
        };

        let update = self
            .pending_update
            .take()
            .ok_or_else(|| crate::ui_text::text("update.needsRecheck").to_string())?;

        self.notice = UpdateNoticeState::Downloading {
            version: version.clone(),
            downloaded_bytes: 0,
            total_bytes: None,
        };

        Ok((update, version))
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    fn update_download_progress(&mut self, version: &str, downloaded: u64, total: Option<u64>) {
        self.notice = UpdateNoticeState::Downloading {
            version: version.to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total,
        };
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    fn set_ready(&mut self, version: &str) {
        self.notice = UpdateNoticeState::Ready {
            version: version.to_string(),
        };
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    fn set_retryable_error(&mut self, update: Update, version: &str, message: String) {
        self.pending_update = Some(update);
        self.notice = UpdateNoticeState::Error {
            version: version.to_string(),
            message,
        };
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn install_startup_update_check(app: &AppHandle) {
    #[cfg(debug_assertions)]
    {
        let _ = app;
    }

    #[cfg(not(debug_assertions))]
    {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = discover_update(app).await {
                eprintln!("[updater] update check failed: {error}");
            }
        });
    }
}

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
async fn discover_update(app: AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };

    if let Ok(mut updater) = app.state::<AppState>().updater.lock() {
        updater.set_available(update);
    }

    emit_update_state(&app);
    Ok(())
}

#[tauri::command]
pub fn get_update_state(app: AppHandle) -> Result<UpdateNoticeState, String> {
    Ok(app
        .state::<AppState>()
        .updater
        .lock()
        .map_err(|_| crate::ui_text::text("update.lockFailed").to_string())?
        .current_notice())
}

#[tauri::command]
pub fn start_update_install(app: AppHandle) -> Result<(), String> {
    if has_dirty_documents(&app) {
        return Err(crate::ui_text::text("update.unsavedChanges").to_string());
    }

    #[cfg(any(debug_assertions, target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Err(crate::ui_text::text("update.releaseOnly").to_string())
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    {
        let (update, info) = {
            let state = app.state::<AppState>();
            let mut updater = state
                .updater
                .lock()
                .map_err(|_| crate::ui_text::text("update.lockFailed").to_string())?;
            updater.begin_install()?
        };

        emit_update_state(&app);

        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            run_update_install(app_handle, update, info).await;
        });

        Ok(())
    }
}

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
async fn run_update_install(app: AppHandle, update: Update, version: String) {
    let mut downloaded = 0_u64;
    let bytes = match update
        .download(
            |chunk_len, total| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                if let Ok(mut updater) = app.state::<AppState>().updater.lock() {
                    updater.update_download_progress(&version, downloaded, total);
                }
                emit_update_state(&app);
            },
            || {},
        )
        .await
    {
        Ok(bytes) => bytes,
        Err(error) => {
            restore_update_error(
                &app,
                update,
                &version,
                format_retryable_error(crate::ui_text::text("update.downloadFailed"), &error),
            );
            return;
        }
    };

    if has_dirty_documents(&app) {
        restore_update_error(
            &app,
            update,
            &version,
            crate::ui_text::text("update.deferredUnsaved").to_string(),
        );
        return;
    }

    if let Err(error) = update.install(bytes) {
        restore_update_error(
            &app,
            update,
            &version,
            format_retryable_error(crate::ui_text::text("update.installFailed"), &error),
        );
        return;
    }

    if let Ok(mut updater) = app.state::<AppState>().updater.lock() {
        updater.set_ready(&version);
    }
    emit_update_state(&app);
}

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
fn restore_update_error(app: &AppHandle, update: Update, version: &str, message: String) {
    if let Ok(mut updater) = app.state::<AppState>().updater.lock() {
        updater.set_retryable_error(update, version, message);
    }
    emit_update_state(app);
}

#[tauri::command]
pub fn restart_to_apply_update(app: AppHandle) -> Result<(), String> {
    let ready = {
        let state = app.state::<AppState>();
        let updater = state
            .updater
            .lock()
            .map_err(|_| crate::ui_text::text("update.lockFailed").to_string())?;
        matches!(updater.current_notice(), UpdateNoticeState::Ready { .. })
    };

    if !ready {
        return Err(crate::ui_text::text("update.notReadyToApply").to_string());
    }

    if has_dirty_documents(&app) {
        return Err(crate::ui_text::text("update.restartBlocked").to_string());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        app.restart();
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(())
    }
}

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
fn emit_update_state(app: &AppHandle) {
    let payload = match app.state::<AppState>().updater.lock() {
        Ok(updater) => updater.current_notice(),
        Err(_) => UpdateNoticeState::Idle,
    };

    let _ = app.emit(UPDATE_STATE_EVENT, payload);
}

fn has_dirty_documents(app: &AppHandle) -> bool {
    #[cfg(any(debug_assertions, target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        false
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    {
        app.state::<AppState>()
            .sessions
            .lock()
            .map(|sessions| sessions.has_dirty_sessions())
            .unwrap_or(true)
    }
}

#[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
fn format_retryable_error(fallback: &str, error: &tauri_plugin_updater::Error) -> String {
    let detail = error.to_string();
    if detail.trim().is_empty() {
        return fallback.to_string();
    }
    format!("{fallback}\n{detail}")
}
