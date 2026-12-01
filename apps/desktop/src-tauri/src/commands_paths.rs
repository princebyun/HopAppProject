use crate::state::DocumentFormat;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub(super) fn ensure_document_open_path(path: &Path) -> Result<(), String> {
    DocumentFormat::from_path(path)?;
    if !path.is_file() {
        return Err(crate::ui_text::text_with(
            "doc.fileNotFound",
            &[&path.display()],
        ));
    }
    Ok(())
}

pub(super) fn ensure_hwp_target_path(path: &Path) -> Result<(), String> {
    ensure_target_parent(path, crate::ui_text::text("path.saveContext"))?;
    let format = DocumentFormat::from_path(path)?;
    if format == DocumentFormat::Hwpx {
        return Err(crate::ui_text::text("save.hwpxTarget").to_string());
    }
    Ok(())
}

pub(super) fn staged_hwp_save_path(target_path: &Path) -> Result<PathBuf, String> {
    staged_sibling_path(target_path, ".hop-save-", ".tmp")
}

pub(super) fn ensure_pdf_target_path(path: &Path) -> Result<(), String> {
    ensure_target_parent(path, crate::ui_text::text("path.pdfContext"))?;
    crate::pdf_export::ensure_pdf_path(path)
}

pub(super) fn staged_hwp_pdf_export_path(target_path: &Path) -> Result<PathBuf, String> {
    staged_sibling_path(target_path, ".hop-export-", ".hwp")
}

fn ensure_target_parent(path: &Path, context: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| {
            crate::ui_text::text_with("path.parentMissing", &[&context, &path.display()])
        })?;
    if !parent.is_dir() {
        return Err(crate::ui_text::text_with(
            "path.parentInvalid",
            &[&context, &parent.display()],
        ));
    }
    Ok(())
}

fn staged_sibling_path(target_path: &Path, marker: &str, suffix: &str) -> Result<PathBuf, String> {
    let file_name = target_path.file_name().ok_or_else(|| {
        crate::ui_text::text_with("path.fileNameMissing", &[&target_path.display()])
    })?;
    let mut staged_name = file_name.to_os_string();
    staged_name.push(format!("{}{}{}", marker, Uuid::new_v4().simple(), suffix));
    Ok(target_path.with_file_name(staged_name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ensure_hwp_target_path_accepts_existing_hwp_parent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("saved.hwp");

        assert!(ensure_hwp_target_path(&path).is_ok());
    }

    #[test]
    fn ensure_document_open_path_accepts_existing_hwp_and_hwpx_files() {
        let dir = tempfile::tempdir().unwrap();
        let hwp = dir.path().join("source.hwp");
        let hwpx = dir.path().join("source.hwpx");
        std::fs::write(&hwp, b"hwp").unwrap();
        std::fs::write(&hwpx, b"hwpx").unwrap();

        assert!(ensure_document_open_path(&hwp).is_ok());
        assert!(ensure_document_open_path(&hwpx).is_ok());
    }

    #[test]
    fn ensure_document_open_path_rejects_missing_and_unsupported_files() {
        let dir = tempfile::tempdir().unwrap();
        let txt = dir.path().join("source.txt");
        std::fs::write(&txt, b"text").unwrap();

        assert!(ensure_document_open_path(&dir.path().join("missing.hwp")).is_err());
        assert!(ensure_document_open_path(&txt).is_err());
    }

    #[test]
    fn ensure_hwp_target_path_rejects_invalid_parent_and_hwpx() {
        let dir = tempfile::tempdir().unwrap();
        let missing_parent = dir.path().join("missing").join("saved.hwp");

        assert!(ensure_hwp_target_path(&missing_parent).is_err());
        assert!(ensure_hwp_target_path(&dir.path().join("saved.hwpx")).is_err());
    }

    #[test]
    fn staged_hwp_save_path_keeps_parent_and_adds_unique_suffix() {
        let dir = tempfile::tempdir().unwrap();
        let target_path = dir.path().join("saved.hwp");

        let staged_path = staged_hwp_save_path(&target_path).unwrap();

        assert_eq!(staged_path.parent(), target_path.parent());
        assert_ne!(staged_path, target_path);
        assert!(staged_path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("saved.hwp.hop-save-"));
        assert!(staged_path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .ends_with(".tmp"));
    }

    #[test]
    fn staged_hwp_pdf_export_path_uses_hwp_sibling_file() {
        let dir = tempfile::tempdir().unwrap();
        let target_path = dir.path().join("export.pdf");

        let staged_path = staged_hwp_pdf_export_path(&target_path).unwrap();

        assert_eq!(staged_path.parent(), target_path.parent());
        assert_ne!(staged_path, target_path);
        assert!(staged_path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("export.pdf.hop-export-"));
        assert_eq!(
            staged_path
                .extension()
                .and_then(|extension| extension.to_str()),
            Some("hwp")
        );
    }
}
