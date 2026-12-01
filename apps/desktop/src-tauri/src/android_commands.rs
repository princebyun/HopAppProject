use crate::commands::{allow_frontend_fs_file, PageRange};
#[cfg(target_os = "android")]
use crate::commands::{emit_progress, load_core_from_staged_hwp, render_preview_from_path};
use crate::recent_documents;
use crate::state::{AndroidCreatedDocument, AndroidPickedDocument, SaveResult};
#[cfg(target_os = "android")]
use crate::state::AppState;
#[cfg(target_os = "android")]
use std::path::Path;
use std::path::PathBuf;
#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::AppHandle;
use uuid::Uuid;

#[cfg(target_os = "android")]
struct TempFileGuard(PathBuf);

#[cfg(target_os = "android")]
impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

#[tauri::command]
pub async fn android_pick_document(app: AppHandle) -> Result<Option<AndroidPickedDocument>, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let picked = crate::android_bridge::pick_document(&app)?;
            if let Some(doc) = &picked {
                allow_frontend_fs_file(&app, Path::new(&doc.cache_path))?;
            }
            Ok(picked)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err(crate::ui_text::text("android.onlyCommand").to_string())
    }
}

#[tauri::command]
pub async fn android_open_content_uri(
    app: AppHandle,
    content_uri: String,
) -> Result<AndroidPickedDocument, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let picked = crate::android_bridge::read_uri_to_cache(&app, &content_uri)?;
            allow_frontend_fs_file(&app, Path::new(&picked.cache_path))?;
            Ok(picked)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, content_uri);
        Err(crate::ui_text::text("android.onlyCommand").to_string())
    }
}

#[tauri::command]
pub async fn android_take_pending_open_docs(
    app: AppHandle,
) -> Result<Vec<AndroidPickedDocument>, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let docs = crate::android_bridge::take_pending_open_docs(&app)?;
            for doc in &docs {
                allow_frontend_fs_file(&app, Path::new(&doc.cache_path))?;
            }
            Ok(docs)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(Vec::new())
    }
}

#[tauri::command]
pub async fn android_create_save_document(
    app: AppHandle,
    suggested_name: String,
    mime_type: String,
) -> Result<Option<AndroidCreatedDocument>, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            crate::android_bridge::create_save_document(&app, &suggested_name, &mime_type)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, suggested_name, mime_type);
        Err(crate::ui_text::text("android.onlyCommand").to_string())
    }
}

#[tauri::command]
pub fn android_prepare_staged_hwp_save(app: AppHandle) -> Result<String, String> {
    prepare_android_staging_file(&app, "save", "tmp")
}

#[tauri::command]
pub fn android_prepare_staged_hwp_pdf_export(app: AppHandle) -> Result<String, String> {
    prepare_android_staging_file(&app, "export", "hwp")
}

fn prepare_android_staging_file(
    app: &AppHandle,
    marker: &str,
    ext: &str,
) -> Result<String, String> {
    let dir = android_staging_dir(app)?;
    let staged_path = dir.join(format!("hop-{}-{}.{}", marker, Uuid::new_v4().simple(), ext));
    allow_frontend_fs_file(app, &staged_path)?;
    Ok(staged_path.to_string_lossy().to_string())
}

fn android_staging_dir(app: &AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| crate::ui_text::text_with("android.cacheDirMissing", &[&e]))?;
    let staging_dir = cache_dir.join("android-staging");
    std::fs::create_dir_all(&staging_dir)
        .map_err(|e| crate::ui_text::text_with("android.cacheCreateFailed", &[&e]))?;
    Ok(staging_dir)
}

