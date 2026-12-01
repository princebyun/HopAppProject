use super::*;
use serde_json::json;

#[test]
fn document_format_from_path() {
    assert_eq!(
        DocumentFormat::from_path(Path::new("a.hwp")).unwrap(),
        DocumentFormat::Hwp
    );
    assert_eq!(
        DocumentFormat::from_path(Path::new("a.HWPX")).unwrap(),
        DocumentFormat::Hwpx
    );
    assert!(DocumentFormat::from_path(Path::new("a.txt")).is_err());
}

#[test]
fn atomic_write_replaces_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("doc.hwp");
    atomic_write(&path, b"first").unwrap();
    atomic_write(&path, b"second").unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"second");
}

#[test]
fn new_document_starts_clean() {
    let mut manager = DocumentSessionManager::default();
    let result = manager.create_document().unwrap();
    assert!(!result.dirty);
}

#[test]
fn open_document_tracking_creates_metadata_only_session() {
    let mut manager = DocumentSessionManager::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tracked.hwp");
    atomic_write(&path, b"tracked bytes").unwrap();

    let result = manager.open_document_tracking(path.clone(), None).unwrap();
    let session = manager.session(&result.doc_id).unwrap();

    assert_eq!(
        result.source_path.as_deref(),
        Some(path.to_string_lossy().as_ref())
    );
    assert_eq!(result.page_count, 0);
    assert!(session.core.is_none());
    assert!(session.source_fingerprint.is_some());
}

#[test]
fn tracked_session_loads_core_on_first_query() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();
    let bytes = manager
        .session(&opened.doc_id)
        .unwrap()
        .core
        .as_ref()
        .unwrap()
        .export_hwp_native()
        .unwrap();

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tracked.hwp");
    atomic_write(&path, &bytes).unwrap();

    let tracked = manager.open_document_tracking(path, None).unwrap();
    assert!(manager.session(&tracked.doc_id).unwrap().core.is_none());

    let page_count = manager
        .query_document(&tracked.doc_id, "pageCount", json!({}))
        .unwrap();

    assert_eq!(page_count, json!(1));
    assert!(manager.session(&tracked.doc_id).unwrap().core.is_some());
}

#[test]
fn open_document_tracking_keeps_loaded_fingerprint_when_provided() {
    let mut manager = DocumentSessionManager::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tracked.hwp");
    atomic_write(&path, b"tracked bytes").unwrap();
    let fingerprint = FileFingerprint {
        len: 12,
        modified_millis: 34,
        content_hash: 56,
    };

    let result = manager
        .open_document_tracking(path, Some(fingerprint.clone()))
        .unwrap();

    assert_eq!(
        manager.session(&result.doc_id).unwrap().source_fingerprint,
        Some(fingerprint)
    );
}

#[test]
fn byte_and_stream_fingerprints_match_for_large_files() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("large.hwp");
    let bytes = vec![7_u8; 128 * 1024 + 17];
    atomic_write(&path, &bytes).unwrap();

    assert_eq!(
        file_fingerprint_from_bytes(&path, &bytes).unwrap(),
        file_fingerprint(&path).unwrap()
    );
}

#[test]
fn external_modification_detects_changed_source() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("doc.hwp");
    atomic_write(&path, b"first").unwrap();

    let mut session = DocumentSession {
        doc_id: "doc".to_string(),
        source_path: Some(path.clone()),
        source_format: DocumentFormat::Hwp,
        source_fingerprint: Some(file_fingerprint(&path).unwrap()),
        dirty: false,
        dirty_sequence: 0,
        revision: 1,
        page_count: 0,
        core: Some(DocumentCore::new_empty()),
        page_svg_cache: HashMap::new(),
    };

    atomic_write(&path, b"changed").unwrap();
    assert!(
        session
            .external_modification_status(Some(&path))
            .unwrap()
            .changed
    );

    session
        .refresh_source_fingerprint_from_bytes(b"changed")
        .unwrap();
    assert!(
        !session
            .external_modification_status(Some(&path))
            .unwrap()
            .changed
    );
}

#[test]
fn external_modification_ignores_different_save_target() {
    let dir = tempfile::tempdir().unwrap();
    let source_path = dir.path().join("doc.hwp");
    let target_path = dir.path().join("copy.hwp");
    atomic_write(&source_path, b"first").unwrap();

    let session = DocumentSession {
        doc_id: "doc".to_string(),
        source_path: Some(source_path.clone()),
        source_format: DocumentFormat::Hwp,
        source_fingerprint: Some(file_fingerprint(&source_path).unwrap()),
        dirty: false,
        dirty_sequence: 0,
        revision: 1,
        page_count: 0,
        core: Some(DocumentCore::new_empty()),
        page_svg_cache: HashMap::new(),
    };

    atomic_write(&source_path, b"changed").unwrap();
    assert!(
        !session
            .external_modification_status(Some(&target_path))
            .unwrap()
            .changed
    );
}

#[test]
fn external_modification_detects_deleted_source() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("doc.hwp");
    atomic_write(&path, b"first").unwrap();

    let session = DocumentSession {
        doc_id: "doc".to_string(),
        source_path: Some(path.clone()),
        source_format: DocumentFormat::Hwp,
        source_fingerprint: Some(file_fingerprint(&path).unwrap()),
        dirty: false,
        dirty_sequence: 0,
        revision: 1,
        page_count: 0,
        core: Some(DocumentCore::new_empty()),
        page_svg_cache: HashMap::new(),
    };

    std::fs::remove_file(&path).unwrap();
    let status = session.external_modification_status(Some(&path)).unwrap();
    assert!(status.changed);
    assert_eq!(
        status.reason,
        Some("원본 파일이 삭제되었거나 이동되었습니다".to_string())
    );
}

