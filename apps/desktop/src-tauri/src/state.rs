use crate::pending_open::PendingOpenPaths;
use hop_rhwp_adapter::DocumentCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tempfile::NamedTempFile;
use uuid::Uuid;

#[path = "state_fingerprint.rs"]
mod fingerprint;
#[path = "state_ops.rs"]
mod ops;

use fingerprint::{file_fingerprint, file_fingerprint_from_bytes, same_path};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DocumentFormat {
    Hwp,
    Hwpx,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentWarning {
    pub code: String,
    pub severity: String,
    pub message: String,
}

fn default_writable() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidPickedDocument {
    pub cache_path: String,
    pub content_uri: Option<String>,
    pub file_name: String,
    #[serde(default = "default_writable")]
    pub writable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidCreatedDocument {
    pub content_uri: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentOpenResult {
    pub doc_id: String,
    pub file_name: String,
    pub source_path: Option<String>,
    pub format: DocumentFormat,
    pub page_count: u32,
    pub revision: u64,
    pub dirty: bool,
    pub warnings: Vec<DocumentWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub doc_id: String,
    pub source_path: Option<String>,
    pub format: DocumentFormat,
    pub revision: u64,
    pub dirty: bool,
    pub warnings: Vec<DocumentWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalModificationStatus {
    pub changed: bool,
    pub source_path: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileFingerprint {
    len: u64,
    modified_millis: u64,
    content_hash: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationResult {
    pub doc_id: String,
    pub revision: u64,
    pub page_count: u32,
    pub dirty: bool,
    pub cursor: Option<Value>,
    pub warnings: Vec<DocumentWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSvgResult {
    pub doc_id: String,
    pub page_index: u32,
    pub revision: u64,
    pub svg: String,
    pub warnings: Vec<DocumentWarning>,
}

pub struct DocumentSession {
    pub doc_id: String,
    pub source_path: Option<PathBuf>,
    pub source_format: DocumentFormat,
    pub source_fingerprint: Option<FileFingerprint>,
    pub dirty: bool,
    pub dirty_sequence: u64,
    pub revision: u64,
    pub page_count: u32,
    pub core: Option<DocumentCore>,
    pub page_svg_cache: HashMap<u32, (u64, String)>,
}

#[derive(Default)]
pub struct DocumentSessionManager {
    sessions: HashMap<String, DocumentSession>,
    active_doc_id: Option<String>,
}

#[derive(Default)]
pub struct AppState {
    pub sessions: Mutex<DocumentSessionManager>,
    pub(crate) pending_open_paths: PendingOpenPaths,
    pub quit_requests: Mutex<crate::app_quit::AppQuitState>,
    pub updater: Mutex<crate::updates::UpdateManagerState>,
}

impl DocumentSessionManager {
    pub fn create_document(&mut self) -> Result<DocumentOpenResult, String> {
        let mut core = DocumentCore::new_empty();
        core.create_blank_document_native()
            .map_err(|e| crate::ui_text::text_with("doc.blankFailed", &[&e]))?;
        let doc_id = Uuid::new_v4().to_string();
        let session = DocumentSession {
            doc_id: doc_id.clone(),
            source_path: None,
            source_format: DocumentFormat::Hwp,
            source_fingerprint: None,
            dirty: false,
            dirty_sequence: 0,
            revision: 1,
            page_count: core.page_count(),
            core: Some(core),
            page_svg_cache: HashMap::new(),
        };
        let result = session.open_result(crate::ui_text::text("doc.newFileName").to_string());
        self.sessions.insert(doc_id.clone(), session);
        self.active_doc_id = Some(doc_id);
        Ok(result)
    }

    pub fn open_document_tracking(
        &mut self,
        path: PathBuf,
        source_fingerprint: Option<FileFingerprint>,
    ) -> Result<DocumentOpenResult, String> {
        let format = DocumentFormat::from_path(&path)?;

        let doc_id = Uuid::new_v4().to_string();
        let file_name = path
            .file_name()
            .and_then(|v| v.to_str())
            .unwrap_or("document.hwp")
            .to_string();
        let session = DocumentSession {
            doc_id: doc_id.clone(),
            source_fingerprint: source_fingerprint.or_else(|| file_fingerprint(&path).ok()),
            source_path: Some(path),
            source_format: format,
            dirty: false,
            dirty_sequence: 0,
            revision: 1,
            page_count: 0,
            core: None,
            page_svg_cache: HashMap::new(),
        };
        let result = session.open_result(file_name);
        self.sessions.insert(doc_id.clone(), session);
        self.active_doc_id = Some(doc_id);
        Ok(result)
    }

    pub fn close_document(&mut self, doc_id: &str) -> Result<(), String> {
        let removed = self
            .sessions
            .remove(doc_id)
            .ok_or_else(|| crate::ui_text::text_with("session.notFound", &[&doc_id]))?;
        #[cfg(target_os = "android")]
        if let Some(source_path) = removed.source_path.as_deref() {
            cleanup_android_cached_doc_file(source_path);
        }
        #[cfg(not(target_os = "android"))]
        let _ = removed;
        if self.active_doc_id.as_deref() == Some(doc_id) {
            self.active_doc_id = self.sessions.keys().next().cloned();
        }
        Ok(())
    }

    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    pub fn active_source_path(&self) -> Option<PathBuf> {
        let active_id = self.active_doc_id.as_deref()?;
        self.sessions.get(active_id)?.source_path.clone()
    }

    #[cfg(all(not(debug_assertions), not(any(target_os = "android", target_os = "ios"))))]
    pub fn has_dirty_sessions(&self) -> bool {
        self.sessions.values().any(|session| session.dirty)
    }

    pub fn mark_document_dirty(
        &mut self,
        doc_id: &str,
        edit_sequence: Option<u64>,
    ) -> Result<(), String> {
        let session = self.session_mut(doc_id)?;
        session.dirty = true;
        session.dirty_sequence = match edit_sequence {
            Some(seq) => session.dirty_sequence.max(seq),
            None => session.dirty_sequence.saturating_add(1),
        };
        Ok(())
    }

    pub fn commit_staged_hwp_save(
        &mut self,
        doc_id: &str,
        staged_path: PathBuf,
        target_path: PathBuf,
        expected_revision: Option<u64>,
        allow_external_overwrite: bool,
        saved_edit_sequence: Option<u64>,
    ) -> Result<SaveResult, String> {
        let session = self.session_mut(doc_id)?;
        session.check_revision(expected_revision)?;
        if !allow_external_overwrite {
            session.check_external_modification_for_path(&target_path)?;
        }
        let format = DocumentFormat::from_path(&target_path)?;
        if format == DocumentFormat::Hwpx {
            return Err(crate::ui_text::text("save.hwpxTarget").to_string());
        }
        let bytes = std::fs::read(&staged_path).map_err(|e| {
            crate::ui_text::text_with("save.stagingReadFailed", &[&staged_path.display(), &e])
        })?;
        let core = editable_core_from_bytes(
            &bytes,
            crate::ui_text::text("save.verifyFailed"),
            crate::ui_text::text("save.convertFailed"),
        )?;
        session.finish_hwp_save(target_path, &bytes, Some(core), saved_edit_sequence)?;
        let _ = std::fs::remove_file(&staged_path);
        Ok(session.save_result())
    }

    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    pub fn verify_staged_hwp_save(
        &self,
        doc_id: &str,
        staged_path: &Path,
        expected_revision: Option<u64>,
    ) -> Result<(Vec<u8>, DocumentCore), String> {
        let session = self.session(doc_id)?;
        session.check_revision(expected_revision)?;
        let bytes = std::fs::read(staged_path).map_err(|e| {
            crate::ui_text::text_with("save.stagingReadFailed", &[&staged_path.display(), &e])
        })?;
        let core = editable_core_from_bytes(
            &bytes,
            crate::ui_text::text("save.verifyFailed"),
            crate::ui_text::text("save.convertFailed"),
        )?;
        Ok((bytes, core))
    }

    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    pub fn finalize_android_hwp_save(
        &mut self,
        doc_id: &str,
        content_uri: String,
        bytes: &[u8],
        core: DocumentCore,
        saved_edit_sequence: Option<u64>,
    ) -> Result<SaveResult, String> {
        let session = self.session_mut(doc_id)?;
        if let Some(local_cache) = session.source_path.as_deref() {
            let _ = atomic_write(local_cache, bytes);
            let _ = session.refresh_source_fingerprint_from_bytes(bytes);
        }
        session.page_count = core.page_count();
        session.core = Some(core);
        session.source_format = DocumentFormat::Hwp;
        session.revision += 1;
        session.dirty = session.has_unsaved_edits_since(saved_edit_sequence);
        session.page_svg_cache.clear();
        let mut result = session.save_result();
        result.source_path = Some(content_uri);
        Ok(result)
    }
}

#[cfg(target_os = "android")]
pub(crate) fn cleanup_android_cached_doc_file(path: &Path) {
    let _ = std::fs::remove_file(path);
    if let Some(parent) = path.parent() {
        let is_android_doc_slot = parent
            .parent()
            .and_then(|root| root.file_name())
            .and_then(|name| name.to_str())
            == Some("android-docs");
        if is_android_doc_slot {
            let _ = std::fs::remove_dir_all(parent);
        }
    }
}

impl DocumentSessionManager {
    pub fn external_modification_status(
        &self,
        doc_id: &str,
        target_path: Option<PathBuf>,
    ) -> Result<ExternalModificationStatus, String> {
        let session = self.session(doc_id)?;
        session.external_modification_status(target_path.as_deref())
    }

    pub fn session(&self, doc_id: &str) -> Result<&DocumentSession, String> {
        self.sessions
            .get(doc_id)
            .ok_or_else(|| crate::ui_text::text_with("session.notFound", &[&doc_id]))
    }

    pub(crate) fn session_mut(&mut self, doc_id: &str) -> Result<&mut DocumentSession, String> {
        self.sessions
            .get_mut(doc_id)
            .ok_or_else(|| crate::ui_text::text_with("session.notFound", &[&doc_id]))
    }
}

impl DocumentSession {
    fn open_result(&self, file_name: String) -> DocumentOpenResult {
        DocumentOpenResult {
            doc_id: self.doc_id.clone(),
            file_name,
            source_path: self
                .source_path
                .as_ref()
                .map(|path| path.to_string_lossy().to_string()),
            format: self.source_format,
            page_count: self.page_count,
            revision: self.revision,
            dirty: self.dirty,
            warnings: Vec::new(),
        }
    }

    pub(crate) fn ensure_core_loaded(&mut self) -> Result<&mut DocumentCore, String> {
        if self.core.is_none() {
            let source_path = self
                .source_path
                .as_ref()
                .ok_or_else(|| crate::ui_text::text("doc.nativeCoreUnavailable").to_string())?;
            let bytes = std::fs::read(source_path).map_err(|e| {
                crate::ui_text::text_with("doc.readFailed", &[&source_path.display(), &e])
            })?;
            let core = editable_core_from_bytes(
                &bytes,
                crate::ui_text::text("doc.parseFailed"),
                crate::ui_text::text("doc.editableConvertFailed"),
            )?;
            self.page_count = core.page_count();
            self.core = Some(core);
        }
        Ok(self.core.as_mut().expect("core must be loaded"))
    }

    fn check_revision(&self, expected_revision: Option<u64>) -> Result<(), String> {
        if let Some(expected) = expected_revision {
            if expected != self.revision {
                return Err(crate::ui_text::text_with(
                    "doc.revisionChanged",
                    &[&expected, &self.revision],
                ));
            }
        }
        Ok(())
    }

    fn check_external_modification_for_path(&self, target_path: &Path) -> Result<(), String> {
        let status = self.external_modification_status(Some(target_path))?;
        if status.changed {
            return Err(format!(
                "EXTERNAL_MODIFICATION: {}",
                status
                    .reason
                    .unwrap_or_else(|| crate::ui_text::text("external.changed").to_string())
            ));
        }
        Ok(())
    }

    fn external_modification_status(
        &self,
        target_path: Option<&Path>,
    ) -> Result<ExternalModificationStatus, String> {
        let Some(source_path) = self.source_path.as_deref() else {
            return Ok(ExternalModificationStatus {
                changed: false,
                source_path: None,
                reason: None,
            });
        };

        let Some(baseline) = self.source_fingerprint.as_ref() else {
            return Ok(ExternalModificationStatus {
                changed: false,
                source_path: Some(source_path.to_string_lossy().to_string()),
                reason: None,
            });
        };

        if let Some(target) = target_path {
            if !same_path(source_path, target) {
                return Ok(ExternalModificationStatus {
                    changed: false,
                    source_path: Some(source_path.to_string_lossy().to_string()),
                    reason: None,
                });
            }
        }

        let current = match file_fingerprint(source_path) {
            Ok(value) => value,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(ExternalModificationStatus {
                    changed: true,
                    source_path: Some(source_path.to_string_lossy().to_string()),
                    reason: Some(crate::ui_text::text("external.removed").to_string()),
                });
            }
            Err(error) => {
                return Err(crate::ui_text::text_with(
                    "external.statFailed",
                    &[&source_path.display(), &error],
                ));
            }
        };

        if current != *baseline {
            return Ok(ExternalModificationStatus {
                changed: true,
                source_path: Some(source_path.to_string_lossy().to_string()),
                reason: Some(crate::ui_text::text("external.changedOutsideHop").to_string()),
            });
        }

        Ok(ExternalModificationStatus {
            changed: false,
            source_path: Some(source_path.to_string_lossy().to_string()),
            reason: None,
        })
    }

    fn refresh_source_fingerprint_from_bytes(&mut self, bytes: &[u8]) -> Result<(), String> {
        if let Some(path) = self.source_path.as_deref() {
            self.source_fingerprint =
                Some(file_fingerprint_from_bytes(path, bytes).map_err(|e| {
                    crate::ui_text::text_with("save.statAfterFailed", &[&path.display(), &e])
                })?);
        } else {
            self.source_fingerprint = None;
        }
        Ok(())
    }

    fn has_unsaved_edits_since(&self, saved_edit_sequence: Option<u64>) -> bool {
        saved_edit_sequence.is_some_and(|saved| self.dirty_sequence > saved)
    }

    fn finish_hwp_save(
        &mut self,
        target_path: PathBuf,
        bytes: &[u8],
        core_override: Option<DocumentCore>,
        saved_edit_sequence: Option<u64>,
    ) -> Result<(), String> {
        atomic_write(&target_path, bytes)?;
        if let Some(core) = core_override {
            self.page_count = core.page_count();
            self.core = Some(core);
        }
        self.source_path = Some(target_path);
        self.source_format = DocumentFormat::Hwp;
        self.refresh_source_fingerprint_from_bytes(bytes)?;
        self.revision += 1;
        self.dirty = self.has_unsaved_edits_since(saved_edit_sequence);
        self.page_svg_cache.clear();
        Ok(())
    }

    fn save_result(&self) -> SaveResult {
        SaveResult {
            doc_id: self.doc_id.clone(),
            source_path: self
                .source_path
                .as_ref()
                .map(|path| path.to_string_lossy().to_string()),
            format: self.source_format,
            revision: self.revision,
            dirty: self.dirty,
            warnings: Vec::new(),
        }
    }
}

impl DocumentFormat {
    pub fn from_path(path: &Path) -> Result<Self, String> {
        match path
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str()
        {
            "hwp" => Ok(Self::Hwp),
            "hwpx" => Ok(Self::Hwpx),
            _ => Err(crate::ui_text::text_with(
                "doc.unsupportedExtension",
                &[&path.display()],
            )),
        }
    }
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| crate::ui_text::text_with("path.saveParentMissing", &[&path.display()]))?;
    #[cfg(unix)]
    let existing_permissions = std::fs::metadata(path).ok().map(|meta| meta.permissions());
    let mut tmp = NamedTempFile::new_in(parent)
        .map_err(|e| crate::ui_text::text_with("tmp.createFailed", &[&parent.display(), &e]))?;
    tmp.write_all(bytes)
        .map_err(|e| crate::ui_text::text_with("tmp.writeFailed", &[&e]))?;
    #[cfg(unix)]
    if let Some(permissions) = existing_permissions {
        let _ = tmp.as_file().set_permissions(permissions);
    }
    tmp.as_file()
        .sync_all()
        .map_err(|e| crate::ui_text::text_with("tmp.flushFailed", &[&e]))?;
    tmp.persist(path).map_err(|e| {
        crate::ui_text::text_with("file.replaceFailed", &[&path.display(), &e.error])
    })?;
    Ok(())
}

pub(crate) fn editable_core_from_bytes(
    bytes: &[u8],
    parse_context: &str,
    convert_context: &str,
) -> Result<DocumentCore, String> {
    let mut core =
        DocumentCore::from_bytes(bytes).map_err(|e| format!("{}: {}", parse_context, e))?;
    core.convert_to_editable_native()
        .map_err(|e| format!("{}: {}", convert_context, e))?;
    Ok(core)
}

#[cfg(test)]
#[path = "state_tests.rs"]
mod tests;
