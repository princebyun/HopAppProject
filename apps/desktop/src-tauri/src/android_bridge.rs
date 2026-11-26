use crate::state::{AndroidCreatedDocument, AndroidPickedDocument};
use serde::Deserialize;
use serde_json::json;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Runtime,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickedDocumentWrapper {
    doc: Option<AndroidPickedDocument>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreatedDocumentWrapper {
    doc: Option<AndroidCreatedDocument>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PendingDocsWrapper {
    docs: Vec<AndroidPickedDocument>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DirPathWrapper {
    dir_path: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OkWrapper {
    #[allow(dead_code)]
    ok: Option<bool>,
}

pub struct AndroidBridge<R: Runtime>(PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::<R, ()>::new("hop-android")
        .setup(|app, api| {
            let handle = api.register_android_plugin("com.planbyun.hop", "HopAndroidPlugin")?;
            app.manage(AndroidBridge(handle));
            Ok(())
        })
        .build()
}

fn bridge(app: &AppHandle) -> Result<&AndroidBridge<tauri::Wry>, String> {
    app.try_state::<AndroidBridge<tauri::Wry>>()
        .map(|state| state.inner())
        .ok_or_else(|| crate::ui_text::text("android.bridgeUnavailable").to_string())
}

pub fn pick_document(app: &AppHandle) -> Result<Option<AndroidPickedDocument>, String> {
    let response: PickedDocumentWrapper = bridge(app)?
        .0
        .run_mobile_plugin("pickDocument", json!({}))
        .map_err(|error| error.to_string())?;
    Ok(response.doc)
}

pub fn create_save_document(
    app: &AppHandle,
    suggested_name: &str,
    mime_type: &str,
) -> Result<Option<AndroidCreatedDocument>, String> {
    let response: CreatedDocumentWrapper = bridge(app)?
        .0
        .run_mobile_plugin(
            "createSaveDocument",
            json!({
                "suggestedName": suggested_name,
                "mimeType": mime_type,
            }),
        )
        .map_err(|error| error.to_string())?;
    Ok(response.doc)
}

pub fn write_file_to_uri(
    app: &AppHandle,
    source_path: &str,
    content_uri: &str,
) -> Result<(), String> {
    let _: OkWrapper = bridge(app)?
        .0
        .run_mobile_plugin(
            "writeFileToUri",
            json!({
                "sourcePath": source_path,
                "contentUri": content_uri,
            }),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn read_uri_to_cache(
    app: &AppHandle,
    content_uri: &str,
) -> Result<AndroidPickedDocument, String> {
    bridge(app)?
        .0
        .run_mobile_plugin(
            "readUriToCache",
            json!({
                "contentUri": content_uri,
            }),
        )
        .map_err(|error| error.to_string())
}

pub fn take_pending_open_docs(app: &AppHandle) -> Result<Vec<AndroidPickedDocument>, String> {
    let response: PendingDocsWrapper = bridge(app)?
        .0
        .run_mobile_plugin("takePendingOpenDocs", json!({}))
        .map_err(|error| error.to_string())?;
    Ok(response.docs)
}

pub fn print_current_webview(app: &AppHandle, title: &str) -> Result<(), String> {
    let _: OkWrapper = bridge(app)?
        .0
        .run_mobile_plugin(
            "printCurrentWebview",
            json!({
                "title": title,
            }),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn open_content_uri_external(
    app: &AppHandle,
    content_uri: &str,
    mime_type: &str,
) -> Result<(), String> {
    let _: OkWrapper = bridge(app)?
        .0
        .run_mobile_plugin(
            "openContentUriExternal",
            json!({
                "contentUri": content_uri,
                "mimeType": mime_type,
            }),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn ensure_pdf_font_extracted(app: &AppHandle) -> Result<Option<String>, String> {
    let response: DirPathWrapper = bridge(app)?
        .0
        .run_mobile_plugin("ensurePdfFontExtracted", json!({}))
        .map_err(|error| error.to_string())?;
    Ok(response.dir_path)
}

pub fn exit_app(app: &AppHandle) -> Result<(), String> {
    let _: OkWrapper = bridge(app)?
        .0
        .run_mobile_plugin("exitApp", json!({}))
        .map_err(|error| error.to_string())?;
    Ok(())
}