#[test]
fn mutation_rejects_stale_revision_before_touching_document() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();

    let error = manager
        .mutate_document(
            &opened.doc_id,
            "insertText",
            json!({ "sec": 0, "para": 0, "charOffset": 0, "text": "x" }),
            Some(opened.revision + 1),
        )
        .unwrap_err();

    assert!(error.contains("문서 revision이 변경되었습니다"));
    assert_eq!(
        manager.session(&opened.doc_id).unwrap().revision,
        opened.revision
    );
    assert!(!manager.session(&opened.doc_id).unwrap().dirty);
}

#[test]
fn commit_staged_hwp_save_reads_staged_file_and_updates_session() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let staged_path = dir.path().join("save.tmp");
    let target_path = dir.path().join("saved.hwp");

    let bytes = manager
        .session(&opened.doc_id)
        .unwrap()
        .core
        .as_ref()
        .unwrap()
        .export_hwp_native()
        .unwrap();
    std::fs::write(&staged_path, &bytes).unwrap();

    let result = manager
        .commit_staged_hwp_save(
            &opened.doc_id,
            staged_path.clone(),
            target_path.clone(),
            Some(opened.revision),
            false,
            None,
        )
        .unwrap();

    assert_eq!(
        result.source_path.as_deref(),
        Some(target_path.to_string_lossy().as_ref())
    );
    assert_eq!(std::fs::read(&target_path).unwrap(), bytes);
    assert!(!staged_path.exists());
    assert_eq!(
        manager.session(&opened.doc_id).unwrap().revision,
        opened.revision + 1
    );
    assert!(!manager.session(&opened.doc_id).unwrap().dirty);
}

#[test]
fn commit_staged_hwp_save_rejects_hwpx_target_before_reading_staged_bytes() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let staged_path = dir.path().join("save.tmp");
    let target_path = dir.path().join("saved.hwpx");

    std::fs::write(&staged_path, b"not a hwp document").unwrap();

    let error = manager
        .commit_staged_hwp_save(
            &opened.doc_id,
            staged_path.clone(),
            target_path,
            Some(opened.revision),
            false,
            None,
        )
        .unwrap_err();

    assert!(error.contains("HWPX 경로에는 HWP 바이트를 저장할 수 없습니다"));
    assert!(staged_path.exists());
}

#[test]
fn close_document_selects_remaining_session_as_active() {
    let mut manager = DocumentSessionManager::default();
    let first = manager.create_document().unwrap();
    let second = manager.create_document().unwrap();

    manager.close_document(&second.doc_id).unwrap();

    assert_eq!(manager.active_doc_id, Some(first.doc_id));
    assert!(manager.close_document("missing").is_err());
}

#[test]
fn mark_document_dirty_updates_session_dirty_state() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();

    manager.mark_document_dirty(&opened.doc_id, Some(1)).unwrap();

    assert!(manager.session(&opened.doc_id).unwrap().dirty);
    assert_eq!(manager.session(&opened.doc_id).unwrap().dirty_sequence, 1);
    assert!(manager.mark_document_dirty("missing", None).is_err());
}

#[test]
fn commit_staged_hwp_save_keeps_dirty_when_edited_during_save() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let staged_path = dir.path().join("save-race.tmp");
    let target_path = dir.path().join("saved-race.hwp");

    let bytes = manager
        .session(&opened.doc_id)
        .unwrap()
        .core
        .as_ref()
        .unwrap()
        .export_hwp_native()
        .unwrap();
    std::fs::write(&staged_path, &bytes).unwrap();

    manager.mark_document_dirty(&opened.doc_id, Some(1)).unwrap();
    // Simulated edit arriving after snapshot (sequence 1) was captured.
    manager.mark_document_dirty(&opened.doc_id, Some(2)).unwrap();

    let result = manager
        .commit_staged_hwp_save(
            &opened.doc_id,
            staged_path,
            target_path,
            Some(opened.revision),
            false,
            Some(1),
        )
        .unwrap();

    assert!(result.dirty);
    assert!(manager.session(&opened.doc_id).unwrap().dirty);
    assert_eq!(result.revision, opened.revision + 1);
}

#[test]
fn finalize_android_hwp_save_keeps_dirty_when_edited_during_save() {
    let mut manager = DocumentSessionManager::default();
    let opened = manager.create_document().unwrap();
    let bytes = manager
        .session(&opened.doc_id)
        .unwrap()
        .core
        .as_ref()
        .unwrap()
        .export_hwp_native()
        .unwrap();
    let core = editable_core_from_bytes(&bytes, "verify", "convert").unwrap();

    manager.mark_document_dirty(&opened.doc_id, Some(3)).unwrap();
    manager.mark_document_dirty(&opened.doc_id, Some(4)).unwrap();

    let result = manager
        .finalize_android_hwp_save(
            &opened.doc_id,
            "content://docs/1".to_string(),
            &bytes,
            core,
            Some(3),
        )
        .unwrap();

    assert!(result.dirty);
    assert!(manager.session(&opened.doc_id).unwrap().dirty);
}

#[cfg(unix)]
#[test]
fn atomic_write_preserves_existing_unix_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("shared.hwp");
    std::fs::write(&path, b"before").unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();

    atomic_write(&path, b"after").unwrap();

    let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o644);
    assert_eq!(std::fs::read(&path).unwrap(), b"after");
}
