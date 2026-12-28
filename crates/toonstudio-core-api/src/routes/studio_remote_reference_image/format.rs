#![forbid(unsafe_code)]
//! 외부 참고 이미지 컨테이너 매직 스니핑 및 구조·해상도·애니메이션 예산 검사기 (`studio-remote-reference-image-format.ts` 동치).

pub const MAX_IMAGE_BYTES: usize = 3_000_000;
pub const MAX_IMAGE_AXIS: u32 = 16_384;
pub const MAX_IMAGE_PIXELS: u64 = 16_777_216;
pub const MAX_DECODED_RGBA_BYTES: u64 = MAX_IMAGE_PIXELS * 4;
pub const MAX_PNG_CHUNKS: usize = 8_192;
pub const MAX_JPEG_SEGMENTS: usize = 4_096;
pub const MAX_WEBP_CHUNKS: usize = 8_192;
pub const MAX_GIF_BLOCKS: usize = 8_192;
pub const MAX_GIF_SUB_BLOCKS: usize = 32_768;
pub const MAX_ANIMATION_FRAMES: u64 = 240;
pub const MAX_ANIMATION_FRAME_PIXELS: u64 = MAX_IMAGE_PIXELS * 4;

const PNG_SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReferenceImageMediaType {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl ReferenceImageMediaType {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "image/png" => Some(Self::Png),
            "image/jpeg" => Some(Self::Jpeg),
            "image/webp" => Some(Self::Webp),
            "image/gif" => Some(Self::Gif),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Gif => "image/gif",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReferenceImageMetadata {
    pub media_type: ReferenceImageMediaType,
    pub width: u32,
    pub height: u32,
    pub decoded_rgba_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageFormatError {
    MimeMagicMismatch,
    DecodedImageTooLarge,
    AnimationTooLarge,
    GifAnimationTooLarge,
    InvalidPng,
    InvalidJpeg,
    JpegStructureTooComplex,
    InvalidWebp,
    WebpStructureTooComplex,
    InvalidGif,
    GifStructureTooComplex,
}

impl ImageFormatError {
    pub fn is_payload_too_large(self) -> bool {
        matches!(
            self,
            Self::DecodedImageTooLarge | Self::AnimationTooLarge | Self::GifAnimationTooLarge
        )
    }
}

fn read_u16_be(bytes: &[u8], off: usize) -> Option<u16> {
    let slice = bytes.get(off..off.checked_add(2)?)?;
    Some(u16::from_be_bytes([slice[0], slice[1]]))
}

fn read_u16_le(bytes: &[u8], off: usize) -> Option<u16> {
    let slice = bytes.get(off..off.checked_add(2)?)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u24_le(bytes: &[u8], off: usize) -> Option<u32> {
    let slice = bytes.get(off..off.checked_add(3)?)?;
    Some(u32::from(slice[0]) | (u32::from(slice[1]) << 8) | (u32::from(slice[2]) << 16))
}

fn read_u32_be(bytes: &[u8], off: usize) -> Option<u32> {
    let slice = bytes.get(off..off.checked_add(4)?)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u32_le(bytes: &[u8], off: usize) -> Option<u32> {
    let slice = bytes.get(off..off.checked_add(4)?)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn checked_dimensions(
    media_type: ReferenceImageMediaType,
    width: u32,
    height: u32,
) -> Result<ReferenceImageMetadata, ImageFormatError> {
    if width < 1 || height < 1 || width > MAX_IMAGE_AXIS || height > MAX_IMAGE_AXIS {
        return Err(ImageFormatError::DecodedImageTooLarge);
    }
    let pixels = u64::from(width)
        .checked_mul(u64::from(height))
        .ok_or(ImageFormatError::DecodedImageTooLarge)?;
    let decoded_rgba_bytes = pixels
        .checked_mul(4)
        .ok_or(ImageFormatError::DecodedImageTooLarge)?;
    if pixels > MAX_IMAGE_PIXELS || decoded_rgba_bytes > MAX_DECODED_RGBA_BYTES {
        return Err(ImageFormatError::DecodedImageTooLarge);
    }
    Ok(ReferenceImageMetadata {
        media_type,
        width,
        height,
        decoded_rgba_bytes,
    })
}

fn assert_animation_budget(
    canvas_pixels: u64,
    frame_count: u64,
    frame_pixel_sum: u64,
    err: ImageFormatError,
) -> Result<(), ImageFormatError> {
    let full_canvas = canvas_pixels.checked_mul(frame_count).ok_or(err)?;
    if frame_count > MAX_ANIMATION_FRAMES
        || frame_pixel_sum > MAX_ANIMATION_FRAME_PIXELS
        || full_canvas > MAX_ANIMATION_FRAME_PIXELS
    {
        return Err(err);
    }
    Ok(())
}

pub fn sniff_media_type(bytes: &[u8]) -> Option<ReferenceImageMediaType> {
    if bytes.starts_with(PNG_SIGNATURE) {
        return Some(ReferenceImageMediaType::Png);
    }
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Some(ReferenceImageMediaType::Jpeg);
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(ReferenceImageMediaType::Webp);
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some(ReferenceImageMediaType::Gif);
    }
    None
}

pub fn inspect_reference_image(
    declared: ReferenceImageMediaType,
    bytes: &[u8],
) -> Result<ReferenceImageMetadata, ImageFormatError> {
    let sniffed = sniff_media_type(bytes).ok_or(ImageFormatError::MimeMagicMismatch)?;
    if sniffed != declared {
        return Err(ImageFormatError::MimeMagicMismatch);
    }
    match sniffed {
        ReferenceImageMediaType::Png => read_png_metadata(bytes),
        ReferenceImageMediaType::Jpeg => read_jpeg_metadata(bytes),
        ReferenceImageMediaType::Webp => read_webp_metadata(bytes),
        ReferenceImageMediaType::Gif => read_gif_metadata(bytes),
    }
}

fn read_png_metadata(bytes: &[u8]) -> Result<ReferenceImageMetadata, ImageFormatError> {
    if bytes.len() < 57 || !bytes.starts_with(PNG_SIGNATURE) {
        return Err(ImageFormatError::InvalidPng);
    }
    let mut offset = PNG_SIGNATURE.len();
    let mut chunks = 0usize;
    let mut dims: Option<ReferenceImageMetadata> = None;
    let mut saw_image_data = false;
    let mut animation_frames: Option<u64> = None;
    let mut animation_frame_controls = 0u64;
    let mut animation_frame_pixels = 0u64;

    while offset < bytes.len() {
        if chunks >= MAX_PNG_CHUNKS || bytes.len() - offset < 12 {
            return Err(ImageFormatError::InvalidPng);
        }
        let length = read_u32_be(bytes, offset).ok_or(ImageFormatError::InvalidPng)? as usize;
        let type_off = offset.checked_add(4).ok_or(ImageFormatError::InvalidPng)?;
        let data_off = type_off.checked_add(4).ok_or(ImageFormatError::InvalidPng)?;
        let data_end = data_off.checked_add(length).ok_or(ImageFormatError::InvalidPng)?;
        let chunk_end = data_end.checked_add(4).ok_or(ImageFormatError::InvalidPng)?;
        if chunk_end > bytes.len() {
            return Err(ImageFormatError::InvalidPng);
        }
        let kind = &bytes[type_off..type_off + 4];
        if !kind.iter().all(u8::is_ascii_alphabetic) {
            return Err(ImageFormatError::InvalidPng);
        }

        if chunks == 0 {
            if kind != b"IHDR" || length != 13 {
                return Err(ImageFormatError::InvalidPng);
            }
            let bit_depth = bytes[data_off + 8];
            let color_type = bytes[data_off + 9];
            let valid_depth = match color_type {
                0 => matches!(bit_depth, 1 | 2 | 4 | 8 | 16),
                2 | 4 | 6 => matches!(bit_depth, 8 | 16),
                3 => matches!(bit_depth, 1 | 2 | 4 | 8),
                _ => false,
            };
            if !valid_depth
                || bytes[data_off + 10] != 0
                || bytes[data_off + 11] != 0
                || !matches!(bytes[data_off + 12], 0 | 1)
            {
                return Err(ImageFormatError::InvalidPng);
            }
            let w = read_u32_be(bytes, data_off).ok_or(ImageFormatError::InvalidPng)?;
            let h = read_u32_be(bytes, data_off + 4).ok_or(ImageFormatError::InvalidPng)?;
            dims = Some(checked_dimensions(ReferenceImageMediaType::Png, w, h)?);
        } else if dims.is_none() {
            return Err(ImageFormatError::InvalidPng);
        }
        let canvas = dims.ok_or(ImageFormatError::InvalidPng)?;
        let canvas_pixels = u64::from(canvas.width) * u64::from(canvas.height);

        match kind {
            b"IDAT" => {
                if length == 0 {
                    return Err(ImageFormatError::InvalidPng);
                }
                saw_image_data = true;
            }
            b"acTL" => {
                if animation_frames.is_some() || saw_image_data || length != 8 {
                    return Err(ImageFormatError::InvalidPng);
                }
                let count = u64::from(read_u32_be(bytes, data_off).ok_or(ImageFormatError::InvalidPng)?);
                if count < 1 {
                    return Err(ImageFormatError::InvalidPng);
                }
                assert_animation_budget(
                    canvas_pixels,
                    count,
                    0,
                    ImageFormatError::AnimationTooLarge,
                )?;
                animation_frames = Some(count);
            }
            b"fcTL" => {
                let Some(expected_frames) = animation_frames else {
                    return Err(ImageFormatError::InvalidPng);
                };
                if length != 26 {
                    return Err(ImageFormatError::InvalidPng);
                }
                let fw = u64::from(read_u32_be(bytes, data_off + 4).ok_or(ImageFormatError::InvalidPng)?);
                let fh = u64::from(read_u32_be(bytes, data_off + 8).ok_or(ImageFormatError::InvalidPng)?);
                let fx = u64::from(read_u32_be(bytes, data_off + 12).ok_or(ImageFormatError::InvalidPng)?);
                let fy = u64::from(read_u32_be(bytes, data_off + 16).ok_or(ImageFormatError::InvalidPng)?);
                if fw < 1
                    || fh < 1
                    || fx.checked_add(fw).is_none_or(|v| v > u64::from(canvas.width))
                    || fy.checked_add(fh).is_none_or(|v| v > u64::from(canvas.height))
                {
                    return Err(ImageFormatError::InvalidPng);
                }
                let frame_px = fw.checked_mul(fh).ok_or(ImageFormatError::InvalidPng)?;
                animation_frame_controls = animation_frame_controls
                    .checked_add(1)
                    .ok_or(ImageFormatError::AnimationTooLarge)?;
                animation_frame_pixels = animation_frame_pixels
                    .checked_add(frame_px)
                    .ok_or(ImageFormatError::AnimationTooLarge)?;
                if animation_frame_controls > expected_frames {
                    return Err(ImageFormatError::AnimationTooLarge);
                }
                assert_animation_budget(
                    canvas_pixels,
                    animation_frame_controls,
                    animation_frame_pixels,
                    ImageFormatError::AnimationTooLarge,
                )?;
            }
            b"fdAT" => {
                if animation_frames.is_none() || length <= 4 {
                    return Err(ImageFormatError::InvalidPng);
                }
            }
            b"IEND" => {
                if length != 0
                    || !saw_image_data
                    || chunk_end != bytes.len()
                    || animation_frames.is_some_and(|exp| animation_frame_controls != exp)
                {
                    return Err(ImageFormatError::InvalidPng);
                }
                return Ok(canvas);
            }
            _ => {}
        }
        offset = chunk_end;
        chunks += 1;
    }
    Err(ImageFormatError::InvalidPng)
}

fn read_jpeg_metadata(bytes: &[u8]) -> Result<ReferenceImageMetadata, ImageFormatError> {
    if bytes.len() < 12 || !bytes.starts_with(&[0xff, 0xd8, 0xff]) || !bytes.ends_with(&[0xff, 0xd9]) {
        return Err(ImageFormatError::InvalidJpeg);
    }
    let mut offset = 2usize;
    let mut dims: Option<ReferenceImageMetadata> = None;
    let mut saw_scan = false;
    let mut segments = 0usize;

    while offset < bytes.len() - 2 {
        segments += 1;
        if segments > MAX_JPEG_SEGMENTS {
            return Err(ImageFormatError::JpegStructureTooComplex);
        }
        if bytes[offset] != 0xff {
            return Err(ImageFormatError::InvalidJpeg);
        }
        while offset < bytes.len() && bytes[offset] == 0xff {
            offset += 1;
        }
        if offset >= bytes.len() {
            break;
        }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0x00 {
            return Err(ImageFormatError::InvalidJpeg);
        }
        if marker == 0xd9 {
            break;
        }
        if marker == 0xd8 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            continue;
        }
        let seg_len = read_u16_be(bytes, offset).ok_or(ImageFormatError::InvalidJpeg)? as usize;
        let seg_end = offset.checked_add(seg_len).ok_or(ImageFormatError::InvalidJpeg)?;
        if seg_len < 2 || seg_end > bytes.len() {
            return Err(ImageFormatError::InvalidJpeg);
        }
        if matches!(
            marker,
            0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf
        ) {
            if dims.is_some() || seg_len < 8 || bytes[offset + 2] != 8 {
                return Err(ImageFormatError::InvalidJpeg);
            }
            let h = u32::from(read_u16_be(bytes, offset + 3).ok_or(ImageFormatError::InvalidJpeg)?);
            let w = u32::from(read_u16_be(bytes, offset + 5).ok_or(ImageFormatError::InvalidJpeg)?);
            dims = Some(checked_dimensions(ReferenceImageMediaType::Jpeg, w, h)?);
        }
        if marker == 0xda {
            saw_scan = true;
            break;
        }
        offset = seg_end;
    }
    if !saw_scan {
        return Err(ImageFormatError::InvalidJpeg);
    }
    dims.ok_or(ImageFormatError::InvalidJpeg)
}

fn webp_chunk_dimensions(
    bytes: &[u8],
    kind: &[u8],
    data_off: usize,
    length: usize,
) -> Result<Option<(u32, u32)>, ImageFormatError> {
    match kind {
        b"VP8X" => {
            if length != 10 {
                return Err(ImageFormatError::InvalidWebp);
            }
            let flags = *bytes.get(data_off).ok_or(ImageFormatError::InvalidWebp)?;
            if (flags & 0xc1) != 0 {
                return Err(ImageFormatError::InvalidWebp);
            }
            let w = read_u24_le(bytes, data_off + 4)
                .and_then(|v| v.checked_add(1))
                .ok_or(ImageFormatError::InvalidWebp)?;
            let h = read_u24_le(bytes, data_off + 7)
                .and_then(|v| v.checked_add(1))
                .ok_or(ImageFormatError::InvalidWebp)?;
            Ok(Some((w, h)))
        }
        b"VP8 " => {
            if length < 10
                || bytes.get(data_off + 3..data_off + 6) != Some(&[0x9d, 0x01, 0x2a][..])
            {
                return Err(ImageFormatError::InvalidWebp);
            }
            let w = u32::from(
                read_u16_le(bytes, data_off + 6).ok_or(ImageFormatError::InvalidWebp)? & 0x3fff,
            );
            let h = u32::from(
                read_u16_le(bytes, data_off + 8).ok_or(ImageFormatError::InvalidWebp)? & 0x3fff,
            );
            Ok(Some((w, h)))
        }
        b"VP8L" => {
            if length < 5 || bytes.get(data_off) != Some(&0x2f) {
                return Err(ImageFormatError::InvalidWebp);
            }
            let b0 = u32::from(bytes[data_off + 1]);
            let b1 = u32::from(bytes[data_off + 2]);
            let b2 = u32::from(bytes[data_off + 3]);
            let b3 = u32::from(bytes[data_off + 4]);
            let w = 1 + b0 + ((b1 & 0x3f) << 8);
            let h = 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
            Ok(Some((w, h)))
        }
        _ => Ok(None),
    }
}

fn read_webp_metadata(bytes: &[u8]) -> Result<ReferenceImageMetadata, ImageFormatError> {
    if bytes.len() < 26 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err(ImageFormatError::InvalidWebp);
    }
    let riff_len = read_u32_le(bytes, 4).ok_or(ImageFormatError::InvalidWebp)? as usize;
    if riff_len.checked_add(8) != Some(bytes.len()) {
        return Err(ImageFormatError::InvalidWebp);
    }

    let mut offset = 12usize;
    let mut canvas: Option<(u32, u32)> = None;
    let mut has_ext = false;
    let mut top_level_payloads = 0usize;
    let mut saw_anim_header = false;
    let mut anim_flag = false;
    let mut anim_frames = 0u64;
    let mut anim_frame_pixels = 0u64;
    let mut chunk_count = 0usize;

    while offset < bytes.len() {
        chunk_count += 1;
        if chunk_count > MAX_WEBP_CHUNKS {
            return Err(ImageFormatError::WebpStructureTooComplex);
        }
        if bytes.len() - offset < 8 {
            return Err(ImageFormatError::InvalidWebp);
        }
        let kind = &bytes[offset..offset + 4];
        let length = read_u32_le(bytes, offset + 4).ok_or(ImageFormatError::InvalidWebp)? as usize;
        let data_off = offset.checked_add(8).ok_or(ImageFormatError::InvalidWebp)?;
        let data_end = data_off.checked_add(length).ok_or(ImageFormatError::InvalidWebp)?;
        let chunk_end = data_end.checked_add(length % 2).ok_or(ImageFormatError::InvalidWebp)?;
        if chunk_end > bytes.len() {
            return Err(ImageFormatError::InvalidWebp);
        }

        if let Some(dims) = webp_chunk_dimensions(bytes, kind, data_off, length)? {
            if kind == b"VP8X" {
                if offset != 12 || canvas.is_some() {
                    return Err(ImageFormatError::InvalidWebp);
                }
                has_ext = true;
                canvas = Some(dims);
                anim_flag = (bytes[data_off] & 0x02) != 0;
            } else {
                if anim_flag
                    || saw_anim_header
                    || anim_frames > 0
                    || top_level_payloads > 0
                    || canvas.is_some_and(|c| c != dims)
                {
                    return Err(ImageFormatError::InvalidWebp);
                }
                top_level_payloads += 1;
                if canvas.is_none() {
                    canvas = Some(dims);
                }
            }
        }
        if kind == b"ANIM" {
            if !has_ext
                || !anim_flag
                || saw_anim_header
                || top_level_payloads > 0
                || anim_frames > 0
                || length != 6
            {
                return Err(ImageFormatError::InvalidWebp);
            }
            saw_anim_header = true;
        }
        if kind == b"ANMF" {
            let (cw, ch) = canvas.ok_or(ImageFormatError::InvalidWebp)?;
            if !anim_flag || !saw_anim_header || length < 16 {
                return Err(ImageFormatError::InvalidWebp);
            }
            let fx = u64::from(read_u24_le(bytes, data_off).ok_or(ImageFormatError::InvalidWebp)?)
                .checked_mul(2)
                .ok_or(ImageFormatError::InvalidWebp)?;
            let fy = u64::from(read_u24_le(bytes, data_off + 3).ok_or(ImageFormatError::InvalidWebp)?)
                .checked_mul(2)
                .ok_or(ImageFormatError::InvalidWebp)?;
            let fw = u64::from(read_u24_le(bytes, data_off + 6).ok_or(ImageFormatError::InvalidWebp)?)
                .checked_add(1)
                .ok_or(ImageFormatError::InvalidWebp)?;
            let fh = u64::from(read_u24_le(bytes, data_off + 9).ok_or(ImageFormatError::InvalidWebp)?)
                .checked_add(1)
                .ok_or(ImageFormatError::InvalidWebp)?;
            if fx.checked_add(fw).is_none_or(|v| v > u64::from(cw))
                || fy.checked_add(fh).is_none_or(|v| v > u64::from(ch))
            {
                return Err(ImageFormatError::InvalidWebp);
            }
            let frame_px = fw.checked_mul(fh).ok_or(ImageFormatError::InvalidWebp)?;

            let mut f_off = data_off + 16;
            let mut saw_frame_img = false;
            let mut saw_frame_alpha = false;
            while f_off < data_end {
                chunk_count += 1;
                if chunk_count > MAX_WEBP_CHUNKS {
                    return Err(ImageFormatError::WebpStructureTooComplex);
                }
                if data_end - f_off < 8 {
                    return Err(ImageFormatError::InvalidWebp);
                }
                let f_kind = &bytes[f_off..f_off + 4];
                let f_len =
                    read_u32_le(bytes, f_off + 4).ok_or(ImageFormatError::InvalidWebp)? as usize;
                let f_data_off = f_off.checked_add(8).ok_or(ImageFormatError::InvalidWebp)?;
                let f_data_end = f_data_off
                    .checked_add(f_len)
                    .ok_or(ImageFormatError::InvalidWebp)?;
                let f_chunk_end = f_data_end
                    .checked_add(f_len % 2)
                    .ok_or(ImageFormatError::InvalidWebp)?;
                if f_chunk_end > data_end {
                    return Err(ImageFormatError::InvalidWebp);
                }
                if let Some((dw, dh)) = webp_chunk_dimensions(bytes, f_kind, f_data_off, f_len)? {
                    if f_kind == b"VP8X"
                        || saw_frame_img
                        || u64::from(dw) != fw
                        || u64::from(dh) != fh
                    {
                        return Err(ImageFormatError::InvalidWebp);
                    }
                    saw_frame_img = true;
                } else if f_kind == b"ALPH" {
                    if saw_frame_alpha || saw_frame_img || f_len < 1 {
                        return Err(ImageFormatError::InvalidWebp);
                    }
                    saw_frame_alpha = true;
                } else {
                    return Err(ImageFormatError::InvalidWebp);
                }
                f_off = f_chunk_end;
            }
            if !saw_frame_img || f_off != data_end {
                return Err(ImageFormatError::InvalidWebp);
            }
            anim_frames = anim_frames
                .checked_add(1)
                .ok_or(ImageFormatError::AnimationTooLarge)?;
            anim_frame_pixels = anim_frame_pixels
                .checked_add(frame_px)
                .ok_or(ImageFormatError::AnimationTooLarge)?;
            let canvas_px = u64::from(cw) * u64::from(ch);
            assert_animation_budget(
                canvas_px,
                anim_frames,
                anim_frame_pixels,
                ImageFormatError::AnimationTooLarge,
            )?;
        }
        offset = chunk_end;
    }
    let (cw, ch) = canvas.ok_or(ImageFormatError::InvalidWebp)?;
    if offset != bytes.len()
        || (anim_flag && (!has_ext || !saw_anim_header || anim_frames < 1 || top_level_payloads != 0))
        || (!anim_flag && (saw_anim_header || anim_frames > 0 || top_level_payloads != 1))
    {
        return Err(ImageFormatError::InvalidWebp);
    }
    checked_dimensions(ReferenceImageMediaType::Webp, cw, ch)
}

fn skip_gif_sub_blocks(
    bytes: &[u8],
    initial: usize,
    sub_block_count: &mut usize,
) -> Result<usize, ImageFormatError> {
    let mut off = initial;
    while off < bytes.len() {
        *sub_block_count += 1;
        if *sub_block_count > MAX_GIF_SUB_BLOCKS {
            return Err(ImageFormatError::GifStructureTooComplex);
        }
        let len = usize::from(bytes[off]);
        off += 1;
        if len == 0 {
            return Ok(off);
        }
        off = off.checked_add(len).ok_or(ImageFormatError::InvalidGif)?;
        if off > bytes.len() {
            return Err(ImageFormatError::InvalidGif);
        }
    }
    Err(ImageFormatError::InvalidGif)
}

fn read_gif_metadata(bytes: &[u8]) -> Result<ReferenceImageMetadata, ImageFormatError> {
    if bytes.len() < 20 || (!bytes.starts_with(b"GIF87a") && !bytes.starts_with(b"GIF89a")) {
        return Err(ImageFormatError::InvalidGif);
    }
    let width = u32::from(read_u16_le(bytes, 6).ok_or(ImageFormatError::InvalidGif)?);
    let height = u32::from(read_u16_le(bytes, 8).ok_or(ImageFormatError::InvalidGif)?);
    let meta = checked_dimensions(ReferenceImageMediaType::Gif, width, height)?;
    let canvas_px = u64::from(width) * u64::from(height);
    let packed = bytes[10];
    let mut offset = 13usize;
    if (packed & 0x80) != 0 {
        let gct_entries = 1usize << usize::from((packed & 0x07) + 1);
        offset = offset
            .checked_add(3 * gct_entries)
            .ok_or(ImageFormatError::InvalidGif)?;
    }
    if offset > bytes.len() {
        return Err(ImageFormatError::InvalidGif);
    }

    let mut frames = 0u64;
    let mut frame_pixels = 0u64;
    let mut blocks = 0usize;
    let mut sub_blocks = 0usize;
    while offset < bytes.len() {
        blocks += 1;
        if blocks > MAX_GIF_BLOCKS {
            return Err(ImageFormatError::GifStructureTooComplex);
        }
        let introducer = bytes[offset];
        offset += 1;
        if introducer == 0x3b {
            if offset != bytes.len() || frames == 0 {
                return Err(ImageFormatError::InvalidGif);
            }
            return Ok(meta);
        }
        if introducer == 0x21 {
            if offset >= bytes.len() {
                return Err(ImageFormatError::InvalidGif);
            }
            offset += 1;
            offset = skip_gif_sub_blocks(bytes, offset, &mut sub_blocks)?;
            continue;
        }
        if introducer != 0x2c || bytes.len() - offset < 9 {
            return Err(ImageFormatError::InvalidGif);
        }
        let left = u64::from(read_u16_le(bytes, offset).ok_or(ImageFormatError::InvalidGif)?);
        let top = u64::from(read_u16_le(bytes, offset + 2).ok_or(ImageFormatError::InvalidGif)?);
        let fw = u64::from(read_u16_le(bytes, offset + 4).ok_or(ImageFormatError::InvalidGif)?);
        let fh = u64::from(read_u16_le(bytes, offset + 6).ok_or(ImageFormatError::InvalidGif)?);
        let frame_packed = bytes[offset + 8];
        if fw < 1
            || fh < 1
            || left.checked_add(fw).is_none_or(|v| v > u64::from(width))
            || top.checked_add(fh).is_none_or(|v| v > u64::from(height))
        {
            return Err(ImageFormatError::InvalidGif);
        }
        let next_px = fw.checked_mul(fh).ok_or(ImageFormatError::InvalidGif)?;
        frames = frames
            .checked_add(1)
            .ok_or(ImageFormatError::GifAnimationTooLarge)?;
        frame_pixels = frame_pixels
            .checked_add(next_px)
            .ok_or(ImageFormatError::GifAnimationTooLarge)?;
        assert_animation_budget(
            canvas_px,
            frames,
            frame_pixels,
            ImageFormatError::GifAnimationTooLarge,
        )?;
        offset += 9;
        if (frame_packed & 0x80) != 0 {
            let lct_entries = 1usize << usize::from((frame_packed & 0x07) + 1);
            offset = offset
                .checked_add(3 * lct_entries)
                .ok_or(ImageFormatError::InvalidGif)?;
        }
        if offset >= bytes.len() {
            return Err(ImageFormatError::InvalidGif);
        }
        let lzw_min = bytes[offset];
        offset += 1;
        if !(2..=8).contains(&lzw_min) {
            return Err(ImageFormatError::InvalidGif);
        }
        offset = skip_gif_sub_blocks(bytes, offset, &mut sub_blocks)?;
    }
    Err(ImageFormatError::InvalidGif)
}
