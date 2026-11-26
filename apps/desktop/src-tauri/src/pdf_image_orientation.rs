use std::collections::HashMap;

use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageFormat};

const JPEG_DATA_URI_PREFIXES: [&str; 2] = ["data:image/jpeg;base64,", "data:image/jpg;base64,"];

pub fn normalize_svg_image_orientations(svg: &str) -> String {
    if !JPEG_DATA_URI_PREFIXES
        .iter()
        .any(|prefix| svg.contains(prefix))
    {
        return svg.to_string();
    }

    let mut result = String::with_capacity(svg.len());
    let mut cursor = 0usize;
    let mut cache: HashMap<&str, Option<String>> = HashMap::new();

    while let Some((prefix_pos, prefix)) = find_next_jpeg_data_uri(&svg[cursor..]) {
        let abs_prefix_start = cursor + prefix_pos;
        let b64_start = abs_prefix_start + prefix.len();
        result.push_str(&svg[cursor..b64_start]);

        let rest = &svg[b64_start..];
        let b64_len = rest
            .find(['"', '\'', ')', ' ', '<', '>'])
            .unwrap_or(rest.len());
        let b64_slice = &rest[..b64_len];

        let normalized = cache
            .entry(b64_slice)
            .or_insert_with(|| normalize_base64_jpeg(b64_slice));

        match normalized {
            Some(replacement) => result.push_str(replacement),
            None => result.push_str(b64_slice),
        }

        cursor = b64_start + b64_len;
    }

    result.push_str(&svg[cursor..]);
    result
}

fn find_next_jpeg_data_uri(haystack: &str) -> Option<(usize, &'static str)> {
    JPEG_DATA_URI_PREFIXES
        .iter()
        .filter_map(|prefix| haystack.find(prefix).map(|pos| (pos, *prefix)))
        .min_by_key(|(pos, _)| *pos)
}

fn normalize_base64_jpeg(b64: &str) -> Option<String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .ok()?;
    let normalized = normalize_jpeg_bytes_orientation(&raw)?;
    Some(base64::engine::general_purpose::STANDARD.encode(normalized))
}

pub fn normalize_jpeg_bytes_orientation(bytes: &[u8]) -> Option<Vec<u8>> {
    let orientation = read_jpeg_exif_orientation(bytes)?;
    if !(2..=8).contains(&orientation) {
        return None;
    }

    let decoded = image::load_from_memory_with_format(bytes, ImageFormat::Jpeg).ok()?;
    let transformed = apply_exif_orientation(decoded, orientation);

    let mut output = Vec::with_capacity(bytes.len());
    let mut encoder = JpegEncoder::new_with_quality(&mut output, 92);
    encoder.encode_image(&transformed).ok()?;
    Some(output)
}

fn apply_exif_orientation(img: DynamicImage, orientation: u16) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

pub fn read_jpeg_exif_orientation(bytes: &[u8]) -> Option<u16> {
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return None;
    }

    let mut offset = 2usize;
    while offset + 4 <= bytes.len() {
        if bytes[offset] != 0xFF {
            return None;
        }
        while offset < bytes.len() && bytes[offset] == 0xFF {
            offset += 1;
        }
        if offset >= bytes.len() {
            return None;
        }

        let marker = bytes[offset];
        offset += 1;

        if marker == 0xDA || marker == 0xD9 {
            break;
        }
        if marker == 0xD8 || marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
            continue;
        }
        if offset + 2 > bytes.len() {
            return None;
        }

        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if seg_len < 2 || offset + seg_len > bytes.len() {
            return None;
        }

        let segment = &bytes[offset + 2..offset + seg_len];
        if marker == 0xE1 && segment.starts_with(b"Exif\0\0") {
            if let Some(orientation) = parse_tiff_orientation(&segment[6..]) {
                return Some(orientation);
            }
        }

        offset += seg_len;
    }

    None
}

fn parse_tiff_orientation(tiff: &[u8]) -> Option<u16> {
    if tiff.len() < 8 {
        return None;
    }

    let little_endian = match &tiff[0..2] {
        b"II" => true,
        b"MM" => false,
        _ => return None,
    };

    if read_u16(tiff, 2, little_endian)? != 0x002A {
        return None;
    }

    let ifd_offset = read_u32(tiff, 4, little_endian)? as usize;
    let entry_count = read_u16(tiff, ifd_offset, little_endian)? as usize;
    let entries_start = ifd_offset.checked_add(2)?;

    for idx in 0..entry_count {
        let entry_offset = entries_start.checked_add(idx.checked_mul(12)?)?;
        if entry_offset + 12 > tiff.len() {
            return None;
        }
        let tag = read_u16(tiff, entry_offset, little_endian)?;
        if tag == 0x0112 {
            let value = read_u16(tiff, entry_offset + 8, little_endian)?;
            if (1..=8).contains(&value) {
                return Some(value);
            }
        }
    }

    None
}

