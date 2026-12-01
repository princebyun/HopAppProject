use super::{DocumentSessionManager, MutationResult, PageSvgResult};
use hop_rhwp_adapter::split_paragraph_for_editing;
use serde_json::{json, Value};

impl DocumentSessionManager {
    pub fn render_page_svg(
        &mut self,
        doc_id: &str,
        page_index: u32,
        revision: Option<u64>,
    ) -> Result<PageSvgResult, String> {
        let session = self.session_mut(doc_id)?;
        if let Some(rev) = revision {
            if rev != session.revision {
                session.page_svg_cache.remove(&page_index);
            }
        }
        if let Some((cached_revision, svg)) = session.page_svg_cache.get(&page_index) {
            if *cached_revision == session.revision {
                return Ok(PageSvgResult {
                    doc_id: session.doc_id.clone(),
                    page_index,
                    revision: session.revision,
                    svg: svg.clone(),
                    warnings: Vec::new(),
                });
            }
        }
        let svg = session
            .ensure_core_loaded()?
            .render_page_svg_native(page_index)
            .map_err(|e| crate::ui_text::text_with("render.pageFailed", &[&e]))?;
        session
            .page_svg_cache
            .insert(page_index, (session.revision, svg.clone()));
        Ok(PageSvgResult {
            doc_id: session.doc_id.clone(),
            page_index,
            revision: session.revision,
            svg,
            warnings: Vec::new(),
        })
    }

    pub fn query_document(
        &mut self,
        doc_id: &str,
        query: &str,
        args: Value,
    ) -> Result<Value, String> {
        let session = self.session_mut(doc_id)?;
        match query {
            "documentInfo" => parse_json_string(session.ensure_core_loaded()?.get_document_info()),
            "pageCount" => Ok(json!(session.ensure_core_loaded()?.page_count())),
            "pageInfo" => {
                let page_index = number_arg(&args, "pageIndex")?;
                parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .get_page_info_native(page_index)
                        .map_err(|e| e.to_string())?,
                )
            }
            "pageDef" => {
                let section_index = number_arg(&args, "sectionIndex")?;
                parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .get_page_def_native(section_index as usize)
                        .map_err(|e| e.to_string())?,
                )
            }
            "cursorRect" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                let char_offset = number_arg(&args, "charOffset")?;
                parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .get_cursor_rect_native(sec as usize, para as usize, char_offset as usize)
                        .map_err(|e| e.to_string())?,
                )
            }
            "hitTest" => {
                let page_num = number_arg(&args, "pageNum")?;
                let x = float_arg(&args, "x")?;
                let y = float_arg(&args, "y")?;
                parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .hit_test_native(page_num, x, y)
                        .map_err(|e| e.to_string())?,
                )
            }
            "paragraphLength" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                Ok(json!(session
                    .ensure_core_loaded()?
                    .get_paragraph_length_native(sec as usize, para as usize)
                    .map_err(|e| e.to_string())?))
            }
            "paragraphCount" => {
                let sec = number_arg(&args, "sec")?;
                Ok(json!(session
                    .ensure_core_loaded()?
                    .get_paragraph_count_native(sec as usize)
                    .map_err(|e| e.to_string())?))
            }
            _ => Err(crate::ui_text::text_with("query.unsupported", &[&query])),
        }
    }

    pub fn mutate_document(
        &mut self,
        doc_id: &str,
        operation: &str,
        args: Value,
        expected_revision: Option<u64>,
    ) -> Result<MutationResult, String> {
        let session = self.session_mut(doc_id)?;
        session.check_revision(expected_revision)?;
        let cursor = match operation {
            "insertText" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                let char_offset = number_arg(&args, "charOffset")?;
                let text = string_arg(&args, "text")?;
                Some(parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .insert_text_native(sec as usize, para as usize, char_offset as usize, text)
                        .map_err(|e| e.to_string())?,
                )?)
            }
            "deleteText" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                let char_offset = number_arg(&args, "charOffset")?;
                let count = number_arg(&args, "count")?;
                Some(parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .delete_text_native(
                            sec as usize,
                            para as usize,
                            char_offset as usize,
                            count as usize,
                        )
                        .map_err(|e| e.to_string())?,
                )?)
            }
            "splitParagraph" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                let char_offset = number_arg(&args, "charOffset")?;
                Some(parse_json_string(split_paragraph_for_editing(
                    session.ensure_core_loaded()?,
                    sec as usize,
                    para as usize,
                    char_offset as usize,
                )?)?)
            }
            "mergeParagraph" => {
                let sec = number_arg(&args, "sec")?;
                let para = number_arg(&args, "para")?;
                Some(parse_json_string(
                    session
                        .ensure_core_loaded()?
                        .merge_paragraph_native(sec as usize, para as usize)
                        .map_err(|e| e.to_string())?,
                )?)
            }
            _ => {
                return Err(crate::ui_text::text_with(
                    "mutation.unsupported",
                    &[&operation],
                ))
            }
        };
        session.dirty = true;
        session.dirty_sequence = session.dirty_sequence.saturating_add(1);
        session.revision += 1;
        session.page_count = session.ensure_core_loaded()?.page_count();
        session.page_svg_cache.clear();
        Ok(MutationResult {
            doc_id: session.doc_id.clone(),
            revision: session.revision,
            page_count: session.page_count,
            dirty: session.dirty,
            cursor,
            warnings: Vec::new(),
        })
    }
}

fn parse_json_string(raw: String) -> Result<Value, String> {
    serde_json::from_str(&raw)
        .map_err(|e| crate::ui_text::text_with("args.jsonParseFailed", &[&e]))
}

fn number_arg(args: &Value, key: &str) -> Result<u32, String> {
    args.get(key)
        .and_then(|v| v.as_u64())
        .map(|v| v as u32)
        .ok_or_else(|| crate::ui_text::text_with("args.numberRequired", &[&key]))
}

fn float_arg(args: &Value, key: &str) -> Result<f64, String> {
    args.get(key)
        .and_then(|v| v.as_f64())
        .ok_or_else(|| crate::ui_text::text_with("args.floatRequired", &[&key]))
}

fn string_arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .ok_or_else(|| crate::ui_text::text_with("args.stringRequired", &[&key]))
}