#[tauri::command]
pub async fn android_save_to_uri(
    app: AppHandle,
    doc_id: String,
    staged_path: String,
    content_uri: String,
    display_name: String,
    expected_revision: Option<u64>,
    saved_edit_sequence: Option<u64>,
) -> Result<SaveResult, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<AppState>();
            let staged_path_buf = PathBuf::from(&staged_path);
            let _staged_guard = TempFileGuard(staged_path_buf.clone());
            let (bytes, core) = {
                let sessions = state
                    .sessions
                    .lock()
                    .map_err(|_| crate::ui_text::text("session.lockFailed").to_string())?;
                sessions.verify_staged_hwp_save(&doc_id, &staged_path_buf, expected_revision)?
            };
            crate::android_bridge::write_file_to_uri(&app, &staged_path, &content_uri)?;
            let preview_svg = core.render_page_svg_native(0).ok();
            let result = state
                .sessions
                .lock()
                .map_err(|_| crate::ui_text::text("session.lockFailed").to_string())?
                .finalize_android_hwp_save(
                    &doc_id,
                    content_uri.clone(),
                    &bytes,
                    core,
                    saved_edit_sequence,
                )?;
            let _ = recent_documents::record_document_entry(&app, content_uri.clone(), display_name);
            if let Some(svg) = preview_svg {
                recent_documents::cache_preview_svg(&app, &content_uri, &svg);
            }
            Ok(result)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (
            app,
            doc_id,
            staged_path,
            content_uri,
            display_name,
            expected_revision,
            saved_edit_sequence,
        );
        Err(crate::ui_text::text("android.onlyCommand").to_string())
    }
}

#[tauri::command]
pub async fn android_record_recent_document(
    app: AppHandle,
    path: String,
    file_name: String,
    preview_svg: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        recent_documents::record_document_entry(&app, path.clone(), file_name)?;
        if let Some(svg) = preview_svg {
            recent_documents::cache_preview_svg(&app, &path, &svg);
            return Ok(());
        }

        #[cfg(target_os = "android")]
        if recent_documents::read_cached_preview_svg(&app, &path).is_none() {
            let source_path = app
                .state::<AppState>()
                .sessions
                .lock()
                .ok()
                .and_then(|sessions| sessions.active_source_path());
            if let Some(cache_path) = source_path {
                let bg_app = app.clone();
                let bg_path = path.clone();
                drop(tauri::async_runtime::spawn_blocking(move || {
                    if let Ok(svg) = render_preview_from_path(&cache_path) {
                        recent_documents::cache_preview_svg(&bg_app, &bg_path, &svg);
                    }
                }));
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn android_export_pdf_from_hwp_path(
    app: AppHandle,
    staged_path: String,
    target_content_uri: String,
    page_range: Option<PageRange>,
    open_after: bool,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let job_id = Uuid::new_v4().to_string();
            let staged_path_buf = PathBuf::from(staged_path);
            let _staged_guard = TempFileGuard(staged_path_buf.clone());
            let core = load_core_from_staged_hwp(&staged_path_buf)?;
            let temp_pdf_path = android_staging_dir(&app)?
                .join(format!("hop-pdf-{}.pdf", Uuid::new_v4().simple()));
            let _pdf_guard = TempFileGuard(temp_pdf_path.clone());
            let font_dirs = crate::font_catalog::pdf_font_dirs(&app);
            let total = crate::pdf_export::export_core_to_pdf(
                &core,
                &temp_pdf_path,
                page_range,
                font_dirs,
                |phase, done, total, message| {
                    emit_progress(&app, &job_id, phase, done, total, &message);
                },
            )?;
            crate::android_bridge::write_file_to_uri(
                &app,
                &temp_pdf_path.to_string_lossy(),
                &target_content_uri,
            )?;
            if open_after {
                if let Err(err) = crate::android_bridge::open_content_uri_external(
                    &app,
                    &target_content_uri,
                    "application/pdf",
                ) {
                    eprintln!("[pdf] external viewer launch skipped: {err}");
                }
            }
            emit_progress(
                &app,
                &job_id,
                "done",
                total,
                total,
                crate::ui_text::text("pdf.done"),
            );
            Ok(job_id)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (
            app,
            staged_path,
            target_content_uri,
            page_range,
            open_after,
        );
        Err(crate::ui_text::text("android.onlyCommand").to_string())
    }
}