fn read_u16(buf: &[u8], offset: usize, little_endian: bool) -> Option<u16> {
    let slice = buf.get(offset..offset + 2)?;
    Some(if little_endian {
        u16::from_le_bytes([slice[0], slice[1]])
    } else {
        u16::from_be_bytes([slice[0], slice[1]])
    })
}

fn read_u32(buf: &[u8], offset: usize, little_endian: bool) -> Option<u32> {
    let slice = buf.get(offset..offset + 4)?;
    Some(if little_endian {
        u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]])
    } else {
        u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]])
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    fn encode_test_jpeg_with_exif(width: u32, height: u32, orientation: u16, little_endian: bool) -> Vec<u8> {
        let mut img = RgbImage::new(width, height);
        img.put_pixel(0, 0, Rgb([255, 0, 0]));
        let mut raw_jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut raw_jpeg, 90)
            .encode_image(&DynamicImage::ImageRgb8(img))
            .expect("encode test jpeg");

        let mut exif_payload = b"Exif\0\0".to_vec();
        if little_endian {
            exif_payload.extend_from_slice(b"II");
            exif_payload.extend_from_slice(&0x002Au16.to_le_bytes());
            exif_payload.extend_from_slice(&8u32.to_le_bytes());
            exif_payload.extend_from_slice(&1u16.to_le_bytes());
            exif_payload.extend_from_slice(&0x0112u16.to_le_bytes());
            exif_payload.extend_from_slice(&3u16.to_le_bytes());
            exif_payload.extend_from_slice(&1u32.to_le_bytes());
            exif_payload.extend_from_slice(&orientation.to_le_bytes());
            exif_payload.extend_from_slice(&0u16.to_le_bytes());
        } else {
            exif_payload.extend_from_slice(b"MM");
            exif_payload.extend_from_slice(&0x002Au16.to_be_bytes());
            exif_payload.extend_from_slice(&8u32.to_be_bytes());
            exif_payload.extend_from_slice(&1u16.to_be_bytes());
            exif_payload.extend_from_slice(&0x0112u16.to_be_bytes());
            exif_payload.extend_from_slice(&3u16.to_be_bytes());
            exif_payload.extend_from_slice(&1u32.to_be_bytes());
            exif_payload.extend_from_slice(&orientation.to_be_bytes());
            exif_payload.extend_from_slice(&0u16.to_be_bytes());
        }

        let seg_len = (exif_payload.len() + 2) as u16;
        let mut with_exif = Vec::with_capacity(raw_jpeg.len() + exif_payload.len() + 4);
        with_exif.extend_from_slice(&raw_jpeg[..2]);
        with_exif.extend_from_slice(&[0xFF, 0xE1]);
        with_exif.extend_from_slice(&seg_len.to_be_bytes());
        with_exif.extend_from_slice(&exif_payload);
        with_exif.extend_from_slice(&raw_jpeg[2..]);
        with_exif
    }

    #[test]
    fn reads_little_and_big_endian_exif_orientations() {
        let le_jpeg = encode_test_jpeg_with_exif(40, 20, 6, true);
        let be_jpeg = encode_test_jpeg_with_exif(40, 20, 8, false);
        assert_eq!(read_jpeg_exif_orientation(&le_jpeg), Some(6));
        assert_eq!(read_jpeg_exif_orientation(&be_jpeg), Some(8));
    }

    #[test]
    fn normalizes_orientation_6_landscape_raw_jpeg_to_upright_portrait_in_svg() {
        let raw_jpeg = encode_test_jpeg_with_exif(40, 20, 6, true);
        let raw_b64 = base64::engine::general_purpose::STANDARD.encode(&raw_jpeg);
        let svg = format!(
            r#"<svg><image xlink:href="data:image/jpeg;base64,{raw_b64}" href="data:image/jpeg;base64,{raw_b64}"/></svg>"#
        );

        let normalized_svg = normalize_svg_image_orientations(&svg);
        assert_ne!(normalized_svg, svg);

        let prefix = "data:image/jpeg;base64,";
        let start = normalized_svg.find(prefix).unwrap() + prefix.len();
        let end = normalized_svg[start..].find('"').unwrap() + start;
        let normalized_bytes = base64::engine::general_purpose::STANDARD
            .decode(&normalized_svg[start..end])
            .unwrap();

        assert_eq!(read_jpeg_exif_orientation(&normalized_bytes), None);
        let decoded = image::load_from_memory_with_format(&normalized_bytes, ImageFormat::Jpeg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (20, 40));
    }
}
